import { type DashboardSummary, type WordEntry, wordKey } from "@yds-atlas/shared";
import {
  dayOffset,
  startOfWeek,
  timeZone,
  weekdayIndex,
  weekdayLabels,
} from "@/shared/lib/istanbul-date";
import type { getStreak } from "./streak";

export type StreakHistory = ReturnType<typeof getStreak>;

export function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

export function adjacentMonth(month: string, step: -1 | 1) {
  return monthStart(dayOffset(month, step === -1 ? -1 : 32));
}

export function calendarMonthDays(month: string) {
  const first = dayOffset(month, -weekdayIndex(month));
  const next = adjacentMonth(month, 1);
  const days: { date: string; inMonth: boolean }[] = [];
  for (let day = first; day < next || days.length % 7; day = dayOffset(day, 1)) {
    days.push({ date: day, inMonth: day >= month && day < next });
  }
  return days;
}

export function streakDayStatus(streak: StreakHistory, date: string) {
  if (date > streak.today) return "future";
  if (streak.completed.has(date)) return "completed";
  if (streak.incomplete.has(date)) return "incomplete";
  return "unknown";
}

// An open day counts as a result only after the daily goal is completed.
export function monthCompletionSummary(
  streak: StreakHistory,
  days: ReturnType<typeof calendarMonthDays>,
) {
  let completed = 0;
  let known = 0;
  for (const { date, inMonth } of days) {
    if (!inMonth) continue;
    const status = streakDayStatus(streak, date);
    if (status === "completed") {
      completed++;
      known++;
    } else if (status === "incomplete" && date < streak.today) {
      known++;
    }
  }
  return { completed, known };
}

const libraryDate = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function earliestCalendarMonth(streak: StreakHistory, words: readonly WordEntry[] | null) {
  const previousYear = String(Number(streak.today.slice(0, 4)) - 1).padStart(4, "0");
  return [
    `${previousYear}${streak.today.slice(4, 7)}-01`,
    ...(streak.firstKnownDay ? [monthStart(streak.firstKnownDay)] : []),
    ...(words ?? []).map(({ createdAt }) => monthStart(libraryDate.format(new Date(createdAt)))),
  ].sort()[0];
}

export function monthActivity(
  streak: StreakHistory,
  month: string,
  words: readonly WordEntry[] | null,
) {
  const next = adjacentMonth(month, 1);
  const added = words?.filter(({ createdAt }) => {
    const day = libraryDate.format(new Date(createdAt));
    return day >= month && day < next && day <= streak.today;
  });
  const progress = Object.entries(streak.progressByDay)
    .filter(([day]) => day >= month && day < next && day <= streak.today)
    .map(([, ids]) => ids);
  return {
    added: added ? new Set(added.map((entry) => wordKey(entry.word))).size : null,
    practiced: progress.length ? new Set(progress.flat()).size : null,
  };
}

export function dashboardStreak(summary: DashboardSummary): StreakHistory {
  const { today, current, longest, days } = summary;
  const values = Object.entries(days);
  const completed = new Set(
    values.filter(([, state]) => state === "completed").map(([day]) => day),
  );
  const incomplete = new Set(
    values.filter(([, state]) => state === "incomplete").map(([day]) => day),
  );
  const monday = startOfWeek(today);
  return {
    today,
    current,
    longest: longest ?? 0,
    completed,
    incomplete,
    firstKnownDay: longest === null ? null : summary.earliestMonth,
    todayCompleted: completed.has(today),
    progressByDay: {},
    week: weekdayLabels.map((label, index) => {
      const day = dayOffset(monday, index);
      return {
        label,
        date: day,
        completed: completed.has(day),
        today: day === today,
        future: day > today,
      };
    }),
  };
}
