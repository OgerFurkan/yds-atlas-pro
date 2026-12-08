import {
  type AccountPlan,
  accountPlanSchema,
  type PrivatePlan,
  privatePlanSchema,
  type WordEntry,
  type WordInput,
} from "@yds-atlas/shared";
import { ApiError, type accountRequest } from "@/shared/api/api-client";
import { devicePlan } from "../model/account-plan-projection";
import { isStudyDayAssigned, studyDayPlan } from "../model/study-day-plan";

export const studyPlanTimeoutMs = 24_000;
const planPath = "/api/account/plan";

/** For writes the caller supplies a persisted command body and reuses it on retry. */
export async function requestStudyPlan<T>(
  api: ReturnType<typeof accountRequest>,
  init: RequestInit & { signal: AbortSignal },
): Promise<T> {
  const budget = { authMs: 5_000, serverMs: 8_000 };
  try {
    return await api<T>(planPath, init, budget);
  } catch (error) {
    init.signal.throwIfAborted();
    if (
      !(error instanceof ApiError) ||
      ![0, 408, 429, 502, 503, 504].includes(error.status) ||
      error.code === "AUTH_READ_TIMEOUT" ||
      (error.retryAfterSeconds ?? 0) > 2
    )
      throw error;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => {
          init.signal.removeEventListener("abort", abort);
          resolve();
        },
        Math.max(350, (error.retryAfterSeconds ?? 0) * 1_000),
      );
      function abort() {
        clearTimeout(timer);
        reject(init.signal.reason);
      }
      init.signal.addEventListener("abort", abort, { once: true });
    });
    return api<T>(planPath, init, budget);
  }
}

export async function saveAccountPlan(
  api: ReturnType<typeof accountRequest>,
  cmd: { owner: string; revision: number; plan: PrivatePlan; day?: number; words?: WordInput[] },
  body: string,
  signal?: AbortSignal,
) {
  const importing = cmd.day !== undefined;
  type Reply = { added: number; duplicates: number };
  const data =
    !importing && signal
      ? await requestStudyPlan<Reply>(api, { method: "PUT", body, signal })
      : await api<Reply>(importing ? "/api/account/plan/import" : planPath, {
          method: importing ? "POST" : "PUT",
          body,
        });
  const next = accountPlanSchema.parse(data);
  if (
    next.owner !== cmd.owner ||
    next.revision !== cmd.revision + 1 ||
    !next.plan ||
    (!importing &&
      JSON.stringify(next.plan) !== JSON.stringify(privatePlanSchema.parse(cmd.plan))) ||
    (importing &&
      (!Number.isInteger(data.added) ||
        !Number.isInteger(data.duplicates) ||
        data.added + data.duplicates !== cmd.words?.length))
  )
    throw new Error("Sunucu planı doğrulanamadı.");
  return { added: data.added, duplicates: data.duplicates, accountPlan: next };
}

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
  submit: (plan: PrivatePlan, expected: AccountPlan, signal: AbortSignal) => Promise<unknown>;
  load: () => void;
  legacy: PrivatePlan | null;
  accepted: boolean;
  words: WordEntry[];
  day: number;
  ids: readonly string[];
  signal: AbortSignal;
}) {
  signal.throwIfAborted();
  const { api, state: current } = guard();
  // The start endpoint still checks the selected IDs against the latest authoritative plan.
  if (isStudyDayAssigned(current.plan, day, ids)) return "ready";
  const latest = accountPlanSchema.parse(await requestStudyPlan(api, { signal }));
  signal.throwIfAborted();
  if (latest.owner !== current.owner || latest.revision < current.revision)
    throw new Error("Sunucu planı doğrulanamadı.");
  guard();
  observe(latest);
  if (isStudyDayAssigned(latest.plan, day, ids)) return "ready";
  const device = devicePlan();
  if (JSON.stringify(device) !== JSON.stringify(legacy)) {
    load();
    return "changed";
  }
  const next = studyDayPlan({ server: latest.plan, device, accepted, words, day, ids });
  if (next.status !== "save") return next.status;
  await submit(next.plan, latest, signal);
  signal.throwIfAborted();
  guard();
  return "ready";
}
