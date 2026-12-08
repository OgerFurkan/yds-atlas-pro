import { expect, test } from "bun:test";
import type { OnlineView } from "@yds-atlas/shared";
import { postOnlineCommand } from "../../../frontend/src/features/learning-game/api/post-online-command";
import { ApiError, type accountRequest } from "../../../frontend/src/shared/api/api-client";

const command = {
  path: "/api/learning/online/test",
  body: JSON.stringify({ command: "same", revision: 5, action: { kind: "choose", token: "test" } }),
};

test("a transient final answer error retries the original payload without inventing a result", async () => {
  const calls: string[] = [];
  const receipt = { revision: 6 } as OnlineView;
  const api = (async (_: string, request: RequestInit) => {
    calls.push(String(request.body));
    if (calls.length === 1) throw new ApiError("Connection interrupted", 503);
    return receipt;
  }) as ReturnType<typeof accountRequest>;
  expect(await postOnlineCommand(api, command, () => true)).toBe(receipt);
  expect(calls).toEqual([command.body, command.body]);
});

test("a revision conflict is reconciled by the caller without trying the stale command again", async () => {
  let attempts = 0;
  const conflict = new ApiError("Revision changed", 409, "ASSESSMENT_CONFLICT");
  const api = (async () => {
    attempts++;
    throw conflict;
  }) as ReturnType<typeof accountRequest>;
  await expect(postOnlineCommand(api, command, () => true)).rejects.toBe(conflict);
  expect(attempts).toBe(1);
});
