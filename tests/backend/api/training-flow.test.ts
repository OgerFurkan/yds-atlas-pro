import { describe, expect, test } from "bun:test";
import {
  projectStudyView,
  runStudyCommand,
} from "../../../backend/src/features/learning/online-study";
import {
  createAssessmentSnapshot,
  makeQuestion,
  resultScore,
} from "../../../packages/shared/src/game-engine";
import {
  maxTrainingBatchSize,
  onlineCommandSchema,
  type TrainingAction,
} from "../../../packages/shared/src/online-assessment";
import {
  applyTrainingAction,
  isLessonPhase,
  isTrainingPhase,
  openTraining,
} from "../../../packages/shared/src/training-engine";
import { readyDayWords } from "../../frontend/fixtures/day-study-words";

const aggregate = (revision: number, training: TrainingAction[]) =>
  onlineCommandSchema.parse({
    command: crypto.randomUUID(),
    action: { kind: "next" },
    revision,
    training,
  });

describe("independent training flow", () => {
  const id = crypto.randomUUID();
  const seed = crypto.randomUUID();
  const start = {
    ...createAssessmentSnapshot(readyDayWords.slice(0, 13), 5, crypto.randomUUID()),
    trainingSeed: seed,
  };

  test("streams all training phases across groups using the same engine and keeps final private", () => {
    const initial = projectStudyView(id, 1, "active", start);
    const snapshot = initial.training!;
    expect(snapshot.trainingSeed).toBe(seed);
    expect(snapshot.lessonVersion).toBe(1);
    expect(snapshot.scoringPolicy).toBe("assessment-v3");
    expect(snapshot.words).toHaveLength(13);
    expect(snapshot.trainingSeed).not.toBe(start.id);
    expect(snapshot).not.toHaveProperty("assessment");
    expect(JSON.stringify(snapshot)).not.toContain(start.id);

    let client = openTraining(snapshot);
    let server = start;
    let revision = 1;
    let steps: TrainingAction[] = [];
    for (let i = 0; isTrainingPhase(client.phase) && i < 160; i++) {
      let step: TrainingAction = { kind: "next" };
      const board = client.matching;
      if (client.phase === "matching" && board && board.left.length > board.matched.length) {
        const left = board.left.findIndex((word) => !board.matched.includes(word));
        step = { kind: "pair", left, right: board.right.indexOf(board.left[left]) };
      } else if ((client.phase === "context" || client.phase === "meaning") && !client.answer) {
        const question = makeQuestion(client)!;
        step = { kind: "answer", index: question.choices.indexOf(question.correct) };
      }
      client = applyTrainingAction(client, step);
      steps.push(step);
      if (steps.length === 16 || !isTrainingPhase(client.phase)) {
        const outcome = runStudyCommand(id, server, aggregate(revision, steps));
        server = outcome.state as typeof start;
        revision = outcome.revision;
        steps = [];
        expect(client.phase).toBe(server.phase);
        expect(client.groupIndex).toBe(server.groupIndex);
        expect(client.stageCompleted).toBe(server.stageCompleted);
      }
    }
    expect(client.phase).toBe("final-matching");
    expect(server.groupIndex).toBe(2);
    expect(server.assessment).toEqual({});
    expect(server.finalTotal).toBe(0);
    const final = projectStudyView(id, revision, "active", server);
    expect(final.training).toBeUndefined();
    expect(final.study).toEqual({ pairs: true });
    expect(final.answerFeedback).toBeUndefined();
    expect(() => runStudyCommand(id, server, aggregate(revision, [{ kind: "next" }]))).toThrow();
  });

  test("rejects oversized, fabricated and mixed commands without modifying the saved phase", () => {
    expect(() =>
      aggregate(
        1,
        Array.from({ length: maxTrainingBatchSize + 1 }, () => ({ kind: "next" })),
      ),
    ).toThrow();
    expect(() =>
      runStudyCommand(id, start, aggregate(1, [{ kind: "next" }, { kind: "answer", index: 0 }])),
    ).toThrow();
    expect(start.stageCompleted).toBe(0);
    expect(() =>
      onlineCommandSchema.parse({
        ...aggregate(1, [{ kind: "next" }]),
        training: [{ kind: "next", score: 100 }],
      }),
    ).toThrow();
    const legacy = { ...start, trainingSeed: undefined };
    expect(projectStudyView(id, 1, "active", legacy).training).toBeUndefined();
    expect(() => runStudyCommand(id, legacy, aggregate(1, [{ kind: "next" }]))).toThrow();
  });
});

describe("final assessment round trips", () => {
  for (const phase of ["final-meaning", "final-context"] as const) {
    for (const confidence of [-10, 0, 20] as const) {
      test(`bundled ${phase} at confidence ${confidence} preserves the authoritative result`, () => {
        const base = createAssessmentSnapshot(readyDayWords.slice(0, 5), 5, crypto.randomUUID());
        const state = { ...base, phase, trainingSeed: crypto.randomUUID() };
        const current = projectStudyView(base.id, 1, "active", state);
        const solution = makeQuestion(state)?.correct;
        expect(current).not.toHaveProperty("answerFeedback");
        expect(current).not.toHaveProperty("training");
        expect(current).not.toHaveProperty("confidenceAdvance");
        const token = current.choices?.find((item) => item.text === solution)?.token;
        if (!solution || !token) throw new Error("Final question fixture is incomplete.");
        const send = (
          state: typeof base,
          revision: number,
          action: Parameters<typeof runStudyCommand>[2]["action"],
        ) => runStudyCommand(base.id, state, { command: crypto.randomUUID(), revision, action });
        expect(() => send(state, 1, { kind: "confidence-next", value: confidence })).toThrow();
        const chosen = send(state, 1, { kind: "choose", token }).state;
        expect(projectStudyView(base.id, 2, "active", chosen).confidenceAdvance).toBe(true);
        const legacyConfidence = send(chosen, 2, { kind: "confidence", value: confidence });
        const legacy = send(legacyConfidence.state, 3, { kind: "next" }).state;
        const bundled = send(chosen, 2, { kind: "confidence-next", value: confidence });
        expect(bundled.revision).toBe(3);
        expect(bundled.state).toEqual(legacy);
      });
    }
  }
});

test("daily final replays choices without trusting the browser's correctness or score", () => {
  const id = crypto.randomUUID();
  const initial = {
    ...createAssessmentSnapshot(readyDayWords.slice(0, 5), 5, crypto.randomUUID()),
    day: 1,
    trainingSeed: crypto.randomUUID(),
    dailyFinal: true as const,
  };
  let server = initial as ReturnType<typeof openTraining>;
  let client = openTraining(projectStudyView(id, 1, "active", server).training!);
  let rev = 1;
  let batch: TrainingAction[] = [];
  const expected = new Map(client.words.map(({ id }, index) => [id, index]));

  for (let i = 0; i < 100 && isLessonPhase(client.phase, client.dailyFinal); i++) {
    let step: TrainingAction = { kind: "next" };
    const board = client.matching;
    if (board?.feedback?.correct === false) step = { kind: "retry" };
    else if (board && board.matched.length < board.left.length) {
      const left = board.left.findIndex((id) => !board.matched.includes(id));
      step = { kind: "pair", left, right: board.right.indexOf(board.left[left]) };
    } else if (!board && client.phase !== "flashcards" && !client.answer) {
      const question = makeQuestion(client)!;
      const purposelyWrong =
        client.phase === "final-meaning" && expected.get(question.word.id) === 0;
      step = {
        kind: "answer",
        index: question.choices.findIndex(
          (choice) => purposelyWrong !== (choice === question.correct),
        ),
      };
    } else if (
      client.phase.startsWith("final-") &&
      client.answer?.correct &&
      client.answer.confidence === null
    ) {
      const word = makeQuestion(client)!.word;
      step = { kind: "confidence", value: ([-10, 0, 20] as const)[expected.get(word.id)! % 3] };
    }
    const next = applyTrainingAction(client, step);
    expect(next).not.toBe(client);
    client = next;
    batch.push(step);
    if (batch.length < 7 && client.phase !== "complete") continue;
    const outcome = runStudyCommand(id, server, aggregate(rev, batch));
    expect(outcome.revision).toBe(rev + batch.length);
    server = outcome.state;
    rev = outcome.revision;
    batch = [];
    expect(client).toEqual({ ...server, id: initial.trainingSeed });
    if (server.phase.startsWith("final-")) {
      const projection = projectStudyView(id, rev, "active", server);
      expect(projection.training).toBeUndefined();
      expect(projection.dailyFinalSnapshot).toBeDefined();
      expect(projection.dailyFinalSnapshot).not.toHaveProperty("assessment");
      expect(JSON.stringify(projection.dailyFinalSnapshot)).not.toContain(initial.id);
      const reopened = openTraining(projection.dailyFinalSnapshot!);
      expect(makeQuestion(reopened)).toEqual(makeQuestion(client));
      expect(reopened.matching).toEqual(client.matching);
    }
  }
  expect(server.phase).toBe("complete");
  expect(server.finalTotal).toBe(15);
  expect(server.finalCorrect).toBe(14);
  expect(server.words.map((word) => resultScore(server, word))).toEqual([50, 88, 100, 68, 88]);
  expect(() => runStudyCommand(id, server, aggregate(rev, [{ kind: "next" }]))).toThrow();
});
