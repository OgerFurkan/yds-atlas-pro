import {
  accountPlanSchema,
  type GameSession,
  gameSessionSchema,
  type OnlineCommand,
  type OnlineView,
  onlineCommandByteLimit,
  onlineCommandSchema,
  onlineStartSchema,
} from "@yds-atlas/shared";
import {
  createAssessmentSnapshot,
  hasStudyExamples,
  isGameReady,
  shuffle,
  studyExamples,
} from "@yds-atlas/shared/game-engine";
import type { SQL } from "bun";
import { z } from "zod";
import { databaseError, HttpError } from "../../shared/errors";
import { readJson } from "../../shared/http";
import { type MatchingTiming, measureAssessment } from "../../shared/matching-timing";
import type { RequestContext } from "../../shared/supabase";
import { mapWord } from "../words/word-service";
import { invalidAssessment } from "./assessment-scoring";
import { completeStudyProgress, insertActiveAssessment } from "./online-assessment-writes";
import { projectStudyView, runStudyCommand, type StudyProjectionMode } from "./online-study";

function conflict() {
  return new HttpError(409, "Değerlendirme değişti. Güncel soruyu yükle.", "ASSESSMENT_CONFLICT");
}
type Row = { id: string; revision: number; state: GameSession; status: OnlineView["status"] };
type Score = { id: string; score: number };
function scoreMap(result: { scores: Score[] }) {
  return new Map(result.scores.map(({ id, score }) => [id, score]));
}
async function recordedScores(
  db: Pick<SQL, "unsafe">,
  owner: string,
  id: string,
  revision: number,
  timing?: MatchingTiming,
) {
  const [row] = await measureAssessment(timing, "result_read", () =>
    db.unsafe(
      "select public.atlas_finish_learning_session($1::uuid,$2::uuid,$3::integer) as result",
      [owner, id, revision],
    ),
  );
  return scoreMap(row.result);
}
function replyMode(cmd: OnlineCommand | null): StudyProjectionMode {
  return cmd?.training ? "training" : cmd ? "legacy" : "resume";
}
async function project(
  row: Row,
  db: Pick<SQL, "unsafe">,
  owner: string,
  mode: StudyProjectionMode = "resume",
  timing?: MatchingTiming,
) {
  const accepted =
    row.status === "complete" ? await recordedScores(db, owner, row.id, 1, timing) : undefined;
  return projectStudyView(
    row.id,
    row.revision,
    row.status,
    gameSessionSchema.parse(row.state),
    accepted,
    mode,
  );
}

async function saveStudyProgress(
  db: SQL,
  owner: string,
  id: string,
  cmd: OnlineCommand,
  timing: MatchingTiming | undefined,
) {
  const read = () =>
    db`select id,revision,state,status,expires_at<=clock_timestamp() as expired,last_command,
        last_request=${cmd}::jsonb as same from atlas_account.online_assessments
        where user_id=${owner}::uuid and id=${id}::uuid`;
  const [row] = await measureAssessment(timing, "assessment_read", read);
  if (!row) throw new HttpError(404, "Değerlendirme bulunamadı.", "NOT_FOUND");
  if (row.status !== "active" || row.expired) return;
  if (row.last_command === cmd.command && row.same)
    return project(row, db, owner, replyMode(cmd), timing);
  if (row.revision !== cmd.revision || row.last_command === cmd.command) throw conflict();

  const state = gameSessionSchema.parse(row.state);
  const outcome = runStudyCommand(id, state, cmd);
  const next = outcome.state;
  if (next === state) throw invalidAssessment();
  if (next.phase === "complete") {
    const result = await completeStudyProgress(db, owner, id, cmd, outcome, timing);
    if (result) {
      return projectStudyView(
        id,
        outcome.revision,
        "complete",
        next,
        scoreMap(result),
        replyMode(cmd),
      );
    }
    return;
  }
  const view = projectStudyView(id, outcome.revision, "active", next, undefined, replyMode(cmd));
  const save = () =>
    db`update atlas_account.online_assessments
        set state=${next}::jsonb,revision=${outcome.revision},last_command=${cmd.command}::uuid,last_request=${cmd}::jsonb
        where user_id=${owner}::uuid and id=${id}::uuid and status='active'
          and revision=${cmd.revision} and expires_at>clock_timestamp() returning id`;
  const [updated] = await measureAssessment(timing, "assessment_write", save);
  // Another tab can commit between read and write. Recheck under the existing lock
  // for exact command replay, expiry, or a revision conflict.
  if (updated) return view;
}

const root = "/api/learning/online";
const learningReceipt = z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
export async function onlineAssessment(
  request: Request,
  path: string,
  ctx: RequestContext,
  db: SQL,
) {
  const owner = ctx.userId;
  const timing = ctx.matchingTiming;
  if (path === root && request.method === "GET") {
    const receipt = learningReceipt.safeParse(new URL(request.url).searchParams.get("receipt"));
    if (receipt.success) {
      const [row] = await measureAssessment(
        timing,
        "assessment_read",
        () =>
          db`select id,revision,state,status from atlas_account.online_assessments
        where user_id=${owner}::uuid and (
          (status='active' and expires_at>statement_timestamp()) or
          (id=${receipt.data}::uuid and status='complete')
        ) order by (status='active') desc limit 1`,
      );
      return {
        current: row ? await project(row, db, owner, "resume", timing) : null,
        receiptChecked: true,
      };
    }
    const [row] = await measureAssessment(
      timing,
      "assessment_read",
      () =>
        db`select id,revision,state,status from atlas_account.online_assessments where user_id=${owner}::uuid and status='active' and expires_at>statement_timestamp()`,
    );
    return { current: row ? await project(row, db, owner, "resume", timing) : null };
  }
  if (path === root && request.method === "POST") {
    const start = onlineStartSchema.parse(await readJson(request, 8192));
    const [prior] = await measureAssessment(
      timing,
      "assessment_read",
      () =>
        db`select *,start_request=${start}::jsonb as same, expires_at<=now() as expired from atlas_account.online_assessments where user_id=${owner}::uuid and start_command=${start.command}::uuid`,
    );
    if (prior) {
      if (!prior.same) throw conflict();
      return project(
        {
          ...prior,
          status: prior.expired && prior.status === "active" ? "expired" : prior.status,
        },
        db,
        owner,
        "resume",
        timing,
      );
    }
    if (start.dayStudy && !start.day) throw invalidAssessment();
    const [{ data, error }, plan] = await Promise.all([
      measureAssessment(timing, "start_words", () =>
        ctx.db.from("words").select("*").eq("user_id", owner).in("id", start.words),
      ),
      start.dayStudy
        ? measureAssessment(timing, "start_plan", () => ctx.db.rpc("atlas_read_plan"))
        : undefined,
    ]);
    databaseError(error);
    if (!Array.isArray(data) || data.length !== start.words.length)
      throw new HttpError(404, "Kelime listesi değişti.", "WORD_NOT_FOUND");
    const words = data.map(mapWord);
    const versions = Object.fromEntries(data.map((row) => [row.id, row.updated_at]));
    if (plan) {
      databaseError(plan.error);
      const state = accountPlanSchema.parse(plan.data);
      if (state.owner !== owner) throw invalidAssessment();
      if (!state.plan)
        throw new HttpError(
          400,
          "Gün çalışması için önce hesap planını eşitle.",
          "ASSESSMENT_PLAN_REQUIRED",
        );
      const assigned = new Set(state.plan.groups.find((group) => group.day === start.day)?.words);
      if (!words.every((word) => assigned.has(word.id)))
        throw new HttpError(
          400,
          "Günün kelime ataması değişti. Planı yeniden aç.",
          "ASSESSMENT_DAY_CHANGED",
        );
      if (
        !words.every(
          (word) => word.meanings.some((meaning) => meaning.trim()) && hasStudyExamples(word),
        )
      )
        throw new HttpError(
          400,
          "Bazı kelimelerin anlamı veya örnekleri eksik. Günün hazırlık listesini kontrol et.",
          "ASSESSMENT_CONTENT_INCOMPLETE",
        );
    } else if (!words.every(isGameReady)) throw invalidAssessment();
    const state = {
      ...createAssessmentSnapshot(
        shuffle(
          start.dayStudy
            ? words.map((word) => ({ ...word, examples: studyExamples(word) }))
            : words,
        ),
        start.batchSize,
        crypto.randomUUID(),
      ),
      day: start.day,
      trainingSeed: crypto.randomUUID(),
      // The persisted dailyFinal flag is also the existing wire capability for personal lessons.
      // An older or private assessment keeps its original projection and scoring path.
      dailyFinal: start.dayStudy || start.personalStudy,
    };
    return measureAssessment(timing, "transaction", () =>
      db.begin(async (tx) => {
        await measureAssessment(
          timing,
          "start_lock",
          () => tx`select pg_advisory_xact_lock(hashtextextended(${owner}::text,901))`,
        );
        await tx`update atlas_account.online_assessments set status='expired',revision=revision+1 where user_id=${owner}::uuid and status='active' and expires_at<=now()`;
        const row = await insertActiveAssessment(tx, owner, start, state, versions, timing);
        if (row) return project(row, tx, owner, "resume", timing);
        // Keep this read after the guarded insert so replay uses a fresh snapshot.
        const [existing] =
          await tx`select *,start_request=${start}::jsonb as same from atlas_account.online_assessments where user_id=${owner}::uuid and (start_command=${start.command}::uuid or status='active') order by (start_command=${start.command}::uuid) desc limit 1`;
        if (!existing?.same) throw conflict();
        return project(existing, tx, owner, "resume", timing);
      }),
    );
  }
  if (!path.startsWith(root + "/")) throw new HttpError(404, "Değerlendirme bulunamadı.");
  const id = z.uuid().parse(path.slice(root.length + 1));
  if (request.method !== "GET" && request.method !== "POST")
    throw new HttpError(405, "İşlem desteklenmiyor.");
  const cmd =
    request.method === "POST"
      ? onlineCommandSchema.parse(await readJson(request, onlineCommandByteLimit))
      : null;
  if (
    cmd &&
    (cmd.action.kind === "next" ||
      cmd.action.kind === "match-pair" ||
      cmd.action.kind === "choose" ||
      cmd.action.kind === "confidence-next" ||
      cmd.study ||
      cmd.pairs ||
      cmd.training)
  ) {
    const view = await saveStudyProgress(db, owner, id, cmd, timing);
    if (view) return view;
  }
  const run = () =>
    db.begin(async (tx) => {
      const [row] = await measureAssessment(
        timing,
        "assessment_lock",
        () =>
          tx`select *,expires_at<=clock_timestamp() as expired,last_request=${cmd}::jsonb as same
      from atlas_account.online_assessments where user_id=${owner}::uuid and id=${id}::uuid for update`,
      );
      if (!row) throw new HttpError(404, "Değerlendirme bulunamadı.", "NOT_FOUND");
      if (row.status === "active" && row.expired) {
        await tx`update atlas_account.online_assessments set status='expired', revision=revision+1 where id=${id}::uuid`;
        return project(
          { ...row, status: "expired", revision: row.revision + 1 },
          tx,
          owner,
          "resume",
          timing,
        );
      }
      if (!cmd || (row.last_command === cmd.command && row.same))
        return project(row, tx, owner, replyMode(cmd), timing);
      if (
        row.status !== "active" ||
        row.revision !== cmd.revision ||
        row.last_command === cmd.command
      )
        throw conflict();
      const state = gameSessionSchema.parse(row.state);
      const cancel = cmd.action.kind === "cancel";
      if (cancel && (cmd.study || cmd.pairs || cmd.training)) throw invalidAssessment();
      const outcome = cancel
        ? { state, revision: row.revision + 1 }
        : runStudyCommand(id, state, cmd);
      const next = outcome.state;
      if (!cancel && next === state) throw invalidAssessment();
      const status = cancel ? "cancelled" : next.phase === "complete" ? "complete" : "active";
      await measureAssessment(
        timing,
        "assessment_write",
        () =>
          tx`update atlas_account.online_assessments set state=${next}::jsonb,status=${status},revision=${outcome.revision},last_command=${cmd.command}::uuid,last_request=${cmd}::jsonb where id=${id}::uuid`,
      );
      let accepted: Map<string, number> | undefined;
      if (status === "complete") {
        // Only a completed, server-generated transcript enters the legacy results/history transaction.
        const completed = {
          ...next,
          id,
          assessmentActions: [],
          assessmentVersions: row.word_versions ?? {},
        };
        // The server evaluates the store call before passing its revision to scoring.
        // Both operations remain inside the transaction that locks the assessment.
        const [written] = await measureAssessment(
          timing,
          "result_store_and_score",
          () =>
            tx`select public.atlas_finish_learning_session(
            ${owner}::uuid,${id}::uuid,
            public.atlas_store_learning_session(${owner}::uuid,${id}::uuid,${completed}::jsonb,0,true)
          ) as result`,
        );
        accepted = scoreMap(written.result);
      }
      return projectStudyView(id, outcome.revision, status, next, accepted, replyMode(cmd));
    });
  return measureAssessment(timing, "transaction", run);
}
