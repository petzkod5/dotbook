import path from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { copy } from "../src/home/copy";
import { LENGTH } from "../src/home/story";

const sizes = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "tablet landscape", width: 1112, height: 780 },
  { name: "phone", width: 390, height: 664 },
  { name: "small phone", width: 360, height: 560 },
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
    await expect(page.getByRole("link", { name: copy.studio })).toHaveCount(2);
    await expect(marker).toBeHidden();

    await scroll(page, 1.7);
    await expect(page.getByText(copy.colored)).toBeInViewport({ ratio: 1 });
    await expect(total(page)).toBeHidden();
    await expect(marker).toBeVisible();
    // Fingers need 24 pixels from the middle of one marker to the next.
    const [one, two] = await Promise.all(
      ["01", "02"].map((n) =>
        page.getByRole("button", { name: copy.labels.marker(n) }).boundingBox(),
      ),
    );
    expect(
      Math.hypot((one?.x ?? 0) - (two?.x ?? 0), (one?.y ?? 0) - (two?.y ?? 0)),
    ).toBeGreaterThanOrEqual(24);
    const { width: w = 0, height: h = 0 } = (await marker.boundingBox()) ?? {};
    expect(Math.min(w, h)).toBeGreaterThan(20);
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

for (const { name: size, ...viewport } of sizes.filter(({ name }) =>
  ["desktop", "phone"].includes(name),
)) {
  test(`move the name from the hero into the header on ${size}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const logo = page
      .getByRole("banner")
      .getByRole("link", { name: copy.name });
    const name = heading(page, copy.name);
    await expect(name).toBeInViewport({ ratio: 1 });
    await expect(logo).toBeHidden();
    await scroll(page, 0.5);
    await expect(logo).toBeVisible();
    await expect(name).toHaveCSS("opacity", "0");
    // One word replaces the other in the same place, so the change cannot be seen.
    for (const part of [0, 1]) {
      const from = await name.locator(".part").nth(part).boundingBox();
      const to = await logo.locator(".part").nth(part).boundingBox();
      for (const side of ["x", "y", "width", "height"] as const) {
        expect(from?.[side]).toBeCloseTo(to?.[side] ?? 0, 0);
      }
    }
    await scroll(page, 0);
    await expect(logo).toBeHidden();
    await expect(name).toHaveCSS("opacity", "1");
  });
}

test("color the blank dot in the name", async ({ page }) => {
  await page.goto("/");
  const dots = heading(page, copy.name).locator(".dot");
  await expect(dots).toHaveCount(2);
  await expect(dots.first()).not.toHaveClass(/inked/);
  await expect(dots.last()).toHaveClass(/inked/);
  await dots.first().hover();
  await expect(dots.first()).toHaveClass(/inked/);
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

const closing = (page: Page) => heading(page, copy.book.title);
const portrait = { width: 390, height: 664 };
const landscape = { width: 844, height: 390 };
for (const { name, from, to, place, words } of [
  {
    name: "a tablet on the finished page",
    from: { width: 834, height: 1112 },
    to: { width: 1112, height: 834 },
    place: 2.75,
    words: total,
  },
  {
    name: "a tablet at the end",
    from: { width: 834, height: 1112 },
    to: { width: 1112, height: 834 },
    place: LENGTH,
    words: closing,
  },
  {
    name: "a phone at the end",
    from: portrait,
    to: landscape,
    place: LENGTH,
    words: closing,
  },
  {
    name: "a phone at the end, back upright",
    from: landscape,
    to: portrait,
    place: LENGTH,
    words: closing,
  },
]) {
  test(`keep the place when rotating ${name}`, async ({ page }) => {
    await page.setViewportSize(from);
    await page.goto("/");
    await scroll(page, place);
    await expect(words(page)).toBeInViewport({ ratio: 1 });
    await page.setViewportSize(to);
    await expect
      .poll(() => page.evaluate(() => window.scrollY / window.innerHeight))
      .toBeCloseTo(place, 1);
    await expect(words(page)).toBeInViewport({ ratio: 1 });
  });
}

test("keep the place after a reload", async ({ page }) => {
  await page.goto("/");
  await scroll(page, 2.75);
  await expect(total(page)).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(total(page)).toBeInViewport({ ratio: 1 });
});

test("show keyboard focus against every color", async ({ page }) => {
  await page.goto("/");
  const link = page
    .getByRole("banner")
    .getByRole("link", { name: copy.studio });
  for (const { place, ring } of [
    { place: 0, ring: "rgb(7, 31, 46)" },
    { place: 1.7, ring: "rgb(255, 255, 255)" },
    { place: LENGTH, ring: "rgb(7, 31, 46)" },
  ]) {
    await scroll(page, place);
    await page.keyboard.press("Tab");
    await link.focus();
    await expect(link).toHaveCSS("outline-color", ring);
    await expect(link).toHaveCSS("outline-style", "solid");
  }
});
