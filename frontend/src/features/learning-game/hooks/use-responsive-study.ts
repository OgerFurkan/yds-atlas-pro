import type { OnlineAction, OnlineView, WordEntry } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { getStorageScope } from "@/shared/lib/storage-scope";
import {
  previewStudyAnswer,
  projectStudyNext,
  type StudyProjection,
  type StudyStep,
  sameStudyFrame,
} from "../model/responsive-study";
import type { useOnlineAssessment } from "./use-online-assessment";

type Queued = { base: OnlineView; step: StudyStep; after?: OnlineView };

const limit = 12;
const batchSize = 6;
const unsentKey = "atlas-study-unsent-v1/";
function recordUnsent(owner: string | undefined, session: string | undefined) {
  if (!owner) return;
  try {
    if (session) sessionStorage.setItem(unsentKey + owner, session);
    else sessionStorage.removeItem(unsentKey + owner);
  } catch {
    // A locked browser store still resumes confirmed progress from the account.
  }
}
function hasUnsent(owner: string, session: string) {
  try {
    return sessionStorage.getItem(unsentKey + owner) === session;
  } catch {
    return false;
  }
}

export function useResponsiveStudy(
  online: ReturnType<typeof useOnlineAssessment>,
  owner: string | undefined,
  words: readonly WordEntry[],
) {
  const queue = useRef<Queued[]>([]);
  const projected = useRef<StudyProjection | undefined>(undefined);
  const [presentation, setPresentation] = useState<StudyProjection>();
  const [reconciled, setReconciled] = useState(false);
  const inFlight = useRef(false);
  const boundary = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const enabled = useRef(true);
  const resumed = useRef<string | undefined>(undefined);
  useEffect(() => {
    const session = online.view?.id;
    if (!owner || !session || resumed.current === session) return;
    resumed.current = session;
    if (hasUnsent(owner, session)) {
      recordUnsent(owner, undefined);
      setReconciled(true);
    }
  }, [owner, online.view?.id]);

  useEffect(() => {
    enabled.current = true;
    return () => {
      enabled.current = false;
      clearTimeout(timer.current);
      queue.current = [];
      projected.current = undefined;
      boundary.current = false;
    };
  }, []);

  function show(value?: StudyProjection) {
    projected.current = value;
    setPresentation(value);
  }

  async function drain() {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!enabled.current || owner !== getStorageScope() || inFlight.current) return;
    const batch = queue.current.splice(0, batchSize);
    const first = batch[0];
    if (!first) return;
    const last = batch[batch.length - 1];
    recordUnsent(owner, first.base.id);
    inFlight.current = true;
    const confirmed = await online.sendStudy(
      first.base,
      batch.map(({ step }) => step),
    );
    inFlight.current = false;
    if (!enabled.current || owner !== getStorageScope()) return;

    const hasConflict = Boolean(confirmed && last.after && !sameStudyFrame(last.after, confirmed));
    if (!confirmed || hasConflict) {
      if (queue.current.length || hasConflict) setReconciled(true);
      queue.current = [];
      recordUnsent(owner, undefined);
      boundary.current = false;
    }
    if (!queue.current.length) {
      recordUnsent(owner, undefined);
      boundary.current = false;
      show();
    } else void drain();
  }

  const view = presentation?.view ?? online.view;
  const safeView = view?.status === "active" && !view.phase.startsWith("final-");
  const allowLocal = Boolean(safeView && view?.studyKey && !online.error);
  const waiting = Boolean(presentation && (boundary.current || view?.phase === "matching"));
  const busy = waiting || (!allowLocal && online.busy);

  function act(action: OnlineAction) {
    const current = projected.current?.view ?? online.view;
    if (action.kind === "cancel") {
      clearTimeout(timer.current);
      queue.current = [];
      recordUnsent(owner, undefined);
      boundary.current = false;
      show();
      void online.act(action);
      return;
    }
    if (!current || owner !== getStorageScope() || online.error || boundary.current) return;
    if (
      current.status !== "active" ||
      !current.studyKey ||
      current.phase.startsWith("final-") ||
      (action.kind !== "next" && action.kind !== "choose")
    ) {
      if (!projected.current) void online.act(action);
      return;
    }
    if (queue.current.length >= limit || (online.busy && !inFlight.current)) return;
    const answer =
      action.kind === "choose" ? previewStudyAnswer(current, action.token, words) : undefined;
    const next =
      action.kind === "next"
        ? projectStudyNext(current, projected.current?.continuation)
        : undefined;
    if (action.kind === "choose" && (!answer || current.feedback !== undefined)) {
      if (!projected.current) void online.act(action);
      return;
    }
    if (action.kind === "next" && !current.next) return;
    const after = answer?.view ?? next;
    queue.current.push({ base: current, step: { key: current.studyKey, action }, after });
    recordUnsent(owner, current.id);
    setReconciled(false);
    boundary.current = !after;
    show(answer ?? { view: after ?? current });
    if (boundary.current || queue.current.length >= batchSize) void drain();
    else if (!timer.current && !inFlight.current)
      timer.current = setTimeout(() => void drain(), 450);
  }

  return {
    view,
    busy,
    projected: Boolean(presentation),
    reconciled,
    act,
    flush: drain,
  };
}
