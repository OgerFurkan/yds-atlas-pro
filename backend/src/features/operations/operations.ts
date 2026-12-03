import type { ServerConfig } from "../../config/env";
import { quotaClient } from "../../shared/supabase";
import { geminiCapacityStatus } from "../ai/gemini-content-request";
import { geminiDiagnostics } from "../ai/gemini-keys";
import { createReadiness, type Readiness } from "./readiness";
import { readRecoveryStatus } from "./recovery-status";

export type { Readiness } from "./readiness";

export function createOperations(
  config: ServerConfig,
  database: (() => Promise<boolean>) | undefined,
  probe?: () => Promise<Readiness>,
  aiAdmission?: () => {
    active: number;
    activeBulk: number;
    queued: number;
    admitted: number;
    rejected: number;
    cancelled: number;
    waitExpired: number;
  },
) {
  const startedAt = new Date().toISOString();
  const latencyBounds = [50, 200, 1000, 5000];
  const counts = { requests: 0, serverErrors: 0, latency: [0, 0, 0, 0, 0] };
  const readiness = createReadiness(config, database, probe);

  async function queues() {
    if (!config.SUPABASE_SECRET_KEY) return null;
    try {
      const client = quotaClient(config);
      const result = await client
        .from("atlas_tooltip_queue")
        .select("status")
        .in("status", ["pending", "retry", "processing"])
        .limit(101)
        .abortSignal(AbortSignal.timeout(1800));
      if (
        result.error ||
        !result.data ||
        result.data.some(({ status }) => !["pending", "retry", "processing"].includes(status))
      )
        return null;
      const failed = await client
        .from("atlas_lexicon_jobs")
        .select("status")
        .eq("status", "failed")
        .limit(101)
        .abortSignal(AbortSignal.timeout(1800));
      const failureSample =
        failed.error || !failed.data || failed.data.some(({ status }) => status !== "failed")
          ? null
          : { failed: Math.min(100, failed.data.length), truncated: failed.data.length > 100 };
      const rows = result.data.slice(0, 100);
      return {
        sampled: rows.length,
        truncated: result.data.length > 100,
        pending: rows.filter(({ status }) => status === "pending").length,
        processing: rows.filter(({ status }) => status === "processing").length,
        retry: rows.filter(({ status }) => status === "retry").length,
        lexicon: failureSample,
      };
    } catch {
      return null;
    }
  }

  return {
    readiness,
    observe(status: number, duration: number) {
      counts.requests++;
      if (status >= 500) counts.serverErrors++;
      const bucket = latencyBounds.findIndex((bound) => duration <= bound);
      counts.latency[bucket === -1 ? latencyBounds.length : bucket]++;
    },
    async snapshot() {
      const [checks, queueStatus, recovery] = await Promise.all([
        readiness(),
        queues(),
        readRecoveryStatus(config),
      ]);
      return {
        version: 1,
        environment: config.ATLAS_ENV,
        release: config.ATLAS_RELEASE ?? null,
        readiness: checks,
        process: { startedAt, rssBytes: process.memoryUsage.rss() },
        api: {
          requests: counts.requests,
          serverErrors: counts.serverErrors,
          latencyBounds,
          latency: [...counts.latency],
        },
        ai: {
          ...geminiDiagnostics(config),
          provider: geminiCapacityStatus(),
          admission: aiAdmission?.(),
        },
        queues: queueStatus,
        recovery,
        disk: null,
      };
    },
  };
}
