import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loopbackBrowser } from "../../../frontend/config/playwright/loopback.ts";
import { distribution, playRanked, root } from "./learning-mvp-journey.mjs";

let input = "";
for await (const part of process.stdin) input += part;
const { origin, credentials, token, deck, report } = JSON.parse(input);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+\/$/);
const { chromium } = createRequire(new URL("../../../frontend/package.json", import.meta.url))(
  "@playwright/test",
);
const browser = await chromium.launch({ ...loopbackBrowser.launchOptions, channel: "chrome" });
const cases = [];
let cancelledId;
let reviewWrites = 0;

const at = (response, method, path) =>
  response.request().method() === method && new URL(response.url()).pathname === path;
const delay = (time) => new Promise((resolve) => setTimeout(resolve, time));
const exact = (name) => ({ name, exact: true });
const sorted = (words) => words.map(({ id }) => id).sort();

try {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => {
    const scroll = window.scrollTo.bind(window);
    window.lessonScrolls = 0;
    window.scrollTo = (...args) => {
      if (document.querySelector("section[data-phase][data-group]")) window.lessonScrolls++;
      scroll(...args);
    };
  });

  let blockedAi = 0;
  let allowPreparation = false;
  await page.route("**/api/ai/**", (route) => {
    if (allowPreparation && new URL(route.request().url()).pathname === "/api/ai/words/complete")
      return route.continue();
    blockedAi++;
    return route.abort();
  });
  await page.goto(`${origin}#login`);
  const login = page.getByRole("form", exact("Hesap giriş formu"));
  await login.getByLabel("E-posta adresi").fill(credentials.email);
  await login.getByLabel("Şifre", { exact: true }).fill(credentials.password);
  await login.getByRole("button", exact("Giriş yap")).click();
  await page.getByRole("button", exact("Hesabım")).waitFor();
  const first = page.locator("#atlas-card-flip");
  const selection = page.locator("[data-study-picker]");
  const done = page.getByRole("heading", exact("Değerlendirme tamamlandı"));
  const go = async (screen) => {
    const url = `${origin}#${screen}`;
    if (page.url() === url) await page.reload();
    else await page.goto(url);
  };
  const library = async () => {
    await go("library");
    await page.getByRole("tab", exact("Günlük Plan")).click();
  };
  async function pick(day, count, label) {
    await library();
    const card = page.locator(`[data-day-card="${day}"]`);
    await card.getByRole("button", exact(`${day}. günün kelimeleriyle çalış`)).click();
    const button = selection.getByRole("button", exact(`${label} · ${count} kelime`));
    await button.waitFor();
    return button;
  }
  async function open(button, { batch, day, expectedIds, count }) {
    const response = page.waitForResponse((reply) => at(reply, "POST", root));
    const begun = performance.now();
    await button.click();
    const reply = await response;
    assert.equal(reply.status(), 200);
    const command = reply.request().postDataJSON();
    assert.equal(command.batchSize, batch);
    assert.equal(command.day, day);
    assert.equal(command.dayStudy, day ? true : undefined);
    assert.equal(command.personalStudy, day ? undefined : true);
    assert.equal(command.words.length, count);
    if (expectedIds) assert.deepEqual([...command.words].sort(), expectedIds);
    const view = await reply.json();
    assert.equal(view.training.dailyFinal, true);
    assert.equal(view.training.words.length, count);
    assert.equal(view.training.assessment, undefined);
    assert.equal(view.training.scoreChanges, undefined);
    assert.equal(view.training.id, undefined);
    await first.waitFor();
    await page.evaluate(() => {
      window.lessonScrolls = 0;
    });

    return {
      view,
      openMs: Math.round(performance.now() - begun),
      words: deck.filter((w) => command.words.includes(w.id)),
    };
  }
  async function finish(name, setup, options = {}) {
    const { view, openMs, words } = setup;
    const path = `${root}/${view.id}`;
    const routeMatch = `**${path}`;
    const imposedMs = options.imposedMs ?? 0;
    const batchRtt = [];
    const wireRtt = [];
    let approved;
    const activeAcknowledgements = [];
    let requests = 0;
    let resumedSnapshot = false;
    const waitResume = () => {
      resumedSnapshot = true;
    };
    await page.route(routeMatch, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      assert.ok(route.request().postDataJSON().training?.length);
      requests++;
      const began = performance.now();
      let response;
      try {
        response = await route.fetch();
      } catch (error) {
        if (!options.disconnect) throw error;
        return route.abort("failed").catch(() => {});
      }
      assert.equal(response.status(), 200);
      batchRtt.push(performance.now() - began);
      const visible = await response.json();
      if (imposedMs) await delay(imposedMs);
      wireRtt.push(performance.now() - began);
      if (visible.status === "complete")
        approved = { at: performance.now(), results: visible.results };
      try {
        await route.fulfill({ response });
        if (visible.status === "active") activeAcknowledgements.push(performance.now());
      } catch (error) {
        if (!options.disconnect) throw error;
      }
    });
    const played = await playRanked(page, deck, words, { ...options, afterResume: waitResume });
    const resultAt = performance.now();
    const pendingSeen = await page.locator("[data-result-pending]").isVisible();
    if (imposedMs) {
      assert.ok(pendingSeen);
      assert.equal(await page.getByRole("progressbar", exact("İlk denemede doğruluk")).count(), 0);
    }
    await done.waitFor({ timeout: 70000 });
    assert.ok(approved);
    assert.deepEqual(
      approved.results
        .map(({ word, score }) => ({ word, score }))
        .sort((a, b) => a.word.localeCompare(b.word)),
      played.expected,
    );
    const acknowledgedWhileActive = activeAcknowledgements.filter((at) => at <= resultAt).length;
    assert.ok(acknowledgedWhileActive > 0);
    const forcedLessonScrolls = await page.evaluate(() => window.lessonScrolls);
    assert.equal(forcedLessonScrolls, 0, "Course updates must leave scrolling to the learner");

    const training = distribution(
      played.measure.filter((step) => !step.phase.startsWith("final-")).map((step) => step.ms),
    );
    const final = distribution(
      played.measure.filter((step) => step.phase.startsWith("final-")).map((step) => step.ms),
    );
    cases.push({
      name,
      id: view.id,
      expected: played.expected,
      imposedMs,
      openMs,
      gameWaits: 0,
      forcedLessonScrolls,
      training,
      final,
      groups: played.groups,
      officialConfirmAfterScreenMs: Math.max(0, Math.round(approved.at - resultAt)),
      localResultMs: Math.round(played.measure.at(-1).ms * 10) / 10,
      acknowledgedWhileActive,
      requests,
      fixtureApiRtt: distribution(batchRtt),
      observedRtt: distribution(wireRtt),
      wrongPair: played.wrongPair,
      wrongAnswer: played.wrongAnswer,
      confidenceCounts: played.confidenceCounts,
      offlinePairs: played.offlinePairs,
      reloadResumed: resumedSnapshot && played.reloaded,
      rawUi: played.measure,
      rawApiMs: batchRtt,
    });
    await page.unroute(routeMatch);
    await page
      .locator("section[data-phase=complete]")
      .getByRole("button", exact("Ana Sayfa"))
      .click();
    await page.waitForURL("**/#home");
  }

  let start = await pick(2, 2, "Hazırlarla başla");
  const partial = await open(start, {
    batch: 5,
    day: 2,
    expectedIds: sorted(deck.slice(2, 4)),
    count: 2,
  });
  await finish("daily-partial", partial, { uniformConfidence: 0 });

  start = await pick(1, 2, "Çalışmaya başla");
  const past = await open(start, {
    batch: 5,
    day: 1,
    expectedIds: sorted(deck.slice(0, 2)),
    count: 2,
  });
  await finish("historical-day", past, { uniformConfidence: 2 });

  await go("game");
  const hardStart = page.locator("#task-start");
  const cancelled = await open(hardStart, { batch: 5, count: 11 });
  cancelledId = cancelled.view.id;
  await page.getByRole("button", exact("İptal et")).click();
  const cancel = page.waitForResponse((reply) => at(reply, "POST", `${root}/${cancelledId}`));
  await page.getByRole("button", exact("Görevi iptal et")).click();
  assert.equal((await (await cancel).json()).status, "cancelled");
  await go("home");
  await go("game");
  const hard = await open(hardStart, { batch: 5, count: 11 });
  assert.ok(deck.slice(4, 7).every((w) => hard.words.some(({ id }) => id === w.id)));
  await finish("hard-priority", hard, { uniformConfidence: 0 });
  assert.deepEqual(cases.at(-1).groups, [5, 5, 1]);

  await go("game");
  let importWrites = 0;
  const monitorImport = (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/words") && request.method() !== "GET")
      importWrites++;
  };
  page.on("request", monitorImport);
  const picked = deck.slice(2, 13);
  await page.getByRole("tab", exact("Kendi listem")).click();
  await page.getByLabel("İngilizce kelime listesi").fill(picked.map((w) => w.word).join("\n"));
  await page.getByRole("button", exact("Yazımı kontrol et")).click();
  const acceptList = page.locator("#import-accept");
  await acceptList.waitFor();
  const corrections = page.getByRole("button", exact("Bu yazımı kullan"));
  while (await corrections.count()) await corrections.first().click();
  await acceptList.click();
  await page.getByText(/11 kelime hazır[.]/i).waitFor();
  assert.equal(importWrites, 0);
  page.off("request", monitorImport);
  await page.locator("#task-batch-10").click();
  const custom = await open(page.locator("#task-start"), {
    batch: 10,
    count: 11,
    expectedIds: sorted(picked),
  });
  await finish("own-selection", custom, { imposedMs: 2000, challenge: true, disconnect: true });
  assert.deepEqual(cases.at(-1).groups, [10, 1]);
  assert.ok(cases.at(-1).reloadResumed);

  const added = [
    { word: "Clarify", meaning: "netleştirmek" },
    { word: "Verify", meaning: "doğrulamak" },
    { word: "Hello", meaning: "merhaba" },
    { word: "Hi", meaning: "selam" },
    { word: "Consolidate", meaning: "birleştirmek" },
  ];
  const headers = { Authorization: "Bearer " + token };
  await go("library");
  await page.getByRole("button", exact("Kelime ekle")).first().waitFor();
  for (const [index, input] of added.entries()) {
    const order = deck.length;
    let response;
    if (index < 2) {
      response = await page.request.post(origin + "api/words", {
        headers,
        data: {
          word: input.word,
          meanings: [input.meaning],
          partOfSpeech: "Verb",
          cefr: "B2",
          examples: ["easy", "easy", "medium", "yds", "yds"].map((difficulty, slot) => ({
            difficulty,
            sentence:
              "Marker " + order + " asks us to " + input.word.toLowerCase() + " item " + slot + ".",
            translation: input.meaning + " · " + slot,
            translationFocus: [input.meaning],
          })),
        },
      });
    } else {
      await page.getByRole("button", exact("Kelime ekle")).first().click();
      const editor = page.getByRole("dialog", exact("Yeni kelime ekle"));
      await editor.getByRole("textbox", { name: /İngilizce kelime/ }).fill(input.word);
      await editor.getByRole("textbox", { name: /Türkçe anlam/ }).fill(input.meaning);
      const saved = page.waitForResponse((reply) => at(reply, "POST", "/api/words"));
      await editor.getByRole("button", exact("Manuel kaydet")).click();
      response = await saved;
      await editor.waitFor({ state: "hidden" });
    }
    assert.ok(response.ok());
    const entry = await response.json();
    assert.equal(entry.word, input.word);
    deck.push({ ...input, id: entry.id, index: order });
  }
  const addedWords = deck.slice(-5);
  const planPath = origin + "api/account/plan";
  const read = await page.request.get(planPath, { headers });
  assert.ok(read.ok());
  const { plan, owner, revision } = await read.json();
  const prepared = addedWords.map(({ id }) => id);
  const write = await page.request.put(planPath, {
    headers,
    data: {
      owner,
      revision,
      command: crypto.randomUUID(),
      plan: { ...plan, groups: [...plan.groups, { day: 4, words: prepared }] },
    },
  });
  assert.ok(write.ok());
  await pick(4, 2, "Hazırlarla başla");
  allowPreparation = true;
  const generation = page.waitForResponse((reply) => at(reply, "POST", "/api/ai/words/complete"));
  await selection.getByRole("button", exact("3 eksik kelimeyi AI ile tamamla")).click();
  const filled = await generation;
  assert.equal(filled.status(), 200);
  assert.deepEqual(filled.request().postDataJSON().words.sort(), ["Consolidate", "Hello", "Hi"]);
  await selection.getByText("Günün kelime içerikleri tamamlandı.", { exact: true }).waitFor();
  allowPreparation = false;
  const aiReady = await open(selection.getByRole("button", exact("Çalışmaya başla · 5 kelime")), {
    batch: 5,
    day: 4,
    expectedIds: [...prepared].sort(),
    count: 5,
  });
  await finish("prepared-day", aiReady, { uniformConfidence: 2 });
  const next = await open(await pick(1, 2, "Çalışmaya başla"), {
    batch: 5,
    day: 1,
    count: 2,
    expectedIds: sorted(deck.slice(0, 2)),
  });
  await page.getByRole("button", exact("İptal et")).click();
  const closed = page.waitForResponse((reply) => at(reply, "POST", root + "/" + next.view.id));
  await page.getByRole("button", exact("Görevi iptal et")).click();
  assert.equal((await (await closed).json()).status, "cancelled");

  const countWrites = (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/learning") && request.method() !== "GET")
      reviewWrites++;
  };
  await library();
  page.on("request", countWrites);
  await page.getByRole("button", exact("1. günün kelimelerini puansız tekrar et")).click();
  const review = page.locator("#day-review");
  await review.waitFor();
  await page.context().setOffline(true);
  for (let step = 0; step < 10; step++) {
    if (await review.getByText("Tüm kelimeleri tekrar ettin!").isVisible()) break;
    const next = review.locator("#matching-next");
    if (await next.isVisible()) {
      await next.click();
      continue;
    }
    const left = review.locator("button[data-matching-side=left]:not(.bg-emerald-50)").first();
    const current = ((await left.textContent()) ?? "").trim().toLowerCase();
    const meaning = deck.find((w) => w.word === current)?.meaning;
    assert.ok(meaning);
    const right = review
      .locator("button[data-matching-side=right]")
      .filter({ has: page.getByText(meaning, { exact: true }) });
    await left.click();
    await right.click();
  }
  await review.getByText("Tüm kelimeleri tekrar ettin!").waitFor();
  await page.context().setOffline(false);
  page.off("request", countWrites);
  assert.equal(reviewWrites, 0);
  assert.equal(blockedAi, 0);
  await writeFile(
    report,
    JSON.stringify({ cases, cancelledId, reviewWrites, prepared, nextId: next.view.id }),
  );
} catch (error) {
  console.error(
    "Learning MVP UI stage",
    cases.map(({ name }) => name),
    error,
  );
  throw error;
} finally {
  await browser.close();
}
