import type { OnlineView } from "@yds-atlas/shared";

type Side = "left" | "right";
type Choice = NonNullable<OnlineView["choices"]>[number];
export type MatchDraft = {
  revision: number;
  side: Side;
  token: string;
  after?: {
    phase: OnlineView["phase"];
    group: number;
    done: number;
    index: number;
    left: number;
    right: number;
    board: string[];
  };
};

export function matchDraft(
  view: OnlineView,
  side: Side,
  token: string,
  pending?: Record<Side, string>,
): MatchDraft | null {
  const choices = view.choices ?? [];
  if (!choices.some((choice) => choice.side === side && choice.token === token && !choice.matched))
    return null;
  const draft = { revision: view.revision, side, token };
  if (!pending) return draft;
  return {
    ...draft,
    after: {
      phase: view.phase,
      group: view.group,
      done: view.done + 1,
      index: choices.findIndex((choice) => choice.token === token),
      left: choices.findIndex((choice) => choice.token === pending.left),
      right: choices.findIndex((choice) => choice.token === pending.right),
      board: choices.map(({ text }) => text),
    },
  };
}

export function visibleMatchDraft(view: OnlineView, draft: MatchDraft | null, retrying: boolean) {
  if ((!view.matchPair && !retrying) || !draft || view.status !== "active") return null;
  if (draft.revision === view.revision) return draft;
  const { after, side } = draft;
  const choices: Choice[] = view.choices ?? [];
  if (
    !after ||
    view.revision !== draft.revision + 1 ||
    view.phase !== after.phase ||
    view.group !== after.group ||
    view.done !== after.done ||
    view.feedback !== true ||
    !choices[after.left]?.matched ||
    !choices[after.right]?.matched ||
    choices.length !== after.board.length ||
    choices.some(({ text }, i) => text !== after.board[i])
  )
    return null;
  const text = after.board[after.index];
  const eligible = choices.filter(
    (choice) => choice.side === side && !choice.matched && choice.text === text,
  );
  return eligible.length === 1 ? { revision: view.revision, side, token: eligible[0].token } : null;
}
