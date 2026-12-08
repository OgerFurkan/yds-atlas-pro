import { z } from "zod";
import type { GameSession, phases } from "./learning-game";
import type { WordEntry, WordExample } from "./word-schema";

export const onlineStartSchema = z.strictObject({
  command: z.uuid(),
  words: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length),
  batchSize: z.union([z.literal(5), z.literal(10)]),
  day: z.number().int().min(1).max(60).optional(),
  dayStudy: z.literal(true).optional(),
  personalStudy: z.literal(true).optional(),
});
const choiceToken = z.string().regex(/^[a-f0-9]{32}$/);

const confidenceValue = z.union([z.literal(-10), z.literal(0), z.literal(20)]);
export const onlineActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("choose"), token: choiceToken }),
  z.strictObject({ kind: z.literal("match-pair"), left: choiceToken, right: choiceToken }),
  z.strictObject({ kind: z.literal("next") }),
  z.strictObject({
    kind: z.literal("confidence"),
    value: confidenceValue,
  }),
  z.strictObject({ kind: z.literal("confidence-next"), value: confidenceValue }),
  z.strictObject({ kind: z.literal("cancel") }),
]);
const studyToken = z.string().regex(/^[a-f0-9]{32}$/);
const studyActionSchema = z.union([
  z.strictObject({ kind: z.literal("next") }),
  z.strictObject({ kind: z.literal("choose"), token: choiceToken }),
]);
export const trainingBatchSize = 16;
export const maxTrainingBatchSize = 48;
export const onlineCommandByteLimit = 2048;
export const trainingActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("next") }),
  z.strictObject({ kind: z.literal("retry") }),
  z.strictObject({ kind: z.literal("confidence"), value: confidenceValue }),
  z.strictObject({ kind: z.literal("answer"), index: z.number().int().min(0).max(3) }),
  z.strictObject({
    kind: z.literal("pair"),
    left: z.number().int().min(0).max(4),
    right: z.number().int().min(0).max(4),
  }),
]);
export const trainingBatchSchema = z.array(trainingActionSchema).min(1).max(maxTrainingBatchSize);
export type TrainingAction = z.infer<typeof trainingActionSchema>;
export type TrainingSnapshot = Pick<
  GameSession,
  | "version"
  | "day"
  | "groupMatching"
  | "words"
  | "batchSize"
  | "groupIndex"
  | "queue"
  | "stageCompleted"
  | "attempts"
  | "matching"
  | "answer"
> & {
  phase: Exclude<GameSession["phase"], "complete">;
  dailyFinal?: true;
  trainingSeed: string;
  lessonVersion?: 1;
  scoringPolicy?: "assessment-v3";
};
export const onlineCommandSchema = z.strictObject({
  command: z.uuid(),
  revision: z.number().int().positive(),
  action: onlineActionSchema,
  training: trainingBatchSchema.optional(),
  study: z
    .array(z.strictObject({ key: studyToken, action: studyActionSchema }))
    .min(1)
    .max(6)
    .optional(),
  pairs: z
    .array(z.strictObject({ left: choiceToken, right: choiceToken }))
    .min(1)
    .max(5)
    .optional(),
});
export type OnlineCommand = z.infer<typeof onlineCommandSchema>;
export type OnlineStart = z.infer<typeof onlineStartSchema>;
export type OnlineAction = z.infer<typeof onlineActionSchema>;
export type OnlineLesson = Pick<
  WordEntry,
  | "word"
  | "meanings"
  | "partOfSpeech"
  | "cefr"
  | "usageNote"
  | "pronunciationUk"
  | "pronunciationUs"
  | "attribution"
> & { sentence?: string; translation?: string; examples: WordExample[] };

export type OnlineView = {
  id: string;
  revision: number;
  status: "active" | "complete" | "cancelled" | "expired";
  phase: (typeof phases)[number];
  group: number;
  total: number;
  done: number;
  day?: number;
  batchSize: OnlineStart["batchSize"];
  groupMatching: boolean;
  finalMatching: boolean;
  moreMatches?: boolean;
  matchPair?: true;
  matchRetryPair?: true;
  answerFeedback?: { selected: string; correct: string; confidence: -10 | 0 | 20 | null };
  matchedPair?: { word: string; meaning: string };
  resultTotals?: { correct: number; total: number };
  prompt?: string;
  lesson?: OnlineLesson;
  choices?: {
    token: string;
    text: string;
    side?: "left" | "right";
    selected?: boolean;
    matched?: boolean;
  }[];
  feedback?: boolean;
  confidence?: boolean;
  confidenceAdvance?: true;
  educationalFinalMatching?: true;
  next?: boolean;
  results?: { word: string; meaning: string; score: number | null }[];
  training?: TrainingSnapshot;
  dailyFinalSnapshot?: TrainingSnapshot;
  trainingBatchLimit?: typeof maxTrainingBatchSize;
  studyKey?: string;
  study?: {
    cards?: OnlineView[];
    quiz?: { continueKey: string; correct?: OnlineView; incorrect?: OnlineView; example?: string };
    next?: OnlineView;
    pairs?: true;
  };
};

export const lessonDictionaryContextSchema = z.strictObject({
  session: z.uuid(),
  revision: z.number().int().min(1).max(2147483647),
  steps: z.array(trainingActionSchema).max(maxTrainingBatchSize),
  question: z.strictObject({
    phase: z.enum(["context", "final-context"]),
    wordId: z.uuid(),
    group: z.number().int().min(0).max(99),
    done: z.number().int().min(0).max(100),
    attempt: z.number().int().min(0).max(2147483647),
  }),
  word: z
    .string()
    .max(45)
    .regex(/^[a-z]+(?:[-'][a-z]+)*$/),
});
export type LessonDictionaryContext = z.infer<typeof lessonDictionaryContextSchema>;
