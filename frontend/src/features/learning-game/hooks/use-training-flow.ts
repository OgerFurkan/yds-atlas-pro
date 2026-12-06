import {
  type GameSession,
  type OnlineView,
  type TrainingAction,
  trainingBatchSize,
} from "@yds-atlas/shared";
import { isLessonPhase, openTraining } from "@yds-atlas/shared/training-engine";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError } from "@/shared/api/api-client";
import { getStorageScope } from "@/shared/lib/storage-scope";
import {
  applyTrainingSteps,
  archiveTrainingJournal,
  maxTrainingPending,
  prepareTrainingCommand,
  readTrainingJournal,
  resumeTrainingJournal,
  type TrainingJournal,
  trainingLimit,
  writeTrainingJournal,
} from "../model/training-journal";
import type { useOnlineAssessment } from "./use-online-assessment";
import { useTrainingLease } from "./use-training-lease";

type Flow = {
  id: string;
  base?: GameSession;
  dailyFinal?: true;
  journal: TrainingJournal;
  batchLimit: number;
  recovering?: true;
};
type Problem = "network" | "conflict" | "receipt" | "storage";
const batchDelayMs = 420;

export function useTrainingFlow(online: ReturnType<typeof useOnlineAssessment>, owner?: string) {
  const lease = useTrainingLease(owner, online.view?.id);
  const flow = useRef<Flow | undefined>(undefined);
  const [session, setSession] = useState<GameSession>();
  const [problem, setProblem] = useState<Problem>();
  const [awaitingFinal, setAwaitingFinal] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const active = useRef(true);
  const blocked = useRef(false);
  const inFlight = useRef(false);
  const retried = useRef<string | undefined>(undefined);
  const finalReached = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const display = useRef<GameSession | undefined>(undefined);
  const firstPick = useRef<{ side: "left" | "right"; id: string } | undefined>(undefined);

  const current = () =>
    active.current &&
    lease.status === "ready" &&
    owner !== undefined &&
    owner === getStorageScope();
  function present(next?: GameSession) {
    display.current = next;
    setSession(next);
  }
  function persist(context: Flow, journal: TrainingJournal) {
    if (!owner) return false;
    try {
      writeTrainingJournal(owner, context.id, journal);
      context.journal = journal;
      return true;
    } catch {
      blocked.current = true;
      setProblem("storage");
      return false;
    }
  }

  async function flush() {
    clearTimeout(timer.current);
    timer.current = undefined;
    const value = flow.current;
    if (!current() || !value || blocked.current || inFlight.current) return;
    const journal = value.journal;
    if (!journal.steps.length && !journal.sent && !journal.cancel) return;
    const command = prepareTrainingCommand(journal, value.batchLimit);
    if (!journal.sent && !persist(value, { ...journal, sent: command })) return;

    inFlight.current = true;
    let rejected: unknown;
    const confirmed = await online.sendTraining(value.id, command, (error) => {
      rejected = error;
    });
    inFlight.current = false;
    if (!current() || flow.current !== value) return;
    if (!confirmed) {
      if (
        rejected instanceof ApiError &&
        rejected.status >= 400 &&
        rejected.status < 500 &&
        rejected.status !== 408 &&
        rejected.status !== 429
      ) {
        blocked.current = true;
        const expanded = (command.training?.length ?? 0) > trainingBatchSize;
        setProblem(expanded && rejected.code === "VALIDATION_ERROR" ? "receipt" : "conflict");
      } else {
        setProblem("network");
        if (retried.current !== command.command) {
          retried.current = command.command;
          timer.current = setTimeout(() => void flush(), 1500);
        }
      }
      return;
    }

    const sent = command.training?.length ?? 1;
    if (confirmed.id !== value.id || confirmed.revision !== command.revision + sent) {
      blocked.current = true;
      setProblem("conflict");
      return;
    }
    setProblem(undefined);
    const cancel = value.journal.cancel;
    if (
      cancel &&
      command.training &&
      confirmed.status === "active" &&
      !isLessonPhase(confirmed.phase, value.dailyFinal)
    ) {
      if (persist(value, { revision: confirmed.revision, steps: [], cancel })) void flush();
      return;
    }
    if (confirmed.status !== "active" || !isLessonPhase(confirmed.phase, value.dailyFinal)) {
      if (!persist(value, { revision: confirmed.revision, steps: [] })) return;
      flow.current = undefined;
      finalReached.current = false;
      setAwaitingFinal(false);
      setCancelling(false);
      present(undefined);
      return;
    }

    const base = value.recovering
      ? value.base
      : value.base && applyTrainingSteps(value.base, command.training ?? [])?.state;
    if (
      !base ||
      base.phase !== confirmed.phase ||
      base.groupIndex + 1 !== confirmed.group ||
      base.stageCompleted !== confirmed.done
    ) {
      blocked.current = true;
      setProblem("conflict");
      return;
    }
    const { steps } = value.journal;
    const rest = steps.slice(sent);
    if (!persist(value, { revision: confirmed.revision, steps: rest, cancel })) return;
    value.base = base;
    value.batchLimit = trainingLimit(confirmed);
    value.recovering = undefined;
    scheduleFlush(value);
  }

  function scheduleFlush(value: Flow) {
    if (inFlight.current || (!value.journal.steps.length && !value.journal.cancel)) return;
    if (
      finalReached.current ||
      value.journal.cancel ||
      value.journal.steps.length >= trainingBatchSize
    ) {
      void flush();
    } else if (!timer.current) {
      timer.current = setTimeout(() => void flush(), batchDelayMs);
    }
  }

  function adopt(view: OnlineView | null) {
    if (!current() || !owner || !view || inFlight.current || blocked.current) return;
    const previous = flow.current;
    if (
      previous?.id === view.id &&
      (previous.journal.revision === view.revision ||
        previous.journal.steps.length ||
        previous.journal.sent ||
        previous.journal.cancel)
    )
      return;
    try {
      const stored = readTrainingJournal(owner, view.id) ?? { revision: view.revision, steps: [] };
      const batchLimit = trainingLimit(view);
      const journal = resumeTrainingJournal(stored, view.revision, batchLimit);
      if (!journal) {
        // Leave the original journal intact for a backend that can verify its receipt.
        blocked.current = true;
        setProblem("receipt");
        return;
      }
      if (problem === "receipt") setProblem(undefined);
      const replay = journal.sent?.training?.length ?? (journal.sent ? 1 : 0);
      const recovering = journal.sent && view.revision === journal.revision + replay;
      const snapshot = view.dailyFinalSnapshot ?? view.training;
      if (!snapshot) {
        if (recovering) {
          flow.current = { id: view.id, journal, batchLimit, recovering: true };
          finalReached.current = true;
          setAwaitingFinal(true);
          void flush();
        }
        return;
      }
      const base = openTraining(snapshot);
      const seed = applyTrainingSteps(
        base,
        recovering ? journal.steps.slice(replay) : journal.steps,
      );
      flow.current = {
        id: view.id,
        base,
        dailyFinal: snapshot.dailyFinal,
        journal,
        batchLimit,
        ...(recovering && { recovering: true as const }),
      };
      if ((journal.revision !== view.revision && !recovering) || !seed) {
        present(base);
        blocked.current = true;
        setProblem("conflict");
        return;
      }
      firstPick.current = undefined;
      present(seed.visible);
      finalReached.current = !isLessonPhase(seed.state.phase, seed.state.dailyFinal);
      setAwaitingFinal(finalReached.current);
      setCancelling(Boolean(journal.cancel));
      void flush();
    } catch {
      setProblem("storage");
    }
  }

  const onView = useEffectEvent(adopt);
  const retryOnline = useEffectEvent(() => {
    void flush();
  });
  useEffect(() => {
    if (lease.status === "ready") onView(online.view);
  }, [online.view, lease.status]);
  useEffect(() => {
    active.current = true;
    window.addEventListener("online", retryOnline);
    return () => {
      active.current = false;
      clearTimeout(timer.current);
      window.removeEventListener("online", retryOnline);
    };
  }, []);

  function act(step: TrainingAction, rendered?: GameSession) {
    const value = flow.current;
    const shown = display.current;
    if (
      !current() ||
      !value ||
      !shown ||
      (rendered !== undefined && shown !== rendered) ||
      blocked.current ||
      value.journal.cancel ||
      finalReached.current
    )
      return;
    if (value.journal.steps.length >= maxTrainingPending) {
      setProblem("network");
      return;
    }
    // On resume, the projected revision already includes the sent prefix. Keep accepting
    // local steps while its receipt is recovered. Flush still holds a single command in flight.
    const next = applyTrainingSteps(shown, [step]);
    if (!next || !persist(value, { ...value.journal, steps: [...value.journal.steps, step] }))
      return;
    firstPick.current = undefined;
    present(next.visible);
    const final = !isLessonPhase(next.state.phase, next.state.dailyFinal);
    finalReached.current = final;
    setAwaitingFinal(final);
    scheduleFlush(value);
  }

  function match(side: "left" | "right", id: string) {
    const shown = display.current;
    const board = shown?.matching;
    if (
      !shown ||
      !board ||
      blocked.current ||
      cancelling ||
      !board[side].includes(id) ||
      board.matched.includes(id) ||
      board.feedback?.correct === false
    )
      return;
    const first = firstPick.current;
    if (first && first.side !== side) {
      const left = board.left.indexOf(side === "left" ? id : first.id);
      const right = board.right.indexOf(side === "right" ? id : first.id);
      return act({ kind: "pair", left, right });
    }
    firstPick.current = { side, id };
    setSession({
      ...shown,
      matching: {
        ...board,
        selectedLeft: side === "left" ? id : null,
        selectedRight: side === "right" ? id : null,
      },
    });
  }

  function cancel() {
    const value = flow.current;
    if (!value || blocked.current || !persist(value, { ...value.journal, cancel: true })) return;
    setCancelling(true);
    void flush();
  }

  async function retry() {
    if (problem === "receipt") {
      flow.current = undefined;
      blocked.current = false;
      await online.refresh();
      return;
    }
    if (!blocked.current) return flush();
    const value = flow.current;
    if (!owner || !value) return;
    try {
      archiveTrainingJournal(owner, value.id);
      flow.current = undefined;
      blocked.current = false;
      setProblem(undefined);
      finalReached.current = false;
      setAwaitingFinal(false);
      setCancelling(false);
      present(undefined);
      await online.refresh();
    } catch {
      setProblem("storage");
    }
  }

  return { session, problem, awaitingFinal, cancelling, act, match, flush, cancel, retry, lease };
}
