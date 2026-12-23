import path from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { copy } from "../src/home/copy";
import { LENGTH } from "../src/home/story";

const sizes = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "tablet landscape", width: 1112, height: 780 },
  { name: "phone", width: 390, height: 664 },
  { name: "phone landscape", width: 844, height: 390 },
];
async function capture(page: Page, name: string) {
  const proofs = process.env["DOTBOOK_PROOFS"];
  if (proofs) {
    await page.screenshot({ path: path.join(proofs, `${name}.png`) });
  }
}
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name });
/** The finished page counts all of its dots. */
const total = (page: Page) => page.getByText("2,000", { exact: true });
const scroll = (page: Page, screens: number) =>
  page.evaluate((n) => {
    window.scrollTo(0, n * window.innerHeight);
  }, screens);

for (const { name, ...viewport } of sizes) {
  test(`scroll the whole story on ${name}`, async ({ page }) => {
    const errors: string[] = [];
    const requests: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => requests.push(new URL(r.url()).pathname));
    await page.setViewportSize(viewport);
    await page.goto("/");
    const marker = page.getByRole("button", {
      name: copy.labels.marker("03"),
      exact: true,
    });
    await expect(heading(page, copy.name)).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByRole("link", { name: copy.studio })).toHaveCount(3);
    await expect(marker).toBeHidden();

    await scroll(page, 1.7);
    await expect(page.getByText(copy.colored)).toBeInViewport({ ratio: 1 });
    await expect(total(page)).toBeHidden();
    await expect(marker).toBeVisible();
    await marker.click();

    await scroll(page, 2.7);
    await expect(total(page)).toBeInViewport({ ratio: 1 });

    await scroll(page, LENGTH);
    await expect(heading(page, copy.book.title)).toBeInViewport({ ratio: 1 });
    await expect(marker).toBeHidden();
    await capture(page, `home-${name}`);
    const spare = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(spare).toBe(0);
    expect(errors).toEqual([]);
    expect(requests.filter((url) => url.startsWith("/api"))).toEqual([]);

    await page.getByRole("link", { name: copy.studio }).last().click();
    await expect(page).toHaveURL(/\/studio\/$/);
  });
}

test("move the name from the hero into the header", async ({ page }) => {
  await page.goto("/");
  const logo = page.getByRole("banner").getByRole("link", { name: copy.name });
  const name = heading(page, copy.name);
  await expect(name).toBeInViewport({ ratio: 1 });
  await expect(logo).toBeHidden();
  await scroll(page, 0.5);
  await expect(logo).toBeVisible();
  await expect(name).toHaveCSS("opacity", "0");
  // One word replaces the other in the same place, so the change cannot be seen.
  const from = await name.boundingBox();
  const to = await logo.getByText(copy.name).boundingBox();
  for (const side of ["x", "y", "width", "height"] as const) {
    expect(from?.[side]).toBeCloseTo(to?.[side] ?? 0, 0);
  }
  await scroll(page, 0);
  await expect(logo).toBeHidden();
  await expect(name).toHaveCSS("opacity", "1");
});

test("keep the line below the moving name", async ({ page }) => {
  await page.goto("/");
  const name = heading(page, copy.name);
  const line = page.getByText(copy.line);
  for (const { name: size, ...viewport } of sizes) {
    await page.setViewportSize(viewport);
    for (const screens of [0, 0.15, 0.25, 0.35, 0.45]) {
      await scroll(page, screens);
      await expect
        .poll(
          async () => {
            const above = await name.boundingBox();
            const below = await line.boundingBox();
            return (below?.y ?? 0) - (above?.y ?? 0) - (above?.height ?? 0);
          },
          { message: `${size} at ${screens} screens` },
        )
        .toBeGreaterThan(0);
    }
  }
});

test("open the studio from the header and come back", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("link", { name: copy.studio })
    .click();
  await expect(page.getByRole("img", { name: "Colored mosaic" })).toBeVisible();
  await page.getByRole("link", { name: "DotBook home" }).click();
  await expect(heading(page, copy.name)).toBeVisible();
});

test("color dots with the pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(heading(page, copy.name)).toBeVisible();
  const color = () =>
    page.locator("canvas").evaluate((node: HTMLCanvasElement) => {
      const at = node.width / node.clientWidth;
      const pixel = node
        .getContext("2d")
        ?.getImageData(1250 * at, 860 * at, 24 * at, 24 * at).data;
      return Array.from(pixel ?? []).reduce((sum, v) => sum + v, 0);
    });
  await expect.poll(color).toBeGreaterThan(0);
  const before = await color();
  await page.mouse.move(1240, 850);
  await page.mouse.move(1270, 880, { steps: 4 });
  await expect.poll(color).not.toBe(before);
});

test("show finished chapters without movement when asked", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await scroll(page, LENGTH);
  await expect(heading(page, copy.book.title)).toBeInViewport({ ratio: 1 });
  const frame = () => page.locator("canvas").screenshot();
  await expect
    .poll(async () => (await frame()).equals(await frame()))
    .toBe(true);
});

test("keep the chapter when a tablet rotates", async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1112 });
  await page.goto("/");
  await scroll(page, 2.75);
  await expect(total(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1112, height: 834 });
  await expect
    .poll(() => page.evaluate(() => window.scrollY / window.innerHeight))
    .toBeCloseTo(2.75, 1);
  await expect(total(page)).toBeInViewport({ ratio: 1 });
});
