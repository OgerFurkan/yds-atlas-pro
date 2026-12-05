import { describe, expect, test } from "bun:test";
import {
  onlineView,
  takeOnlineAction,
} from "../../../backend/src/features/learning/online-question";
import {
  assessmentScore,
  emptyAssessment,
} from "../../../frontend/src/features/learning-game/model/assessment";
import {
  createSession,
  resultScore,
} from "../../../frontend/src/features/learning-game/model/game-engine";
import {
  type GameSession,
  gameSessionSchema,
} from "../../../frontend/src/features/learning-game/model/game-session";
import {
  continueMatching,
  retryMatching,
  selectMatching,
  startMatchingBoard,
} from "../../../frontend/src/features/learning-game/model/matching-engine";
import {
  matchDraft,
  visibleMatchDraft,
} from "../../../frontend/src/features/learning-game/model/online-match-draft";
import { starterVocabulary } from "../../../packages/shared/src/starter-vocabulary";

function matchingSession(count = 7): GameSession {
  const words = starterVocabulary.slice(0, count).map((word, index) => ({
    ...word,
    id: `pair-${index}`,
    createdAt: "2026-11-10T00:00:00Z",
    updatedAt: "2026-11-10T00:00:00Z",
  }));
  const session = createSession(words, 5);
  return startMatchingBoard({
    ...session,
    phase: "final-matching",
    queue: session.words.map((word) => word.id),
  });
}

describe("matching and knowledge assessment", () => {
  test("boards contain at most five unique pairs and cannot skip unfinished words", () => {
    let session = matchingSession();
    expect(session.matching!.left).toHaveLength(5);
    expect(new Set(session.matching!.left)).toEqual(new Set(session.matching!.right));
    expect(continueMatching(session)).toBe(session);
    for (const id of session.matching!.left) {
      session = selectMatching(selectMatching(session, "right", id), "left", id);
    }
    expect(session.queue).toHaveLength(2);
    expect(session.stageCompleted).toBe(5);
    const completed = session;
    expect(selectMatching(session, "left", session.matching!.left[0])).toBe(completed);
    session = continueMatching(session);
    expect(session.matching!.left).toHaveLength(2);
    for (const id of session.matching!.left)
      session = selectMatching(selectMatching(session, "left", id), "right", id);
    session = continueMatching(session);
    expect(session.phase).toBe("final-meaning");
    expect(session.queue).toHaveLength(7);
    expect(session.finalCorrect).toBe(7);
    expect(session.finalTotal).toBe(7);
  });

  test("a wrong pair records one error for both words, locks until retry and cannot double count", () => {
    let session = matchingSession(3);
    const [leftId, rightId] = session.matching!.left;
    session = selectMatching(selectMatching(session, "left", leftId), "right", rightId);
    expect(session.matching!.feedback?.correct).toBe(false);
    expect(session.assessment[leftId].matchingErrors).toBe(1);
    expect(session.assessment[rightId].matchingErrors).toBe(1);
    expect(session.finalTotal).toBe(0);
    expect(selectMatching(session, "right", leftId)).toBe(session);
    session = retryMatching(session);
    expect(session.matching!.selectedLeft).toBeNull();
    session = selectMatching(selectMatching(session, "left", leftId), "right", leftId);
    expect(session.assessment[leftId].matchingDone).toBe(true);
    expect(session.assessment[leftId].matchingErrors).toBe(1);
    expect(session.finalTotal).toBe(1);
    expect(session.finalCorrect).toBe(0);
    const before = session;
    expect(selectMatching(session, "right", leftId)).toBe(before);
    expect(selectMatching(session, "left", "unknown")).toBe(before);
  });

  test("atomic retry validates current revision tokens and preserves the legacy score contract", () => {
    const state = matchingSession(3);
    const board = state.matching!;
    const initial = onlineView("synthetic", 10, "active", state);
    const token = (view: typeof initial, side: "left" | "right", id: string) =>
      view.choices!.filter((item) => item.side === side)[board[side].indexOf(id)].token;
    const pair = (view: typeof initial, left: string, right: string) => ({
      kind: "match-pair" as const,
      left: token(view, "left", left),
      right: token(view, "right", right),
    });
    const [first, second] = board.left;
    const wrong = takeOnlineAction("synthetic", 10, state, pair(initial, first, second));
    const feedback = onlineView("synthetic", 11, "active", wrong);
    expect(feedback.matchRetryPair).toBe(true);
    expect(feedback.next).toBe(true);
    expect(feedback.matchPair).toBeUndefined();
    expect(() => takeOnlineAction("synthetic", 11, wrong, pair(initial, first, first))).toThrow();
    const saved = takeOnlineAction("synthetic", 11, wrong, pair(feedback, first, first));
    const cleared = takeOnlineAction("synthetic", 11, wrong, { kind: "next" });
    const ready = onlineView("synthetic", 12, "active", cleared);
    expect(saved).toEqual(takeOnlineAction("synthetic", 12, cleared, pair(ready, first, first)));
    expect(saved.finalTotal).toBe(1);
    expect(saved.finalCorrect).toBe(0);
    expect(saved.assessment[first].matchingErrors).toBe(1);
  });

  test("pending next stone binds to the next confirmed matching revision only", () => {
    const state = matchingSession(3);
    const initial = onlineView("synthetic", 10, "active", state);
    const left = initial.choices!.filter((item) => item.side === "left");
    const right = initial.choices!.filter((item) => item.side === "right");
    const firstId = state.matching!.left[0];
    const correct = state.matching!.right.indexOf(firstId);
    const draft = matchDraft(initial, "left", left[1].token, {
      left: left[0].token,
      right: right[correct].token,
    });
    const saved = selectMatching(selectMatching(state, "left", firstId), "right", firstId);
    const confirmed = onlineView("synthetic", 11, "active", saved);
    expect(visibleMatchDraft(confirmed, draft, false)).toEqual({
      revision: 11,
      side: "left",
      token: confirmed.choices![1].token,
    });
    expect(visibleMatchDraft({ ...confirmed, revision: 12 }, draft, false)).toBeNull();
    expect(visibleMatchDraft({ ...confirmed, feedback: false }, draft, false)).toBeNull();
    expect(visibleMatchDraft({ ...confirmed, status: "cancelled" }, draft, false)).toBeNull();
    const otherId = state.matching!.left[2];
    const conflicting = selectMatching(selectMatching(state, "left", otherId), "right", otherId);
    expect(
      visibleMatchDraft(onlineView("synthetic", 11, "active", conflicting), draft, false),
    ).toBeNull();
  });

  test("repeated selection stays selected and survives serialization without reshuffling", () => {
    const original = matchingSession(5);
    const id = original.matching!.right[0];
    const selected = selectMatching(original, "right", id);
    const restored = gameSessionSchema.parse(JSON.parse(JSON.stringify(selected)));
    expect(restored.matching).toEqual(selected.matching);
    expect(selectMatching(restored, "right", id)).toBe(restored);
    const matched = selectMatching(restored, "left", id);
    expect(matched.matching!.matched).toContain(id);
  });

  test("identical translations appear on separate boards", () => {
    const original = matchingSession(3);
    const words = original.words.map((word) => ({ ...word, meanings: ["Aynı anlam"] }));
    let session = startMatchingBoard({ ...original, words });
    expect(session.matching!.left).toHaveLength(1);
    const id = session.matching!.left[0];
    session = selectMatching(selectMatching(session, "left", id), "right", id);
    expect(continueMatching(session).matching!.left).toHaveLength(1);
  });

  test("recognition, meaning and context weigh 20, 30 and 50; confidence tempers correct answers", () => {
    const measured = { ...emptyAssessment(), matchingDone: true };
    expect(assessmentScore(measured)).toBe(20);
    for (const [confidence, expected] of [
      [20, 100],
      [0, 88],
      [-10, 68],
    ] as const) {
      expect(
        assessmentScore({
          ...measured,
          meaning: { correct: true, confidence },
          context: { correct: true, confidence },
        }),
      ).toBe(expected);
    }
    expect(
      assessmentScore({
        ...measured,
        meaning: { correct: false, confidence: null },
        context: { correct: true, confidence: 20 },
      }),
    ).toBe(70);
    expect(
      assessmentScore({
        ...measured,
        meaning: { correct: true, confidence: 20 },
        context: { correct: false, confidence: null },
      }),
    ).toBe(50);
    expect(assessmentScore({ ...measured, matchingErrors: 20 })).toBe(0);
  });

  test("new measured scores replace prior scores; repeated evaluation cannot inflate mastery", () => {
    const session = matchingSession(1);
    const word = { ...session.words[0], score: 75 };
    session.assessment[word.id] = {
      ...emptyAssessment(),
      matchingDone: true,
      meaning: { correct: true, confidence: -10 },
      context: { correct: true, confidence: -10 },
    };
    expect(resultScore(session, word)).toBe(68);
    expect(resultScore(session, { ...word, score: 68 })).toBe(68);
    expect(assessmentScore(undefined)).toBe(0);
  });

  test("old version two snapshots are accepted with defaults and retain absolute result rules", () => {
    const session = matchingSession(1);
    const { assessment: _assessment, matching: _matching, ...old } = session;
    const restored = gameSessionSchema.parse({
      ...old,
      version: 2,
      phase: "final-meaning",
      scoreChanges: { [session.words[0].id]: 50 },
    });
    expect(restored.assessment).toEqual({});
    expect(restored.matching).toBeNull();
    expect(resultScore(restored, { ...session.words[0], score: 20 })).toBe(70);
  });
});
