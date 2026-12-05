import assert from "node:assert/strict";
import type { SQL } from "bun";
import { verifyStudyEntry } from "./browser-devices";

export async function verifyStudyDayEntry(
  pg: SQL,
  gateway: string,
  app: (req: Request) => Promise<Response>,
  account: {
    id: string;
    token: string;
    credentials: { email: string; password: string };
    secondSession: () => Promise<{ access_token: string }>;
  },
  directory: string,
) {
  const words: string[] = [];
  for (let i = 0; i < 20; i++) {
    const word = "Atlasentry" + String.fromCharCode(97 + i);
    const meaning = "Deneme anlamı " + i;
    const input = {
      meanings: [meaning],
      partOfSpeech: "Noun",
      cefr: "B2",
      usageNote: "Sentetik çalışma.",
      examples:
        i < 12 || i >= 15
          ? ["easy", "easy", "medium", "yds", "yds"].map((difficulty, j) => ({
              sentence: "The reader encounters " + word + " in exercise " + j + ".",
              translation: meaning + " örneği " + j + ".",
              difficulty,
              translationFocus: [meaning],
            }))
          : [],
    };
    const created = new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString();
    const [row] = await pg`insert into public.words(user_id, word, content, score, created_at)
      values(${account.id}::uuid, ${word}, ${input}::jsonb, ${i < 10 ? 100 : 0}, ${created}::timestamptz)
      returning id`;
    words.push(row.id);
  }
  const plan = {
    size: 10,
    groups: [
      { day: 1, words: words.slice(0, 10) },
      { day: 2, words: words.slice(10, 15) },
      { day: 3, words: words.slice(15) },
    ],
    exclusions: [],
  };
  const response = await app(
    new Request("http://127.0.0.1/api/account/plan", {
      method: "PUT",
      headers: { Authorization: "Bearer " + account.token, "Content-Type": "application/json" },
      body: JSON.stringify({ owner: account.id, revision: 0, command: crypto.randomUUID(), plan }),
    }),
  );
  assert.equal(response.status, 200);
  const peer = (await account.secondSession()).access_token;
  const result = await verifyStudyEntry(directory, gateway, app, {
    credentials: account.credentials,
    token: peer,
    dayTwo: words.slice(10, 15),
  });
  const [proof] = await pg`select revision, document,
    (select count(*)::int from public.words where user_id=${account.id}::uuid) as words,
    (select count(*)::int from public.words where user_id=${account.id}::uuid and score=100) as prior_scores,
    (select count(*)::int from public.learning_results where user_id=${account.id}::uuid) as scores
    from atlas_account.plans where user_id=${account.id}::uuid`;
  assert.equal(proof.words, 20);
  assert.equal(proof.prior_scores, 10);
  assert.equal(proof.scores, 0);
  assert.deepEqual(proof.document, plan);
  assert.equal(proof.revision, result.finalRevision);
}
