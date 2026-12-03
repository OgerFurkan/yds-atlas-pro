import {
  type AcademicExpression,
  academicExpressionSchema,
  createDiscoverySchedule,
  type DailyQuestion,
  dailyQuestionId,
  dailyQuestionSchema,
  type WordInput,
  wordInputSchema,
} from "@yds-atlas/shared";
import { z } from "zod";
import { readStoredText, writeStorage } from "@/shared/lib/storage";
import academic from "../data/academic-expressions.json";
import daily from "../data/daily-questions.json";

const questionPool = z
  .array(dailyQuestionSchema)
  .min(30)
  .refine((items) => new Set(items.map(({ id }) => id)).size === items.length)
  .parse(daily);
const expressionPool = z
  .array(academicExpressionSchema)
  .min(30)
  .refine((items) => new Set(items.map(({ id }) => id)).size === items.length)
  .parse(academic);

export type { AcademicExpression, DailyQuestion } from "@yds-atlas/shared";
export const questionLetters = ["A", "B", "C", "D"] as const;
export const discoveryStorageKey = "yds-atlas-daily-discovery-v2";
const attempt = z.strictObject({
  day: z.iso.date(),
  questionId: dailyQuestionId,
  choice: z.number().int().min(0).max(3),
});

export const discoveryFor = createDiscoverySchedule(questionPool, expressionPool);

export function readDiscoveryChoice(owner: string | null, day: string, questionId: string) {
  try {
    const item = attempt.safeParse(
      JSON.parse(readStoredText(discoveryStorageKey, owner) ?? "null"),
    );
    if (item.success && item.data.day === day && item.data.questionId === questionId)
      return item.data.choice;
  } catch {
    // A blocked storage permission must not prevent a local learning activity.
  }
  return null;
}

export function persistDiscoveryChoice(
  owner: string | null,
  day: string,
  questionId: string,
  choice: number,
) {
  writeStorage(discoveryStorageKey, attempt.parse({ day, questionId, choice }), owner);
}

export function questionLibraryInput(item: DailyQuestion): WordInput {
  const correct = item.choices[item.correct];
  return wordInputSchema.parse({
    word: item.libraryTerm ?? correct.term,
    meanings: [correct.tr],
    cefr: item.level,
    usageNote: item.reason.tr,
    examples: [
      { sentence: item.prompt.replace("_____", correct.term), translation: item.translation },
    ],
  });
}

export function expressionLibraryInput(item: AcademicExpression, partOfSpeech: string): WordInput {
  return wordInputSchema.parse({
    word: item.term,
    meanings: [item.tr],
    usageNote: item.tip.tr,
    alternatives: item.related,
    partOfSpeech,
    examples: [{ sentence: item.sentence, translation: item.translation }],
  });
}
