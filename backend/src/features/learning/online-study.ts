import {
  type GameSession,
  maxTrainingBatchSize,
  type OnlineCommand,
  type OnlineView,
  type TrainingSnapshot,
} from "@yds-atlas/shared";
import { advance, makeQuestion, recordAnswer } from "@yds-atlas/shared/game-engine";
import {
  applyTrainingAction,
  isLessonPhase,
  isTrainingPhase,
} from "@yds-atlas/shared/training-engine";
import { invalidAssessment } from "./assessment-scoring";
import { onlineView, opaque, takeOnlineAction } from "./online-question";

export type StudyProjectionMode = "resume" | "legacy" | "training";

function studyKey(state: GameSession, revision: number) {
  return opaque(
    state,
    revision,
    JSON.stringify([
      state.phase,
      state.groupIndex,
      state.queue,
      state.stageCompleted,
      !!state.answer,
    ]),
    0,
  );
}

function frame(id: string, rev: number, state: GameSession): OnlineView | undefined {
  if (!["flashcards", "meaning", "context", "matching"].includes(state.phase)) return;
  const view = { ...onlineView(id, rev, "active", state), studyKey: studyKey(state, rev) };
  const q = state.phase === "meaning" || state.phase === "context" ? makeQuestion(state) : null;
  if (!q || state.answer) return view;
  return {
    ...view,
    study: {
      quiz: {
        continueKey: studyKey(recordAnswer(state, q.correct), rev + 1),
        example: state.phase === "meaning" ? q.example?.sentence : undefined,
      },
    },
  };
}

export function projectStudyView(
  id: string,
  rev: number,
  status: OnlineView["status"],
  state: GameSession,
  accepted?: ReadonlyMap<string, number>,
  mode: StudyProjectionMode = "resume",
): OnlineView {
  const view: OnlineView = {
    ...onlineView(id, rev, status, state, accepted),
    trainingBatchLimit: maxTrainingBatchSize,
  };
  if (status !== "active") return view;
  if (mode === "resume" && state.trainingSeed && isLessonPhase(state.phase, state.dailyFinal)) {
    const training: TrainingSnapshot = {
      trainingSeed: state.trainingSeed,
      lessonVersion: 1,
      dailyFinal: state.dailyFinal,
      ...(state.version === 3 && { scoringPolicy: "assessment-v3" }),
      version: state.version,
      day: state.day,
      phase: state.phase,
      groupMatching: state.groupMatching,
      words: state.words,
      batchSize: state.batchSize,
      groupIndex: state.groupIndex,
      queue: state.queue,
      stageCompleted: state.stageCompleted,
      attempts: state.attempts,
      matching: state.matching,
      answer: state.answer,
    };
    // Keep the legacy training field limited to its original phases.
    // Personal lessons use owned words and a presentation seed. Official scoring state stays private.
    if (isTrainingPhase(state.phase)) view.training = training;
    else view.dailyFinalSnapshot = training;
  }
  if (mode === "training") return view;
  if (state.phase === "matching" || view.educationalFinalMatching)
    return { ...view, study: { pairs: true } };
  if (state.phase === "flashcards") {
    const cards: OnlineView[] = [];
    let cursor = state;
    for (let i = 1; i <= 5 && cursor.phase === "flashcards"; i++) {
      cursor = advance(cursor);
      const item = frame(id, rev + i, cursor);
      if (!item) break;
      cards.push(item);
    }
    return { ...view, studyKey: studyKey(state, rev), study: { cards } };
  }
  if (state.phase !== "meaning" && state.phase !== "context") return view;
  if (state.answer) {
    return {
      ...view,
      studyKey: studyKey(state, rev),
      study: { next: frame(id, rev + 1, advance(state)) },
    };
  }
  const question = makeQuestion(state);
  if (!question) return view;
  const answered = recordAnswer(state, question.correct);
  const wrong = question.choices.find((text) => text !== question.correct);
  return {
    ...view,
    studyKey: studyKey(state, rev),
    study: {
      quiz: {
        continueKey: studyKey(answered, rev + 1),
        correct: frame(id, rev + 2, advance(answered)),
        incorrect:
          wrong === undefined ? undefined : frame(id, rev + 2, advance(recordAnswer(state, wrong))),
        // Meaning prompts already show this word. Context prompts keep the unfilled sentence on the server.
        example: state.phase === "meaning" ? question.example?.sentence : undefined,
      },
    },
  };
}

export function runStudyCommand(id: string, state: GameSession, cmd: OnlineCommand) {
  const { action, pairs, revision, study, training } = cmd;
  if (training) {
    if (action.kind !== "next" || study || pairs) throw invalidAssessment();
    let next = state;
    for (const step of training) {
      const applied = applyTrainingAction(next, step);
      if (applied === next) throw invalidAssessment();
      next = applied;
    }
    return { state: next, revision: revision + training.length };
  }
  if (!pairs && !study)
    return { state: takeOnlineAction(id, revision, state, action), revision: revision + 1 };
  let next = state;
  if (pairs) {
    if (
      study ||
      (state.phase !== "matching" && !(state.phase === "final-matching" && state.trainingSeed)) ||
      action.kind !== "match-pair"
    )
      throw invalidAssessment();
    const original = onlineView(id, revision, "active", state);
    const pending = [action, ...pairs];
    for (const [index, pair] of pending.entries()) {
      const current = onlineView(id, revision + index, "active", next);
      const resolve = (side: "left" | "right", token: string) => {
        const position =
          original.choices
            ?.filter((tile) => tile.side === side)
            .findIndex((tile) => tile.token === token) ?? -1;
        const choice = current.choices?.filter((tile) => tile.side === side)[position];
        if (!choice || choice.matched) throw invalidAssessment();
        return choice.token;
      };
      next = takeOnlineAction(id, revision + index, next, {
        kind: "match-pair",
        left: resolve("left", pair.left),
        right: resolve("right", pair.right),
      });
    }
    return { state: next, revision: revision + pending.length };
  }
  if (action.kind !== "choose" && action.kind !== "next") throw invalidAssessment();
  const steps = study ?? [];
  if (
    steps[0]?.action.kind !== action.kind ||
    (action.kind === "choose" &&
      (steps[0].action.kind !== "choose" || steps[0].action.token !== action.token))
  )
    throw invalidAssessment();
  for (const [index, step] of steps.entries()) {
    if (
      (next.phase !== "flashcards" && next.phase !== "meaning" && next.phase !== "context") ||
      step.key !== studyKey(next, revision + index)
    )
      throw invalidAssessment();
    const advanced = takeOnlineAction(id, revision + index, next, step.action);
    if (advanced === next) throw invalidAssessment();
    next = advanced;
  }
  return { state: next, revision: revision + steps.length };
}
