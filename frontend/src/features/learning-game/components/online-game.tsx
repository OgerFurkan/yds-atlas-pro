import type { OnlineAction, OnlineView, WordEntry } from "@yds-atlas/shared";
import { Pause } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { gameProgress } from "../model/game-progress";
import {
  boardKey,
  educationalMatching,
  type MatchIntent,
  type MatchSide,
  matchIntent,
  pairTokens,
  tileIndex,
  tileToken,
} from "../model/online-matching-queue";
import { FlashcardPanel } from "./flashcard-panel";
import { GameStage } from "./game-play";
import { GameProgressView } from "./game-progress";
import { GameResultsView } from "./game-results";
import { MatchingView } from "./matching-panel";
import { QuizView } from "./quiz-panel";

type MatchDraft = { board: string; side: MatchSide; index: number };

type TrainingPreview = {
  board: string;
  correct: MatchIntent[];
  latest?: MatchIntent & { result: boolean; pair: { word: string; meaning: string } };
  retried: boolean;
};
export function OnlineGame({
  view,
  busy,
  pendingAction,
  pendingMatchOutcome,
  ownedWords = [],
  waitingMatches = [],
  matchingNotice = false,
  trainingConflictBoard,
  cancellingMatch = false,
  queueMatch,
  retryMatching,
  cancelOnEntry = false,
  onCancelEntryHandled,
  act,
  leave,
}: {
  view: OnlineView;
  busy: boolean;
  pendingAction?: OnlineAction;
  pendingMatchOutcome?: boolean;
  ownedWords?: WordEntry[];
  waitingMatches?: MatchIntent[];
  matchingNotice?: boolean;
  trainingConflictBoard?: string;
  cancellingMatch?: boolean;
  queueMatch?: (left: string, right: string, retry: boolean, expected?: boolean) => boolean;
  retryMatching?: () => boolean;
  cancelOnEntry?: boolean;
  onCancelEntryHandled?: () => void;
  act: (action: OnlineAction) => void;
  leave: () => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState<MatchDraft | null>(null);
  const [retryKey, setRetryKey] = useState<string>();
  const [preview, setPreview] = useState<TrainingPreview>();
  const matchingViewKey = `${view.id}/${view.revision}`;
  const matching = view.phase.endsWith("matching");
  const board = matching ? boardKey(view) : "";
  const grade =
    queueMatch && trainingConflictBoard !== board
      ? educationalMatching(view, ownedWords)
      : undefined;
  const training = grade && !matchingNotice && preview?.board === board ? preview : undefined;
  const retrying =
    view.matchRetryPair === true && (retryKey === matchingViewKey || training?.retried === true);
  const canPair = view.matchPair || retrying;
  const selected = canPair && draft?.board === board ? draft : null;
  const selectedToken = selected && tileToken(view, selected.side, selected.index);
  function changeConfirm(open: boolean) {
    setConfirm(open);
    if (!open && cancelOnEntry) onCancelEntryHandled?.();
  }
  const next = () => act({ kind: "next" });
  const choose = (token: string) => act({ kind: "choose", token });
  const choices = (view.choices ?? []).map(({ token, ...option }) => ({
    id: token,
    ...option,
    selected:
      training?.latest?.result === false && option.side
        ? token === tileToken(view, option.side, training.latest[option.side])
        : !retrying && option.selected,
  }));
  const pendingChoice = pendingAction?.kind === "choose" ? pendingAction.token : undefined;
  const sendingPair = pendingAction?.kind === "match-pair" ? pendingAction : undefined;
  const pendingPair =
    grade && training?.retried && pendingMatchOutcome === false ? undefined : sendingPair;
  const queuedTokens = waitingMatches.flatMap((intent) => {
    if (grade && training?.retried && intent.expected === false) return [];
    const tokens = pairTokens(view, intent);
    return tokens ? [tokens.left, tokens.right] : [];
  });
  const localMatches = (training?.correct ?? []).flatMap((intent) => {
    const tokens = pairTokens(view, intent);
    return tokens ? [tokens.left, tokens.right] : [];
  });
  const captureWhileBusy = Boolean(queueMatch && canPair && sendingPair && !cancellingMatch);
  function selectMatch(side: MatchSide, token: string) {
    if (
      cancellingMatch ||
      (busy && !captureWhileBusy) ||
      token === pendingPair?.[side] ||
      queuedTokens.includes(token) ||
      localMatches.includes(token) ||
      training?.latest?.result === false
    )
      return;
    const index = tileIndex(view, side, token);
    if (index < 0) return;
    if (!canPair) {
      choose(token);
    } else if (!selected || !selectedToken || selected.side === side) {
      setDraft({ board, side, index });
    } else {
      setDraft(null);
      const left = side === "left" ? token : selectedToken;
      const right = side === "right" ? token : selectedToken;
      if (!queueMatch) return act({ kind: "match-pair", left, right });
      const intent = grade && matchIntent(view, left, right);
      const result = intent ? grade?.(intent) : undefined;
      if (!queueMatch(left, right, retrying || training?.retried === true, result)) return;
      if (intent && result !== undefined) {
        const pair = {
          word: view.choices?.find(({ token }) => token === left)?.text ?? "",
          meaning: view.choices?.find(({ token }) => token === right)?.text ?? "",
        };
        setPreview({
          board,
          correct: result ? [...(training?.correct ?? []), intent] : (training?.correct ?? []),
          latest: { ...intent, result, pair },
          retried: training?.retried ?? false,
        });
      }
    }
  }
  function retryMatch() {
    if (training?.latest?.result === false) {
      setDraft(null);
      setPreview({ ...training, latest: undefined, retried: true });
      return;
    }
    if (!view.matchRetryPair) return next();
    setDraft(null);
    setRetryKey(matchingViewKey);
    retryMatching?.();
  }
  const lesson = view.lesson;
  const context = view.phase.endsWith("context");
  const terminal = view.status !== "active";
  const stage = matching ? view.phase : [view.phase, view.done, view.prompt].join("/");
  const scrollTarget = JSON.stringify([view.id, view.group, stage, terminal]);
  const lastScrollTarget = useRef<string | null>(null);
  useEffect(() => {
    if (lastScrollTarget.current === scrollTarget) return;
    lastScrollTarget.current = scrollTarget;
    window.scrollTo({ top: 0 });
  }, [scrollTarget]);

  return (
    <section
      className="mx-auto w-full max-w-4xl space-y-5"
      aria-busy={busy && !captureWhileBusy}
      data-phase={view.phase}
      data-pending-action={pendingAction?.kind}
      data-group={view.group}
    >
      {view.status === "complete" ? (
        <GameResultsView
          words={(view.results ?? []).map(({ word, meaning, score }, index) => ({
            id: String(index),
            word,
            meanings: [meaning],
            score,
          }))}
          totals={view.resultTotals}
          saved
          title={t("game.onlineComplete")}
          backLabel={t("nav.home")}
          onBack={leave}
        />
      ) : terminal ? (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-7">
          <h1 className="font-display text-2xl font-semibold">
            {t(view.status === "expired" ? "game.onlineExpired" : "game.onlineCancelled")}
          </h1>
          <Button onClick={leave}>{t("nav.home")}</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-sm font-semibold text-foreground">
              {view.day
                ? t("library.daily.manage.dayGameTitle", { day: view.day })
                : t("taskIntro.title")}
            </h1>
            <span aria-hidden="true" className="text-xs text-muted-foreground empty:hidden">
              {pendingAction && t("game.onlineSavingAction")}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={leave}>
                <Pause size={16} /> {t("game.onlinePause")}
              </Button>
              <Dialog open={confirm || cancelOnEntry} onOpenChange={changeConfirm}>
                <DialogTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={cancellingMatch || (busy && !sendingPair)}
                  >
                    {t("game.onlineCancel")}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md" role="alertdialog">
                  <DialogHeader className="block">
                    <DialogTitle>{t("game.onlineCancelTitle")}</DialogTitle>
                    <DialogDescription>{t("game.onlineCancelDescription")}</DialogDescription>
                  </DialogHeader>
                  <div className="flex flex-wrap justify-end gap-2 p-4">
                    <Button variant="outline" onClick={() => changeConfirm(false)}>
                      {t("game.onlineReturn")}
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={cancellingMatch || (busy && !sendingPair)}
                      onClick={() => {
                        changeConfirm(false);
                        act({ kind: "cancel" });
                      }}
                    >
                      {t("game.onlineCancelAction")}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
          <GameProgressView progress={view} />
          <GameStage phase={view.phase} done={view.done} total={gameProgress(view).stageTotal}>
            {matching ? (
              <MatchingView
                left={choices.filter(({ side }) => side === "left")}
                right={choices.filter(({ side }) => side === "right")}
                feedback={training?.latest?.result ?? (retrying ? undefined : view.feedback)}
                pair={training?.latest?.result ? training.latest.pair : view.matchedPair}
                moreWords={view.moreMatches === true}
                busy={busy || cancellingMatch}
                captureWhileBusy={captureWhileBusy}
                pendingQueue={queuedTokens}
                localMatches={localMatches}
                localRetry={training?.latest?.result === false && !cancellingMatch}
                queueStatus={
                  cancellingMatch
                    ? t("game.matchCancelling")
                    : sendingPair
                      ? t("game.matchPending")
                      : matchingNotice
                        ? t("game.matchReview")
                        : undefined
                }
                queuedCount={waitingMatches.length}
                pendingChoice={pendingChoice}
                pendingPair={pendingPair}
                draftChoice={selectedToken || undefined}
                onSelect={selectMatch}
                onRetry={retryMatch}
                onNext={next}
              />
            ) : view.phase === "flashcards" ? (
              lesson && (
                <FlashcardPanel
                  key={`${view.group}/${view.done}`}
                  word={lesson}
                  busy={busy}
                  onNext={next}
                />
              )
            ) : (
              <QuizView
                context={context}
                prompt={view.prompt ?? ""}
                options={choices}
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
                onAnswer={choose}
                onConfidence={(value) => act({ kind: "confidence", value })}
                onNext={next}
              />
            )}
          </GameStage>
        </>
      )}
    </section>
  );
}
