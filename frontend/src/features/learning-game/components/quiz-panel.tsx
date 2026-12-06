import type { OnlineLesson, WordExample } from "@yds-atlas/shared";
import { lessonContextQuestion } from "@yds-atlas/shared/training-engine";
import { ArrowRight, Brain, Check, CheckCircle2, XCircle, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import type { LessonContextLookup } from "@/shared/vocabulary/open-turkish-dictionary";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import { isFinal, makeQuestion } from "../model/game-engine";
import type { Confidence, GameSession } from "../model/game-session";
import { AnswerExplanation, AnswerFeedback } from "./answer-feedback";

export function QuizPanel({
  session,
  onAnswer,
  onConfidence,
  onNext,
  busy,
  onlineTraining = false,
  lessonLookup,
}: {
  session: GameSession;
  onAnswer: (choice: string) => void;
  onConfidence: (value: Confidence) => void;
  onNext: () => void;
  busy?: boolean;
  onlineTraining?: boolean;
  lessonLookup?: LessonContextLookup;
}) {
  const question = makeQuestion(session);
  if (!question) return null;
  const { word, context, correct } = question;
  const incorrect = question.choices.find((choice) => choice !== correct);
  return (
    <QuizView
      key={context && lessonLookup ? JSON.stringify(lessonContextQuestion(session)) : undefined}
      context={context}
      prompt={context ? (question.sentence ?? "") : word.word}
      options={question.choices.map((text) => ({ id: text, text }))}
      feedback={
        session.answer
          ? {
              ...session.answer,
              solution: correct,
              word,
              example: context || onlineTraining ? question.example : word.examples[0],
            }
          : undefined
      }
      tutorial={session.tutorial ? { correct, incorrect } : undefined}
      confidenceEnabled={isFinal(session)}
      canContinue={
        !isFinal(session) || !session.answer?.correct || session.answer.confidence !== null
      }
      allowContextLookup={!onlineTraining || Boolean(lessonLookup)}
      lessonLookup={lessonLookup}
      busy={busy}
      onAnswer={onAnswer}
      onConfidence={onConfidence}
      onNext={onNext}
    />
  );
}

export function QuizView({
  context,
  prompt,
  options,
  feedback,
  tutorial,
  confidenceEnabled,
  canContinue,
  allowContextLookup = false,
  lessonLookup,
  busy = false,
  pendingChoice,
  onAnswer,
  onConfidence,
  onNext,
}: {
  context: boolean;
  prompt: string;
  options: { id: string; text: string }[];
  feedback?: {
    word: OnlineLesson;
    example?: WordExample;
    choice: string;
    correct: boolean;
    solution: string;
    confidence: Confidence | null;
  };
  tutorial?: { correct: string; incorrect?: string };
  confidenceEnabled: boolean;
  canContinue: boolean;
  allowContextLookup?: boolean;
  lessonLookup?: LessonContextLookup;
  busy?: boolean;
  pendingChoice?: string;
  onAnswer: (id: string) => void;
  onConfidence: (value: Confidence) => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="lesson-quiz space-y-3 sm:space-y-4" data-context={context}>
      <div id="question-sentence" className="py-2 text-center sm:py-3">
        <p className="mb-1.5 text-sm text-muted-foreground">
          {context ? t("game.contextQuestion") : t("game.meaningQuestion")}
        </p>
        <h2
          className={cn(
            "mx-auto max-w-2xl break-words text-atlas-navy",
            context ? "text-lg leading-snug sm:text-2xl" : "font-display text-3xl sm:text-5xl",
          )}
        >
          {feedback || (context && allowContextLookup) ? (
            <SentenceWordTooltips
              text={prompt}
              focusWord={feedback?.word}
              allowDuringGame
              contextOnly={!feedback || !!(context && lessonLookup)}
              lessonLookup={context ? lessonLookup : undefined}
            />
          ) : (
            <span lang="en">{prompt}</span>
          )}
        </h2>
      </div>
      <div
        id="question-choices"
        className="grid auto-rows-fr grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-2.5 sm:grid-cols-2 sm:gap-3"
      >
        {options.map(({ id, text: choice }, index) => {
          const pending = id === pendingChoice && !feedback;
          const correct = !!feedback && choice === feedback.solution;
          const wrong = feedback?.choice === choice && !feedback.correct;
          return (
            <button
              id={
                tutorial && choice === tutorial.correct
                  ? "choice-correct"
                  : tutorial && choice === tutorial.incorrect
                    ? "choice-wrong"
                    : undefined
              }
              key={id}
              type="button"
              disabled={busy || !!feedback}
              aria-label={`${String.fromCharCode(65 + index)} ${choice}`}
              aria-pressed={pending || feedback?.choice === choice}
              data-pending={pending || undefined}
              onClick={() => onAnswer(id)}
              className={cn(
                "group flex min-h-14 cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 sm:gap-2.5 sm:min-h-12 sm:px-3.5 text-left text-sm font-medium leading-snug transition active:scale-[0.98] disabled:cursor-default sm:text-base",
                correct
                  ? "border-emerald-400 bg-emerald-50 text-emerald-900"
                  : wrong
                    ? "border-red-400 bg-red-50 text-red-900"
                    : "border-border bg-card text-card-foreground",
                pending &&
                  "border-atlas-blue bg-atlas-blue-pale ring-2 ring-atlas-blue/30 transition-none",
                !pending && !feedback && "hover:border-atlas-blue hover:bg-atlas-blue-pale",
                !!feedback && !correct && !wrong && "bg-muted text-muted-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-5 shrink-0 place-items-center rounded-lg border border-current/15 text-xs transition group-hover:scale-105 sm:size-7"
              >
                {correct ? (
                  <CheckCircle2 size={16} />
                ) : wrong ? (
                  <XCircle size={16} />
                ) : (
                  String.fromCharCode(65 + index)
                )}
              </span>
              <span className="min-w-0 flex-1 text-pretty wrap-break-word">{choice}</span>
            </button>
          );
        })}
      </div>
      <div
        id="question-actions"
        className="space-y-3 border-t border-border pt-3 sm:space-y-3.5 sm:pt-3.5"
      >
        <div role="status" className="lesson-quiz-status min-h-7 text-center">
          {feedback && <AnswerFeedback correct={feedback.correct} />}
        </div>
        {confidenceEnabled && (
          <fieldset
            id={feedback?.correct ? "answer-confidence" : undefined}
            disabled={busy || !feedback?.correct}
            className={cn("w-full min-w-0", !feedback?.correct && "invisible")}
          >
            <legend className="mx-auto mb-2 text-center text-xs font-semibold text-muted-foreground">
              {t("game.confidenceQuestion")}
            </legend>
            <div className="grid auto-rows-fr grid-cols-3 gap-2 sm:gap-3">
              {(
                [
                  [-10, Brain, "hard"],
                  [0, Check, "normal"],
                  [20, Zap, "easy"],
                ] as const
              ).map(([value, Icon, tone], index) => {
                const selected = feedback?.confidence === value;
                const label = (t("game.confidence", { returnObjects: true }) as string[])[index];
                const short = (t("game.confidenceCompact", { returnObjects: true }) as string[])[
                  index
                ];
                return (
                  <Button
                    key={value}
                    disabled={busy || !feedback?.correct}
                    aria-pressed={selected}
                    aria-label={label}
                    data-confidence={tone}
                    variant="outline"
                    className="lesson-confidence min-h-11 flex-col gap-1 whitespace-normal rounded-lg px-1 py-1.5 text-xs leading-tight sm:flex-row sm:gap-2 sm:px-2 sm:text-sm"
                    onClick={() => onConfidence(value)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="lesson-confidence-full">{label}</span>
                    <span className="lesson-confidence-short" aria-hidden="true">
                      {short}
                    </span>
                  </Button>
                );
              })}
            </div>
          </fieldset>
        )}
        <Button
          id="question-next"
          className="min-h-11 w-full justify-center"
          disabled={busy || !feedback || !canContinue}
          onClick={onNext}
        >
          {t("game.continue")} <ArrowRight size={18} />
        </Button>
      </div>
      <div className="lesson-quiz-explanation">
        {feedback && (
          <AnswerExplanation
            word={feedback.word}
            context={context}
            correct={feedback.correct}
            example={feedback.example}
            selected={feedback.choice}
            solution={feedback.solution}
          />
        )}
      </div>
    </div>
  );
}
