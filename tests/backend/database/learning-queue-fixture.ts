import assert from "node:assert/strict";
import type { SQL } from "bun";
import { runBrowser } from "./browser-devices";

type Account = { id: string; token: string; credentials: { email: string; password: string } };
type Runtime = { app: (req: Request) => Promise<Response>; web: string };
type Score = { word: string; score: number };
type Evidence = { id: string; expected: Score[]; [key: string]: unknown };

const profiles = [
  { name: "normal", count: 20, paceMs: 20, delayMs: 0 },
  { name: "fast", count: 20, paceMs: 0, delayMs: 0 },
  { name: "delayed", count: 20, paceMs: 0, delayMs: 2000 },
];
const compatibility = [{ ...profiles[0], count: 5 }];

export async function verifyLearningQueue(
  pg: SQL,
  gateway: string,
  candidate: Runtime,
  legacy: Runtime,
  accounts: [Account, Account],
) {
  const cases = [
    { name: "legacy", learner: accounts[0], server: legacy, web: legacy.web, profiles, limit: 16 },
    {
      name: "candidate",
      learner: accounts[1],
      server: candidate,
      web: candidate.web,
      profiles,
      limit: 48,
    },
    {
      name: "legacy-fe",
      learner: accounts[1],
      server: candidate,
      web: legacy.web,
      profiles: compatibility,
      limit: 16,
    },
    {
      name: "legacy-be",
      learner: accounts[0],
      server: legacy,
      web: candidate.web,
      profiles: compatibility,
      limit: 16,
    },
  ];
  for (const [arm, fixture] of cases.entries()) {
    const { learner, server, web } = fixture;
    const peer = accounts.find((account) => account.id !== learner.id);
    assert.ok(peer);
    const call = (token: string, path: string, method: string, payload?: object) =>
      server.app(
        new Request(`http://127.0.0.1${path}`, {
          method,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: payload && JSON.stringify(payload),
        }),
      );
    const deck: { id: string; index: number; word: string; meaning: string }[] = [];
    for (const profile of fixture.profiles) {
      for (let i = 0; i < profile.count; i++) {
        const index = deck.length;
        const word = "Queue" + String.fromCharCode(97 + arm, 97 + Math.floor(index / 20), 97 + i);
        const meaning = "Sentetik kuyruk " + index;
        const content = {
          meanings: [meaning],
          partOfSpeech: "Noun",
          cefr: "B2",
          usageNote: "Yerel senaryo.",
          examples: ["easy", "easy", "medium", "yds", "yds"].map((difficulty, example) => ({
            difficulty,
            sentence: `Marker ${index} uses ${word} in exercise ${example}.`,
            translation: meaning + " " + example,
            translationFocus: [meaning],
          })),
        };
        const [row] = await pg`insert into public.words (user_id,word,content,score)
          values (${learner.id}::uuid,${word},${content}::jsonb,0) returning id`;
        deck.push({ id: row.id as string, index, word, meaning });
      }
    }
    const planPath = "/api/account/plan";
    const plan = await call(learner.token, planPath, "GET");
    assert.equal(plan.status, 200);
    const current = await plan.json();
    const groups = fixture.profiles.map((_, index) => ({
      day: index + 1 + arm * 3,
      words: deck.slice(index * 20, (index + 1) * 20).map((w) => w.id),
    }));
    const saved = await call(learner.token, planPath, "PUT", {
      owner: learner.id,
      revision: current.revision,
      command: crypto.randomUUID(),
      plan: { size: 10, groups: [...(current.plan?.groups ?? []), ...groups], exclusions: [] },
    });
    assert.equal(saved.status, 200);
    const cpu = process.cpuUsage();
    const rss = process.memoryUsage().rss;
    let peakRss = rss;
    const observe = setInterval(() => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
    }, 200);
    let evidence: Evidence[];
    try {
      evidence = await runBrowser<Evidence[]>(
        web,
        gateway,
        server.app,
        "./learning-queue.worker.mjs",
        {
          credentials: learner.credentials,
          deck,
          profiles: fixture.profiles,
          days: groups.map(({ day }) => day),
          limit: fixture.limit,
          token: learner.token,
        },
      );
    } finally {
      clearInterval(observe);
    }
    for (const { id, expected } of evidence) {
      const [row] = await pg`select count(*)::int as count, max(scores::text)::jsonb as scores
        from public.learning_results where user_id=${learner.id}::uuid and session_id=${id}::uuid`;
      const scores = row.scores as { id: string; score: number }[];
      assert.equal(row.count, 1);
      assert.equal(scores.length, expected.length);
      const actual = scores.map(({ id, score }) => ({
        word: deck.find((w) => w.id === id)?.word,
        score,
      }));
      assert.deepEqual(
        actual.sort((a, b) => String(a.word).localeCompare(String(b.word))),
        expected,
      );
      assert.equal((await call(peer.token, `/api/learning/online/${id}`, "GET")).status, 404);
    }
    const endpoint = `http://127.0.0.1/api/learning/online/${evidence[0].id}`;
    const headers = {
      Authorization: `Bearer ${learner.token}`,
      "Content-Type": "application/json",
    };
    const overflow = await server.app(
      new Request(endpoint, {
        method: "POST",
        headers,
        body: "{}".padEnd(2049, " "),
      }),
    );
    assert.equal(overflow.status, 413);
    const extraAction = await server.app(
      new Request(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          command: crypto.randomUUID(),
          revision: 1,
          action: { kind: "next" },
          training: Array.from({ length: 49 }, () => ({ kind: "next" })),
        }),
      }),
    );
    assert.equal(extraAction.status, 400);
    console.log(
      "MEASURE learning queue " +
        JSON.stringify({
          arm: fixture.name,
          limit: fixture.limit,
          resultRows: evidence.length,
          isolation: true,
          oversizedBodyRejected: true,
          oversizedBatchRejected: true,
          resources: {
            backendProcessStartRssBytes: rss,
            backendProcessPeakRssBytes: peakRss,
            cpuMicroseconds: process.cpuUsage(cpu),
          },
          profiles: evidence.map(({ id: _id, expected, ...profile }) => ({
            ...profile,
            scoredWords: expected.length,
          })),
        }),
    );
  }
}
