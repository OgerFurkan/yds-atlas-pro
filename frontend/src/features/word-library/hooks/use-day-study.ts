import { getWordGroup, type WordEntry, type WordInput } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { checkAiHealth, useAiHealth, wordAiAvailability } from "@/shared/hooks/use-ai-health";
import { getStorageScope } from "@/shared/lib/storage-scope";
import { prepareDayStudy } from "../api/day-study-api";
import {
  type DailyGroup,
  type DailyPlan,
  isDayStudyReady,
  missingStudyContent,
} from "../model/daily-groups";
import { dayStudyState } from "../model/day-study-state";

export function useDayStudy({
  plan,
  onStudyGroup,
  onSaveStudyWord,
  listStudyWords,
  studyBlocked,
  accountId,
  studyDay,
}: {
  plan: DailyPlan;
  onStudyGroup: (group: DailyGroup) => void;
  onSaveStudyWord: (
    input: WordInput,
    id: string,
    expectedUpdatedAt: string,
    signal?: AbortSignal,
  ) => Promise<WordEntry>;
  listStudyWords: () => WordEntry[];
  studyBlocked: boolean;
  accountId: string | null;
  studyDay: number | null;
}) {
  const { t } = useTranslation();
  const selectedDay = studyDay === null ? undefined : plan.groups[studyDay - 1];
  const health = useAiHealth(
    Boolean(accountId) &&
      (plan.groups.some((group) => group.total > group.learned + group.playable) ||
        Boolean(
          selectedDay?.words.some((word) => !word.lexicon && missingStudyContent(word).length),
        )),
  );
  const availability = wordAiAvailability(health);
  const canGenerate = availability === "available";
  const operation = useRef<AbortController | null>(null);
  const currentPlan = useRef(plan);
  useEffect(() => {
    currentPlan.current = plan;
  }, [plan]);
  useEffect(() => () => operation.current?.abort(), []);
  const [preparation, setPreparation] = useState<{
    day: number;
    phase: "connecting" | "checking" | "generating" | "saving" | "partial" | "cancelled" | "done";
    contentOnly?: boolean;
    allowGeneration?: boolean;
    selectedIds?: string[];
    ready: number;
    total: number;
    issue?: string;
  } | null>(null);
  const preparing =
    preparation !== null && !["partial", "cancelled", "done"].includes(preparation.phase);

  function cancelStudy() {
    if (!operation.current) return;
    operation.current.abort();
    operation.current = null;
    setPreparation((previous) => previous && { ...previous, phase: "cancelled" });
  }

  function stateFor(group: DailyGroup) {
    return dayStudyState(group, availability, Boolean(accountId), studyBlocked);
  }

  async function requestStudy(
    group: DailyGroup,
    retry = false,
    contentOnly = false,
    allowGeneration = true,
    selectedIds?: string[],
  ) {
    if (operation.current) return;
    if (!contentOnly && !retry && group.playable) {
      onStudyGroup(group);
      return;
    }
    if (!accountId || studyBlocked || (!contentOnly && !retry && stateFor(group) !== "prepare"))
      return;
    const eligible = group.words.filter((word) =>
      contentOnly
        ? !word.lexicon && (!selectedIds || selectedIds.includes(word.id))
        : getWordGroup(word.score) !== "learned",
    );
    const incomplete = eligible.filter((word) => missingStudyContent(word).length > 0);
    if (!incomplete.length) return;
    const controller = new AbortController();
    operation.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
    const ready = eligible.length - incomplete.length;
    const total = ready + incomplete.length;
    const mode = { contentOnly, allowGeneration: !contentOnly || allowGeneration, selectedIds };
    function current() {
      signal.throwIfAborted();
      if (getStorageScope() !== accountId) throw new DOMException("Account changed", "AbortError");
      return currentPlan.current.groups[group.day - 1];
    }
    try {
      setPreparation({
        day: group.day,
        phase: "checking",
        ready,
        total,
        ...mode,
      });
      const result = await prepareDayStudy(
        incomplete,
        accountId,
        signal,
        async (input, id, revision) => {
          if (!current()?.words.some((word) => word.id === id))
            throw new Error(t("library.daily.manage.studyChanged"));
          return onSaveStudyWord(input, id, revision, signal);
        },
        (phase, prepared) =>
          setPreparation({ day: group.day, phase, ready: ready + prepared, total, ...mode }),
        mode.allowGeneration
          ? async () => {
              setPreparation((previous) => previous && { ...previous, phase: "connecting" });
              const checked = await checkAiHealth();
              current();
              const status = wordAiAvailability(checked);
              return status === "available"
                ? undefined
                : checked.errorMessage || t(`library.daily.manage.study_state_${status}`);
            }
          : undefined,
        t("library.daily.manage.sharedSourceMissing"),
      );
      const latest = current();
      const entries = new Map(listStudyWords().map((word) => [word.id, word]));
      if (contentOnly) {
        const personal = latest.words.filter(
          (word) => !word.lexicon && (!selectedIds || selectedIds.includes(word.id)),
        );
        const remaining = personal.filter(
          (word) => missingStudyContent(entries.get(word.id) ?? word).length,
        );
        setPreparation({
          day: group.day,
          phase: remaining.length ? "partial" : "done",
          ready: personal.length - remaining.length,
          total: personal.length,
          ...mode,
          issue: remaining.length
            ? result.issue || remaining.map((word) => word.word).join(", ")
            : undefined,
        });
        return;
      }
      const playableWords = latest.words.flatMap((word) => {
        const updated = entries.get(word.id);
        return updated && isDayStudyReady(updated) ? [updated] : [];
      });
      if (playableWords.length && playableWords.length === latest.total - latest.learned) {
        setPreparation(null);
        onStudyGroup({ ...latest, playable: playableWords.length, playableWords });
      } else {
        setPreparation({
          day: group.day,
          phase: "partial",
          ready: playableWords.length,
          total: latest.total - latest.learned,
          ...mode,
          issue: result.issue,
        });
      }
    } catch (error) {
      if (!controller.signal.aborted && getStorageScope() === accountId) {
        const latest = currentPlan.current.groups[group.day - 1];
        const personal = latest.words.filter(
          (word) => !word.lexicon && (!selectedIds || selectedIds.includes(word.id)),
        );
        setPreparation({
          day: group.day,
          phase: "partial",
          ...mode,
          ready: contentOnly
            ? personal.filter((word) => !missingStudyContent(word).length).length
            : latest.playable,
          total: contentOnly ? personal.length : latest.total - latest.learned,
          issue: signal.aborted
            ? t("library.daily.manage.prepareTimeout")
            : error instanceof Error
              ? error.message
              : undefined,
        });
      }
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }

  return {
    preparation,
    preparing,
    stateFor,
    canGenerate,
    healthIssue: health.errorMessage || health.wordIssue?.message,
    cancelStudy,
    requestStudy,
    resetPreparation: () => setPreparation(null),
  };
}
