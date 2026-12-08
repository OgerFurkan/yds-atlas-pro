import {
  type GameSession,
  maxTrainingBatchSize,
  type OnlineCommand,
  type OnlineView,
  onlineCommandSchema,
  type TrainingAction,
  trainingActionSchema,
  trainingBatchSize,
} from "@yds-atlas/shared";
import { applyTrainingAction, isLessonPhase } from "@yds-atlas/shared/training-engine";
import { z } from "zod";

export const maxTrainingPending = 2048;
const journalSchema = z.strictObject({
  revision: z.number().int().positive(),
  steps: z.array(trainingActionSchema).max(maxTrainingPending),
  sent: onlineCommandSchema.optional(),
  cancel: z.boolean().optional(),
});
export type TrainingJournal = z.infer<typeof journalSchema>;

export function trainingLimit(view: Pick<OnlineView, "trainingBatchLimit">) {
  return view.trainingBatchLimit === maxTrainingBatchSize
    ? maxTrainingBatchSize
    : trainingBatchSize;
}

export function resumeTrainingJournal(journal: TrainingJournal, revision: number, limit: number) {
  if ((journal.sent?.training?.length ?? 0) <= limit) return journal;
  // An older backend cannot verify an oversized receipt. Repack only if the
  // authoritative revision still allows the original write.
  return journal.revision === revision ? { ...journal, sent: undefined } : undefined;
}

export function prepareTrainingCommand(journal: TrainingJournal, limit: number): OnlineCommand {
  if (journal.sent) return journal.sent;
  const identity = { command: crypto.randomUUID(), revision: journal.revision };
  return journal.cancel
    ? { ...identity, action: { kind: "cancel" } }
    : {
        ...identity,
        action: { kind: "next" },
        training: journal.steps.slice(0, limit),
      };
}

export function applyTrainingSteps(base: GameSession, steps: readonly TrainingAction[]) {
  let state = base;
  let visible = base;
  for (const step of steps) {
    const next = applyTrainingAction(state, step);
    if (next === state) return;
    if (isLessonPhase(next.phase, next.dailyFinal) || next.dailyFinal) visible = next;
    state = next;
  }
  return { state, visible };
}

function key(owner: string, session: string) {
  return `atlas-training-journal-v1/${owner}/${session}`;
}

export function readTrainingJournal(owner: string, session: string): TrainingJournal | undefined {
  const target = key(owner, session);
  const input = journalStorage().getItem(target) ?? sessionStorage.getItem(target);
  if (input === null) return;
  const journal = journalSchema.parse(JSON.parse(input));
  if (
    journal.sent &&
    (journal.sent.revision !== journal.revision ||
      (!journal.sent.training && journal.sent.action.kind !== "cancel") ||
      (journal.sent.training &&
        JSON.stringify(journal.sent.training) !==
          JSON.stringify(journal.steps.slice(0, journal.sent.training.length))))
  )
    throw new Error("Training journal does not match the submitted command");
  return journal;
}

function journalStorage() {
  return navigator.locks ? localStorage : sessionStorage;
}

export function writeTrainingJournal(owner: string, session: string, journal: TrainingJournal) {
  const target = key(owner, session);
  const storage = journalStorage();
  if (journal.steps.length || journal.sent || journal.cancel)
    storage.setItem(target, JSON.stringify(journal));
  else storage.removeItem(target);
  if (storage !== sessionStorage) sessionStorage.removeItem(target);
}

export function archiveTrainingJournal(owner: string, session: string) {
  const target = key(owner, session);
  const storage = journalStorage();
  const draft = storage.getItem(target) ?? sessionStorage.getItem(target);
  if (draft === null) return;
  storage.setItem(`${target}/unconfirmed`, draft);
  storage.removeItem(target);
  if (storage !== sessionStorage) sessionStorage.removeItem(target);
}
