import { afterEach, expect, it, vi } from "vitest";

import { defaultPrint, MAX_BYTES } from "./model";
import { photoUpload } from "./upload";

const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])]);

function stubImage(width: number, height: number) {
  const decode = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = width;
      naturalHeight = height;
      onload?: () => void;
      onerror?: () => void;
      decode = decode;
      removeAttribute = vi.fn();

      set src(_url: string) {
        if (width) {
          this.onload?.();
        } else {
          this.onerror?.();
        }
      }
    },
  );
  return decode;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("sends the original at exactly 50 megapixels without decoding it", async () => {
  const decode = stubImage(10000, 5000);
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  expect(await photoUpload(jpeg)).toBe(jpeg);
  expect(decode).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledOnce();
});

it("keeps server HEIC support when the browser cannot read the photo", async () => {
  stubImage(0, 0);
  const heic = new Blob(["....ftypheic"]);
  expect(await photoUpload(heic)).toBe(heic);
});

it("leaves animations for the server to reject", async () => {
  const decode = stubImage(8192, 6144);
  const png = new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    "\0\0\0\0acTL....",
  ]);
  const webp = new Blob(["RIFF....WEBPVP8X....\x02"]);
  expect(await photoUpload(png)).toBe(png);
  expect(await photoUpload(webp)).toBe(webp);
  expect(decode).not.toHaveBeenCalled();
});

function stubCanvas(...outputs: Blob[]) {
  const context = { drawImage: vi.fn(), fillRect: vi.fn() };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: vi.fn((callback: BlobCallback, _type: string) => {
      callback(outputs.shift() ?? null);
    }),
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  return { canvas, context };
}

it.each([
  [undefined, 1050, 1400],
  ["Letter", 2475, 3300],
  ["A4", 2631, 3508],
  ["A5", 1861, 2481],
  ["8 × 8", 1800, 2400],
  ["Custom", 4050, 5400],
] as const)(
  "preserves the portrait aspect ratio at the target resolution for %s",
  async (paper, width, height) => {
    stubImage(6144, 8192);
    const resized = new Blob(["resized"]);
    const { canvas, context } = stubCanvas(resized);
    const cover = paper ? { ...defaultPrint(), paper, width: 18 } : undefined;
    expect(await photoUpload(jpeg, cover)).toBe(resized);
    expect(context.drawImage).toHaveBeenCalledWith(
      expect.anything(),
      0,
      0,
      width,
      height,
    );
    expect(canvas.width).toBe(0);
  },
);

it.each([
  ["image/webp", new Blob(["RIFF....WEBPVP8 "])],
  [
    "image/png",
    new Blob([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      "\0\0\0\0IDAT....",
    ]),
  ],
] as const)(
  "flattens %s onto white if the encoder returns an oversized PNG",
  async (type, original) => {
    stubImage(8192, 6144);
    const oversized = new Blob([], { type: "image/png" });
    Object.defineProperty(oversized, "size", { value: MAX_BYTES + 1 });
    const fallback = new Blob(["fallback"], { type: "image/jpeg" });
    const { canvas, context } = stubCanvas(oversized, fallback);
    expect(await photoUpload(original, defaultPrint())).toBe(fallback);
    expect(canvas.toBlob.mock.calls.map((call) => call[1])).toEqual([
      type,
      "image/jpeg",
    ]);
    expect(context).toMatchObject({
      globalCompositeOperation: "destination-over",
      fillStyle: "#fff",
    });
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 3300, 2475);
  },
);
