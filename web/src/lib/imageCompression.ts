export const MAX_CLIENT_UPLOAD_BYTES = Math.floor(1.5 * 1024 * 1024);
const MAX_DIMENSION_PX = 1280;
const QUALITY_STEPS = [0.82, 0.68, 0.54, 0.4] as const;

async function decodeImage(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void } | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => {
          ctx.drawImage(bitmap, 0, 0, w, h);
          bitmap.close();
        },
      };
    } catch {
      // Fall through to HTMLImageElement loader
    }
  }

  if (
    typeof Image === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    (typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("jsdom"))
  ) {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(() => reject(new Error("Image decode timeout.")), 2000);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Could not decode image."));
      };
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => {
        ctx.drawImage(img, 0, 0, w, h);
      },
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressImageUnderLimit(
  file: File,
  maxBytes: number = MAX_CLIENT_UPLOAD_BYTES
): Promise<File> {
  if (typeof document === "undefined") {
    if (file.size <= maxBytes) return file;
    throw new Error("Image exceeds 1.5 MB and could not be compressed in this environment.");
  }

  const decoded = await decodeImage(file);
  if (!decoded || decoded.width === 0 || decoded.height === 0) {
    if (file.size <= maxBytes) return file;
    throw new Error("Could not compress image under 1.5 MB. Please choose a smaller photo.");
  }

  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(decoded.width, decoded.height));
  const targetWidth = Math.max(1, Math.round(decoded.width * scale));
  const targetHeight = Math.max(1, Math.round(decoded.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (file.size <= maxBytes) return file;
    throw new Error("Canvas 2D context unavailable for image compression.");
  }
  decoded.draw(ctx, targetWidth, targetHeight);

  for (const quality of QUALITY_STEPS) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), "image/jpeg", quality)
    );
    if (blob && blob.size <= maxBytes) {
      const baseName = file.name.replace(/\.[^.]+$/, "") || "meal";
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    }
  }

  if (file.size <= maxBytes) {
    return file;
  }
  throw new Error("Photo is too large even after compression. Try a smaller photo.");
}
