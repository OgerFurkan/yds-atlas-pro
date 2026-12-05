import type { WordEntry } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { completedOn, readDailyGoal, stepDailyGoal } from "@/shared/lib/daily-progress";
import { dateParts } from "@/shared/lib/istanbul-date";
import { type GroupFilter, wordCounts } from "@/shared/vocabulary/word-groups";
import type { useDashboardSummary } from "../hooks/use-dashboard-summary";
import { getStreak } from "../model/streak";
import { dashboardStreak } from "../model/streak-calendar";
import "./focused-hero.css";
import { DailyDiscovery, type DiscoveryLibrary } from "./daily-discovery";
import { DailyGoalHero } from "./daily-goal-hero";
import { DashboardLibrary } from "./dashboard-library";
import { DashboardStudySuggestion } from "./dashboard-study-suggestion";
import { StreakCard } from "./streak-card";

interface DashboardPageProps {
  bootstrapping?: boolean;
  now: Date;
  dashboard?: ReturnType<typeof useDashboardSummary>;
  onRefreshDashboard?: () => void;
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
  bootstrapping = false,
  now,
  dashboard,
  onRefreshDashboard,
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
  const today = dateParts(now, i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR");
  const [guestGoal, setDailyGoalState] = useState(() => (bootstrapping ? null : loadGoal()));
  const owner = discovery.owner;
  const remote = dashboard ?? { summary: null, pending: false, error: null };
  const dailyGoal = owner ? (remote.summary?.goal ?? null) : guestGoal;
  const goalRequest = useRef(0);
  useEffect(() => {
    if (bootstrapping) return;
    const refresh = () => {
      setDailyGoalState(loadGoal());
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [bootstrapping]);
  let history: {
    words: ReturnType<typeof completedOn>;
    streak: ReturnType<typeof getStreak>;
  } | null;
  if (bootstrapping) history = null;
  else if (owner) {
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
    if (!owner) setDailyGoalState(goal);
    const saved = await onGoalChange(goal, dailyGoal);
    if (request === goalRequest.current) {
      if (owner) onRefreshDashboard?.();
      else if (!saved) setDailyGoalState(loadGoal());
    }
  }

  const loading = bootstrapping || remote.pending;
  return (
    <div className="focused-dashboard" aria-busy={loading || undefined}>
      <DailyGoalHero
        progress={
          dailyGoal !== null && history
            ? { status: "ready", goal: dailyGoal, completed: history.words }
            : loading
              ? { status: "loading" }
              : {
                  status: "unavailable",
                  message: t(
                    owner
                      ? remote.error === "offline"
                        ? "dashboard.summaryOffline"
                        : remote.error === "timeout"
                          ? "dashboard.summaryTimeout"
                          : "dashboard.summaryUnavailable"
                      : dailyGoal === null
                        ? "dashboard.goalError"
                        : "dashboard.historyError",
                  ),
                }
        }
        dateLabel={today.label}
        onChange={changeGoal}
        onStart={onStartLearning}
        onOpenPlan={bootstrapping ? undefined : onOpenPlan}
        onRetry={() => {
          if (owner) onRefreshDashboard?.();
          else setDailyGoalState(loadGoal());
        }}
        celebrate={celebrationDay === today.key}
        onCelebrated={onCelebrated}
      />
      {history || loading ? (
        <StreakCard
          streak={history?.streak ?? null}
          words={libraryReady ? words : null}
          summary={remote.summary}
        />
      ) : null}

      <DashboardLibrary
        counts={counts}
        loading={loading}
        onOpenLibrary={bootstrapping ? undefined : onOpenLibrary}
      />
      <DailyDiscovery
        key={discovery.owner ?? "guest"}
        bootstrapping={bootstrapping}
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
