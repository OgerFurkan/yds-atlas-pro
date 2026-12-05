import {
  type GameSession,
  type OnlineView,
  type TrainingAction,
  trainingBatchSize,
} from "@yds-atlas/shared";
import { isTrainingPhase, openTraining } from "@yds-atlas/shared/training-engine";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ApiError } from "@/shared/api/api-client";
import { getStorageScope } from "@/shared/lib/storage-scope";
import {
  applyTrainingSteps,
  archiveTrainingJournal,
  maxTrainingPending,
  prepareTrainingCommand,
  readTrainingJournal,
  type TrainingJournal,
  writeTrainingJournal,
} from "../model/training-journal";
import type { useOnlineAssessment } from "./use-online-assessment";

type Flow = {
  id: string;
  base?: GameSession;
  journal: TrainingJournal;
  recovering?: true;
};
type Problem = "network" | "conflict" | "storage";

export function useTrainingFlow(online: ReturnType<typeof useOnlineAssessment>, owner?: string) {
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

  const current = () => active.current && owner !== undefined && owner === getStorageScope();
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
    const command = prepareTrainingCommand(journal);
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
        setProblem("conflict");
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
      !isTrainingPhase(confirmed.phase)
    ) {
      if (persist(value, { revision: confirmed.revision, steps: [], cancel })) void flush();
      return;
    }
    if (confirmed.status !== "active" || !isTrainingPhase(confirmed.phase)) {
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
    value.recovering = undefined;
    if (rest.length || cancel) void flush();
  }

  function adopt(view: OnlineView | null) {
    if (!owner || !view || inFlight.current || blocked.current) return;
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
      const journal = readTrainingJournal(owner, view.id) ?? { revision: view.revision, steps: [] };
      const replay = journal.sent?.training?.length ?? (journal.sent ? 1 : 0);
      const recovering = journal.sent && view.revision === journal.revision + replay;
      if (!view.training) {
        if (recovering) {
          flow.current = { id: view.id, journal, recovering: true };
          finalReached.current = true;
          setAwaitingFinal(true);
          void flush();
        }
        return;
      }
      const base = openTraining(view.training);
      const seed = applyTrainingSteps(
        base,
        recovering ? journal.steps.slice(replay) : journal.steps,
      );
      flow.current = {
        id: view.id,
        base,
        journal,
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
      finalReached.current = !isTrainingPhase(seed.state.phase);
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
    onView(online.view);
  }, [online.view]);
  useEffect(() => {
    active.current = true;
    window.addEventListener("online", retryOnline);
    return () => {
      active.current = false;
      clearTimeout(timer.current);
      window.removeEventListener("online", retryOnline);
    };
  }, []);

  function act(step: TrainingAction) {
    const value = flow.current;
    const shown = display.current;
    if (
      !current() ||
      !value ||
      !shown ||
      blocked.current ||
      value.journal.cancel ||
      value.recovering ||
      finalReached.current
    )
      return;
    if (value.journal.steps.length >= maxTrainingPending) {
      setProblem("network");
      return;
    }
    const next = applyTrainingSteps(shown, [step]);
    if (!next || !persist(value, { ...value.journal, steps: [...value.journal.steps, step] }))
      return;
    firstPick.current = undefined;
    present(next.visible);
    const final = !isTrainingPhase(next.state.phase);
    finalReached.current = final;
    setAwaitingFinal(final);
    if (final || value.journal.steps.length >= trainingBatchSize) void flush();
    else if (!timer.current && !inFlight.current)
      timer.current = setTimeout(() => void flush(), 220);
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

  return { session, problem, awaitingFinal, cancelling, act, match, flush, cancel, retry };
}
