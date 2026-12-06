import type { ServerConfig } from "./config/env";
import { createAiAdmission } from "./features/ai/ai-admission";
import { createAiWork } from "./features/ai/ai-work";
import { createAssessmentWriter } from "./features/learning/assessment-writer";
import { createOperations } from "./features/operations/operations";
import { accountRoutes } from "./routes/account-routes";
import { aiRoutes } from "./routes/ai-routes";
import { controlRoutes } from "./routes/control-routes";
import { discoveryAnswerRoutes, discoveryPublicRoute } from "./routes/discovery-routes";
import { learningRoutes } from "./routes/learning-routes";
import { lexiconRoutes } from "./routes/lexicon-routes";
import { operationsRoutes } from "./routes/operations-routes";
import { type Dependencies, type RouteContext, unmatchedRoute } from "./routes/route-context";
import { wordsRoutes } from "./routes/words-routes";
import { errorResponse } from "./shared/error-response";
import { HttpError } from "./shared/errors";
import { MatchingTiming } from "./shared/matching-timing";
import { authenticate } from "./shared/supabase";

const domainRoutes = [
  lexiconRoutes,
  wordsRoutes,
  accountRoutes,
  learningRoutes,
  aiRoutes,
  discoveryAnswerRoutes,
];

export function createApp(config: ServerConfig, dependencies: Dependencies = {}) {
  const assessmentWriter =
    dependencies.assessmentWriter ??
    createAssessmentWriter(config.SUPABASE_ASSESSMENT_DATABASE_URL);
  const admitAi = createAiAdmission(config, dependencies.consumeQuota);
  const runAi = createAiWork(admitAi);
  const operations = createOperations(
    config,
    assessmentWriter.ping?.bind(assessmentWriter),
    dependencies.readiness,
    admitAi.snapshot,
  );
  const origins = new Set(
    config.APP_ORIGINS.split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );

  const handle = async (request: Request, timing?: MatchingTiming): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const origin = request.headers.get("origin");
    const { beginAi, release } = admitAi(request.signal);
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Request-Id": requestId,
      Vary: "Origin",
    });
    if (origin && origins.has(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Expose-Headers", "Retry-After");
      headers.set(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, X-Atlas-Expected-Updated-At, X-Atlas-Draft",
      );
      headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    try {
      if (origin && !origins.has(origin))
        throw new HttpError(403, "Bu kaynaktan erişime izin verilmiyor.", "ORIGIN_REJECTED");
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
      const path = new URL(request.url).pathname;
      const publicResponse = await operationsRoutes(request, path, headers, config, operations);
      if (publicResponse) return publicResponse;
      const discovery = await discoveryPublicRoute(request, path, headers, config);
      if (discovery) return discovery;
      if (!path.startsWith("/api/")) throw new HttpError(404, "İstek bulunamadı.", "NOT_FOUND");
      const ctx = await (dependencies.authenticate?.(request) ??
        authenticate(request, config, timing));
      const route = {
        request,
        requestId,
        path,
        ctx,
        config,
        dependencies,
        beginAi,
        runAi,
        assessmentWriter,
      } satisfies RouteContext;
      const control = await controlRoutes(route, operations.snapshot, admitAi.snapshot);
      if (control !== unmatchedRoute) return Response.json(control, { headers });
      for (const routeHandler of domainRoutes) {
        const result = await routeHandler(route);
        if (result !== unmatchedRoute) return Response.json(result, { headers });
      }
      throw new HttpError(404, "İstek bulunamadı.", "NOT_FOUND");
    } catch (error) {
      return errorResponse(error, requestId, headers);
    } finally {
      release();
    }
  };
  return async (request: Request) => {
    const started = performance.now();
    const timing =
      config.ATLAS_ENV !== "prod" &&
      config.ATLAS_MATCH_TIMING === "true" &&
      (request.method === "POST" || request.method === "GET") &&
      /^\/api\/learning\/online(?:\/[a-f0-9-]{36})?$/.test(new URL(request.url).pathname)
        ? new MatchingTiming()
        : undefined;
    const response = await handle(request, timing);
    if (timing && response.ok) {
      timing.record("http", started);
      response.headers.set("Server-Timing", timing.header());
      if (response.headers.has("Access-Control-Allow-Origin"))
        response.headers.set(
          "Access-Control-Expose-Headers",
          "Retry-After, Server-Timing, X-Request-Id",
        );
    }
    operations.observe(response.status, performance.now() - started);
    return response;
  };
}
