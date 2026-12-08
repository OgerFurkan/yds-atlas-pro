import { expect, type Page, test } from "../../../frontend/config/playwright/test-fixtures";
import { installSpeechMock } from "../helpers/speech-mock";

async function openPronunciationStep(page: Page) {
  await page.goto("/#game");
  await page.getByRole("button", { name: "Oyunu dene", exact: true }).click();
  await page.getByRole("button", { name: "Anladım, devam et" }).click();
  await page.locator("#atlas-card-flip").click();
  await page.getByRole("button", { name: "Anladım, devam et" }).click();
  await expect(page.locator(".driver-popover[data-guide-step=turn-front]")).toBeVisible();
  await page.locator("#atlas-card-flip").click();
  await expect(page.locator(".driver-popover[data-guide-step=turn-back]")).toBeVisible();
  await page.locator("#atlas-card-flip").click();
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 6/27");
}

test("source tabs stay inside their track and desktop preparation panels align", async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/#game");
    for (const source of ["Hazır liste", "Kütüphanem", "Kendi listem"]) {
      await page.getByRole("tab", { name: source, exact: true }).click();
      const track = await page.locator("#task-sources").boundingBox();
      for (const tab of await page.locator("#task-sources [role=tab]").all()) {
        const box = await tab.boundingBox();
        expect(box!.y).toBeGreaterThanOrEqual(track!.y + 2);
        expect(box!.y + box!.height).toBeLessThanOrEqual(track!.y + track!.height - 2);
      }
      if (width >= 1024) {
        const left = await page.locator("#task-configuration").boundingBox();
        const right = await page.locator("#task-summary").boundingBox();
        expect(Math.abs(left!.y - right!.y)).toBeLessThan(1);
        expect(Math.abs(left!.height - right!.height)).toBeLessThan(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
  }
});

test("pronunciation guide points to the button and advances only when listening finishes", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installSpeechMock(page, false);
  await openPronunciationStep(page);
  await expect
    .poll(async () => {
      const button = await page.locator("#pronunciation-uk").boundingBox();
      const cursor = await page.getByTestId("guide-cursor").boundingBox();
      return cursor && button
        ? Math.abs(cursor.x + 5 - button.x - button.width / 2) +
            Math.abs(cursor.y + 4 - button.y - button.height / 2)
        : 999;
    })
    .toBeLessThan(2);
  await page.locator("#pronunciation-uk").click();
  await expect(page.locator("#pronunciation-uk")).toHaveAttribute(
    "aria-label",
    "UK telaffuzunu durdur",
  );
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 6/27");
  await page.locator("#pronunciation-uk").click();
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 6/27");
  await page.locator("#pronunciation-us").click();
  await page.evaluate(() =>
    (window as unknown as { __speechMock: { finish: () => void } }).__speechMock.finish(),
  );
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 7/27");
  await expect(page.locator(".driver-popover[data-guide-step=next-card]")).toBeVisible();
  await expect(page.locator(".lesson-flashcard #word-example")).toHaveCount(1);
  await expect(page.locator(".lesson-flashcard #word-example")).toBeHidden();
});

test("a speech failure stays on the guide step with an explicit accessible fallback", async ({
  page,
}) => {
  await installSpeechMock(page, false);
  await openPronunciationStep(page);
  await page.locator("#pronunciation-uk").click();
  await page.evaluate(() =>
    (window as unknown as { __speechMock: { fail: () => void } }).__speechMock.fail(),
  );
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 6/27");
  await expect(page.getByRole("status")).toContainText("Ses oynatılamadı.");
  await page.getByRole("button", { name: "Bu adımı sessiz geç" }).click();
  await expect(page.locator(".driver-popover-title")).toHaveText("Oyun rehberi · 7/27");
});

test("a first dictionary download failure can be retried without losing the preparation guide", async ({
  page,
  context,
}) => {
  let attempts = 0;
  await context.route("**/dictionaries/en.dic", (route) =>
    ++attempts === 1 ? route.fulfill({ status: 503, body: "unavailable" }) : route.continue(),
  );
  await page.goto("/#game");
  await page.getByRole("button", { name: "Hazırlık rehberi", exact: true }).click();
  for (let index = 0; index < 5; index++) {
    await expect(page.locator(".driver-popover-title")).toHaveText(
      `Hazırlık rehberi · ${index + 1}/11`,
    );
    await page.getByRole("button", { name: "Anladım, devam et" }).click();
  }
  await page.locator("#import-check").click();
  await expect(page.getByRole("alert")).toContainText("Yazım denetimi yüklenemedi");
  await expect(page.locator(".driver-popover-title")).toHaveText("Hazırlık rehberi · 6/11");
  await page.locator("#import-check").click();
  await expect(page.locator(".driver-popover-title")).toHaveText("Hazırlık rehberi · 7/11");
  expect(attempts).toBe(2);
});

test("Atlas uses the approved study scene next to the daily goal on desktop and mobile", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("figure", { name: "Atlas, YDS Atlas maskotu ve öğrenme arkadaşın" }),
  ).toBeVisible();
  const scene = page.locator(".focused-scene img");
  await expect(scene).toHaveAttribute("src", "/brand/atlas-hero-study.png");
  await expect(scene).toHaveJSProperty("naturalWidth", 1536);
  await expect(page.locator('.focused-module img[src^="/brand/atlas-library-"]')).toHaveCount(4);
  await expect(page.locator('main img[src="/brand/atlas-mascot.png"]')).toHaveCount(0);
  await expect(page.getByText("YDS Atlas'ın maskotu", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("home reflows at 280 CSS pixels without clipping the menu or shifting between months", async ({
  page,
}) => {
  await page.setViewportSize({ width: 280, height: 620 });
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00+03:00"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.setItem("yds-atlas-completed-days-v1", JSON.stringify({ "2026-11-01": true }));
  });
  await page.goto("/");
  const library = page.locator(".focused-library");
  const cards = library.locator(".focused-module");
  await expect(cards).toHaveCount(4);
  await expect(cards.last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(280);

  await page.locator(".focused-streak__trigger").click();
  const month = page.locator(".streak-calendar__days");
  await expect(month.locator("[data-date]")).toHaveCount(31);
  const height = (await month.boundingBox())?.height;
  await expect(page.getByRole("button", { name: "Önceki ay" })).toBeEnabled();
  await page.getByRole("button", { name: "Önceki ay" }).click();
  await expect(month.locator("[data-date]")).toHaveCount(30);
  expect((await month.boundingBox())?.height).toBe(height);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('button[aria-controls="main-navigation"]').click();
  const menu = await page.locator("#main-navigation").boundingBox();
  expect(menu).not.toBeNull();
  expect(menu!.x).toBeGreaterThanOrEqual(0);
  expect(menu!.x + menu!.width).toBeLessThanOrEqual(280);
  expect(menu!.y + menu!.height).toBeLessThanOrEqual(620);
});

test("daily goal paints no indicator at zero and keeps exact accessible progress", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00+03:00"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const progress = page.locator(".focused-goal__progress");
  const indicator = progress.locator("[data-slot=progress-indicator]");
  for (const count of [0, 1, 5, 10, 19, 20, 21]) {
    await page.evaluate((value) => {
      const key = "yds-atlas-daily-progress-v1";
      const entries = Array.from({ length: value }, (_, index) => `visual-${index}`);
      localStorage.setItem(key, JSON.stringify({ "2026-12-01": entries }));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    }, count);
    const completed = Math.min(20, count);
    await expect(progress).toHaveAttribute("aria-valuenow", String(completed * 5));
    await expect(progress).toHaveAttribute("aria-valuetext", new RegExp(`^${completed} / 20 `));
    await expect(indicator).toHaveCSS("visibility", count ? "visible" : "hidden");
    const ratio = await progress.evaluate((track) => {
      const { left, width } = track.getBoundingClientRect();
      const fill = track.firstElementChild?.getBoundingClientRect();
      return Math.max(0, (Number(fill?.right) - left) / width);
    });
    expect(ratio).toBeCloseTo(completed / 20, 2);
  }
});

test("calendar starts closed and stays accessible after keyboard disclosure", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-02T12:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("yds-atlas-words-v1", "[]");
    localStorage.setItem("yds-atlas-completed-days-v1", '{"2026-12-01":false}');
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Takvim", exact: true });
  const calendar = page.getByRole("region", { name: /\d{4}/ });
  const panel = page.locator(".focused-streak__disclosure");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveAttribute("inert", "");
  await expect(calendar).toHaveCount(0);
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(calendar).toBeVisible();
  await expect(panel).toHaveCSS("transition-duration", "0s");
  await expect(calendar.getByRole("heading", { name: "Aralık 2026" })).toBeVisible();
  await expect(calendar.getByText("Tamamlanan günler", { exact: true })).toBeVisible();
  await expect(calendar.getByText("Aralık 2026", { exact: true })).toHaveCount(1);
  const monthlyMetric = calendar.locator("[data-month-completions]");
  await expect(monthlyMetric.locator(".sr-only")).toHaveText("0 gün");
  await expect(monthlyMetric.locator(".atlas-ticker__visual")).toHaveAttribute(
    "data-ticker-current",
    "0",
  );
  await expect(monthlyMetric.locator(".streak-day-count__unit")).toHaveText("gün");
  await expect(page.locator(".focused-module .atlas-ticker__visual")).toHaveCount(4);
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveAttribute("inert", "");
  await expect(calendar).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Kütüphaneye git", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Temayı değiştir", exact: true }).click();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(calendar).toBeVisible();
});

test("empty calendar crosses years, returns to now and distinguishes unavailable history from zero", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2027-01-15T12:00:00Z"));
  await page.goto("/");
  await page.getByRole("button", { name: "Takvim", exact: true }).click();
  const month = page.locator(".streak-calendar__month-bar h2");
  await expect(month).toHaveText("Ocak 2027");
  await expect(page.getByRole("button", { name: "Sonraki ay" })).toBeDisabled();
  await expect(page.locator("[data-month-completions]")).toHaveAttribute(
    "data-month-completions",
    "unknown",
  );
  await page.getByRole("button", { name: "Önceki ay" }).click();
  await expect(month).toHaveText("Aralık 2026");
  await page.getByRole("button", { name: "Güncel aya dön" }).click();
  await expect(month).toHaveText("Ocak 2027");
});

test("empty home links to the library and word creation stays in the library", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".focused-study")).toHaveCount(0);
  const add = page.getByRole("button", { name: "Kelime ekle", exact: true });
  await expect(add).toHaveCount(0);
  await page.getByRole("button", { name: "Kütüphaneye git", exact: true }).click();
  await expect(add).toHaveCount(1);
  await add.click();
  await expect(page.getByRole("textbox", { name: /İngilizce kelime/ })).toBeVisible();
});

test("appearance and language preferences persist and library cards stay distinct in dark mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "yds-atlas-words-v1",
      JSON.stringify(
        [
          ["preference-hard", "Zebra", 30],
          ["preference-review", "Quokka", 60],
          ["preference-learned", "Walrus", 90],
          ...Array.from({ length: 18 }, (_, index) => [
            `preference-hard-${index}`,
            `Practice${index}`,
            30,
          ]),
        ].map(([id, word, score]) => ({
          id,
          word,
          alternatives: [],
          meanings: ["Test meaning"],
          usageNote: "Test usage.",
          partOfSpeech: "Noun",
          cefr: "B2",
          score,
          examples: Array.from({ length: 5 }, (_, index) => ({
            sentence: `The ${word} appears in context ${index}.`,
            translation: `Çeviri ${word}-${index}.`,
            translationFocus: [`Çeviri ${word}`],
          })),
          pronunciationUk: "",
          pronunciationUs: "",
          sourceUrl: "",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })),
      ),
    );
  });
  await page.goto("/");
  await expect(page).toHaveTitle("YDS Atlas Pro | YDS Kelime Öğrenme");
  const favicon = "/brand/atlas-compass.svg";
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", favicon);
  const icon = await page.request.get(favicon);
  expect(icon.ok()).toBe(true);
  expect(await icon.text()).toContain('id="atlas-compass"');

  const review = page.getByRole("region", { name: "Tekrar zamanı!" });
  await expect(review).toContainText("1 kelimeyi tekrar ederek bilgini taze tut.");
  await review.getByRole("button", { name: "Tekrara başla" }).click();
  await expect(
    page.getByRole("button", { name: "Tekrar gerektiren 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const reviewWords = page.locator(".library-word-card");
  await expect(reviewWords).toHaveCount(1);
  await expect(reviewWords.first()).toContainText("Quokka");
  await page.goto("/#home");
  await page.getByRole("button", { name: "Menüyü aç" }).click();
  await page.getByRole("button", { name: "Ayarlar" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Görünüm ve dil" })).toBeVisible();
  const title = await dialog.getByRole("heading", { name: "Görünüm ve dil" }).boundingBox();
  const close = await dialog.getByRole("button", { name: "Pencereyi kapat" }).boundingBox();
  expect(title!.x + title!.width).toBeLessThan(close!.x);

  await dialog.getByRole("button", { name: "English", exact: true }).click();
  await expect(page).toHaveTitle("YDS Atlas Pro | YDS Vocabulary Coach");
  await expect(dialog.getByRole("heading", { name: "Appearance and language" })).toBeVisible();
  await dialog.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Take another step toward your goals." }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({
    path: test.info().outputPath(`preferences-${test.info().project.name}.png`),
    fullPage: true,
  });

  await page.goto("/#library");
  const card = page.locator(".library-word-card");
  await expect(card).toHaveCount(21);
  for (const [word, background, color] of [
    ["Zebra", "rgb(56, 40, 31)", "rgb(255, 192, 149)"],
    ["Quokka", "rgb(56, 49, 31)", "rgb(247, 217, 139)"],
    ["Walrus", "rgb(29, 56, 46)", "rgb(167, 220, 195)"],
  ]) {
    const badge = page
      .locator(".library-word-card")
      .filter({ hasText: word })
      .locator("span.inline-flex.min-h-7");
    await expect(badge).toBeVisible();
    expect(await badge.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
      background,
    );
    expect(await badge.evaluate((element) => getComputedStyle(element).color)).toBe(color);
  }
  await page.screenshot({
    path: test.info().outputPath(`library-grid-${test.info().project.name}.png`),
    fullPage: true,
  });
  expect(await card.first().evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe(
    "1px",
  );
  expect(await card.first().evaluate((element) => getComputedStyle(element).borderTopColor)).toBe(
    "rgb(83, 99, 107)",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  if (test.info().project.name === "desktop") {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("checkbox", { name: "Select Zebra" }).click();
    const row = page.locator('tr.word-table-row[data-selected="true"]');
    await expect(row).toHaveAttribute("data-selected", "true");
    await expect(row).toHaveClass(/is-selected/);
    expect(await row.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
      "rgb(58, 49, 32)",
    );
  } else {
    const mobileCard = page
      .locator(".library-word-card")
      .filter({ has: page.getByRole("checkbox", { name: "Select Zebra", exact: true }) });
    await mobileCard.getByRole("checkbox", { name: "Select Zebra" }).click();
    await expect(mobileCard).toHaveAttribute("data-selected", "true");
    await expect(mobileCard).toHaveClass(/is-selected/);
    expect(await mobileCard.evaluate((card) => getComputedStyle(card).backgroundColor)).toBe(
      "rgb(58, 49, 32)",
    );
  }

  await page.goto("/#home");
  await page.getByRole("button", { name: "Start goal" }).click();
  await page.getByRole("button", { name: "Start daily task" }).click();
  await page.locator("#atlas-card-flip").click();
  const cardBack = page.locator("#word-information");
  await expect(cardBack).toBeVisible();
  expect(await cardBack.evaluate((element) => getComputedStyle(element).color)).toBe(
    "rgb(18, 59, 89)",
  );
});

test("dark answer feedback keeps red and green states readable", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("yds-atlas-theme", "dark");
    localStorage.setItem("yds-atlas-language", "en");
    const now = new Date().toISOString();
    localStorage.setItem(
      "yds-atlas-words-v1",
      JSON.stringify(
        Array.from({ length: 20 }, (_, index) => ({
          id: `feedback-word-${index}`,
          word: `feedbackword${index}`,
          alternatives: [],
          meanings: [`Feedback meaning ${index}`],
          usageNote: "Practice usage.",
          partOfSpeech: "Noun",
          cefr: "B2",
          score: 20,
          examples: Array.from({ length: 5 }, (_, exampleIndex) => ({
            sentence: `The feedbackword${index} appears in context ${exampleIndex}.`,
            translation: `Çeviri ${index}-${exampleIndex}.`,
            translationFocus: [`Çeviri ${index}`],
          })),
          pronunciationUk: "",
          pronunciationUs: "",
          sourceUrl: "",
          createdAt: now,
          updatedAt: now,
        })),
      ),
    );
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start goal" }).click();
  await page.getByRole("button", { name: "Start daily task" }).click();

  const flip = page.locator("#atlas-card-flip");
  const nextWord = page.locator("#flashcard-next");
  const desktop = page.viewportSize()!.width >= 1024;
  await expect(page.locator(".atlas-chat-launcher")).toBeVisible();
  await expect(page.locator("header .atlas-chat-launcher")).toHaveCount(desktop ? 0 : 1);
  await expect(flip).toBeInViewport({ ratio: 1 });
  for (let index = 0; index < 5; index++) {
    await flip.click();
    if (index === 0) {
      await expect(nextWord).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#pronunciation-uk")).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#pronunciation-us")).toBeInViewport({ ratio: 1 });
    }
    await nextWord.click();
  }
  const matching = page.locator("#matching-board");
  const leftWords = matching.locator('[data-matching-side="left"]');
  await expect(leftWords).toHaveCount(5);
  for (const term of await leftWords.allTextContents()) {
    const index = term.trim().match(/\d+$/)![0];
    await matching.getByText(term.trim(), { exact: true }).click();
    await matching.getByText("Feedback meaning " + index, { exact: true }).click();
  }
  const nextSet = page.locator("#matching-next");
  await expect(nextSet).toBeInViewport({ ratio: 1 });
  await nextSet.click();
  const exampleMeaning = async () => {
    const text = await page.locator("#question-sentence h2").innerText();
    return "Feedback meaning " + text.match(/\d+$/)![0];
  };
  const choices = page.locator("#question-choices");
  if (page.viewportSize()!.width < 640) {
    const layout = await choices.evaluate((grid) =>
      Array.from(grid.querySelectorAll("button"), (button) => {
        const label = button.lastElementChild!;
        const text = label.getBoundingClientRect();
        const row = button.getBoundingClientRect();
        return {
          y: row.y,
          height: row.height,
          contained: text.right <= row.right && text.bottom <= row.bottom,
        };
      }),
    );
    expect(new Set(layout.map(({ y }) => y)).size).toBe(2);
    expect(new Set(layout.map(({ height }) => height)).size).toBe(1);
    expect(layout.every(({ height, contained }) => height >= 44 && contained)).toBe(true);
  }
  const next = page.locator("#question-next");
  await expect(page.locator("#answer-explanation")).toHaveCount(0);
  const stageBefore = (await page.locator(".lesson-quiz").boundingBox())!;
  const initialNext = await next.boundingBox();
  if (!desktop) {
    expect(
      stageBefore.y + stageBefore.height - (initialNext!.y + initialNext!.height),
    ).toBeLessThan(2);
  }
  const initialPrompt = await page.locator("#question-sentence").boundingBox();
  const initialDocument = await page.evaluate(() => document.documentElement.scrollHeight);
  await expect(next).toBeDisabled();
  await choices
    .getByRole("button")
    .filter({ hasNot: page.getByText(await exampleMeaning(), { exact: true }) })
    .first()
    .click();
  const feedback = page.locator("#answer-feedback");
  await expect(feedback).toBeVisible();
  await expect(feedback).toHaveCSS("color", "rgb(255, 170, 163)");
  await expect(next).toBeInViewport({ ratio: 1 });
  await expect(next).toBeEnabled();
  expect(await next.boundingBox()).toEqual(initialNext);
  expect(await page.locator("#question-sentence").boundingBox()).toEqual(initialPrompt);
  if (desktop) {
    const afterDocument = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(afterDocument).toBe(initialDocument);
    expect(afterDocument).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  const details = page.locator("#answer-explanation");
  const disclosure = details.locator(":scope > summary");
  await expect(details).toHaveJSProperty("open", false);
  const collapse = (await disclosure.boundingBox())!;
  expect(collapse.y).toBeGreaterThanOrEqual(initialNext!.y + initialNext!.height);
  await disclosure.click();
  const comparison = details.locator(".flex.flex-wrap.gap-x-6.gap-y-2");
  expect(await comparison.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    "rgb(38, 52, 61)",
  );
  expect(
    await comparison
      .locator(".text-slate-500")
      .evaluate((element) => getComputedStyle(element).color),
  ).toBe("rgb(167, 181, 188)");
  await disclosure.click();
  await next.click();
  await expect(feedback).toHaveCount(0);
  await choices.getByText(await exampleMeaning(), { exact: true }).click();
  await expect(feedback).toHaveCSS("color", "rgb(167, 220, 195)");
  await expect(details).toHaveJSProperty("open", false);
});

test("Atlas chat opens as a branded assistant and asks guests to sign in before sending", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("yds-atlas-theme", "dark"));
  await page.goto("/");
  await page.getByRole("button", { name: "Atlas'a sor" }).click();
  const chat = page.getByRole("dialog", { name: "YDS Atlas Pro Asistanı" });
  await expect(chat).toBeVisible();
  await expect(chat.getByRole("heading")).toHaveCSS("text-align", "center");
  await expect(chat.locator(".atlas-chat-header img")).toHaveCount(0);
  await expect(chat.locator("img")).toHaveCount(1);
  await expect(chat.locator(".atlas-chat-surface .atlas-chat-welcome__portrait")).toBeVisible();
  await expect(chat.locator(".atlas-chat-surface + form")).toBeVisible();
  await expect(chat.locator("form")).toHaveCSS("background-color", "rgb(25, 36, 53)");
  await expect(chat.locator("form")).toHaveCSS("color", "rgb(241, 244, 250)");
  await expect(page.getByRole("button", { name: "Atlas'a sor" })).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath(`atlas-chat-${test.info().project.name}.png`),
    fullPage: true,
  });
  await expect(
    chat.getByRole("heading", { name: "Merhaba! Bugün birlikte ne çalışalım?" }),
  ).toBeVisible();
  const launcher = page.getByRole("button", { name: "Atlas'a sor" });
  const trigger = chat.getByRole("button", { name: "Atlas AI Coach" });
  await chat.getByRole("textbox").fill("Korunan taslak");
  await trigger.click();
  await expect(chat.getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(chat.getByRole("menu")).toBeHidden();
  await expect(chat).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chat).toBeHidden();
  await expect(launcher).toBeFocused();
  await launcher.click();
  await expect(chat.getByRole("textbox")).toHaveValue("Korunan taslak");
  await trigger.click();
  await page.locator(".atlas-header__control--theme").click();
  await expect(chat).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await launcher.click();
  await expect(chat.getByRole("textbox")).toHaveValue("Korunan taslak");
  await chat.getByRole("button", { name: "Indicate ne demek?" }).click();
  await expect(chat.getByText("Atlas ile sohbet etmek için hesabına giriş yap.")).toBeVisible();
  await expect(chat.getByRole("button", { name: "Atlas AI Coach" })).toHaveAccessibleDescription(
    "Her kelimede yanında.",
  );
  await expect(chat.locator(".atlas-chat-header img")).toBeVisible();
  await chat.getByRole("button", { name: "Atlas AI Coach" }).click();
  await chat.getByRole("menuitem", { name: "Yeni sohbet" }).click();
  await expect(
    chat.getByRole("heading", { name: "Merhaba! Bugün birlikte ne çalışalım?" }),
  ).toBeVisible();
  await chat.getByRole("button", { name: "Atlas AI Coach" }).click();
  await chat.getByRole("menuitem", { name: "Sohbet geçmişi" }).click();
  await chat.getByRole("button", { name: "Indicate ne demek?", exact: true }).click();
  await expect(chat.getByText("Indicate ne demek?", { exact: true })).toBeVisible();
  await chat.getByRole("button", { name: "Atlas AI Coach" }).click();
  await chat.getByRole("menuitem", { name: "Yeni sohbet" }).click();
  await chat.getByRole("button", { name: "Indicate ne demek?" }).click();
  await expect(chat.getByText("Atlas ile sohbet etmek için hesabına giriş yap.")).toBeVisible();
  await chat.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page).toHaveURL(/#login$/);
});

test("notifications include Atlas branding and an explicit dismiss button", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kütüphaneye git", exact: true }).click();
  await page.getByRole("button", { name: "Kelime ekle", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Yeni kelime ekle" });
  const word = form.getByRole("textbox", { name: /İngilizce kelime/ });
  await word.fill("evidence");
  await word.press("Tab");
  await form.getByRole("button", { name: "Kütüphaneye ekle" }).click();
  const toast = page.locator(".Toastify__toast.atlas-toast");
  await expect(toast).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath(`atlas-toast-${test.info().project.name}.png`),
    fullPage: true,
  });
  await expect(toast.locator(".atlas-toast-avatar img")).toHaveAttribute(
    "src",
    "/brand/atlas-mascot.png",
  );
  await toast.getByRole("button", { name: "Bildirimi kapat" }).click();
  await expect(toast).toHaveCount(0);
});

test("a cold offline navigation cannot load the uncached web app", async ({ page, context }) => {
  await context.setOffline(true);
  await expect(page.goto("/")).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
});
