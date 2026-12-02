import type { ServerConfig } from "../../config/env";

export type Readiness = { database: boolean; auth: boolean };

type ProbeResult =
  | { outcome: "ok" | "not_configured" | "rejected" | "failed" | "deadline" }
  | { outcome: "http_error"; status: number };

const deadlineResult = { outcome: "deadline" } as const;
const unavailable: Readiness = { database: false, auth: false };

async function readAuth(config: ServerConfig, signal: AbortSignal): Promise<ProbeResult> {
  if (!config.SUPABASE_URL || !config.SUPABASE_PUBLISHABLE_KEY)
    return { outcome: "not_configured" };

  const response = await fetch(new URL("/auth/v1/health", config.SUPABASE_URL), {
    headers: { apikey: config.SUPABASE_PUBLISHABLE_KEY },
    signal,
    redirect: "error",
  });
  await response.body?.cancel();
  return response.ok ? { outcome: "ok" } : { outcome: "http_error", status: response.status };
}

async function runProbe(operation: () => Promise<ProbeResult>): Promise<ProbeResult> {
  try {
    return await operation();
  } catch {
    return { outcome: "failed" };
  }
}

export function createReadiness(
  config: ServerConfig,
  database: (() => Promise<boolean>) | undefined,
  probe?: () => Promise<Readiness>,
) {
  let cached: { until: number; checks: Readiness } | undefined;
  let pending: Promise<Readiness> | undefined;
  let lastFailure: string | undefined;

  return function readiness() {
    if (cached && cached.until > Date.now()) return Promise.resolve(cached.checks);
    if (pending) return pending;

    const controller = new AbortController();
    let db: ProbeResult = deadlineResult;
    let auth: ProbeResult = deadlineResult;
    let timer: ReturnType<typeof setTimeout>;
    const started = performance.now();

    const check = async (): Promise<Readiness> => {
      if (probe) return probe();
      await Promise.all([
        runProbe(async () =>
          database
            ? { outcome: (await database()) === true ? "ok" : "rejected" }
            : { outcome: "not_configured" },
        ).then((result) => {
          db = result;
        }),
        runProbe(() => readAuth(config, controller.signal)).then((result) => {
          auth = result;
        }),
      ]);
      return { database: db.outcome === "ok", auth: auth.outcome === "ok" };
    };

    const deadline = new Promise<Readiness>((resolve) => {
      timer = setTimeout(() => {
        resolve(unavailable);
        controller.abort();
      }, 2800);
    });

    pending = Promise.race([Promise.resolve().then(check), deadline])
      .catch(() => unavailable)
      .then((checks) => {
        if (!probe) {
          if (!checks.database || !checks.auth) {
            // Provider response bodies and exception text can contain credentials.
            const signature = JSON.stringify({ database: db, auth });
            if (signature !== lastFailure) {
              console.warn(
                JSON.stringify({
                  event: "readiness_probe_failed",
                  database: db,
                  auth,
                  elapsedMs: Math.round(performance.now() - started),
                }),
              );
              lastFailure = signature;
            }
          } else {
            lastFailure = undefined;
          }
        }
        cached = { checks, until: Date.now() + 5000 };
        return checks;
      })
      .finally(() => {
        clearTimeout(timer);
        pending = undefined;
      });
    return pending;
  };
}
