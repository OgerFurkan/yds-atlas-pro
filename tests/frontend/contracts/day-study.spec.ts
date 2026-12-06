import { expect, type Page, test } from "../../../frontend/config/playwright/test-fixtures";
import type { OnlineView } from "../../../packages/shared/src/index";
import { incompleteDayWords, installDayStudyMock, readyDayWords } from "../fixtures/day-study-mock";

import { dayStudyFallbackWords } from "../fixtures/day-study-words";

const prepare = "1. günü hazırla ve çalış";
const study = "1. günün kelimeleriyle çalış";
const flashcard = "Kartı çevir ve anlamı göster";
const dayTitle = "Gün 1 · Günlük Plan";

async function openPlan(page: Page) {
  await page.goto("/#library");
  await page.getByRole("tab", { name: "Günlük Plan" }).click();
}

test("a new ranked task waits for the scores recorded by the previous day", async ({ page }) => {
  const [first, second, remaining] = readyDayWords;
  const fixture = await installDayStudyMock(page, {
    words: [first, second, remaining],
    online: true,
  });
  const completed: OnlineView = {
    id: "f17e0000-0000-4000-8000-000000000998",
    revision: 9,
    status: "complete",
    phase: "complete",
    day: 1,
    total: 2,
    done: 2,
    group: 1,
    batchSize: 5,
    groupMatching: true,
    finalMatching: true,
    results: [first, second].map(({ word, meanings }) => ({
      word,
      meaning: meanings[0],
      score: 100,
    })),
  };
  let finished = false;
  const refresh = Promise.withResolvers<void>();
  const refreshRequested = Promise.withResolvers<void>();
  const starts: string[][] = [];
  await page.route("**/api/words", async (route) => {
    if (!finished) return route.fallback();
    refreshRequested.resolve();
    await refresh.promise;
    return route.fulfill({ json: fixture.words });
  });
  await page.route("**/api/learning/online**", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { current: finished ? completed : null, receiptChecked: true },
      });
    const { words } = route.request().postDataJSON();
    starts.push(words);
    if (words.some((id: string) => id !== remaining.id))
      return route.fulfill({
        status: 400,
        json: { code: "INVALID_ASSESSMENT", error: "Geçersiz" },
      });
    return route.fulfill({
      json: {
        ...completed,
        id: "f17e0000-0000-4000-8000-000000000997",
        status: "active",
        phase: "flashcards",
        lesson: remaining,
      },
    });
  });
  try {
    await page.goto("/#game");
    const start = page.locator("#task-start");
    await expect(start).toHaveText(/Mevcut 3 kelime/);
    fixture.words[0].score = 100;
    fixture.words[1].score = 100;
    finished = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("heading", { name: "Değerlendirme tamamlandı" })).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Ana Sayfa", exact: true }).click();
    await refreshRequested.promise;
    finished = false;
    await page.evaluate(() => {
      window.location.hash = "game";
    });
    await start.click();
    await expect(start).toHaveText(/Hazırlanıyor/);
    expect(starts).toEqual([]);
    refresh.resolve();
    await expect.poll(() => starts).toEqual([[remaining.id]]);
    await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  } finally {
    refresh.resolve();
  }
});

test("projected words are saved before a selected rated day and known conflicts do not replay", async ({
  page,
}) => {
  const [first, second, ...others] = readyDayWords;
  const preserved = others[0];
  const excluded = others[1];
  let saveStatus = 409;
  const stored = {
    size: 20,
    groups: [{ day: 2, words: [preserved.id] }],
    exclusions: [excluded.id],
  };
  const fixture = await installDayStudyMock(page, {
    words: [first, second, preserved, excluded],
    accountPlan: stored,
    online: true,
    planWrite: () => saveStatus,
  });
  const starts: { words: string[]; day: number; dayStudy: boolean }[] = [];
  await page.route("**/api/learning/online", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    starts.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        id: "f17e0000-0000-4000-8000-000000000998",
        revision: 1,
        status: "active",
        phase: "flashcards",
        step: 0,
        group: 1,
        groups: 1,
        done: 0,
        total: 1,
        day: 1,
        batchSize: 5,
        lesson: first,
      },
    });
  });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  const dialog = page.getByRole("dialog", { name: "Nasıl çalışmak istersin?" });
  await dialog.getByRole("radio", { name: "Kelimeleri kendin seç" }).check();
  await dialog.getByRole("checkbox", { name: new RegExp(first.word) }).check();
  const start = dialog.getByRole("button", { name: "Çalışmaya başla · 1 kelime" });
  await start.click();
  await expect(page.getByText(/Hesap planı değişti/)).toBeVisible();
  await expect(start).toBeEnabled();
  expect(starts).toHaveLength(0);
  saveStatus = 200;
  await start.click();
  await expect.poll(() => starts.length).toBe(1);
  expect(starts[0]).toMatchObject({ words: [first.id], day: 1, dayStudy: true });
  expect(fixture.requests.planWrites).toEqual(
    Array(2).fill({
      ...stored,
      groups: [{ day: 1, words: [first.id, second.id] }, ...stored.groups],
    }),
  );
});

test("a conflicting device plan opens comparison before any rated game or write", async ({
  page,
}) => {
  const [first, second] = readyDayWords;
  const fixture = await installDayStudyMock(page, {
    words: [first, second],
    online: true,
    accountPlan: { size: 20, groups: [{ day: 2, words: [second.id] }], exclusions: [] },
    devicePlan: { size: 20, groups: [{ day: 2, words: [first.id, second.id] }], exclusions: [] },
  });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  await page.getByRole("button", { name: "Çalışmaya başla · 1 kelime" }).click();
  await expect(page.getByRole("dialog", { name: "Cihazdaki planı incele" })).toBeVisible();
  expect(fixture.requests.planWrites).toEqual([]);
});

test("bulk import shows a real save error, retries, and reports incomplete words as saved", async ({
  page,
}) => {
  let status = 502;
  const fixture = await installDayStudyMock(page, {
    words: incompleteDayWords,
    importStatus: () => status,
  });
  await openPlan(page);
  await page.getByRole("button", { name: "1. günü aç, 4 kelimeyi yönet" }).click();
  await page.getByRole("button", { name: "Kelime ekle", exact: true }).click();
  await page.getByRole("menuitem", { name: "Toplu kelime ekle" }).click();
  const bulk = page.getByRole("dialog", { name: "1. güne toplu kelime ekle" });
  await bulk.getByRole("textbox", { name: "İngilizce kelime listesi" }).fill("x".repeat(121));
  await bulk.getByRole("button", { name: "Yazımı kontrol et" }).click();
  await expect(bulk.getByText("Bir kelime en fazla 120 karakter olabilir.")).toBeVisible();
  expect(fixture.requests.imports).toBe(0);
  await bulk
    .getByRole("textbox", { name: "İngilizce kelime listesi" })
    .fill("apple = elma\ntable = masa");
  await bulk.getByRole("button", { name: "Yazımı kontrol et" }).click();
  const save = bulk.getByRole("button", { name: "Manuel kaydet" });
  await save.click();
  const pending = page.getByRole("region", { name: "Bekleyen plan işlemi" });
  await expect(pending.getByRole("status")).toContainText("Sentetik kayıt hatası");
  await expect(pending.getByRole("status")).not.toContainText("LOCAL sentetik test fixture");
  expect(fixture.words).toHaveLength(4);
  status = 200;
  await pending.getByRole("button", { name: "Aynı işlemi yeniden doğrula" }).click();
  await expect(pending).toHaveCount(0);
  await expect(page.getByRole("button", { name: "1. günü aç, 6 kelimeyi yönet" })).toBeVisible();
  expect(fixture.requests.imports).toBe(2);
  expect(fixture.requests.importCommands[1]).toBe(fixture.requests.importCommands[0]);
  expect(fixture.requests.complete).toEqual([]);
  await page.getByRole("button", { name: "1. günü aç, 6 kelimeyi yönet" }).click();
  await page.getByRole("button", { name: "Kelime ekle", exact: true }).click();
  await page.getByRole("menuitem", { name: "Toplu kelime ekle" }).click();
  await bulk.getByRole("textbox", { name: "İngilizce kelime listesi" }).fill("fruit");
  await bulk.getByRole("button", { name: "Yazımı kontrol et" }).click();
  await expect(bulk.getByRole("button", { name: "AI ile tamamla ve ekle (1)" })).toBeEnabled();
  await bulk.getByRole("button", { name: "Manuel kaydet" }).click();
  await expect(bulk).toHaveCount(0);
  await expect(
    page.getByText(/Kütüphaneye 1 kelime eklendi.*1 kelimeyle çalışmak için/),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "1. günü aç, 7 kelimeyi yönet" })).toBeVisible();
  expect(fixture.words.find((word) => word.word.toLowerCase() === "fruit")?.meanings).toEqual([]);
  expect(fixture.requests.complete).toEqual([]);
});

test("a stale offline check is refreshed on focus without starting Gemini", async ({ page }) => {
  await page.clock.install();
  let status = 502;
  const fixture = await installDayStudyMock(page, {
    words: incompleteDayWords,
    health: () => status,
  });
  await openPlan(page);
  await expect(page.getByRole("button", { name: study })).toHaveAccessibleDescription(/HTTP 502/);
  status = 200;
  await page.clock.fastForward(31_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: study }).click();
  await expect(page.getByRole("button", { name: prepare })).toBeEnabled();
  expect(fixture.requests.health).toBe(2);
  expect(fixture.requests.complete).toEqual([]);
});

test("502 and pending health keep the zero-ready day blocked while settings restrict diagnostics", async ({
  page,
}) => {
  let finish = (_status: number) => {};
  const checking = new Promise<number>((resolve) => {
    finish = resolve;
  });
  const fixture = await installDayStudyMock(page, {
    words: incompleteDayWords,
    health: () => checking,
  });
  try {
    await openPlan(page);
    const action = page.getByRole("button", { name: study });
    await expect(action).toBeEnabled();
    await expect(action).toHaveAccessibleDescription(/Gemini bağlantısı kontrol ediliyor/);
    finish(502);
    await expect(action).toHaveAccessibleDescription(/HTTP 502/);
    await expect(action).toBeEnabled();
    await action.click();
    await expect(page.getByRole("button", { name: "Önce eksikleri tamamla" })).toBeDisabled();
    await page.keyboard.press("Escape");
    const settingsButton = page
      .getByRole("button", { name: "Ayarlar", exact: true })
      .filter({ visible: true });
    if (!(await settingsButton.isVisible()))
      await page.getByRole("button", { name: "Menüyü aç" }).click();
    await settingsButton.click();
    const settings = page.getByRole("dialog");
    await expect(settings.getByRole("heading", { name: "Gemini teknik durumu" })).toHaveCount(0);
    await expect(settings.getByText(/HTTP 502/)).toHaveCount(0);
    expect(fixture.requests.health).toBe(1);
    await settings.getByRole("button", { name: "Koyu", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.locator("#daily-day-1-open").click();
    const detail = page.getByRole("dialog", { name: "1. Gün · Kelimeler" });
    await expect(detail.getByRole("button", { name: "Çalış", exact: true })).toBeEnabled();
    await expect(detail.getByRole("status").filter({ hasText: "HTTP 502" })).toHaveCSS(
      "color",
      "rgb(232, 238, 241)",
    );
    expect(await detail.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await detail.getByRole("button", { name: "Kelime bilgilerini tamamla", exact: true }).click();
    await expect(
      page
        .getByRole("dialog", { name: "Kelimeyi düzenle" })
        .getByRole("textbox", { name: "İngilizce kelime" }),
    ).toHaveValue("Assess");
    expect(fixture.requests.complete).toEqual([]);
    expect(fixture.requests.saved).toEqual([]);
    expect(fixture.getSession()).toBeUndefined();
  } finally {
    finish(502);
  }
});

test("20 ready fixture words open a day session without AI and keep its identity after reload", async ({
  page,
}) => {
  const fixture = await installDayStudyMock(page, { words: readyDayWords, health: () => 502 });
  await openPlan(page);
  await expect(page.getByText("Hazır: 20 / 20")).toBeVisible();
  await page.getByRole("button", { name: study }).click();
  await page.getByRole("button", { name: /^(Çalışmaya başla|Hazırlarla başla)/ }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect(page.getByText(dayTitle, { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      fixture
        .getSession()
        ?.words.map((word) => word.id)
        .sort(),
    )
    .toEqual(readyDayWords.map((word) => word.id).sort());
  await page.reload();
  await page.getByRole("button", { name: "Kaldığım yerden devam et" }).click();
  await expect(page.getByText(dayTitle, { exact: true })).toBeVisible();
  expect(fixture.requests.complete).toEqual([]);
  expect(fixture.words).toEqual(readyDayWords);
});

test("one click completes four assigned words without entering the general 20-word setup", async ({
  page,
}) => {
  const fixture = await installDayStudyMock(page, { words: incompleteDayWords, lookup: "assess" });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  await page.getByRole("button", { name: prepare }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect(page.locator("#task-setup-panels")).toHaveCount(0);
  await expect.poll(() => fixture.getSession()?.words.length).toBe(4);
  expect(fixture.requests.complete).toEqual([["Reliable", "Evidence", "Decline"]]);
  expect(fixture.requests.saved).toEqual(incompleteDayWords.map((word) => word.id));
  expect(fixture.words.every((word) => word.score === 0 && word.examples.length === 5)).toBe(true);
});

test("partial readiness is explained and Study runs only the ready words even with AI offline", async ({
  page,
}) => {
  const fixture = await installDayStudyMock(page, {
    words: [readyDayWords[0], ...incompleteDayWords.slice(1)],
    health: () => 502,
  });
  await openPlan(page);
  const action = page.getByRole("button", { name: study });
  await expect(action).toHaveAccessibleDescription(/3 eksik kelime bu çalışmaya alınmayacak/);
  await action.click();
  await page.getByRole("button", { name: /^(Çalışmaya başla|Hazırlarla başla)/ }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect
    .poll(() => fixture.getSession()?.words.map((word) => word.id))
    .toEqual([readyDayWords[0].id]);
  expect(fixture.requests.complete).toEqual([]);
});

async function fixedDayCards(page: Page) {
  const cards = await page.locator("[data-day-card]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }),
  );
  expect(cards.length).toBeGreaterThan(1);
  expect(
    cards.every(
      (card) => Math.abs(card.width - cards[0].width) < 1 && card.height === cards[0].height,
    ),
  ).toBe(true);
  return cards;
}

test("saved progress survives cancellation, late results and reload", async ({ page }) => {
  let release = (_status: number) => {};
  const running = new Promise<number>((resolve) => {
    release = resolve;
  });
  const fixture = await installDayStudyMock(page, {
    words: incompleteDayWords,
    lookup: "assess",
    complete: () => running,
  });
  try {
    await openPlan(page);
    const geometry = await fixedDayCards(page);
    await page.getByRole("button", { name: study }).click();
    await page.getByRole("button", { name: prepare }).click();
    await expect.poll(() => fixture.requests.complete.length).toBe(1);
    await expect(
      page.getByRole("progressbar", { name: "Kelime hazırlama ilerlemesi" }),
    ).toHaveAttribute("aria-valuenow", "1");
    expect(await fixedDayCards(page)).toEqual(geometry);
    await expect(page.getByRole("button", { name: /Hazırlarla başla/ })).toBeDisabled();
    await page.getByRole("button", { name: "Hazırlığı iptal et" }).click();
    release(200);
    await expect(
      page.getByText("Hazırlık iptal edildi. Kaydedilen kelimeler korunuyor."),
    ).toBeVisible();
    await expect(
      page.getByRole("progressbar", { name: "Kelime hazırlama ilerlemesi" }),
    ).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("Escape");
    expect(await fixedDayCards(page)).toEqual(geometry);
    expect(fixture.requests.saved).toEqual([incompleteDayWords[0].id]);
    expect(fixture.getSession()).toBeUndefined();
    await page.reload();
    await page.getByRole("tab", { name: "Günlük Plan" }).click();
    await expect(page.getByRole("button", { name: study })).toBeEnabled();
  } finally {
    release(200);
  }
});

test("a 502 after saving one word leaves partial progress visible and retry opens the same day", async ({
  page,
}) => {
  const fixture = await installDayStudyMock(page, {
    words: incompleteDayWords,
    lookup: "assess",
    complete: (call) => (call === 1 ? 502 : 200),
  });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  await page.getByRole("button", { name: prepare }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Sentetik Gemini hatası \(HTTP 502\)/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Kelime hazırlama ilerlemesi" }),
  ).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByRole("button", { name: /Hazırlarla başla/ })).toBeEnabled();
  expect(fixture.requests.saved).toEqual([incompleteDayWords[0].id]);
  expect(fixture.getSession()).toBeUndefined();
  await page.getByRole("button", { name: "Yeniden dene", exact: true }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect.poll(() => fixture.getSession()?.day).toBe(1);
  expect(fixture.requests.complete).toEqual(Array(2).fill(["Reliable", "Evidence", "Decline"]));
  expect(fixture.requests.saved).toEqual(incompleteDayWords.map((word) => word.id));
});

test("bulk day completion repairs missing translations and preserves the already ready word", async ({
  page,
}) => {
  const [first, second, third] = readyDayWords;
  const legacy = {
    ...first,
    examples: first.examples.map(({ sentence, translation }, index) => ({
      sentence,
      translation: index === 0 ? "" : translation,
    })),
  };
  const fixture = await installDayStudyMock(page, {
    words: [legacy, second, { ...third, examples: [] }],
  });
  await openPlan(page);
  await page.getByRole("button", { name: "2 eksik kelimeyi AI ile tamamla" }).click();
  await expect(page.getByText("Günün kelime içerikleri tamamlandı.").first()).toBeVisible();
  expect(fixture.requests.complete.flat()).toEqual([first.word, third.word]);
  expect(fixture.getSession()).toBeUndefined();
  expect(fixture.words.find(({ id }) => id === second.id)).toEqual(second);
  const repaired = fixture.words.find(({ id }) => id === first.id);
  expect(repaired?.examples.slice(0, 5).map(({ difficulty }) => difficulty)).toEqual([
    "easy",
    "easy",
    "medium",
    "yds",
    "yds",
  ]);
  expect(repaired?.examples.slice(5)).toEqual(legacy.examples);
  expect(repaired?.meanings).toEqual(first.meanings);
  expect(repaired?.score).toEqual(first.score);
});

test("day picker completes Hello, Hi and Consolidate after fresh AI health and retries only gaps", async ({
  page,
}) => {
  const ready = readyDayWords.slice(0, 2);
  const [hello, hi, consolidate] = dayStudyFallbackWords;
  const missing = [
    { ...hello, examples: [] },
    { ...hi, examples: [] },
    { ...consolidate, meanings: [], partOfSpeech: "", examples: [] },
  ];
  const names = missing.map(({ word }) => word);
  let healthStatus = 502;
  const fixture = await installDayStudyMock(page, {
    words: [...ready, ...missing],
    health: () => healthStatus,
    suggestions: (requested, call) =>
      dayStudyFallbackWords
        .filter(({ word }) => requested.includes(word))
        .map((word) =>
          call === 1 && word.word === "Consolidate"
            ? {
                ...word,
                examples: word.examples.map((example, index) =>
                  index === 0 ? { ...example, translationFocus: ["eşleşmeyen vurgu"] } : example,
                ),
              }
            : word,
        ),
  });

  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Ortak kaynaktan tamamla (3)" }).click();
  const issue = dialog.getByRole("alert");
  await expect(issue).toContainText(
    "Ortak kaynakta bu anlama uygun doğrulanmış örnekler bulunamadı.",
  );
  for (const word of names) await expect(issue).toContainText(word);
  expect(fixture.requests.complete).toEqual([]);
  expect(fixture.requests.saved).toEqual([]);

  const healthBefore = fixture.requests.health;
  await dialog.getByRole("button", { name: "3 eksik kelimeyi AI ile tamamla" }).click();
  await expect(issue).toContainText("HTTP 502");
  expect(fixture.requests.health).toBeGreaterThan(healthBefore);
  expect(fixture.requests.complete).toEqual([]);

  const retry = dialog.getByRole("button", { name: "Yeniden dene", exact: true });
  healthStatus = 200;
  await retry.click();
  await expect(issue).toContainText("Örnekler belirtilen anlam");
  expect(fixture.requests.complete).toEqual([names]);
  expect(fixture.requests.saved).toEqual([hello.id, hi.id]);
  expect(fixture.words.find(({ id }) => id === consolidate.id)).toEqual(missing[2]);

  await retry.click();
  await expect(dialog.getByText("Günün kelime içerikleri tamamlandı.")).toBeVisible();
  expect(fixture.requests.complete).toEqual([names, [consolidate.word]]);
  expect(fixture.requests.saved).toEqual(missing.map(({ id }) => id));
  expect(fixture.words.find(({ id }) => id === consolidate.id)?.alternatives).toEqual([
    "consolidated",
    "consolidating",
  ]);
  expect(fixture.words.slice(0, 2)).toEqual(ready);
  for (const expected of dayStudyFallbackWords) {
    const saved = fixture.words.find(({ id }) => id === expected.id);
    expect(saved).toMatchObject({
      word: expected.word,
      meanings: expected.meanings,
      partOfSpeech: expected.partOfSpeech,
      score: expected.score,
      examples: expected.examples.map(({ source: _source, ...example }) => example),
    });
    expect(saved?.updatedAt).not.toBe(expected.updatedAt);
  }
  expect(fixture.requests.planWrites).toEqual([]);
  expect(fixture.getSession()).toBeUndefined();

  await page.reload();
  await page.getByRole("tab", { name: "Günlük Plan" }).click();
  await expect(page.getByText("Hazır: 5 / 5", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: study }).click();
  await page.getByRole("button", { name: "Çalışmaya başla · 5 kelime", exact: true }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect
    .poll(() =>
      fixture
        .getSession()
        ?.words.map(({ id }) => id)
        .sort(),
    )
    .toEqual([...ready, ...missing].map(({ id }) => id).sort());
});

test("day picker persists shared content before sending only the unresolved word to AI", async ({
  page,
}) => {
  const [sharedWord, missingWord] = incompleteDayWords;
  const fixture = await installDayStudyMock(page, {
    words: [readyDayWords[2], sharedWord, missingWord],
    lookup: sharedWord.word.toLowerCase(),
  });
  let savedBeforeAi: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/ai/words/complete"))
      savedBeforeAi = [...fixture.requests.saved];
  });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "2 eksik kelimeyi AI ile tamamla" }).click();
  await expect(dialog.getByText("Günün kelime içerikleri tamamlandı.")).toBeVisible();
  expect(savedBeforeAi).toEqual([sharedWord.id]);
  expect(fixture.requests.saved).toEqual([sharedWord.id, missingWord.id]);
  expect(fixture.requests.complete).toEqual([[missingWord.word]]);
  expect(fixture.words.find(({ id }) => id === readyDayWords[2].id)).toEqual(readyDayWords[2]);
  expect(fixture.getSession()).toBeUndefined();
});

test("legacy days 2–5 show actual readiness gaps and shared preparation works without Gemini", async ({
  page,
}) => {
  const [first, second, third, fourth, fifth] = readyDayWords;
  const legacy = {
    ...first,
    score: 36,
    examples: first.examples.map(({ sentence, translation }, index) => ({
      sentence,
      translation: index === 0 ? "" : translation,
    })),
  };
  const missingMeaning = { ...second, meanings: [] };
  const wrongExample = {
    ...third,
    examples: third.examples.map((example, index) =>
      index === 0 ? { ...example, sentence: "This example omits the target." } : example,
    ),
  };
  const noExamples = { ...fourth, examples: [] };
  const learned = { ...fifth, score: 85, examples: [] };
  const input = [legacy, missingMeaning, wrongExample, noExamples, learned];
  const fixture = await installDayStudyMock(page, {
    words: input,
    groups: [
      { day: 2, words: [legacy.id] },
      { day: 3, words: [missingMeaning.id] },
      { day: 4, words: [wrongExample.id] },
      { day: 5, words: [noExamples.id, learned.id] },
    ],
    lookup: "assess",
    health: () => 502,
  });
  await openPlan(page);

  const card = (day: number) => page.locator(`article[data-day-card="${day}"]`);
  const action = (day: number) =>
    card(day).getByRole("button", { name: `${day}. günün kelimeleriyle çalış` });
  for (const [day, count, reason] of [
    [2, 1, "Doğrulanmış örnek seti eksik"],
    [3, 1, "Türkçe anlam eksik"],
    [4, 1, "Doğrulanmış örnek seti eksik"],
    [5, 2, "Doğrulanmış örnek seti eksik"],
  ] as const) {
    await expect(card(day).getByRole("button", { name: "Hazır: 0 / 1" })).toBeVisible();
    await action(day).click();
    await expect(page.getByRole("button", { name: "Önce eksikleri tamamla" })).toBeDisabled();
    if (day === 2) {
      const details = page.getByRole("dialog").locator("details");
      await expect(details.getByText(/Türkçe çeviri eksik/)).toBeHidden();
      await details.locator("summary").click();
      await expect(details.getByText(/Türkçe çeviri eksik/)).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await card(day)
      .getByRole("button", { name: `${day}. günü aç, ${count} kelimeyi yönet` })
      .click();
    const details = page.getByRole("dialog", { name: `${day}. Gün · Kelimeler` });
    await expect(details.getByText(reason, { exact: true })).toHaveCount(1);
    await expect(details.getByRole("status")).toContainText("Eksik anlam:");
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
  }

  await card(2).getByRole("button", { name: "2. günün kelimelerini puansız tekrar et" }).click();
  await expect(page.locator("#day-review")).toBeVisible();
  await expect(page.locator("#matching-board")).toBeVisible();
  await page.locator("#day-review").getByRole("button", { name: "Çık", exact: true }).click();
  expect(fixture.getSession()).toBeUndefined();
  expect(fixture.words).toEqual(input);

  await expect(action(2)).toHaveAccessibleDescription(/HTTP 502/);
  await card(2).getByRole("button", { name: "Ortak kaynaktan tamamla (1)" }).click();
  await expect(action(2)).toBeEnabled();
  await expect(card(2).getByText("Hazır: 1 / 1")).toBeVisible();
  expect(fixture.requests.complete).toEqual([]);
  expect(fixture.requests.saved).toEqual([legacy.id]);
  const preserved = fixture.words.find((word) => word.id === legacy.id);
  expect(preserved?.score).toBe(legacy.score);
  expect(preserved?.meanings).toEqual(legacy.meanings);
  expect(preserved?.examples.slice(5)).toEqual(legacy.examples);
  expect(fixture.words.filter((word) => word.id !== legacy.id)).toEqual(input.slice(1));

  await card(4).getByRole("button", { name: "Ortak kaynaktan tamamla (1)" }).click();
  await expect(page.getByRole("alert")).toContainText("Ortak kaynakta bu anlama uygun");
  await action(4).click();
  await expect(page.getByRole("button", { name: "Önce eksikleri tamamla" })).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(fixture.requests.complete).toEqual([]);
  expect(fixture.requests.saved).toEqual([legacy.id]);

  await action(2).click();
  await page.getByRole("button", { name: /^(Çalışmaya başla|Hazırlarla başla)/ }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect.poll(() => fixture.getSession()?.day).toBe(2);
  expect(fixture.getSession()?.words.map((word) => word.id)).toEqual([legacy.id]);
});

test("a completed day with twenty translated legacy words can be studied again without repair", async ({
  page,
}) => {
  const words = readyDayWords.map((word) => ({
    ...word,
    score: 90,
    examples: word.examples.map(({ sentence, translation }) => ({ sentence, translation })),
  }));
  const fixture = await installDayStudyMock(page, {
    words,
    online: true,
    groups: [{ day: 1, words: words.map(({ id }) => id) }],
  });
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  const dialog = page.getByRole("dialog", { name: "Nasıl çalışmak istersin?" });
  await expect(dialog.getByRole("radio", { name: "Tüm kelimeleri çalış" })).toBeChecked();
  await expect(dialog.getByText("20 kelime hazır")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Çalışmaya başla · 20 kelime" })).toBeEnabled();
  await expect(dialog.locator("details")).toHaveCount(0);
  expect(fixture.requests.saved).toEqual([]);
  expect(fixture.requests.complete).toEqual([]);
  expect(fixture.words).toEqual(words);
});

test("day picker identifies a real task and releases a terminal receipt", async ({ page }) => {
  const word = readyDayWords[0];
  await installDayStudyMock(page, {
    words: [word],
    online: true,
    groups: [{ day: 1, words: [word.id] }],
  });
  let active = true;
  const task: OnlineView = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    revision: 3,
    phase: "flashcards",
    status: "active",
    total: 1,
    done: 0,
    batchSize: 5,
    groupMatching: true,
    finalMatching: true,
    group: 1,
    day: 4,
  };
  await page.route("**/api/learning/online**", (route) => {
    const root = new URL(route.request().url()).pathname === "/api/learning/online";
    return route.fulfill({
      json: root ? { current: active ? task : null } : { ...task, status: "expired" },
    });
  });
  await openPlan(page);
  const trigger = page.getByRole("button", { name: study });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Nasıl çalışmak istersin?" });
  await expect(dialog.getByText("Açık puanlı görev · 4. gün")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Görevi iptal et" })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Kaldığım yerden devam et" })).toBeEnabled();
  active = false;
  const refreshed = page.waitForResponse((response) => response.url().endsWith(task.id));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refreshed;
  await expect(dialog.getByRole("button", { name: "Kaldığım yerden devam et" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Çalışmaya başla · 1 kelime" })).toBeEnabled();
});

test("an unreadable old draft is preserved before starting a new day", async ({ page }) => {
  const word = readyDayWords[0];
  const fixture = await installDayStudyMock(page, { words: [word] });
  const owner = "f17e0000-0000-4000-8000-000000000999";
  const raw = "{unreadable prior draft}";
  await page.addInitScript(
    ({ owner, raw }) => {
      const once = "atlas:test-unreadable-draft";
      if (sessionStorage.getItem(once)) return;
      sessionStorage.setItem(once, "1");
      localStorage.setItem(`yds-atlas-learning-session-v2:${owner}`, raw);
    },
    { owner, raw },
  );
  await openPlan(page);
  await page.getByRole("button", { name: study }).click();
  await expect(page.getByRole("button", { name: "Kaldığım yerden devam et" })).toHaveCount(0);
  await page.getByRole("button", { name: "Çalışmaya başla · 1 kelime" }).click();
  await expect(page.getByRole("button", { name: flashcard })).toBeVisible();
  await expect.poll(() => fixture.getSession()?.day).toBe(1);
  expect(
    await page.evaluate(
      (id) => JSON.parse(localStorage.getItem(`atlas-preserved-drafts-v1:${id}`) ?? "[]"),
      owner,
    ),
  ).toEqual([raw]);
});

test("day study picker keeps completed, custom and hard scopes distinct and fits the viewport", async ({
  page,
}, testInfo) => {
  const [first, second, third, fourth] = readyDayWords;
  const words = [
    { ...first, score: 92 },
    { ...second, score: 43 },
    { ...third, score: 66 },
    { ...fourth, score: 92 },
  ];
  await installDayStudyMock(page, {
    words,
    online: true,
    groups: [
      { day: 1, words: [first.id, second.id, third.id] },
      { day: 2, words: [fourth.id] },
    ],
  });
  const theme = testInfo.project.name === "desktop" ? "dark" : "light";
  await page.addInitScript((value) => localStorage.setItem("yds-atlas-theme", value), theme);
  await openPlan(page);
  const trigger = page.getByRole("button", { name: study });
  await trigger.click();
  const picker = page.getByRole("dialog", { name: "Nasıl çalışmak istersin?" });
  await expect(picker.getByRole("radio", { name: "Kalan kelimeleri çalış" })).toBeChecked();
  await expect(picker.getByRole("button", { name: /Çalışmaya başla · 2 kelime/ })).toBeEnabled();
  const bounding = await picker.boundingBox();
  const viewport = page.viewportSize();
  expect(bounding?.x).toBeGreaterThanOrEqual(0);
  expect((bounding?.x ?? 0) + (bounding?.width ?? 0)).toBeLessThanOrEqual(viewport?.width ?? 0);
  expect((bounding?.y ?? 0) + (bounding?.height ?? 0)).toBeLessThanOrEqual(viewport?.height ?? 0);
  await page.screenshot({ path: testInfo.outputPath("study-picker.png") });
  await picker.getByRole("radio", { name: "Zorlanılan ve tekrar gerekenler" }).check();
  await expect(picker.getByRole("button", { name: /Çalışmaya başla · 2 kelime/ })).toBeEnabled();
  await picker.getByRole("radio", { name: "Kelimeleri kendin seç" }).check();
  await expect(picker.getByRole("button", { name: "Önce kelime seç" })).toBeDisabled();
  await picker.getByRole("button", { name: "Tümünü seç" }).click();
  await expect(picker.getByText("3 seçildi")).toBeVisible();
  await picker.getByRole("button", { name: "Seçimi temizle" }).click();
  await picker.getByRole("searchbox").fill(second.word);
  await expect(picker.getByRole("checkbox")).toHaveCount(1);
  await picker.getByRole("checkbox").check();
  await expect(picker.getByRole("button", { name: /Çalışmaya başla · 1 kelime/ })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("study-picker-custom.png") });
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.getByRole("button", { name: "2. günün kelimeleriyle çalış" }).click();
  await expect(picker.getByRole("radio", { name: "Kalan kelimeleri çalış" })).toBeDisabled();
  await expect(picker.getByRole("radio", { name: "Tüm kelimeleri çalış" })).toBeChecked();
});
