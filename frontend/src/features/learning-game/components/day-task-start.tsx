import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { GameSession } from "../model/game-session";
export function DayTaskStart({
  day,
  saved,
  discarding,
  wordCount,
  modeSwitch,
  onResume,
  requestDiscard,
  onStart,
  onOpenLibrary,
  discardDialog,
}: {
  day: number;
  saved: GameSession | null;
  discarding: boolean;
  wordCount: number;
  modeSwitch?: ReactNode;
  onResume: () => void;
  requestDiscard: () => void;
  onStart: () => void;
  onOpenLibrary: () => void;
  discardDialog: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className="mx-auto max-w-3xl space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h1 className="font-display text-2xl font-semibold text-foreground">
        {t("library.daily.manage.dayGameTitle", { day: day })}
      </h1>
      {!!wordCount && (
        <p className="text-sm text-muted-foreground">
          {t("setup.wordsInTask", { count: wordCount })}
        </p>
      )}
      {saved && !saved.saved && (
        <>
          <p className="text-sm text-muted-foreground">{t("taskIntro.chooseSavedTask")}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={discarding} onClick={onResume}>
              {t("taskIntro.continue")}
            </Button>
            {saved.phase !== "complete" && (
              <Button variant="outline" disabled={discarding} onClick={requestDiscard}>
                {t(discarding ? "taskIntro.discarding" : "taskIntro.discard")}
              </Button>
            )}
          </div>
        </>
      )}
      {(!saved || saved.saved) && wordCount > 0 && (
        <div className="space-y-4">
          {modeSwitch}
          <Button onClick={onStart}>{t("library.daily.manage.study")}</Button>
        </div>
      )}
      {!wordCount && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("library.daily.manage.dayGameEmpty")}
        </p>
      )}
      <Button variant="ghost" onClick={onOpenLibrary}>
        <ArrowLeft size={17} /> {t("library.daily.manage.dayGameBack")}
      </Button>
      {discardDialog}
    </section>
  );
}
