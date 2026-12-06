import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loopbackBrowser } from "../../../frontend/config/playwright/loopback.ts";
import { distribution, playRanked, root } from "./learning-mvp-journey.mjs";

let input = "";
for await (const part of process.stdin) input += part;
const { origin, credentials, token, deck, days, profiles, limit, report } = JSON.parse(input);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+\/$/);
const { chromium } = createRequire(new URL("../../../frontend/package.json", import.meta.url))(
  "@playwright/test",
);
const browser = await chromium.launch({ ...loopbackBrowser.launchOptions, channel: "chrome" });
const exact = (name) => ({ name, exact: true });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

try {
  const page = await browser.newPage({ reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === new URL(origin).origin &&
    !new URL(route.request().url()).pathname.startsWith("/api/ai/")
      ? route.continue()
      : route.abort(),
  );
  await page.goto(origin + "#login");
  const login = page.getByRole("form", exact("Hesap giriş formu"));
  await login.getByLabel("E-posta adresi").fill(credentials.email);
  await login.getByLabel("Şifre", { exact: true }).fill(credentials.password);
  await login.getByRole("button", exact("Giriş yap")).click();
  await page.getByRole("button", exact("Hesabım")).waitFor();

  for (const [i, profile] of profiles.entries()) {
    await page.goto(origin + "#library");
    await page.getByRole("tab", exact("Günlük Plan")).click();
    const day = days[i];
    await page
      .locator(`[data-day-card="${day}"]`)
      .getByRole("button", exact(`${day}. günün kelimeleriyle çalış`))
      .click();
    const start = page
      .locator("[data-study-picker]")
      .getByRole("button", exact(`Çalışmaya başla · ${profile.count} kelime`));
    await start.waitFor();
    const opened = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === root,
    );
    const opensAt = performance.now();
    await start.click();
    const opening = await opened;
    assert.equal(opening.status(), 200);
    const view = await opening.json();
    assert.equal(view.training.dailyFinal, true);
    assert.equal(view.training.words.length, profile.count);
    const uri = `**${root}/${view.id}`;
    await page.locator("#atlas-card-flip").waitFor();
    const firstCardMs = performance.now() - opensAt;
    const batches = [];
    let last;
    let previousRevision = view.revision;
    let inFlight = false;
    await page.route(uri, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      assert.ok(!inFlight);
      inFlight = true;
      const request = route.request();
      const body = request.postDataJSON();
      const bytes = Buffer.byteLength(request.postData(), "utf8");
      assert.ok(body.training?.length > 0 && body.training.length <= limit && bytes <= 2048);
      assert.equal(body.revision, previousRevision);
      const sentAt = performance.now();
      const response = await route.fetch({ maxRedirects: 0 });
      const apiMs = performance.now() - sentAt;
      assert.equal(response.status(), 200);
      const reply = await response.json();
      assert.equal(reply.revision, body.revision + body.training.length);
      previousRevision = reply.revision;
      const phases = Object.fromEntries(
        Array.from(
          (response.headers()["server-timing"] ?? "").matchAll(/([a-z_]+);dur=([\d.]+)/g),
          ([, name, ms]) => [name, Number(ms)],
        ),
      );
      assert.ok(Number.isFinite(phases.auth) && Number.isFinite(phases.http));
      if (profile.delayMs) await delay(profile.delayMs);
      const ackAt = performance.now();
      batches.push({ sentAt, ackAt, apiMs, bytes, steps: body.training.length, phases });
      if (reply.status === "complete") last = { body, reply, sentAt, ackAt };
      inFlight = false;
      await route.fulfill({ response });
    });
    const chosen = deck.slice(i * 20, i * 20 + profile.count);
    const played = await playRanked(page, deck, chosen, {
      paceMs: profile.paceMs,
      challenge: true,
    });
    const resultAt = performance.now();
    if (profile.delayMs) assert.ok(await page.locator("[data-result-pending]").isVisible());
    await page.getByRole("heading", exact("Değerlendirme tamamlandı")).waitFor({ timeout: 70000 });
    assert.ok(last);
    const training = distribution(
      played.measure.filter((x) => !x.phase.startsWith("final-")).map((x) => x.ms),
    );
    const final = distribution(
      played.measure.filter((x) => x.phase.startsWith("final-")).map((x) => x.ms),
    );
    assert.ok(training.p95 <= 100 && final.p95 <= 100);
    assert.ok(
      batches.some((b) => b.ackAt < resultAt),
      "At least one ACK while playing",
    );
    const actual = last.reply.results
      .map(({ word, score }) => ({ word, score }))
      .sort((a, b) => a.word.localeCompare(b.word));
    assert.deepEqual(actual, played.expected);
    await page.unroute(uri);
    const endpoint = origin + root.slice(1) + "/" + view.id;
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    const replay = await page.request.post(endpoint, { headers, data: last.body });
    assert.equal(replay.status(), 200);
    assert.deepEqual((await replay.json()).results, last.reply.results);
    results.push({
      id: view.id,
      expected: played.expected,
      profile: profile.name,
      paceMs: profile.paceMs,
      imposedAckMs: profile.delayMs,
      training,
      final,
      forcedNetworkWaits: 0,
      firstCardMs,
      localResultTransitionMs: played.measure.at(-1).ms,
      finalQueueMs: Math.max(0, last.sentAt - resultAt),
      officialAckMs: Math.max(0, last.ackAt - resultAt),
      requests: batches.length,
      steps: batches.reduce((sum, b) => sum + b.steps, 0),
      bytes: batches.reduce((sum, b) => sum + b.bytes, 0),
      peakPayloadBytes: Math.max(...batches.map((b) => b.bytes)),
      peakBatchSteps: Math.max(...batches.map((b) => b.steps)),
      apiRtt: distribution(batches.map((b) => b.apiMs)),
      browserAckRtt: distribution(batches.map((b) => b.ackAt - b.sentAt)),
      terminalReplay: true,
      batchTrace: batches.map(({ sentAt, ackAt, ...b }) => ({
        ...b,
        relativeSendMs: sentAt - opensAt,
        relativeAckMs: ackAt - opensAt,
      })),
    });
    await page
      .locator("section[data-phase=complete]")
      .getByRole("button", exact("Ana Sayfa"))
      .click();
    await page.waitForURL("**/#home");
  }
  await writeFile(report, JSON.stringify(results));
} finally {
  await browser.close();
}
