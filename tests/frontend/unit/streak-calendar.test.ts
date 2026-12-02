import { expect, test } from "bun:test";
import type { WordEntry } from "@yds-atlas/shared";
import {
  adjacentMonth,
  calendarMonthDays,
  earliestCalendarMonth,
  monthActivity,
  monthCompletionSummary,
  type StreakHistory,
  streakDayStatus,
} from "../../../frontend/src/features/dashboard/model/streak-calendar";

test("calendar weeks start on Monday and preserve leap day and year boundaries", () => {
  expect(calendarMonthDays("2021-02-01")).toHaveLength(28);
  expect(calendarMonthDays("2024-02-01").slice(0, 4)).toEqual([
    { date: "2024-01-29", inMonth: false },
    { date: "2024-01-30", inMonth: false },
    { date: "2024-01-31", inMonth: false },
    { date: "2024-02-01", inMonth: true },
  ]);
  expect(calendarMonthDays("2024-02-01")).toContainEqual({ date: "2024-02-29", inMonth: true });
  expect(calendarMonthDays("2026-11-01")).toHaveLength(42);
  expect(adjacentMonth("2027-01-01", -1)).toBe("2026-12-01");
  expect(adjacentMonth("2026-12-01", 1)).toBe("2027-01-01");
});

test("future, confirmed incomplete and absent dates are distinct from a goal receipt", () => {
  const streak: StreakHistory = {
    current: 0,
    longest: 1,
    completed: new Set(["2026-12-29", "2027-01-03"]),
    incomplete: new Set(["2026-12-29", "2026-12-31", "2027-01-01"]),
    week: [],
    today: "2027-01-01",
    firstKnownDay: "2026-12-29",
    progressByDay: {
      "2026-12-29": ["one", "one", "two"],
      "2026-12-31": ["two", "three"],
      "2027-01-01": ["one", "four"],
      "2027-01-03": ["future-id"],
    },
    todayCompleted: false,
  };
  expect(streakDayStatus(streak, "2026-12-29")).toBe("completed");
  expect(streakDayStatus(streak, "2026-12-30")).toBe("unknown");
  expect(streakDayStatus(streak, "2026-12-31")).toBe("incomplete");
  expect(streakDayStatus(streak, "2027-01-01")).toBe("incomplete");
  expect(streakDayStatus(streak, "2027-01-03")).toBe("future");
  const words = [
    { word: "contrast", createdAt: "2026-12-01T12:00:00Z" },
    { word: "Contrast", createdAt: "2026-12-31T20:59:59Z" },
    { word: "confirm", createdAt: "2026-12-31T21:00:00Z" },
    { word: "future", createdAt: "2027-01-03T00:00:00Z" },
  ] as WordEntry[];
  expect(monthActivity(streak, "2026-12-01", words)).toEqual({ added: 1, practiced: 3 });
  expect(monthActivity(streak, "2027-01-01", words)).toEqual({ added: 1, practiced: 2 });
  expect(monthActivity(streak, "2026-11-01", null)).toEqual({ added: null, practiced: null });
  expect(earliestCalendarMonth(streak, [])).toBe("2026-01-01");

  const december = calendarMonthDays("2026-12-01");
  const january = calendarMonthDays("2027-01-01");
  expect(monthCompletionSummary(streak, december)).toEqual({ completed: 1, known: 2 });
  expect(monthCompletionSummary(streak, january)).toEqual({ completed: 0, known: 0 });
  expect(
    monthCompletionSummary(
      { ...streak, completed: new Set([...streak.completed, streak.today]), todayCompleted: true },
      january,
    ),
  ).toEqual({ completed: 1, known: 1 });
});
