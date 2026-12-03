import { expect, test } from "bun:test";
import { createApp } from "../../../backend/src/app";
import { readConfig } from "../../../backend/src/config/env";
import type { RequestContext } from "../../../backend/src/shared/supabase";

const owner = "11111111-1111-4111-8111-111111111111";
const wordId = "22222222-2222-4222-8222-222222222222";
const request = (suffix: string, method = "GET", body?: unknown) =>
  new Request(`http://127.0.0.1/api/account/plan${suffix}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

test("ledger without atomic removal can clear a day and never invokes the removal RPCs", async () => {
  const calls: string[] = [];
  const plan = { size: 20, groups: [{ day: 1, words: [wordId] }], exclusions: [] };
  const app = createApp(readConfig({}), {
    authenticate: async () =>
      ({
        userId: owner,
        db: {
          rpc: async (name: string, input?: { p_plan: unknown }) => {
            calls.push(name);
            if (name === "atlas_read_plan")
              return { data: { owner, revision: 1, plan }, error: null };
            if (name === "atlas_save_plan")
              return { data: { owner, revision: 2, plan: input?.p_plan }, error: null };
            throw new Error("Unexpected RPC");
          },
        },
      }) as unknown as RequestContext,
  });
  const read = await app(request(""));
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual({ owner, revision: 1, plan });
  for (const attempt of [request("/day-removal?day=1"), request("/day-removal", "POST", {})]) {
    const response = await app(attempt);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "DAY_REMOVAL_UNAVAILABLE" });
  }
  const clearedPlan = { size: 20, groups: [], exclusions: [wordId] };
  const clear = await app(
    request("", "PUT", {
      owner,
      revision: 1,
      command: "33333333-3333-4333-8333-333333333333",
      plan: clearedPlan,
    }),
  );
  expect(clear.status).toBe(200);
  expect(await clear.json()).toEqual({ owner, revision: 2, plan: clearedPlan });
  expect(calls).toEqual(["atlas_read_plan", "atlas_save_plan"]);
});
