import {
  aiChatRequestSchema,
  aiNamedWordsRequestSchema,
  aiWordListRequestSchema,
  aiWordRequestSchema,
} from "@yds-atlas/shared";
import { generateChatReply } from "../features/ai/chat";
import {
  generateEnrichedWord,
  generateNamedWordsWithDictionary,
  generateWordList,
} from "../features/ai/gemini";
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
  beginAi,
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
      await beginAi(ctx.userId, "messages" in input ? "coach" : "bulk");
      stage = "admitted_assessment_gate";
      await assertNoActiveAssessment(ctx);
      if (request.signal.aborted) throw new HttpError(499, "İstek iptal edildi.", "AI_CANCELLED");
      stage = "provider_and_validation";
      result =
        "messages" in input
          ? await (dependencies.generateChat ?? generateChatReply)(input, config, request.signal)
          : "word" in input
            ? await (dependencies.generate ?? generateEnrichedWord)(
                input.word,
                config,
                request.signal,
              )
            : "words" in input
              ? await (dependencies.generateNamed ?? generateNamedWordsWithDictionary)(
                  input.words,
                  config,
                  request.signal,
                  undefined,
                  undefined,
                  input.senses,
                )
              : await (dependencies.generateList ?? generateWordList)(
                  input.count,
                  input.exclude,
                  config,
                  request.signal,
                );
      // Another device may start a study while the provider is generating.
      stage = "final_assessment_gate";
      await assertNoActiveAssessment(ctx);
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
