import { getWordGroup, type WordEntry, type WordGroup } from "@yds-atlas/shared";

export type GroupFilter = WordGroup | "all";
export type WordCounts = Record<GroupFilter, number>;

export function wordCounts(words: readonly WordEntry[]): WordCounts {
  const counts: WordCounts = { all: words.length, hard: 0, review: 0, learned: 0 };
  for (const word of words) counts[getWordGroup(word.score)] += 1;
  return counts;
}
