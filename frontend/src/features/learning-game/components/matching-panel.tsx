import { ArrowRight, Check, CheckCheck, Languages, Link2, RotateCcw, X } from "lucide-react";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { useDesktopViewport } from "@/shared/hooks/use-desktop-viewport";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import type { GameSession } from "../model/game-session";

export function MatchingPanel({
  session,
  onSelect,
  onRetry,
  onNext,
  practice = false,
  nextLabel,
  busy,
  onlineTraining = false,
}: {
  session: GameSession;
  onSelect: (side: "left" | "right", id: string) => void;
  onRetry: () => void;
  onNext: () => void;
  practice?: boolean;
  nextLabel?: string;
  busy?: boolean;
  onlineTraining?: boolean;
}) {
  const board = session.matching;
  if (!board) return null;
  const feedback = board.feedback;
  const leftWord = session.words.find((word) => word.id === feedback?.leftId);
  const rightWord = session.words.find((word) => word.id === feedback?.rightId);
  const columns = (side: "left" | "right") =>
    board[side].flatMap((id) => {
      const word = session.words.find((entry) => entry.id === id);
      if (!word) return [];
      return [
        {
          id,
          text: side === "left" ? word.word : word.meanings[0],
          matched: board.matched.includes(id),
          selected: (side === "left" ? board.selectedLeft : board.selectedRight) === id,
          wrong:
            feedback?.correct === false &&
            (side === "left" ? feedback.leftId : feedback.rightId) === id,
        },
      ];
    });
  return (
    <MatchingView
      left={columns("left")}
      right={columns("right")}
      feedback={feedback?.correct}
      pair={leftWord ? { word: leftWord.word, meaning: leftWord.meanings[0] } : undefined}
      pairWord={onlineTraining ? undefined : leftWord}
      correction={!onlineTraining && leftWord && rightWord ? [leftWord, rightWord] : undefined}
      moreWords={session.queue.length > 0}
      practice={practice}
      nextLabel={nextLabel}
      busy={busy}
      onSelect={onSelect}
      onRetry={onRetry}
      onNext={onNext}
    />
  );
}

type MatchingOption = {
  id: string;
  text: string;
  selected?: boolean;
  matched?: boolean;
  wrong?: boolean;
};

export function MatchingView({
  left,
  right,
  feedback,
  pair,
  pairWord,
  correction,
  moreWords,
  practice = false,
  nextLabel,
  busy = false,
  captureWhileBusy = false,
  pendingQueue = [],
  localMatches = [],
  localRetry = false,
  queuedCount = 0,
  queueStatus,
  pendingChoice,
  pendingPair,
  draftChoice,
  onSelect,
  onRetry,
  onNext,
}: {
  left: MatchingOption[];
  right: MatchingOption[];
  feedback?: boolean;
  pair?: { word: string; meaning: string };
  pairWord?: GameSession["words"][number];
  correction?: [GameSession["words"][number], GameSession["words"][number]];
  moreWords: boolean;
  practice?: boolean;
  nextLabel?: string;
  busy?: boolean;
  captureWhileBusy?: boolean;
  pendingQueue?: string[];
  localMatches?: string[];
  localRetry?: boolean;
  queuedCount?: number;
  queueStatus?: string;
  pendingChoice?: string;
  pendingPair?: { left: string; right: string };
  draftChoice?: string;
  onSelect: (side: "left" | "right", id: string) => void;
  onRetry: () => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const desktop = useDesktopViewport() && !practice;
  const matchedCount = left.filter((item) => item.matched).length;
  const complete = left.length > 0 && matchedCount === left.length;
  const nextAction = nextLabel ?? t(moreWords ? "game.nextMatching" : "game.toMeaning");
  const shortNextAction = nextLabel ?? t(moreWords ? "game.continue" : "game.toMeaningShort");
  const nextButton = (
    <Button
      id="matching-next"
      aria-label={nextAction}
      className={cn("min-w-0 whitespace-normal", desktop ? "ml-auto flex w-auto" : "ml-auto")}
      disabled={busy}
      onClick={onNext}
    >
      <span className="lesson-next-full">{nextAction}</span>
      <span className="lesson-next-short">{shortNextAction}</span>
      <ArrowRight size={17} />
    </Button>
  );
  const followingHint = moreWords ? "game.nextWords" : "game.recallMeaning";
  const hasSelection =
    !!draftChoice || left.some((item) => item.selected) || right.some((item) => item.selected);
  return (
    <div id="matching-board" className={cn("lesson-matching space-y-4", practice && "space-y-2")}>
      <div className="lesson-matching-header">
        <div
          id="matching-intro"
          className={cn(
            "space-y-2 text-center",
            practice && "flex items-center justify-center gap-2 space-y-0",
          )}
        >
          <span
            className={cn(
              "mx-auto grid size-12 place-items-center rounded-2xl bg-blue-50 text-atlas-blue",
              practice && "mx-0 size-8 rounded-lg",
            )}
          >
            <Languages size={practice ? 17 : 25} />
          </span>
          <h2
            className={cn(
              "text-2xl font-bold tracking-tight text-atlas-navy",
              practice && "text-base",
            )}
          >
            {t("game.matchingTitle")}
          </h2>
          {desktop && (
            <p className="mx-auto max-w-lg text-sm leading-6 text-slate-500">
              {t("game.matchingDescription")}
            </p>
          )}
        </div>
        <div
          className={cn(
            "lesson-matching-tally flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600",
            practice && "rounded-lg px-3 py-1.5",
          )}
        >
          <span className="flex items-center gap-2">
            <Link2 size={16} /> {t("game.matchingSet")}
          </span>
          <span>
            {matchedCount} / {left.length} {t("game.matched")}
          </span>
        </div>
      </div>
      <div
        className={cn(
          "lesson-matching-grid grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-8",
          practice && "gap-x-2 gap-y-1.5 sm:gap-x-3",
        )}
      >
        <span className="px-2 text-xs font-bold tracking-wide text-atlas-blue">
          {t("game.english")}
        </span>
        <span className="px-2 text-xs font-bold tracking-wide text-atlas-blue">
          {t("game.turkish")}
        </span>
        {left.map((option, index) => (
          <Fragment key={option.text}>
            {(["left", "right"] as const).map((side) => {
              const item = side === "left" ? option : right[index];
              if (!item) return null;
              const { id, text, matched, selected } = item;
              const locallyMatched = localMatches.includes(id);
              const queued = pendingQueue.includes(id);
              const pending = id === pendingChoice || id === pendingPair?.[side] || queued;
              const locallySelected = id === draftChoice;
              const wrong = item.wrong ?? (feedback === false && selected);
              return (
                <button
                  key={side}
                  id={index === 0 ? `matching-${side}` : undefined}
                  data-matching-side={side}
                  data-side={side}
                  lang={side === "left" ? "en" : "tr"}
                  data-word-id={practice ? id : undefined}
                  type="button"
                  aria-pressed={locallySelected || pending || selected}
                  data-pending={pending || undefined}
                  data-queued={queued || undefined}
                  aria-label={`${t(side === "left" ? "game.leftWord" : "game.rightWord")}: ${text}${matched ? `, ${t("game.paired")}` : ""}`}
                  disabled={
                    (busy && !captureWhileBusy) ||
                    matched ||
                    locallyMatched ||
                    feedback === false ||
                    queued ||
                    id === pendingPair?.[side]
                  }
                  onClick={() => onSelect(side, id)}
                  className={cn(
                    "flex min-h-17 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-4 text-center text-sm font-semibold shadow-[0_2px_0_var(--color-border)] transition-colors motion-safe:active:translate-y-0.5 disabled:cursor-default sm:min-h-19 sm:text-base",
                    practice &&
                      "min-h-11 rounded-lg px-2 py-2 text-xs shadow-none sm:min-h-11 sm:text-sm",
                    matched || locallyMatched
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 shadow-none"
                      : wrong
                        ? "border-red-400 bg-red-50 text-red-800 shadow-[0_3px_0_#fecaca]"
                        : locallySelected || pending || selected
                          ? "border-atlas-blue bg-blue-50 text-atlas-navy shadow-[0_3px_0_#bdd6e8] ring-2 ring-blue-100"
                          : "border-border bg-card text-card-foreground enabled:hover:border-atlas-blue/60 enabled:hover:bg-atlas-blue-pale",
                    (locallySelected || pending) && "transition-none",
                  )}
                >
                  {(matched || locallyMatched) && (
                    <Check size={17} aria-hidden="true" className="shrink-0" />
                  )}
                  {wrong && <X size={17} aria-hidden="true" className="shrink-0" />}
                  <span className="min-w-0 break-words">{text}</span>
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div
        id="matching-feedback"
        data-complete={complete}
        role="status"
        aria-live="polite"
        className={cn(
          "flex min-h-18 flex-wrap items-center gap-3 rounded-xl border p-4 text-sm",
          practice && "min-h-11 rounded-lg px-3 py-2 text-xs",
          complete || feedback === true
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : feedback === false
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-dashed border-slate-200 text-slate-500",
        )}
      >
        {complete ? (
          <>
            <CheckCheck size={23} />
            <div className="min-w-0 flex-1">
              <strong className="block">{t("game.allMatched")}</strong>
              {desktop && <span className="text-xs">{t(followingHint)}</span>}
            </div>
            {!desktop && nextButton}
          </>
        ) : feedback === true ? (
          <>
            <Check size={21} />
            <span>
              <strong>
                {pairWord && !practice ? (
                  <SentenceWordTooltips text={pairWord.word} focusWord={pairWord} allowDuringGame />
                ) : (
                  pair?.word
                )}
              </strong>{" "}
              {" · "}
              <strong>{pair?.meaning}</strong> {t("game.pairMatched")}
            </span>
          </>
        ) : feedback === false ? (
          <>
            <X size={21} />
            <div className="min-w-0 flex-1">
              <strong className="block">{t("game.wrongPair")}</strong>
              {correction && (
                <span className="text-xs">
                  {correction[0].word}: {correction[0].meanings[0]} · {correction[1].meanings[0]}:
                  {correction[1].word}
                </span>
              )}
            </div>
            <Button
              id="matching-retry"
              variant="outline"
              className="border-red-200 text-red-800 hover:bg-red-100"
              disabled={busy && !localRetry}
              onClick={onRetry}
            >
              <RotateCcw size={15} /> {t("game.retry")}
            </Button>
          </>
        ) : (
          <>
            <Link2 size={19} />
            <span>{hasSelection ? t("game.chooseOther") : t("game.chooseFirst")}</span>
          </>
        )}
      </div>
      {(queueStatus || queuedCount > 0) && (
        <p
          id="matching-queue-status"
          role="status"
          className="text-sm text-muted-foreground"
          data-queued-count={queuedCount}
        >
          {queueStatus}
          {queuedCount > 0 && (
            <span className="ms-2">{t("game.matchQueued", { count: queuedCount })}</span>
          )}
        </p>
      )}
      {desktop && complete && nextButton}
      {!desktop && (complete || !practice) && (
        <p className="mx-auto max-w-lg text-center text-sm leading-snug text-muted-foreground">
          {t(
            complete
              ? practice
                ? "library.daily.manage.reviewBoardComplete"
                : moreWords
                  ? "game.nextWords"
                  : "game.recallMeaning"
              : "game.matchingDescription",
          )}
        </p>
      )}
    </div>
  );
}
