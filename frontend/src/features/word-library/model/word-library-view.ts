import { type CefrLevel, getWordGroup, type WordEntry } from "@yds-atlas/shared";

import type { GroupFilter } from "@/shared/vocabulary/word-groups";

export { type GroupFilter, type WordCounts, wordCounts } from "@/shared/vocabulary/word-groups";
export type SortMode = "recent" | "alphabetical" | "score";

export interface WordFilters {
  group: GroupFilter;
  level: CefrLevel | "all";
  search: string;
  sort: SortMode;
}

export function searchableText(word: WordEntry) {
  return [word.word, ...word.alternatives, ...word.meanings].join(" ").toLocaleLowerCase("en");
}

export function filterWords(words: WordEntry[], filters: WordFilters) {
  const query = filters.search.trim().toLocaleLowerCase("en");
  return words
    .filter((word) => {
      const matchesGroup = filters.group === "all" || getWordGroup(word.score) === filters.group;
      const matchesLevel = filters.level === "all" || word.cefr === filters.level;
      return matchesGroup && matchesLevel && searchableText(word).includes(query);
    })
    .sort((first, second) => {
      if (filters.sort === "alphabetical") return first.word.localeCompare(second.word);
      if (filters.sort === "score") return second.score - first.score;
      return second.updatedAt.localeCompare(first.updatedAt);
    });
}

export function toggleSelection(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((selected) => selected !== id) : [...ids, id];
}

export function toggleVisibleSelection(ids: string[], visibleIds: string[]) {
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => ids.includes(id));
  return allSelected
    ? ids.filter((id) => !visibleIds.includes(id))
    : [...new Set([...ids, ...visibleIds])];
}
