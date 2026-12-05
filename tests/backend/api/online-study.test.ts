import { describe, expect, test } from "bun:test";
import {
  projectStudyView,
  runStudyCommand,
} from "../../../backend/src/features/learning/online-study";
import { createAssessmentSnapshot } from "../../../packages/shared/src/game-engine";
import { readyDayWords } from "../../frontend/fixtures/day-study-words";

const id = "fbce6ecd-db1a-4c57-9ba7-6cc722d0a3e2";
const start = () => createAssessmentSnapshot(readyDayWords.slice(0, 5), 5, id);
const next = { kind: "next" } as const;
const step = (key: string) => ({ key, action: next });

describe("bounded educational progress", () => {
  test("projects the next five visible frames and commits them with one revision-fenced command", () => {
    const initial = start();
    const view = projectStudyView(id, 1, "active", initial);
    const cards = view.study?.cards ?? [];
    expect(cards.map(({ phase }) => phase)).toEqual([
      "flashcards",
      "flashcards",
      "flashcards",
      "flashcards",
      "matching",
    ]);
    const study = [view, ...cards.slice(0, 4)].map(({ studyKey }) => step(studyKey!));
    const outcome = runStudyCommand(id, initial, { command: id, revision: 1, action: next, study });
    expect(outcome.revision).toBe(6);
    expect(outcome.state.phase).toBe("matching");
    expect(outcome.state.assessment).toEqual(initial.assessment);
    expect(outcome.state.finalTotal).toBe(0);
    expect(runStudyCommand(id, initial, { command: id, revision: 1, action: next }).revision).toBe(
      2,
    );
    expect(() =>
      runStudyCommand(id, initial, { command: id, revision: 2, action: next, study }),
    ).toThrow();
  });

  test("validates later pair tokens on the original board and never advertises final answers", () => {
    const initial = start();
    const view = projectStudyView(id, 1, "active", initial);
    const study = [view, ...view.study!.cards!.slice(0, 4)].map(({ studyKey }) => step(studyKey!));
    const board = runStudyCommand(id, initial, {
      command: id,
      revision: 1,
      action: next,
      study,
    }).state;
    const shown = projectStudyView(id, 6, "active", board);
    const pairs = shown
      .choices!.filter(({ side }) => side === "left")
      .map((left) => ({
        left: left.token,
        right: shown.choices!.find(
          ({ side, text }) =>
            side === "right" &&
            text === readyDayWords.find(({ word }) => word === left.text)!.meanings[0],
        )!.token,
      }));
    const [first, ...rest] = pairs;
    const action = { kind: "match-pair" as const, ...first };
    const completed = runStudyCommand(id, board, { command: id, revision: 6, action, pairs: rest });
    expect(completed.state.matching?.matched.length).toBe(5);
    expect(completed.revision).toBe(11);
    expect(() =>
      runStudyCommand(id, board, { command: id, revision: 6, action, pairs: [first] }),
    ).toThrow();
    const final = { ...board, phase: "final-matching" as const };
    expect(projectStudyView(id, 6, "active", final).study).toBeUndefined();
    expect(() =>
      runStudyCommand(id, final, { command: id, revision: 6, action, pairs: rest }),
    ).toThrow();
  });
});
