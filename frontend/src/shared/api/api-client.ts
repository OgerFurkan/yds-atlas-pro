import { type AiWordFailure, aiWordFailuresSchema } from "@yds-atlas/shared";
import { getStorageScope, storageGeneration } from "../lib/storage-scope";
import { supabase } from "./supabase-client";
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly wordFailures?: AiWordFailure[];
  constructor(
    message: string,
    status: number,
    code = "REQUEST_FAILED",
    retryAfterSeconds?: number,
    wordFailures?: AiWordFailure[],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.wordFailures = wordFailures;
  }
}
type RequestBudget = { authMs: number; serverMs: number };
const sessionFromAuth = () => supabase?.auth.getSession();
type SessionResult = Awaited<ReturnType<typeof sessionFromAuth>>;

async function waitForAuth(request: Promise<SessionResult> | undefined, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<SessionResult>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(request)
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener("abort", abort);
      });
  });
}

export function accountRequest(owner: string) {
  const generation = storageGeneration();
  let pendingAuth: ReturnType<typeof sessionFromAuth>;
  function sharedAuth() {
    if (pendingAuth) return pendingAuth;
    const request = sessionFromAuth();
    pendingAuth = request;
    const clear = () => {
      if (pendingAuth === request) pendingAuth = undefined;
    };
    request?.then(clear, clear);
    return request;
  }
  return <T>(path: string, init?: RequestInit, budget?: RequestBudget) =>
    apiRequest<T>(path, init, owner, generation, budget, sharedAuth);
}
export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
  expectedUserId: string | null = getStorageScope(),
  generation = storageGeneration(),
  budget?: RequestBudget,
  readAuth = sessionFromAuth,
): Promise<T> {
  init?.signal?.throwIfAborted();
  function verifyOwner() {
    if (
      generation !== storageGeneration() ||
      (expectedUserId && getStorageScope() !== expectedUserId)
    )
      throw new ApiError("Oturum değişti. İşlemi yeniden başlat.", 409, "SESSION_CHANGED");
  }
  verifyOwner();
  let session: SessionResult;
  if (budget) {
    const authTimeout = AbortSignal.timeout(budget.authMs);
    try {
      session = await waitForAuth(
        readAuth(),
        init?.signal ? AbortSignal.any([init.signal, authTimeout]) : authTimeout,
      );
    } catch (error) {
      init?.signal?.throwIfAborted();
      if (authTimeout.aborted)
        throw new ApiError("Oturum doğrulaması zaman aşımına uğradı.", 408, "AUTH_READ_TIMEOUT");
      throw error;
    }
  } else {
    session = await sessionFromAuth();
  }
  init?.signal?.throwIfAborted();
  verifyOwner();
  if (!session?.data.session || !expectedUserId)
    throw new ApiError("Devam etmek için hesabına giriş yap.", 401, "UNAUTHENTICATED");
  if (session.data.session.user.id !== expectedUserId)
    throw new ApiError("Oturum değişti. İşlemi yeniden başlat.", 409, "SESSION_CHANGED");
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Authorization", "Bearer " + session.data.session.access_token);
  const base = import.meta.env.VITE_API_URL?.replace(/\/$/, "") ?? "";
  const timeoutMs = budget?.serverMs ?? (path.startsWith("/api/ai/") ? 65_000 : 40_000);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let response: Response;
  let payload: Awaited<ReturnType<Response["json"]>>;
  try {
    response = await fetch(base + path, {
      ...init,
      headers,
      signal,
    });
    payload = await response.json().catch(() => null);
    if (budget) signal.throwIfAborted();
  } catch (error) {
    init?.signal?.throwIfAborted();
    if (
      error instanceof Error &&
      (error.name === "TimeoutError" || (error.name === "AbortError" && !init?.signal?.aborted))
    ) {
      throw new ApiError(
        "İstek zaman aşımına uğradı.",
        408,
        budget ? "SERVER_READ_TIMEOUT" : "AI_TIMEOUT",
      );
    }
    throw new ApiError(
      "Sunucuya ulaşılamadı. Bağlantını kontrol edip yeniden dene.",
      0,
      "NETWORK_ERROR",
    );
  }
  init?.signal?.throwIfAborted();
  verifyOwner();
  const headerRetry = response.headers.get("Retry-After");
  const retrySeconds = headerRetry === null ? undefined : Number(headerRetry);
  const payloadRetry = payload?.retryAfterSeconds ?? payload?.retryInSeconds;
  const retryAfterSeconds =
    typeof payloadRetry === "number" && Number.isFinite(payloadRetry)
      ? Math.max(0, payloadRetry)
      : retrySeconds !== undefined && Number.isFinite(retrySeconds)
        ? Math.max(0, retrySeconds)
        : undefined;
  if (!response.ok)
    throw new ApiError(
      payload?.error ?? "API sunucusundan geçerli yanıt alınamadı.",
      response.status,
      payload?.code ?? (payload === null ? "INVALID_RESPONSE" : "REQUEST_FAILED"),
      retryAfterSeconds,
      aiWordFailuresSchema.safeParse(payload?.failures).data,
    );
  if (payload === null)
    throw new ApiError("Sunucudan geçersiz yanıt alındı.", 502, "INVALID_RESPONSE");
  return payload as T;
}
