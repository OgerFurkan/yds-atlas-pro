import { describe, expect, test } from "bun:test";
import {
  projectStudyView,
  runStudyCommand,
} from "../../../backend/src/features/learning/online-study";
import { createAssessmentSnapshot, makeQuestion } from "../../../packages/shared/src/game-engine";
import {
  onlineCommandSchema,
  type TrainingAction,
} from "../../../packages/shared/src/online-assessment";
import {
  applyTrainingAction,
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
    ...createAssessmentSnapshot(readyDayWords.slice(0, 10), 5, crypto.randomUUID()),
    trainingSeed: seed,
  };

  test("streams all training phases across groups using the same engine and keeps final private", () => {
    const initial = projectStudyView(id, 1, "active", start);
    const snapshot = initial.training!;
    expect(snapshot.trainingSeed).toBe(seed);
    expect(snapshot.trainingSeed).not.toBe(start.id);
    expect(snapshot).not.toHaveProperty("assessment");
    expect(JSON.stringify(snapshot)).not.toContain(start.id);

    let client = openTraining(snapshot);
    let server = start;
    let revision = 1;
    let steps: TrainingAction[] = [];
    for (let i = 0; isTrainingPhase(client.phase) && i < 120; i++) {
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
    expect(server.groupIndex).toBe(1);
    expect(server.assessment).toEqual({});
    expect(server.finalTotal).toBe(0);
    const final = projectStudyView(id, revision, "active", server);
    expect(final.training).toBeUndefined();
    expect(final.study).toBeUndefined();
    expect(final.answerFeedback).toBeUndefined();
    expect(() => runStudyCommand(id, server, aggregate(revision, [{ kind: "next" }]))).toThrow();
  });

  test("rejects oversized, fabricated and mixed commands without modifying the saved phase", () => {
    expect(() =>
      aggregate(
        1,
        Array.from({ length: 17 }, () => ({ kind: "next" })),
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
