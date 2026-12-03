import { type PrivatePlan, privatePlanSchema, type WordEntry } from "@yds-atlas/shared";
import { storageKeys } from "@/shared/lib/storage-keys";
import { DailyWordGroupsRepository } from "../api/daily-word-groups-repository";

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
