import type { OnlineAction, OnlineView } from "@yds-atlas/shared";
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
import { type MatchDraft, matchDraft, visibleMatchDraft } from "../model/online-match-draft";
import { FlashcardPanel } from "./flashcard-panel";
import { GameStage } from "./game-play";
import { GameProgressView } from "./game-progress";
import { GameResultsView } from "./game-results";
import { MatchingView } from "./matching-panel";
import { QuizView } from "./quiz-panel";

export function OnlineGame({
  view,
  busy,
  pendingAction,
  cancelOnEntry = false,
  onCancelEntryHandled,
  act,
  leave,
}: {
  view: OnlineView;
  busy: boolean;
  pendingAction?: OnlineAction;
  cancelOnEntry?: boolean;
  onCancelEntryHandled?: () => void;
  act: (action: OnlineAction) => void;
  leave: () => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState<MatchDraft | null>(null);
  const [retryRevision, setRetryRevision] = useState<number>();
  const retrying = view.matchRetryPair && retryRevision === view.revision;
  const selected = visibleMatchDraft(view, draft, retrying === true);
  function changeConfirm(open: boolean) {
    setConfirm(open);
    if (!open && cancelOnEntry) onCancelEntryHandled?.();
  }
  const next = () => act({ kind: "next" });
  const choose = (token: string) => act({ kind: "choose", token });
  const choices = (view.choices ?? []).map(({ token, ...option }) => ({
    id: token,
    ...option,
    selected: !retrying && option.selected,
  }));
  const pendingChoice = pendingAction?.kind === "choose" ? pendingAction.token : undefined;
  const pendingPair = pendingAction?.kind === "match-pair" ? pendingAction : undefined;
  function selectMatch(side: MatchDraft["side"], token: string) {
    if (busy && !pendingPair) return;
    if (!view.matchPair && !retrying) {
      if (!busy) choose(token);
    } else if (busy || !selected || selected.side === side) {
      if (busy && (pendingPair?.[side] === token || (selected && selected.side !== side))) return;
      setDraft(matchDraft(view, side, token, busy ? pendingPair : undefined));
    } else {
      setDraft(null);
      act({
        kind: "match-pair",
        left: side === "left" ? token : selected.token,
        right: side === "right" ? token : selected.token,
      });
    }
  }
  function retryMatch() {
    if (view.matchRetryPair) {
      setDraft(null);
      setRetryRevision(view.revision);
    } else next();
  }
  const lesson = view.lesson;
  const context = view.phase.endsWith("context");
  const terminal = view.status !== "active";
  const stage = view.phase.endsWith("matching")
    ? view.phase
    : [view.phase, view.done, view.prompt].join("/");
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
      aria-busy={busy}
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
                  <Button size="sm" variant="ghost" disabled={busy}>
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
                      disabled={busy}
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
            {view.phase.endsWith("matching") ? (
              <MatchingView
                left={choices.filter(({ side }) => side === "left")}
                right={choices.filter(({ side }) => side === "right")}
                feedback={retrying ? undefined : view.feedback}
                pair={view.matchedPair}
                moreWords={view.moreMatches === true}
                busy={busy}
                pendingChoice={pendingChoice}
                pendingPair={pendingPair}
                draftChoice={selected?.token}
                draftSide={selected?.side}
                onSelect={selectMatch}
                onRetry={retryMatch}
                onNext={next}
              />
            ) : view.phase === "flashcards" ? (
              lesson && (
                <FlashcardPanel
                  key={view.group + "/" + view.done}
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
