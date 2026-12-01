import type { WordEntry } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { completedOn, readDailyGoal, stepDailyGoal } from "@/shared/lib/daily-progress";
import { dateParts } from "@/shared/lib/istanbul-date";
import { Button } from "@/shared/ui/button";
import { type GroupFilter, wordCounts } from "@/shared/vocabulary/word-groups";
import { getStreak } from "../model/streak";
import "./focused-hero.css";
import { DailyGoalHero } from "./daily-goal-hero";
import { DashboardLibrary } from "./dashboard-library";
import { DashboardStudySuggestion } from "./dashboard-study-suggestion";
import { StreakCard } from "./streak-card";

interface DashboardPageProps {
  words: WordEntry[];
  libraryReady: boolean;
  onGoalChange: (goal: number, previous: number) => Promise<boolean>;
  onAddWord: () => void;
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
  onGoalChange,
  onAddWord,
  onOpenLibrary,
  onStartLearning,
  celebrationDay,
  onCelebrated,
  onOpenPlan,
}: DashboardPageProps) {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const today = dateParts(now, i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR");
  const [dailyGoal, setDailyGoalState] = useState(loadGoal);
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
  try {
    history = { words: completedOn(now), streak: getStreak(now) };
  } catch {
    history = null;
  }

  const counts = libraryReady ? wordCounts(words) : null;

  async function changeGoal(step: number) {
    if (dailyGoal === null) return;
    const goal = stepDailyGoal(dailyGoal, step);
    if (goal === dailyGoal) return;
    const request = ++goalRequest.current;
    setNow(new Date());
    setDailyGoalState(goal);
    const saved = await onGoalChange(goal, dailyGoal);
    if (request === goalRequest.current && !saved) setDailyGoalState(loadGoal());
  }

  return (
    <div className="focused-dashboard">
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
            role="alert"
            className="focused-dashboard__error mt-5 flex flex-wrap items-center gap-3 rounded-lg p-3 text-sm"
          >
            <p>{t(dailyGoal === null ? "dashboard.goalError" : "dashboard.historyError")}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDailyGoalState(loadGoal());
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
      {history && <StreakCard streak={history.streak} />}

      <DashboardLibrary counts={counts} onAddWord={onAddWord} onOpenLibrary={onOpenLibrary} />

      {counts && counts.review > 0 && (
        <DashboardStudySuggestion
          reviewCount={counts.review}
          onReview={() => onOpenLibrary("review")}
        />
      )}
    </div>
  );
}
