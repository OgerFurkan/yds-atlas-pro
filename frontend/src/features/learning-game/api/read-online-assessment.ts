import type { OnlineView } from "@yds-atlas/shared";
import { ApiError, type accountRequest } from "@/shared/api/api-client";
import { writeStorage } from "@/shared/lib/storage";
import { requestOnlineEntry } from "./online-entry-request";

export const assessmentReceiptKey = "atlas-online-assessment-receipt-v1";

export function storeAssessment(id: string | null, owner: string | undefined) {
  try {
    writeStorage(assessmentReceiptKey, id, owner);
  } catch {
    // Resume stays available through the authoritative account.
  }
}

export async function readOnlineAssessment(
  api: ReturnType<typeof accountRequest>,
  root: string,
  receipt: unknown,
  signal: AbortSignal,
): Promise<OnlineView | null> {
  const id =
    typeof receipt === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(receipt)
      ? receipt
      : null;
  const path = id ? `${root}?receipt=${id}` : root;
  const { current, receiptChecked } = await requestOnlineEntry<{
    current: OnlineView | null;
    receiptChecked?: true;
  }>(api, path, id ? "receipt" : "resume", signal);
  if (current || !id || receiptChecked) return current;
  // Older backends ignore the query parameter and need a separate result read.
  try {
    const previous = await requestOnlineEntry<OnlineView>(api, `${root}/${id}`, "receipt", signal);
    return previous.status === "cancelled" || previous.status === "expired" ? null : previous;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
