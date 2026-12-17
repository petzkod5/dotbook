import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const example = path.resolve("../dotbook/examples/Alpine Glow.png");
async function capture(page: Page, name: string) {
  if (process.env.DOTBOOK_PROOFS)
    await page.screenshot({
      path: path.join(process.env.DOTBOOK_PROOFS, name + ".png"),
      animations: "disabled",
    });
}
async function start(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("img", { name: "Colored mosaic" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
test("inspect the example, switch modes and check tablet controls", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page);
  await capture(page, "desktop");
  await button(page, "Compare").click();
  await expect(page.locator(".paper")).toHaveCount(2);
  await page
    .locator(".original")
    .evaluate((node: HTMLImageElement) => node.decode());
  const bounds = await page.locator(".workspace").boundingBox();
  for (const el of await page.locator(".paper").all()) {
    const box = await el.boundingBox();
    expect(box!.x).toBeGreaterThan(bounds!.x);
    expect(box!.x + box!.width).toBeLessThan(bounds!.x + bounds!.width);
  }
  await capture(page, "compare");
  await button(page, "Puzzle").click();
  await button(page, "Zoom in").click();
  await expect(button(page, "125%")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Numbered puzzle" }),
  ).toBeVisible();
  await button(page, "Fit to workspace").click();
  await button(page, "Toggle color theme").click();
  await capture(page, "dark");
  await button(page, "Toggle color theme").click();
  await button(page, "Mosaic").first().click();
  await page.setViewportSize({ width: 834, height: 1112 });
  await capture(page, "tablet");
  await button(page, "Show pages").click();
  await button(page, "The Red Fox Page 02").click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "mobile");
  await button(page, "Show settings").click();
  await expect(button(page, "Edit palette")).toBeVisible();
  expect(errors).toEqual([]);
});
test("upload, edit and download a numbered PDF, then reopen", async ({
  page,
}) => {
  await start(page);
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();
  await page.getByLabel("Add photo files").setInputFiles(example);
  await expect(button(page, "Alpine Glow Page 01")).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  const across = page.getByRole("slider", { name: "Dots across" });
  await across.press("ArrowLeft");
  await expect(page.getByText(/47 ×/)).toBeVisible();
  await button(page, "Offset").click();
  await button(page, "Photo").click();
  await button(page, "Adjusted").click();
  await page.getByRole("slider", { name: "Crop zoom" }).press("ArrowRight");
  await expect(page.getByRole("img", { name: "Adjusted photo" })).toBeVisible();
  await button(page, "Print").click();
  await page.getByLabel("Trim size").selectOption("A4");
  await button(page, "Puzzle").click();
  await expect(button(page, "Export PDF")).toBeEnabled();
  await button(page, "Export PDF").click();
  const download = page.waitForEvent("download");
  await button(page, "Download interior PDF").click();
  const pdf = await readFile(await (await download).path());
  expect(pdf.toString("ascii", 0, 5)).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(40000);
  await page.reload();
  await expect(across).toHaveValue("47");
  await expect(button(page, "Offset")).toHaveAttribute("aria-pressed", "true");
});
