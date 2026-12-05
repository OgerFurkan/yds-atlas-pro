import type { OnlineView } from "@yds-atlas/shared";
import { ApiError, type accountRequest } from "@/shared/api/api-client";
import { writeStorage } from "@/shared/lib/storage";

export const assessmentReceiptKey = "atlas-online-assessment-receipt-v1";

export function storeAssessment(id: string | null, owner: string | undefined) {
  try {
    writeStorage(assessmentReceiptKey, id, owner);
  } catch {
    // Resume stays available through the authoritative account.
  }
}

function transientRead(error: unknown) {
  return (
    (error instanceof ApiError &&
      (error.status === 0 || error.status === 408 || error.status >= 500)) ||
    (error instanceof Error && error.name === "TimeoutError")
  );
}

export async function readOnlineAssessment(
  api: ReturnType<typeof accountRequest>,
  root: string,
  receipt: unknown,
  signal: AbortSignal,
): Promise<OnlineView | null> {
  const resume = async () => {
    const options = {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
    };
    const { current } = await api<{ current: OnlineView | null }>(root, options);
    if (current) return current;
    if (typeof receipt === "string" && /^[a-f0-9-]{36}$/i.test(receipt)) {
      try {
        const previous = await api<OnlineView>(`${root}/${receipt}`, options);
        return previous.status === "cancelled" || previous.status === "expired" ? null : previous;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
      }
    }
    return null;
  };
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await resume();
    } catch (error) {
      if (signal.aborted || !transientRead(error) || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 120 : 300));
    }
  }
}
