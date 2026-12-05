import { advance, makeQuestion, recordAnswer } from "./game-engine";
import type { GameSession } from "./learning-game";
import { continueMatching, retryMatching, selectMatching } from "./matching-engine";
import type { TrainingAction, TrainingSnapshot } from "./online-assessment";

export function isTrainingPhase(phase: GameSession["phase"]): phase is TrainingSnapshot["phase"] {
  return (
    phase === "flashcards" || phase === "matching" || phase === "meaning" || phase === "context"
  );
}

export function openTraining(snapshot: TrainingSnapshot): GameSession {
  return {
    ...snapshot,
    id: snapshot.trainingSeed,
    assessment: {},
    scoreChanges: {},
    finalCorrect: 0,
    finalTotal: 0,
    tutorial: false,
    saved: false,
  };
}

/** Use the same educational rules during presentation and authoritative replay. */
export function applyTrainingAction(state: GameSession, action: TrainingAction): GameSession {
  if (!state.trainingSeed || !isTrainingPhase(state.phase)) return state;
  if (action.kind === "next") {
    return state.phase === "matching" ? continueMatching(state) : advance(state);
  }
  if (action.kind === "answer") {
    if (state.phase !== "meaning" && state.phase !== "context") return state;
    const choice = makeQuestion(state)?.choices[action.index];
    return choice === undefined ? state : recordAnswer(state, choice);
  }
  const board = state.matching;
  if (state.phase !== "matching" || !board) return state;
  if (action.kind === "retry")
    return board.feedback?.correct === false ? retryMatching(state) : state;
  const left = board.left[action.left];
  const right = board.right[action.right];
  if (
    !left ||
    !right ||
    board.feedback?.correct === false ||
    board.matched.includes(left) ||
    board.matched.includes(right)
  )
    return state;
  const ready = { ...state, matching: { ...board, selectedLeft: null, selectedRight: null } };
  return selectMatching(selectMatching(ready, "left", left), "right", right);
}
