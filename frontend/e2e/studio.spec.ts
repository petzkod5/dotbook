import { readFile } from "node:fs/promises";
import path from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const example = path.resolve("../dotbook/examples/Alpine Glow.png");
async function capture(page: Page, name: string) {
  const proofs = process.env["DOTBOOK_PROOFS"];
  if (proofs) {
    await page.screenshot({
      path: path.join(proofs, `${name}.png`),
      animations: "disabled",
    });
  }
}
async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) {
    throw new Error("The element is not visible.");
  }
  return bounds;
}
async function start(page: Page) {
  await page.goto("/studio/");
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
  const bounds = await box(page.locator(".workspace"));
  for (const el of await page.locator(".paper").all()) {
    const paper = await box(el);
    expect(paper.x).toBeGreaterThan(bounds.x);
    expect(paper.x + paper.width).toBeLessThan(bounds.x + bounds.width);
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

function multipartField(body: string, name: string): string | null {
  const marker = `name="${name}"\r\n\r\n`;
  const start = body.indexOf(marker);
  if (start === -1) {
    return null;
  }
  const rest = body.slice(start + marker.length);
  const end = rest.indexOf("\r\n--");
  return end === -1 ? rest : rest.slice(0, end);
}

test("load the adjusted PNG only for the selected page and revision", async ({
  page,
}) => {
  const requests: {
    pageId: string | null;
    processed: string | null;
    book: string | null;
  }[] = [];
  await page.route("**/api/preview", async (route) => {
    const raw = route.request().postDataBuffer()?.toString("utf8") ?? "";
    requests.push({
      pageId: multipartField(raw, "page_id"),
      processed: multipartField(raw, "processed"),
      book: multipartField(raw, "book"),
    });
    await route.continue();
  });
  await start(page);
  for (const mode of ["Original", "Compare", "Puzzle"]) {
    await button(page, mode).click();
  }
  await expect(
    page.getByRole("img", { name: "Numbered puzzle" }),
  ).toBeVisible();
  expect(requests.map((r) => r.processed)).toEqual(["false"]);

  const adjusted = page.getByRole("img", { name: "Adjusted preview" });
  await button(page, "Adjusted").click();
  await expect(adjusted).toHaveAttribute("src", /^data:image\/png;base64,/);
  const first = await adjusted.evaluate((image: HTMLImageElement) => image.src);
  await button(page, "Mosaic").first().click();
  await button(page, "Adjusted").click();
  await expect(adjusted).toHaveAttribute("src", first);
  expect(requests).toHaveLength(2);

  await button(page, "The Red Fox Page 02").click();
  await expect(adjusted).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(adjusted).not.toHaveAttribute("src", first);
  const second = await adjusted.evaluate(
    (image: HTMLImageElement) => image.src,
  );
  await button(page, "Photo").click();
  await page.getByRole("slider", { name: "Crop zoom" }).press("ArrowRight");
  await expect(adjusted).not.toHaveAttribute("src", second);
  await adjusted.evaluate((image: HTMLImageElement) => image.decode());
  expect(requests.slice(1).map((r) => r.processed)).toEqual([
    "true",
    "true",
    "true",
  ]);
  expect(requests[1]?.pageId).not.toBe(requests[2]?.pageId);
  expect(requests[2]?.book).not.toBe(requests[3]?.book);
  await expect(page.getByRole("alert")).toHaveCount(0);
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
  await expect(
    page.getByRole("img", { name: "Adjusted preview" }),
  ).toBeVisible();
  await button(page, "Print").click();
  await page.getByLabel("Trim size").selectOption("A4");
  await page
    .getByRole("combobox", { name: "Front cover", exact: true })
    .selectOption({ label: "Photo · Alpine Glow" });
  await button(page, "Puzzle").click();
  await expect(button(page, "Export PDF")).toBeEnabled();
  await button(page, "Export PDF").click();
  const download = page.waitForEvent("download");
  await button(page, "Download interior PDF").click();
  const pdf = await readFile(await (await download).path());
  expect(pdf.toString("ascii", 0, 5)).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(40000);
  await button(page, "Export PDF").click();
  const covers = page.waitForEvent("download");
  await button(page, "Download covers PDF").click();
  expect((await covers).suggestedFilename()).toContain("covers.pdf");
  await page.reload();
  await expect(across).toHaveValue("47");
  await expect(button(page, "Offset")).toHaveAttribute("aria-pressed", "true");
});

test("keep physical markers and page order across a portable project round trip", async ({
  page,
}) => {
  const origins = new Set<string>();
  page.on("request", (r) => {
    if (r.url().startsWith("http")) {
      origins.add(new URL(r.url()).origin);
    }
  });
  await start(page);
  await button(page, "Page 01 options").click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(button(page, "Alpine Glow copy Page 02")).toBeVisible();
  await button(page, "Alpine Glow copy Page 02").dragTo(
    button(page, "The Red Fox Page 03"),
  );
  await expect(button(page, "Alpine Glow copy Page 03")).toBeVisible();
  await expect(button(page, "Export PDF")).toBeEnabled();
  await button(page, "Page 03 options").click();
  await page.getByRole("menuitem", { name: "Delete page" }).click();
  await button(page, "Delete page").click();
  await expect(button(page, "Desert Bloom Page 03")).toBeVisible();
  await button(page, "Edit palette").click();
  await page.getByLabel("Paste hex colors").fill("#231D17, #50AAEE, #FFCC11");
  await button(page, "Load").click();
  await page.getByLabel("Code 01").fill("B1");
  await page.getByLabel("Name 01").fill("Measured dark");
  await button(page, "Calibrate").click();
  await page.getByLabel("Swatch marker").selectOption("1");
  await page.getByLabel("Swatch image").setInputFiles(example);
  await page.locator(".calibration canvas").click();
  await expect(page.getByLabel("Hex 02")).not.toHaveValue("#50AAEE");
  await button(page, "Apply fixed palette").click();
  await page.getByLabel("Set dimensions in mm").check();
  await page.getByRole("slider", { name: "Dot spacing" }).press("ArrowRight");
  await expect(button(page, "Export PDF")).toBeEnabled();
  await button(page, "Wild Escapes").click();
  const event = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save project file" }).click();
  const archive = await event;
  expect(archive.suggestedFilename()).toBe("Wild Escapes.dotbook");
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();
  await page.getByLabel("Import book file").setInputFiles(await archive.path());
  await expect(button(page, "The Red Fox Page 02")).toBeVisible();
  await button(page, "Desert Bloom Page 03").click();
  await expect(page.getByRole("slider", { name: "Dot spacing" })).toHaveValue(
    "0.55",
  );
  await button(page, "Edit palette").click();
  await expect(page.getByLabel("Code 01")).toHaveValue("B1");
  await expect(page.getByLabel("Name 01")).toHaveValue("Measured dark");
  expect([...origins]).toEqual([new URL(page.url()).origin]);
});

test("isolate a subject on the crop and retain the selection", async ({
  page,
}) => {
  await start(page);
  await button(page, "The Red Fox Page 02").click();
  await button(page, "Adjusted").click();
  await button(page, "Photo").click();
  await page.getByLabel("Replace background").check();
  await page.getByLabel("Background method").selectOption("subject");
  const image = page.getByAltText("Subject selection");
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  const r = await box(image);
  await page.mouse.move(r.x + 0.1 * r.width, r.y + 0.15 * r.height);
  await page.mouse.down();
  await page.mouse.move(r.x + 0.95 * r.width, r.y + 0.93 * r.height, {
    steps: 8,
  });
  await page.mouse.up();
  await page.getByText("Box position").click();
  await expect(page.getByLabel("Box left")).toHaveValue("10");
  await expect(button(page, "Export PDF")).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await button(page, "The Red Fox Page 02").click();
  await button(page, "Photo").click();
  await button(page, "Adjusted").click();
  await expect(image).toBeVisible();
  await button(page, "Reset selection").scrollIntoViewIfNeeded();
  await capture(page, "subject");
  await page.getByText("Box position").click();
  await expect(page.getByLabel("Box top")).toHaveValue("15");
  await button(page, "Reset selection").click();
  await expect(page.getByLabel("Box top")).toHaveValue("5");
});

test("review print guidance and download a synthetic proof and combined book", async ({
  page,
}) => {
  await start(page);
  await button(page, "Export PDF").click();
  await expect(page.getByText(/Smallest label/)).toBeVisible();
  await page.getByLabel("Print guidance").selectOption("DocuCopies");
  await expect(page.getByText(/printed cover count/)).toBeVisible();
  await page.getByLabel("Print guidance").selectOption("Mixam");
  await expect(page.getByText(/0.125″ bleed/)).toBeVisible();
  await capture(page, "export");
  const proof = page.waitForEvent("download");
  await page.getByRole("link", { name: /Download Letter proof kit/ }).click();
  expect((await proof).suggestedFilename()).toBe("dotbook-proof.pdf");
  const combined = page.waitForEvent("download");
  await button(page, "Download combined PDF").click();
  expect((await combined).suggestedFilename()).toContain("-combined.pdf");
});

test("resize a 50.3 MP photo for upload and reopen the untouched original", async ({
  page,
}) => {
  await start(page);
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();

  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 8192;
    canvas.height = 6144;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Cannot create the synthetic photo.");
    }
    context.fillStyle = "#168887";
    context.fillRect(0, 0, 4096, 6144);
    const url = canvas.toDataURL("image/jpeg");
    canvas.width = 0;
    return url.slice(url.indexOf(",") + 1);
  });
  const original = Buffer.from(base64, "base64");
  const normal = await readFile(example);
  const decode = page.waitForRequest("**/api/decode");
  await page.getByLabel("Add photo files").setInputFiles([
    { name: "Large.jpg", mimeType: "image/jpeg", buffer: original },
    { name: "Normal.png", mimeType: "image/png", buffer: normal },
  ]);
  await expect(button(page, "Large Page 01")).toBeVisible();
  await expect(button(page, "Normal Page 02")).toBeVisible();
  const sent = Number(await (await decode).headerValue("content-length"));
  expect(sent).toBeGreaterThan(normal.length);
  expect(sent).toBeLessThan(normal.length + original.length);
  await button(page, "Original").click();
  const image = page.getByAltText("Large", { exact: true });
  await expect(image).toHaveJSProperty("naturalWidth", 1400);
  await expect(image).toHaveJSProperty("naturalHeight", 1050);

  await button(page, "Print").click();
  await page
    .getByRole("combobox", { name: "Front cover", exact: true })
    .selectOption({ label: "Photo · Large" });
  await button(page, "Export PDF").click();
  const covers = page.waitForEvent("download");
  await button(page, "Download covers PDF").click();
  expect((await covers).suggestedFilename()).toContain("covers.pdf");

  await button(page, "Untitled book").click();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save project file" }).click();
  const archive = await (await saved).path();
  expect((await readFile(archive)).includes(original)).toBe(true);
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();
  await page.getByLabel("Import book file").setInputFiles(archive);
  await expect(button(page, "Large Page 01")).toBeVisible();
  await expect(page.getByRole("img", { name: "Colored mosaic" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("upload a separate cover image, export it and keep it across a project round trip", async ({
  page,
}) => {
  await start(page);
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();
  await page.getByLabel("Add photo files").setInputFiles(example);
  await expect(button(page, "Alpine Glow Page 01")).toBeVisible();
  await button(page, "Print").click();
  const cover = path.resolve("../dotbook/examples/The Red Fox.png");
  await page.getByLabel("Upload front cover image").setInputFiles(cover);
  const front = page.getByRole("combobox", {
    name: "Front cover",
    exact: true,
  });
  await expect(front.locator("option:checked")).toHaveText("Uploaded image");
  await expect(
    page.getByRole("img", { name: "Uploaded front cover" }),
  ).toBeVisible();
  await expect(button(page, "Alpine Glow Page 01")).toBeVisible();
  await button(page, "Export PDF").click();
  const combined = page.waitForEvent("download");
  await button(page, "Download combined PDF").click();
  const pdf = await readFile(await (await combined).path());
  expect(pdf.toString("ascii", 0, 5)).toBe("%PDF-");

  await button(page, "Untitled book").click();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save project file" }).click();
  const archive = await (await saved).path();
  expect((await readFile(archive)).includes(await readFile(cover))).toBe(true);
  await button(page, "New book").click();
  await expect(page.getByText("Add your first photo")).toBeVisible();
  await page.getByLabel("Import book file").setInputFiles(archive);
  await expect(button(page, "Alpine Glow Page 01")).toBeVisible();
  await button(page, "Print").click();
  await expect(front.locator("option:checked")).toHaveText("Uploaded image");
  await page.reload();
  await button(page, "Print").click();
  await expect(front.locator("option:checked")).toHaveText("Uploaded image");
});

test("cap a page's markers from the inspector and keep the cap after reload", async ({
  page,
}) => {
  await start(page);
  const cap = page.getByLabel("Max markers on this page");
  await expect(cap).toHaveValue("0");
  const preview = page.waitForResponse(
    (r) => r.url().includes("/api/preview") && r.ok(),
  );
  await cap.fill("3");
  const data = (await (await preview).json()) as {
    numbers: (number | null)[];
  };
  expect(data.numbers.filter((n) => n !== null)).toHaveLength(3);
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeEnabled();
  await page.reload();
  await expect(page.getByLabel("Max markers on this page")).toHaveValue("3");
});
