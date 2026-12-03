import { HttpError } from "../../shared/errors";

const FAILURE_THRESHOLD = 2;
const FIRST_COOLDOWN_MS = 45_000;
const MAX_COOLDOWN_MS = 180_000;
const MISSING_MODEL_COOLDOWN_MS = 300_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 12;
const MAX_BULK_REQUESTS = 10;
const LATENCY_SAMPLES = 128;

export type AttemptOutcome = "success" | "transient" | "missing" | "timeout" | "neutral";
type Model = {
  failures: number;
  openings: number;
  until: number;
  probe: boolean;
  epoch: number;
  attempts: number;
  successful: number;
  unavailable: number;
  throttled: number;
  timedOut: number;
  retries: number;
  fallbacks: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  tokenReports: number;
  lastSuccess: number | null;
  latencies: number[];
};
type Result = {
  outcome: AttemptOutcome;
  status?: number;
  elapsedMs?: number;
  retry?: boolean;
  fallback?: boolean;
};

export function createProviderHealth(limitRequests: boolean, now = Date.now) {
  const models = new Map<string, Model>();
  const dispatches: { time: number; bulk: boolean }[] = [];
  let bulk = 0;
  let active = 0;
  let lastModel: string | null = null;
  function state(model: string) {
    let value = models.get(model);
    if (!value) {
      value = {
        failures: 0,
        openings: 0,
        until: 0,
        probe: false,
        epoch: 0,
        attempts: 0,
        successful: 0,
        unavailable: 0,
        throttled: 0,
        timedOut: 0,
        retries: 0,
        fallbacks: 0,
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        tokenReports: 0,
        lastSuccess: null,
        latencies: [],
      };
      models.set(model, value);
    }
    return value;
  }
  const phase = (value: Model) =>
    value.until === 0 ? "CLOSED" : value.until > now() ? "OPEN" : "HALF_OPEN";
  const canDispatch = (model: string) => {
    const value = models.get(model);
    return !value || (phase(value) !== "OPEN" && !value.probe);
  };
  function begin(model: string, lane: "coach" | "bulk") {
    const value = state(model);
    if (!canDispatch(model)) return null;
    if (limitRequests) {
      const time = now();
      while (dispatches[0] && time - dispatches[0].time >= WINDOW_MS) dispatches.shift();
      const bulkWindow = dispatches.filter((item) => item.bulk);
      if (
        dispatches.length >= MAX_REQUESTS ||
        (lane === "bulk" && bulkWindow.length >= MAX_BULK_REQUESTS)
      ) {
        const first = dispatches.length >= MAX_REQUESTS ? dispatches[0] : bulkWindow[0];
        throw new HttpError(
          429,
          "AI işlem sırası dolu. Biraz sonra yeniden dene.",
          "AI_BUSY",
          Math.max(1, Math.ceil((first.time + WINDOW_MS - time) / 1000)),
        );
      }
      // Back off bulk admission during overload and keep a slot available to Coach.
      const degraded = [...models.values()].some(
        (item) => item.failures > 0 || phase(item) !== "CLOSED",
      );
      if (active >= 4 || (lane === "bulk" && bulk >= (degraded ? 1 : 3)))
        throw new HttpError(429, "AI işlem sırası dolu. Biraz sonra yeniden dene.", "AI_BUSY", 2);
      dispatches.push({ time, bulk: lane === "bulk" });
    }
    active++;
    if (lane === "bulk") bulk++;
    const probing = phase(value) === "HALF_OPEN";
    if (probing) value.probe = true;
    const generation = value.epoch;
    value.attempts++;
    let finished = false;
    return (result: Result) => {
      if (finished) return;
      finished = true;
      active--;
      if (lane === "bulk") bulk--;
      value.retries += Number(!!result.retry);
      value.fallbacks += Number(!!result.fallback);
      value.throttled += Number(result.status === 429);
      value.unavailable += Number(result.status === 503);
      value.timedOut += Number(result.outcome === "timeout");
      if (result.elapsedMs !== undefined) {
        if (value.latencies.length === LATENCY_SAMPLES) value.latencies.shift();
        value.latencies.push(Math.round(result.elapsedMs));
      }
      if (result.outcome === "success") {
        value.successful++;
        value.lastSuccess = now();
        lastModel = model;
      }
      // A response from before a circuit opened cannot close it.
      if (generation !== value.epoch) return;
      if (probing) value.probe = false;
      if (result.outcome === "success") {
        value.failures = value.openings = value.until = 0;
      } else if (
        result.outcome === "missing" ||
        result.outcome === "transient" ||
        result.outcome === "timeout"
      ) {
        value.failures++;
        if (result.outcome === "missing" || probing || value.failures >= FAILURE_THRESHOLD) {
          value.openings++;
          value.until =
            now() +
            (result.outcome === "missing"
              ? MISSING_MODEL_COOLDOWN_MS
              : Math.min(MAX_COOLDOWN_MS, FIRST_COOLDOWN_MS * 2 ** (value.openings - 1)));
          value.epoch++;
        }
      }
    };
  }
  function usage(model: string, metadata: unknown) {
    if (typeof metadata !== "object" || metadata === null) return;
    const source = metadata as Record<string, unknown>;
    const token = (name: string) => {
      const value = source[name];
      return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
    };
    const value = state(model);
    value.tokenReports++;
    value.inputTokens += token("promptTokenCount");
    value.outputTokens += token("candidatesTokenCount") + token("thoughtsTokenCount");
    value.cachedTokens += token("cachedContentTokenCount");
  }
  function snapshot() {
    return {
      lastModel,
      models: [...models.entries()].map(([model, value]) => {
        const samples = [...value.latencies].sort((a, b) => a - b);
        const percentile = (p: number) => samples[Math.ceil(samples.length * p) - 1] ?? null;
        return {
          model,
          circuit: phase(value),
          reopenAt: value.until || null,
          attempts: value.attempts,
          successful: value.successful,
          unavailable: value.unavailable,
          throttled: value.throttled,
          timedOut: value.timedOut,
          retries: value.retries,
          fallbacks: value.fallbacks,
          p50Ms: percentile(0.5),
          p95Ms: percentile(0.95),
          tokenReports: value.tokenReports,
          inputTokens: value.inputTokens,
          outputTokens: value.outputTokens,
          cachedTokens: value.cachedTokens,
          lastSuccess: value.lastSuccess,
        };
      }),
    };
  }
  return { begin, canDispatch, usage, snapshot };
}

let transports = new WeakMap<typeof fetch, ReturnType<typeof createProviderHealth>>();
export function providerHealth(transport: typeof fetch) {
  let health = transports.get(transport);
  if (!health) {
    health = createProviderHealth(transport === fetch);
    transports.set(transport, health);
  }
  return health;
}
export function resetProviderHealth() {
  transports = new WeakMap();
}
