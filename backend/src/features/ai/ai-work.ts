import { HttpError } from "../../shared/errors";
import type { AiLane, createAiAdmission } from "./ai-admission";
import { aiCancelled } from "./gemini-content-request";

type Result = unknown;
type Flight = { controller: AbortController; promise: Promise<Result>; subscribers: number };
const CACHE_MS = 3 * 60_000;
const CACHE_ENTRIES = 96;
const MAX_FLIGHTS = 32;

export function createAiWork(admit: ReturnType<typeof createAiAdmission>) {
  const cache = new Map<string, { expires: number; result: Result }>();
  const flights = new Map<string, Flight>();
  const stats = { hits: 0, misses: 0, joined: 0 };

  async function run(
    owner: string,
    path: string,
    input: unknown,
    lane: AiLane,
    signal: AbortSignal,
    generate: (workSignal: AbortSignal) => Promise<Result>,
  ) {
    if (signal.aborted) throw aiCancelled();
    // An exact input match is only reusable for the same authenticated account.
    const key = new Bun.CryptoHasher("sha256")
      .update(JSON.stringify([owner, path, input]))
      .digest("hex");
    const previous = cache.get(key);
    if (previous && previous.expires > Date.now()) {
      stats.hits++;
      return previous.result;
    }
    cache.delete(key);
    let flight = flights.get(key);
    if (flight) stats.joined++;
    else {
      stats.misses++;
      if (flights.size === MAX_FLIGHTS)
        throw new HttpError(429, "AI işlem sırası dolu. Biraz sonra yeniden dene.", "AI_BUSY", 2);
      const controller = new AbortController();
      const operationDeadline = AbortSignal.timeout(lane === "coach" ? 35_000 : 59_000);
      const workSignal = AbortSignal.any([controller.signal, operationDeadline]);
      const { beginAi, release } = admit(workSignal);
      const promise = Promise.resolve().then(async () => {
        try {
          await beginAi(owner, lane);
          const result = await generate(workSignal);
          if (workSignal.aborted) throw aiCancelled();
          // Suggestions should remain fresh and Coach history stays out of the cache.
          // A partially completed batch remains eligible for an explicit retry.
          const partial =
            typeof result === "object" &&
            result !== null &&
            "failures" in result &&
            Array.isArray(result.failures) &&
            result.failures.length > 0;
          if (!partial && (path.endsWith("/enrich") || path.endsWith("/complete"))) {
            if (cache.size === CACHE_ENTRIES) {
              const oldest = cache.keys().next().value;
              if (oldest !== undefined) cache.delete(oldest);
            }
            cache.set(key, { expires: Date.now() + CACHE_MS, result });
          }
          return result;
        } catch (error) {
          if (operationDeadline.aborted && !controller.signal.aborted)
            throw new HttpError(504, "AI tamamlama süresi doldu.", "AI_TIMEOUT");
          throw error;
        } finally {
          release();
          if (flights.get(key)?.controller === controller) flights.delete(key);
        }
      });
      flight = { controller, promise, subscribers: 0 };
      flights.set(key, flight);
    }

    const job = flight;
    job.subscribers++;
    try {
      return await new Promise<Result>((resolve, reject) => {
        const cancel = () => reject(aiCancelled());
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) cancel();
        void job.promise.then(
          (value) => {
            signal.removeEventListener("abort", cancel);
            resolve(value);
          },
          (error: unknown) => {
            signal.removeEventListener("abort", cancel);
            reject(error);
          },
        );
      });
    } finally {
      job.subscribers--;
      if (!job.subscribers && signal.aborted && flights.get(key) === job) {
        flights.delete(key);
        job.controller.abort();
      }
    }
  }
  return Object.assign(run, { snapshot: () => ({ ...stats, inFlight: flights.size }) });
}
