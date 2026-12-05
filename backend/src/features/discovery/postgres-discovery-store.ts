import type { SupabaseClient } from "@supabase/supabase-js";
import { type DailyPublication, dailyPublicationSchema } from "@yds-atlas/shared";
import { z } from "zod";
import type { DiscoveryStore } from "./daily-content";

export function postgresDiscoveryStore(db: SupabaseClient): DiscoveryStore {
  let active: { day: string; version: number; lease: string } | null = null;
  let busy = false;
  async function call(name: string, args: Record<string, unknown>) {
    const result = await db.rpc(name, args);
    if (result.error) throw new Error("Discovery storage unavailable");
    return result.data;
  }
  const job = (day: string, version: number, action: string, lease: string | null = null) =>
    call("atlas_discovery_job", {
      p_day: day,
      p_version: version,
      p_action: action,
      p_lease: lease,
    });
  return {
    async read(day) {
      const row = await call("atlas_discovery_document", { p_day: day });
      return row === null ? null : dailyPublicationSchema.parse(row.content);
    },
    async recent(day) {
      return dailyPublicationSchema.array().parse(
        await call("atlas_discovery_document", {
          p_day: day,
          p_recent: true,
        }),
      );
    },
    async reserveAttempt(day, limit) {
      if (limit !== 2 || active?.day !== day) return false;
      return (await job(day, active.version, "reserve", active.lease)) === active.lease;
    },
    async publish(input: DailyPublication) {
      if (active?.day !== input.day || active.version !== input.version) return false;
      return (
        (await call("atlas_discovery_publish", {
          p_day: input.day,
          p_version: input.version,
          p_document: dailyPublicationSchema.parse(input),
          p_lease: active.lease,
        })) === true
      );
    },
    async exclusive<T>(operation: () => Promise<T>, day: string, version: number) {
      if (busy) return "busy";
      busy = true;
      try {
        const lease = z
          .uuid()
          .nullable()
          .parse(await job(day, version, "claim"));
        if (lease === null) return "busy";
        active = { day, version, lease };
        try {
          return await operation();
        } finally {
          await job(day, version, "release", lease);
        }
      } finally {
        active = null;
        busy = false;
      }
    },
  };
}
