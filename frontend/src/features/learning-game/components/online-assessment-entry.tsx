import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { useOnlineAssessment } from "../hooks/use-online-assessment";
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
  online: ReturnType<typeof useOnlineAssessment>;
  ownedWords: LearningGamePageProps["words"];
  cancelOnEntry: boolean;
  onCancelEntryHandled: () => void;
}) {
  const { t } = useTranslation();
  if (online.error)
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
  if (online.view)
    return (
      <>
        <span role="status" className="sr-only">
          {online.pendingAction && t("game.onlineSavingAction")}
        </span>
        <OnlineGame
          key={online.view.id}
          view={online.view}
          busy={online.busy}
          pendingAction={online.pendingAction}
          pendingMatchOutcome={online.pendingMatchOutcome}
          ownedWords={ownedWords}
          waitingMatches={online.waitingMatches}
          matchingNotice={online.matchingNotice}
          trainingConflictBoard={online.trainingConflictBoard}
          cancellingMatch={online.cancellingMatch}
          queueMatch={online.queueMatch}
          retryMatching={online.retryMatching}
          cancelOnEntry={cancelOnEntry}
          onCancelEntryHandled={onCancelEntryHandled}
          act={(action) => void online.act(action)}
          leave={() => {
            onPresetHandled?.();
            if (online.view?.status !== "active") online.forget();
            if (online.view?.status === "complete" && onOnlineFinished) {
              void onOnlineFinished()
                .then(onBack)
                .catch(() => onNotify.error("Sonuç kaydedildi. Hesap verilerini yeniden yükle."));
            } else onBack();
          }}
        />
      </>
    );
  if (online.busy)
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
