import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { loopbackBrowser } from "../../../frontend/config/playwright/loopback.ts";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { origin, credentials, words, single, report } = JSON.parse(input);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{1,5}\/$/);
const { chromium, expect } = createRequire(
  new URL("../../../frontend/package.json", import.meta.url),
)("@playwright/test");
const browser = await chromium.launch({ ...loopbackBrowser.launchOptions, channel: "chrome" });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(10_000);
  let deleteRequests = 0;
  page.on("request", (request) => {
    if (request.method() === "DELETE" && new URL(request.url()).pathname.startsWith("/api/words"))
      deleteRequests++;
  });
  await page.goto(origin + "#login");
  const form = page.getByRole("form", { name: "Hesap giriş formu" });
  await form.getByLabel("E-posta adresi").fill(credentials.email);
  await form.getByLabel("Şifre", { exact: true }).fill(credentials.password);
  await form.getByRole("button", { name: "Giriş yap", exact: true }).click();
  await page.getByRole("button", { name: "Hesabım", exact: true }).waitFor();
  await page.goto(origin + "#library");
  const selectWord = (word) =>
    page.getByRole("checkbox", { name: `${word} kelimesini seç`, exact: true });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: `${single} kelimesini sil`, exact: true }).click();
  await expect(page.getByText("Kelime silindi.", { exact: true })).toBeVisible();
  await expect(selectWord(single)).toHaveCount(0);
  for (const word of words) await selectWord(word).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Seçilenleri sil" }).click();
  await expect(page.getByText("Seçili kelimeler silindi.", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Hesabım", exact: true }).waitFor();
  for (const word of words) await expect(selectWord(word)).toHaveCount(0);
  assert.equal(deleteRequests, 2);
  await writeFile(report, JSON.stringify({ deleteRequests }));
} finally {
  await browser.close();
}
