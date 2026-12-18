import { afterEach, expect, it, vi } from "vitest";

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
  expect(await photoUpload(jpeg, "decode")).toBe(jpeg);
  expect(decode).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledOnce();
});

it("keeps server HEIC support when the browser cannot read the photo", async () => {
  stubImage(0, 0);
  const heic = new Blob(["....ftypheic"]);
  expect(await photoUpload(heic, "decode")).toBe(heic);
});

it("leaves animations for the server to reject", async () => {
  const decode = stubImage(8192, 6144);
  const png = new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    "\0\0\0\0acTL....",
  ]);
  const webp = new Blob(["RIFF....WEBPVP8X....\x02"]);
  expect(await photoUpload(png, "decode")).toBe(png);
  expect(await photoUpload(webp, "decode")).toBe(webp);
  expect(decode).not.toHaveBeenCalled();
});

it.each([
  ["decode", 1050, 1400],
  ["cover", 4050, 5400],
] as const)(
  "preserves the portrait aspect ratio for %s",
  async (purpose, width, height) => {
    stubImage(6144, 8192);
    const drawImage = vi.fn();
    const resized = new Blob(["resized"]);
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (callback: BlobCallback) => {
        callback(resized);
      },
    };
    vi.stubGlobal("document", { createElement: () => canvas });
    expect(await photoUpload(jpeg, purpose)).toBe(resized);
    expect(drawImage).toHaveBeenCalledWith(
      expect.anything(),
      0,
      0,
      width,
      height,
    );
    expect(canvas.width).toBe(0);
  },
);
