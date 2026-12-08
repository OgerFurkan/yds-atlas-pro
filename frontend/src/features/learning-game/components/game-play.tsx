import { usableExamples } from "@yds-atlas/shared/game-engine";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent } from "@/shared/ui/card";
import type { LessonContextLookup } from "@/shared/vocabulary/open-turkish-dictionary";
import { currentWord, groupWords, isFinal } from "../model/game-engine";
import { type Confidence, type GameSession, phaseLabels } from "../model/game-session";
import { FlashcardPanel } from "./flashcard-panel";
import { MatchingPanel } from "./matching-panel";
import { QuizPanel } from "./quiz-panel";
import "./learning-viewport.css";

export function GamePlay({
  session,
  onRemember,
  onAnswer,
  onConfidence,
  onNext,
  onFlip,
  onPronounce,
  onMatch,
  onMatchRetry,
  onMatchNext,
  onlineTraining = false,
  lessonLookup,
  busy = false,
}: {
  session: GameSession;
  onRemember: (remembered: boolean) => void;
  onAnswer: (choice: string) => void;
  onConfidence: (value: Confidence) => void;
  onNext: () => void;
  onFlip?: (back: boolean) => void;
  onPronounce?: () => void;
  onMatch: (side: "left" | "right", id: string) => void;
  onMatchRetry: () => void;
  onMatchNext: () => void;
  onlineTraining?: boolean;
  lessonLookup?: LessonContextLookup;
  busy?: boolean;
}) {
  const word = currentWord(session);
  if (!word && !session.phase.endsWith("matching")) return null;
  const total = isFinal(session) ? session.words.length : groupWords(session).length;
  return (
    <GameStage phase={session.phase} done={session.stageCompleted} total={total}>
      {session.phase.endsWith("matching") ? (
        <MatchingPanel
          session={session}
          onSelect={onMatch}
          onRetry={onMatchRetry}
          onNext={onMatchNext}
          busy={busy}
          onlineTraining={onlineTraining}
        />
      ) : session.phase === "flashcards" && word ? (
        <FlashcardPanel
          word={onlineTraining ? { ...word, examples: usableExamples(word).slice(0, 5) } : word}
          busy={busy}
          onNext={() => onRemember(true)}
          onFlip={onFlip}
          onPronounce={onPronounce}
        />
      ) : (
        <QuizPanel
          lessonLookup={lessonLookup}
          session={session}
          onAnswer={onAnswer}
          onConfidence={onConfidence}
          onNext={onNext}
          busy={busy}
          onlineTraining={onlineTraining}
        />
      )}
    </GameStage>
  );
}

export function GameStage({
  phase,
  done,
  total,
  children,
}: {
  phase: GameSession["phase"];
  done: number;
  total: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const question = phase.endsWith("meaning") || phase.endsWith("context");
  return (
    <div className="space-y-2" data-learning-stage={phase}>
      <Card className="overflow-hidden border-border shadow-sm">
        <CardContent
          className={cn(
            "lesson-stage-content p-4",
            question ? "space-y-2 sm:p-5" : "space-y-4 sm:p-6",
          )}
        >
          <div className="lesson-stage-meta flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
            <Badge variant="secondary">
              {t(`game.phases.${phase}`, { defaultValue: phaseLabels[phase] })}
            </Badge>
            <span className="lesson-stage-count text-sm text-muted-foreground">
              {t("game.stageCompleted", { done, total })}
            </span>
          </div>
          {children}
        </CardContent>
      </Card>
      {!question && phase !== "flashcards" && (
        <p className="lesson-stage-hint text-center text-xs leading-6 text-muted-foreground">
          {t("game.questionStageHint")}
        </p>
      )}
    </div>
  );
}
