import type { ServerConfig } from "../../config/env";
import { databaseError, HttpError } from "../../shared/errors";
import { quotaClient } from "../../shared/supabase";

export type AiLane = "coach" | "bulk";
type Owner = { total: number; bulk: number };
type Waiter = { owner: string; lane: AiLane; start(): void };

const busy = () =>
  new HttpError(429, "Devam eden AI işlemleri var. Tamamlanınca yeniden dene.", "AI_BUSY", 2);
const cancelled = () => new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");

export function createAiAdmission(
  config: ServerConfig,
  consumeQuota?: (userId: string) => Promise<boolean>,
) {
  const active = new Map<string, Owner>();
  const queue: Waiter[] = [];
  const metrics = { admitted: 0, rejected: 0, cancelled: 0, waitExpired: 0 };
  let total = 0;
  let bulk = 0;
  function ownerAvailable(owner: string, lane: AiLane) {
    const slots = active.get(owner);
    return !slots || (slots.total < 2 && (lane === "coach" || slots.bulk === 0));
  }
  function slotAvailable(lane: AiLane) {
    return total < 12 && (lane === "coach" || bulk < 10);
  }
  function pump() {
    // FIFO among requests eligible for the currently available slots.
    for (;;) {
      const index = queue.findIndex(
        ({ owner, lane }) => slotAvailable(lane) && ownerAvailable(owner, lane),
      );
      if (index < 0) return;
      queue.splice(index, 1)[0]?.start();
    }
  }

  async function recordUsage(userId: string, signal: AbortSignal) {
    if (signal.aborted) throw new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");
    if (consumeQuota) {
      if (await consumeQuota(userId)) return;
    } else {
      const meter = await quotaClient(config)
        .rpc("consume_ai_quota", { p_user_id: userId })
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(2500)]));
      if (signal.aborted) throw cancelled();
      databaseError(meter.error);
      if (meter.data === true) return;
    }
    throw new HttpError(
      503,
      "AI kullanım kaydı doğrulanamadı. Yeniden dene.",
      "AI_USAGE_UNAVAILABLE",
    );
  }

  const admit = (signal: AbortSignal) => {
    let held: { owner: string; lane: AiLane } | undefined;
    function take(owner: string, lane: AiLane) {
      held = { owner, lane };
      const slots = active.get(owner) ?? { total: 0, bulk: 0 };
      slots.total++;
      total++;
      if (lane === "bulk") {
        slots.bulk++;
        bulk++;
      }
      active.set(owner, slots);
      metrics.admitted++;
    }
    function waitForSlot(owner: string, lane: AiLane) {
      return new Promise<void>((resolve, reject) => {
        const waiter = {
          owner,
          lane,
          start() {
            cleanup();
            take(owner, lane);
            resolve();
          },
        };
        function cleanup() {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          const index = queue.indexOf(waiter);
          if (index !== -1) queue.splice(index, 1);
        }
        function abort() {
          cleanup();
          metrics.cancelled++;
          reject(cancelled());
          pump();
        }
        const timer = setTimeout(() => {
          cleanup();
          metrics.waitExpired++;
          reject(busy());
          pump();
        }, 2000);
        queue.push(waiter);
        signal.addEventListener("abort", abort, { once: true });
        pump();
      });
    }
    async function beginAi(owner: string, lane: AiLane = "coach") {
      if (signal.aborted) throw cancelled();
      if (!ownerAvailable(owner, lane) || queue.some((waiter) => waiter.owner === owner)) {
        metrics.rejected++;
        throw busy();
      }
      if (slotAvailable(lane)) take(owner, lane);
      else if (queue.length < 12) await waitForSlot(owner, lane);
      else {
        metrics.rejected++;
        throw busy();
      }
      if (signal.aborted) throw cancelled();
      await recordUsage(owner, signal);
      if (signal.aborted) throw cancelled();
    }
    function release() {
      if (!held) return;
      const { owner, lane } = held;
      held = undefined;
      const slots = active.get(owner);
      if (slots) {
        slots.total--;
        if (lane === "bulk") slots.bulk--;
        if (slots.total === 0) active.delete(owner);
      }
      total--;
      if (lane === "bulk") bulk--;
      pump();
    }
    return { beginAi, release };
  };
  return Object.assign(admit, {
    snapshot: () => ({ ...metrics, active: total, activeBulk: bulk, queued: queue.length }),
  });
}
