import { z } from "zod";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const day = z.iso.date();
export const dashboardMonthSchema = day.refine((value) => value.endsWith("-01"));
const state = z.enum(["completed", "incomplete", "unknown", "future"]);
export const dashboardSummarySchema = z
  .strictObject({
    version: z.literal(1),
    owner: z.uuid(),
    today: day,
    month: dashboardMonthSchema,
    earliestMonth: dashboardMonthSchema,
    goal: z.number().int().min(10).max(100).multipleOf(10),
    todayCount: count,
    current: count,
    longest: count.nullable(),
    days: z.record(day, state),
    completed: count.max(31),
    known: count.max(31),
    practiced: count.nullable(),
    added: count,
    counts: z.strictObject({ total: count, hard: count, review: count, learned: count }),
  })
  .refine((value) => {
    const { total, hard, review, learned } = value.counts;
    const days = Object.keys(value.days);
    return (
      total === hard + review + learned &&
      value.completed <= value.known &&
      value.current <= (value.longest ?? 0) &&
      value.added <= total &&
      days.length >= 28 &&
      days.length <= 38 &&
      !!value.days[value.today]
    );
  });

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
