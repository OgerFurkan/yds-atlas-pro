import type { PrivatePlan, WordEntry } from "@yds-atlas/shared";
import {
  persistedStudyDay,
  preservesDevicePlan,
  projectAccountPlan,
  projectDevicePlan,
} from "./account-plan-projection";

export function studyDayPlan({
  server,
  device,
  accepted,
  words,
  day,
  ids,
}: {
  server: PrivatePlan | null;
  device: PrivatePlan | null;
  accepted: boolean;
  words: WordEntry[];
  day: number;
  ids: readonly string[];
}) {
  function assigned(plan: PrivatePlan | null) {
    const idsOnDay = new Set(plan?.groups.find((group) => group.day === day)?.words);
    return ids.length > 0 && ids.every((id) => idsOnDay.has(id));
  }
  if (assigned(server)) return { status: "ready" } as const;
  const { orphanIds, deviceProjection } = projectDevicePlan(device, words);
  if (
    (!server && orphanIds.length) ||
    (server && device && !accepted && !preservesDevicePlan(server, device))
  )
    return { status: "review" } as const;

  const projection = projectAccountPlan(
    server ?? deviceProjection ?? { size: 20, groups: [], exclusions: [] },
    words,
  );
  if (!assigned(projection)) return { status: "changed" } as const;
  return {
    status: "save",
    plan: server ? persistedStudyDay(server, projection, day) : projection,
  } as const;
}
