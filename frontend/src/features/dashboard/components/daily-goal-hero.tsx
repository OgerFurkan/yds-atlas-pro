import { CalendarDays, Check, Flag, Minus, Play, Plus, Settings2 } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { DAILY_GOAL_MAX, DAILY_GOAL_MIN } from "@/shared/lib/daily-progress";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/dialog";
import { InteractiveHoverButton } from "@/shared/ui/interactive-hover-button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import { Progress } from "@/shared/ui/progress";
import { AtlasCompanion } from "./atlas-companion";

type GoalProgress =
  | { status: "ready"; goal: number; completed: number }
  | { status: "loading" }
  | { status: "unavailable"; message: string };

export function DailyGoalHero({
  progress,
  dateLabel,
  onChange,
  onStart,
  onOpenPlan,
  celebrate,
  onCelebrated,
  onRetry,
  bootstrapping = false,
}: {
  progress: GoalProgress;
  onRetry?: () => void;
  bootstrapping?: boolean;
  dateLabel: string;
  onChange?: (step: number) => void;
  onStart?: () => void;
  onOpenPlan?: () => void;
  celebrate?: boolean;
  onCelebrated?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState(false);
  const goal = progress.status === "ready" ? progress.goal : null;
  const completed = progress.status === "ready" ? progress.completed : null;
  const metrics =
    goal !== null && completed !== null
      ? {
          goal,
          count: Math.min(completed, goal),
          percent: Math.min(100, Math.round((completed / goal) * 100)),
        }
      : null;
  const finished = goal !== null && completed !== null && completed >= goal;
  const loading = progress.status === "loading";
  const ending = t("goal.titleSecond");
  const words = ending.split(" ");
  const accent = words.splice(-2).join(" ");

  return (
    <section className="focused-hero" aria-labelledby="focused-title">
      <AtlasCompanion
        celebrate={celebrate}
        onCelebrated={onCelebrated}
        bootstrapping={bootstrapping}
      />
      <div className="focused-hero__body">
        <div className="focused-hero__intro">
          <p className="focused-hero__date">{dateLabel}</p>
          <h1 id="focused-title" className="focused-hero__title">
            {t("goal.title")}{" "}
            <span className="focused-hero__accent">
              {words.length ? `${words.join(" ")} ` : ""}
              <span className="focused-hero__underline">{accent}</span>
            </span>
          </h1>
          <p className="focused-hero__description">{t("dashboard.subtitle")}</p>
        </div>
        <div className="focused-hero__controls">
          {celebrate && (
            <p className="sr-only" role="status">
              {t("goal.complete")}
            </p>
          )}
          {loading && (
            <p className="sr-only" role="status">
              {t("dashboard.summaryLoading")}
            </p>
          )}
          <div className="focused-goal" data-coach-avoid="" aria-busy={loading || undefined}>
            <span className="focused-goal__icon" aria-hidden="true">
              <Flag size={22} strokeWidth={1.9} />
            </span>
            <div className="focused-goal__details">
              <div className="focused-goal__status">
                <h2 className="text-sm font-bold sm:text-base">{t("goal.aria")}</h2>
                <strong className="leading-none tabular-nums">
                  {metrics ? (
                    <>
                      <NumberTicker value={metrics.count} locale={i18n.language} changesOnly />
                      <span className="focused-goal__target">
                        {" / "}
                        <NumberTicker value={metrics.goal} locale={i18n.language} changesOnly />
                      </span>
                    </>
                  ) : loading ? (
                    <span
                      className="focused-goal__skeleton focused-goal__skeleton--count"
                      aria-hidden="true"
                    />
                  ) : (
                    <span aria-hidden="true">?</span>
                  )}
                </strong>
              </div>
              <div className="focused-goal__meter">
                {metrics ? (
                  <>
                    <Progress
                      value={metrics.percent}
                      aria-valuetext={`${metrics.count} / ${metrics.goal} ${t("goal.completed")}`}
                      aria-label={t("goal.aria")}
                      className="focused-goal__progress"
                    />
                    <span className="focused-goal__percent">
                      <Trans
                        i18nKey="goal.percent"
                        components={{
                          counter: (
                            <NumberTicker
                              value={metrics.percent}
                              locale={i18n.language}
                              changesOnly
                            />
                          ),
                        }}
                      />
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className="focused-goal__progress focused-goal__placeholder-track"
                      aria-hidden="true"
                    />
                    <span className="focused-goal__percent" aria-hidden="true">
                      {loading ? (
                        <span className="focused-goal__skeleton focused-goal__skeleton--percent" />
                      ) : (
                        "?"
                      )}
                    </span>
                  </>
                )}
              </div>
            </div>
            <Dialog open={settings} onOpenChange={setSettings}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!metrics || !onChange}
                  className="focused-goal__edit"
                  aria-label={t("goal.edit")}
                  title={t("goal.edit")}
                >
                  <Settings2 size={20} aria-hidden="true" />
                </Button>
              </DialogTrigger>
              {goal !== null && onChange && (
                <DialogContent className="sm:max-w-md">
                  <DialogHeader>
                    <div>
                      <DialogTitle>{t("goal.dialogTitle")}</DialogTitle>
                      <DialogDescription>{t("goal.dialogDescription")}</DialogDescription>
                    </div>
                  </DialogHeader>
                  <div className="space-y-6 p-4 sm:p-6">
                    <div className="flex items-center justify-center gap-3 sm:gap-5">
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={t("goal.reduce")}
                        disabled={goal <= DAILY_GOAL_MIN}
                        onClick={() => onChange(-1)}
                      >
                        <Minus size={18} />
                      </Button>
                      <output aria-live="polite" className="min-w-24 text-center">
                        <strong className="block text-4xl text-atlas-navy">
                          <NumberTicker value={goal} locale={i18n.language} changesOnly />
                        </strong>
                        <span className="text-sm text-muted-foreground">{t("goal.perDay")}</span>
                      </output>
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={t("goal.increase")}
                        disabled={goal >= DAILY_GOAL_MAX}
                        onClick={() => onChange(1)}
                      >
                        <Plus size={18} />
                      </Button>
                    </div>
                    <p className="text-center text-sm text-muted-foreground">{t("goal.range")}</p>
                    <Button className="w-full" onClick={() => setSettings(false)}>
                      {t("goal.done")}
                    </Button>
                  </div>
                </DialogContent>
              )}
            </Dialog>
          </div>
          <div className="focused-hero__actions">
            <InteractiveHoverButton
              type="button"
              className="focused-hero__primary"
              data-goal-complete={finished || undefined}
              icon={
                finished ? (
                  <Check size={18} className="atlas-interactive-cta__rest" />
                ) : (
                  <Play size={17} fill="currentColor" className="atlas-interactive-cta__rest" />
                )
              }
              disabled={!metrics || finished || !onStart}
              onClick={onStart}
            >
              {t(
                finished
                  ? "goal.complete"
                  : completed !== null && completed > 0
                    ? "goal.resume"
                    : "goal.start",
              )}
            </InteractiveHoverButton>
            <Button
              type="button"
              variant="outline"
              className="focused-hero__plan"
              disabled={!onOpenPlan}
              onClick={onOpenPlan}
            >
              <CalendarDays size={18} /> {t("dashboard.openPlan")}
            </Button>
          </div>
          {progress.status === "unavailable" && (
            <div className="focused-dashboard__error mt-3 flex flex-wrap items-center gap-3 rounded-lg p-3 text-sm">
              <p role="alert">{progress.message}</p>
              {onRetry && (
                <Button variant="outline" size="sm" onClick={onRetry}>
                  {t("dashboard.retry")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
