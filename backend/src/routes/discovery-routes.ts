import {
  dailyPublicationSchema,
  discoveryDate,
  discoveryPublicSchema,
  discoveryReceiptSchema,
} from "@yds-atlas/shared";
import { z } from "zod";
import type { ServerConfig } from "../config/env";
import { databaseError, HttpError } from "../shared/errors";
import { readJson } from "../shared/http";
import { quotaClient } from "../shared/supabase";
import { type RouteContext, unmatchedRoute } from "./route-context";

const requestPackage = z.strictObject({
  day: discoveryDate,
  zone: z.string().min(1).max(64),
});
const packageId = z.string().regex(/^discovery-\d{4}-\d{2}-\d{2}-v[1-9]\d?$/);
const publishedSchema = z.strictObject({
  origin: z.enum(["pool", "scheduled"]),
  content: dailyPublicationSchema,
});

export function assertDiscoveryWindow(day: string, zone: string, now = new Date()) {
  let today: string;
  try {
    if (!/^[a-zA-Z][a-zA-Z0-9_+/-]*$/.test(zone)) throw new RangeError();
    today = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    throw new HttpError(422, "Saat dilimi geçersiz.", "INVALID_DISCOVERY_ZONE");
  }
  const age = (Date.parse(today) - Date.parse(day)) / 86_400_000;
  if (!Number.isInteger(age) || age < 0 || age > 30)
    throw new HttpError(422, "Keşif tarihi geçersiz.", "INVALID_DISCOVERY_DAY");
}

export async function discoveryPublicRoute(
  request: Request,
  path: string,
  headers: Headers,
  config: ServerConfig,
) {
  const guestAnswer = path === "/api/discovery/guest-answer" && request.method === "POST";
  if (!guestAnswer && (path !== "/api/discovery" || request.method !== "GET")) return null;
  const params = new URL(request.url).searchParams;
  const query = guestAnswer
    ? requestPackage
        .extend({ id: packageId, choice: z.number().int().min(0).max(3) })
        .parse(await readJson(request, 1024))
    : {
        ...requestPackage.parse({ day: params.get("day"), zone: params.get("zone") }),
        id: null,
        choice: null,
      };
  const { day, zone } = query;
  assertDiscoveryWindow(day, zone);
  if (!config.SUPABASE_URL || !config.SUPABASE_SECRET_KEY)
    throw new HttpError(503, "Keşif bağlantısı hazır değil.", "DISCOVERY_UNAVAILABLE");
  const result = await quotaClient(config).rpc("atlas_discovery_document", { p_day: day });
  databaseError(result.error);
  if (!result.data) throw new HttpError(503, "Günün keşfi hazır değil.", "DISCOVERY_UNPUBLISHED");
  const row = publishedSchema.safeParse(result.data);
  if (!row.success || row.data.content.day !== day)
    throw new HttpError(503, "Keşif doğrulanamadı.", "DISCOVERY_UNCONFIRMED");
  const { id, version, question, expression } = row.data.content;
  if (query.id !== null) {
    if (query.id !== id) throw new HttpError(409, "Keşif paketi değişti.", "DISCOVERY_CONFLICT");
    return Response.json(
      { receipt: { id, choice: query.choice, question, new: false } },
      { headers },
    );
  }
  const dto = discoveryPublicSchema.parse({
    id,
    day,
    version,
    expression,
    source: row.data.origin,
    question: {
      id: question.id,
      prompt: question.prompt,
      choices: question.choices.map(({ term }) => ({ term })),
    },
  });
  headers.set("Cache-Control", "public, max-age=900");
  return Response.json(dto, { headers });
}

export async function discoveryAnswerRoutes({ request, path, ctx }: RouteContext) {
  if (path !== "/api/discovery/answer" || !["GET", "POST"].includes(request.method))
    return unmatchedRoute;
  const params = new URL(request.url).searchParams;
  const selector = requestPackage.extend({ id: packageId });
  const { day, zone, id, choice } =
    request.method === "POST"
      ? selector
          .extend({ choice: z.number().int().min(0).max(3) })
          .parse(await readJson(request, 1024))
      : {
          ...selector.parse({
            day: params.get("day"),
            zone: params.get("zone"),
            id: params.get("id"),
          }),
          choice: null,
        };
  assertDiscoveryWindow(day, zone);
  const response = await ctx.db.rpc("atlas_discovery_answer", {
    p_day: day,
    p_id: id,
    p_choice: choice,
  });
  if (response.error?.code === "PT409")
    throw new HttpError(409, "Keşif paketi değişti.", "DISCOVERY_CONFLICT");
  databaseError(response.error);
  const receipt = discoveryReceiptSchema.nullable().safeParse(response.data);
  if (
    !receipt.success ||
    (receipt.data &&
      (receipt.data.id !== id ||
        receipt.data.question.id !== `yds-${id.slice("discovery-".length)}`))
  )
    throw new HttpError(503, "Yanıt doğrulanamadı.", "DISCOVERY_ANSWER_UNCONFIRMED");
  if (request.method === "POST" && !receipt.data)
    throw new HttpError(503, "Yanıt doğrulanamadı.", "DISCOVERY_ANSWER_UNCONFIRMED");
  return { receipt: receipt.data };
}
