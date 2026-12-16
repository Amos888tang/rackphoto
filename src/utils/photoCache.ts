/**
 * 手機端已上傳／已瀏覽照片持久化快取
 * - 優先使用瀏覽器 Cache Storage（HTTPS PWA 環境跨分頁、重新開啟放行單依然永久有效）
 * - 區分 thumb（約 14KB 清單縮圖）與 full（點擊預覽／本機上傳原圖），讀取縮圖時若已有原圖直接複用
 * - 以上傳後回傳的 (loanNo, filename, size) 為不可變鍵值，電腦端刪除或異動時自動精準淘汰
 */

export type PhotoCacheVariant = 'thumb' | 'full';

const CACHE_NAME = 'rackphoto-media-v2';
const CACHE_ORIGIN = 'https://rackphoto-cache.invalid';
const MAX_CACHE_ENTRIES = 350;

const memoryFallback = new Map<string, Blob>();

function buildCacheUrl(
  loanNo: string,
  filename: string,
  size?: number,
  variant: PhotoCacheVariant = 'full'
): string {
  const safeLoan = encodeURIComponent(loanNo);
  const safeFile = encodeURIComponent(filename);
  const sizePart = typeof size === 'number' && size > 0 ? `&s=${size}` : '';
  return `${CACHE_ORIGIN}/photo?loan=${safeLoan}&file=${safeFile}${sizePart}&v=${variant}`;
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

async function readSingleKey(cacheKey: string, filePrefix: string, allowPrefix: boolean, variant: PhotoCacheVariant): Promise<Blob | null> {
  const memHit = memoryFallback.get(cacheKey);
  if (memHit) {
    return memHit;
  }
  if (!hasCacheStorage()) {
    return null;
  }
  try {
    const cache = await window.caches.open(CACHE_NAME);
    const match = await cache.match(cacheKey);
    if (match) {
      const blob = await match.blob();
      if (blob.size > 0) {
        memoryFallback.set(cacheKey, blob);
        return blob;
      }
    }
    if (allowPrefix) {
      const keys = await cache.keys();
      for (const req of keys) {
        if (req.url.startsWith(`${filePrefix}&`) && req.url.endsWith(`&v=${variant}`)) {
          const resp = await cache.match(req);
          if (resp) {
            const blob = await resp.blob();
            if (blob.size > 0) {
              memoryFallback.set(cacheKey, blob);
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

export async function getCachedPhotoBlob(
  loanNo: string,
  filename: string,
  size?: number,
  variant: PhotoCacheVariant = 'full'
): Promise<Blob | null> {
  const filePrefix = buildFilePrefix(loanNo, filename);
  const allowPrefix = !size || size <= 0;

  // 若需要縮圖且手機已有完整圖（例如剛在本機拍照上傳或曾看過大圖），直接複用免再抓網路
  if (variant === 'thumb') {
    const fullKey = buildCacheUrl(loanNo, filename, size, 'full');
    const fullHit = await readSingleKey(fullKey, filePrefix, allowPrefix, 'full');
    if (fullHit) return fullHit;
  }

  const key = buildCacheUrl(loanNo, filename, size, variant);
  return readSingleKey(key, filePrefix, allowPrefix, variant);
}

export async function putCachedPhotoBlob(
  loanNo: string,
  filename: string,
  size: number | undefined,
  blob: Blob,
  variant: PhotoCacheVariant = 'full'
): Promise<void> {
  if (!loanNo || !filename || blob.size === 0) {
    return;
  }

  const effectiveSize = size && size > 0 ? size : blob.size;
  const exactKey = buildCacheUrl(loanNo, filename, effectiveSize, variant);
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
        'X-Photo-Variant': variant,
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
  for (const variant of ['full', 'thumb'] as const) {
    const existing = await getCachedPhotoBlob(loanNo, oldFilename, size, variant);
    if (existing) {
      await putCachedPhotoBlob(loanNo, newFilename, size ?? existing.size, existing, variant);
    }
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

  const validUrls = new Set<string>();
  for (const p of activePhotos) {
    validUrls.add(buildCacheUrl(loanNo, p.filename, p.size, 'full'));
    validUrls.add(buildCacheUrl(loanNo, p.filename, p.size, 'thumb'));
  }
  const validFilePrefixes = activePhotos.map((p) => buildFilePrefix(loanNo, p.filename));
  const loanPrefix = buildLoanPrefix(loanNo);

  const isStillValid = (url: string): boolean => {
    if (!url.startsWith(loanPrefix)) return true;
    if (validUrls.has(url)) return true;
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
