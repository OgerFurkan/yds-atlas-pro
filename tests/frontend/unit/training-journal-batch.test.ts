import { expect, test } from "bun:test";
import {
  prepareTrainingCommand,
  resumeTrainingJournal,
  type TrainingJournal,
  trainingLimit,
} from "../../../frontend/src/features/learning-game/model/training-journal";
import {
  maxTrainingBatchSize,
  onlineCommandByteLimit,
  onlineCommandSchema,
  type TrainingAction,
  trainingBatchSize,
} from "../../../packages/shared/src/online-assessment";

const pair: TrainingAction = { kind: "pair", left: 4, right: 4 };
const revision = Number.MAX_SAFE_INTEGER - maxTrainingBatchSize;
const journal: TrainingJournal = { revision, steps: Array.from({ length: 89 }, () => pair) };

test("advertised batches stay within the UTF-8 request limit and keep the remaining steps ordered", () => {
  const limit = trainingLimit({ trainingBatchLimit: maxTrainingBatchSize });
  const command = prepareTrainingCommand(journal, limit);
  expect(limit).toBe(48);
  expect(command.training).toEqual(journal.steps.slice(0, 48));
  expect(onlineCommandSchema.safeParse(command).success).toBe(true);
  expect(new TextEncoder().encode(JSON.stringify(command)).byteLength).toBeLessThanOrEqual(
    onlineCommandByteLimit,
  );
  expect(
    onlineCommandSchema.safeParse({ ...command, training: [...command.training!, pair] }).success,
  ).toBe(false);
  expect(prepareTrainingCommand({ ...journal, sent: command }, limit)).toBe(command);
});

test("an older backend still gets 16 actions and only an unchanged revision can repack a large receipt", () => {
  const limit = trainingLimit({});
  expect(limit).toBe(trainingBatchSize);
  const large = prepareTrainingCommand(journal, maxTrainingBatchSize);
  const pending = { ...journal, sent: large };
  const uncommitted = resumeTrainingJournal(pending, revision, limit);
  expect(uncommitted?.steps).toBe(journal.steps);
  const small = prepareTrainingCommand(uncommitted!, limit);
  expect(small.command).not.toBe(large.command);
  expect(small.training).toEqual(journal.steps.slice(0, limit));
  expect(resumeTrainingJournal(pending, revision + maxTrainingBatchSize, limit)).toBeUndefined();
  expect(resumeTrainingJournal(pending, revision + 1, limit)).toBeUndefined();
  expect(
    resumeTrainingJournal(pending, revision + maxTrainingBatchSize, maxTrainingBatchSize),
  ).toBe(pending);
  expect(prepareTrainingCommand({ ...journal, cancel: true }, limit).training).toBeUndefined();
});
