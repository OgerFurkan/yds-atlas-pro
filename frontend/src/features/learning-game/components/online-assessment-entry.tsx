import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { useOnlineAssessment } from "../hooks/use-online-assessment";
import type { useResponsiveStudy } from "../hooks/use-responsive-study";
import type { useTrainingFlow } from "../hooks/use-training-flow";
import type { LearningGamePageProps } from "../model/learning-task";
import { OnlineGame } from "./online-game";

export function OnlineAssessmentEntry({
  online,
  ownedWords,
  cancelOnEntry,
  onCancelEntryHandled,
  onPresetHandled,
  onOnlineFinished,
  onBack,
  onNotify,
}: Pick<LearningGamePageProps, "onPresetHandled" | "onOnlineFinished" | "onBack" | "onNotify"> & {
  online: ReturnType<typeof useOnlineAssessment> & {
    responsive?: ReturnType<typeof useResponsiveStudy>;
    training?: ReturnType<typeof useTrainingFlow>;
  };
  ownedWords: LearningGamePageProps["words"];
  cancelOnEntry: boolean;
  onCancelEntryHandled: () => void;
}) {
  const { t } = useTranslation();
  const training = online.training;
  const error = online.error && !training?.session;
  const local = training?.session;
  const study = !local && training?.problem === "storage" ? undefined : online.responsive;
  const authoritative = study?.view ?? online.view;
  const display =
    local && authoritative?.status === "active"
      ? {
          ...authoritative,
          phase: local.phase,
          group: local.groupIndex + 1,
          done: local.stageCompleted,
        }
      : authoritative;
  if (error)
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-7">
        <h1 className="text-xl font-semibold">Çevrimiçi görev açılamadı</h1>
        <p role="alert" className="text-sm leading-relaxed text-muted-foreground">
          {online.error}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={online.busy} onClick={() => void online.retry()}>
            Yeniden doğrula
          </Button>
          <Button variant="outline" onClick={() => online.setPractice(true)}>
            Puansız pratik
          </Button>
        </div>
      </section>
    );
  if (display?.status === "active" && training?.lease.status === "other-tab")
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5">
        <p role="status">{t("game.trainingSync.otherTab")}</p>
        <Button onClick={() => void online.refresh().then(training.lease.retry)}>
          {t("game.trainingSync.retry")}
        </Button>
        <Button variant="outline" onClick={onBack}>
          {t("nav.home")}
        </Button>
      </section>
    );
  if (
    display?.status === "active" &&
    (training?.lease.status === "storage" || (!local && training?.problem === "storage"))
  )
    return <p role="alert">{t("game.trainingSync.storage")}</p>;
  const hasLesson = display?.training || display?.dailyFinalSnapshot;
  if (display && !(hasLesson && training && !local && !training.problem))
    return (
      <>
        <span role="status" className="sr-only">
          {online.pendingAction && !study?.projected && t("game.onlineSavingAction")}
        </span>
        <OnlineGame
          key={display.id}
          view={display}
          busy={
            local
              ? !!training?.awaitingFinal
              : !!training?.awaitingFinal || (study?.busy ?? online.busy)
          }
          backgroundStudy={!!local || study?.projected}
          studyReconciled={study?.reconciled}
          pendingAction={local || study?.projected ? undefined : online.pendingAction}
          pendingMatchOutcome={online.pendingMatchOutcome}
          ownedWords={ownedWords}
          waitingMatches={online.waitingMatches}
          matchingNotice={online.matchingNotice}
          trainingConflictBoard={online.trainingConflictBoard}
          cancellingMatch={training?.cancelling || online.cancellingMatch}
          training={training}
          queueMatch={study?.projected ? undefined : online.queueMatch}
          retryMatching={online.retryMatching}
          cancelOnEntry={cancelOnEntry}
          onCancelEntryHandled={onCancelEntryHandled}
          act={(action) => {
            if (action.kind === "cancel" && (local || training?.awaitingFinal)) training?.cancel();
            else if (study) study.act(action);
            else void online.act(action);
          }}
          leave={() => {
            void training?.flush();
            void study?.flush();
            onPresetHandled?.();
            if (online.view && online.view.status !== "active") online.forget();
            if (online.view?.status === "complete" && onOnlineFinished) {
              onBack();
              void onOnlineFinished().catch(() =>
                onNotify.error("Sonuç kaydedildi. Hesap verilerini yeniden yükle."),
              );
            } else onBack();
          }}
        />
      </>
    );
  if (online.busy || (hasLesson && training))
    return (
      <p
        role="status"
        className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"
      >
        Çevrimiçi görev yükleniyor…
      </p>
    );
  return null;
}
