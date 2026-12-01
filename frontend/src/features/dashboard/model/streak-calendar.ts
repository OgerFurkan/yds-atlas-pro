import { dayOffset, weekdayIndex } from "@/shared/lib/istanbul-date";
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
