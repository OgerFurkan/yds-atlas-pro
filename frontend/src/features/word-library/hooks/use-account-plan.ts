import {
  type AccountPlan,
  accountPlanSchema,
  type DayRemovalCommand,
  type PrivatePlan,
  privatePlanSchema,
  type WordEntry,
  type WordInput,
} from "@yds-atlas/shared";
import { enrichWordInput } from "@yds-atlas/shared/starter-vocabulary";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, accountRequest } from "@/shared/api/api-client";
import { readStoredText, writeRawStorage } from "@/shared/lib/storage";
import { getStorageScope } from "@/shared/lib/storage-scope";
import type { DailyWordGroupsRepository } from "../api/daily-word-groups-repository";
import { previewDayRemoval, submitDayRemoval } from "../api/day-removal-api";
import { updatePlanCommand } from "../api/plan-command-storage";
import {
  devicePlan,
  documentOf,
  fingerprint,
  persistedStudyDay,
  preservesDevicePlan,
  preview,
  projectAccountPlan,
  projectDevicePlan,
} from "../model/account-plan-projection";
import { buildDailyPlan } from "../model/daily-groups";

type PlanCommand = {
  owner: string;
  revision: number;
  command: string;
  plan: PrivatePlan;
  day?: number;
  createOnly?: boolean;
  words?: WordInput[];
};
const acceptanceKey = "atlas-plan-device-choice-v1";
export function useAccountPlan(
  owner: string | null,
  words: WordEntry[],
  verify: (w: WordEntry[]) => boolean,
  enabled: boolean,
) {
  const api = useMemo(() => (owner ? accountRequest(owner) : null), [owner]);
  const [state, setState] = useState<AccountPlan | null>(null);
  const [legacy, setLegacy] = useState<PrivatePlan | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [fault, setFault] = useState("");
  const [choiceError, setChoiceError] = useState("");
  const inFlightRead = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const observe = useCallback((next: AccountPlan) => {
    setState((previous) => {
      if (previous?.owner !== next.owner) return next;
      if (previous.revision > next.revision) return previous;
      return next;
    });
  }, []);
  const load = useCallback(() => {
    inFlightRead.current?.abort();
    if (!api || !enabled || !verify(words)) return;
    const abort = new AbortController();
    inFlightRead.current = abort;
    void (async () => {
      const remote = accountPlanSchema.parse(
        await api("/api/account/plan", { signal: abort.signal }),
      );
      if (abort.signal.aborted || remote.owner !== owner || !verify(words)) return;
      const doc = devicePlan();
      const acceptedHash = doc ? await fingerprint(doc) : null;
      if (abort.signal.aborted || getStorageScope() !== remote.owner || !verify(words)) return;
      setAccepted(!!acceptedHash && readStoredText(acceptanceKey, remote.owner) === acceptedHash);
      const receipt = await updatePlanCommand(remote.owner);
      if (abort.signal.aborted || getStorageScope() !== remote.owner || !verify(words)) return;
      setPending(receipt);
      setLegacy(doc);
      observe(remote);
      setFault("");
    })().catch((e) => {
      if (!abort.signal.aborted) setFault(e instanceof Error ? e.message : "Plan okunamadı.");
    });
  }, [api, owner, enabled, words, verify, observe]);
  useEffect(() => {
    load();
    return () => inFlightRead.current?.abort();
  }, [load]);
  const refresh = useCallback(() => {
    setState(null);
    setFault("");
    load();
  }, [load]);
  const localChoice = !!legacy && !accepted && !preservesDevicePlan(state?.plan, legacy);
  const { orphanIds, deviceProjection } = useMemo(
    () => projectDevicePlan(legacy, words),
    [legacy, words],
  );
  const base = useMemo(() => {
    const plan = state?.plan ?? deviceProjection ?? { size: 20, groups: [], exclusions: [] };
    return owner && enabled && verify(words) ? projectAccountPlan(plan, words) : plan;
  }, [state, deviceProjection, words, verify, enabled, owner]);
  const plan = useMemo(() => buildDailyPlan(words, base.size, base.groups), [words, base]);
  function canInitialize() {
    return !orphanIds.length && JSON.stringify(devicePlan()) === JSON.stringify(legacy);
  }
  function guard() {
    if (!api || !owner || !state || !enabled || getStorageScope() !== owner || !verify(words))
      throw new Error("Kütüphane veya hesap değişti. Yeniden yükle.");
    return { api, state };
  }
  async function acknowledge(doc: PrivatePlan | null) {
    if (doc && owner) {
      const hash = await fingerprint(doc);
      if (getStorageScope() !== owner || JSON.stringify(devicePlan()) !== JSON.stringify(doc))
        throw new Error("Cihazdaki plan değişti. Güncel kaydı yeniden yükle.");
      writeRawStorage(acceptanceKey, hash, owner);
    }
    setAccepted(true);
  }
  async function send(cmd: PlanCommand | DayRemovalCommand, replay = false) {
    const { api, state } = guard();
    if (cmd.owner !== state.owner) throw new Error("Planın sahibi değişti.");
    const raw = JSON.stringify(cmd);
    if (sending.current) throw new Error("Plan isteği sürüyor.");
    sending.current = true;
    setBusy(true);
    try {
      await updatePlanCommand(cmd.owner, { expected: replay ? raw : null, next: raw });
      guard();
      setPending(raw);
      if ("kind" in cmd) {
        const data = await submitDayRemoval(api, cmd);
        await updatePlanCommand(cmd.owner, { expected: raw, next: null });
        setPending(null);
        observe({ owner: data.owner, revision: data.revision, plan: data.plan });
        setFault("");
        return { added: 0, duplicates: 0, accountPlan: null };
      }
      const importing = cmd.day !== undefined;
      const data = await api<{ added: number; duplicates: number }>(
        importing ? "/api/account/plan/import" : "/api/account/plan",
        { method: importing ? "POST" : "PUT", body: raw },
      );
      const next = accountPlanSchema.parse(data);
      if (
        next.owner !== cmd.owner ||
        next.revision !== cmd.revision + 1 ||
        !next.plan ||
        (!importing &&
          JSON.stringify(next.plan) !== JSON.stringify(privatePlanSchema.parse(cmd.plan))) ||
        (importing &&
          (!Number.isInteger(data.added) ||
            !Number.isInteger(data.duplicates) ||
            data.added + data.duplicates !== cmd.words?.length))
      )
        throw new Error("Sunucu planı doğrulanamadı.");
      await updatePlanCommand(cmd.owner, { expected: raw, next: null });
      setPending(null);
      observe(next);
      if (!importing && legacy && JSON.stringify(cmd.plan) === JSON.stringify(deviceProjection))
        await acknowledge(legacy);
      setFault("");
      return { added: data.added, duplicates: data.duplicates, accountPlan: next };
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.code === "PLAN_CONFLICT" ||
          ("kind" in cmd &&
            (error.code === "DAY_REMOVAL_CONFLICT" ||
              error.code === "DAY_REMOVAL_ACTIVE" ||
              error.code === "INVALID_DAY_REMOVAL")))
      ) {
        await updatePlanCommand(cmd.owner, { expected: raw, next: null });
        setPending(null);
        if (error.code === "DAY_REMOVAL_CONFLICT" || error.code === "PLAN_CONFLICT") load();
      }
      throw error;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  async function submit(doc: PrivatePlan, expected = guard().state) {
    const result = await send({
      owner: expected.owner,
      revision: expected.revision,
      command: crypto.randomUUID(),
      plan: doc,
    });
    return result.accountPlan;
  }
  async function ensureStudyDay(day: number, ids: readonly string[], signal: AbortSignal) {
    const { api, state: current } = guard();
    const latest = accountPlanSchema.parse(await api("/api/account/plan", { signal }));
    signal.throwIfAborted();
    if (latest.owner !== current.owner || latest.revision < current.revision)
      throw new Error("Sunucu planı doğrulanamadı.");
    guard();
    observe(latest);
    const includesSelection = (plan: PrivatePlan | null) => {
      const assigned = new Set(plan?.groups.find((group) => group.day === day)?.words);
      return ids.length > 0 && ids.every((id) => assigned.has(id));
    };
    if (includesSelection(latest.plan)) return "ready";

    const device = devicePlan();
    const deviceChanged = JSON.stringify(device) !== JSON.stringify(legacy);
    if (deviceChanged) {
      load();
      return "changed";
    }
    if (
      (!latest.plan && orphanIds.length) ||
      (latest.plan && device && !accepted && !preservesDevicePlan(latest.plan, device))
    )
      return "review";

    const projection = projectAccountPlan(
      latest.plan ?? deviceProjection ?? { size: 20, groups: [], exclusions: [] },
      words,
    );
    if (!includesSelection(projection)) return "changed";
    const doc = latest.plan ? persistedStudyDay(latest.plan, projection, day) : projection;
    signal.throwIfAborted();
    await submit(doc, latest);
    signal.throwIfAborted();
    guard();
    return "ready";
  }
  async function change<T>(fn: (repo: DailyWordGroupsRepository) => T, size?: number) {
    guard();
    if (!state?.plan && !canInitialize()) throw new Error("Cihazdaki planı incele.");
    const repo = preview(base);
    const result = fn(repo);
    const doc = documentOf(repo);
    if (size !== undefined) doc.size = size;
    try {
      await submit(doc);
    } catch (e) {
      setFault(e instanceof Error ? e.message : "Plan kaydı doğrulanamadı.");
      throw e;
    }
    return result;
  }
  async function importDay(inputs: WordInput[], day: number, createOnly = false) {
    const { state: current } = guard();
    try {
      if (!current.plan && !canInitialize()) throw new Error("Cihazdaki planı incele.");
      const state = current.plan ? current : await submit(base, current);
      if (!state?.plan) throw new Error("Hesap planı doğrulanamadı.");
      return await send({
        owner: state.owner,
        revision: state.revision,
        command: crypto.randomUUID(),
        plan: state.plan,
        day,
        words: inputs.map(enrichWordInput),
        createOnly,
      });
    } catch (e) {
      setFault(e instanceof Error ? e.message : "Gün ataması doğrulanamadı.");
      throw e;
    }
  }
  return {
    plan,
    groupSize: base.size,
    error: fault,
    loading: !!owner && !state && !fault,
    refresh,
    pending,
    busy,
    replay: async () => {
      try {
        if (!pending) return false;
        await send(JSON.parse(pending), true);
        return true;
      } catch (e) {
        setFault(e instanceof Error ? e.message : "İşlem doğrulanamadı.");
        return false;
      }
    },
    abandon: async () => {
      if (sending.current || !owner || !pending) return;
      try {
        await updatePlanCommand(owner, { expected: pending, next: null });
        setPending(null);
        refresh();
      } catch (e) {
        setFault(e instanceof Error ? e.message : "İşlem korunuyor.");
      }
    },
    orphanIds,
    choiceError,
    choice: state && (!state.plan || localChoice),
    legacy,
    server: state?.plan,
    chooseServer: async () => {
      setChoiceError("");
      try {
        guard();
        await acknowledge(legacy);
        return true;
      } catch (e) {
        setChoiceError(e instanceof Error ? e.message : "Cihaz seçimi kaydedilemedi.");
        return false;
      }
    },
    chooseLocal: async (expectedRevision: number | undefined, source: PrivatePlan | null) => {
      setChoiceError("");
      try {
        const { state } = guard();
        if (state.revision !== expectedRevision)
          throw new Error("Hesap planı değişti. Karşılaştırmayı yeniden aç.");
        if (JSON.stringify(devicePlan()) !== JSON.stringify(source))
          throw new Error("Cihazdaki plan değişti. Yeniden yükle.");
        await submit(deviceProjection ?? base);
        return true;
      } catch (e) {
        setChoiceError(e instanceof Error ? e.message : "Plan aktarılamadı.");
        return false;
      }
    },
    choiceRevision: state?.revision,
    ensureStudyDay,
    importDay,
    setGroupSize: async (size: number) => {
      try {
        await change(() => true, size);
      } catch (e) {
        setFault(e instanceof Error ? e.message : "Boyut kaydedilemedi.");
      }
    },
    assign: (id: string, day: number) =>
      change((repo) => {
        repo.assignManyToDay([id], day);
        return true;
      }),
    assignMany: (ids: string[], day: number) => change((repo) => repo.assignManyToDay(ids, day)),
    removeFromDay: (id: string, day: number) => change((repo) => repo.excludeWordFromDay(id, day)),
    clearDay: (day: number, expected: string) =>
      change((repo) => {
        if (expected !== String(state?.revision)) throw new Error("Plan değişti.");
        return repo.clearDay(day);
      }),
    getDayRemoval: (day: number) => {
      const removal = preview(base).getDayRemoval(day);
      const available = state?.dayRemovalProtocol === 1 && !!state.plan;
      const stored = state?.plan?.groups.find((group) => group.day === day)?.words ?? [];
      return {
        ...removal,
        planRevision: String(state?.revision),
        available,
        needsSync:
          available &&
          (stored.length !== removal.ids.length || removal.ids.some((id) => !stored.includes(id))),
      };
    },
    syncRemovalDay: async (_day: number, revision: string) => {
      const { state } = guard();
      if (!state.plan || String(state.revision) !== revision) throw new Error("Plan değişti.");
      await submit(base);
    },
    removeDayWords: async (
      day: number,
      revision: string,
      selected: { id: string; name: string; updatedAt: string }[],
    ) => {
      const { api, state } = guard();
      if (state.dayRemovalProtocol !== 1 || revision !== String(state.revision))
        throw new Error("Plan değişti. Silme kapsamını yeniden aç.");
      const confirmed = await previewDayRemoval(api, state, day, selected);
      guard();
      await send(confirmed);
    },
  };
}
