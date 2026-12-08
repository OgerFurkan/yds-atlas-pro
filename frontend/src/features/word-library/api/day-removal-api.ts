import {
  type AccountPlan,
  type DayRemovalCommand,
  dayRemovalCommandSchema,
  dayRemovalPreviewSchema,
  dayRemovalResultSchema,
} from "@yds-atlas/shared";
import type { accountRequest } from "@/shared/api/api-client";

type Request = ReturnType<typeof accountRequest>;

export async function submitDayRemoval(api: Request, command: DayRemovalCommand) {
  const confirmed = dayRemovalCommandSchema.parse(command);
  const data = dayRemovalResultSchema.parse(
    await api("/api/account/plan/day-removal", { method: "POST", body: JSON.stringify(confirmed) }),
  );
  if (
    data.owner !== confirmed.owner ||
    data.day !== confirmed.day ||
    data.revision !== confirmed.revision + 1 ||
    data.removed !== confirmed.wordIds.length ||
    BigInt(data.libraryRevision) !== BigInt(confirmed.libraryRevision) + 1n ||
    data.plan.groups.some(
      (group) =>
        group.day === confirmed.day || group.words.some((id) => confirmed.wordIds.includes(id)),
    ) ||
    data.plan.exclusions.some((id) => confirmed.wordIds.includes(id))
  )
    throw new Error("Silme makbuzu doğrulanamadı.");
  return data;
}

export async function previewDayRemoval(
  api: Request,
  state: AccountPlan,
  day: number,
  selected: { id: string; name: string; updatedAt: string }[],
) {
  const preview = dayRemovalPreviewSchema.parse(
    await api("/api/account/plan/day-removal?day=" + day),
  );
  const expected = new Map(selected.map((word) => [word.id, word]));
  if (
    preview.owner !== state.owner ||
    preview.day !== day ||
    preview.revision !== state.revision ||
    preview.words.length !== expected.size ||
    preview.words.some(({ id, name, updatedAt }) => {
      const prior = expected.get(id);
      return prior?.name !== name || Date.parse(prior.updatedAt) !== Date.parse(updatedAt);
    })
  )
    throw new Error("Gün veya kelimeler değişti. Güncel kapsamı yeniden onayla.");
  return dayRemovalCommandSchema.parse({
    kind: "removeDayWords",
    owner: state.owner,
    day,
    revision: preview.revision,
    libraryRevision: preview.libraryRevision,
    command: crypto.randomUUID(),
    wordIds: preview.words.map(({ id }) => id),
  });
}
