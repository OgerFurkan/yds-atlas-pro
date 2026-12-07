import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { SQL } from "bun";
import { createApp } from "../../../backend/src/app";
import { readConfig } from "../../../backend/src/config/env";
import { generateNamedWordsWithDictionary } from "../../../backend/src/features/ai/gemini";
import { createAssessmentWriter } from "../../../backend/src/features/learning/assessment-writer";
import {
  applyAssessmentAction,
  createAssessmentSnapshot,
  makeQuestion,
} from "../../../packages/shared/src/game-engine";
import {
  type AssessmentAction,
  type GameSession,
  type OnlineAction,
  type OnlineView,
  type WordEntry,
  wordEntrySchema,
} from "../../../packages/shared/src/index";
import { loopbackPort } from "../../../scripts/quality/browser-config";
import { dayStudyFallbackWords } from "../../frontend/fixtures/day-study-words";
import { runBrowser, verifyDevices } from "./browser-devices";
import { verifyControlCenter } from "./control-center-acceptance";
import { verifyLearningMvp } from "./learning-mvp-fixture";
import { verifyLearningQueue } from "./learning-queue-fixture";
import { verifyStudyDayEntry } from "./study-entry-fixture";

const host = "127.0.0.1";
const rest = `http://127.0.0.1:${loopbackPort("ATLAS_ISOLATED_REST_PORT", 55421)}`;
const auth = `http://127.0.0.1:${loopbackPort("ATLAS_ISOLATED_AUTH_PORT", 55429)}`;
const dbPort = String(loopbackPort("ATLAS_ISOLATED_DB_PORT", 55422));
const adminUrl = process.env.ATLAS_ISOLATED_TEST_ADMIN_URL;
const writerUrl = process.env.ATLAS_ISOLATED_TEST_WRITER_URL;
function localDatabase(url: string, role: string) {
  const parsed = new URL(url);
  if (
    parsed.hostname !== host ||
    parsed.port !== dbPort ||
    parsed.pathname !== "/postgres" ||
    parsed.username !== role ||
    !["postgresql:", "postgres:"].includes(parsed.protocol)
  )
    throw new Error("The score security test requires its isolated loopback database.");
  return url;
}

function json(method: string, body: unknown, token?: string, revision?: string): RequestInit {
  return {
    method,
    signal: AbortSignal.timeout(15_000),
    headers: {
      "Content-Type": "application/json",
      Connection: "close",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(revision ? { "X-Atlas-Expected-Updated-At": revision } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

async function localAccount() {
  const credentials = {
    email: "score-" + crypto.randomUUID() + "@atlas-test.invalid",
    password: "AtlasSynthetic!" + crypto.randomUUID(),
  };
  const response = await fetch(auth + "/signup", json("POST", credentials));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.user.role).toBe("authenticated");
  return {
    credentials,
    id: body.user.id as string,
    token: body.access_token as string,
    secondSession: async () => {
      const response = await fetch(auth + "/token?grant_type=password", json("POST", credentials));
      expect(response.status).toBe(200);
      return (await response.json()) as { access_token: string; refresh_token: string };
    },
  };
}

test.skipIf(!adminUrl)(
  "isolated plan conflict preserves the plan across PostgREST, API and connection failures",
  async () => {
    assert(adminUrl);
    const pg = new SQL(localDatabase(adminUrl, "supabase_admin"), {
      max: 2,
      connectionTimeout: 5,
    });
    const reset = Bun.listen({
      hostname: host,
      port: 0,
      socket: {
        open(socket) {
          socket.terminate();
        },
        data() {},
      },
    });
    let failPlanConnection = false;
    let resetObserved = false;
    const gateway = Bun.serve({
      hostname: host,
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        const [prefix, path] = url.pathname.startsWith("/auth/v1/")
          ? [auth, url.pathname.slice("/auth/v1".length)]
          : [rest, url.pathname.slice("/rest/v1".length)];
        const upstream =
          failPlanConnection && path === "/rpc/atlas_save_plan"
            ? `http://127.0.0.1:${reset.port}`
            : prefix;
        const headers = new Headers(request.headers);
        headers.set("connection", "close");
        const init = {
          method: request.method,
          body: request.body,
          signal: request.signal,
          headers,
        };
        try {
          return await fetch(upstream + path + url.search, init);
        } catch (error) {
          if (!failPlanConnection || path !== "/rpc/atlas_save_plan") throw error;
          resetObserved = error instanceof Error && "code" in error && error.code === "ECONNRESET";
          return new Response(null, { status: 502 });
        }
      },
    });
    const server = Bun.serve({
      hostname: host,
      port: 0,
      fetch: createApp(
        readConfig({
          SUPABASE_URL: gateway.url.href,
          SUPABASE_PUBLISHABLE_KEY: "isolated-test-only",
        }),
      ),
    });
    const planPath = "/api/account/plan";
    const importPath = "/api/account/plan/import";
    try {
      const [a, b] = await Promise.all([localAccount(), localAccount()]);
      const call = (path: string, method: string, body?: unknown, token = a.token) =>
        fetch(new URL(path, server.url), json(method, body, token));
      const accountPlan = { size: 20, groups: [], exclusions: [] };
      const initial = {
        owner: a.id,
        command: crypto.randomUUID(),
        revision: 0,
        plan: accountPlan,
      };
      const second = { ...initial, command: crypto.randomUUID() };
      const saves = await Promise.all([initial, second].map((cmd) => call(planPath, "PUT", cmd)));
      expect(saves.map((r) => r.status).sort()).toEqual([200, 409]);
      const initialConflict = saves.find((r) => r.status === 409);
      assert(initialConflict);
      expect(await initialConflict.json()).toMatchObject({ code: "PLAN_CONFLICT" });

      const dayImport = {
        ...initial,
        revision: 1,
        command: crypto.randomUUID(),
        day: 60,
        words: [{ word: "Synthetic accepted" }],
      };
      const imports = await Promise.all([
        call(importPath, "POST", dayImport),
        call(importPath, "POST", dayImport),
      ]);
      expect(imports.map((r) => r.status)).toEqual([200, 200]);
      const accepted = await imports[0].json();
      expect(accepted).toMatchObject({ revision: 2, added: 1, duplicates: 0 });
      expect(await imports[1].json()).toEqual(accepted);
      const state = async () => {
        const [snapshot] = await pg`select
          (select jsonb_agg(to_jsonb(p) order by user_id) from atlas_account.plans p) plans,
          (select jsonb_agg(to_jsonb(w) order by id) from public.words w) words,
          (select jsonb_agg(to_jsonb(v) order by user_id) from atlas_account.library_versions v) versions`;
        return snapshot;
      };
      const before = await state();

      const rejected = {
        ...dayImport,
        command: crypto.randomUUID(),
        words: [{ word: "Rejected" }],
      };
      const stale = await call(importPath, "POST", rejected);
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: "PLAN_CONFLICT" });
      const raw = await fetch(
        `${rest}/rpc/atlas_import_to_day`,
        json(
          "POST",
          {
            p_revision: rejected.revision,
            p_command: rejected.command,
            p_day: rejected.day,
            p_base: rejected.plan,
            p_words: rejected.words,
          },
          a.token,
        ),
      );
      expect(raw.status).toBe(409);
      expect(await raw.json()).toMatchObject({ code: "PT409" });
      const changedReplay = await call(importPath, "POST", {
        ...dayImport,
        words: rejected.words,
      });
      expect(changedReplay.status).toBe(409);
      expect(await changedReplay.json()).toMatchObject({ code: "PLAN_CONFLICT" });
      const other = await call(planPath, "GET", undefined, b.token);
      expect(other.status).toBe(200);
      expect(await other.json()).toEqual({ owner: b.id, revision: 0, plan: null });
      expect(await state()).toEqual(before);

      failPlanConnection = true;
      const unavailable = await call(planPath, "PUT", {
        ...initial,
        command: crypto.randomUUID(),
        revision: 2,
      });
      expect(unavailable.status).toBe(503);
      expect(await unavailable.json()).toMatchObject({ code: "DATABASE_UNAVAILABLE" });
      expect(resetObserved).toBe(true);
      expect(await state()).toEqual(before);

      console.log(
        "PASS PostgREST PT409, Atlas PLAN_CONFLICT, concurrent writes, immutable data, owner isolation and real TCP reset",
      );
    } finally {
      server.stop(true);
      gateway.stop(true);
      reset.stop(true);
      await pg.close();
    }
  },
  60_000,
);

function played(snapshot: GameSession): GameSession {
  let current = snapshot;
  const actions: AssessmentAction[] = [];
  while (current.phase !== "complete") {
    let action: AssessmentAction;
    if (current.phase === "flashcards") action = { type: "advance" };
    else if (current.matching) {
      const board = current.matching;
      const id = board.left.find((item) => !board.matched.includes(item));
      action = !id
        ? { type: "match-next" }
        : { type: "match", side: board.selectedLeft ? "right" : "left", id };
    } else if (!current.answer) {
      const quiz = makeQuestion(current);
      if (!quiz) throw new Error("Expected an active question");
      action = { type: "answer", choice: quiz.correct };
    } else if (current.phase.startsWith("final-") && current.answer.confidence === null) {
      action = { type: "confidence", value: 0 };
    } else action = { type: "advance" };
    const next = applyAssessmentAction(current, action);
    if (next === current || actions.length > 100) throw new Error("Invalid test action");
    actions.push(action);
    current = next;
  }
  return { ...current, assessmentActions: actions };
}

test.skipIf(!adminUrl || !writerUrl)(
  "isolated Supabase Auth, PostgREST, and independent PostgreSQL connections enforce score authority",
  async () => {
    if (!adminUrl || !writerUrl) throw new Error("Expected isolated test credentials");
    const options = { max: 1, connectionTimeout: 5 };
    const removalOnly = process.env.ATLAS_ISOLATED_DAY_REMOVAL_ONLY === "1";
    const pg = new SQL(localDatabase(adminUrl, "supabase_admin"), options);
    const serviceUrl = localDatabase(writerUrl, "atlas_assessment_api");
    const writerA = new SQL(serviceUrl, options);
    const writerB = new SQL(serviceUrl, options);
    const gateway = Bun.serve({
      hostname: host,
      idleTimeout: 30,
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        const service = url.pathname.startsWith("/auth/v1/")
          ? auth
          : url.pathname.startsWith("/rest/v1/")
            ? rest
            : null;
        if (!service) return new Response(null, { status: 404 });
        const path = url.pathname.replace(/^\/(auth|rest)\/v1/, "");
        const headers = new Headers(request.headers);
        headers.set("connection", "close");
        return fetch(service + path + url.search, {
          method: request.method,
          headers,
          signal: AbortSignal.timeout(15000),
          body: request.body,
          redirect: "error",
        });
      },
    });
    const assessmentWriter = createAssessmentWriter(serviceUrl);
    const serviceKey = process.env.ATLAS_ISOLATED_SERVICE_KEY;
    const config = readConfig({
      APP_ORIGINS: `http://127.0.0.1:${loopbackPort("ATLAS_ISOLATED_WEB_PORT", 5178)}`,
      SUPABASE_URL: gateway.url.href,
      SUPABASE_PUBLISHABLE_KEY: "isolated-test-only",
      SUPABASE_ASSESSMENT_DATABASE_URL: serviceUrl,
      SUPABASE_SECRET_KEY: serviceKey,
      ATLAS_ATOMIC_DAY_REMOVAL_ENABLED: "true",
      ATLAS_FEEDBACK_LEXICON_ENABLED: "true",
      ATLAS_MATCH_TIMING: "true",
    });
    const app = createApp(config, {
      assessmentWriter,
      publicDictionaryFetch: Object.assign(
        async (input: string | URL | Request) => {
          const word = new URL(input instanceof Request ? input.url : input).pathname
            .split("/")
            .at(-1);
          if (word !== "harbor" && word !== "acquire") return Response.json({}, { status: 404 });
          return Response.json({
            word,
            entries: [
              {
                language: { code: "en" },
                partOfSpeech: word === "harbor" ? "noun" : "verb",
                senses: [
                  {
                    translations: [
                      {
                        language: { code: "tr" },
                        word: word === "harbor" ? "liman" : "elde etmek",
                      },
                    ],
                  },
                ],
              },
            ],
            source: {
              url: "https://en.wiktionary.org/wiki/" + word,
              license: {
                name: "CC BY-SA 4.0",
                url: "https://creativecommons.org/licenses/by-sa/4.0/",
              },
            },
          });
        },
        { preconnect: () => {} },
      ),
    });
    function api(path: string, init: RequestInit) {
      const signal = init.signal ?? AbortSignal.timeout(20_000);
      return app(new Request("http://127.0.0.1" + path, { ...init, signal }));
    }
    let check = "Auth and application word routes";
    try {
      expect(await (await api("/api/ready", {})).json()).toEqual({ status: "ready" });
      const [a, b] = await Promise.all([localAccount(), localAccount()]);
      if (!serviceKey) throw new Error("Synthetic service key required");
      if (process.env.ATLAS_QUEUE_BENCHMARK === "1") {
        const legacyModule = process.env.ATLAS_QUEUE_LEGACY_APP;
        const webLegacy = process.env.ATLAS_QUEUE_WEB_LEGACY;
        const webCandidate = process.env.ATLAS_ISOLATED_WEB_BUILD;
        if (!legacyModule || !webLegacy || !webCandidate)
          throw new Error("Queue fixture inputs missing");
        const { createApp: createLegacyApp } = (await import(legacyModule)) as {
          createApp: typeof createApp;
        };
        const { createAssessmentWriter: createLegacyWriter } = (await import(
          join(dirname(legacyModule), "features/learning/assessment-writer.ts")
        )) as { createAssessmentWriter: typeof createAssessmentWriter };
        const legacyWriter = createLegacyWriter(serviceUrl);
        check = "paired Chromium training queue";
        try {
          await verifyLearningQueue(
            pg,
            gateway.url.href,
            { app, web: webCandidate },
            { app: createLegacyApp(config, { assessmentWriter: legacyWriter }), web: webLegacy },
            [a, b],
          );
        } finally {
          await legacyWriter.close();
        }
        return;
      }
      if (
        process.env.ATLAS_ISOLATED_WEB_BUILD &&
        !removalOnly &&
        process.env.ATLAS_ISOLATED_WORD_DELETION_ONLY !== "1"
      ) {
        if (process.env.ATLAS_ISOLATED_STUDY_ENTRY_ONLY !== "1") {
          const [learner, outsider] = await Promise.all([localAccount(), localAccount()]);
          const unexpectedAi = () => {
            throw new Error("Unexpected AI route in the synthetic fixture");
          };
          const fixtureApp = createApp(
            { ...config, GEMINI_KEYS: ["local-fixture"] },
            {
              assessmentWriter,
              generate: unexpectedAi,
              generateList: unexpectedAi,
              generateChat: unexpectedAi,
              generateNamed: async (words, config, signal, _gemini, _dictionary, senses) => {
                assert.deepEqual([...words].sort(), ["Consolidate", "Hello", "Hi"]);
                const examples = dayStudyFallbackWords.map(
                  (
                    { word, partOfSpeech, meanings, alternatives, usageNote, cefr, examples },
                    index,
                  ) => ({
                    word,
                    partOfSpeech,
                    meanings,
                    alternatives,
                    usageNote,
                    cefr,
                    examples: examples.map(
                      ({ sentence, translation, difficulty, translationFocus }) => ({
                        sentence: "Marker " + (index + 18) + ": " + sentence,
                        translation,
                        difficulty,
                        translationFocus,
                      }),
                    ),
                  }),
                );
                const gemini = (async () =>
                  Response.json({
                    candidates: [
                      {
                        finishReason: "STOP",
                        content: { parts: [{ text: JSON.stringify({ suggestions: examples }) }] },
                      },
                    ],
                  })) as unknown as typeof fetch;
                const dictionary = (async () =>
                  new Response(null, { status: 404 })) as unknown as typeof fetch;
                return generateNamedWordsWithDictionary(
                  words,
                  config,
                  signal,
                  gemini,
                  dictionary,
                  senses,
                );
              },
            },
          );
          await verifyLearningMvp(
            pg,
            gateway.url.href,
            fixtureApp,
            process.env.ATLAS_ISOLATED_WEB_BUILD,
            learner,
            outsider,
          );
          if (process.env.ATLAS_ISOLATED_LEARNING_MVP_ONLY === "1") return;
        }
        const entryAccount = await localAccount();
        await verifyStudyDayEntry(
          pg,
          gateway.url.href,
          app,
          entryAccount,
          process.env.ATLAS_ISOLATED_WEB_BUILD,
        );
        if (process.env.ATLAS_ISOLATED_STUDY_ENTRY_ONLY === "1") return;
      }
      if (process.env.ATLAS_ISOLATED_WORD_DELETION_ONLY !== "1")
        await verifyControlCenter(gateway.url.href, a, b, serviceKey);
      if (
        process.env.ATLAS_ISOLATED_WEB_BUILD &&
        process.env.ATLAS_ISOLATED_WORD_DELETION_ONLY !== "1"
      ) {
        const learner = await localAccount();
        const practice = Array.from({ length: 20 }, (_, index) => {
          const word = "Atlasword" + String.fromCharCode(97 + index);
          const meaning = "Sentetik anlam " + index;
          return {
            word,
            meaning,
            input: {
              meanings: [meaning],
              alternatives: index === 19 ? ["compass"] : [],
              partOfSpeech: "Noun",
              cefr: "B2",
              usageNote: "Sentetik çalışma.",
              examples: Array.from({ length: 5 }, (_, example) => ({
                sentence: `Marker ${index} includes ${word} and acquire, harbor, compass in sentence ${example}.`,
                translation: `${meaning} örneği ${example}.`,
                difficulty: ["easy", "easy", "medium", "yds", "yds"][example],
                translationFocus: [meaning],
              })),
            },
          };
        });
        for (const row of practice) {
          await pg`insert into public.words(user_id,word,content) values(${learner.id}::uuid,${row.word},${row.input}::jsonb)`;
        }
        const sessionId = await verifyDevices(
          process.env.ATLAS_ISOLATED_WEB_BUILD,
          gateway.url.href,
          app,
          learner.credentials,
          learner.id,
          practice.map(({ word, meaning }) => ({ word, meaning })),
          b.token,
        );
        const [record] = await pg`
          select l.scores, s.completed_at is not null as finished, s.snapshot->>'saved' as saved,
            (select count(*)::int from public.words where user_id=${learner.id}::uuid and score=100) as graded,
            (select count(*)::int from public.daily_word_completions where user_id=${learner.id}::uuid) as progress,
            (select count(*)::int from public.completed_goal_days where user_id=${learner.id}::uuid and goal=20) as goals
          from public.learning_results l join public.learning_sessions s on s.id=l.session_id
          where l.session_id=${sessionId}::uuid and l.user_id=${learner.id}::uuid`;
        expect(record).toMatchObject({
          finished: true,
          saved: "true",
          graded: 20,
          progress: 20,
          goals: 1,
        });
        expect(record.scores).toHaveLength(20);
        expect(record.scores.every(({ score }: { score: number }) => score === 100)).toBe(true);
        console.log(
          "PASS Chromium 20 words, four groups, all assessment stages and PostgreSQL result/history/goal",
        );
      }
      const suffix = crypto.randomUUID().slice(0, 8);
      function input(name: string) {
        const word = name + suffix;
        return {
          word,
          meanings: ["sentetik anlam " + name],
          usageNote: "İlk sentetik not",
          score: 99,
          examples: Array.from({ length: 5 }, (_, i) => ({
            sentence: "Marker " + name + " uses " + word + " in example " + i + ".",
            translation: "Sentetik çeviri.",
          })),
        };
      }
      async function create(name: string, token: string) {
        const response = await api(
          "/api/words",
          json("POST", { ...input(name), srs: { interval: 12 } }, token),
        );
        expect(response.status).toBe(200);
        const word = wordEntrySchema.parse(await response.json());
        expect(word.score).toBe(0);
        return word;
      }
      async function removeFixtureWord(id: string) {
        // Set up a missing word for learning integrity assertions during the learning fixture.
        const deleted =
          await pg`delete from public.words where id=${id}::uuid and user_id=${a.id}::uuid returning id`;
        expect(deleted).toEqual([{ id }]);
      }
      const first = await create("Evaluate", a.token);
      const other = await create("Measure", b.token);
      const rows = await pg`select content from public.words where id = ${first.id}::uuid`;
      expect(rows[0].content).not.toHaveProperty("srs");
      expect(rows[0].content).not.toHaveProperty("score");
      expect(
        (await api("/api/words/import", json("POST", [input("Import")], a.token))).status,
      ).toBe(200);
      const [imported] =
        await pg`select id,score from public.words where word = ${"Import" + suffix}`;
      expect(imported.score).toBe(0);
      expect(
        (await api("/api/words/scores", json("PUT", [{ id: first.id, score: 100 }], a.token)))
          .status,
      ).toBe(410);
      expect(
        (
          await api(
            "/api/words/" + first.id,
            json("PATCH", { score: 100 }, a.token, first.updatedAt),
          )
        ).status,
      ).toBe(400);
      console.log("PASS forged score API, POST, PATCH, and import");

      check = "PostgREST protected mutations";
      const deniedRequests = [
        ["PATCH", "/words?id=eq." + first.id, { score: 100 }],
        ["PATCH", "/words?id=eq." + first.id, { content: { score: 100 } }],
        ["PATCH", "/words?id=eq." + first.id, { content: { srs: { interval: 999 } } }],
        ["POST", "/words", { word: "Forged", user_id: a.id, score: 100 }],
        ["POST", "/learning_sessions", { id: crypto.randomUUID(), user_id: a.id, snapshot: {} }],
        [
          "POST",
          "/learning_results",
          { session_id: crypto.randomUUID(), user_id: a.id, scores: [] },
        ],
        [
          "POST",
          "/daily_word_completions",
          { user_id: a.id, day: "2026-11-24", word_id: first.id },
        ],
        ["POST", "/completed_goal_days", { user_id: a.id, day: "2026-11-24", goal: 10 }],
        ["POST", "/rpc/apply_word_scores", { p_scores: [{ id: first.id, score: 100 }] }],
        ["POST", "/rpc/complete_learning_session", { p_id: first.id, p_scores: [] }],
        [
          "POST",
          "/rpc/save_learning_session",
          { p_id: first.id, p_snapshot: {}, p_expected_revision: 0 },
        ],
        [
          "POST",
          "/rpc/atlas_finish_learning_session",
          { p_user: a.id, p_id: first.id, p_revision: 1 },
        ],
      ] as const;
      await Promise.all(
        deniedRequests.map(async ([method, path, payload]) => {
          const response = await fetch(rest + path, json(method, payload, a.token));
          expect([401, 403, 404]).toContain(response.status);
        }),
      );
      expect((await fetch(rest + "/words", json("GET", undefined))).ok).toBe(false);
      expect(
        await (
          await fetch(rest + "/words?id=eq." + first.id, json("GET", undefined, b.token))
        ).json(),
      ).toEqual([]);
      check = "independent PostgreSQL writer roles";
      const [identity] = await writerA`select current_user as role, pg_backend_pid() as pid`;
      const [identityB] = await writerB`select current_user as role, pg_backend_pid() as pid`;
      expect(identity.role).toBe("atlas_assessment_api");
      expect(identity.pid).not.toBe(identityB.pid);
      const directWrite = async () =>
        await writerA`update public.words set score=100 where id=${first.id}::uuid`;
      await expect(directWrite()).rejects.toMatchObject({ errno: "42501" });
      console.log(
        "PASS two Auth roles, anonymous, writer least privilege, RLS, direct DML and RPC",
      );

      check = "legitimate word and goal mutations";
      const inputUpdate = { ...input("Evaluate"), usageNote: "İkinci sekmenin notu", score: 100 };
      const updated = await api(
        "/api/words/" + first.id,
        json("PUT", inputUpdate, a.token, first.updatedAt),
      );
      expect(updated.status).toBe(200);
      const secondTab = wordEntrySchema.parse(await updated.json());
      expect(secondTab.score).toBe(0);
      expect((await api("/api/account/goal", json("PUT", { goal: 10 }, a.token))).status).toBe(200);
      check = "versioned word deletion";
      const deleteBatch = (items: unknown, token = a.token) =>
        api("/api/words/bulk", json("DELETE", items, token));
      const removeOne = (id: string, version: string, token = a.token) =>
        api("/api/words/" + id, json("DELETE", undefined, token, version));
      async function deletionConflict(response: Response) {
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: "WORD_DELETE_CONFLICT" });
      }
      const legacy = await deleteBatch([first.id]);
      expect(legacy.status).toBe(428);
      expect((await api("/api/words/" + first.id, json("DELETE", undefined, a.token))).status).toBe(
        428,
      );
      await deletionConflict(await removeOne(first.id, first.updatedAt));
      await deletionConflict(await removeOne(first.id, secondTab.updatedAt, b.token));
      await deletionConflict(await removeOne(crypto.randomUUID(), first.updatedAt));
      const direct = await fetch(
        rest + "/words?id=eq." + first.id,
        json("DELETE", undefined, a.token),
      );
      expect(direct.status).toBe(403);
      const previousWordApp = process.env.ATLAS_ISOLATED_PREVIOUS_WORD_APP;
      if (previousWordApp) {
        const { createApp: createPreviousApp } = (await import(previousWordApp)) as {
          createApp: typeof createApp;
        };
        const previous = createPreviousApp(config, { assessmentWriter });
        const response = await previous(
          new Request("http://127.0.0.1/api/words/bulk", json("DELETE", [first.id], a.token)),
        );
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: "WORD_DELETE_UNAVAILABLE" });
        expect(
          (
            await previous(
              new Request("http://127.0.0.1/api/words", json("GET", undefined, a.token)),
            )
          ).status,
        ).toBe(200);
        console.log("PASS exact previous backend rollback on the hardened database");
      }

      const batch = await pg`insert into public.words(user_id,word)
        select ${a.id}::uuid, ${"DeleteFixture" + suffix} || i from generate_series(1,500) i
        returning id, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt"`;
      const own = batch as { id: string; updatedAt: string }[];
      let [single] = await pg`select id, to_char(updated_at at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt" from public.words where id=${imported.id}::uuid`;
      const planned = [own[0].id, own[1].id];
      const savePlan = await api(
        "/api/account/plan",
        json(
          "PUT",
          {
            owner: a.id,
            revision: 0,
            command: crypto.randomUUID(),
            plan: { size: 10, groups: [{ day: 1, words: [planned[0]] }], exclusions: [planned[1]] },
          },
          a.token,
        ),
      );
      expect(savePlan.status).toBe(200);
      async function snapshot() {
        const [row] = await pg`select
          (select jsonb_agg(to_jsonb(w) order by id) from public.words w where user_id=${a.id}::uuid) as words,
          (select to_jsonb(p) from atlas_account.plans p where user_id=${a.id}::uuid) as plan,
          (select revision from atlas_account.library_versions where user_id=${a.id}::uuid) as library,
          (select jsonb_agg(to_jsonb(r)) from public.learning_results r where user_id=${a.id}::uuid) as history`;
        return row;
      }
      const before = await snapshot();
      expect((await deleteBatch([...own, single])).status).toBe(422);
      expect((await deleteBatch([own[0], own[0]])).status).toBe(422);
      for (const item of [
        { id: other.id, updatedAt: other.updatedAt },
        { id: crypto.randomUUID(), updatedAt: first.updatedAt },
        { id: first.id, updatedAt: first.updatedAt },
      ])
        await deletionConflict(await deleteBatch([own[0], item]));
      expect(await snapshot()).toEqual(before);

      const observer = new SQL(localDatabase(adminUrl, "supabase_admin"), options);
      let racingDelete: Promise<Response> | undefined;
      try {
        await pg.begin(async (tx) => {
          await tx`update public.words set content = content || '{"usageNote":"Concurrent edit"}'::jsonb
            where id=${single.id}::uuid`;
          racingDelete = deleteBatch([own[0], single]);
          for (let attempt = 0; attempt < 50; attempt++) {
            const [state] = await observer`select exists(select from pg_stat_activity
              where wait_event_type='Lock' and query like '%atlas_delete_words%') as waiting`;
            if (state.waiting) return;
            await Bun.sleep(30);
          }
          throw new Error("The concurrent deletion did not wait on the uncommitted edit");
        });
        if (!racingDelete) throw new Error("Concurrent delete was not sent");
        await deletionConflict(await racingDelete);
      } finally {
        await observer.close();
      }
      const afterRace = await snapshot();
      expect(afterRace.plan).toEqual(before.plan);
      expect(afterRace.history).toEqual(before.history);
      expect(afterRace.words).toHaveLength(before.words.length);
      expect(
        afterRace.words.find(({ id }: { id: string }) => id === single.id).content.usageNote,
      ).toBe("Concurrent edit");
      expect(BigInt(afterRace.library)).toBe(BigInt(before.library) + 1n);
      [single] = await pg`select id, to_char(updated_at at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt" from public.words where id=${single.id}::uuid`;

      const singleResult = await removeOne(single.id, single.updatedAt);
      expect(singleResult.status).toBe(200);
      expect(await singleResult.json()).toEqual({ deleted: 1 });
      await deletionConflict(await removeOne(single.id, single.updatedAt));
      const bulkResult = await deleteBatch(own);
      expect(bulkResult.status).toBe(200);
      expect(await bulkResult.json()).toEqual({ deleted: 500 });
      await deletionConflict(await deleteBatch(own));
      const after = await snapshot();
      expect(after.words).toHaveLength(1);
      expect(after.words[0].id).toBe(first.id);
      expect(after.plan.revision).toBe(before.plan.revision + 1);
      expect(after.plan.document).toEqual({
        size: 10,
        groups: [{ day: 1, words: [] }],
        exclusions: [],
      });
      expect(after.history).toEqual(before.history);
      const [remainingOther] =
        await pg`select id, score from public.words where id=${other.id}::uuid`;
      expect(remainingOther).toEqual({ id: other.id, score: 0 });
      const rpc = (items: unknown, token?: string) =>
        fetch(rest + "/rpc/atlas_delete_words", json("POST", { p_items: items }, token));
      expect((await rpc([own[0]])).ok).toBe(false);
      expect((await rpc([{ id: other.id, updatedAt: other.updatedAt }], a.token)).status).toBe(409);
      expect((await rpc([...own, single], a.token)).ok).toBe(false);
      const staleTask = start([{ ...secondTab, id: single.id }]);
      const saveStaleTask = async () =>
        await writerA`select public.atlas_store_learning_session(${a.id}::uuid, ${staleTask.id}::uuid,
          ${{ ...staleTask, tutorial: false }}::jsonb, 0, false)`;
      await expect(saveStaleTask()).rejects.toMatchObject({ errno: "PT409" });
      if (process.env.ATLAS_ISOLATED_WEB_BUILD) {
        const browserWord = await create("BrowserDelete", a.token);
        const browserWordTwo = await create("BrowserDeleteTwo", a.token);
        const browserSingle = await create("BrowserSingleDelete", a.token);
        await runBrowser(
          process.env.ATLAS_ISOLATED_WEB_BUILD,
          gateway.url.href,
          app,
          "./deletion-safety.worker.mjs",
          {
            credentials: a.credentials,
            words: [browserWord.word, browserWordTwo.word],
            single: browserSingle.word,
          },
        );
        const [remaining] = await pg`select count(*)::int as count from public.words
          where user_id=${a.id}::uuid`;
        expect(remaining.count).toBe(1);
        console.log(
          "PASS Chromium account single and bulk delete with reload and verified PostgreSQL rows",
        );
      }
      console.log(
        "PASS word deletion: 1/500/501, counts, repeat, isolation, conflict rollback, in-flight edit and plan references",
      );
      if (process.env.ATLAS_ISOLATED_WORD_DELETION_ONLY === "1") return;
      // Later fixture stages independently create their own plan.
      await pg`delete from atlas_account.plans where user_id=${a.id}::uuid`;

      function start(words: WordEntry[]): GameSession {
        return {
          ...createAssessmentSnapshot(words, 5, crypto.randomUUID()),
          assessmentActions: [],
        };
      }
      check = "assessment validation and RLS";
      const picked = start([secondTab]);
      const put = (snapshot: GameSession, revision: number, token = a.token) =>
        api("/api/learning/session", json("PUT", { snapshot, revision }, token));
      const finish = (id: string, revision: number, token = a.token) =>
        api("/api/learning/sessions/" + id + "/complete", json("POST", { revision }, token));
      expect((await put(start([other]), 0)).status).toBe(404);
      expect(
        (
          await put(
            { ...picked, assessmentActions: [{ type: "answer", choice: "wrong phase" }] },
            0,
          )
        ).status,
      ).toBe(400);
      const fake = {
        ...picked,
        phase: "complete" as const,
        queue: [],
        assessment: {
          [first.id]: {
            matchingDone: true,
            matchingErrors: 0,
            meaning: { correct: true, confidence: 20 as const },
            context: { correct: true, confidence: 20 as const },
          },
        },
      };
      const saved = await put(fake, 0);
      expect(saved.status).toBe(200);
      const { revision: started } = await saved.json();
      expect(
        (
          await put(
            { ...picked, assessmentActions: [{ type: "answer", choice: "wrong phase" }] },
            started,
          )
        ).status,
      ).toBe(400);
      expect((await finish(picked.id, started)).status).toBe(400);
      expect((await finish(picked.id, started, b.token)).status).toBe(404);
      console.log("PASS foreign word, foreign session, forged snapshot and out-of-order response");

      check = "stale revision and atomic failure";
      const completed = played(picked);
      const update = await put(completed, started);
      expect(update.status).toBe(200);
      const { revision } = await update.json();
      expect((await finish(picked.id, started)).status).toBe(409);
      const legacyFinished = await finish(picked.id, revision);
      expect(legacyFinished.status).toBe(200);
      expect(await legacyFinished.json()).toEqual({ scores: [], practiceOnly: true });

      check = "private online assessment, reconnect and atomic completion";
      const root = "/api/learning/online";
      const revised = await create("Revise", a.token);
      const removed = await create("Remove", a.token);
      const candidates = [secondTab, revised, removed];
      const startBody = {
        command: crypto.randomUUID(),
        words: candidates.map(({ id }) => id),
        batchSize: 5,
      };
      expect(
        (await api(root, json("POST", { ...startBody, words: [other.id] }, a.token))).status,
      ).toBe(404);
      const [opening, competingStart] = await Promise.all(
        [a.token, a.token].map((token) => api(root, json("POST", startBody, token))),
      );
      expect(opening.status).toBe(200);
      expect(competingStart.status).toBe(200);
      const startTiming = [opening, competingStart]
        .map((reply) => reply.headers.get("server-timing"))
        .find((timing) => timing?.includes("assessment_write;dur="));
      expect(startTiming).toBeDefined();
      for (const phase of [
        "auth",
        "live_session",
        "assessment_read",
        "start_words",
        "start_lock",
        "transaction",
        "http",
      ])
        expect(startTiming).toContain(phase + ";dur=");
      let view: OnlineView = await opening.json();
      expect(await competingStart.json()).toEqual(view);
      const competingCommand = { ...startBody, command: crypto.randomUUID() };
      expect((await api(root, json("POST", competingCommand, a.token))).status).toBe(409);
      const route = root + "/" + view.id;
      expect((await api(route, json("GET", undefined, b.token))).status).toBe(404);
      const device = (await a.secondSession()).access_token;
      const resume = await api(root, json("GET", undefined, device));
      expect(resume.headers.get("server-timing")).toContain("assessment_read;dur=");
      expect(await resume.json()).toEqual({ current: view });
      const receiptRoute = `${root}?receipt=${view.id}`;
      expect(await (await api(receiptRoute, json("GET", undefined, b.token))).json()).toEqual({
        current: null,
        receiptChecked: true,
      });
      expect(
        await (
          await api(`${root}?receipt=${crypto.randomUUID()}`, json("GET", undefined, device))
        ).json(),
      ).toEqual({ current: view, receiptChecked: true });
      const replayStart = await api(root, json("POST", startBody, a.token));
      expect(await replayStart.json()).toEqual(view);
      const [startedOnce] = await pg`select count(*)::int as count
        from atlas_account.online_assessments where user_id=${a.id}::uuid and start_command=${startBody.command}::uuid`;
      expect(startedOnce.count).toBe(1);
      expect(
        (await fetch(rest + "/rpc/atlas_online_assessment_active", json("POST", {}, a.token)))
          .status,
      ).toBe(200);
      const [beforeRevision] =
        await pg`select updated_at::text as value from public.words where id=${revised.id}::uuid`;
      expect(
        (
          await api(
            "/api/words/" + revised.id,
            json("PATCH", { usageNote: "Edited from the other device" }, device, revised.updatedAt),
          )
        ).status,
      ).toBe(200);
      const duringStudy = await removeOne(removed.id, removed.updatedAt, device);
      expect(duringStudy.status).toBe(409);
      expect(await duringStudy.json()).toMatchObject({ code: "WORD_DELETE_ACTIVE" });
      await removeFixtureWord(removed.id);
      const [afterRevision] =
        await pg`select updated_at::text as value from public.words where id=${revised.id}::uuid`;
      expect(afterRevision.value).not.toBe(beforeRevision.value);
      for (let step = 0; view.status === "active" && step < 60; step += 1) {
        for (const field of [
          "words",
          "state",
          "queue",
          "assessment",
          "correct",
          "answer",
          "seed",
        ]) {
          expect(view).not.toHaveProperty(field);
        }
        if (view.choices?.some((option) => !option.side) && view.feedback !== undefined) {
          expect(view.answerFeedback?.selected).toEqual(expect.any(String));
          expect(view.choices.some((option) => option.text === view.answerFeedback?.correct)).toBe(
            true,
          );
        } else {
          expect(view.answerFeedback).toBeUndefined();
        }
        let action: OnlineAction;
        if (view.confidence) action = { kind: "confidence", value: 0 };
        else if (view.next) action = { kind: "next" };
        else if (view.matchPair) {
          const left = view.choices?.find((entry) => entry.side === "left" && !entry.matched);
          const meaning = candidates.find((entry) => entry.word === left?.text)?.meanings[0];
          const right = view.choices?.find(
            (entry) => entry.side === "right" && entry.text === meaning,
          );
          assert(left && right);
          const pair: OnlineAction = { kind: "match-pair", left: left.token, right: right.token };
          for (const [token, command, expected] of [
            [a.token, { ...pair, left: right.token, right: left.token }, 400],
            [b.token, pair, 404],
          ] as const) {
            expect(
              (
                await api(
                  route,
                  json(
                    "POST",
                    {
                      command: crypto.randomUUID(),
                      revision: view.revision,
                      action: command,
                    },
                    token,
                  ),
                )
              ).status,
            ).toBe(expected);
          }
          action = pair;
        } else {
          const selected = view.choices?.find((entry) => entry.side === "left" && entry.selected);
          const contextual = view.phase.endsWith("context");
          const prompt = view.prompt;
          if (contextual) assert(prompt);
          const correct = view.phase.endsWith("matching")
            ? candidates.find((entry) => entry.word === selected?.text)?.meanings[0]
            : contextual
              ? candidates.find((entry) => entry.word.startsWith(prompt?.split(" ")[1] ?? ""))?.word
              : candidates.find((entry) => entry.word === view.prompt)?.meanings[0];
          const choice = view.choices?.find((item) =>
            view.phase.endsWith("matching") && !selected
              ? item.side === "left" && !item.matched
              : item.text === correct,
          );
          if (!choice) throw new Error("Missing synthetic assessment option for " + view.phase);
          action = { kind: "choose", token: choice.token };
        }
        const command = { command: crypto.randomUUID(), revision: view.revision, action };
        if (view.phase === "final-context" && view.done === 2 && action.kind === "next") {
          await pg.unsafe(
            "create function public.atlas_test_abort_result() returns trigger language plpgsql as $$ begin raise exception 'synthetic write failure'; end; $$",
          );
          try {
            await pg.unsafe(
              "create trigger atlas_test_abort_result before insert on public.learning_results for each row execute function public.atlas_test_abort_result()",
            );
            expect((await api(route, json("POST", command, a.token))).status).toBe(503);
          } finally {
            await pg.unsafe(
              "drop trigger if exists atlas_test_abort_result on public.learning_results",
            );
            await pg.unsafe("drop function public.atlas_test_abort_result()");
          }
          const same = await api(route, json("GET", undefined, device));
          expect(await same.json()).toEqual(view);
          const results = await Promise.all(
            [a.token, device].map((token) => api(route, json("POST", command, token))),
          );
          const finalized = results.map((result) => result.headers.get("server-timing") ?? "");
          const committed = finalized.find((value) =>
            value.includes("result_store_and_score;dur="),
          );
          expect(committed).toContain("assessment_read;dur=");
          expect(committed).not.toContain("assessment_lock;dur=");
          expect(committed).not.toContain("transaction;dur=");
          console.log("LOCAL ranked completion timing", committed);
          expect(
            finalized.filter((value) => value.includes("result_store_and_score;dur=")),
          ).toHaveLength(1);
          expect(finalized.filter((value) => value.includes("result_read;dur="))).toHaveLength(1);
          for (const result of results) {
            expect(result.status).toBe(200);
            const finished: OnlineView = await result.json();
            expect(finished.status).toBe("complete");
            const grades = new Map(finished.results?.map((entry) => [entry.word, entry.score]));
            expect(grades.get(secondTab.word)).toBe(88);
            expect(grades.get(revised.word)).toBeNull();
            expect(grades.get(removed.word)).toBeNull();
            view = finished;
          }
        } else if (action.kind === "match-pair") {
          const [firstReply, replay] = await Promise.all(
            [a.token, device].map((token) => api(route, json("POST", command, token))),
          );
          expect(firstReply.status).toBe(200);
          expect(replay.status).toBe(200);
          view = await firstReply.json();
          expect(await replay.json()).toEqual(view);
          expect(view.revision).toBe(command.revision + 1);
          expect(firstReply.headers.get("server-timing")).toContain("assessment_read;dur=");
          expect(
            (await api(route, json("POST", { ...command, command: crypto.randomUUID() }, device)))
              .status,
          ).toBe(409);
        } else {
          const result = await api(route, json("POST", command, a.token));
          if (result.status !== 200)
            throw new Error("Assessment step " + view.phase + ": " + (await result.text()));
          view = await result.json();
          const stale = { ...command, command: crypto.randomUUID() };
          expect((await api(route, json("POST", stale, device))).status).toBe(409);
        }
      }
      expect(view.status).toBe("complete");
      const [count] = await pg`
        select (select count(*)::int from public.learning_results where session_id=${view.id}::uuid) results,
        (select count(*)::int from public.daily_word_completions where user_id=${a.id}::uuid) progress`;
      expect(count).toEqual({ results: 1, progress: 1 });
      console.log(
        "PASS private online questions, second-device reconnect, rollback and idempotent completion",
      );

      const replayed = await api(route, json("GET", undefined, device));
      expect(replayed.headers.get("server-timing")).toContain("result_read;dur=");
      expect(await replayed.json()).toEqual(view);
      expect(await (await api(receiptRoute, json("GET", undefined, device))).json()).toEqual({
        current: view,
        receiptChecked: true,
      });
      expect(await (await api(receiptRoute, json("GET", undefined, b.token))).json()).toEqual({
        current: null,
        receiptChecked: true,
      });
      const [wordAfter] =
        await pg`select score,content->>'usageNote' as note from public.words where id=${revised.id}::uuid`;
      expect(wordAfter).toEqual({ score: 0, note: "Edited from the other device" });
      const [written] =
        await pg`select scores from public.learning_results where session_id=${view.id}::uuid`;
      expect(written.scores).toEqual([{ id: first.id, score: 88 }]);
      await removeFixtureWord(revised.id);

      check = "online cancellation and expiry";
      const additional = await create("Resume", a.token);
      const begin = () =>
        api(
          root,
          json(
            "POST",
            { ...startBody, words: [additional.id], command: crypto.randomUUID() },
            device,
          ),
        );
      const older = { ...start([additional]), assessmentActions: undefined };
      const newer = { ...start([additional]), assessmentActions: undefined };
      expect((await put(older, 0)).status).toBe(200);
      expect((await put(newer, 0)).status).toBe(200);
      await pg`update public.learning_sessions set updated_at=now()-interval '1 day' where id=${older.id}::uuid`;
      const active = await begin();
      expect(active.status).toBe(200);
      const run: OnlineView = await active.json();
      const cancelPath = root + "/" + run.id;
      const cancelBody = {
        command: crypto.randomUUID(),
        revision: run.revision,
        action: { kind: "cancel" },
      };
      const cancel = await api(cancelPath, json("POST", cancelBody, device));
      expect(cancel.status).toBe(200);
      const cancelled = await cancel.json();
      expect(cancelled.status).toBe("cancelled");
      expect(await (await api(cancelPath, json("POST", cancelBody, a.token))).json()).toEqual(
        cancelled,
      );
      const account = (token: string, draft: string) =>
        api("/api/account", {
          method: "GET",
          headers: { authorization: "Bearer " + token, "X-Atlas-Draft": draft },
        });
      const stillActive = "/api/lexicon/preview?word=resume";
      expect((await api(stillActive, json("GET", undefined, device))).status).toBe(409);
      expect(await (await account(device, newer.id)).json()).toMatchObject({
        session: { snapshot: { id: newer.id } },
      });
      const retired = { ...newer, discarded: true as const };
      expect(await (await put(retired, 1, device)).json()).toEqual({ revision: 2 });
      expect(await (await put(retired, 1)).json()).toEqual({ revision: 2 });
      expect((await put(newer, 2)).status).toBe(409);
      const nextLegacy = await (await account(a.token, newer.id)).json();
      expect(nextLegacy).toMatchObject({
        cancelledDraft: newer.id,
        session: { snapshot: { id: older.id } },
      });
      expect((await (await account(b.token, newer.id)).json()).cancelledDraft).toBeUndefined();
      expect((await api(stillActive, json("GET", undefined, device))).status).toBe(409);
      expect((await put({ ...older, discarded: true }, 1, a.token)).status).toBe(200);
      expect((await api(stillActive, json("GET", undefined, device))).status).toBe(200);
      console.log(
        "PASS online and two legacy tasks, stale-device receipt, revocation and final Inspector reopening",
      );
      const newRun: OnlineView = await (await begin()).json();
      await pg`update atlas_account.online_assessments set expires_at=now()-interval '1 second' where id=${newRun.id}::uuid`;
      const expired = await api(
        root + "/" + newRun.id,
        json(
          "POST",
          { ...cancelBody, command: crypto.randomUUID(), action: { kind: "next" } },
          device,
        ),
      );
      expect(expired.status).toBe(200);
      expect((await expired.json()).status).toBe("expired");
      expect(await (await api(root, json("GET", undefined, a.token))).json()).toEqual({
        current: null,
      });
      const [remaining] = await pg`select score from public.words where id=${additional.id}::uuid`;
      expect(remaining.score).toBe(0);
      await removeFixtureWord(additional.id);

      check = "scored day restudy is ready, assigned and counted once";
      const owned = input("Restudy");
      const meaning = owned.meanings[0];
      const legacyWord = {
        ...owned,
        examples: owned.examples.map((example, index) => ({
          ...example,
          translation: meaning + " örnek " + index,
        })),
      };
      const [learned] = await pg`insert into public.words(user_id,word,content,score)
        values(${b.id}::uuid,${owned.word},${legacyWord}::jsonb,90) returning id::text`;
      const missingTranslation = input("IncompleteRestudy");
      missingTranslation.examples[0].translation = "";
      const [incomplete] = await pg`insert into public.words(user_id,word,content,score)
        values(${b.id}::uuid,${missingTranslation.word},${missingTranslation}::jsonb,0) returning id::text`;
      const withoutPlan = await api(
        root,
        json(
          "POST",
          {
            command: crypto.randomUUID(),
            words: [learned.id],
            day: 2,
            dayStudy: true,
            batchSize: 5,
          },
          b.token,
        ),
      );
      expect(withoutPlan.status).toBe(400);
      expect(await withoutPlan.json()).toMatchObject({ code: "ASSESSMENT_PLAN_REQUIRED" });
      const saveDay = await api(
        "/api/account/plan",
        json(
          "PUT",
          {
            owner: b.id,
            command: crypto.randomUUID(),
            revision: 0,
            plan: {
              size: 20,
              groups: [{ day: 2, words: [learned.id, incomplete.id] }],
              exclusions: [],
            },
          },
          b.token,
        ),
      );
      expect(saveDay.status).toBe(200);
      const dayStart = (words: string[], day: number, token = b.token, dayStudy = true) =>
        api(
          root,
          json(
            "POST",
            {
              command: crypto.randomUUID(),
              words,
              day: dayStudy ? day : undefined,
              dayStudy: dayStudy ? true : undefined,
              batchSize: 5,
            },
            token,
          ),
        );
      expect((await dayStart([learned.id], 2, a.token)).status).toBe(404);
      const changedDay = await dayStart([learned.id], 3);
      expect(changedDay.status).toBe(400);
      expect(await changedDay.json()).toMatchObject({ code: "ASSESSMENT_DAY_CHANGED" });
      const missingContent = await dayStart([incomplete.id], 2);
      expect(missingContent.status).toBe(400);
      expect(await missingContent.json()).toMatchObject({ code: "ASSESSMENT_CONTENT_INCOMPLETE" });
      const startMilliseconds: number[] = [];
      expect((await dayStart([learned.id], 2, b.token, false)).status).toBe(400);
      for (let attempt = 0; attempt < 2; attempt++) {
        const start = performance.now();
        const response = await dayStart([learned.id], 2);
        startMilliseconds.push(Math.round(performance.now() - start));
        expect(response.status).toBe(200);
        let active: OnlineView = await response.json();
        expect(active).toMatchObject({ status: "active", day: 2, total: 1 });
        const [before] = await pg`select score from public.words where id=${learned.id}::uuid`;
        if (attempt === 0) expect(before.score).toBe(90);
        if (attempt === 0) {
          for (const path of [
            "/api/lexicon/preview?word=restudy",
            "/api/lexicon/inspect?word=restudy",
            "/api/dictionary/turkish?word=restudy",
          ]) {
            const denied = await api(path, json("GET", undefined, b.token));
            expect(denied.status).toBe(409);
            expect(await denied.json()).toMatchObject({ code: "INSPECTOR_ACTIVE_ASSESSMENT" });
          }
        }
        for (let step = 0; active.status === "active" && step < 60; step++) {
          let action: OnlineAction;
          if (active.confidence) action = { kind: "confidence", value: 0 };
          else if (active.next) action = { kind: "next" };
          else {
            const leftSelected = active.choices?.some(
              (item) => item.side === "left" && item.selected,
            );
            const correct = active.choices?.find((item) =>
              item.side
                ? item.side === (leftSelected ? "right" : "left")
                : item.text === (active.phase.endsWith("context") ? owned.word : meaning),
            );
            assert(correct);
            action = { kind: "choose", token: correct.token };
          }
          const changed = await api(
            root + "/" + active.id,
            json(
              "POST",
              { command: crypto.randomUUID(), revision: active.revision, action },
              b.token,
            ),
          );
          expect(changed.status).toBe(200);
          active = await changed.json();
        }
        expect(active.status).toBe("complete");
      }
      console.log("LOCAL scored day-start samples (ms)", startMilliseconds);
      const [restudyCounts] = await pg`
        select
          (select count(*)::int from public.learning_results where user_id=${b.id}::uuid) as history,
          (select count(*)::int from public.daily_word_completions where user_id=${b.id}::uuid and word_id=${learned.id}::uuid) as daily`;
      expect(restudyCounts).toEqual({ history: 2, daily: 1 });
      const [unchanged] = await pg`select content from public.words where id=${learned.id}::uuid`;
      expect(unchanged.content).toEqual(legacyWord);
      const available = await api(
        "/api/lexicon/preview?word=restudy",
        json("GET", undefined, b.token),
      );
      expect(available.status).toBe(200);
      console.log(
        "PASS scored day restudy preserves prior score at start and deduplicates daily progress",
      );

      check = "supported rated sizes and real cloud day clearing";
      const pool = Array.from({ length: 40 }, (_, index) =>
        input("Fixture" + String.fromCharCode(97 + Math.floor(index / 26), 97 + (index % 26))),
      );
      const poolRows = await pg<{ id: string }[]>`
        insert into public.words(user_id,word,content)
        select ${b.id}::uuid, value->>'word', value from jsonb_array_elements(${pool}::jsonb)
        returning id::text`;
      async function replaceDay(revision: number, groupWords: string[], exclusions: string[]) {
        const change = await api(
          "/api/account/plan",
          json(
            "PUT",
            {
              owner: b.id,
              command: crypto.randomUUID(),
              revision,
              plan: {
                size: 40,
                groups: groupWords.length ? [{ day: 2, words: groupWords }] : [],
                exclusions,
              },
            },
            b.token,
          ),
        );
        expect(change.status).toBe(200);
        return (await change.json()).revision as number;
      }
      const poolIds = poolRows.map(({ id }) => id);
      const poolRevision = await replaceDay(1, poolIds, []);
      const startTimings: { size: number; scope: string; durationMs: number }[] = [];
      for (const size of removalOnly ? [] : [1, 5, 10, 20, 40]) {
        for (const dayStudy of [true, false]) {
          const before = performance.now();
          const response = await dayStart(poolIds.slice(0, size), 2, b.token, dayStudy);
          startTimings.push({
            size,
            scope: dayStudy ? "day" : "general",
            durationMs: Math.round(performance.now() - before),
          });
          const resultView = await response.json();
          if (response.status !== 200)
            console.log("LOCAL matrix start rejected", {
              size,
              dayStudy,
              status: response.status,
              code: resultView.code,
            });
          expect(response.status).toBe(200);
          const view: OnlineView = resultView;
          expect(view).toMatchObject({ status: "active", total: size });
          const result = await api(
            root + "/" + view.id,
            json(
              "POST",
              {
                command: crypto.randomUUID(),
                revision: view.revision,
                action: { kind: "cancel" },
              },
              b.token,
            ),
          );
          expect(result.status).toBe(200);
        }
      }
      const clearRevision = await replaceDay(poolRevision, [], poolIds);
      const cleared = await (
        await api("/api/account/plan", json("GET", undefined, b.token))
      ).json();
      expect(cleared).toMatchObject({
        revision: clearRevision,
        plan: { groups: [], exclusions: poolIds },
      });
      const [preservedPool] =
        await pg`select count(*)::int as total, sum(score)::int as score from public.words where user_id = ${b.id}::uuid and lower(word) like 'fixture%'`;
      expect(preservedPool).toEqual({ total: 40, score: 0 });
      const [afterClear] =
        await pg`select count(*)::int as history from public.learning_results where user_id=${b.id}::uuid`;
      expect(afterClear).toEqual({ history: 2 });
      console.log("LOCAL assessment start matrix", JSON.stringify(startTimings));

      check = "atomic day removal with live ownership, receipts and learning races";
      const groupIds = poolIds.slice(0, 2);
      const assignedRevision = await replaceDay(clearRevision, groupIds, poolIds.slice(2));
      const removalRoute = "/api/account/plan/day-removal";
      const previewResponse = await api(removalRoute + "?day=2", json("GET", undefined, b.token));
      expect(previewResponse.status).toBe(200);
      const deletion = await previewResponse.json();
      expect(deletion).toMatchObject({ owner: b.id, day: 2, revision: assignedRevision });
      expect(deletion.words).toHaveLength(2);
      const confirmed = {
        kind: "removeDayWords",
        owner: b.id,
        day: 2,
        revision: assignedRevision,
        libraryRevision: deletion.libraryRevision,
        command: crypto.randomUUID(),
        wordIds: groupIds,
      };
      const remove = (body = confirmed, token = b.token) =>
        api(removalRoute, json("POST", body, token));
      expect((await remove(confirmed, a.token)).status).toBe(403);
      expect((await api(removalRoute, json("POST", confirmed))).status).toBe(401);
      expect((await remove({ ...confirmed, wordIds: [first.id] })).status).toBe(409);
      expect((await remove({ ...confirmed, revision: assignedRevision - 1 })).status).toBe(409);
      expect((await remove({ ...confirmed, libraryRevision: "0" })).status).toBe(409);
      const foreignDirect = await fetch(
        rest + "/rpc/atlas_remove_day_words",
        json(
          "POST",
          {
            p_day: 2,
            p_revision: confirmed.revision,
            p_library_revision: confirmed.libraryRevision,
            p_command: confirmed.command,
            p_word_ids: confirmed.wordIds,
          },
          a.token,
        ),
      );
      expect(foreignDirect.status).toBe(409);
      expect(
        (
          await fetch(
            rest + "/rpc/atlas_remove_day_words",
            json("POST", {
              p_day: 2,
              p_revision: confirmed.revision,
              p_library_revision: confirmed.libraryRevision,
              p_command: confirmed.command,
              p_word_ids: confirmed.wordIds,
            }),
          )
        ).ok,
      ).toBe(false);

      const activeRemovalGuard = await dayStart(groupIds, 2);
      expect(activeRemovalGuard.status).toBe(200);
      const activeRemovalView: OnlineView = await activeRemovalGuard.json();
      const deniedWhileOnline = await remove();
      expect(deniedWhileOnline.status).toBe(409);
      expect(await deniedWhileOnline.json()).toMatchObject({ code: "DAY_REMOVAL_ACTIVE" });
      expect(
        (
          await api(
            root + "/" + activeRemovalView.id,
            json(
              "POST",
              {
                command: crypto.randomUUID(),
                revision: activeRemovalView.revision,
                action: { kind: "cancel" },
              },
              b.token,
            ),
          )
        ).status,
      ).toBe(200);

      const groupWord = wordEntrySchema
        .array()
        .parse(await (await api("/api/words", json("GET", undefined, b.token))).json())
        .find((word) => word.id === groupIds[0]);
      assert(groupWord);
      const staleLegacy = { ...start([groupWord]), assessmentActions: undefined };
      expect((await put(staleLegacy, 0, b.token)).status).toBe(200);
      const deniedWhileLegacy = await remove();
      expect(deniedWhileLegacy.status).toBe(409);
      expect(await deniedWhileLegacy.json()).toMatchObject({ code: "DAY_REMOVAL_ACTIVE" });
      expect((await put({ ...staleLegacy, discarded: true }, 1, b.token)).status).toBe(200);

      await pg.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${b.id}::text, 901))`;
        expect((await remove()).status).toBe(409);
      });
      await pg.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${b.id}::text, 512))`;
        expect((await remove()).status).toBe(409);
      });

      // Force a receipt failure after both deletion triggers and the plan update.
      await pg`create function atlas_account.test_reject_day_removal_receipt() returns trigger language plpgsql as $$begin raise exception 'fixture receipt failure'; end$$`;
      await pg`create trigger test_reject_day_removal_receipt before insert on atlas_account.day_removal_receipts for each row execute function atlas_account.test_reject_day_removal_receipt()`;
      try {
        expect((await remove()).status).toBe(503);
        expect(
          await (await api(removalRoute + "?day=2", json("GET", undefined, b.token))).json(),
        ).toEqual(deletion);
      } finally {
        await pg`drop trigger test_reject_day_removal_receipt on atlas_account.day_removal_receipts`;
        await pg`drop function atlas_account.test_reject_day_removal_receipt()`;
      }
      const fresh = await remove();
      expect(fresh.status).toBe(200);
      await fresh.body?.cancel(); // The caller loses the first HTTP receipt.
      const recovered = await remove();
      expect(recovered.status).toBe(200);
      const ack = await recovered.json();
      expect(ack).toMatchObject({
        owner: b.id,
        day: 2,
        removed: 2,
        revision: assignedRevision + 1,
        plan: { groups: [] },
      });
      expect(BigInt(ack.libraryRevision)).toBe(BigInt(confirmed.libraryRevision) + 1n);
      expect((await remove({ ...confirmed, day: 3 })).status).toBe(409);
      const remainingWords = wordEntrySchema
        .array()
        .parse(await (await api("/api/words", json("GET", undefined, b.token))).json());
      expect(remainingWords.some(({ id }) => groupIds.includes(id))).toBe(false);
      const [historyAfterRemoval] = await pg`
        select (select count(*)::int from public.learning_results where user_id=${b.id}::uuid) as history,
               (select count(*)::int from public.daily_word_completions where user_id=${b.id}::uuid) as daily,
               (select count(*)::int from atlas_account.day_removal_receipts where user_id=${b.id}::uuid) as receipts`;
      expect(historyAfterRemoval).toEqual({ history: 2, daily: 1, receipts: 1 });
      const staleNew = { ...staleLegacy, id: crypto.randomUUID() };
      async function storeStale() {
        return await writerA`select public.atlas_store_learning_session(${b.id}::uuid,${staleNew.id}::uuid,${staleNew}::jsonb,0,false)`;
      }
      await expect(storeStale()).rejects.toMatchObject({ errno: "PT409" });
      console.log(
        "PASS atomic day removal: ownership, active legacy and online guards, stale revisions, rollback, lost reply and history",
      );

      if (removalOnly) return;

      check = "concurrent word edit and legacy compatibility";
      const stale = await api(
        "/api/words/" + first.id,
        json(
          "PATCH",
          { examples: [{ sentence: "Changed", translation: "Eski sekme" }] },
          a.token,
          first.updatedAt,
        ),
      );
      expect(stale.status).toBe(409);
      const [preserved] =
        await pg`select score,content from public.words where id = ${first.id}::uuid`;
      expect(preserved).toMatchObject({
        score: 88,
        content: { usageNote: inputUpdate.usageNote, examples: secondTab.examples },
      });
      console.log("PASS two-tab score, note and examples preserved through real SQL");

      for (const version of [2, 3] as const) {
        const legacy = { ...fake, id: crypto.randomUUID(), version, assessmentActions: undefined };
        const old = await put(legacy, 0);
        expect(old.status).toBe(200);
        const { revision: oldRevision } = await old.json();
        const result = await finish(legacy.id, oldRevision);
        expect(result.status).toBe(200);
        expect(await result.json()).toEqual({ scores: [], practiceOnly: true });
      }
      const [afterLegacy] = await pg`select score from public.words where id=${first.id}::uuid`;
      expect(afterLegacy.score).toBe(88);
      console.log("PASS legacy v2 and v3 are practice-only");

      check = "account plan, export, deletion gate and session invalidation";
      await pg`insert into public.words(user_id,word) select ${a.id}::uuid,'Library-'||i from generate_series(1,1201)i`;
      const libraryStarted = performance.now();
      const library = await api("/api/words", json("GET", undefined, a.token));
      expect(library.status).toBe(200);
      const entries = wordEntrySchema.array().parse(await library.json());
      expect(entries.length).toBeGreaterThan(1201);
      expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
      console.log(
        "LOCAL library load",
        entries.length,
        "rows",
        Math.round(performance.now() - libraryStarted),
        "ms",
      );
      const excluded = entries.find((entry) => entry.id !== first.id);
      assert(excluded);
      const plan = {
        size: 30,
        groups: [{ day: 60, words: [first.id] }],
        exclusions: [excluded.id],
      };
      const command = { owner: a.id, command: crypto.randomUUID(), revision: 0, plan };
      const replace = (cmd: typeof command) => api("/api/account/plan", json("PUT", cmd, a.token));
      const races = await Promise.all([
        replace(command),
        replace({ ...command, command: crypto.randomUUID(), plan: { ...plan, size: 20 } }),
      ]);
      expect(races.map((r) => r.status).sort()).toEqual([200, 409]);
      const success = races.find((r) => r.status === 200);
      assert(success);
      const winner = await success.json();
      const toDay = {
        owner: a.id,
        command: crypto.randomUUID(),
        revision: 1,
        plan: winner.plan,
        day: 60,
        words: [input("Atomic")],
      };
      for (let i = 0; i < 2; i++) {
        const result = await api("/api/account/plan/import", json("POST", toDay, a.token));
        expect(result.status).toBe(200);
        expect(await result.json()).toMatchObject({ revision: 2, added: 1, duplicates: 0 });
      }
      const confirm = { owner: a.id, confirm: true };
      const exported = await api("/api/account/export", json("POST", confirm, a.token));
      expect(exported.status).toBe(200);
      expect(await exported.json()).toMatchObject({
        format: 1,
        owner: a.id,
        counts: { words: entries.length + 1, plan: 1 },
      });
      expect((await api("/api/account/export", json("POST", confirm, b.token))).status).toBe(403);
      expect((await api("/api/account/delete", json("POST", confirm, a.token))).status).toBe(503);
      // The old array endpoint has a finite transport budget. A modern client can still page.
      await pg`insert into public.words(user_id,word) select ${a.id}::uuid,'Bound-'||i from generate_series(1,20001)i`;
      expect((await api("/api/words", json("GET", undefined, a.token))).status).toBe(413);
      const firstPage = await (
        await api("/api/words/page", json("POST", { cursor: null }, a.token))
      ).json();
      expect(firstPage.words).toHaveLength(128);
      expect(firstPage.total).toBeGreaterThan(20000);
      const nextPage = await (
        await api("/api/words/page", json("POST", { cursor: firstPage.cursor }, a.token))
      ).json();
      expect(nextPage.revision).toBe(firstPage.revision);
      expect(new Set([...firstPage.words, ...nextPage.words].map((row) => row.id)).size).toBe(256);
      expect(
        (await api("/api/words/page", json("POST", { cursor: firstPage.cursor }, b.token))).status,
      ).toBe(403);
      const secondSession = await a.secondSession();
      expect(
        (await api("/api/account/plan", json("GET", undefined, secondSession.access_token))).status,
      ).toBe(200);
      expect((await api("/api/account/revoke", json("POST", confirm, a.token))).status).toBe(200);
      expect(
        (await api("/api/account/plan", json("GET", undefined, secondSession.access_token))).status,
      ).toBe(401);
      expect(
        (
          await fetch(
            auth + "/token?grant_type=refresh_token",
            json("POST", { refresh_token: secondSession.refresh_token }),
          )
        ).ok,
      ).toBe(false);
      expect((await api("/api/words", json("GET", undefined, a.token))).status).toBe(401);
      for (const token of [a.token, secondSession.access_token]) {
        expect((await fetch(rest + "/words", json("GET", undefined, token))).status).toBe(401);
        expect((await fetch(rest + "/rpc/atlas_read_plan", json("POST", {}, token))).status).toBe(
          401,
        );
      }
      expect((await api("/api/words", json("GET", undefined, b.token))).status).toBe(200);
      console.log(
        "PASS large library, plan CAS and replay, owner export, disabled deletion, revoked bearer and second-account isolation",
      );
    } catch (reason) {
      console.error("Failed isolated acceptance group:", check);
      throw reason;
    } finally {
      gateway.stop(true);
      await Promise.allSettled([
        pg.close({ timeout: 2 }),
        writerA.close({ timeout: 2 }),
        writerB.close({ timeout: 2 }),
        assessmentWriter.close(),
      ]);
    }
  },
  // Includes both real Chromium learning journeys and the complete SQL/security matrix.
  315_000,
);
