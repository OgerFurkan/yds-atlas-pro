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
  // The dock's invisible viewport must allow clicks through to the original CTA.
  const plan = page.getByRole("button", { name: "Planı görüntüle" });
  await expect(plan).toBeVisible();
  await plan.click({ trial: true });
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

  const parked = await launcher.boundingBox();
  for (const top of [450, 1050, 240, 0]) {
    const scrollY = await page.evaluate(async (value) => {
      window.scrollTo({ top: value, behavior: "instant" });
      await new Promise(requestAnimationFrame);
      return window.scrollY;
    }, top);
    if (top > 0) expect(scrollY).toBeGreaterThan(0);
    expect(await launcher.boundingBox()).toEqual(parked);
  }
  await page.goto("/#library");
  await expect(page.getByRole("heading", { name: "Kelime kütüphanen" })).toBeVisible();
  expect(await launcher.boundingBox()).toEqual(parked);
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

test("mobile Atlas follows a touch to both edges and clamps to the visual viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await page.goto("/");
  const launcher = page.getByRole("button", { name: "Atlas'a sor", exact: true });
  await expect(launcher).toBeVisible();
  const dock = page.locator(".atlas-chat-dock");
  const drag = async (x: number, y: number) => {
    const start = (await launcher.boundingBox())!;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: start.x + start.width / 2, y: start.y + start.height / 2 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    const moving = (await launcher.boundingBox())!;
    expect(Math.abs(moving.x + moving.width / 2 - x)).toBeLessThan(3);
    expect(Math.abs(moving.y + moving.height / 2 - y)).toBeLessThan(3);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("dialog", { name: /Atlas/i })).toBeHidden();
  };
  try {
    await drag(105, 260);
    await expect(dock).toHaveAttribute("data-edge", "left");
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.x)).toBe(16);
    await drag(284, 490);
    await expect(dock).toHaveAttribute("data-edge", "right");
    await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(466);
  } finally {
    await cdp.detach();
  }

  const viewport = page.viewportSize()!;
  await page.evaluate(() => {
    const vv = window.visualViewport!;
    Object.defineProperty(vv, "height", { configurable: true, value: 380 });
    vv.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(async () => {
      const rect = (await launcher.boundingBox())!;
      return Math.round(rect.y + rect.height);
    })
    .toBe(364);
  await page.evaluate(() => {
    const vv = window.visualViewport!;
    Reflect.deleteProperty(vv, "height");
    vv.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => Math.round((await launcher.boundingBox())!.y)).toBe(466);
  await expect
    .poll(async () => {
      const rect = (await launcher.boundingBox())!;
      return Math.round(rect.x + rect.width);
    })
    .toBe(viewport.width - 16);
});
