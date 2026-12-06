import type { GamePhase } from "./game-session";

export type ProgressInput = {
  total: number;
  batchSize: number;
  phase: GamePhase;
  group: number;
  done: number;
  groupMatching: boolean;
  finalMatching: boolean;
};

export function gameProgress({
  total,
  batchSize,
  phase,
  group,
  done,
  groupMatching,
  finalMatching,
}: ProgressInput) {
  const groups = Math.ceil(total / batchSize);
  const final = phase.startsWith("final-");
  const stages = groupMatching
    ? ["flashcards", "matching", "meaning", "context"]
    : ["flashcards", "meaning", "context"];
  const active = final || phase === "complete" ? stages.length : stages.indexOf(phase);
  const finals = finalMatching
    ? ["final-matching", "final-meaning", "final-context"]
    : ["final-meaning", "final-context"];
  const stageTotal = final ? total : Math.min(batchSize, total - (group - 1) * batchSize);
  const completed = final
    ? groups * stages.length + finals.indexOf(phase)
    : (group - 1) * stages.length + active;
  const percent =
    phase === "complete"
      ? 100
      : Math.round(
          ((completed + done / Math.max(1, stageTotal)) /
            (groups * stages.length + finals.length)) *
            100,
        );
  return { groups, final, active, percent, stageTotal };
}
