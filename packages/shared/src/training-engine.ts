import { advance, isFinal, makeQuestion, recordAnswer, setConfidence } from "./game-engine";
import type { GameSession } from "./learning-game";
import { continueMatching, retryMatching, selectMatching } from "./matching-engine";
import type {
  LessonDictionaryContext,
  TrainingAction,
  TrainingSnapshot,
} from "./online-assessment";

export function isTrainingPhase(
  phase: GameSession["phase"],
): phase is "flashcards" | "matching" | "meaning" | "context" {
  return (
    phase === "flashcards" || phase === "matching" || phase === "meaning" || phase === "context"
  );
}

export function isLessonPhase(
  phase: GameSession["phase"],
  dailyFinal?: true,
): phase is TrainingSnapshot["phase"] {
  return isTrainingPhase(phase) || (dailyFinal === true && phase.startsWith("final-"));
}

export function openTraining(snapshot: TrainingSnapshot): GameSession {
  const { lessonVersion: _lessonVersion, scoringPolicy: _scoringPolicy, ...progress } = snapshot;
  return {
    ...progress,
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
  if (!state.trainingSeed || !isLessonPhase(state.phase, state.dailyFinal)) return state;
  const matching = state.phase === "matching" || state.phase === "final-matching";
  if (action.kind === "confidence")
    return isFinal(state) && state.answer?.confidence !== action.value
      ? setConfidence(state, action.value)
      : state;
  if (action.kind === "next") {
    return matching ? continueMatching(state) : advance(state);
  }
  if (action.kind === "answer") {
    if (matching || state.phase === "flashcards") return state;
    const choice = makeQuestion(state)?.choices[action.index];
    return choice === undefined ? state : recordAnswer(state, choice);
  }
  const board = state.matching;
  if (!matching || !board) return state;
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

export function lessonContextQuestion(
  state: GameSession,
): LessonDictionaryContext["question"] | undefined {
  const { phase, groupIndex, stageCompleted, queue, attempts, dailyFinal } = state;
  const wordId = queue[0];
  if (!dailyFinal || !wordId || (phase !== "context" && phase !== "final-context")) return;
  return {
    phase,
    wordId,
    group: groupIndex,
    done: stageCompleted,
    attempt: attempts[`${phase}:${wordId}`] ?? 0,
  };
}
