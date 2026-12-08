import {
  aiChatRequestSchema,
  aiNamedWordsRequestSchema,
  aiWordListRequestSchema,
  aiWordRequestSchema,
} from "@yds-atlas/shared";
import { geminiProvider } from "../features/ai/ai-provider";
import { assertNoActiveAssessment } from "../features/feedback/inspector-service";
import { HttpError } from "../shared/errors";
import { readJson } from "../shared/http";
import { type RouteContext, unmatchedRoute } from "./route-context";

export async function aiRoutes({
  request,
  requestId,
  path,
  ctx,
  config,
  dependencies,
  runAi,
}: RouteContext) {
  let result: unknown;
  if (
    (path === "/api/ai/words/enrich" ||
      path === "/api/ai/words/suggest" ||
      path === "/api/ai/words/complete" ||
      path === "/api/ai/chat") &&
    request.method === "POST"
  ) {
    const started = performance.now();
    let stage = "validation";
    const log = (status: number, code: string) =>
      console.info({
        event: "ai_request_outcome",
        requestId,
        route: path,
        stage,
        status,
        code,
        elapsedMs: Math.round(performance.now() - started),
      });
    try {
      const body = await readJson(request, path.endsWith("/enrich") ? 2048 : 32768);
      const input = path.endsWith("/suggest")
        ? aiWordListRequestSchema.parse(body)
        : path.endsWith("/complete")
          ? aiNamedWordsRequestSchema.parse(body)
          : path.endsWith("/chat")
            ? aiChatRequestSchema.parse(body)
            : aiWordRequestSchema.parse(body);
      if (!config.GEMINI_KEYS.length)
        throw new HttpError(503, "Gemini henüz yapılandırılmadı.", "AI_NOT_CONFIGURED");
      stage = "assessment_gate";
      await assertNoActiveAssessment(ctx);
      stage = "admission";
      const provider = dependencies.aiProvider ?? geminiProvider;
      result = await runAi(
        ctx.userId,
        path,
        input,
        "messages" in input ? "coach" : "bulk",
        request.signal,
        async (signal) => {
          stage = "admitted_assessment_gate";
          await assertNoActiveAssessment(ctx);
          if (signal.aborted) throw new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");
          stage = "provider_and_validation";
          return "messages" in input
            ? (dependencies.generateChat ?? provider.chat)(input, config, signal)
            : "word" in input
              ? (dependencies.generate ?? provider.enrich)(input.word, config, signal)
              : "words" in input
                ? (dependencies.generateNamed ?? provider.complete)(
                    input.words,
                    config,
                    signal,
                    undefined,
                    undefined,
                    input.senses,
                  )
                : (dependencies.generateList ?? provider.suggest)(
                    input.count,
                    input.exclude,
                    config,
                    signal,
                  );
        },
      );
      // Another device may start a study while the provider is generating.
      stage = "final_assessment_gate";
      await assertNoActiveAssessment(ctx);
      if (request.signal.aborted) throw new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");
      stage = "complete";
      log(200, "OK");
    } catch (error) {
      if (error instanceof HttpError) log(error.status, error.code);
      else if (error instanceof Error && error.name === "ZodError") log(400, "INVALID_REQUEST");
      else log(500, "UNEXPECTED");
      throw error;
    }
  } else return unmatchedRoute;
  return result;
}
