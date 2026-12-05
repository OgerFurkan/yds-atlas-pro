import type {
  OnlineAction,
  OnlineCommand,
  OnlineStart,
  OnlineView,
  WordEntry,
} from "@yds-atlas/shared";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ApiError, accountRequest } from "@/shared/api/api-client";
import { readStorage } from "@/shared/lib/storage";
import { getStorageScope } from "@/shared/lib/storage-scope";
import {
  abandonsOnlineCommand,
  isOnlineEntryRetryable,
  needsAuthoritativeAssessment,
  onlineAssessmentRoot as root,
} from "../api/online-entry-request";
import { postOnlineCommand } from "../api/post-online-command";
import {
  assessmentReceiptKey,
  readOnlineAssessment,
  storeAssessment,
} from "../api/read-online-assessment";
import {
  boardKey,
  buildMatchingRequest,
  buildStudyRequest,
  type MatchIntent,
  matchIntent,
  matchingBatch,
  type OnlineRequest,
  recoverStudyCommand,
  trainingRequest,
  writeMatchReceipt,
} from "../model/online-matching-queue";

export function useOnlineAssessment(
  owner: string | undefined,
  enabled = true,
  refreshOnEntry = false,
) {
  const api = useMemo(() => (owner ? accountRequest(owner) : null), [owner]);

  const [view, setView] = useState<OnlineView | null>(null);
  const lastConfirmed = useRef<OnlineView | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<OnlineAction>();
  const [pendingMatchOutcome, setPendingMatchOutcome] = useState<boolean>();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [practice, setPractice] = useState(false);
  const [waitingMatches, setWaitingMatches] = useState<MatchIntent[]>([]);
  const [matchingNotice, setMatchingNotice] = useState(false);
  const [trainingConflictBoard, setTrainingConflictBoard] = useState<string>();
  const [cancellingMatch, setCancellingMatch] = useState(false);
  const pending = useRef<OnlineRequest | null>(null);
  const matchingQueue = useRef<MatchIntent[]>([]);
  const cancelAfterMatch = useRef(false);
  const checkedReceipt = useRef(false);
  const refreshing = useRef<AbortController | null>(null);
  const readFailure = useRef<"retryable" | "permanent">(undefined);
  const lock = useRef(false);
  const alive = useRef(true);
  const current = useCallback(() => alive.current && owner === getStorageScope(), [owner]);
  const refresh = useCallback(async () => {
    if (!api || lock.current || pending.current || refreshing.current) return;
    const controller = new AbortController();
    refreshing.current = controller;
    const canPublish = () => refreshing.current === controller && current();
    try {
      const receipt: unknown = readStorage(assessmentReceiptKey, null);
      const response = await readOnlineAssessment(api, root, receipt, controller.signal);
      if (canPublish()) {
        readFailure.current = undefined;
        setChecked(true);
        const last = lastConfirmed.current;
        if (
          matchingQueue.current.length &&
          (last?.id !== response?.id || last?.revision !== response?.revision)
        ) {
          matchingQueue.current = [];
          setWaitingMatches([]);
          setMatchingNotice(true);
          if (owner) writeMatchReceipt(owner, null);
        }
        lastConfirmed.current = response;
        setView(response);
        storeAssessment(response?.id ?? null, owner);
        setError("");
      }
    } catch (e) {
      if (canPublish()) {
        readFailure.current = isOnlineEntryRetryable(e) ? "retryable" : "permanent";
        setChecked(false);
        setError(e instanceof Error ? e.message : "Oturum okunamadı.");
      }
    } finally {
      if (refreshing.current === controller) refreshing.current = null;
    }
  }, [api, current, owner]);
  const recoverEntry = useEffectEvent(() => {
    const command = pending.current;
    if (command?.path === root) void send(command);
    else if (readFailure.current === "retryable") void refresh();
  });
  useEffect(() => {
    alive.current = true;
    const onFocus = () => {
      if (!readFailure.current) void refresh();
    };
    const onOnline = () => recoverEntry();
    if (enabled && api) {
      void Promise.resolve().then(() => {
        if (alive.current && !readFailure.current) return refresh();
      });
      window.addEventListener("focus", onFocus);
      window.addEventListener("online", onOnline);
    }
    return () => {
      alive.current = false;
      refreshing.current?.abort();
      refreshing.current = null;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
    };
  }, [api, enabled, refresh]);
  useEffect(() => {
    if (enabled && refreshOnEntry && !readFailure.current) void refresh();
  }, [enabled, refreshOnEntry, refresh]);
  function storeMatch(paused?: OnlineRequest["match"]) {
    if (!owner) return;
    const match = pending.current?.match ?? paused;
    writeMatchReceipt(
      owner,
      match
        ? { ...match, waiting: matchingQueue.current.length, cancel: cancelAfterMatch.current }
        : null,
    );
  }

  function updateQueue(queue: MatchIntent[]) {
    matchingQueue.current = queue;
    setWaitingMatches(queue);
    storeMatch();
  }

  function stopQueuedMatches(notify = false) {
    if (notify || matchingQueue.current.length) setMatchingNotice(true);
    updateQueue([]);
    cancelAfterMatch.current = false;
    setCancellingMatch(false);
  }

  function sendAction(board: OnlineView, action: OnlineAction, expected?: boolean) {
    return send(buildMatchingRequest(root, board, action, expected));
  }

  function drainMatching(board: OnlineView, retry = false) {
    const [intent] = matchingQueue.current;
    if (!intent || !current() || lock.current || pending.current) return;
    if (board.matchRetryPair && !retry && !intent.retried) return;
    const [first, ...rest] = matchingBatch(board, matchingQueue.current);
    if (board.status !== "active" || (!board.matchPair && !board.matchRetryPair) || !first) {
      stopQueuedMatches();
      return;
    }
    updateQueue(matchingQueue.current.slice(rest.length + 1));
    const action = { kind: "match-pair", left: first.left, right: first.right } as const;
    const pairs = rest.map(({ left, right }) => ({ left, right }));
    void send(
      buildMatchingRequest(
        root,
        board,
        action,
        (rest.at(-1) ?? first).intent.expected,
        pairs.length ? { pairs } : undefined,
      ),
    );
  }

  async function send(command: OnlineRequest, onRejected?: (error: unknown) => void) {
    if (!api || lock.current || (pending.current && pending.current !== command)) return;
    // A passive read cannot block an action or replace its newer authoritative response.
    refreshing.current?.abort();
    refreshing.current = null;
    lock.current = true;
    setBusy(true);
    setPendingAction(command.action);
    setPendingMatchOutcome(command.expected);
    pending.current = command;
    if (command.match) storeMatch();
    let refreshAfterRejection = false;
    let confirmed: OnlineView | undefined;
    try {
      const response = await postOnlineCommand(api, command, current);
      if (current()) {
        lastConfirmed.current = response;
        setView(response);
        storeAssessment(
          response.status === "cancelled" || response.status === "expired" ? null : response.id,
          owner,
        );
        setError("");
        pending.current = null;
        confirmed = response;
        if (command.match) {
          if (command.expected !== undefined && response.feedback !== command.expected) {
            setTrainingConflictBoard(boardKey(response));
            updateQueue([]);
            setMatchingNotice(true);
          }
        }
      }
    } catch (e) {
      if (current()) {
        onRejected?.(e);
        if (abandonsOnlineCommand(e, command.path)) {
          pending.current = null;
          if (command.match) stopQueuedMatches(e instanceof ApiError && e.status === 409);
        }
        if (needsAuthoritativeAssessment(e, command.path, Boolean(command.match))) {
          refreshAfterRejection = true;
          setChecked(false);
        } else if (!onRejected) {
          setError(e instanceof Error ? e.message : "Değerlendirme kaydı doğrulanamadı.");
        }
      }
    } finally {
      lock.current = false;
      if (current()) {
        setBusy(false);
        setPendingAction(undefined);
        setPendingMatchOutcome(undefined);
        if (refreshAfterRejection) {
          await refresh();
        } else if (confirmed && cancelAfterMatch.current) {
          cancelAfterMatch.current = false;
          if (confirmed.status === "active") await sendAction(confirmed, { kind: "cancel" });
          else stopQueuedMatches();
        } else if (confirmed) {
          if (command.action?.kind === "cancel") setCancellingMatch(false);
          storeMatch(
            confirmed.matchRetryPair && matchingQueue.current.length ? command.match : undefined,
          );
          drainMatching(confirmed);
        }
      }
    }
    return confirmed;
  }

  const resumeMatchReceipt = useEffectEvent(() => {
    if (!owner || !checked || checkedReceipt.current || !current()) return;
    checkedReceipt.current = true;
    const recovery = recoverStudyCommand(root, owner, view);
    if (recovery?.needsReview) setMatchingNotice(true);
    if (!recovery?.request) return;
    cancelAfterMatch.current = recovery.cancel;
    setCancellingMatch(recovery.cancel);
    void send(recovery.request);
  });
  useEffect(() => {
    // The initial confirmed view gates one replay per account mount.
    if (view || checked) resumeMatchReceipt();
  }, [checked, view]);
  return {
    sendTraining(session: string, command: OnlineCommand, onRejected: (error: unknown) => void) {
      return send(trainingRequest(root, session, command, pending.current), onRejected);
    },
    sendStudy(board: OnlineView, study: NonNullable<OnlineCommand["study"]>) {
      const request = buildStudyRequest(root, lastConfirmed.current, board, study);
      if (request) return send(request);
    },
    view,
    checked,
    busy: busy || Boolean(owner && enabled && !checked && !error),
    error,
    pendingAction,
    pendingMatchOutcome,
    waitingMatches,
    matchingNotice,
    trainingConflictBoard,
    cancellingMatch,
    practice,
    setPractice,
    refresh,
    retry() {
      const p = pending.current;
      return p ? send(p) : refresh();
    },
    async start(words: WordEntry[], batchSize: 5 | 10, day?: number, dayStudy?: true) {
      const payload: OnlineStart = {
        command: crypto.randomUUID(),
        words: words.map((w) => w.id),
        batchSize,
        day,
        ...(dayStudy ? { dayStudy } : { personalStudy: true }),
      };
      await send({ path: root, body: JSON.stringify(payload) });
    },
    act(action: OnlineAction) {
      if (!view) return;
      if (action.kind === "cancel") {
        updateQueue([]);
        if (lock.current && pending.current?.match) {
          cancelAfterMatch.current = true;
          setCancellingMatch(true);
          storeMatch();
          return;
        }
      }
      return sendAction(view, action);
    },
    queueMatch(left: string, right: string, retry: boolean, expected?: boolean) {
      if (!view || !current() || cancellingMatch || cancelAfterMatch.current) return false;
      if (!view.matchPair && !(retry && view.matchRetryPair)) return false;
      const intent = matchIntent(view, left, right);
      const sent = pending.current?.action;
      if (
        !intent ||
        matchingQueue.current.length >= 10 ||
        (sent?.kind === "match-pair" &&
          !(retry && pending.current?.expected === false) &&
          (sent.left === left || sent.right === right)) ||
        matchingQueue.current.some(
          (pair) =>
            !(retry && pair.expected === false) &&
            (pair.left === intent.left || pair.right === intent.right),
        )
      )
        return false;
      setMatchingNotice(false);
      updateQueue([...matchingQueue.current, { ...intent, expected, retried: retry }]);
      drainMatching(view, retry);
      return true;
    },
    retryMatching() {
      if (!view?.matchRetryPair || !matchingQueue.current.length) return false;
      drainMatching(view, true);
      return true;
    },
    forget() {
      stopQueuedMatches();
      lastConfirmed.current = null;
      setView(null);
      storeAssessment(null, owner);
    },
  };
}
