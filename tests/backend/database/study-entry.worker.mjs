import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loopbackBrowser } from "../../../frontend/config/playwright/loopback.ts";

let input = "";
for await (const part of process.stdin) input += part;
const { origin, credentials, token, dayTwo, report } = JSON.parse(input);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+\/$/);
const { chromium } = createRequire(new URL("../../../frontend/package.json", import.meta.url))(
  "@playwright/test",
);
const evidence = { baseline: process.env.ATLAS_STUDY_ENTRY_BASELINE === "1" };
const browser = await chromium.launch({ ...loopbackBrowser.launchOptions, channel: "chrome" });
const path = "/api/account/plan";
const assessment = "/api/learning/online";
const api = (method = "GET", body) =>
  fetch(new URL(path, origin), {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const samePath = (url, name) => new URL(url).pathname === name;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(9_000);
  const card = page.locator("#atlas-card-flip");
  await page.goto(origin + "#login");
  const form = page.getByRole("form", { name: "Hesap giriş formu" });
  await form.getByLabel("E-posta adresi").fill(credentials.email);
  await form.getByLabel("Şifre", { exact: true }).fill(credentials.password);
  await form.getByRole("button", { name: "Giriş yap", exact: true }).click();
  await page.getByRole("button", { name: "Hesabım", exact: true }).waitFor();
  const goToPlan = async () => {
    if (page.url() === origin + "#library") await page.reload();
    else await page.goto(origin + "#library");
    await page.getByRole("tab", { name: "Günlük Plan" }).click();
    await page.locator('[data-day-card="2"]').waitFor();
  };
  const scope = page.locator("[data-study-picker]");
  const openDay = async (day, count) => {
    await page
      .getByRole("button", { name: day + ". günün kelimeleriyle çalış", exact: true })
      .click();
    const start = scope.getByRole("button", {
      name: new RegExp("başla.*" + count + " kelime", "i"),
    });
    await start.waitFor();
    return start;
  };
  const firstCard = async (start, day, ids) => {
    const post = page.waitForResponse(
      (r) => samePath(r.url(), assessment) && r.request().method() === "POST",
    );
    const at = performance.now();
    await start.click();
    const reply = await post;
    assert.equal(reply.status(), 200);
    const sent = reply.request().postDataJSON();
    assert.equal(sent.day, day);
    assert.deepEqual(new Set(sent.words), new Set(ids));
    assert.equal((await reply.json()).total, ids.length);
    await card.waitFor();
    return Math.round(performance.now() - at);
  };
  const cancelGame = async () => {
    await page.getByRole("button", { name: "İptal et", exact: true }).click();
    const checked = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.startsWith(assessment + "/") &&
        r.request().method() === "POST" &&
        r.request().postDataJSON()?.action?.kind === "cancel",
    );
    await page.getByRole("button", { name: "Görevi iptal et", exact: true }).click();
    const reply = await checked;
    assert.equal(reply.status(), 200);
    assert.equal((await reply.json()).status, "cancelled");
  };
  const { owner, plan } = await (await api()).json();
  const replace = async (doc) => {
    const current = await (await api()).json();
    const result = await api("PUT", {
      owner,
      revision: current.revision,
      command: crypto.randomUUID(),
      plan: doc,
    });
    assert.equal(result.status, 200);
    return result.json();
  };
  await goToPlan();
  const start = await openDay(2, 2);
  let reads = 0;
  let writes = 0;
  await page.route("**/api/account/plan", async (route) => {
    if (route.request().method() === "GET") {
      reads++;
      const result = await route.fetch();
      await sleep(2400);
      await route.fulfill({ response: result });
    } else {
      writes++;
      await route.continue();
    }
  });
  const first = firstCard(start, 2, dayTwo.slice(0, 2));
  if (evidence.baseline) {
    await scope
      .getByText("Günün kelimeleri hesap planınla eşitleniyor", { exact: false })
      .waitFor();
    assert.equal(
      await scope.getByRole("button", { name: "Vazgeç", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await card.isVisible(), false);
  }
  evidence.partialFirstCardMs = await first;
  evidence.partialPlanGets = reads;
  evidence.partialPlanPuts = writes;
  await page.unroute("**/api/account/plan");
  assert.equal(reads, evidence.baseline ? 1 : 0);
  assert.equal(writes, 0);
  assert.equal((await (await api()).json()).revision, 1);
  await cancelGame();
  if (!evidence.baseline) {
    await goToPlan();
    const full = await openDay(1, 10);
    const calls = [];
    const observe = (request) => {
      if (samePath(request.url(), path)) calls.push(request.method());
    };
    page.on("request", observe);
    evidence.completedDayFirstCardMs = await firstCard(full, 1, plan.groups[0].words);
    page.off("request", observe);
    assert.deepEqual(calls, []);
    await cancelGame();
    await goToPlan();
    const ready = await openDay(3, 5);
    page.on("request", observe);
    evidence.fullyReadyFirstCardMs = await firstCard(ready, 3, plan.groups[2].words);
    page.off("request", observe);
    assert.deepEqual(calls, []);
    await cancelGame();
    // A projection can fill day two from the five unassigned words.
    const projectedPlan = { ...plan, groups: plan.groups.filter(({ day }) => day !== 2) };
    await replace(projectedPlan);
    await goToPlan();
    const projected = await openDay(2, 2);
    let readAttempts = 0;
    const putBodies = [];
    await page.route("**/api/account/plan", async (route) => {
      if (route.request().method() === "GET") {
        if (++readAttempts === 1)
          return route.fulfill({ status: 503, json: { error: "Synthetic interruption" } });
        const reply = await route.fetch();
        await sleep(1800);
        return route.fulfill({ response: reply });
      }
      putBodies.push(route.request().postData());
      if (putBodies.length === 1) {
        const stored = await route.fetch();
        assert.equal(stored.status(), 200);
        return route.abort("failed");
      }
      return route.continue();
    });
    evidence.projectedFirstCardMs = await firstCard(projected, 2, dayTwo.slice(0, 2));
    await page.unroute("**/api/account/plan");
    assert.equal(readAttempts, 2);
    assert.equal(putBodies.length, 2);
    assert.equal(putBodies[0], putBodies[1]);
    const recovered = await (await api()).json();
    assert.equal(recovered.revision, 3);
    assert.deepEqual(recovered.plan, plan);
    evidence.sameCommandAfterLostResponse = true;
    await cancelGame();

    await replace(projectedPlan);
    await goToPlan();
    const conflicting = await openDay(2, 2);
    let conflicts = 0;
    await page.route("**/api/account/plan", async (route) => {
      if (route.request().method() === "PUT") {
        assert.equal(++conflicts, 1);
        await replace(plan);
      }
      return route.continue();
    });
    const conflict = page.waitForResponse(
      (r) => samePath(r.url(), path) && r.request().method() === "PUT",
    );
    await conflicting.click();
    assert.equal((await conflict).status(), 409);
    await page
      .getByText("Hesap planı değişti. Güncel kelimeleri kontrol edip çalışmayı yeniden başlat.", {
        exact: true,
      })
      .waitFor();
    await page.unroute("**/api/account/plan");
    assert.equal(await card.isVisible(), false);
    assert.deepEqual((await (await api()).json()).plan, plan);
    evidence.concurrentConflictPreserved = true;
    await scope.getByRole("button", { name: "Vazgeç", exact: true }).click();

    const beforeCancel = await replace(projectedPlan);
    await goToPlan();
    const cancelling = await openDay(2, 2);
    let releaseWrite;
    const hold = new Promise((resolve) => {
      releaseWrite = resolve;
    });
    await page.route("**/api/account/plan", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      await hold;
      await route.abort("aborted").catch(() => {});
    });
    await page.evaluate(() => {
      const fetchBefore = window.fetch.bind(window);
      window.fetch = (request, init) => {
        const url = request instanceof Request ? request.url : request;
        if (
          new URL(url, location.href).pathname === "/api/account/plan" &&
          init?.method === "PUT"
        ) {
          init.signal?.addEventListener(
            "abort",
            () => {
              window.studyPlanPutAborted = true;
            },
            { once: true },
          );
        }
        return fetchBefore(request, init);
      };
    });
    const isPut = (request) => samePath(request.url(), path) && request.method() === "PUT";
    const sent = page.waitForRequest(isPut);
    try {
      await cancelling.click();
      await sent;
      await scope.getByRole("button", { name: "Vazgeç", exact: true }).click();
      await scope.waitFor({ state: "hidden" });
      await page.waitForFunction(() => window.studyPlanPutAborted === true);
    } finally {
      releaseWrite();
      await page.unroute("**/api/account/plan");
    }
    assert.equal(await card.isVisible(), false);
    assert.deepEqual(await (await api()).json(), beforeCancel);
    await page.getByRole("heading", { name: "Bir plan kaydını doğrula", exact: true }).waitFor();
    const replay = page.waitForResponse(
      (r) => samePath(r.url(), path) && r.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Aynı işlemi yeniden doğrula", exact: true }).click();
    const restored = await replay;
    assert.equal(restored.status(), 200);
    assert.equal(restored.request().postData(), (await sent).postData());
    assert.deepEqual((await restored.json()).plan, plan);
    await page
      .getByRole("heading", { name: "Bir plan kaydını doğrula", exact: true })
      .waitFor({ state: "hidden" });
    assert.equal(await card.isVisible(), false);
    evidence.cancelledPutPreservedReceipt = true;

    await goToPlan();
    const staleStart = await openDay(2, 2);
    const edited = await replace(projectedPlan);
    const rejected = page.waitForResponse(
      (r) => samePath(r.url(), assessment) && r.request().method() === "POST",
    );
    await staleStart.click();
    const refusal = await rejected;
    assert.equal(refusal.status(), 400);
    assert.equal((await refusal.json()).code, "ASSESSMENT_DAY_CHANGED");
    await page
      .getByText("Günün kelime ataması değişti. Planı yeniden aç.", { exact: true })
      .first()
      .waitFor();
    assert.equal(await card.isVisible(), false);
    assert.deepEqual(await (await api()).json(), edited);
    await replace(plan);
    evidence.staleVerifiedAssignmentRejectedByServer = true;
  }
  evidence.finalRevision = (await (await api()).json()).revision;
  await writeFile(report, JSON.stringify(evidence));
  console.log("PASS isolated day study entry " + JSON.stringify(evidence));
} finally {
  await browser.close();
}
