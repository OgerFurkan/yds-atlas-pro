import type { ServerConfig } from "../../config/env";
import { HttpError } from "../../shared/errors";
import { providerQuota } from "./gemini-errors";
import {
  checkProviderQuota,
  coolGeminiKey,
  geminiPoolError,
  nextGeminiKey,
  pauseProviderQuota,
  recordProviderAttempt,
} from "./gemini-keys";
import { type AttemptOutcome, providerHealth, resetProviderHealth } from "./provider-health";

const TRANSIENT = new Set([408, 500, 502, 503, 504]);
const PRIMARY_LITE_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_LITE_MODEL = "gemini-3.1-flash-lite";
const servedModels = new WeakMap<Response, string>();

export function resolvedGeminiModel(response: Response, requested: string) {
  return servedModels.get(response) ?? requested;
}
export const resetGeminiModelCapacity = resetProviderHealth;
export function geminiCapacityStatus() {
  return providerHealth(fetch).snapshot();
}

export const aiCancelled = () => new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");
const timeoutError = () => new HttpError(504, "AI tamamlama süresi doldu.", "AI_TIMEOUT");
const unavailable = () =>
  new HttpError(503, "AI geçici olarak kullanılamıyor.", "AI_UPSTREAM_ERROR", 15);

async function backoff(attempt: number, signal: AbortSignal) {
  const base = 250 * 2 ** attempt;
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, base + Math.floor((Math.random() * base) / 2));
    if (signal.aborted) finish();
    else signal.addEventListener("abort", finish, { once: true });
  });
}

type ProviderError = {
  error?: { status?: string; details?: { reason?: string }[] };
};

export type GeminiContentRequest = {
  config: ServerConfig;
  model: string;
  service: string;
  body: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
  fetcher: typeof fetch;
  budget?: { remaining: number };
};

export async function requestGeminiContent(request: GeminiContentRequest): Promise<Response> {
  const { config, model: requested, service, fetcher } = request;
  const keys = [...new Set(config.GEMINI_KEYS.filter(Boolean))];
  if (!keys.length) throw new HttpError(503, "Gemini henüz yapılandırılmadı.", "AI_NOT_CONFIGURED");
  const health = providerHealth(fetcher);
  const models = requested === PRIMARY_LITE_MODEL ? [requested, FALLBACK_LITE_MODEL] : [requested];
  const lane = service === "gemini-chat" ? "coach" : "bulk";
  const started = Date.now();
  const timeout = AbortSignal.timeout(request.timeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  const body = JSON.stringify(request.body);
  const rejectedKeys = new Set<string>();
  let pinnedKey: string | undefined;
  let lastResponse: Response | undefined;
  let networkFailure = false;
  let timedOut = false;
  let calls = 0;

  function ensureActive() {
    if (request.signal?.aborted) throw aiCancelled();
    if (timeout.aborted || request.timeoutMs - (Date.now() - started) < 750) throw timeoutError();
    checkProviderQuota(keys);
  }

  for (const model of models) {
    // One fallback across the whole transport call. A standalone model may retry once.
    const maxAttempts = models.length > 1 ? 1 : 2;
    let attempts = 0;
    while (attempts < maxAttempts && calls < 3) {
      ensureActive();
      if (!health.canDispatch(model)) break;
      const key =
        pinnedKey ??
        nextGeminiKey(
          keys.filter((value) => !rejectedKeys.has(value)),
          model,
        );
      if (!key) break;
      if (request.budget && request.budget.remaining <= 0) throw unavailable();
      const lease = health.begin(model, lane);
      if (!lease) break;
      if (request.budget) request.budget.remaining--;
      const retry = attempts > 0 || rejectedKeys.size > 0;
      const fallback = model !== requested;
      calls++;
      attempts++;
      const outcome = recordProviderAttempt(key, model, retry, fallback);
      const clock = performance.now();
      const done = (result: AttemptOutcome, status?: number) => {
        lease({ outcome: result, status, retry, fallback, elapsedMs: performance.now() - clock });
        outcome(result === "success");
      };
      const perAttempt = AbortSignal.timeout(
        Math.min(18_000, request.timeoutMs - (Date.now() - started)),
      );
      const attemptSignal = AbortSignal.any([signal, perAttempt]);
      let response: Response;
      try {
        response = await fetcher(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            signal: attemptSignal,
            body,
            redirect: "error",
          },
        );
        if (attemptSignal.aborted) throw attemptSignal.reason;
      } catch {
        const cancelled = request.signal?.aborted;
        timedOut ||= !cancelled && attemptSignal.aborted;
        done(cancelled ? "neutral" : attemptSignal.aborted ? "timeout" : "transient");
        ensureActive();
        networkFailure = true;
        pinnedKey = key;
        if (attempts < maxAttempts && health.canDispatch(model))
          await backoff(attempts - 1, signal);
        continue;
      }
      done(
        response.ok
          ? "success"
          : response.status === 404
            ? "missing"
            : TRANSIENT.has(response.status)
              ? "transient"
              : "neutral",
        response.status,
      );

      if (response.ok) {
        servedModels.set(response, model);
        // Observe only provider usage counters. Never retain completion bodies.
        void response
          .clone()
          .json()
          .then((result) => health.usage(model, result?.usageMetadata))
          .catch(() => undefined);
        return response;
      }
      if (response.status === 429) {
        const quota = await providerQuota(response);
        const wait = quota.wait ?? 60;
        const group = config.GEMINI_KEY_GROUP_IDS?.[keys.indexOf(key)] ?? "unknown";
        for (const candidate of keys) {
          if ((config.GEMINI_KEY_GROUP_IDS?.[keys.indexOf(candidate)] ?? "unknown") === group)
            coolGeminiKey(model, candidate, "rate_limit", wait);
        }
        pauseProviderQuota(keys, model, wait, quota.kind);
        throw new HttpError(
          429,
          `Gemini sağlayıcı limitine ulaşıldı. ${wait} saniye sonra tekrar dene.`,
          "AI_QUOTA_EXCEEDED",
          wait,
        );
      }
      const payload =
        response.status === 400
          ? ((await response
              .clone()
              .json()
              .catch(() => null)) as ProviderError | null)
          : null;
      const invalid =
        response.status === 401 ||
        payload?.error?.details?.some(
          ({ reason }) => reason === "API_KEY_INVALID" || reason === "API_KEY_EXPIRED",
        );
      if (invalid || response.status === 403) {
        rejectedKeys.add(key);
        coolGeminiKey(model, key, invalid ? "invalid" : "denied", 600);
        if (pinnedKey) throw geminiPoolError([pinnedKey], model);
        attempts--;
        continue;
      }
      if (response.status !== 404 && !TRANSIENT.has(response.status)) return response;
      lastResponse = response;
      pinnedKey = key;
      const rawId = response.headers.get("x-request-id");
      console.warn({
        event: "ai_provider_response",
        service,
        model,
        status: response.status,
        elapsedMs: Math.round(performance.now() - clock),
        ...(rawId && /^[a-f0-9-]{16,80}$/i.test(rawId) ? { providerRequestId: rawId } : {}),
      });
      if (response.status !== 404 && attempts < maxAttempts && health.canDispatch(model))
        await backoff(attempts - 1, signal);
    }
  }

  ensureActive();
  if (lastResponse) return lastResponse;
  if (timedOut) throw timeoutError();
  if (networkFailure)
    throw new HttpError(503, "AI bağlantısı geçici olarak kurulamadı.", "AI_NETWORK_ERROR");
  if (rejectedKeys.size) throw geminiPoolError(keys, requested);
  if (nextGeminiKey(keys, requested) === undefined) throw geminiPoolError(keys, requested);
  throw unavailable();
}
