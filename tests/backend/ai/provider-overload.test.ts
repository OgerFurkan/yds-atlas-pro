import { expect, test } from "bun:test";
import { readConfig } from "../../../backend/src/config/env";
import { createAiAdmission } from "../../../backend/src/features/ai/ai-admission";
import { createAiWork } from "../../../backend/src/features/ai/ai-work";
import { requestGeminiContent } from "../../../backend/src/features/ai/gemini-content-request";
import { createProviderHealth } from "../../../backend/src/features/ai/provider-health";

test("both failing models stop receiving new work after two transient failures each", async () => {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    return Response.json({}, { status: 503 });
  }) as typeof fetch;
  const config = readConfig({ GEMINI_API_KEY: "synthetic-lease" });
  const request = () =>
    requestGeminiContent({
      config,
      model: config.GEMINI_MODEL_WORD,
      service: "gemini-word-list",
      body: {},
      fetcher,
      timeoutMs: 5000,
    });
  for (let i = 0; i < 2; i++) expect((await request()).status).toBe(503);
  for (let i = 0; i < 33; i++)
    await expect(request()).rejects.toMatchObject({ code: "AI_UPSTREAM_ERROR" });
  expect(calls.filter((url) => url.includes("3.5-flash-lite"))).toHaveLength(2);
  expect(calls.filter((url) => url.includes("3.1-flash-lite"))).toHaveLength(2);
});

test("half-open admits one probe and older successes cannot reopen traffic", () => {
  let now = 1000;
  const health = createProviderHealth(false, () => now);
  const old = health.begin("a", "coach");
  health.begin("a", "bulk")?.({ outcome: "transient", status: 503 });
  health.begin("a", "bulk")?.({ outcome: "timeout" });
  old?.({ outcome: "success" });
  expect(health.snapshot().models[0]?.circuit).toBe("OPEN");
  now += 45000;
  const probe = health.begin("a", "coach");
  expect(probe).not.toBeNull();
  expect(health.begin("a", "bulk")).toBeNull();
  probe?.({ outcome: "transient", status: 503 });
  now += 89999;
  expect(health.begin("a", "coach")).toBeNull();
  now++;
  health.begin("a", "coach")?.({ outcome: "success", elapsedMs: 323 });
  expect(health.snapshot().models[0]).toMatchObject({
    circuit: "CLOSED",
    unavailable: 2,
    timedOut: 1,
    p95Ms: 323,
  });
});

test("rate and concurrent bulk admission reserve space for Coach", () => {
  let now = 1000;
  const health = createProviderHealth(true, () => now);
  const first = health.begin("x", "bulk");
  first?.({ outcome: "transient", status: 503 });
  const second = health.begin("x", "bulk");
  expect(() => health.begin("x", "bulk")).toThrow("AI");
  health.begin("x", "coach")?.({ outcome: "success" });
  second?.({ outcome: "success" });
  for (let i = 0; i < 8; i++) health.begin("x", "bulk")?.({ outcome: "success" });
  expect(() => health.begin("x", "bulk")).toThrow("AI");
  health.begin("x", "coach")?.({ outcome: "success" });
  expect(() => health.begin("x", "coach")).toThrow("AI");
  now += 60000;
  expect(health.begin("x", "bulk")).not.toBeNull();
});

test("identical concurrent work joins, is isolated per account and caches validated output", async () => {
  let billed = 0;
  const work = createAiWork(
    createAiAdmission(readConfig({}), async () => {
      billed++;
      return true;
    }),
  );
  const { promise, resolve } = Promise.withResolvers<string>();
  const controller = new AbortController();
  const observer = new AbortController();
  const run = (owner: string, signal: AbortSignal) =>
    work(owner, "/api/ai/words/enrich", { word: "retain" }, "bulk", signal, () => promise);
  const first = run("first", controller.signal);
  const next = run("first", observer.signal);
  const other = run("other", observer.signal);
  controller.abort();
  await expect(first).rejects.toMatchObject({ code: "AI_CANCELLED" });
  resolve("result");
  await expect(next).resolves.toBe("result");
  await expect(other).resolves.toBe("result");
  await expect(run("first", observer.signal)).resolves.toBe("result");
  expect(billed).toBe(2);
  expect(work.snapshot()).toEqual({ hits: 1, misses: 2, joined: 1, inFlight: 0 });
});

test("a last-subscriber cancellation discards the late output and permits a fresh request", async () => {
  const work = createAiWork(createAiAdmission(readConfig({}), async () => true));
  const controller = new AbortController();
  const start = Promise.withResolvers<AbortSignal>();
  const late = Promise.withResolvers<string>();
  const pending = work(
    "first",
    "/api/ai/words/enrich",
    { word: "retain" },
    "bulk",
    controller.signal,
    (signal) => {
      start.resolve(signal);
      return late.promise;
    },
  );
  const signal = await start.promise;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: "AI_CANCELLED" });
  expect(signal.aborted).toBeTrue();
  late.resolve("should never be cached");
  await Bun.sleep(0);
  const next = await work(
    "first",
    "/api/ai/words/enrich",
    { word: "retain" },
    "bulk",
    new AbortController().signal,
    async () => "fresh",
  );
  expect(next).toBe("fresh");
});
