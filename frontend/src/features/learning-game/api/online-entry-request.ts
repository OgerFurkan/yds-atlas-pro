import { ApiError, type accountRequest } from "@/shared/api/api-client";

export const onlineAssessmentRoot = "/api/learning/online";
type EntryStage = "resume" | "receipt" | "start";
const entryDelaysMs = [300, 900];

export function isOnlineEntryRetryable(error: unknown): boolean {
  return (
    (error instanceof ApiError && [0, 408, 429, 500, 502, 503, 504].includes(error.status)) ||
    (error instanceof Error && error.name === "TimeoutError")
  );
}

export function abandonsOnlineCommand(error: unknown, path: string) {
  if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return false;
  return path === onlineAssessmentRoot ? !isOnlineEntryRetryable(error) : error.status !== 408;
}

export function needsAuthoritativeAssessment(error: unknown, path: string, matching: boolean) {
  if (!(error instanceof ApiError)) return false;
  if (path === onlineAssessmentRoot) return error.code === "ASSESSMENT_CONFLICT";
  return (
    matching &&
    (error.status === 409 || (error.status === 400 && error.code === "VALIDATION_ERROR"))
  );
}

function delay(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function requestOnlineEntry<T>(
  api: ReturnType<typeof accountRequest>,
  path: string,
  stage: EntryStage,
  signal: AbortSignal,
  options?: RequestInit,
  current = () => true,
): Promise<T> {
  const deadline = performance.now() + 75_000;
  const operationSignal = AbortSignal.any([signal, AbortSignal.timeout(75_000)]);
  const messages = {
    resume: "Açık öğrenme oturumu şu anda okunamadı.",
    receipt: "Önceki öğrenme sonucu şu anda okunamadı.",
    start: "Öğrenme görevinin açıldığı henüz doğrulanamadı.",
  };
  function failure(error: unknown) {
    if (error instanceof ApiError && error.code === "AUTH_READ_TIMEOUT") return error;
    return new ApiError(
      messages[stage] + " Bağlantı geldiğinde yeniden doğrula.",
      error instanceof ApiError ? error.status : 408,
      `ONLINE_ENTRY_${stage.toUpperCase()}_UNAVAILABLE`,
    );
  }
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    if (operationSignal.aborted) throw failure(operationSignal.reason);
    if (!current()) throw new ApiError("Oturum değişti.", 409, "SESSION_CHANGED");
    try {
      return await api<T>(
        path,
        { ...options, signal: operationSignal },
        { authMs: 12_000, serverMs: attempt === 0 ? 12_000 : 45_000 },
      );
    } catch (error) {
      signal.throwIfAborted();
      if (!isOnlineEntryRetryable(error)) throw error;
      const retryMs = Math.max(
        entryDelaysMs[attempt] ?? 0,
        error instanceof ApiError ? (error.retryAfterSeconds ?? 0) * 1000 : 0,
      );
      if (!current()) throw new ApiError("Oturum değişti.", 409, "SESSION_CHANGED");
      if (attempt >= entryDelaysMs.length || retryMs >= deadline - performance.now())
        throw failure(error);
      try {
        await delay(retryMs, operationSignal);
      } catch (abort) {
        signal.throwIfAborted();
        throw failure(abort);
      }
    }
  }
}
