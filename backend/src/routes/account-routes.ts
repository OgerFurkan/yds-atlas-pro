import { dailyGoalSchema, dashboardMonthSchema, dashboardSummarySchema } from "@yds-atlas/shared";
import { z } from "zod";
import { accountData } from "../features/learning/account-data";
import { accountState } from "../features/learning/learning-service";
import { databaseError, HttpError } from "../shared/errors";
import { readJson } from "../shared/http";
import { type RouteContext, unmatchedRoute } from "./route-context";

export async function accountRoutes({ request, path, ctx, config }: RouteContext) {
  let result: unknown;
  if (path === "/api/account" && request.method === "GET") {
    const draft = z
      .uuid()
      .optional()
      .parse(request.headers.get("X-Atlas-Draft") ?? undefined);
    result = await accountState(ctx, draft);
  } else if (path === "/api/account/dashboard" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const month = dashboardMonthSchema.optional().parse(params.get("month") ?? undefined);
    const summary = await ctx.db.rpc("atlas_dashboard", { p_month: month ?? null });
    if (summary.error?.code === "22023")
      throw new HttpError(422, "Takvim ayı geçersiz.", "INVALID_DASHBOARD_MONTH");
    databaseError(summary.error);
    const parsed = dashboardSummarySchema.safeParse(summary.data);
    if (
      !parsed.success ||
      parsed.data.owner !== ctx.userId ||
      (month && parsed.data.month !== month)
    )
      throw new HttpError(503, "Özet doğrulanamadı.", "DASHBOARD_UNCONFIRMED");
    result = parsed.data;
  } else if (
    [
      "/api/account/plan",
      "/api/account/plan/import",
      "/api/account/plan/day-removal",
      "/api/account/export",
      "/api/account/revoke",
      "/api/account/delete",
    ].includes(path)
  )
    result = await accountData(request, path, ctx, config);
  else if (path === "/api/account/goal" && request.method === "PUT") {
    const { goal } = z
      .object({ goal: dailyGoalSchema })
      .strict()
      .parse(await readJson(request));
    const update = await ctx.db.rpc("set_daily_goal", { p_goal: goal });
    databaseError(update.error);
    if (update.data !== goal)
      throw new HttpError(503, "Günlük hedefin kaydedildiği doğrulanamadı.", "GOAL_UNCONFIRMED");
    result = { goal };
  } else return unmatchedRoute;
  return result;
}
