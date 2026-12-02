import type { WordEntry } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { completedOn, readDailyGoal, stepDailyGoal } from "@/shared/lib/daily-progress";
import { dateParts } from "@/shared/lib/istanbul-date";
import { Button } from "@/shared/ui/button";
import { type GroupFilter, wordCounts } from "@/shared/vocabulary/word-groups";
import { useDashboardSummary } from "../hooks/use-dashboard-summary";
import { getStreak } from "../model/streak";
import { dashboardStreak } from "../model/streak-calendar";
import "./focused-hero.css";
import { DailyDiscovery, type DiscoveryLibrary } from "./daily-discovery";
import { DailyGoalHero } from "./daily-goal-hero";
import { DashboardLibrary } from "./dashboard-library";
import { DashboardStudySuggestion } from "./dashboard-study-suggestion";
import { StreakCard } from "./streak-card";

interface DashboardPageProps {
  words: WordEntry[];
  libraryReady: boolean;
  discovery: Omit<DiscoveryLibrary, "words" | "ready">;
  onGoalChange: (goal: number, previous: number) => Promise<boolean>;
  onOpenLibrary: (group?: GroupFilter) => void;
  onStartLearning: () => void;
  celebrationDay: string | null;
  onCelebrated: () => void;
  onOpenPlan: () => void;
}

function loadGoal() {
  try {
    return readDailyGoal();
  } catch {
    return null;
  }
}

export function DashboardPage({
  words,
  libraryReady,
  discovery,
  onGoalChange,
  onOpenLibrary,
  onStartLearning,
  celebrationDay,
  onCelebrated,
  onOpenPlan,
}: DashboardPageProps) {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(refresh, 60_000 - (date.getTime() % 60_000));
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const today = dateParts(now, i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR");
  const [guestGoal, setDailyGoalState] = useState(loadGoal);
  const [refresh, setRefresh] = useState(0);
  const owner = discovery.owner;
  const remote = useDashboardSummary(owner, null, words, today.key, refresh);
  const dailyGoal = owner ? (remote.summary?.goal ?? null) : guestGoal;
  const goalRequest = useRef(0);
  useEffect(() => {
    const refresh = () => {
      setDailyGoalState(loadGoal());
      setNow(new Date());
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  let history: {
    words: ReturnType<typeof completedOn>;
    streak: ReturnType<typeof getStreak>;
  } | null;
  if (owner) {
    history = remote.summary
      ? { words: remote.summary.todayCount, streak: dashboardStreak(remote.summary) }
      : null;
  } else {
    try {
      history = { words: completedOn(now), streak: getStreak(now) };
    } catch {
      history = null;
    }
  }

  const counts = owner
    ? remote.summary
      ? { ...remote.summary.counts, all: remote.summary.counts.total }
      : null
    : libraryReady
      ? wordCounts(words)
      : null;

  async function changeGoal(step: number) {
    if (dailyGoal === null) return;
    const goal = stepDailyGoal(dailyGoal, step);
    if (goal === dailyGoal) return;
    const request = ++goalRequest.current;
    setNow(new Date());
    if (!owner) setDailyGoalState(goal);
    const saved = await onGoalChange(goal, dailyGoal);
    if (request === goalRequest.current) {
      if (owner) setRefresh((value) => value + 1);
      else if (!saved) setDailyGoalState(loadGoal());
    }
  }

  return (
    <div className="focused-dashboard" aria-busy={remote.pending || undefined}>
      {dailyGoal !== null && history ? (
        <DailyGoalHero
          goal={dailyGoal}
          completed={history.words}
          dateLabel={today.label}
          onChange={changeGoal}
          onStart={onStartLearning}
          onOpenPlan={onOpenPlan}
          celebrate={celebrationDay === today.key}
          onCelebrated={onCelebrated}
        />
      ) : (
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-8">
          <p className="focused-hero__date">{today.label}</p>
          <h1 className="focused-hero__title">
            {t("goal.title")} {t("goal.titleSecond")}
          </h1>
          <div
            role={owner && !remote.error ? "status" : "alert"}
            className="focused-dashboard__error mt-5 flex flex-wrap items-center gap-3 rounded-lg p-3 text-sm"
          >
            <p>
              {t(
                owner && !remote.error
                  ? "dashboard.summaryLoading"
                  : dailyGoal === null
                    ? "dashboard.goalError"
                    : "dashboard.historyError",
              )}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (owner) setRefresh((value) => value + 1);
                else setDailyGoalState(loadGoal());
                setNow(new Date());
              }}
            >
              {t("dashboard.retry")}
            </Button>
          </div>
          <Button className="mt-4" variant="outline" onClick={onOpenPlan}>
            {t("dashboard.openPlan")}
          </Button>
        </section>
      )}
      {history && (
        <StreakCard
          streak={history.streak}
          words={libraryReady ? words : null}
          summary={remote.summary}
        />
      )}

      <DashboardLibrary counts={counts} loading={remote.pending} onOpenLibrary={onOpenLibrary} />
      <DailyDiscovery
        key={discovery.owner ?? "guest"}
        library={{ ...discovery, words, ready: libraryReady }}
      />

      {counts && counts.review > 0 && (
        <DashboardStudySuggestion
          reviewCount={counts.review}
          onReview={() => onOpenLibrary("review")}
        />
      )}
    </div>
  );
}
