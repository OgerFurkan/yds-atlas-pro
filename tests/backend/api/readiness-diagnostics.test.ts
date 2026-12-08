import { expect, spyOn, test } from "bun:test";
import { createApp } from "../../../backend/src/app";
import { readConfig } from "../../../backend/src/config/env";

const probeSecret = "synthetic-only-readiness-marker";
const requested = (route: string) => new Request(new URL(route, "http://127.0.0.1/api/"));

test("reports writer and Auth failures safely while readiness stays fail-closed", async () => {
  let upstream = 200;
  const auth = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname !== "/auth/v1/health")
        return new Response(null, { status: 404 });
      return new Response(probeSecret, { status: upstream });
    },
  });
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  const config = {
    ...readConfig({}),
    SUPABASE_URL: auth.url.origin,
    SUPABASE_PUBLISHABLE_KEY: probeSecret,
  };
  const app = (ping: () => Promise<boolean>) =>
    createApp(config, {
      assessmentWriter: {
        ping,
        async save() {
          throw new Error("unused");
        },
        async complete() {
          throw new Error("unused");
        },
      },
    });
  try {
    const healthy = app(async () => true);
    expect((await healthy(requested("ready"))).status).toBe(200);
    expect(warn).not.toHaveBeenCalled();

    const dbBad = app(async () => {
      throw new Error(probeSecret);
    });
    expect((await dbBad(requested("health"))).status).toBe(200);
    for (const response of await Promise.all([
      dbBad(requested("ready")),
      dbBad(requested("ready")),
    ])) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "unavailable" });
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({
      event: "readiness_probe_failed",
      database: { outcome: "failed" },
      auth: { outcome: "ok" },
    });

    upstream = 401;
    const authBad = await app(async () => true)(requested("ready"));
    expect(authBad.status).toBe(503);
    expect(JSON.parse(String(warn.mock.calls[1]?.[0]))).toMatchObject({
      event: "readiness_probe_failed",
      database: { outcome: "ok" },
      auth: { outcome: "http_error", status: 401 },
    });

    upstream = 200;
    for (const [code, outcome] of [
      ["ERR_TLS_CERT_ALTNAME_INVALID", "tls"],
      ["ERR_POSTGRES_CONNECTION_TIMEOUT", "connection_timeout"],
      ["57014", "query_cancelled"],
      ["ATLAS_WRITER_DEADLINE", "writer_deadline"],
      ["28P01", "authentication"],
      ["53300", "pool_capacity"],
      ["ECONNRESET", "network"],
      ["EAI_AGAIN", "dns"],
    ] as const) {
      const failing = app(async () => {
        throw new Error(probeSecret, { cause: { errno: code, message: probeSecret } });
      });
      expect((await failing(requested("ready"))).status).toBe(503);
      expect(JSON.parse(String(warn.mock.lastCall?.[0]))).toMatchObject({
        database: { outcome, code, elapsedMs: expect.any(Number) },
        processAgeSeconds: expect.any(Number),
      });
    }
    const stalled = app(() => new Promise(() => {}));
    expect((await stalled(requested("ready"))).status).toBe(503);
    expect(JSON.parse(String(warn.mock.lastCall?.[0]))).toMatchObject({
      event: "readiness_probe_failed",
      database: { outcome: "deadline" },
      auth: { outcome: "ok" },
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(probeSecret);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("127.0.0.1");
  } finally {
    warn.mockRestore();
    await auth.stop(true);
  }
}, 10_000);
