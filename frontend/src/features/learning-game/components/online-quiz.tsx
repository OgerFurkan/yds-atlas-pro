import type { OnlineAction, OnlineView } from "@yds-atlas/shared";
import { useState } from "react";
import { readStorage, writeStorage } from "@/shared/lib/storage";
import { QuizView } from "./quiz-panel";

const confidenceDraftKey = "atlas-final-confidence-v1";
type Confidence = -10 | 0 | 20;

function readConfidence(view: OnlineView): Confidence | undefined {
  const draft = readStorage<{ session?: string; revision?: number; value?: unknown } | null>(
    confidenceDraftKey,
    null,
  );
  if (draft?.session !== view.id || draft.revision !== view.revision) return;
  const value = draft.value;
  if (value === -10 || value === 0 || value === 20) return value;
}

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
  const [draft, setDraft] = useState<{ revision: number; value: Confidence }>();
  const choice = view.confidenceAdvance
    ? draft?.revision === view.revision
      ? draft.value
      : readConfidence(view)
    : undefined;
  const lesson = view.lesson;
  const bundled = view.confidenceAdvance === true;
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
              confidence: bundled ? (choice ?? null) : view.answerFeedback.confidence,
              example:
                lesson.examples.find(({ sentence }) => sentence === lesson.sentence) ??
                (lesson.sentence
                  ? { sentence: lesson.sentence, translation: lesson.translation ?? "" }
                  : lesson.examples[0]),
            }
          : undefined
      }
      confidenceEnabled={view.phase.startsWith("final-")}
      canContinue={bundled ? choice !== undefined : view.next === true}
      busy={busy}
      pendingChoice={pendingChoice}
      onAnswer={(token) => act({ kind: "choose", token })}
      onConfidence={(value) => {
        if (bundled) {
          try {
            writeStorage(confidenceDraftKey, { session: view.id, revision: view.revision, value });
            setDraft({ revision: view.revision, value });
            return;
          } catch {
            // Preserve the choice through the existing server command when local storage is blocked.
          }
        }
        act({ kind: "confidence", value });
      }}
      onNext={() => {
        if (!bundled) act({ kind: "next" });
        else if (choice !== undefined) act({ kind: "confidence-next", value: choice });
      }}
    />
  );
}
