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
  expect(rect!.width).toBe(48);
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
  const cdp = await page.context().newCDPSession(page);
  const x = rect!.x + rect!.width / 2;
  const y = rect!.y + rect!.height / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: 42, y: 242 }],
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await expect(page.locator(".atlas-chat-dock")).toHaveAttribute("data-edge", "left");
  await expect(page.getByRole("dialog", { name: /Atlas/i })).toBeHidden();
  await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(218);
  await page.reload();
  await expect(page.locator(".atlas-chat-dock")).toHaveAttribute("data-edge", "left");
  await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(218);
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
