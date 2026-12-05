import { expect, test } from "../../../frontend/config/playwright/test-fixtures";

import { installSpeechMock } from "../helpers/speech-mock";

test.use({ timezoneId: "Europe/Istanbul" });

test("daily YDS answer completes the sentence, receives focus and celebrates once", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-01T09:00:00Z"));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const exam = page.locator('.atlas-discovery-card[data-tone="exam"]');
  const prompt = exam.locator("[data-visible-prompt]");
  const answer = prompt.locator("mark");
  const confetti = exam.locator(".atlas-discovery-card__confetti");
  const choices = exam.getByRole("group", { name: "Yanıt seçenekleri" }).getByRole("button");
  await expect(choices).toHaveCount(4);
  await expect(prompt).toContainText("_____");
  await expect(prompt.getByTestId("sentence-word")).toHaveCount(0);
  await expect(answer).toHaveCount(0);
  await expect(exam.getByRole("button", { name: "Kelime telaffuzu" })).toHaveCount(0);
  const cards = page.locator(".atlas-discovery-card");
  const heights = () =>
    cards.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
  const before = await heights();
  const compact = await page
    .locator(".focused-dashboard")
    .evaluate((node) => node.clientWidth < 480);
  const expectLayout = async () => {
    const after = await heights();
    if (compact) {
      expect(after[1]).toBe(before[1]);
      const actions = exam.locator(".atlas-discovery-card__actions").filter({ visible: true });
      const box = await actions.boundingBox();
      const card = await exam.boundingBox();
      expect(box).not.toBeNull();
      expect(card).not.toBeNull();
      if (box && card) expect(box.y + box.height).toBeLessThanOrEqual(card.y + card.height);
    } else {
      expect(after).toEqual(before);
    }
  };
  if (compact) {
    const touches = await choices.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().height),
    );
    expect(touches.every((height) => height >= 44 && height <= 52)).toBe(true);
  }
  const overlay = await exam.evaluate((element) =>
    getComputedStyle(element).getPropertyValue("--discovery-focus"),
  );
  await exam.getByRole("button", { name: "A mitigate", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText("mitigate");
  await expect(answer).toBeFocused();
  await expect(answer).toHaveCSS("outline-style", "solid");
  expect(overlay.trim()).not.toBe("");
  await expectLayout();
  await expect(prompt).not.toContainText("_____");
  await expect(confetti.locator("i")).toHaveCount(32);
  const timings = await confetti.evaluate((element) => {
    const spans = element
      .getAnimations({ subtree: true })
      .map((animation) => animation.effect?.getComputedTiming());
    return {
      bursts: new Set(spans.map((timing) => Math.floor(Number(timing?.delay) / 420))).size,
      end: Math.max(...spans.map((timing) => timing?.endTime ?? 0)),
    };
  });
  expect(timings.bursts).toBe(4);
  expect(timings.end).toBeGreaterThanOrEqual(1800);
  expect(timings.end).toBeLessThanOrEqual(2400);
  await expect(confetti).toHaveCount(0);
  const review = exam.getByRole("button", { name: "Şıkları göster" });
  if (await review.isVisible()) {
    await expect(choices).toHaveCount(0);
    await review.click();
    await expect(choices).toHaveCount(4);
    for (const choice of await choices.all()) await expect(choice).toBeDisabled();
    await expect(choices.first()).toHaveAttribute("data-state", "correct");
    await expectLayout();
    await exam.getByRole("button", { name: "Çözümü göster" }).click();
    await expect(choices).toHaveCount(0);
    await expectLayout();
  }
  await page.reload();
  await expect(answer).toHaveText("mitigate");
  await expect(confetti).toHaveCount(0);
  await expect(answer).not.toBeFocused();
});

test("an incorrect answer reveals the right word without celebrating and expression tabs stay readable", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-01T09:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const exam = page.locator('.atlas-discovery-card[data-tone="exam"]');
  await exam.getByRole("button", { name: "B document", exact: true }).click();
  await expect(exam.locator("[data-visible-prompt] mark")).toBeFocused();
  await expect(exam.locator("[data-visible-prompt] mark")).toHaveText("mitigate");
  await expect(exam.getByText("Bu seçenek uygun değil").filter({ visible: true })).toBeVisible();
  await expect(exam.locator(".atlas-discovery-card__confetti")).toHaveCount(0);
  const phrase = page.locator('.atlas-discovery-card[data-tone="academic"]');
  await expect(phrase.getByRole("textbox")).toHaveCount(0);
  const quote = phrase.locator('blockquote[lang="en"]');
  const translation = phrase.locator('p[lang="tr"] > em');
  await expect(quote).toBeVisible();
  await expect(translation).toHaveCSS("font-style", "italic");
  await expect(phrase.getByText("EN", { exact: true })).toHaveCount(0);
  await expect(phrase.getByText("TR", { exact: true })).toHaveCount(0);
  expect((await quote.boundingBox())?.x).toBe((await translation.boundingBox())?.x);
  for (const card of [exam, phrase])
    await expect(card.getByRole("button", { name: "Kelime telaffuzu" })).toBeVisible();
  await phrase.getByRole("tab", { name: "Örnek cümle" }).focus();
  await page.keyboard.press("ArrowRight");
  const tip = phrase.getByRole("tab", { name: "Kullanım ipucu" });
  await expect(tip).toHaveAttribute("aria-selected", "true");
  await expect(phrase.getByRole("tabpanel")).toHaveCount(1);
  await expect(phrase.getByRole("tabpanel")).toContainText("bağı anlatır");
  const drainage = exam.locator('[data-visible-prompt] [data-word="drainage"]');
  const height = (await exam.boundingBox())?.height;
  await drainage.focus();
  const inspector = page.getByRole("dialog").filter({ hasText: "drainage" });
  await expect(inspector).toBeVisible();
  expect((await exam.boundingBox())?.height).toBe(height);
  await page.keyboard.press("Escape");
  await expect(inspector).toHaveCount(0);
});

test("an open dashboard refreshes discovery at Istanbul midnight with no answer carryover", async ({
  page,
}) => {
  const before = new Date("2026-12-01T20:59:50Z");
  await page.clock.install({ time: before });
  await page.clock.pauseAt(new Date(before.getTime() + 250));
  await page.goto("/");
  const discovery = page.locator(".atlas-discovery");
  await expect(discovery).toHaveAttribute("data-discovery-day", "2026-12-01");
  await expect(discovery.getByRole("timer")).toContainText("00:00:10");
  await discovery.getByRole("button", { name: "A mitigate", exact: true }).click();
  await page.clock.fastForward(10_001);
  await expect(discovery).toHaveAttribute("data-discovery-day", "2026-12-02");
  await expect(discovery.getByRole("timer")).toContainText("24:00:00");
  await expect(discovery.locator("[data-visible-prompt] mark")).toHaveCount(0);
  await expect(
    discovery.getByRole("group", { name: "Yanıt seçenekleri" }).getByRole("button"),
  ).toHaveCount(4);
});

test("both discovery cards share split listening, keyboard and accent preference", async ({
  page,
}) => {
  await installSpeechMock(page, false);
  await page.clock.setFixedTime(new Date("2026-12-01T09:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const exam = page.locator('.atlas-discovery-card[data-tone="exam"]');
  await exam.getByRole("button", { name: "A mitigate" }).click();
  const academic = page.locator('.atlas-discovery-card[data-tone="academic"]');
  const speak = /Kelime telaffuzu/;
  const stop = /Telaffuzu durdur/;
  const choice = /Aksanı değiştir/;
  const calls = () =>
    page.evaluate(
      () => (window as Window & { __speechMock: { calls: unknown[] } }).__speechMock.calls,
    );
  const before = await academic.boundingBox();
  await academic.getByRole("button", { name: speak }).click();
  await expect(academic.getByRole("button", { name: stop })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await calls()).toHaveLength(1);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await exam.getByRole("button", { name: speak }).click();
  await expect(academic.getByRole("button", { name: speak })).toBeVisible();
  await exam.getByRole("button", { name: stop }).click();
  const arrow = academic.getByRole("button", { name: choice });
  await arrow.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "Britanya İngilizcesi" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(arrow).toBeFocused();
  await arrow.click();
  await page.getByRole("menuitemradio", { name: "Amerikan İngilizcesi" }).click();
  expect(await calls()).toHaveLength(2);
  await expect(exam.getByRole("button", { name: /Kelime telaffuzu.*Amerikan/ })).toBeVisible();
  await exam.getByRole("button", { name: speak }).press("Space");
  const played = await calls();
  expect(played).toHaveLength(3);
  expect(played.map((call) => (call as { lang: string }).lang)).toEqual([
    "en-GB",
    "en-GB",
    "en-US",
  ]);
  await expect(academic).toHaveAttribute("data-tone", "academic");
  expect((await academic.boundingBox())?.height).toBe(before?.height);
  await page.reload();
  await expect(academic.getByRole("button", { name: /Aksanı değiştir.*Amerikan/ })).toBeVisible();
});

test("tablet answer choices remain clickable above the reserved footer", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const exam = page.locator('.atlas-discovery-card[data-tone="exam"]');
  const choice = exam.locator(".atlas-discovery-card__option").nth(2);
  for (const width of [768, 820]) {
    await page.setViewportSize({ width, height: 940 });
    await expect(choice).toBeVisible();
    await choice.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        choice.evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return [0.25, 0.5, 0.75].every((fraction) =>
            element.contains(document.elementFromPoint(left + width * fraction, top + height / 2)),
          );
        }),
      )
      .toBe(true);
  }
  await choice.click();
  await expect(exam.locator('.atlas-discovery-card__solution[data-correct="false"]')).toBeVisible();
});

test("the first request waits for a matching voice and cancels on an accent change", async ({
  page,
}) => {
  await installSpeechMock(page, false);
  await page.clock.setFixedTime(new Date("2026-12-01T09:00:00Z"));
  await page.goto("/");
  const academic = page.locator('.atlas-discovery-card[data-tone="academic"]');
  const voiceList = (languages: string[]) =>
    page.evaluate(
      (list) =>
        (
          window as Window & { __speechMock: { setVoices: (v: string[]) => void } }
        ).__speechMock.setVoices(list),
      languages,
    );
  const audio = academic.locator(".atlas-discovery-card__speech");
  const play = academic.getByRole("button", { name: /^Kelime telaffuzu/ });
  await voiceList([]);
  await play.click();
  await expect(audio).toHaveAttribute("data-audio-state", "loading");
  await expect(academic.getByRole("button", { name: /^Telaffuzu durdur/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await voiceList(["en-US"]);
  await expect(audio).toHaveAttribute("data-audio-state", "loading");
  await voiceList(["en-GB", "en-US"]);
  await expect(audio).toHaveAttribute("data-audio-state", "playing");
  await academic.getByRole("button", { name: /^Telaffuzu durdur/ }).click();
  await expect(audio).toHaveAttribute("data-audio-state", "canceled");
  await voiceList([]);
  await play.click();
  await academic.getByRole("button", { name: /^Aksanı değiştir/ }).click();
  await page.getByRole("menuitemradio", { name: "Amerikan İngilizcesi" }).click();
  await voiceList(["en-GB"]);
  await expect(audio).toHaveAttribute("data-audio-state", "idle");
  await play.click();
  await expect(audio.locator("[data-audio-error=true]")).toHaveText("US sesi yok.", {
    timeout: 5000,
  });
  expect(
    await page.evaluate(
      () => (window as Window & { __speechMock: { calls: unknown[] } }).__speechMock.calls.length,
    ),
  ).toBe(1);
});
