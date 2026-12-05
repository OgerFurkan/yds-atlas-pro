import {
  type GameSession,
  type OnlineCommand,
  onlineCommandSchema,
  type TrainingAction,
  trainingActionSchema,
  trainingBatchSize,
} from "@yds-atlas/shared";
import { applyTrainingAction, isTrainingPhase } from "@yds-atlas/shared/training-engine";
import { z } from "zod";

export const maxTrainingPending = 2048;
const journalSchema = z.strictObject({
  revision: z.number().int().positive(),
  steps: z.array(trainingActionSchema).max(maxTrainingPending),
  sent: onlineCommandSchema.optional(),
  cancel: z.boolean().optional(),
});
export type TrainingJournal = z.infer<typeof journalSchema>;

export function prepareTrainingCommand(journal: TrainingJournal): OnlineCommand {
  if (journal.sent) return journal.sent;
  const identity = { command: crypto.randomUUID(), revision: journal.revision };
  return journal.cancel
    ? { ...identity, action: { kind: "cancel" } }
    : {
        ...identity,
        action: { kind: "next" },
        training: journal.steps.slice(0, trainingBatchSize),
      };
}

export function applyTrainingSteps(base: GameSession, steps: readonly TrainingAction[]) {
  let state = base;
  let visible = base;
  for (const step of steps) {
    const next = applyTrainingAction(state, step);
    if (next === state) return;
    if (isTrainingPhase(next.phase)) visible = next;
    state = next;
  }
  return { state, visible };
}

function key(owner: string, session: string) {
  return `atlas-training-journal-v1/${owner}/${session}`;
}

export function readTrainingJournal(owner: string, session: string): TrainingJournal | undefined {
  const input = sessionStorage.getItem(key(owner, session));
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

export function writeTrainingJournal(owner: string, session: string, journal: TrainingJournal) {
  const target = key(owner, session);
  if (journal.steps.length || journal.sent || journal.cancel)
    sessionStorage.setItem(target, JSON.stringify(journal));
  else sessionStorage.removeItem(target);
}

export function archiveTrainingJournal(owner: string, session: string) {
  const target = key(owner, session);
  const draft = sessionStorage.getItem(target);
  if (draft === null) return;
  sessionStorage.setItem(`${target}/unconfirmed`, draft);
  sessionStorage.removeItem(target);
}
