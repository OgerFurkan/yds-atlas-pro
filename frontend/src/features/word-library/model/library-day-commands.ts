import type { WordEntry } from "@yds-atlas/shared";
import type { TFunction } from "i18next";
import { hasActiveLocalGame, readSession } from "@/features/learning-game/task-storage";
import type { Notify } from "@/shared/lib/notify";
import { getStorageScope } from "@/shared/lib/storage-scope";
import { localWordRepository } from "../api/local-word-repository";
import type { DayRemoval } from "../components/day-removal-dialog";
import type { useAccountPlan } from "../hooks/use-account-plan";
import type { useDailyPlan } from "../hooks/use-daily-plan";

export function libraryDayCommands(
  daily: ReturnType<typeof useDailyPlan> | ReturnType<typeof useAccountPlan>,
  words: WordEntry[],
  accountId: string | null,
  onNotify: Notify,
  onRemoveMany: (ids: string[], beforeRemove?: () => void) => Promise<void>,
  t: TFunction,
  onReload: () => void,
) {
  async function assignWord(wordId: string, day: number) {
    try {
      const group = daily.plan.groups[day - 1];
      if (!group || (group.total >= 40 && !group.words.some((word) => word.id === wordId))) {
        onNotify.error("Bir güne en fazla 40 kelime eklenebilir.");
        return;
      }
      if (await daily.assign(wordId, day)) onNotify.success(`${day}. gün güncellendi.`);
      else onNotify.error("Kelime bu güne atanamadı. Günün kapasitesini kontrol et.");
    } catch (reason) {
      onNotify.error(reason instanceof Error ? reason.message : "Kelime güne atanamadı.");
    }
  }

  async function removeWordFromDay(wordId: string, day: number) {
    try {
      await daily.removeFromDay(wordId, day);
      onNotify.success("Kelime plandan çıkarıldı; kütüphanede duruyor.");
    } catch (reason) {
      onNotify.error(reason instanceof Error ? reason.message : "Kelime plandan çıkarılamadı.");
    }
  }

  async function clearPlanDay(day: number, expected: string) {
    if (!(await daily.clearDay(day, expected))) return false;
    onNotify.success(t("library.daily.manage.dayCleared", { day }));
    return true;
  }

  function getDayRemoval(day: number): DayRemoval | null {
    const removal = daily.getDayRemoval(day);
    if (!removal) return null;
    const { ids } = removal;
    const session = readSession();
    const activeWord =
      session && !session.saved && session.words.some((word) => ids.includes(word.id));
    const unknownTask = !session && hasActiveLocalGame();
    const unavailable = accountId && (!("available" in removal) || !removal.available);
    const blocked = unavailable ? "account" : activeWord || unknownTask ? "task" : null;
    const entries = new Map(words.map((word) => [word.id, word]));
    return {
      ...removal,
      blocked,
      names: ids.map((id) => entries.get(id)?.word ?? ""),
      wordRevisions: ids.map((id) => entries.get(id)?.updatedAt ?? ""),
    };
  }

  async function syncRemovalDay(day: number, revision: string) {
    if ("syncRemovalDay" in daily) await daily.syncRemovalDay(day, revision);
  }

  async function deleteDayWords(day: number, expected: DayRemoval) {
    if (accountId && "removeDayWords" in daily) {
      const removal = getDayRemoval(day);
      if (
        !removal ||
        removal.blocked ||
        removal.conflicts.length ||
        removal.needsSync ||
        removal.planRevision !== expected.planRevision ||
        !removal.ids.length ||
        JSON.stringify(removal.ids) !== JSON.stringify(expected.ids) ||
        JSON.stringify(removal.wordRevisions) !== JSON.stringify(expected.wordRevisions)
      )
        throw new Error(t("library.daily.manage.deleteDayChanged"));
      await daily.removeDayWords(
        day,
        expected.planRevision,
        expected.ids.map((id, index) => ({
          id,
          name: expected.names[index],
          updatedAt: expected.wordRevisions[index],
        })),
      );
      onReload();
      onNotify.success(t("library.daily.manage.dayWordsDeleted", { count: expected.ids.length }));
      return;
    }
    await onRemoveMany(expected.ids, () => {
      const removal = getDayRemoval(day);
      if (!removal) throw new Error(t("library.daily.manage.deleteDayChanged"));
      const { ids, conflicts, blocked } = removal;
      if (
        accountId ||
        getStorageScope() !== null ||
        blocked ||
        conflicts.length ||
        !ids.length ||
        removal.planRevision !== expected.planRevision ||
        JSON.stringify(removal.wordRevisions) !== JSON.stringify(expected.wordRevisions) ||
        localWordRepository.list().filter((word) => ids.includes(word.id)).length !== ids.length
      )
        throw new Error(t("library.daily.manage.deleteDayChanged"));
      // The guest repository commits the word batch in one localStorage write.
      // The normal plan sync removes references to those now-missing words.
    });
    onNotify.success(t("library.daily.manage.dayWordsDeleted", { count: expected.ids.length }));
  }

  return {
    assignWord,
    removeWordFromDay,
    clearPlanDay,
    getDayRemoval,
    deleteDayWords,
    syncRemovalDay,
  };
}
