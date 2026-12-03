import {
  type AccountPlan,
  type PrivatePlan,
  privatePlanSchema,
  type WordEntry,
} from "@yds-atlas/shared";
import { storageKeys } from "@/shared/lib/storage-keys";
import { DailyWordGroupsRepository } from "../api/daily-word-groups-repository";
import { dailyPlanWordIds } from "./daily-groups";

export function preview(plan: PrivatePlan) {
  const values = new Map<string, unknown>([
    [storageKeys.dailyWordGroups, structuredClone(plan.groups)],
    [storageKeys.dailyWordExclusions, [...plan.exclusions]],
    [storageKeys.dailyPlanGroupSize, plan.size],
  ]);
  return new DailyWordGroupsRepository(
    (key) => values.get(key),
    (key, value) => {
      values.set(key, value);
    },
  );
}
export function documentOf(repo: DailyWordGroupsRepository) {
  const { groups, size, exclusions } = repo.readPlan();
  return privatePlanSchema.parse({ size, groups, exclusions });
}
export function devicePlan() {
  const repo = new DailyWordGroupsRepository();
  const { size, groups, exclusions } = repo.readPlan();
  const doc = { size, groups, exclusions };
  return doc.groups.length || doc.exclusions.length || doc.size !== 20 ? doc : null;
}
export async function fingerprint(doc: PrivatePlan) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(doc)),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function projectDevicePlan(legacy: PrivatePlan | null, words: WordEntry[]) {
  if (!legacy) return { orphanIds: [], deviceProjection: null };
  const owned = new Set(words.map((word) => word.id));
  const missing = [
    ...new Set(
      [...legacy.groups.flatMap((g) => g.words), ...legacy.exclusions].filter(
        (id) => !owned.has(id),
      ),
    ),
  ];
  const projection = missing.length
    ? {
        size: legacy.size,
        groups: legacy.groups
          .map((g) => ({ ...g, words: g.words.filter((id) => owned.has(id)) }))
          .filter((g) => g.words.length),
        exclusions: legacy.exclusions.filter((id) => owned.has(id)),
      }
    : legacy;
  return { orphanIds: missing, deviceProjection: projection };
}

export function projectAccountPlan(plan: PrivatePlan, words: WordEntry[]) {
  const repo = preview(plan);
  repo.syncWords(dailyPlanWordIds(words), undefined, true, true);
  return documentOf(repo);
}

export function preservesDevicePlan(server: PrivatePlan | null | undefined, device: PrivatePlan) {
  if (!server || server.size !== device.size) return false;
  const excluded = new Set(server.exclusions);
  const assigned = new Map(server.groups.map(({ day, words }) => [day, new Set(words)]));
  return (
    device.exclusions.every((id) => excluded.has(id)) &&
    device.groups.every(({ day, words }) => words.every((id) => assigned.get(day)?.has(id)))
  );
}

export function persistedStudyDay(
  server: PrivatePlan,
  projection: PrivatePlan,
  day: number,
): PrivatePlan {
  // The derived plan only fills unassigned slots. Save this day's additions,
  // leaving other days and explicit exclusions as the server last recorded them.
  const projectedDay = projection.groups.find((group) => group.day === day);
  if (!projectedDay) return server;
  const groups = [...server.groups.filter((group) => group.day !== day), projectedDay];
  return { ...server, groups: groups.sort((first, second) => first.day - second.day) };
}

export function accountPlanDayRemoval(base: PrivatePlan, state: AccountPlan | null, day: number) {
  const removal = preview(base).getDayRemoval(day);
  const available = state?.dayRemovalProtocol === 1 && !!state.plan;
  const stored = state?.plan?.groups.find((group) => group.day === day)?.words ?? [];
  return {
    ...removal,
    planRevision: String(state?.revision),
    available,
    needsSync:
      available &&
      (stored.length !== removal.ids.length || removal.ids.some((id) => !stored.includes(id))),
  };
}
