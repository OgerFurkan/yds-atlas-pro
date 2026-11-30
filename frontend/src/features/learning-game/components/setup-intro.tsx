import { CalendarCheck2, CircleHelp, GraduationCap, Play } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { GameSession } from "../model/game-session";

export function SetupIntro({
  saved,
  guideActive,
  onStartGuide,
  onTutorial,
  onResume,
  discarding,
  starting,
  onDiscard,
  modeSwitch,
}: {
  saved: GameSession | null;
  guideActive: boolean;
  onStartGuide: () => void;
  onTutorial: () => void;
  onResume: () => void;
  discarding: boolean;
  starting: boolean;
  onDiscard: () => void;
  modeSwitch?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <section
        id="task-intro"
        className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 gap-3">
            <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-atlas-orange-pale text-atlas-orange-dark sm:grid">
              <CalendarCheck2 size={29} />
            </span>
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">
                {t("taskIntro.title")}
              </h1>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {t("taskIntro.description")}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-1 sm:w-auto">
            <Button size="sm" variant="ghost" onClick={onStartGuide}>
              <CircleHelp size={17} /> {t("taskIntro.guide")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={starting || discarding || !!(saved && !saved.saved)}
              onClick={onTutorial}
            >
              <GraduationCap size={18} /> {t("taskIntro.tryGame")}
            </Button>
          </div>
        </div>
        {modeSwitch && <div className="border-t border-border pt-4">{modeSwitch}</div>}
      </section>
      {saved && !saved.saved && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-orange-200 bg-orange-50 p-5">
          <div>
            <strong className="text-atlas-navy">{t("taskIntro.unfinished")}</strong>
            <p className="mt-1 text-sm text-slate-600">
              {t("taskIntro.resume", { count: saved.words.length })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onResume} disabled={starting || discarding}>
              <Play size={16} /> {t("taskIntro.continue")}
            </Button>
            {saved.phase !== "complete" && (
              <Button variant="outline" onClick={onDiscard} disabled={starting || discarding}>
                {t(discarding ? "taskIntro.discarding" : "taskIntro.discard")}
              </Button>
            )}
          </div>
        </div>
      )}
      {saved?.saved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm text-emerald-900">{t("taskIntro.completed")}</p>
          <Button variant="outline" onClick={onResume}>
            {t("taskIntro.results")}
          </Button>
        </div>
      )}
      {guideActive && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl bg-atlas-navy px-4 py-3 text-sm text-white"
        >
          <GraduationCap size={20} /> {t("taskIntro.guideActive")}
        </div>
      )}
    </>
  );
}
