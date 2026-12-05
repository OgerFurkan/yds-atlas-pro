import type { OnlineCommand, OnlineView, WordEntry } from "@yds-atlas/shared";
import { studyCloze, usableExamples } from "@yds-atlas/shared/game-engine";

export type StudyStep = NonNullable<OnlineCommand["study"]>[number];
export type StudyProjection = { view: OnlineView; continuation?: OnlineView };

function unique<T>(items: T[]) {
  return items.length === 1 ? items[0] : undefined;
}

/** Only resolve an educational prompt using exact content already owned by the account. */
export function previewStudyAnswer(
  view: OnlineView,
  token: string,
  words: readonly WordEntry[],
): StudyProjection | undefined {
  const quiz = view.study?.quiz;
  const choice = view.choices?.find((option) => option.token === token);
  if (!quiz || !choice || view.feedback !== undefined || !view.studyKey) return;
  if (view.phase !== "meaning" && view.phase !== "context") return;
  const context = view.phase === "context";
  const word = unique(
    words.filter((entry) =>
      context
        ? view.choices?.some((option) => option.text === entry.word) &&
          usableExamples(entry).some(
            ({ sentence }) =>
              sentence !== view.prompt && studyCloze(entry, sentence) === view.prompt,
          )
        : entry.word === view.prompt,
    ),
  );
  if (!word) return;
  const solution = context ? word.word : word.meanings[0];
  if (!solution || !view.choices?.some((option) => option.text === solution)) return;
  const examples = usableExamples(word);
  const example = unique(
    examples.filter(({ sentence }) =>
      context ? studyCloze(word, sentence) === view.prompt : sentence === quiz.example,
    ),
  );
  if (!example) return;
  const correct = choice.text === solution;
  return {
    continuation: correct ? quiz.correct : quiz.incorrect,
    view: {
      ...view,
      revision: view.revision + 1,
      studyKey: quiz.continueKey,
      study: undefined,
      feedback: correct,
      answerFeedback: { selected: choice.text, correct: solution, confidence: null },
      lesson: {
        ...word,
        examples: examples.slice(0, 5),
        sentence: example.sentence,
        translation: example.translation,
      },
      next: true,
    },
  };
}

export function projectStudyNext(view: OnlineView, continuation?: OnlineView) {
  const [first, ...rest] = view.study?.cards ?? [];
  if (first) return rest.length ? { ...first, study: { ...first.study, cards: rest } } : first;
  if (view.feedback !== undefined) return continuation ?? view.study?.next;
}

export function sameStudyFrame(prediction: OnlineView, confirmed: OnlineView) {
  return (
    prediction.id === confirmed.id &&
    prediction.status === confirmed.status &&
    prediction.revision === confirmed.revision &&
    prediction.phase === confirmed.phase &&
    prediction.group === confirmed.group &&
    prediction.done === confirmed.done &&
    prediction.prompt === confirmed.prompt &&
    prediction.feedback === confirmed.feedback &&
    prediction.answerFeedback?.correct === confirmed.answerFeedback?.correct &&
    prediction.studyKey === confirmed.studyKey
  );
}
