import { describe, expect, test } from "bun:test";
import type { OnlineView } from "@yds-atlas/shared";
import {
  buildMatchingRequest,
  educationalMatching,
  matchIntent,
  pairTokens,
  tileToken,
} from "../../../frontend/src/features/learning-game/model/online-matching-queue";

function view(revision: number): OnlineView {
  return {
    id: "synthetic-board",
    group: 1,
    phase: "matching",
    status: "active",
    revision,
    total: 2,
    done: 0,
    batchSize: 5,
    groupMatching: true,
    finalMatching: false,
    choices: [
      { side: "left", text: "adapt", token: `${revision}l0` },
      { side: "left", text: "acquire", token: `${revision}l1` },
      { side: "right", text: "elde etmek", token: `${revision}r0` },
      { side: "right", text: "uyum sağlamak", token: `${revision}r1` },
    ],
  };
}

describe("queued matching intent", () => {
  test("keeps provisional correctness outside the signed-in command payload", () => {
    const action = { kind: "match-pair", left: "5l0", right: "5r0" } as const;
    const request = buildMatchingRequest("/api/learning/online", view(5), action, false);
    expect(request.expected).toBe(false);
    expect(JSON.parse(request.body)).toEqual({
      command: request.match?.command.command,
      revision: 5,
      action,
    });
  });
  test("provides known training feedback without grading a final or unmatched board", () => {
    const words = [
      { word: "adapt", meanings: ["uyum sağlamak"] },
      { word: "acquire", meanings: ["elde etmek"] },
    ];
    const training = view(5);
    const grade = educationalMatching(training, words);
    const wrong = matchIntent(training, "5l0", "5r0");
    const right = matchIntent(training, "5l0", "5r1");
    if (!wrong || !right || !grade) throw new Error("Expected an eligible training board");
    expect(grade(wrong)).toBe(false);
    expect(grade(right)).toBe(true);
    expect(educationalMatching({ ...training, phase: "final-matching" }, words)).toBeUndefined();
    expect(educationalMatching(training, [words[0]])).toBeUndefined();
    expect(educationalMatching(training, [...words, words[0]])).toBeUndefined();
    expect(
      educationalMatching(training, [
        words[0],
        { ...words[1], meanings: ["unknown mapping", "elde etmek"] },
      ]),
    ).toBeUndefined();
  });
  test("remaps both sides to the latest confirmed revision without inferring a grade", () => {
    const intent = matchIntent(view(5), "5l0", "5r0");
    expect(intent).not.toBeNull();
    if (!intent) throw new Error("Expected a syntactically valid pair");
    expect(pairTokens(view(6), intent)).toEqual({ left: "6l0", right: "6r0" });
  });

  test("rejects a different session, phase, group or visible order", () => {
    const intent = matchIntent(view(5), "5l0", "5r1");
    if (!intent) throw new Error("Expected a syntactically valid pair");
    const later = view(6);
    expect(pairTokens({ ...later, id: "other-session" }, intent)).toBeUndefined();
    expect(pairTokens({ ...later, phase: "final-matching" }, intent)).toBeUndefined();
    expect(pairTokens({ ...later, group: 2 }, intent)).toBeUndefined();
    expect(pairTokens({ ...later, choices: later.choices?.toReversed() }, intent)).toBeUndefined();
  });

  test("refuses matched or invalid tiles after acknowledgment", () => {
    const intent = matchIntent(view(5), "5l0", "5r1");
    if (!intent) throw new Error("Expected a syntactically valid pair");
    const later = view(6);
    const choices = later.choices?.map((choice) =>
      choice.token === "6r1" ? { ...choice, matched: true } : choice,
    );
    expect(pairTokens({ ...later, choices }, intent)).toBeUndefined();
    expect(tileToken({ ...later, choices }, "right", 1)).toBeUndefined();
    expect(matchIntent(later, "6r0", "6l0")).toBeNull();
  });
});
