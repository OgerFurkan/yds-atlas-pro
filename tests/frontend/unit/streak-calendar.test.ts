import { expect, test } from "bun:test";
import {
  adjacentMonth,
  calendarMonthDays,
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
    todayCompleted: false,
  };
  expect(streakDayStatus(streak, "2026-12-29")).toBe("completed");
  expect(streakDayStatus(streak, "2026-12-30")).toBe("unknown");
  expect(streakDayStatus(streak, "2026-12-31")).toBe("incomplete");
  expect(streakDayStatus(streak, "2027-01-01")).toBe("incomplete");
  expect(streakDayStatus(streak, "2027-01-03")).toBe("future");
});
