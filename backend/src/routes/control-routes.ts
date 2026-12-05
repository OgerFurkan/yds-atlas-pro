import type { createAiAdmission } from "../features/ai/ai-admission";
import { generateWord } from "../features/ai/gemini";
import { controlCenter } from "../features/feedback/control-center";
import type { createOperations } from "../features/operations/operations";
import { type RouteContext, unmatchedRoute } from "./route-context";
export async function controlRoutes(
  { path, request, ctx, config, dependencies, beginAi, runAi }: RouteContext,
  snapshot: ReturnType<typeof createOperations>["snapshot"],
  admission: ReturnType<typeof createAiAdmission>["snapshot"],
) {
  if (path !== "/api/control" && !path.startsWith("/api/control/")) return unmatchedRoute;
  return controlCenter(
    request,
    ctx,
    config,
    dependencies.generate ?? generateWord,
    () => beginAi(ctx.userId, "bulk"),
    snapshot,
    admission,
    runAi.snapshot,
  );
}
