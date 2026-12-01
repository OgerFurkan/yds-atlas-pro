import { expect, test } from "../../../frontend/config/playwright/test-fixtures";

test("mobile Atlas dismisses on outside taps without losing the conversation draft", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "mobile");
  await page.goto("/");
  const launcher = page.getByRole("button", { name: "Atlas'a sor", exact: true });
  await expect(launcher).toBeVisible();
  const rect = await launcher.boundingBox(),
    viewport = page.viewportSize()!;
  expect(rect!.width).toBeLessThanOrEqual(60);
  expect(rect!.width).toBeGreaterThanOrEqual(56);
  expect(viewport.width - rect!.x - rect!.width).toBeLessThanOrEqual(24);
  expect(rect!.y).toBeGreaterThan(viewport.height / 2);
  expect(
    await launcher.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return Array.from(document.querySelectorAll("main button, main a[href]")).every((action) => {
        const r = action.getBoundingClientRect();
        return r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom;
      });
    }),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("atlas-mobile-chat.png"), animations: "disabled" });
  await launcher.tap();
  const chat = page.getByRole("dialog", { name: /Atlas/i });
  const composer = chat.getByRole("textbox");
  const trigger = chat.getByRole("button", { name: "Atlas AI Coach", exact: true });
  await composer.fill("Sentetik taslak");
  await trigger.tap();
  await expect(chat.getByRole("menuitem")).toHaveCount(2);
  await composer.tap();
  await expect(chat.getByRole("menu")).toBeHidden();
  await expect(chat).toBeVisible();

  await trigger.tap();
  await page.getByRole("button", { name: "Menüyü aç" }).tap();
  await expect(chat).toBeHidden();
  await expect(page.getByRole("button", { name: "Ayarlar" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(launcher).toBeVisible();

  await launcher.tap();
  await expect(composer).toHaveValue("Sentetik taslak");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(chat).toBeVisible();
  await chat.getByRole("button", { name: "Sohbeti kapat" }).tap();
  await expect(chat).toBeHidden();
  await expect(launcher).toBeVisible();
  await launcher.tap();
  await expect(composer).toHaveValue("Sentetik taslak");
  await trigger.tap();
  await expect(chat.getByRole("menuitem")).toHaveCount(2);
});
