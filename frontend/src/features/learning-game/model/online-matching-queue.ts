import {
  type OnlineAction,
  type OnlineCommand,
  type OnlineView,
  onlineCommandSchema,
} from "@yds-atlas/shared";

export type MatchSide = "left" | "right";
export type MatchIntent = {
  board: string;
  left: number;
  right: number;
  expected?: boolean;
  retried?: boolean;
};

type MatchReceipt = { session: string; command: OnlineCommand; waiting: number; cancel: boolean };

function column(view: OnlineView, side: MatchSide) {
  return view.choices?.filter((choice) => choice.side === side) ?? [];
}

export function boardKey(view: OnlineView) {
  return JSON.stringify([
    view.id,
    view.phase,
    view.group,
    column(view, "left").map(({ text }) => text),
    column(view, "right").map(({ text }) => text),
  ]);
}

export function tileIndex(view: OnlineView, side: MatchSide, token: string) {
  return column(view, side).findIndex((choice) => choice.token === token && !choice.matched);
}

export function tileToken(view: OnlineView, side: MatchSide, index: number) {
  const choice = column(view, side)[index];
  return choice && !choice.matched ? choice.token : undefined;
}

export function matchIntent(view: OnlineView, left: string, right: string): MatchIntent | null {
  const leftIndex = tileIndex(view, "left", left);
  const rightIndex = tileIndex(view, "right", right);
  if (leftIndex < 0 || rightIndex < 0) return null;
  return { board: boardKey(view), left: leftIndex, right: rightIndex };
}

export function pairTokens(view: OnlineView, intent: MatchIntent) {
  if (intent.board !== boardKey(view)) return;
  const left = tileToken(view, "left", intent.left);
  const right = tileToken(view, "right", intent.right);
  if (left && right) return { left, right };
}

export function educationalMatching(
  view: OnlineView,
  words: readonly { word: string; meanings: readonly string[] }[],
) {
  if (
    view.status !== "active" ||
    (view.phase !== "matching" &&
      !(view.phase === "final-matching" && view.educationalFinalMatching))
  )
    return;
  const left = column(view, "left");
  const right = column(view, "right");
  if (!left.length || left.length !== right.length) return;
  const meanings = left.map((tile) => {
    const candidates = words.filter((word) => word.word === tile.text);
    return candidates.length === 1 ? candidates[0].meanings[0] : undefined;
  });
  if (
    new Set(meanings).size !== left.length ||
    meanings.some((meaning) => !meaning || !right.some((tile) => tile.text === meaning))
  )
    return;
  return (intent: MatchIntent) => meanings[intent.left] === right[intent.right]?.text;
}

function receiptKey(owner: string) {
  return `atlas-match-command-v1/${owner}`;
}

export function readMatchReceipt(owner: string): MatchReceipt | null {
  try {
    const receipt = JSON.parse(sessionStorage.getItem(receiptKey(owner)) ?? "null");
    if (receipt === null) return null;
    const command = onlineCommandSchema.safeParse(receipt.command);
    if (
      !command.success ||
      (!command.data.study &&
        command.data.action.kind !== "match-pair" &&
        command.data.action.kind !== "cancel") ||
      typeof receipt.session !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(receipt.session)
    )
      return null;
    return {
      session: receipt.session,
      command: command.data,
      cancel: receipt.cancel === true,
      waiting:
        Number.isInteger(receipt.waiting) && receipt.waiting >= 0 && receipt.waiting <= 10
          ? receipt.waiting
          : 0,
    };
  } catch {
    return null;
  }
}

export function writeMatchReceipt(owner: string, receipt: MatchReceipt | null) {
  try {
    if (receipt) sessionStorage.setItem(receiptKey(owner), JSON.stringify(receipt));
    else sessionStorage.removeItem(receiptKey(owner));
  } catch {
    // The server can still restore the last confirmed revision.
  }
}

export type OnlineRequest = {
  path: string;
  body: string;
  action?: OnlineAction;
  match?: { session: string; command: OnlineCommand };
  expected?: boolean;
};

export function buildMatchingRequest(
  root: string,
  board: OnlineView,
  action: OnlineAction,
  expected?: boolean,
  extras?: Pick<OnlineCommand, "study" | "pairs">,
): OnlineRequest {
  const command: OnlineCommand = {
    command: crypto.randomUUID(),
    revision: board.revision,
    action,
    ...extras,
  };
  return {
    path: `${root}/${board.id}`,
    body: JSON.stringify(command),
    action,
    expected,
    match:
      extras?.study || action.kind === "match-pair" || action.kind === "cancel"
        ? { session: board.id, command }
        : undefined,
  };
}

export function commandSpan(command: OnlineCommand) {
  return command.study?.length ?? (command.pairs?.length ?? 0) + 1;
}

export function matchingBatch(board: OnlineView, queue: MatchIntent[]) {
  const batch: { intent: MatchIntent; left: string; right: string }[] = [];
  for (const intent of queue.slice(0, board.study?.pairs ? 6 : 1)) {
    const pair = pairTokens(board, intent);
    if (!pair || (batch.at(-1)?.intent.expected === false && !intent.retried)) break;
    batch.push({ intent, ...pair });
  }
  return batch;
}

export function recoverStudyCommand(root: string, owner: string, view: OnlineView | null) {
  const receipt = readMatchReceipt(owner);
  if (!receipt) return;
  if (
    view?.status !== "active" ||
    view.id !== receipt.session ||
    view.revision < receipt.command.revision ||
    view.revision > receipt.command.revision + commandSpan(receipt.command)
  ) {
    writeMatchReceipt(owner, null);
    return { needsReview: true };
  }
  return {
    needsReview: receipt.waiting > 0,
    cancel: receipt.cancel,
    request: {
      path: root + "/" + receipt.session,
      body: JSON.stringify(receipt.command),
      action: receipt.command.action,
      match: { session: receipt.session, command: receipt.command },
    } satisfies OnlineRequest,
  };
}

export function buildStudyRequest(
  root: string,
  confirmed: OnlineView | null,
  board: OnlineView,
  study: NonNullable<OnlineCommand["study"]>,
) {
  const first = study[0];
  if (!first || confirmed?.id !== board.id || confirmed.revision !== board.revision) return;
  return buildMatchingRequest(root, board, first.action, undefined, { study });
}

export function trainingRequest(
  root: string,
  session: string,
  command: OnlineCommand,
  pending: OnlineRequest | null,
) {
  const path = `${root}/${session}`;
  const body = JSON.stringify(command);
  return pending?.path === path && pending.body === body ? pending : { path, body };
}
