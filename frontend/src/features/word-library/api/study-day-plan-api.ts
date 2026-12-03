import {
  type AccountPlan,
  accountPlanSchema,
  type PrivatePlan,
  type WordEntry,
} from "@yds-atlas/shared";
import type { accountRequest } from "@/shared/api/api-client";
import { devicePlan } from "../model/account-plan-projection";
import { studyDayPlan } from "../model/study-day-plan";

export async function syncStudyDay({
  guard,
  observe,
  submit,
  load,
  legacy,
  accepted,
  words,
  day,
  ids,
  signal,
}: {
  guard: () => { api: ReturnType<typeof accountRequest>; state: AccountPlan };
  observe: (state: AccountPlan) => void;
  submit: (plan: PrivatePlan, expected: AccountPlan) => Promise<unknown>;
  load: () => void;
  legacy: PrivatePlan | null;
  accepted: boolean;
  words: WordEntry[];
  day: number;
  ids: readonly string[];
  signal: AbortSignal;
}) {
  const { api, state: current } = guard();
  const latest = accountPlanSchema.parse(await api("/api/account/plan", { signal }));
  signal.throwIfAborted();
  if (latest.owner !== current.owner || latest.revision < current.revision)
    throw new Error("Sunucu planı doğrulanamadı.");
  guard();
  observe(latest);
  const device = devicePlan();
  if (JSON.stringify(device) !== JSON.stringify(legacy)) {
    load();
    return "changed";
  }
  const next = studyDayPlan({ server: latest.plan, device, accepted, words, day, ids });
  if (next.status !== "save") return next.status;
  await submit(next.plan, latest);
  signal.throwIfAborted();
  guard();
  return "ready";
}
