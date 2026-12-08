import { expect, test } from "bun:test";
import type { OnlineView } from "@yds-atlas/shared";
import { postOnlineCommand } from "../../../frontend/src/features/learning-game/api/post-online-command";
import { readOnlineAssessment } from "../../../frontend/src/features/learning-game/api/read-online-assessment";
import {
  ApiError,
  type accountRequest,
  apiRequest,
} from "../../../frontend/src/shared/api/api-client";
import { setStorageScope, storageGeneration } from "../../../frontend/src/shared/lib/storage-scope";

const root = "/api/learning/online";
const receipt = "77777777-1111-4111-8111-111111111111";
type Request = ReturnType<typeof accountRequest>;
const signal = () => new AbortController().signal;

test("resume with an owned receipt uses one request and honors the server's active selection", async () => {
  const current = { id: receipt, status: "active" };
  const queried: string[] = [];
  const api = (async (path: string) => {
    queried.push(path);
    return { current, receiptChecked: true };
  }) as Request;
  expect(await readOnlineAssessment(api, root, receipt, signal())).toBe(current);
  expect(queried).toEqual([`${root}?receipt=${receipt}`]);
});

test("a checked missing receipt avoids an unnecessary request", async () => {
  const queried: string[] = [];
  const api = (async (path: string) => {
    queried.push(path);
    return { current: null, receiptChecked: true };
  }) as Request;
  expect(await readOnlineAssessment(api, root, receipt, signal())).toBeNull();
  expect(queried).toEqual([`${root}?receipt=${receipt}`]);
});

test("an old server retries only the failing receipt lookup after a temporary 503", async () => {
  const queried: string[] = [];
  const previous = { id: receipt, status: "complete" };
  const api = (async (path: string) => {
    queried.push(path);
    if (queried.length === 1) return { current: null };
    if (queried.length === 2) throw new ApiError("Offline", 503);
    return previous;
  }) as Request;
  expect(await readOnlineAssessment(api, root, receipt, signal())).toBe(previous);
  expect(queried).toEqual([
    `${root}?receipt=${receipt}`,
    `${root}/${receipt}`,
    `${root}/${receipt}`,
  ]);
});

test("a temporary 503 and lost start acknowledgment replay exactly the same command", async () => {
  const body = JSON.stringify({ command: receipt, batchSize: 5, words: [receipt] });
  const current = { id: receipt, status: "active" } as OnlineView;
  const observed: string[] = [];
  let committed: string | undefined;
  const api = (async (_: string, request: RequestInit) => {
    const encoded = String(request.body);
    observed.push(encoded);
    if (observed.length === 1) throw new ApiError("Starting up", 503);
    if (!committed) {
      committed = encoded;
      throw new ApiError("Response lost", 0);
    }
    expect(encoded).toBe(committed);
    return current;
  }) as Request;
  expect(await postOnlineCommand(api, { path: root, body }, () => true)).toBe(current);
  expect(observed).toEqual([body, body, body]);
});

test("owner changes and cancelled navigation stop retries", async () => {
  const abort = new AbortController();
  let attempts = 0;
  const api = (async () => {
    attempts++;
    setTimeout(() => abort.abort(), 10);
    throw new ApiError("Offline", 503);
  }) as Request;
  await expect(readOnlineAssessment(api, root, null, abort.signal)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(attempts).toBe(1);
  await expect(
    postOnlineCommand(api, { path: root, body: "{}" }, () => false),
  ).rejects.toMatchObject({
    code: "SESSION_CHANGED",
  });
  expect(attempts).toBe(1);
});

test("delayed Auth and a slow response have independent entry budgets", async () => {
  const owner = "fixture-user";
  const previousFetch = globalThis.fetch;
  const fakeSession = {
    data: { session: { user: { id: owner }, access_token: "synthetic" } },
    error: null,
  } as Awaited<ReturnType<NonNullable<Parameters<typeof apiRequest>[5]>>>;
  setStorageScope(owner);
  const timings: { authMs?: number; httpMs?: number } = {};
  const read = async () => {
    const start = performance.now();
    await Bun.sleep(1700);
    timings.authMs = performance.now() - start;
    return fakeSession;
  };
  globalThis.fetch = Object.assign(
    async () => {
      expect(timings.authMs).toBeGreaterThan(1500);
      const start = performance.now();
      await Bun.sleep(1700);
      timings.httpMs = performance.now() - start;
      return Response.json({ current: null });
    },
    { preconnect: previousFetch.preconnect },
  );
  try {
    const result = await apiRequest(
      root,
      {},
      owner,
      storageGeneration(),
      { authMs: 2500, serverMs: 2500 },
      read,
    );
    expect(result).toEqual({ current: null });
    expect(timings.httpMs).toBeGreaterThan(1500);
    console.log(
      `Entry transport fixture: Auth ${Math.round(timings.authMs ?? 0)} ms, HTTP ${Math.round(timings.httpMs ?? 0)} ms`,
    );
  } finally {
    globalThis.fetch = previousFetch;
    setStorageScope(null);
  }
});
