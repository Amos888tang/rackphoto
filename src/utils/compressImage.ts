/**
 * 前端行動裝置圖片智慧壓縮工具
 * - 將手機 6~12MB 原圖自動縮放至最長邊 1920px、JPEG 品質 0.82（約 300~600KB）
 * - 使用 createImageBitmap 優先處理 EXIF 旋轉方向，確保直拍照片不會橫躺
 */

export interface CompressedPhotoResult {
  file: File;
  originalSize: number;
  compressedSize: number;
}

const MAX_DIMENSION = 1920;
const JPEG_QUALITY = 0.82;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadViaImageElement(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`無法讀取圖片：${file.name}`));
    };
    img.src = url;
  });
}

async function decodeImage(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // 某些舊裝置或特殊格式退回 Image 元素解碼
    }
  }
  return loadViaImageElement(file);
}

export async function compressImageFile(file: File): Promise<CompressedPhotoResult> {
  const originalSize = file.size;

  // 若本身已是小於 350KB 的合法圖片，直接原樣回傳省去重新編碼
  if (
    originalSize <= 350 * 1024 &&
    ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
  ) {
    return {
      file,
      originalSize,
      compressedSize: originalSize,
    };
  }

  let decoded: Awaited<ReturnType<typeof decodeImage>> | null = null;
  try {
    decoded = await decodeImage(file);
    let targetW = decoded.width;
    let targetH = decoded.height;

    if (targetW > MAX_DIMENSION || targetH > MAX_DIMENSION) {
      const ratio = Math.min(MAX_DIMENSION / targetW, MAX_DIMENSION / targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, originalSize, compressedSize: originalSize };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    decoded.draw(ctx, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
    );

    if (!blob) {
      return { file, originalSize, compressedSize: originalSize };
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const compressedFile = new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    // 若壓縮後反而變大且原檔為允許格式，保留原檔
    if (
      compressedFile.size >= originalSize &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    ) {
      return { file, originalSize, compressedSize: originalSize };
    }

    return {
      file: compressedFile,
      originalSize,
      compressedSize: compressedFile.size,
    };
  } finally {
    decoded?.cleanup();
  }
}
