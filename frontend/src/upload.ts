import { MAX_BYTES, type Print } from "./model";

const MAX_PIXELS = 50_000_000;
const WORKING_EDGE = 1400;

// Bound the upload by the trim. The PDF renderer fits it inside the margins.
function coverEdge({ paper, width, height }: Print): number {
  switch (paper) {
    case "Letter":
      return 3300;
    case "A4":
      return 3508;
    case "A5":
      return 2481;
    case "8 × 8":
      return 2400;
    default:
      return Math.ceil(Math.min(18, Math.max(width, height)) * 300);
  }
}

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
  let offset = 8;
  while (offset + 12 <= blob.size) {
    const header = await blob.slice(offset, offset + 8).arrayBuffer();
    const chunk = String.fromCharCode(...new Uint8Array(header, 4, 4));
    if (chunk === "acTL") {
      return false;
    }
    if (chunk === "IDAT") {
      return true;
    }
    offset += 12 + new DataView(header).getUint32(0);
  }
  return false;
}

function encode(
  canvas: HTMLCanvasElement,
  type: string,
  quality = 0.96,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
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
    // Browsers without a WebP encoder can return PNG instead. Composite
    // onto the white page before switching to a format without alpha.
    if (!resized || resized.size > MAX_BYTES) {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      resized = await encode(canvas, "image/jpeg", 0.9);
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
  cover?: Print,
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

    const edge = cover ? coverEdge(cover) : WORKING_EDGE;
    const type = format === "heic" ? "image/jpeg" : `image/${format}`;
    return await resize(image, edge, type);
  } finally {
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
