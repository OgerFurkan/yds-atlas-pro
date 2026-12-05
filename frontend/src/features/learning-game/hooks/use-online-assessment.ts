import type { OnlineAction, OnlineStart, OnlineView, WordEntry } from "@yds-atlas/shared";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ApiError, accountRequest } from "@/shared/api/api-client";
import { readStorage, writeStorage } from "@/shared/lib/storage";
import { getStorageScope } from "@/shared/lib/storage-scope";
import { readOnlineAssessment } from "../api/read-online-assessment";
import {
  boardKey,
  buildMatchingRequest,
  type MatchIntent,
  matchIntent,
  type OnlineRequest,
  pairTokens,
  readMatchReceipt,
  writeMatchReceipt,
} from "../model/online-matching-queue";

export function useOnlineAssessment(
  owner: string | undefined,
  enabled = true,
  refreshOnEntry = false,
) {
  const api = useMemo(() => (owner ? accountRequest(owner) : null), [owner]);
  const root = "/api/learning/online";
  const receiptKey = "atlas-online-assessment-receipt-v1";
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
  const readFailed = useRef(false);
  const lock = useRef(false);
  const alive = useRef(true);
  const current = useCallback(() => alive.current && owner === getStorageScope(), [owner]);
  const refresh = useCallback(async () => {
    if (!api || lock.current || pending.current || refreshing.current) return;
    const controller = new AbortController();
    refreshing.current = controller;
    const canPublish = () => refreshing.current === controller && current();
    try {
      const receipt: unknown = readStorage(receiptKey, null);
      const response = await readOnlineAssessment(api, root, receipt, controller.signal);
      if (canPublish()) {
        readFailed.current = false;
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
        try {
          writeStorage(receiptKey, response?.id ?? null, owner);
        } catch {
          /* Resume remains available on the server. */
        }
        setError("");
      }
    } catch (e) {
      if (canPublish()) {
        readFailed.current = true;
        setChecked(false);
        setError(e instanceof Error ? e.message : "Oturum okunamadı.");
      }
    } finally {
      if (refreshing.current === controller) refreshing.current = null;
    }
  }, [api, current, owner]);
  useEffect(() => {
    alive.current = true;
    const onFocus = () => {
      if (!readFailed.current) void refresh();
    };
    if (enabled && api) {
      void Promise.resolve().then(() => {
        if (alive.current && !readFailed.current) return refresh();
      });
      window.addEventListener("focus", onFocus);
    }
    return () => {
      alive.current = false;
      refreshing.current?.abort();
      refreshing.current = null;
      window.removeEventListener("focus", onFocus);
    };
  }, [api, enabled, refresh]);
  useEffect(() => {
    if (enabled && refreshOnEntry && !readFailed.current) void refresh();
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

  function stopQueuedMatches() {
    if (matchingQueue.current.length) setMatchingNotice(true);
    updateQueue([]);
    cancelAfterMatch.current = false;
    setCancellingMatch(false);
  }

  function sendAction(board: OnlineView, action: OnlineAction, expected?: boolean) {
    return send(buildMatchingRequest(root, board, action, expected));
  }

  function drainMatching(board: OnlineView, retry = false) {
    const [intent, ...remaining] = matchingQueue.current;
    if (!intent || !current() || lock.current || pending.current) return;
    if (board.matchRetryPair && !retry && !intent.retried) return;
    const tokens = pairTokens(board, intent);
    if (board.status !== "active" || (!board.matchPair && !board.matchRetryPair) || !tokens) {
      stopQueuedMatches();
      return;
    }
    updateQueue(remaining);
    void sendAction(board, { kind: "match-pair", ...tokens }, intent.expected);
  }

  async function send(command: OnlineRequest): Promise<void> {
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
      const response = await api<OnlineView>(command.path, { method: "POST", body: command.body });
      if (current()) {
        lastConfirmed.current = response;
        setView(response);
        try {
          writeStorage(
            receiptKey,
            response.status === "cancelled" || response.status === "expired" ? null : response.id,
            owner,
          );
        } catch {
          /* Keep the current response available. */
        }
        setError("");
        pending.current = null;
        if (command.match) {
          confirmed = response;
          if (command.expected !== undefined && response.feedback !== command.expected) {
            setTrainingConflictBoard(boardKey(response));
            updateQueue([]);
            setMatchingNotice(true);
          }
        }
      }
    } catch (e) {
      if (current()) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408) {
          pending.current = null;
          if (command.match) {
            if (e.status === 409) setMatchingNotice(true);
            stopQueuedMatches();
          }
        }
        if (
          command.match &&
          e instanceof ApiError &&
          (e.status === 409 || (e.status === 400 && e.code === "VALIDATION_ERROR"))
        ) {
          // The previous backend rejects this command before writing. Read the
          // active board again and let it advertise the commands it supports.
          refreshAfterRejection = true;
          setChecked(false);
        } else {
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
  }

  const resumeMatchReceipt = useEffectEvent(() => {
    if (!owner || !checked || checkedReceipt.current || !current()) return;
    checkedReceipt.current = true;
    const receipt = readMatchReceipt(owner);
    if (!receipt) return;
    if (receipt.waiting) setMatchingNotice(true);
    if (
      view?.status !== "active" ||
      view.id !== receipt.session ||
      view.revision < receipt.command.revision ||
      view.revision > receipt.command.revision + 1
    ) {
      writeMatchReceipt(owner, null);
      setMatchingNotice(true);
      return;
    }
    // Reuse the exact command when an earlier response could have been lost.
    cancelAfterMatch.current = receipt.cancel;
    setCancellingMatch(receipt.cancel);
    void send({
      path: `${root}/${receipt.session}`,
      body: JSON.stringify(receipt.command),
      action: receipt.command.action,
      match: { session: receipt.session, command: receipt.command },
    });
  });
  useEffect(() => {
    // The initial confirmed view gates one replay per account mount.
    if (view || checked) resumeMatchReceipt();
  }, [checked, view]);
  return {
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
    start(words: WordEntry[], batchSize: 5 | 10, day?: number, dayStudy?: true) {
      const payload: OnlineStart = {
        command: crypto.randomUUID(),
        words: words.map((w) => w.id),
        batchSize,
        day,
        dayStudy,
      };
      return send({ path: root, body: JSON.stringify(payload) });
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
      try {
        writeStorage(receiptKey, null, owner);
      } catch {
        /* The receipt contains only a session ID. */
      }
    },
  };
}
