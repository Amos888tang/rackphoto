/**
 * 手機端已上傳／已瀏覽照片持久化快取
 * - 優先使用瀏覽器 Cache Storage（HTTPS PWA 環境跨分頁、重新開啟放行單依然永久有效）
 * - 搭配記憶體 Map 備援（不支援 Cache Storage 的環境於同一工作階段內亦免重複下載）
 * - 以上傳後回傳的 (loanNo, filename, size) 為不可變鍵值，電腦端刪除或異動時自動精準淘汰
 */

const CACHE_NAME = 'rackphoto-media-v1';
const CACHE_ORIGIN = 'https://rackphoto-cache.invalid';
const MAX_CACHE_ENTRIES = 250;

const memoryFallback = new Map<string, Blob>();

function buildCacheUrl(loanNo: string, filename: string, size?: number): string {
  const safeLoan = encodeURIComponent(loanNo);
  const safeFile = encodeURIComponent(filename);
  const sizePart = typeof size === 'number' && size > 0 ? `&s=${size}` : '';
  return `${CACHE_ORIGIN}/photo?loan=${safeLoan}&file=${safeFile}${sizePart}`;
}

function buildLoanPrefix(loanNo: string): string {
  return `${CACHE_ORIGIN}/photo?loan=${encodeURIComponent(loanNo)}&`;
}

function buildFilePrefix(loanNo: string, filename: string): string {
  return `${CACHE_ORIGIN}/photo?loan=${encodeURIComponent(loanNo)}&file=${encodeURIComponent(filename)}`;
}

function hasCacheStorage(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

async function enforceCacheLimit(cache: Cache): Promise<void> {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_CACHE_ENTRIES) {
      return;
    }
    const overflow = keys.length - MAX_CACHE_ENTRIES;
    for (let i = 0; i < overflow; i++) {
      await cache.delete(keys[i]);
    }
  } catch {
    // 忽略容量清理錯誤
  }
}

export async function getCachedPhotoBlob(
  loanNo: string,
  filename: string,
  size?: number
): Promise<Blob | null> {
  const exactKey = buildCacheUrl(loanNo, filename, size);
  const memHit = memoryFallback.get(exactKey);
  if (memHit) {
    return memHit;
  }

  if (!hasCacheStorage()) {
    return null;
  }

  try {
    const cache = await window.caches.open(CACHE_NAME);
    const match = await cache.match(exactKey);
    if (match) {
      const blob = await match.blob();
      if (blob.size > 0) {
        memoryFallback.set(exactKey, blob);
        return blob;
      }
    }

    // 若呼叫端未傳 size，嘗試以不帶 size 的前綴比對同一檔案
    if (!size || size <= 0) {
      const filePrefix = buildFilePrefix(loanNo, filename);
      const keys = await cache.keys();
      for (const req of keys) {
        if (req.url === filePrefix || req.url.startsWith(`${filePrefix}&`)) {
          const resp = await cache.match(req);
          if (resp) {
            const blob = await resp.blob();
            if (blob.size > 0) {
              memoryFallback.set(exactKey, blob);
              return blob;
            }
          }
        }
      }
    }
  } catch {
    // Cache Storage 讀取異常時靜默降級
  }

  return null;
}

export async function putCachedPhotoBlob(
  loanNo: string,
  filename: string,
  size: number | undefined,
  blob: Blob
): Promise<void> {
  if (!loanNo || !filename || blob.size === 0) {
    return;
  }

  const effectiveSize = size && size > 0 ? size : blob.size;
  const exactKey = buildCacheUrl(loanNo, filename, effectiveSize);
  memoryFallback.set(exactKey, blob);

  if (!hasCacheStorage()) {
    return;
  }

  try {
    const cache = await window.caches.open(CACHE_NAME);
    const response = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': blob.type || 'image/jpeg',
        'X-Photo-Size': String(effectiveSize),
      },
    });
    await cache.put(exactKey, response);
    void enforceCacheLimit(cache);
  } catch {
    // 寫入配額不足或隱私模式時靜默忽略
  }
}

export async function removeCachedLoanPhotos(loanNo: string, filenames: string[]): Promise<void> {
  if (!loanNo || filenames.length === 0) {
    return;
  }

  const prefixes = filenames.map((fn) => buildFilePrefix(loanNo, fn));
  for (const key of Array.from(memoryFallback.keys())) {
    if (prefixes.some((p) => key === p || key.startsWith(`${p}&`))) {
      memoryFallback.delete(key);
    }
  }

  if (!hasCacheStorage()) {
    return;
  }

  try {
    const cache = await window.caches.open(CACHE_NAME);
    const keys = await cache.keys();
    await Promise.all(
      keys
        .filter((req) => prefixes.some((p) => req.url === p || req.url.startsWith(`${p}&`)))
        .map((req) => cache.delete(req))
    );
  } catch {
    // 忽略快取刪除失敗
  }
}

export async function moveCachedPhoto(
  loanNo: string,
  oldFilename: string,
  newFilename: string,
  size?: number
): Promise<void> {
  if (!loanNo || !oldFilename || !newFilename || oldFilename === newFilename) {
    return;
  }
  const existing = await getCachedPhotoBlob(loanNo, oldFilename, size);
  if (existing) {
    await putCachedPhotoBlob(loanNo, newFilename, size ?? existing.size, existing);
  }
  await removeCachedLoanPhotos(loanNo, [oldFilename]);
}

export async function pruneLoanPhotoCache(
  loanNo: string,
  activePhotos: Array<{ filename: string; size?: number }>
): Promise<void> {
  if (!loanNo) {
    return;
  }

  const validUrls = new Set(
    activePhotos.map((p) => buildCacheUrl(loanNo, p.filename, p.size))
  );
  const validFilePrefixes = activePhotos.map((p) => buildFilePrefix(loanNo, p.filename));
  const loanPrefix = buildLoanPrefix(loanNo);

  const isStillValid = (url: string): boolean => {
    if (!url.startsWith(loanPrefix)) return true;
    if (validUrls.has(url)) return true;
    // 若 activePhoto 沒帶 size，允許前綴吻合
    return validFilePrefixes.some((p, idx) => {
      const hasSize = Boolean(activePhotos[idx]?.size && activePhotos[idx].size! > 0);
      return !hasSize && (url === p || url.startsWith(`${p}&`));
    });
  };

  for (const key of Array.from(memoryFallback.keys())) {
    if (!isStillValid(key)) {
      memoryFallback.delete(key);
    }
  }

  if (!hasCacheStorage()) {
    return;
  }

  try {
    const cache = await window.caches.open(CACHE_NAME);
    const keys = await cache.keys();
    await Promise.all(
      keys.filter((req) => !isStillValid(req.url)).map((req) => cache.delete(req))
    );
  } catch {
    // 忽略清理異常
  }
}
