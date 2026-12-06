import assert from "node:assert/strict";
import type { SQL } from "bun";
import { runBrowser } from "./browser-devices";

type Credential = { email: string; password: string };
type Result = {
  name: string;
  id: string;
  expected: { word: string; score: number }[];
  training: { p95: number };
  final: { p95: number };
  rawUi: { phase: string; kind: string; ms: number }[];
  [key: string]: unknown;
};

export async function verifyLearningMvp(
  pg: SQL,
  gateway: string,
  app: (req: Request) => Promise<Response>,
  directory: string,
  learner: { id: string; token: string; credentials: Credential },
  outsider: { id: string; token: string },
) {
  const names = (
    "abandon absorb accept achieve adapt adjust admire adopt advance advise " +
    "affect allow alter amend announce apply"
  ).split(" ");
  const deck = [];
  for (const [index, word] of names.entries()) {
    const meaning = `Sentetik karşılık ${index}`;
    const content = {
      meanings: [meaning],
      partOfSpeech: "Verb",
      cefr: "B2",
      usageNote: "Yerel değerlendirme örneği.",
      examples:
        index >= 13
          ? []
          : ["easy", "easy", "medium", "yds", "yds"].map((difficulty, example) => ({
              difficulty,
              sentence: `Marker ${index} asks learners to ${word} something in exercise ${example}.`,
              translation: `${meaning} örnek ${example}.`,
              translationFocus: [meaning],
            })),
    };
    const score = index < 2 ? 100 : index < 7 ? 0 : 55;
    const [row] = await pg`insert into public.words (user_id,word,content,score)
      values (${learner.id}::uuid,${word},${content}::jsonb,${score})
      returning id`;
    deck.push({ id: row.id as string, word, meaning, index });
  }
  const past = deck.slice(0, 2);
  const mixed = [...deck.slice(2, 4), ...deck.slice(13)];
  const plan = {
    size: 10,
    groups: [
      { day: 1, words: past.map((w) => w.id) },
      { day: 2, words: mixed.map((w) => w.id) },
      { day: 3, words: deck.slice(4, 13).map((w) => w.id) },
    ],
    exclusions: [],
  };
  const call = (path: string, token: string, method = "GET", body?: object) =>
    app(
      new Request(`http://127.0.0.1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  const planResponse = await call("/api/account/plan", learner.token, "PUT", {
    owner: learner.id,
    command: crypto.randomUUID(),
    revision: 0,
    plan,
  });
  assert.equal(planResponse.status, 200);
  const root = "/api/learning/online";
  const unauthorizedStart = await call(root, outsider.token, "POST", {
    words: [past[0].id],
    command: crypto.randomUUID(),
    batchSize: 5,
    personalStudy: true,
  });
  assert.equal(unauthorizedStart.status, 404);
  const outcome = await runBrowser<{
    cases: Result[];
    reviewWrites: number;
    cancelledId: string;
    nextId: string;
    prepared: string[];
  }>(directory, gateway, app, "./learning-mvp.worker.mjs", {
    credentials: learner.credentials,
    token: learner.token,
    deck,
  });
  assert.equal(outcome.reviewWrites, 0);
  const [totals] = await pg`select
    (select count(*)::int from public.learning_results where user_id=${learner.id}::uuid) results,
    (select count(*)::int from atlas_account.online_assessments where user_id=${learner.id}::uuid and status='complete') complete,
    (select count(*)::int from atlas_account.online_assessments where user_id=${learner.id}::uuid and status='active') active,
    (select count(*)::int from atlas_account.online_assessments where user_id=${learner.id}::uuid and id in (${outcome.cancelledId}::uuid,${outcome.nextId}::uuid) and status='cancelled') cancelled,
    (select count(*)::int from atlas_account.online_assessments where user_id=${outsider.id}::uuid) outsider_tasks,
    (select count(*)::int from public.daily_word_completions where user_id=${learner.id}::uuid) progress,
    (select document from atlas_account.plans where user_id=${learner.id}::uuid) plan`;
  assert.equal(outcome.cases.length, 5);
  assert.equal(totals.results, outcome.cases.length);
  assert.equal(totals.complete, outcome.cases.length);
  assert.equal(totals.active, 0);
  assert.equal(totals.cancelled, 2);
  assert.equal(totals.outsider_tasks, 0);
  assert.deepEqual(totals.plan, {
    ...plan,
    groups: [...plan.groups, { day: 4, words: outcome.prepared }],
  });
  const expectedProgress = new Set(
    outcome.cases.flatMap((result) => result.expected.map(({ word }) => word)),
  );
  assert.equal(totals.progress, expectedProgress.size);
  const scores = new Map<string, number>();
  for (const result of outcome.cases) {
    const [row] =
      await pg`select a.state->>'dailyFinal' lesson, count(distinct r.session_id)::int count,
      jsonb_agg(jsonb_build_object('word', w.word, 'score', (entry->>'score')::int) order by w.word) scores
      from atlas_account.online_assessments a
      join public.learning_results r on a.id=r.session_id and r.user_id=a.user_id
      cross join lateral jsonb_array_elements(r.scores) entry
      join public.words w on w.id=(entry->>'id')::uuid and w.user_id=a.user_id
      where a.user_id=${learner.id}::uuid and a.id=${result.id}::uuid group by a.id`;
    assert.equal(row.lesson, "true");
    assert.equal(row.count, 1);
    assert.deepEqual(row.scores, result.expected);
    const denied = await call(`${root}/${result.id}`, outsider.token);
    assert.equal(denied.status, 404);
    for (const { word, score } of result.expected) scores.set(word, score);
  }
  const current = await pg`select word,score from public.words where user_id=${learner.id}::uuid`;
  assert.equal(current.length, deck.length + 5);
  assert.equal(scores.size, 18);
  const ownedWords = await pg<
    { id: string; word: string; content: { examples: unknown[]; alternatives: string[] } }[]
  >`select id,word,content from public.words where user_id=${learner.id}::uuid`;
  const prepared = ownedWords.filter(({ id }) => outcome.prepared.includes(id));
  assert.equal(prepared.length, 5);
  assert.ok(prepared.every(({ content }) => content.examples.length === 5));
  const consolidated = prepared.find(({ word }) => word === "Consolidate");
  assert.ok(consolidated?.content.alternatives.includes("consolidated"));
  for (const { word, score } of current) assert.equal(score, scores.get(word) ?? 55);
  const measurements = outcome.cases.map(({ id: _id, expected, ...data }) => ({
    ...data,
    officialWords: expected.length,
  }));
  console.log(
    `MEASURE personal learning PostgreSQL ${JSON.stringify({
      isolated: true,
      oneResultPerTask: true,
      cancelledNoScore: true,
      reviewWrites: 0,
      fixtureGeminiSavedAndPlayed: 5,
      newTaskAfterScoreWithoutReload: true,
      measure: measurements,
    })}`,
  );
  for (const { name, training, final, rawUi } of outcome.cases)
    assert.ok(
      training.p95 <= 100 && final.p95 <= 100,
      `${name} exceeds p95: ${JSON.stringify({ training, final, outliers: rawUi.filter((step) => step.ms > 100) })}`,
    );
}
