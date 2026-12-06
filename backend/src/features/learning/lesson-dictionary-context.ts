import {
  type GameSession,
  gameSessionSchema,
  headwordForms,
  type LessonDictionaryContext,
  lemmaCandidates,
  wordKey,
} from "@yds-atlas/shared";
import { makeQuestion } from "@yds-atlas/shared/game-engine";
import { getStarterWord } from "@yds-atlas/shared/starter-vocabulary";
import { applyTrainingAction, lessonContextQuestion } from "@yds-atlas/shared/training-engine";
import type { SQL } from "bun";
import { HttpError } from "../../shared/errors";

const sentenceWords = /[a-z][a-z0-9]*(?:'[a-z0-9]+)*(?:-[a-z0-9]+)*/gi;
const tokens = (text: string): string[] =>
  wordKey(text.normalize("NFKC")).replace(/[’‘]/g, "'").match(sentenceWords) ?? [];

function unavailable() {
  return new HttpError(409, "Bu soru için sözlük doğrulanamadı.", "DICTIONARY_CONTEXT_UNAVAILABLE");
}

function protectedTerms(state: GameSession, choices: string[]) {
  const result = new Set<string>();
  function add(text: string, pos: string) {
    for (const form of headwordForms({ word: text.normalize("NFKC"), partOfSpeech: pos }).keys()) {
      for (const term of tokens(form)) {
        for (const atom of [term, ...term.split(/[-']/)]) {
          for (const candidate of lemmaCandidates(atom)) result.add(candidate);
        }
      }
    }
  }
  for (const word of state.words) {
    add(word.word, word.partOfSpeech);
    for (const alias of word.alternatives) add(alias, word.partOfSpeech);
  }
  for (const choice of choices) {
    const source = getStarterWord(choice);
    if (source) add(choice, source.partOfSpeech);
    else for (const part of ["Verb", "Noun", "Adjective"]) add(choice, part);
  }
  return result;
}

/** The only scoped exception to the online dictionary lock is an owned personal lesson. */
export function assertLessonContext(
  stored: unknown,
  persistedRevision: number,
  input: LessonDictionaryContext,
) {
  const parsed = gameSessionSchema.safeParse(stored);
  if (!parsed.success || !parsed.data.trainingSeed || !parsed.data.dailyFinal) throw unavailable();
  const alreadyAccepted = persistedRevision - input.revision;
  if (alreadyAccepted < 0 || alreadyAccepted > input.steps.length) throw unavailable();

  let state = parsed.data;
  // Replay only the unconfirmed prefix needed for presentation. No writer or score update.
  for (const action of input.steps.slice(alreadyAccepted)) {
    const next = applyTrainingAction(state, action);
    if (next === state) throw unavailable();
    state = next;
  }
  const identity = lessonContextQuestion(state);
  if (
    !identity ||
    identity.phase !== input.question.phase ||
    identity.wordId !== input.question.wordId ||
    identity.group !== input.question.group ||
    identity.done !== input.question.done ||
    identity.attempt !== input.question.attempt
  )
    throw unavailable();

  const question = makeQuestion(state);
  if (!question?.sentence || !tokens(question.sentence).includes(input.word)) throw unavailable();
  const protectedWords = protectedTerms(state, question.choices);
  if (
    [input.word, ...input.word.split(/[-']/)].some((term) =>
      lemmaCandidates(term).some((lemma) => protectedWords.has(lemma)),
    )
  ) {
    throw new HttpError(
      409,
      "Bu kelime değerlendirme sırasında korunuyor.",
      "DICTIONARY_ANSWER_PROTECTED",
    );
  }
}

export async function readLessonContext(db: SQL, owner: string, input: LessonDictionaryContext) {
  const [row] = await db`select revision,state from atlas_account.online_assessments
    where user_id=${owner}::uuid and id=${input.session}::uuid
      and status='active' and expires_at>statement_timestamp()`;
  if (!row) throw unavailable();
  assertLessonContext(row.state, row.revision, input);
}
