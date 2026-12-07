// Browser-only (canvas). Re-encoding through a canvas also drops EXIF, including any embedded GPS.

/** Resize to at most `maxEdge` px on the long side and re-encode as JPEG. */
export async function resizeImage(file: Blob, maxEdge = 1600, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file) // honours EXIF orientation
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) { bitmap.close(); throw new Error('canvas unavailable') }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality),
  )
}

/** Photos at or under this size are sent exactly as chosen (this keeps the bundled demo images byte-identical). */
export const UPLOAD_SHRINK_THRESHOLD_BYTES = 1_500_000

/**
 * For uploading to the scan API: shrinks only large photos, and falls back to
 * the original file if shrinking fails, so it can never make a scan impossible.
 * A base64 string is ~33% bigger than the file, and serverless hosts commonly
 * cap request bodies around 4.5 MB, so raw 4-5 MB phone photos are a real risk.
 */
export async function shrinkForUpload(file: File): Promise<Blob> {
  if (file.size <= UPLOAD_SHRINK_THRESHOLD_BYTES) return file
  try {
    const out = await resizeImage(file)
    return out.size < file.size ? out : file
  } catch {
    return file
  }
}
