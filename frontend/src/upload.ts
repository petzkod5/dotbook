import { MAX_BYTES } from "./model";

const MAX_PIXELS = 50_000_000;
const WORKING_EDGE = 1400;
const COVER_EDGE = 18 * 300; // Largest supported trim at 300 ppi.

// Archives store untyped blobs. Only transcode formats accepted by /api/decode,
// and leave animated images for the server's still-photo validation.
async function stillFormat(
  blob: Blob,
): Promise<"jpeg" | "png" | "webp" | "heic" | null> {
  const header = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  const signature = String.fromCharCode(...header);
  if (signature.startsWith("\xff\xd8\xff")) {
    return "jpeg";
  }
  if (signature.startsWith("\x89PNG\r\n\x1a\n")) {
    return "png";
  }
  if (signature.startsWith("RIFF") && signature.slice(8, 12) === "WEBP") {
    const animated =
      signature.slice(12, 16) === "VP8X" && ((header[20] ?? 0) & 2) !== 0;
    return animated ? null : "webp";
  }
  return /^ftyp(?:heic|heix|mif1)/.test(signature.slice(4)) ? "heic" : null;
}

async function isStillPng(blob: Blob): Promise<boolean> {
  // APNG has an acTL chunk before the first IDAT.
  const data = new DataView(await blob.arrayBuffer());
  for (
    let offset = 8;
    offset + 12 <= data.byteLength;
    offset += 12 + data.getUint32(offset)
  ) {
    const chunk = String.fromCharCode(
      ...new Uint8Array(data.buffer, offset + 4, 4),
    );
    if (chunk === "acTL") {
      return false;
    }
    if (chunk === "IDAT") {
      return true;
    }
  }
  return false;
}

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, 0.96);
  });
}

async function resize(
  image: HTMLImageElement,
  edge: number,
  type: string,
): Promise<Blob> {
  const { naturalWidth: width, naturalHeight: height } = image;
  const scale = edge / Math.max(width, height);
  const canvas = document.createElement("canvas");
  try {
    await image.decode();
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Could not prepare the photo.");
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let resized = await encode(canvas, type);
    if (resized && resized.size > MAX_BYTES && type === "image/png") {
      resized = await encode(canvas, "image/webp");
    }
    if (!resized || resized.size > MAX_BYTES) {
      throw new Error("Could not resize the photo.");
    }
    return resized;
  } catch (cause) {
    throw new Error(
      "This browser couldn’t resize the photo. Try a smaller copy or a JPEG.",
      { cause },
    );
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function photoUpload(
  original: Blob,
  purpose: "decode" | "cover",
): Promise<Blob> {
  const format = await stillFormat(original);
  if (!format) {
    return original;
  }

  const image = new Image();
  const url = URL.createObjectURL(original);
  try {
    // Read intrinsic dimensions without forcing a full decode for ordinary photos.
    const loaded = await new Promise<boolean>((resolve) => {
      image.onload = () => {
        resolve(true);
      };
      image.onerror = () => {
        resolve(false);
      };
      image.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    // Some browsers cannot display HEIC. Keep the server decoder available.
    if (!loaded || width * height <= MAX_PIXELS) {
      return original;
    }
    if (format === "png" && !(await isStillPng(original))) {
      return original;
    }

    const edge = purpose === "decode" ? WORKING_EDGE : COVER_EDGE;
    const type =
      format === "png" || format === "webp" ? "image/png" : "image/jpeg";
    return await resize(image, edge, type);
  } finally {
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
