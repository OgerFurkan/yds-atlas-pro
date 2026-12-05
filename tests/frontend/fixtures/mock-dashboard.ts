import type { WordEntry } from "../../../packages/shared/src/index";

export function mockDashboard(
  owner: string,
  words: Array<Pick<WordEntry, "score">>,
  goal: number,
  month?: string | null,
) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const currentMonth = `${today.slice(0, 7)}-01`;
  const activeMonth = month ?? currentMonth;
  const year = Number(activeMonth.slice(0, 4));
  const m = Number(activeMonth.slice(5, 7));
  const dates = Array.from(
    { length: new Date(Date.UTC(year, m, 0)).getUTCDate() },
    (_, i) => `${activeMonth.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`,
  );
  if (!dates.includes(today)) dates.push(today);
  const days = Object.fromEntries(
    dates.map((day) => [day, day === today ? "incomplete" : day > today ? "future" : "unknown"]),
  );
  return {
    version: 1,
    owner,
    today,
    month: activeMonth,
    earliestMonth: `${Number(today.slice(0, 4)) - 1}-01-01`,
    goal,
    todayCount: 0,
    current: 0,
    longest: null,
    days,
    completed: 0,
    known: 0,
    practiced: null,
    added: 0,
    counts: {
      total: words.length,
      hard: words.filter((x) => x.score < 40).length,
      review: words.filter((x) => x.score >= 40 && x.score < 80).length,
      learned: words.filter((x) => x.score >= 80).length,
    },
  };
}
