import type { OnlineView } from "@yds-atlas/shared";
import { ApiError, type accountRequest } from "@/shared/api/api-client";
import type { OnlineRequest } from "../model/online-matching-queue";
import { onlineAssessmentRoot, requestOnlineEntry } from "./online-entry-request";

export async function postOnlineCommand(
  api: ReturnType<typeof accountRequest>,
  request: OnlineRequest,
  current: () => boolean,
) {
  const options = { method: "POST", body: request.body };
  if (request.path === onlineAssessmentRoot)
    return requestOnlineEntry<OnlineView>(
      api,
      request.path,
      "start",
      new AbortController().signal,
      options,
      current,
    );
  // Every assessment write carries an immutable command ID, including the final
  // answer and the final score transaction. Retrying reuses the same payload.
  for (let attempt = 0; ; attempt++) {
    if (!current()) throw new Error("The learning account changed.");
    try {
      return await api<OnlineView>(request.path, {
        ...options,
        signal: AbortSignal.timeout(6000),
      });
    } catch (error) {
      const transient =
        (error instanceof ApiError &&
          (error.status === 0 || error.status === 408 || error.status === 503)) ||
        (error instanceof Error && error.name === "TimeoutError");
      if (!transient || attempt === 2 || !current()) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 240 : 720));
    }
  }
}
