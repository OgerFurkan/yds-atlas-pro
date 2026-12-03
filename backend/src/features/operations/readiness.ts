import type { ServerConfig } from "../../config/env";

export type Readiness = { database: boolean; auth: boolean };

type ProbeResult =
  | { outcome: "ok" | "not_configured" | "rejected" | "failed" | "deadline" }
  | { outcome: "http_error"; status: number }
  | {
      outcome:
        | "dns"
        | "tls"
        | "network"
        | "connection_timeout"
        | "query_cancelled"
        | "writer_deadline"
        | "authentication"
        | "pool_capacity"
        | "database_error";
      code: string;
    };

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

const safeCodes = {
  ENOTFOUND: "dns",
  EAI_AGAIN: "dns",
  CERT_HAS_EXPIRED: "tls",
  DEPTH_ZERO_SELF_SIGNED_CERT: "tls",
  SELF_SIGNED_CERT_IN_CHAIN: "tls",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "tls",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "tls",
  ERR_TLS_CERT_ALTNAME_INVALID: "tls",
  ERR_POSTGRES_TLS_NOT_AVAILABLE: "tls",
  ERR_POSTGRES_TLS_UPGRADE_FAILED: "tls",
  ECONNRESET: "network",
  ECONNREFUSED: "network",
  EHOSTUNREACH: "network",
  ENETUNREACH: "network",
  EPIPE: "network",
  ERR_POSTGRES_CONNECTION_CLOSED: "network",
  ERR_POSTGRES_CONNECTION_FAILED: "network",
  ERR_POSTGRES_CONNECTION_REFUSED: "network",
  ETIMEDOUT: "connection_timeout",
  ERR_POSTGRES_CONNECTION_TIMEOUT: "connection_timeout",
  ERR_POSTGRES_IDLE_TIMEOUT: "connection_timeout",
  ATLAS_WRITER_DEADLINE: "writer_deadline",
  ERR_POSTGRES_QUERY_CANCELLED: "query_cancelled",
  "57014": "query_cancelled",
  "28P01": "authentication",
  "28000": "authentication",
  "53300": "pool_capacity",
  "57P03": "database_error",
  "08001": "network",
  "08006": "network",
} as const;
type TimedProbe = ProbeResult & { elapsedMs?: number };

function diagnose(error: unknown): ProbeResult {
  // Only fixed identifiers are logged. Error messages and connection options can include secrets.
  for (let depth = 0; depth < 3 && typeof error === "object" && error !== null; depth++) {
    const { code, errno, cause } = error as { code?: unknown; errno?: unknown; cause?: unknown };
    for (const candidate of [errno, code]) {
      if (typeof candidate === "string" && Object.hasOwn(safeCodes, candidate))
        return { outcome: safeCodes[candidate as keyof typeof safeCodes], code: candidate };
    }
    error = cause;
  }
  return { outcome: "failed" };
}

async function runProbe(operation: () => Promise<ProbeResult>): Promise<TimedProbe> {
  const start = performance.now();
  let result: ProbeResult;
  try {
    result = await operation();
  } catch (error) {
    result = diagnose(error);
  }
  return { ...result, elapsedMs: Math.round(performance.now() - start) };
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
    let db: TimedProbe = deadlineResult;
    let auth: TimedProbe = deadlineResult;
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
            const { elapsedMs: _dbTime, ...dbResult } = db;
            const { elapsedMs: _authTime, ...authResult } = auth;
            const signature = JSON.stringify({ database: dbResult, auth: authResult });
            if (signature !== lastFailure) {
              console.warn(
                JSON.stringify({
                  event: "readiness_probe_failed",
                  database: db,
                  auth,
                  elapsedMs: Math.round(performance.now() - started),
                  processAgeSeconds: Math.floor(process.uptime()),
                }),
              );
              lastFailure = signature;
            }
          } else {
            if (lastFailure)
              console.info(
                JSON.stringify({
                  event: "readiness_probe_recovered",
                  database: db,
                  auth,
                  processAgeSeconds: Math.floor(process.uptime()),
                }),
              );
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
