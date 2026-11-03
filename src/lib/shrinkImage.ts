/**
 * Shrink a receipt photo before it is uploaded to Convex file storage.
 *
 * Phone screenshots and photos arrive at 3–8 MB and Convex's free file storage
 * is only 1 GB, so a few hundred payment proofs can fill it on their own. We
 * downscale to a still-legible 1600 px JPEG instead of uploading the original.
 *
 * PDFs, small files and any image the browser can't decode are returned
 * untouched — this must never block a driver from sending proof of payment.
 */
const MAX_EDGE = 1600;
const SKIP_BELOW_BYTES = 400_000;
const JPEG_QUALITY = 0.8;

export async function shrinkReceipt(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  if (file.size <= SKIP_BELOW_BYTES) return file;
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));

    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    // Never trade a working upload for a marginally smaller one.
    if (!blob || blob.size >= file.size) return file;

    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file;
  }
}
