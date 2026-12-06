import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { loopbackBrowser } from "../../../frontend/config/playwright/loopback.ts";

const loadBrowser = createRequire(new URL("../../../frontend/package.json", import.meta.url));
let input = "";
for await (const part of process.stdin) input += part;
const { origin, credentials, owner, practice, outsiderToken, report } = JSON.parse(input);
const address = new URL(origin);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{1,5}\/$/);
assert.ok(Number(address.port) >= 1024);
async function verify() {
  const { chromium } = loadBrowser("@playwright/test");
  const browser = await chromium.launch({
    ...loopbackBrowser.launchOptions,
    channel: "chrome",
    timeout: 15000,
  });
  console.log("LOCAL browser launched");
  try {
    const devices = await Promise.all([
      browser.newContext({ serviceWorkers: "block" }),
      browser.newContext({ serviceWorkers: "block" }),
    ]);
    const pages = await Promise.all(devices.map((d) => d.newPage()));
    for (const p of pages) {
      p.setDefaultTimeout(10000);
      p.setDefaultNavigationTimeout(12000);
      p.on("response", (r) => {
        if (r.status() >= 400)
          console.log("LOCAL browser response", new URL(r.url()).pathname, r.status());
      });
      await p.goto(origin + "#login", { waitUntil: "domcontentloaded" });
      const form = p.getByRole("form", { name: "Hesap giriş formu" });
      await form.getByLabel("E-posta adresi").fill(credentials.email);
      await form.getByLabel("Şifre", { exact: true }).fill(credentials.password);
      const remember = form.getByRole("checkbox");
      if ((await remember.count()) && !(await remember.first().isChecked()))
        await remember.first().check();
      await form.getByRole("button", { name: "Giriş yap", exact: true }).click();
      await p.getByRole("button", { name: "Hesabım", exact: true }).waitFor();
    }
    const first = pages[0],
      second = pages[1];
    const read = second.waitForResponse(
      (r) => r.url().endsWith("/api/account/plan") && r.request().method() === "GET",
    );
    await second.goto(origin + "#library");
    assert.deepEqual(await (await read).json(), {
      owner,
      revision: 0,
      plan: null,
    });
    await first.close();
    const reopened = await devices[0].newPage();
    reopened.setDefaultTimeout(10000);
    await reopened.goto(origin + "#library");
    await reopened.getByRole("button", { name: "Hesabım", exact: true }).waitFor();
    await exercisePractice(reopened);
    await playAssessment(reopened, second);
  } finally {
    await browser.close();
  }
}

const visuals = process.env.ATLAS_PARITY_REPORT_DIR;
const evidence = { renderings: [], phases: [], practice: false };

async function captureParity(page, phase) {
  if (!visuals) return;
  await mkdir(visuals, { recursive: true });
  for (const [device, width, height] of [
    ["desktop", 1440, 900],
    ["laptop", 1280, 900],
    ["tablet", 820, 1180],
    ["mobile", 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.waitForFunction(
        (name) => document.documentElement.classList.contains("dark") === (name === "dark"),
        theme,
      );
      const geometry = await page.evaluate((phase) => {
        const stage = document.querySelector("[data-phase]") ?? document.querySelector("main");
        const track = stage.querySelector("#game-progress");
        const left = stage.querySelector("[data-matching-side=left]");
        const right = stage.querySelector("[data-matching-side=right]");
        const step = track?.querySelector("[aria-current=step]");
        const canvas = document.createElement("canvas");
        const colors = canvas.getContext("2d", { willReadFrequently: true });
        const rgb = (color) => {
          colors.clearRect(0, 0, 1, 1);
          colors.fillStyle = color;
          colors.fillRect(0, 0, 1, 1);
          return [...colors.getImageData(0, 0, 1, 1).data];
        };
        const blend = (front, back) => {
          const alpha = front[3] / 255;
          return back.map((value, index) => front[index] * alpha + value * (1 - alpha));
        };
        const background = (element) =>
          element
            ? blend(
                rgb(getComputedStyle(element).backgroundColor),
                background(element.parentElement),
              )
            : [255, 255, 255];
        const luminance = (values) =>
          values.reduce((sum, value, index) => {
            const x = value / 255;
            return (
              sum +
              [0.2126, 0.7152, 0.0722][index] *
                (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
            );
          }, 0);
        const contrast = (element) => {
          const bg = background(element);
          const style = getComputedStyle(element);
          const ink = rgb(style.color);
          ink[3] *= Number(style.opacity);
          const fg = blend(ink, bg);
          const pair = [luminance(bg), luminance(fg)].sort((left, right) => right - left);
          return (pair[0] + 0.05) / (pair[1] + 0.05);
        };
        const stepElements = [...(track?.querySelectorAll("[data-slot=stepper-item], li") ?? [])];
        const indicators = stepElements.flatMap((element) =>
          element.firstElementChild ? [element, element.firstElementChild] : [element],
        );
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          columns:
            !left || !right
              ? null
              : Math.round(right.getBoundingClientRect().left - left.getBoundingClientRect().left),
          parallel:
            !left || !right
              ? null
              : Math.abs(right.getBoundingClientRect().top - left.getBoundingClientRect().top) < 2,
          progress: Boolean(track),
          label: step?.textContent?.trim() ?? null,
          minimumProgressContrast: indicators.length ? Math.min(...indicators.map(contrast)) : null,
          stepForeground: step ? getComputedStyle(step).color : null,
          stepBackground: step ? getComputedStyle(step).backgroundColor : null,
          numberForeground: step?.firstElementChild
            ? getComputedStyle(step.firstElementChild).color
            : null,
          minimumResultContrast:
            phase === "result"
              ? Math.min(
                  ...[...stage.querySelectorAll("article > div:first-child :is(strong,h2,p)")].map(
                    contrast,
                  ),
                )
              : null,
          numberBackground: step?.firstElementChild
            ? getComputedStyle(step.firstElementChild).backgroundColor
            : null,
        };
      }, phase);
      assert.equal(geometry.overflow, 0);
      if (phase.endsWith("matching")) {
        assert.ok(geometry.columns > 0);
        assert.equal(geometry.parallel, true);
        assert.equal(
          await page.locator("[data-matching-side=left][lang=en]").count(),
          await page.locator("[data-matching-side=right][lang=tr]").count(),
        );
      }
      if (phase !== "result") {
        assert.equal(geometry.progress, true);
        assert.ok(
          geometry.minimumProgressContrast >= 4.5,
          phase +
            "/" +
            device +
            "/" +
            theme +
            " progress minimum " +
            geometry.minimumProgressContrast,
        );
      }
      if (phase === "result") {
        assert.ok(
          geometry.minimumResultContrast >= 4.5,
          device + "/" + theme + " result minimum " + geometry.minimumResultContrast,
        );
      }
      await page.evaluate(() => window.scrollTo({ top: 0 }));
      const file = phase + "-" + device + "-" + theme + ".png";
      await page.screenshot({ path: join(visuals, file), animations: "disabled", fullPage: true });
      evidence.renderings.push({ file, device, theme, ...geometry });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
}
async function exercisePractice(page) {
  let writes = 0;
  const monitor = (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/learning/") && request.method() !== "GET")
      writes++;
  };
  page.on("request", monitor);
  try {
    await page.getByRole("tab", { name: "Günlük Plan" }).click();
    await page.getByRole("button", { name: "1. günü aç, 20 kelimeyi yönet" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/Değişiklikler hesabına kaydedilir/).waitFor();
    await dialog.getByRole("button", { name: "Tekrar Et", exact: true }).click();
    await page
      .getByRole("heading", { name: /Puansız|Tekrar Et/i })
      .first()
      .waitFor();
    await page.getByRole("button", { name: "Çık", exact: true }).click();
    await page.getByRole("tab", { name: "Kelimeler" }).click();
    await page.getByRole("button", { name: "Atlasworda kelime ayrıntıları", exact: false }).click();
    const info = page.getByRole("dialog");
    const token = info.locator("[data-word=acquire]").first();
    await token.hover();
    const definition = page.getByRole("dialog", { name: "Kelime bilgisi" });
    await definition.getByText("elde etmek", { exact: true }).waitFor();
    await page.mouse.move(2, 2);
    await definition.waitFor({ state: "hidden" });
    evidence.publishedTooltip = true;
    await page.goto(new URL("#game", page.url()).href);
    assert.equal(writes, 0);
    evidence.practice = true;
  } finally {
    page.off("request", monitor);
  }
}

async function playAssessment(page, second) {
  const root = "/api/learning/online";
  const pairs = new Map(practice.map(({ word, meaning }) => [word, meaning]));
  const response = (p, method) =>
    p.waitForResponse(
      (r) => new URL(r.url()).pathname.startsWith(root) && r.request().method() === method,
    );
  await page.goto(origin + "#library");
  await page.getByRole("tab", { name: "Günlük Plan" }).click();
  await page.getByText("Hazır: 20 / 20", { exact: true }).waitFor();
  await page.getByRole("button", { name: "1. günün kelimeleriyle çalış" }).click();
  const startBodies = [];
  const startRoute = `**${root}`;
  await page.route(startRoute, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    startBodies.push(route.request().postData());
    if (startBodies.length === 1)
      return route.fulfill({ status: 503, json: { error: "Synthetic cold start" } });
    if (startBodies.length === 2) {
      const committed = await route.fetch();
      assert.ok(committed.ok());
      return route.abort("failed");
    }
    return route.continue();
  });
  const opening = page.waitForResponse(
    (r) => r.ok() && new URL(r.url()).pathname === root && r.request().method() === "POST",
  );
  const assignment = page.waitForResponse(
    (r) => r.url().endsWith("/api/account/plan") && r.request().method() === "PUT",
  );
  const picker = page.getByRole("dialog", { name: "Nasıl çalışmak istersin?" });
  await picker.getByRole("button", { name: "Çalışmaya başla · 20 kelime", exact: true }).click();
  const saveResponse = await assignment;
  assert.equal(saveResponse.status(), 200);
  const saved = await saveResponse.json();
  assert.equal(saved.owner, owner);
  assert.equal(saved.revision, 1);
  assert.equal(saved.plan.groups.find(({ day }) => day === 1)?.words.length, 20);
  const started = await opening;
  assert.equal(started.status(), 200);
  await page.unroute(startRoute);
  assert.equal(startBodies.length, 3);
  assert.equal(new Set(startBodies).size, 1);
  const start = started.request().postDataJSON();
  assert.equal(start.dayStudy, true);
  assert.equal(start.day, 1);
  assert.deepEqual([...start.words].sort(), [...saved.plan.groups[0].words].sort());
  const reread = second.waitForResponse(
    (r) => r.url().endsWith("/api/account/plan") && r.request().method() === "GET",
  );
  await second.reload();
  assert.deepEqual(await (await reread).json(), saved);
  console.log(
    "PASS projected 20-word day saved once, started from the picker and read on an independent device",
  );
  let view = await started.json();
  assert.equal(view.total, 20);
  await page.getByRole("button", { name: "Ara ver", exact: true }).click();
  await page.waitForURL("**/#home");
  await page.locator(".focused-home-shell").waitFor();
  let resumeMs;
  await page.route(
    `**${root}**`,
    async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET" || url.pathname !== root) return route.continue();
      const startedAt = performance.now();
      const reply = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 1700));
      resumeMs = performance.now() - startedAt;
      await route.fulfill({ response: reply });
    },
    { times: 1 },
  );
  const resumed = response(page, "GET");
  await page.goto(new URL("?assessment-resume=local#game", origin).href);
  const reloaded = await (await resumed).json();
  assert.deepEqual(reloaded.current ?? reloaded, view);
  assert.ok(resumeMs >= 1500);
  console.log(
    `PASS online start 503/lost response retained one command; delayed active read ${Math.round(resumeMs)} ms`,
  );
  evidence.pauseResume = true;
  const phases = new Set();
  const board = () => page.locator("[data-phase]");
  const byText = (text) => board().getByRole("button", { name: text, exact: true });
  const shown = new Set();
  const next = () => byText("Devam et");
  let interruption = false;
  let examplesChecked = false;
  let groupExamplesChecked = false;
  let finalExamplesChecked = false;
  let finalContexts = 0;
  let finalOffline = false;
  const lookupPath = "/api/dictionary/turkish/context";
  const promptWord = () => board().locator('#question-sentence [data-word="harbor"]');
  const definition = page.getByRole("dialog", { name: "Kelime bilgisi" });
  let provedLookup;
  async function lookupFromPrompt(action) {
    const received = page.waitForResponse((r) => new URL(r.url()).pathname === lookupPath);
    await action(promptWord());
    const reply = await received;
    assert.equal(reply.status(), 200, "Scoped dictionary lookup must authorize the visible token");
    await definition.getByText("liman", { exact: true }).first().waitFor();
    const req = reply.request();
    const headers = await req.allHeaders();
    const body = req.postDataJSON();
    await promptWord().press("Escape");
    await definition.waitFor({ state: "hidden" });
    return { body, headers: { authorization: headers.authorization } };
  }
  const lookup = (body, headers) =>
    page.request.post(new URL(lookupPath, origin).href, { data: body, headers });

  async function singleExample() {
    const explanation = board().locator("#answer-explanation > summary");
    if (!(await board().locator("#answer-explanation[open]").count())) {
      await explanation.click();
    }
    const contents = board().locator("#answer-explanation[open]");
    assert.equal(await contents.locator("summary").count(), 1);
    assert.equal(await contents.locator("li").count(), 0);
    assert.equal(await contents.getByText("EXAMPLE SENTENCE", { exact: true }).count(), 1);
    assert.match(await contents.textContent(), /örneği/);
  }

  const section = page.locator("section[data-phase][data-group]");
  const firstPick = (side) =>
    board().locator(`button[data-matching-side=${side}]:not(.bg-emerald-50)`);
  assert.equal(view.training.dailyFinal, true);
  let stored;
  let holdCompletion;
  const finalRoute = `**${root}/${view.id}`;
  let captureFinal = false;
  let terminalCommand;
  let holdFinalWrites = false;
  let recoverForLookup = false;
  const journalKey = "atlas-training-journal-v1/" + owner + "/" + view.id;
  let continuedFinalWrites;
  const finalWrites = new Promise((resolve) => {
    continuedFinalWrites = resolve;
  });
  await page.route(finalRoute, async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    if (holdFinalWrites) await finalWrites;
    if (recoverForLookup && !captureFinal) {
      const pending = await page.evaluate((key) => {
        const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
        return raw ? JSON.parse(raw).steps.length : 0;
      }, journalKey);
      const reply = await route.fetch();
      const remaining = pending - (req.postDataJSON().training?.length ?? 0);
      if (reply.ok() && remaining > 0 && remaining < 48) {
        holdFinalWrites = true;
        recoverForLookup = false;
      }
      return route.fulfill({ response: reply });
    }
    if (!captureFinal) return route.continue();
    const command = req.postDataJSON().command;
    if (terminalCommand === command) return route.abort("failed");
    const reply = await route.fetch();
    const receipt = await reply.json();
    if (receipt.status !== "complete") return route.fulfill({ response: reply });
    terminalCommand = command;
    stored = receipt;
    // PostgreSQL committed. The browser must keep its provisional screen until it can verify.
    await new Promise((resolve) => {
      holdCompletion = resolve;
    });
    return route.abort("failed").catch(() => {});
  });
  for (let step = 0; step < 400; step++) {
    const phase = await section.getAttribute("data-phase");
    const group = Number(await section.getAttribute("data-group"));
    if (phase === "complete") break;
    phases.add(group + "/" + phase);
    if (!shown.has(phase)) {
      shown.add(phase);
      await captureParity(page, phase);
    }
    if (phase === "final-matching" && !finalOffline) {
      await page.context().setOffline(true);
      finalOffline = true;
    }
    if (phase === "flashcards") {
      await byText("Kartı çevir ve anlamı göster").click();
      if (!examplesChecked) {
        const detail = board().locator(".lesson-flash-details");
        await detail.locator("#word-example").waitFor({ state: "attached" });
        assert.equal(await detail.locator("#word-example").count(), 1);
        assert.equal(await detail.locator("#word-example").isVisible(), false);
        await detail.locator("summary").click();
        await detail
          .getByText(/Sentetik anlam.*örneği/)
          .first()
          .waitFor();
        assert.equal(await detail.locator("summary").count(), 1);
        await detail.locator("summary").click();
        examplesChecked = true;
      }
      await board().locator("#flashcard-next").click();
      continue;
    }
    if (phase.endsWith("matching")) {
      const proceed = board().locator("#matching-next");
      if (await proceed.isVisible()) {
        await proceed.click();
        continue;
      }
      const left = firstPick("left").first();
      const rightFor = (text) =>
        board()
          .locator("button[data-matching-side=right]")
          .filter({ has: page.getByText(text, { exact: true }) });
      const pair = async () => {
        const word = (await left.textContent()).trim();
        const right = rightFor(pairs.get(word));
        await left.click();
        assert.equal(await left.getAttribute("aria-pressed"), "true");
        assert.ok(await right.isEnabled());
        await right.click();
        await right.and(board().locator(".bg-emerald-50")).waitFor();
      };
      if (!interruption) {
        interruption = true;
        await page.context().setOffline(true);
        try {
          const position = (await left.textContent()).trim();
          await pair();
          assert.notEqual((await left.textContent()).trim(), position);
          await pair();
          assert.equal(
            await page.getByRole("heading", { name: "Çevrimiçi görev açılamadı" }).count(),
            0,
          );
          const initial = response(second, "GET");
          await second.goto(origin + "#game");
          const whileOffline = (await (await initial).json()).current;
          assert.equal(whileOffline.id, view.id);
          // The other device did not receive either offline pair.
          assert.ok(
            whileOffline.phase === "flashcards" ||
              (whileOffline.phase === "matching" && whileOffline.done === 0),
          );
          const replay = page.waitForResponse(async (reply) => {
            if (
              !reply.ok() ||
              reply.request().method() !== "POST" ||
              new URL(reply.url()).pathname !== `${root}/${view.id}`
            )
              return false;
            const confirmed = await reply.json();
            return confirmed.phase === "matching" && confirmed.done === 2;
          });
          await page.context().setOffline(false);
          const confirmed = await (await replay).json();
          assert.ok(confirmed.revision > whileOffline.revision);
          assert.equal(confirmed.done, 2);
          const reread = response(second, "GET");
          await second.reload();
          const latest = (await (await reread).json()).current;
          assert.equal(latest.revision, confirmed.revision);
          assert.equal(latest.done, 2);
        } finally {
          await page.context().setOffline(false);
        }
      } else {
        await pair();
      }
      continue;
    }
    const options = board().locator("#question-choices button");
    const prompt = (await board().locator("#question-sentence h2").textContent()).trim();
    if (!phase.endsWith("context")) {
      assert.equal(
        await board().locator("#question-sentence [data-testid=sentence-word]").count(),
        0,
      );
    }
    const verifyContext = phase === "context" && !groupExamplesChecked;
    const verifyFinal = phase === "final-context" && !finalExamplesChecked;
    if (verifyFinal) {
      // Reconnect, allowing enough of the offline journal to be written to fit
      // one bounded dictionary request. Keep the remaining actions local.
      recoverForLookup = true;
      await page.context().setOffline(false);
      await page.waitForFunction((key) => {
        const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
        const pending = raw ? JSON.parse(raw).steps.length : 0;
        return pending > 0 && pending < 48;
      }, journalKey);
      assert.ok(holdFinalWrites, "The visible final question must still be ahead of PostgreSQL");
    }
    if (verifyContext || verifyFinal) {
      const { body, headers } = await lookupFromPrompt((word) =>
        verifyContext ? word.hover() : word.focus(),
      );
      assert.equal(body.question.phase, phase);
      if (verifyFinal)
        assert.ok(body.steps.length > 0, "Final lookup should replay unacknowledged actions");
      const denied = [
        [body, { authorization: "Bearer " + outsiderToken }, 409],
        [{ ...body, word: "airport" }, headers, 409],
        [{ ...body, word: "near harbor" }, headers, 400],
        [{ ...body, word: "compass" }, headers, 409],
        [{ ...body, question: { ...body.question, wordId: crypto.randomUUID() } }, headers, 409],
      ];
      for (const [request, credentials, status] of denied)
        assert.equal((await lookup(request, credentials)).status(), status);
      provedLookup = { body, headers };
    }
    const text = phase.endsWith("context")
      ? practice[Number(prompt.match(/^Marker (\d+)/)?.[1])].word
      : pairs.get(prompt);
    await options.filter({ has: page.getByText(text, { exact: true }) }).click();
    await options
      .filter({ has: page.getByText(text, { exact: true }) })
      .and(board().locator(".bg-emerald-50"))
      .waitFor();
    if (verifyContext || verifyFinal) await lookupFromPrompt((word) => word.focus());
    if (verifyContext) {
      await board().locator("#answer-explanation > summary").click();
      const own = board().locator("#answer-explanation [data-headword=true]").first();
      await own.focus();
      const definition = page.getByRole("dialog", { name: "Kelime bilgisi" });
      assert.match(await definition.textContent(), /Sentetik anlam/);
      await own.press("Escape");
      await definition.waitFor({ state: "hidden" });
      await singleExample();
      groupExamplesChecked = true;
    }
    if (verifyFinal) {
      await singleExample();
      finalExamplesChecked = true;
    }
    if (phase.startsWith("final-")) await byText("Kolay hatırladım").click();
    if (phase === "final-context") finalContexts++;
    await next().click();
  }
  await board().locator("[data-result-pending]").waitFor();
  assert.equal(
    await board().getByRole("progressbar", { name: "İlk denemede doğruluk" }).count(),
    0,
  );
  const beforeFinalSave = response(second, "GET");
  await second.reload();
  const deviceWhileOffline = (await (await beforeFinalSave).json()).current;
  assert.equal(deviceWhileOffline?.id, view.id);
  assert.equal(deviceWhileOffline.status, "active");
  assert.equal(deviceWhileOffline.results, undefined);
  assert.equal(finalContexts, 20);
  captureFinal = true;
  holdFinalWrites = false;
  continuedFinalWrites();
  await page.context().setOffline(false);
  for (let poll = 0; !stored && poll < 150; poll++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(stored?.status, "complete");
  assert.ok(provedLookup);
  assert.equal((await lookup(provedLookup.body, provedLookup.headers)).status(), 409);
  console.log(
    "PASS scoped dictionary before and after context and final, unacknowledged journal, cached-token isolation, protected choices and terminal session",
  );
  await page.unroute(finalRoute);
  holdCompletion?.();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const receiptMatches = (url) =>
    url.pathname === root && url.searchParams.get("receipt") === view.id;
  let receiptMs;
  await page.route(
    receiptMatches,
    async (route) => {
      const start = performance.now();
      const reply = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 1700));
      receiptMs = performance.now() - start;
      await route.fulfill({ response: reply });
    },
    { times: 1 },
  );
  const resultRead = page.waitForResponse((r) => r.ok() && receiptMatches(new URL(r.url())));
  await page.reload();
  assert.deepEqual(await (await resultRead).json(), { current: stored, receiptChecked: true });
  assert.ok(receiptMs >= 1500);
  console.log(`PASS daily result recovered with one receipt read in ${Math.round(receiptMs)} ms`);
  await page.getByRole("heading", { name: "Değerlendirme tamamlandı" }).waitFor();
  assert.equal(stored.results.length, 20);
  assert.ok(stored.results.every(({ score }) => score === 100));
  const gauge = board().getByRole("progressbar", {
    name: "İlk denemede doğruluk",
    exact: true,
  });
  await gauge.waitFor();
  assert.equal(
    await gauge.getAttribute("aria-valuenow"),
    String(Math.round((stored.resultTotals.correct * 100) / stored.resultTotals.total)),
  );
  if (visuals) {
    await gauge.screenshot({
      path: join(visuals, "ranked-01-during.png"),
      animations: "allow",
    });
    const trace = await gauge.locator(".atlas-result-gauge__fill").evaluate(async (fill) => {
      const animation = fill.getAnimations()[0];
      if (!animation) return null;
      const start = getComputedStyle(fill).strokeDasharray;
      await animation.finished;
      return {
        start,
        end: getComputedStyle(fill).strokeDasharray,
        duration: animation.effect.getTiming().duration,
      };
    });
    assert.ok(trace);
    assert.equal(trace.duration, 600);
    assert.notEqual(trace.start, trace.end);
    await gauge.screenshot({
      path: join(visuals, "ranked-02-settled.png"),
      animations: "allow",
    });
    await writeFile(join(visuals, "ranked-ring.json"), JSON.stringify(trace, null, 2));
  }
  const resultGroup = board()
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Öğrenilen kelimeler", exact: true }) });
  assert.equal(await resultGroup.locator("li").count(), 20);
  await captureParity(page, "result");
  await page.evaluate(() => localStorage.setItem("yds-atlas-language", "en"));
  await page.reload();
  await page.getByRole("heading", { name: "Assessment complete", exact: true }).waitFor();
  if (visuals)
    await page.screenshot({
      path: join(visuals, "result-desktop-en.png"),
      animations: "disabled",
    });
  evidence.englishResult = true;
  await page.evaluate(() => localStorage.setItem("yds-atlas-language", "tr"));
  await page.reload();
  await page.getByRole("heading", { name: "Değerlendirme tamamlandı", exact: true }).waitFor();
  view = stored;
  for (const phase of ["flashcards", "matching", "meaning", "context"])
    for (let group = 1; group <= 4; group++) assert.ok(phases.has(group + "/" + phase));
  for (const phase of ["final-matching", "final-meaning", "final-context"])
    assert.ok(phases.has("4/" + phase));
  assert.equal(view.status, "complete");
  assert.equal(view.results.length, 20);
  assert.ok(view.results.every(({ score }) => score === 100));
  assert.ok(
    interruption && finalOffline && examplesChecked && finalExamplesChecked && groupExamplesChecked,
  );
  const accountResponse = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/account" && r.request().method() === "GET",
  );
  const dashboardResponse = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/account/dashboard" && r.request().method() === "GET",
  );
  await board().getByRole("button", { name: "Ana Sayfa", exact: true }).click();
  const account = await (await accountResponse).json();
  const dashboardReply = await dashboardResponse;
  assert.equal(dashboardReply.status(), 200);
  const dashboard = await dashboardReply.json();
  assert.equal(dashboard.goal, 20);
  assert.equal(dashboard.todayCount, 20);
  assert.equal(dashboard.days[dashboard.today], "completed");
  assert.equal(dashboard.counts.learned, 20);
  await page.locator('.focused-goal [role="progressbar"][aria-valuetext^="20 / 20 "]').waitFor();
  assert.equal(new Set(account.progress.map(({ word_id }) => word_id)).size, 20);
  assert.equal(account.completedDays[0]?.goal, 20);
  assert.equal(account.session?.snapshot.id, view.id);
  assert.equal(account.session?.snapshot.saved, true);
  evidence.phases = [...shown];
  if (visuals)
    await writeFile(join(visuals, "ranked-geometry.json"), JSON.stringify(evidence, null, 2));
  await writeFile(report, JSON.stringify({ sessionId: view.id }));
}

await verify();
