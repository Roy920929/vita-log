// ============================================================================
// VITA log — iOS Safari Image Compression (<canvas> max 1024px, JPEG 0.82)
// ============================================================================

const MAX_LONG_EDGE = 1024;
const JPEG_QUALITY = 0.82;

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('無法解碼所選圖片，請改選 JPG / PNG / HEIC 相片後重試。'));
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses an image File proportionally to max long edge (default 1024px) and JPEG quality (default 0.82),
 * and returns Base64 payload + preview Data URL.
 */
export async function compressImageToBase64(file, options = {}) {
  if (!file) {
    throw new Error('未選擇任何圖片檔案。');
  }
  const maxLongEdge = Number(options.maxLongEdge) > 0 ? Number(options.maxLongEdge) : MAX_LONG_EDGE;
  const jpegQuality = Number(options.quality) > 0 && Number(options.quality) <= 1 ? Number(options.quality) : JPEG_QUALITY;

  let source = null;
  let origWidth = 0;
  let origHeight = 0;
  let shouldCloseBitmap = false;

  // Prefer createImageBitmap (respects EXIF orientation natively on iOS Safari 15+)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      source = bitmap;
      origWidth = bitmap.width;
      origHeight = bitmap.height;
      shouldCloseBitmap = true;
    } catch {
      source = null;
    }
  }

  if (!source) {
    const img = await loadImageElement(file);
    source = img;
    origWidth = img.naturalWidth || img.width;
    origHeight = img.naturalHeight || img.height;
  }

  if (!origWidth || !origHeight) {
    if (shouldCloseBitmap && source?.close) source.close();
    throw new Error('圖片尺寸異常（0x0），無法進行壓縮。');
  }

  const longEdge = Math.max(origWidth, origHeight);
  const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
  const targetWidth = Math.max(1, Math.round(origWidth * scale));
  const targetHeight = Math.max(1, Math.round(origHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    if (shouldCloseBitmap && source?.close) source.close();
    throw new Error('瀏覽器無法建立 Canvas 2D 繪圖環境。');
  }

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  if (shouldCloseBitmap && source?.close) {
    source.close();
  }

  const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('圖片轉為 JPEG Base64 失敗。');
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  const approxKb = Math.round((base64.length * 3) / 4 / 1024);

  return {
    base64,
    dataUrl,
    mimeType: 'image/jpeg',
    width: targetWidth,
    height: targetHeight,
    approxKb
  };
}
