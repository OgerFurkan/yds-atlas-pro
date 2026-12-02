import type { WordEntry } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { completedOn, readDailyGoal, stepDailyGoal } from "@/shared/lib/daily-progress";
import { dateParts } from "@/shared/lib/istanbul-date";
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
      <DailyGoalHero
        progress={
          dailyGoal !== null && history
            ? { status: "ready", goal: dailyGoal, completed: history.words }
            : remote.pending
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
        onOpenPlan={onOpenPlan}
        onRetry={() => {
          if (owner) setRefresh((value) => value + 1);
          else setDailyGoalState(loadGoal());
          setNow(new Date());
        }}
        celebrate={celebrationDay === today.key}
        onCelebrated={onCelebrated}
      />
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
