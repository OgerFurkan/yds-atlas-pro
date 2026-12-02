import { type DashboardSummary, dashboardSummarySchema } from "@yds-atlas/shared";
import { useEffect, useState } from "react";
import { accountRequest } from "@/shared/api/api-client";

type Result = {
  key: string;
  revision: unknown;
  refresh: number;
  summary: DashboardSummary | null;
  error: boolean;
};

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
        setResult({ key, revision, refresh, summary, error: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult({ key, revision, refresh, summary: null, error: true });
      });
    return () => controller.abort();
  }, [key, owner, month, revision, refresh]);
  const current = result?.key === key ? result : null;
  const checked = current?.revision === revision && current?.refresh === refresh;
  return {
    summary: current?.summary ?? null,
    error: checked && current.error,
    pending: Boolean(owner) && !checked,
  };
}
