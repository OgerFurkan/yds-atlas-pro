import { type DashboardSummary, dashboardSummarySchema } from "@yds-atlas/shared";
import { useEffect, useState } from "react";
import { ApiError, accountRequest } from "@/shared/api/api-client";
import { storageKeys } from "@/shared/lib/storage-keys";

type Result = {
  key: string;
  revision: unknown;
  refresh: number;
  summary: DashboardSummary | null;
  error: "offline" | "timeout" | "unavailable" | null;
};

export function useDashboardClock(enabled: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(refresh, 60_000 - (date.getTime() % 60_000));
    };
    const refreshProgress = ({ key }: StorageEvent) => {
      if (
        key === null ||
        key === storageKeys.dailyProgress ||
        key === storageKeys.dailyGoal ||
        key === storageKeys.completedDays ||
        key === storageKeys.goalPerDay
      ) {
        refresh();
      }
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", refreshProgress);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("storage", refreshProgress);
    };
  }, [enabled]);
  return now;
}

export function useDashboardSummary(
  owner: string | null,
  month: string | null,
  revision: unknown,
  day: string,
  refresh: number,
) {
  const key = owner ? JSON.stringify([owner, month, day]) : "";
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const path = `/api/account/dashboard${month ? `?month=${encodeURIComponent(month)}` : ""}`;
    const request = accountRequest(owner);
    void request<unknown>(path, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const summary = dashboardSummarySchema.parse(payload);
        if (summary.owner !== owner || (month && summary.month !== month)) throw new Error();
        setResult({ key, revision, refresh, summary, error: null });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const error = !navigator.onLine
          ? "offline"
          : reason instanceof ApiError && reason.code === "AI_TIMEOUT"
            ? "timeout"
            : "unavailable";
        setResult({ key, revision, refresh, summary: null, error });
      });
    return () => controller.abort();
  }, [key, owner, month, revision, refresh]);
  const current = result?.key === key ? result : null;
  const checked = current?.revision === revision && current?.refresh === refresh;
  return {
    summary: current?.summary ?? null,
    error: checked ? current.error : null,
    pending: Boolean(owner) && !checked,
  };
}
