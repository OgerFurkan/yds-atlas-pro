import type { TFunction } from "i18next";
import { ApiError } from "@/shared/api/api-client";

export function chatError(reason: unknown, retryAttempt: number, t: TFunction) {
  if (!(reason instanceof ApiError)) return t("chat.error");
  if (reason.code === "INSPECTOR_ACTIVE_ASSESSMENT") return t("chat.assessmentBlocked");
  if (reason.code === "AI_TIMEOUT")
    return t(retryAttempt > 0 ? "chat.timeoutAgain" : "chat.timeout");
  if (
    ["AI_NOT_CONFIGURED", "AI_PERMISSION_DENIED", "AI_AUTH_ERROR", "AI_MODEL_NOT_FOUND"].includes(
      reason.code,
    )
  )
    return t("chat.providerUnavailable");
  if (reason.status === 429)
    return reason.retryAfterSeconds !== undefined
      ? t("chat.rateLimitedFor", { seconds: Math.ceil(reason.retryAfterSeconds) })
      : t("chat.rateLimited");
  if (reason.code === "AI_REQUEST_REJECTED") return t("chat.requestProblem");
  if (reason.code === "UNAUTHENTICATED") return t("chat.loginRequired");
  if (reason.status >= 500 || reason.code === "NETWORK_ERROR") return t("chat.temporarilyBusy");
  return t("chat.error");
}
