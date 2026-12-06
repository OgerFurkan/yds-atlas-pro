import { expect, test } from "../../../frontend/config/playwright/test-fixtures";

function sampleWord() {
  return {
    id: "translated-day-word",
    word: "garden",
    meanings: ["bahçe"],
    alternatives: [],
    usageNote: "YDS sınavında çevre konularında kullanılabilir.",
    partOfSpeech: "Noun",
    cefr: "A1",
    score: 10,
    examples: Array.from({ length: 5 }, (_, index) => ({
      sentence: `The garden is beautiful in spring ${index}.`,
      translation: `Bahçe ilkbaharda güzeldir ${index}.`,
      translationFocus: ["Bahçe"],
      difficulty: ["easy", "easy", "medium", "yds", "yds"][index],
    })),
    pronunciationUk: "",
    pronunciationUs: "",
    sourceUrl: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("Daily Plan controls and day dialog follow the selected English interface language", async ({
  page,
}) => {
  await page.addInitScript((word) => {
    localStorage.setItem("yds-atlas-language", "en");
    localStorage.setItem("yds-atlas-words-v1", JSON.stringify([word]));
  }, sampleWord());

  await page.goto("/#library");
  await page.getByRole("tab", { name: "Daily Plan" }).click();
  await expect(page.getByRole("heading", { name: "Your daily groups" })).toBeVisible();
  await expect(page.getByText("Manage your own learning path")).toBeVisible();
  if (test.info().project.name === "desktop")
    await page.setViewportSize({ width: 820, height: 1180 });
  const openDay = page.getByRole("button", { name: "Open day 1, manage 1 word" });
  await openDay.click();

  const dialog = page.getByRole("dialog", { name: "Day 1 words" });
  await expect(dialog.getByRole("button", { name: "Study", exact: true })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Review", exact: true })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Delete day", exact: true })).toHaveCount(0);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(dialog.getByText("bahçe", { exact: true })).toBeVisible(); // Saved word data is not translated by i18n.
  await dialog.getByRole("button", { name: "Add a word", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Add words in bulk" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Select from library" }).click();
  await expect(
    dialog.getByRole("region", { name: "Select words in bulk from library" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(openDay).toBeFocused();
});

test("Flashcard back retains its paper style in dark theme and keeps examples outside discovery", async ({
  page,
}) => {
  await page.addInitScript((word) => {
    localStorage.setItem("yds-atlas-language", "tr");
    localStorage.setItem("yds-atlas-theme", "dark");
    localStorage.setItem("yds-atlas-words-v1", JSON.stringify([word]));
  }, sampleWord());

  await page.goto("/#library");
  await page.getByRole("tab", { name: "Günlük Plan" }).click();
  await page.getByRole("button", { name: "1. günün kelimeleriyle çalış" }).click();
  await page.getByRole("button", { name: /^(Çalışmaya başla|Hazırlarla başla)/ }).click();
  await page.locator("#atlas-card-flip").click();
  const face = page.locator(".atlas-card-back");
  await expect(face).toHaveAttribute("aria-hidden", "false");
  const badge = face.locator('[data-slot="badge"]').first();
  await expect(badge).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(badge).toHaveCSS("color", "rgb(18, 59, 89)");
  await expect(face.locator(".lesson-card-back-copy").last()).not.toBeEmpty();
  if (page.viewportSize()!.width < 480) {
    const card = (await face.boundingBox())!;
    expect(card.width).toBeLessThanOrEqual(228);
    expect(card.height / card.width).toBeGreaterThan(1.15);
    const next = page.getByRole("button", { name: "Bir sonraki kelime", exact: true });
    await expect(next).toHaveText("Sonraki kelime", { useInnerText: true });
    await expect(next).toBeInViewport({ ratio: 1 });
  }
  const detail = page.locator(".lesson-flash-details");
  await expect(detail.locator("#word-example")).toHaveCount(1);
  await expect(detail.locator("#word-example")).toBeHidden();
  await detail.locator("summary").click();
  await expect(detail.locator("#word-example")).toBeVisible();
  await expect(detail.locator("li")).toHaveCount(0);
});

test("Daily target choice stays readable in dark mode and Atlas appears in the plan hero", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("yds-atlas-language", "tr");
    localStorage.setItem("yds-atlas-theme", "dark");
  });

  await page.goto("/#library");
  await page.getByRole("tab", { name: "Günlük Plan" }).click();

  const hero = page.getByTestId("daily-plan-hero");
  const target = hero.getByRole("group", { name: "Günlük kelime hedefi" });
  const active = target.getByRole("button", { name: "20", exact: true });
  await expect(active).toHaveAttribute("aria-pressed", "true");
  await expect(active).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(active).toHaveCSS("color", "rgb(18, 59, 89)");
  const mascot = hero.locator('img[src="/brand/atlas-mascot.png"]:visible');
  await expect(mascot).toHaveCount(1);
  await expect
    .poll(() => mascot.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  // Both the selected state and label should update without dark-theme contrast loss.
  const other = target.getByRole("button", { name: "30", exact: true });
  await other.click();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(other).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(other).toHaveCSS("color", "rgb(18, 59, 89)");
  await expect(active).toHaveAttribute("aria-pressed", "false");
});

test("Navbar help launches Daily Plan tour in place and shows the integrated Atlas tip", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("yds-atlas-language", "tr"));
  await page.goto("/#library");
  await page.getByRole("tab", { name: "Günlük Plan" }).click();
  await expect(page.getByTestId("daily-plan-hero").getByText("Atlas'ın ipucu")).toBeVisible();
  const helpButton = page.getByRole("button", { name: "Yardım", exact: true });
  if (!(await helpButton.isVisible()))
    await page.getByRole("button", { name: "Menüyü aç" }).click();
  await helpButton.click();
  await expect(page.locator(".driver-popover.atlas-guide")).toContainText(
    "Günlük Plan'a hoş geldin",
  );
  await expect(page).toHaveURL(/#library/);
  await page.getByRole("button", { name: /Anladım, devam et/ }).click();
  await expect(page.locator(".driver-popover.atlas-guide")).toContainText("Günlük kelime hedefi");
});

test("Home navbar help can open the Daily Plan tutorial without redirecting to game", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("yds-atlas-language", "en"));
  await page.goto("/#home");
  const helpButton = page.getByRole("button", { name: "Help", exact: true });
  if (!(await helpButton.isVisible()))
    await page.getByRole("button", { name: "Open menu" }).click();
  await helpButton.click();
  await expect(page.getByRole("dialog", { name: "Help" })).toBeVisible();
  await page.getByRole("button", { name: "Open Daily Plan tour" }).click();
  await expect(page.getByRole("tab", { name: "Daily Plan" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".driver-popover.atlas-guide")).toContainText("Welcome to Daily Plan");
});

test("Game navbar help reuses the existing preparation guide", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("yds-atlas-language", "tr"));
  await page.goto("/#game");
  const helpButton = page.getByRole("button", { name: "Yardım", exact: true });
  if (!(await helpButton.isVisible()))
    await page.getByRole("button", { name: "Menüyü aç" }).click();
  await helpButton.click();
  await expect(page.locator(".driver-popover.atlas-guide")).toContainText(
    "Bu, Günlük Görev'in hazırlık ekranı",
  );
  // A queued click must be consumed, not replayed when returning to the game.
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("atlas:game-setup-help")))
    .toBeNull();
  await expect(page).toHaveURL(/#game/);
});
