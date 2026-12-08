import { type LexiconPreview, lexiconPreview } from "@yds-atlas/shared";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiRequest } from "@/shared/api/api-client";
import {
  type LessonContextLookup,
  lookupOpenTurkishDictionary,
  type OpenTurkishDictionary,
} from "./open-turkish-dictionary";
import { normalizeTooltipWord, type splitSentenceWords } from "./sentence-tooltip";

type LookupState = "idle" | "loading" | "ready" | "error" | "unavailable" | "denied";
function failure(error: unknown): LookupState {
  if (error instanceof ApiError) {
    if ([401, 403, 409].includes(error.status)) return "denied";
    if (error.status === 404) return "unavailable";
  }
  return "error";
}

export function useSentenceLookup(
  parts: ReturnType<typeof splitSentenceWords>,
  owner: string | null,
  enabled: boolean,
  open: boolean,
) {
  const [record, setRecord] = useState<{
    owner: string;
    parts: typeof parts;
    attempt: number;
    status: LookupState;
    rows: LexiconPreview[];
  }>();
  const [attempt, setAttempt] = useState(0);
  const fetchedAt = useRef(0);
  const [requested, request] = useState(false);
  useEffect(() => {
    if (!requested || !enabled || !owner) return;
    const abort = new AbortController();
    const save = (status: LookupState, rows: LexiconPreview[] = []) =>
      setRecord({ owner, parts, attempt, status, rows });
    const terms = [
      ...new Set(
        parts
          .filter((p) => p.kind === "word")
          .map((p) => normalizeTooltipWord(p.text))
          .filter((w) => w.length <= 120 && /^[a-z]+(?:[' -][a-z]+)*$/.test(w)),
      ),
    ];
    terms.sort();
    async function load() {
      save("loading");
      const rows: LexiconPreview[] = [];
      for (let i = 0; i < terms.length; i += 96) {
        const params = new URLSearchParams(terms.slice(i, i + 96).map((w) => ["word", w]));
        const payload = await apiRequest(
          "/api/lexicon/preview?" + params,
          { signal: abort.signal, cache: attempt ? "reload" : "no-store" },
          owner,
        );
        rows.push(...lexiconPreview.array().parse(payload));
      }
      if (!abort.signal.aborted) {
        fetchedAt.current = Date.now();
        save("ready", rows);
      }
    }
    void load().catch((error: unknown) => {
      if (!abort.signal.aborted) save(failure(error));
    });
    const refresh = () => setAttempt((v) => v + 1);
    window.addEventListener("focus", refresh);
    const channel =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel("atlas-lexicon-revisions")
        : null;
    if (channel) channel.onmessage = refresh;
    return () => {
      channel?.close();
      abort.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [requested, enabled, owner, parts, attempt]);
  // A render can occur before the old request's effect cleans up.
  const current =
    enabled &&
    owner &&
    record?.owner === owner &&
    record.parts === parts &&
    record.attempt === attempt
      ? record
      : undefined;
  const status = current?.status ?? (requested && enabled && owner ? "loading" : "idle");
  useEffect(() => {
    if (!open || !enabled || !owner || status !== "ready") return;
    const timer = window.setTimeout(() => setAttempt((v) => v + 1), 60_000);
    return () => window.clearTimeout(timer);
  }, [open, enabled, owner, status]);
  return { rows: current?.rows ?? [], status, setAttempt, request, fetchedAt };
}

export function useOpenSentenceLookup(
  terms: readonly string[],
  owner: string | null,
  attempt: number,
  lessonLookup?: LessonContextLookup,
) {
  const signature = terms.join("|");
  const key = JSON.stringify([owner, signature, attempt]);
  const [record, setRecord] = useState<{
    signature: string;
    status: LookupState;
    result?: OpenTurkishDictionary;
  }>();
  useEffect(() => {
    if (!owner || !signature) return;
    const user = owner;
    const abort = new AbortController();
    async function lookup() {
      let latest: OpenTurkishDictionary | undefined;
      // Two adjacent pairs may be valid syntax. Only the provider's exact match is used.
      for (const word of signature.split("|")) {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]);
        const response = await (lessonLookup
          ? lessonLookup(word, signal)
          : lookupOpenTurkishDictionary(word, user, signal));
        if (response.word !== word) throw new Error("Unexpected dictionary entry.");
        latest = response;
        if (response.status !== "missing") break;
      }
      if (!abort.signal.aborted) setRecord({ signature: key, status: "ready", result: latest });
    }
    void lookup().catch((error: unknown) => {
      if (!abort.signal.aborted) setRecord({ signature: key, status: failure(error) });
    });
    return () => abort.abort();
  }, [signature, owner, key, lessonLookup]);
  return owner && signature
    ? record?.signature === key
      ? record
      : { status: "loading" as const, result: undefined }
    : undefined;
}
