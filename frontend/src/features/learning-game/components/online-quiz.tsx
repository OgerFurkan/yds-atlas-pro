import type { OnlineAction, OnlineView } from "@yds-atlas/shared";
import { QuizView } from "./quiz-panel";

export function OnlineQuiz({
  view,
  busy,
  pendingChoice,
  act,
}: {
  view: OnlineView;
  busy: boolean;
  pendingChoice?: string;
  act: (action: OnlineAction) => void;
}) {
  const lesson = view.lesson;
  return (
    <QuizView
      context={view.phase.endsWith("context")}
      prompt={view.prompt ?? ""}
      options={(view.choices ?? []).map(({ token, text }) => ({ id: token, text }))}
      feedback={
        view.answerFeedback && lesson && view.feedback !== undefined
          ? {
              word: lesson,
              choice: view.answerFeedback.selected,
              correct: view.feedback,
              solution: view.answerFeedback.correct,
              confidence: view.answerFeedback.confidence,
              example:
                lesson.examples.find(({ sentence }) => sentence === lesson.sentence) ??
                (lesson.sentence
                  ? { sentence: lesson.sentence, translation: lesson.translation ?? "" }
                  : lesson.examples[0]),
            }
          : undefined
      }
      confidenceEnabled={view.phase.startsWith("final-")}
      canContinue={view.next === true}
      busy={busy}
      pendingChoice={pendingChoice}
      onAnswer={(token) => act({ kind: "choose", token })}
      onConfidence={(value) => act({ kind: "confidence", value })}
      onNext={() => act({ kind: "next" })}
    />
  );
}
