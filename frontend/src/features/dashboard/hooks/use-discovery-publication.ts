import {
  type DiscoveryPublic,
  type DiscoveryReceipt,
  discoveryPublicSchema,
  discoveryReceiptSchema,
} from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { accountRequest } from "@/shared/api/api-client";

const base = import.meta.env.VITE_API_URL?.replace(/\/$/, "") || "";
const cacheKey = "atlas-discovery-public-v1";
const offlineKey = "atlas-discovery-offline-day-v1";

function cached(day: string) {
  try {
    const value = JSON.parse(localStorage.getItem(cacheKey) ?? "null");
    const item = discoveryPublicSchema.safeParse(value);
    return item.success && item.data.day === day ? item.data : null;
  } catch {
    return null;
  }
}

export async function publicDiscoveryRequest(path: string, init?: RequestInit) {
  const response = await fetch(base + path, {
    ...init,
    credentials: "omit",
    signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(4000)])
      : AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error("Discovery unavailable");
  return await response.json();
}

type PublicationState = {
  day: string;
  publication: DiscoveryPublic | null;
  state: "online" | "cached" | "local" | "loading" | "error";
};

export function useDiscoveryPublication(
  day: string,
  zone: string,
  owner: string | null,
  retry: number,
  enabled = true,
) {
  const [value, setValue] = useState<PublicationState | null>(null);
  const pin = useRef<{ day: string; mode: "canonical" | "local" } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry revalidates the pinned package.
  useEffect(() => {
    if (!enabled || (!base && !owner)) return;
    if (!owner && pin.current?.day === day && pin.current.mode === "local") return;
    const controller = new AbortController();
    const path = `/api/discovery?${new URLSearchParams({ day, zone })}`;
    const stored = cached(day);
    try {
      if (!owner && !stored && localStorage.getItem(offlineKey) === day) {
        pin.current = { day, mode: "local" };
        setValue({ day, publication: null, state: "local" });
        return;
      }
    } catch {
      /* A blocked store still allows online discovery. */
    }
    void publicDiscoveryRequest(path, { signal: controller.signal })
      .then((raw: unknown) => {
        if (controller.signal.aborted) return;
        const publication = discoveryPublicSchema.parse(raw);
        if (
          publication.day !== day ||
          (stored && JSON.stringify(stored) !== JSON.stringify(publication))
        )
          throw new Error("Published discovery identity changed");
        pin.current = { day, mode: "canonical" };
        try {
          localStorage.setItem(cacheKey, JSON.stringify(publication));
        } catch {
          /* Online data still works. */
        }
        setValue({ day, publication, state: "online" });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (stored) setValue({ day, publication: stored, state: "cached" });
        else if (owner) setValue({ day, publication: null, state: "error" });
        else {
          pin.current = { day, mode: "local" };
          try {
            localStorage.setItem(offlineKey, day);
          } catch {
            /* Keep this session pinned. */
          }
          setValue({ day, publication: null, state: "local" });
        }
      });
    return () => controller.abort();
  }, [day, zone, owner, retry, enabled]);
  if (!enabled) return { publication: null, state: "loading" } as const;
  if (!base && !owner) return { publication: null, state: "local" } as const;
  if (value?.day !== day) return { publication: null, state: "loading" } as const;
  return value;
}

export function discoveryAnswers(publication: DiscoveryPublic, zone: string, owner: string | null) {
  const fields = { id: publication.id, day: publication.day, zone };
  async function request(
    choice: number | null,
    signal?: AbortSignal,
  ): Promise<DiscoveryReceipt | null> {
    const body = choice === null ? undefined : JSON.stringify({ ...fields, choice });
    const init = body
      ? { method: "POST", body, headers: { "Content-Type": "application/json" }, signal }
      : { signal };
    const result = owner
      ? await accountRequest(owner)<{ receipt: unknown }>(
          `/api/discovery/answer${body ? "" : `?${new URLSearchParams(fields)}`}`,
          init,
        )
      : choice === null
        ? { receipt: null }
        : await publicDiscoveryRequest("/api/discovery/guest-answer", init);
    const receipt = discoveryReceiptSchema.nullable().parse(result.receipt);
    if (
      receipt &&
      (receipt.id !== publication.id || receipt.question.id !== publication.question.id)
    )
      throw new Error("Discovery answer mismatch");
    return receipt;
  }
  return request;
}
