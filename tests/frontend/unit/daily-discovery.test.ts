import { expect, test } from "bun:test";
import {
  discoveryFor,
  discoveryStorageKey,
  expressionLibraryInput,
  persistDiscoveryChoice,
  questionLetters,
  questionLibraryInput,
  readDiscoveryChoice,
} from "../../../frontend/src/features/dashboard/model/daily-discovery";
import { dayOffset, localDateKey } from "../../../frontend/src/shared/lib/istanbul-date";
import { wordKey } from "../../../packages/shared/src/index";
import { installMemoryStorage } from "../helpers/memory-storage";

test("30 distinct Istanbul days use validated original questions and academic expressions", () => {
  const start = "2026-12-01";
  const days = Array.from({ length: 30 }, (_, index) => discoveryFor(dayOffset(start, index)));
  expect(new Set(days.map(({ question }) => question.id)).size).toBe(30);
  expect(new Set(days.map(({ question }) => question.prompt)).size).toBe(30);
  expect(new Set(days.map(({ expression }) => expression.id)).size).toBe(30);
  expect(new Set(days.map(({ expression }) => wordKey(expression.term))).size).toBe(30);
  expect(discoveryFor(dayOffset(start, 30))).toEqual(days[0]);
  expect(discoveryFor(dayOffset(start, -1)).question.id).toBe("yds-30");
  expect(discoveryFor(dayOffset(start, -1)).expression.id).toBe("academic-30");
  expect(days[0].question.id).toBe("yds-01");
  expect(days[0].expression.id).toBe("academic-01");
  for (let offset = 0; offset < 30; offset++) {
    const cycle = Array.from({ length: 30 }, (_, index) =>
      discoveryFor(dayOffset(start, offset + index)),
    );
    expect(new Set(cycle.map(({ question }) => question.id)).size).toBe(30);
    expect(new Set(cycle.map(({ expression }) => expression.id)).size).toBe(30);
  }
  expect(days.filter(({ question }) => question.level === "C1")).toHaveLength(6);
  for (let offset = 0; offset < 30; offset++) {
    const week = Array.from({ length: 7 }, (_, index) =>
      discoveryFor(dayOffset(start, offset + index)),
    );
    expect(week.some(({ question }) => question.level === "C1")).toBe(true);
    expect(new Set(week.map(({ expression }) => expression.kind)).size).toBeGreaterThanOrEqual(3);
  }
  expect(questionLetters).toEqual(["A", "B", "C", "D"]);
  for (const { question, expression } of days) {
    expect(question.choices).toHaveLength(4);
    expect(questionLibraryInput(question).meanings).toEqual([
      question.choices[question.correct].tr,
    ]);
    const input = expressionLibraryInput(expression, "Academic phrase");
    expect(input.word).toBe(expression.term);
    expect(input.examples?.[0].sentence).toBe(expression.sentence);
  }
});

test("Istanbul midnight changes the content even across a UTC date boundary", () => {
  const before = localDateKey(new Date("2026-12-01T20:59:59Z"));
  const after = localDateKey(new Date("2026-12-01T21:00:00Z"));
  expect(before).toBe("2026-12-01");
  expect(after).toBe("2026-12-02");
  expect(discoveryFor(before).question.id).not.toBe(discoveryFor(after).question.id);
});

test("browser storage isolates guests and accounts and ignores stale or corrupted answers", () => {
  const memory = installMemoryStorage();
  try {
    const day = "2026-12-01";
    const next = dayOffset(day, 1);
    const { question } = discoveryFor(day);
    persistDiscoveryChoice(null, day, question.id, 3);
    persistDiscoveryChoice("synthetic-a", day, question.id, 0);
    expect(readDiscoveryChoice(null, day, question.id)).toBe(3);
    expect(readDiscoveryChoice("synthetic-a", day, question.id)).toBe(0);
    expect(readDiscoveryChoice("synthetic-b", day, question.id)).toBeNull();
    expect(readDiscoveryChoice("synthetic-a", next, discoveryFor(next).question.id)).toBeNull();
    expect(readDiscoveryChoice("synthetic-a", day, "yds-30")).toBeNull();
    expect(() => persistDiscoveryChoice(null, day, question.id, 4)).toThrow();
    memory.storage.setItem(discoveryStorageKey, '{"choice":47}');
    expect(readDiscoveryChoice(null, day, question.id)).toBeNull();
  } finally {
    memory.restore();
  }
});
