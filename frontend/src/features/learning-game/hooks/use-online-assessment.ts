import type { OnlineAction, OnlineStart, OnlineView, WordEntry } from "@yds-atlas/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, accountRequest } from "@/shared/api/api-client";
import { readStorage, writeStorage } from "@/shared/lib/storage";
import { getStorageScope } from "@/shared/lib/storage-scope";

type OnlineRequest = { path: string; body: string; action?: OnlineAction };

export function useOnlineAssessment(
  owner: string | undefined,
  enabled = true,
  refreshOnEntry = false,
) {
  const api = useMemo(() => (owner ? accountRequest(owner) : null), [owner]);
  const root = "/api/learning/online";
  const receiptKey = "atlas-online-assessment-receipt-v1";
  const [view, setView] = useState<OnlineView | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<OnlineAction>();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [practice, setPractice] = useState(false);
  const pending = useRef<OnlineRequest | null>(null);
  const refreshing = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const current = useCallback(() => alive.current && owner === getStorageScope(), [owner]);
  const refresh = useCallback(async () => {
    if (!api || lock.current || pending.current || refreshing.current) return;
    const controller = new AbortController();
    refreshing.current = controller;
    const options = { signal: controller.signal };
    const canPublish = () => refreshing.current === controller && current();
    try {
      const receipt: unknown = readStorage(receiptKey, null);
      const resume = async () => {
        const { current } = await api<{ current: OnlineView | null }>(root, options);
        if (current) return current;
        if (typeof receipt === "string" && /^[a-f0-9-]{36}$/i.test(receipt)) {
          try {
            const previous = await api<OnlineView>(root + "/" + receipt, options);
            return previous.status === "cancelled" || previous.status === "expired"
              ? null
              : previous;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404) throw error;
          }
        }
        return null;
      };
      const response = await resume();
      if (canPublish()) {
        setChecked(true);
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
        setChecked(false);
        setError(e instanceof Error ? e.message : "Oturum okunamadı.");
      }
    } finally {
      if (refreshing.current === controller) refreshing.current = null;
    }
  }, [api, current, owner]);
  useEffect(() => {
    alive.current = true;
    const onFocus = () => void refresh();
    if (enabled && api) {
      void Promise.resolve().then(() => {
        if (alive.current) return refresh();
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
    if (enabled && refreshOnEntry) void refresh();
  }, [enabled, refreshOnEntry, refresh]);
  async function send(command: OnlineRequest) {
    if (!api || lock.current || (pending.current && pending.current !== command)) return;
    // A passive read cannot block an action or replace its newer authoritative response.
    refreshing.current?.abort();
    refreshing.current = null;
    lock.current = true;
    setBusy(true);
    setPendingAction(command.action);
    pending.current = command;
    let refreshAfterRejection = false;
    try {
      const response = await api<OnlineView>(command.path, { method: "POST", body: command.body });
      if (current()) {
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
      }
    } catch (e) {
      if (current()) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408)
          pending.current = null;
        if (
          command.action?.kind === "match-pair" &&
          e instanceof ApiError &&
          e.status === 400 &&
          e.code === "VALIDATION_ERROR"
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
        if (refreshAfterRejection) await refresh();
      }
    }
  }
  return {
    view,
    checked,
    busy: busy || Boolean(owner && enabled && !checked && !error),
    error,
    pendingAction,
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
      if (view)
        return send({
          path: root + "/" + view.id,
          body: JSON.stringify({ command: crypto.randomUUID(), revision: view.revision, action }),
          action,
        });
    },
    forget() {
      setView(null);
      try {
        writeStorage(receiptKey, null, owner);
      } catch {
        /* The receipt contains only a session ID. */
      }
    },
  };
}
