import { z } from "zod";
import { wordKey } from "./word-key";

export const discoveryDate = z.iso.date();
export const dailyQuestionId = z.string().regex(/^yds-(?:\d{2}|\d{4}-\d{2}-\d{2}-v[1-9]\d?)$/);
const academicId = z.string().regex(/^academic-(?:\d{2}|\d{4}-\d{2}-\d{2}-v[1-9]\d?)$/);
const brief = z.string().trim().min(1).max(180);
const sentence = z.string().trim().min(1).max(220);
const localized = z.strictObject({ tr: sentence, en: sentence });
const term = z.string().trim().min(1).max(120);
const option = z.strictObject({ term, tr: brief });
export const dailyQuestionSchema = z
  .strictObject({
    id: dailyQuestionId,
    prompt: sentence.refine((value) => value.split("_____").length === 2),
    choices: z
      .array(option)
      .length(4)
      .refine((options) => new Set(options.map((x) => wordKey(x.term))).size === 4),
    correct: z.number().int().min(0).max(3),
    reason: localized,
    translation: sentence,
    level: z.enum(["B2", "C1"]),
    libraryTerm: term.optional(),
  })
  .refine((item) => item.choices[item.correct] !== undefined);
export const academicExpressionSchema = z.strictObject({
  id: academicId,
  term,
  tr: brief,
  kind: z.enum([
    "verbPhrase",
    "phrasalVerb",
    "prepositionalPhrase",
    "nounPhrase",
    "adverbial",
    "connector",
  ]),
  sentence,
  translation: sentence,
  tip: localized,
  related: z
    .array(term)
    .length(2)
    .refine((items) => new Set(items.map(wordKey)).size === items.length),
});

export const dailyPublicationSchema = z
  .strictObject({
    id: z.string(),
    day: discoveryDate,
    version: z.number().int().min(1).max(99),
    question: dailyQuestionSchema,
    expression: academicExpressionSchema,
  })
  .refine(({ id, day, version, question, expression }) => {
    const edition = `${day}-v${version}`;
    return (
      id === `discovery-${edition}` &&
      question.id === `yds-${edition}` &&
      expression.id === `academic-${edition}`
    );
  });

export type DailyPublication = z.infer<typeof dailyPublicationSchema>;
export type DailyQuestion = z.infer<typeof dailyQuestionSchema>;
export type AcademicExpression = z.infer<typeof academicExpressionSchema>;

export function spacedDiscovery<T>(pool: readonly T[], categorize: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of pool) {
    const key = categorize(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()]
    .flatMap((group) => group.map((item, index) => ({ item, slot: (index + 0.5) / group.length })))
    .sort((a, b) => a.slot - b.slot)
    .map(({ item }) => item);
}

export function discoveryIndex(day: string, size: number) {
  const date = Date.parse(`${day}T00:00:00Z`);
  const days = (date - Date.UTC(2026, 11, 1)) / 86_400_000;
  return ((days % size) + size) % size;
}

export function createDiscoverySchedule(
  questions: readonly DailyQuestion[],
  expressions: readonly AcademicExpression[],
) {
  function balanced<T extends { id: string }>(pool: readonly T[], categorize: (item: T) => string) {
    return [pool[0], ...spacedDiscovery(pool, categorize).filter((item) => item.id !== pool[0].id)];
  }
  const plannedQuestions = balanced(questions, (item) => item.level);
  const plannedExpressions = balanced(expressions, (item) => item.kind);
  return (day: string) => {
    const rollout = day >= "2026-12-02";
    return {
      question: (rollout ? plannedQuestions : questions)[discoveryIndex(day, questions.length)],
      expression: (rollout ? plannedExpressions : expressions)[
        discoveryIndex(day, expressions.length)
      ],
    };
  };
}

export const discoveryPublicSchema = z
  .strictObject({
    id: z.string(),
    day: discoveryDate,
    version: z.number().int().min(1).max(99),
    source: z.enum(["pool", "scheduled"]),
    question: z.strictObject({
      id: dailyQuestionId,
      prompt: sentence,
      choices: z.array(z.strictObject({ term })).length(4),
    }),
    expression: academicExpressionSchema,
  })
  .refine(({ id, day, version, question, expression }) => {
    const edition = `${day}-v${version}`;
    return (
      id === `discovery-${edition}` &&
      question.id === `yds-${edition}` &&
      expression.id === `academic-${edition}`
    );
  });
export const discoveryReceiptSchema = z.strictObject({
  id: z.string(),
  choice: z.number().int().min(0).max(3),
  question: dailyQuestionSchema,
  new: z.boolean(),
});
export type DiscoveryPublic = z.infer<typeof discoveryPublicSchema>;
export type DiscoveryReceipt = z.infer<typeof discoveryReceiptSchema>;
