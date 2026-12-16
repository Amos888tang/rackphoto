import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApiError,
  checkHealth,
  deletePhotosApi,
  fetchAuthenticatedPhotoUrl,
  getApiBaseUrl,
  resolvePhotoCheckApi,
} from '../api/client';
import type { UploadedPhotoMeta } from '../types';
import { formatBytes } from '../utils/compressImage';
import { getCachedPhotoBlob, pruneLoanPhotoCache } from '../utils/photoCache';

interface UploadedGalleryProps {
  loanNo: string;
  expectedRacks?: string[];
  photos: UploadedPhotoMeta[];
  refreshing?: boolean;
  onRefresh?: () => Promise<void> | void;
  onPhotosDeleted: () => Promise<void> | void;
  onAuthExpired: () => void;
}

type LightTone = 'ok' | 'warn' | 'error' | 'checking';

interface ConnectionLightsState {
  xamppTone: LightTone;
  xamppLabel: string;
  tailscaleTone: LightTone;
  tailscaleLabel: string;
  latencyMs: number | null;
  checkedAt: string;
}

type GalleryTab = 'all' | '外借成品架' | '歸還成品架' | '異常成品架';

function isPointerOutside(
  e: React.PointerEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement
): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  );
}

function getPhotoBucket(photo: UploadedPhotoMeta): '外借成品架' | '歸還成品架' | '異常成品架' | '' {
  if (
    photo.folder === '外借成品架' ||
    photo.category === '外借照片' ||
    photo.category === '外借成品架照片'
  ) {
    return '外借成品架';
  }
  if (
    photo.folder === '歸還成品架' ||
    photo.category === '歸還照片' ||
    photo.category === '歸還成品架照片'
  ) {
    return '歸還成品架';
  }
  if (
    photo.folder === '異常成品架' ||
    photo.category === '異常照片' ||
    photo.category === '歸還異常照片' ||
    photo.category === '異常紀錄'
  ) {
    return '異常成品架';
  }
  return '';
}

function getCategoryBadgeClass(photo: UploadedPhotoMeta): string {
  const bucket = getPhotoBucket(photo);
  if (bucket === '異常成品架') return 'bg-rose-700/90 text-white';
  if (bucket === '歸還成品架') return 'bg-emerald-700/90 text-white';
  if (bucket === '外借成品架') return 'bg-blue-700/90 text-white';
  return 'bg-slate-900/75 text-white';
}

export function UploadedGallery({
  loanNo,
  expectedRacks = [],
  photos,
  refreshing = false,
  onRefresh,
  onPhotosDeleted,
  onAuthExpired,
}: UploadedGalleryProps) {
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [thumbErrors, setThumbErrors] = useState<Record<string, 'missing' | 'network'>>({});
  const [previewFullUrl, setPreviewFullUrl] = useState<string>('');
  const [activeTab, setActiveTab] = useState<GalleryTab>('all');
  const [previewPhoto, setPreviewPhoto] = useState<UploadedPhotoMeta | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [confirmTargets, setConfirmTargets] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [connLights, setConnLights] = useState<ConnectionLightsState>({
    xamppTone: 'checking',
    xamppLabel: 'XAMPP 檢查中',
    tailscaleTone: 'checking',
    tailscaleLabel: 'Tailscale 檢查中',
    latencyMs: null,
    checkedAt: '',
  });
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsidePreviewRef = useRef(false);
  const autoSyncedMissingRef = useRef('');
  const urlStoreRef = useRef<{
    loanNo: string;
    items: Record<string, { size: number; url: string }>;
  }>({ loanNo: '', items: {} });

  // 元件卸載時釋放所有 ObjectURL
  useEffect(() => {
    return () => {
      for (const entry of Object.values(urlStoreRef.current.items)) {
        URL.revokeObjectURL(entry.url);
      }
      urlStoreRef.current = { loanNo: '', items: {} };
    };
  }, []);

  const previewTitleId = useId();
  const confirmTitleId = useId();

  const refreshConnectionStatus = useCallback(async () => {
    const baseUrl = getApiBaseUrl().toLowerCase();
    const isTsUrl = baseUrl.includes('.ts.net');
    const startedAt = performance.now();

    try {
      const health = await checkHealth();
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      const nowStr = new Date().toLocaleTimeString('zh-TW', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const xamppOk = health.xampp !== false && health.mysql !== false;
      const xamppTone: LightTone = xamppOk ? 'ok' : health.mysql === false ? 'warn' : 'error';
      const xamppLabel = xamppOk
        ? 'XAMPP 正常'
        : health.mysql === false
          ? 'XAMPP(MySQL異常)'
          : 'XAMPP 異常';

      const tailscaleConnected = Boolean(health.viaTailscale || isTsUrl || health.tailscale);
      const tailscaleTone: LightTone = tailscaleConnected ? 'ok' : 'warn';
      const tailscaleLabel =
        health.viaTailscale || isTsUrl
          ? 'Tailscale 已連線'
          : health.tailscale
            ? 'Tailscale 就緒(內網)'
            : 'Tailscale 未經由通道';

      setConnLights({
        xamppTone,
        xamppLabel,
        tailscaleTone,
        tailscaleLabel,
        latencyMs,
        checkedAt: nowStr,
      });
    } catch (err) {
      const nowStr = new Date().toLocaleTimeString('zh-TW', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const isHttpServerErr = err instanceof ApiError && err.status >= 500;
      setConnLights({
        xamppTone: 'error',
        xamppLabel: isHttpServerErr ? 'XAMPP 異常' : 'XAMPP 離線',
        tailscaleTone: isHttpServerErr && isTsUrl ? 'ok' : 'error',
        tailscaleLabel: isHttpServerErr && isTsUrl ? 'Tailscale 通道正常' : 'Tailscale 未連線',
        latencyMs: null,
        checkedAt: nowStr,
      });
    }
  }, []);

  useEffect(() => {
    void refreshConnectionStatus();
    const timer = window.setInterval(() => {
      void refreshConnectionStatus();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [loanNo, refreshConnectionStatus]);

  useEffect(() => {
    setActiveTab('all');
    setSelectionMode(false);
    setSelectedFiles([]);
    setConfirmTargets(null);
    setPreviewPhoto(null);
    setFeedback(null);
    autoSyncedMissingRef.current = '';
  }, [loanNo]);

  useEffect(() => {
    const existing = new Set(photos.map((p) => p.filename));
    setSelectedFiles((prev) => prev.filter((name) => existing.has(name)));
    if (photos.length === 0) {
      setSelectionMode(false);
    }
  }, [photos]);

  useEffect(() => {
    let cancelled = false;
    const batchKey = `${loanNo}:${photos.map((p) => `${p.filename}:${p.size}`).join('|')}`;
    const photoMap = new Map(photos.map((p) => [p.filename, p]));

    // 若切換至不同外借單，清空前一張單的 ObjectURL；同單則保留未變動照片的 URL 避免閃爍與轉圈
    if (urlStoreRef.current.loanNo !== loanNo) {
      for (const entry of Object.values(urlStoreRef.current.items)) {
        URL.revokeObjectURL(entry.url);
      }
      urlStoreRef.current = { loanNo, items: {} };
    } else {
      for (const [fn, entry] of Object.entries(urlStoreRef.current.items)) {
        const cur = photoMap.get(fn);
        if (!cur || (cur.size > 0 && entry.size > 0 && cur.size !== entry.size)) {
          URL.revokeObjectURL(entry.url);
          delete urlStoreRef.current.items[fn];
        }
      }
    }

    const buildBlobUrlMap = () => {
      const next: Record<string, string> = {};
      for (const [fn, entry] of Object.entries(urlStoreRef.current.items)) {
        next[fn] = entry.url;
      }
      return next;
    };

    setBlobUrls(buildBlobUrlMap());
    setThumbErrors((prev) => {
      const next: Record<string, 'missing' | 'network'> = {};
      for (const [fn, kind] of Object.entries(prev)) {
        if (photoMap.has(fn) && !urlStoreRef.current.items[fn]) {
          next[fn] = kind;
        }
      }
      return next;
    });

    void pruneLoanPhotoCache(loanNo, photos);

    async function loadMissing() {
      const toResolve = photos.filter((p) => !urlStoreRef.current.items[p.filename]);
      if (toResolve.length === 0) return;

      // 第一階段：並行讀取手機本機快取（0 流量、無轉圈）
      const cacheChecks = await Promise.all(
        toResolve.map(async (photo) => ({
          photo,
          blob: await getCachedPhotoBlob(loanNo, photo.filename, photo.size, 'thumb'),
        }))
      );
      if (cancelled) return;

      const uncached: UploadedPhotoMeta[] = [];
      let addedFromCache = false;
      for (const { photo, blob } of cacheChecks) {
        if (blob) {
          const url = URL.createObjectURL(blob);
          urlStoreRef.current.items[photo.filename] = {
            size: photo.size || blob.size,
            url,
          };
          addedFromCache = true;
        } else {
          uncached.push(photo);
        }
      }

      if (addedFromCache) {
        setBlobUrls(buildBlobUrlMap());
      }

      if (uncached.length === 0) return;

      // 第二階段：僅針對本機尚未快取的照片，併發（最多 4 張）抓取約 14KB 縮圖並寫入快取
      let sawMissingOnServer = false;
      let nextIdx = 0;
      const concurrency = Math.min(4, uncached.length);

      const worker = async () => {
        while (!cancelled) {
          const idx = nextIdx++;
          if (idx >= uncached.length) break;
          const photo = uncached[idx];
          try {
            const url = await fetchAuthenticatedPhotoUrl(loanNo, photo.filename, photo.size, {
              thumb: true,
            });
            if (cancelled) {
              URL.revokeObjectURL(url);
              return;
            }
            const prev = urlStoreRef.current.items[photo.filename];
            if (prev) URL.revokeObjectURL(prev.url);
            urlStoreRef.current.items[photo.filename] = { size: photo.size, url };
            setBlobUrls((cur) => ({ ...cur, [photo.filename]: url }));
            setThumbErrors((cur) => {
              if (!cur[photo.filename]) return cur;
              const next = { ...cur };
              delete next[photo.filename];
              return next;
            });
          } catch (err) {
            if (cancelled) return;
            const isMissing = err instanceof ApiError && err.status === 404;
            setThumbErrors((cur) => ({
              ...cur,
              [photo.filename]: isMissing ? 'missing' : 'network',
            }));
            if (isMissing) {
              sawMissingOnServer = true;
            }
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (!cancelled && sawMissingOnServer && autoSyncedMissingRef.current !== batchKey) {
        autoSyncedMissingRef.current = batchKey;
        await Promise.resolve(onPhotosDeleted());
      }
    }

    if (photos.length > 0) {
      void loadMissing();
    }

    return () => {
      cancelled = true;
    };
  }, [loanNo, photos, onPhotosDeleted]);

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewPhoto) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewPhoto]);

  // 點開大圖預覽時先顯示已快取縮圖，並在背景補抓一次高解析原圖寫入快取
  useEffect(() => {
    if (!previewPhoto) {
      setPreviewFullUrl('');
      return;
    }
    let cancelled = false;
    let createdFullUrl = '';
    const target = previewPhoto;

    async function loadFullPreview() {
      try {
        const url = await fetchAuthenticatedPhotoUrl(loanNo, target.filename, target.size, {
          thumb: false,
        });
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdFullUrl = url;
        setPreviewFullUrl(url);
      } catch {
        // 即使原圖抓失敗，預覽仍可繼續顯示縮圖
      }
    }

    void loadFullPreview();

    return () => {
      cancelled = true;
      if (createdFullUrl) {
        URL.revokeObjectURL(createdFullUrl);
      }
    };
  }, [loanNo, previewPhoto]);

  const handleRetryThumb = useCallback(
    async (photo: UploadedPhotoMeta) => {
      setThumbErrors((cur) => {
        const next = { ...cur };
        delete next[photo.filename];
        return next;
      });
      try {
        const url = await fetchAuthenticatedPhotoUrl(loanNo, photo.filename, photo.size, {
          thumb: true,
          forceNetwork: true,
        });
        const prev = urlStoreRef.current.items[photo.filename];
        if (prev) URL.revokeObjectURL(prev.url);
        urlStoreRef.current.items[photo.filename] = { size: photo.size, url };
        setBlobUrls((cur) => ({ ...cur, [photo.filename]: url }));
      } catch (err) {
        const isMissing = err instanceof ApiError && err.status === 404;
        setThumbErrors((cur) => ({
          ...cur,
          [photo.filename]: isMissing ? 'missing' : 'network',
        }));
        if (isMissing) {
          void onPhotosDeleted();
        }
      }
    },
    [loanNo, onPhotosDeleted]
  );

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (confirmTargets && confirmTargets.length > 0) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmTargets]);

  const tabCounts = useMemo(() => {
    const counts = {
      all: photos.length,
      外借成品架: 0,
      歸還成品架: 0,
      異常成品架: 0,
    };
    for (const p of photos) {
      const bucket = getPhotoBucket(p);
      if (bucket) counts[bucket]++;
    }
    return counts;
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    if (activeTab === 'all') return photos;
    return photos.filter((p) => getPhotoBucket(p) === activeTab);
  }, [photos, activeTab]);

  const toggleFileSelection = (filename: string) => {
    setSelectedFiles((prev) =>
      prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename]
    );
  };

  const handleToggleAll = () => {
    const targetNames = filteredPhotos.map((p) => p.filename);
    const allInTabSelected =
      targetNames.length > 0 && targetNames.every((name) => selectedFiles.includes(name));

    if (allInTabSelected) {
      const removeSet = new Set(targetNames);
      setSelectedFiles((prev) => prev.filter((f) => !removeSet.has(f)));
    } else {
      const merged = new Set([...selectedFiles, ...targetNames]);
      setSelectedFiles(Array.from(merged));
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedFiles([]);
  };

  const handleManualRefresh = async () => {
    if (refreshing || deleting) return;
    setFeedback(null);
    await Promise.all([
      refreshConnectionStatus(),
      Promise.resolve(onRefresh ? onRefresh() : onPhotosDeleted()),
    ]);
  };

  const handleConfirmDelete = async () => {
    if (!confirmTargets || confirmTargets.length === 0 || deleting) return;

    setDeleting(true);
    setFeedback(null);

    try {
      const res = await deletePhotosApi(loanNo, confirmTargets);
      const deletedSet = new Set(res.deleted);

      setSelectedFiles((prev) => prev.filter((name) => !deletedSet.has(name)));
      if (previewPhoto && deletedSet.has(previewPhoto.filename)) {
        setPreviewPhoto(null);
      }

      setConfirmTargets(null);
      setSelectionMode(false);
      setFeedback({
        type: 'success',
        text: `${res.message}（電腦路徑 D:\\成品架外借照片\\${loanNo}\\ 已同步移除）`,
      });
      await Promise.resolve(onPhotosDeleted());
      void refreshConnectionStatus();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setConfirmTargets(null);
        onAuthExpired();
        return;
      }
      setConfirmTargets(null);
      setSelectionMode(false);
      setSelectedFiles([]);
      setPreviewPhoto(null);
      const errMsg = err instanceof Error ? err.message : '刪除照片失敗，請稍後再試';
      setFeedback({
        type: 'warning',
        text: `${errMsg}，已自動重新載入本區最新照片清單`,
      });
      await Promise.resolve(onPhotosDeleted());
      void refreshConnectionStatus();
    } finally {
      setDeleting(false);
    }
  };

  const handleResolvePendingPhoto = async (
    photo: UploadedPhotoMeta,
    decision: 'confirm_ok' | 'move_to_anomaly'
  ) => {
    if (resolving) return;
    setResolving(true);
    setFeedback(null);

    try {
      const res = await resolvePhotoCheckApi(loanNo, photo.filename, decision);
      setPreviewPhoto(null);
      setFeedback({
        type: decision === 'move_to_anomaly' ? 'warning' : 'success',
        text: res.message,
      });
      await Promise.resolve(onPhotosDeleted());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setPreviewPhoto(null);
        onAuthExpired();
        return;
      }
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '更新異常確認狀態失敗',
      });
    } finally {
      setResolving(false);
    }
  };

  const allInViewSelected =
    filteredPhotos.length > 0 && filteredPhotos.every((p) => selectedFiles.includes(p.filename));
  const pendingConfirmCount = photos.filter((p) => p.checkStatus === 'pending_confirm').length;
  const normalizedExpected = expectedRacks.filter((r) => r && r !== '無號碼');

  const getDotClass = (tone: LightTone) => {
    if (tone === 'ok') return 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]';
    if (tone === 'warn') return 'bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.65)]';
    if (tone === 'error') return 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.7)]';
    return 'bg-slate-400 animate-pulse';
  };

  const getBadgeToneClass = (tone: LightTone) => {
    if (tone === 'ok') return 'border-emerald-200 bg-emerald-50/80 text-emerald-800';
    if (tone === 'warn') return 'border-amber-200 bg-amber-50 text-amber-800';
    if (tone === 'error') return 'border-rose-200 bg-rose-50 text-rose-800';
    return 'border-slate-200 bg-slate-50 text-slate-600';
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderOpen className="h-5 w-5 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">
            本單已歸檔照片（{photos.length} 張）
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing || deleting}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition active:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            {refreshing ? '更新中' : '重新整理'}
          </button>

          {photos.length > 0 && !selectionMode && (
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSelectionMode(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition active:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              選取刪除
            </button>
          )}
        </div>
      </div>

      {/* XAMPP + Tailscale 連線狀態燈號 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => void refreshConnectionStatus()}
          title="點擊立即檢測 XAMPP 與 Tailscale 連線"
          className="flex flex-wrap items-center gap-1.5 text-left"
        >
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getBadgeToneClass(
              connLights.xamppTone
            )}`}
          >
            <span className={`h-2 w-2 rounded-full ${getDotClass(connLights.xamppTone)}`} />
            {connLights.xamppLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getBadgeToneClass(
              connLights.tailscaleTone
            )}`}
          >
            <span className={`h-2 w-2 rounded-full ${getDotClass(connLights.tailscaleTone)}`} />
            {connLights.tailscaleLabel}
          </span>
          {connLights.latencyMs !== null && (
            <span className="font-mono text-[10px] text-slate-400">
              {connLights.latencyMs}ms
            </span>
          )}
        </button>

        <span className="font-mono text-[11px] text-slate-400">
          /{loanNo}/
          {connLights.checkedAt ? ` · ${connLights.checkedAt}` : ''}
        </span>
      </div>

      {/* 三分類資料夾分區切換 */}
      {photos.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `全部 (${tabCounts.all})` },
              { id: '外借成品架', label: `外借照片 (${tabCounts.外借成品架})` },
              { id: '歸還成品架', label: `歸還照片 (${tabCounts.歸還成品架})` },
              { id: '異常成品架', label: `異常照片區 (${tabCounts.異常成品架})` },
            ] as Array<{ id: GalleryTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            const isAnomalyTab = tab.id === '異常成品架';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? isAnomalyTab
                      ? 'bg-rose-700 text-white'
                      : 'bg-slate-900 text-white'
                    : isAnomalyTab && tabCounts.異常成品架 > 0
                      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                      : 'bg-slate-100 text-slate-600 active:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {pendingConfirmCount > 0 && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            尚有 {pendingConfirmCount} 張照片辨識架號不符或未滿 5 碼（待確認警示），請點擊照片預覽並選擇處置。
          </span>
        </div>
      )}

      {/* 多選刪除操作列 */}
      {selectionMode && photos.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleAll}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 active:bg-slate-100"
            >
              {allInViewSelected ? '取消全選' : '全選本區'}
            </button>
            <span className="text-xs font-semibold text-slate-700">
              已選 {selectedFiles.length} 張
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exitSelectionMode}
              disabled={deleting}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 active:bg-slate-100 disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedFiles.length === 0 || deleting}
              onClick={() => setConfirmTargets([...selectedFiles])}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white shadow-sm active:bg-rose-700 disabled:bg-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              刪除所選 ({selectedFiles.length})
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mb-3 flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : feedback.type === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                feedback.type === 'warning' ? 'text-amber-600' : 'text-rose-600'
              }`}
            />
          )}
          <span className="break-all leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center">
          <ImageIcon className="mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-500">此外借單尚未上傳任何照片</p>
          <p className="mt-0.5 text-xs text-slate-400">
            上傳後會自動建立電腦三分類資料夾並顯示於此
          </p>
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-6 text-center">
          <p className="text-xs font-medium text-slate-500">此分類目前尚無照片</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {filteredPhotos.map((photo) => {
            const imgUrl = blobUrls[photo.filename];
            const errKind = thumbErrors[photo.filename];
            const isSelected = selectedFiles.includes(photo.filename);
            const isPendingConfirm = photo.checkStatus === 'pending_confirm';
            const isAutoAnomaly = photo.checkStatus === 'auto_anomaly';

            return (
              <button
                key={photo.filename}
                type="button"
                aria-pressed={selectionMode ? isSelected : undefined}
                onClick={() => {
                  if (selectionMode) {
                    toggleFileSelection(photo.filename);
                  } else if (errKind === 'network' && !imgUrl) {
                    void handleRetryThumb(photo);
                  } else {
                    setPreviewPhoto(photo);
                  }
                }}
                className={`group overflow-hidden rounded-xl border text-left transition active:scale-[0.98] ${
                  selectionMode && isSelected
                    ? 'border-rose-600 bg-rose-50/60 ring-2 ring-rose-500/40'
                    : isPendingConfirm
                      ? 'border-amber-400 bg-amber-50/40 ring-1 ring-amber-300'
                      : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="relative aspect-[4/3] w-full bg-slate-200">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={photo.displayName || photo.filename}
                      loading="lazy"
                      className={`h-full w-full object-cover transition ${
                        selectionMode && isSelected ? 'opacity-85' : ''
                      }`}
                    />
                  ) : errKind === 'missing' ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-slate-100 px-2 text-center text-slate-400">
                      <AlertTriangle className="h-5 w-5 text-amber-500" />
                      <span className="text-[10px] font-medium text-slate-500">
                        檔案已移除
                      </span>
                    </div>
                  ) : errKind === 'network' ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-slate-100 px-2 text-center text-slate-500">
                      <RefreshCw className="h-4 w-4 text-blue-600" />
                      <span className="text-[10px] font-semibold text-blue-700">
                        載入逾時，點此重試
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                    </div>
                  )}

                  {photo.category ? (
                    <span
                      className={`absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${getCategoryBadgeClass(
                        photo
                      )}`}
                    >
                      {photo.category}
                    </span>
                  ) : null}

                  {isPendingConfirm && !selectionMode && (
                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                      架號待確認
                    </span>
                  )}

                  {isAutoAnomaly && !selectionMode && (
                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                      自動判定異常
                    </span>
                  )}

                  {selectionMode && (
                    <span
                      className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-sm transition ${
                        isSelected
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-white bg-slate-900/45 text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                  )}
                </div>

                <div className="p-2">
                  <p className="truncate text-xs font-semibold text-slate-800">
                    {photo.uploadedBy || '系統紀錄'}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-slate-500">
                    {photo.uploadedAt}
                  </p>
                  {photo.detectedRacks && photo.detectedRacks.length > 0 ? (
                    <p
                      className={`mt-0.5 truncate font-mono text-[10px] font-semibold ${
                        photo.ocrStatus === 'mismatch' ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {photo.qrRacks && photo.qrRacks.length > 0 ? 'QR/辨識：' : '辨識：'}
                      {photo.detectedRacks.join(', ')}
                    </p>
                  ) : photo.ocrStatus === 'incomplete' ? (
                    <p className="mt-0.5 truncate font-mono text-[10px] font-semibold text-amber-700">
                      未滿5碼：{photo.partialRacks?.join(', ') || '不完整'}
                    </p>
                  ) : null}
                  {photo.note ? (
                    <p className="mt-0.5 truncate text-[10px] text-blue-700">{photo.note}</p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 原生 dialog 照片大圖預覽 */}
      <dialog
        ref={previewDialogRef}
        aria-labelledby={previewTitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          if (!resolving) setPreviewPhoto(null);
        }}
        onPointerDown={(e) => {
          const dialog = previewDialogRef.current;
          pressedOutsidePreviewRef.current = dialog ? isPointerOutside(e, dialog) : false;
        }}
        onPointerUp={(e) => {
          const dialog = previewDialogRef.current;
          if (!resolving && dialog && pressedOutsidePreviewRef.current && isPointerOutside(e, dialog)) {
            setPreviewPhoto(null);
          }
          pressedOutsidePreviewRef.current = false;
        }}
        className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl bg-slate-950 p-0 text-white shadow-2xl"
      >
        {previewPhoto && (
          <div className="flex max-h-[92dvh] flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="min-w-0 pr-2">
                <h1 id={previewTitleId} className="truncate font-mono text-xs font-semibold text-slate-200">
                  {previewPhoto.displayName || previewPhoto.filename}
                </h1>
                <p className="text-[11px] text-slate-400">
                  {previewPhoto.folder ? `${previewPhoto.folder}/ · ` : ''}
                  {previewPhoto.uploadedAt} · {formatBytes(previewPhoto.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                aria-label="關閉預覽"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-black p-2">
              {previewFullUrl || blobUrls[previewPhoto.filename] ? (
                <img
                  src={previewFullUrl || blobUrls[previewPhoto.filename]}
                  alt={previewPhoto.displayName || previewPhoto.filename}
                  className="max-h-[58dvh] w-auto rounded-lg object-contain"
                />
              ) : thumbErrors[previewPhoto.filename] === 'missing' ? (
                <div className="my-12 flex flex-col items-center gap-2 text-center text-slate-300">
                  <AlertTriangle className="h-7 w-7 text-amber-400" />
                  <span className="text-xs">此照片在電腦端已被移除，請點擊「重新整理」同步清單</span>
                </div>
              ) : thumbErrors[previewPhoto.filename] === 'network' ? (
                <button
                  type="button"
                  onClick={() => void handleRetryThumb(previewPhoto)}
                  className="my-12 flex flex-col items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 py-4 text-center text-slate-200 active:bg-slate-800"
                >
                  <RefreshCw className="h-6 w-6 text-sky-400" />
                  <span className="text-xs">網路連線不穩，點擊重新載入照片</span>
                </button>
              ) : (
                <Loader2 className="my-12 h-8 w-8 animate-spin text-slate-400" />
              )}
            </div>

            {/* 待確認異常處置列（架號不符或未滿 5 碼時） */}
            {previewPhoto.checkStatus === 'pending_confirm' && (
              <div className="border-t border-amber-500/40 bg-amber-950/90 px-4 py-3 text-xs">
                <p className="font-bold text-amber-200">
                  {previewPhoto.ocrStatus === 'incomplete'
                    ? `僅辨識到不完整架號（未滿 5 碼：${previewPhoto.partialRacks?.join(', ') || '—'}）｜實際借出：${
                        normalizedExpected.length > 0 ? normalizedExpected.join(', ') : '無號碼'
                      }`
                    : `架號辨識不符（辨識：${previewPhoto.detectedRacks?.join(', ') || '—'} ｜ 實際借出：${
                        normalizedExpected.length > 0 ? normalizedExpected.join(', ') : '無號碼'
                      }）`}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => handleResolvePendingPhoto(previewPhoto, 'move_to_anomaly')}
                    className="rounded-lg bg-amber-600 px-2.5 py-2 font-bold text-white active:bg-amber-700 disabled:opacity-50"
                  >
                    移入異常＋記 Excel
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => handleResolvePendingPhoto(previewPhoto, 'confirm_ok')}
                    className="rounded-lg bg-emerald-600 px-2.5 py-2 font-bold text-white active:bg-emerald-700 disabled:opacity-50"
                  >
                    確認無誤保留
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-slate-900 px-4 py-3 text-xs text-slate-300">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {previewPhoto.category && <span>分類：{previewPhoto.category}</span>}
                  {previewPhoto.uploadedBy && (
                    <span>
                      上傳人：{previewPhoto.uploadedBy}
                      {previewPhoto.empNo ? ` (${previewPhoto.empNo})` : ''}
                    </span>
                  )}
                </div>
                {previewPhoto.detectedRacks && previewPhoto.detectedRacks.length > 0 && (
                  <p className="mt-1 font-mono text-[11px] text-emerald-300">
                    電腦辨識架號：{previewPhoto.detectedRacks.join(', ')}
                    {previewPhoto.mismatchedRacks && previewPhoto.mismatchedRacks.length > 0
                      ? `（不符：${previewPhoto.mismatchedRacks.join(', ')}）`
                      : ''}
                  </p>
                )}
                {previewPhoto.note && (
                  <p className="mt-1 truncate text-sky-300">備註：{previewPhoto.note}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setConfirmTargets([previewPhoto.filename])}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-600/20 px-3 py-2 text-xs font-semibold text-rose-300 active:bg-rose-600/35"
              >
                <Trash2 className="h-3.5 w-3.5" />
                刪除照片
              </button>
            </div>
          </div>
        )}
      </dialog>

      {/* 原生 dialog 同步刪除確認視窗 */}
      <dialog
        ref={confirmDialogRef}
        aria-labelledby={confirmTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!deleting) setConfirmTargets(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white p-5 text-slate-900 shadow-2xl"
      >
        {confirmTargets && (
          <div>
            <div className="mb-3 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h1 id={confirmTitleId} className="text-base font-bold text-slate-900">
                  確定同步刪除 {confirmTargets.length} 張照片？
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  此操作會同步刪除公司電腦本機資料夾{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                    D:\成品架外借照片\{loanNo}\
                  </code>{' '}
                  內的原始圖檔，刪除後無法復原。
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                disabled={deleting}
                onClick={() => setConfirmTargets(null)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm active:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {deleting ? '刪除中...' : '確認同步刪除'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
