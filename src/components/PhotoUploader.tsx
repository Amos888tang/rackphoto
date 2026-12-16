import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FolderCheck,
  Images,
  Info,
  Loader2,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  ApiError,
  deletePhotosApi,
  fetchAuthenticatedPhotoUrl,
  resolvePhotoCheckApi,
  uploadPhotosApi,
} from '../api/client';
import {
  PHOTO_CATEGORIES,
  type OcrUploadSummary,
  type PhotoCategory,
  type QueuedPhoto,
  type UploadedPhotoMeta,
} from '../types';
import { compressImageFile, formatBytes } from '../utils/compressImage';
import { putCachedPhotoBlob } from '../utils/photoCache';

interface PhotoUploaderProps {
  loanNo: string;
  expectedRacks?: string[];
  clearAlertsSignal?: number;
  refreshing?: boolean;
  onRefresh?: () => Promise<void> | void;
  onUploaded: () => void;
  onAuthExpired: () => void;
}

const CATEGORY_FOLDER_DESC: Record<PhotoCategory, string> = {
  外借照片: '存至「外借成品架」',
  歸還照片: '存至「歸還成品架」',
  異常照片: '存至「異常成品架」',
};

export function PhotoUploader({
  loanNo,
  expectedRacks = [],
  clearAlertsSignal = 0,
  refreshing = false,
  onRefresh,
  onUploaded,
  onAuthExpired,
}: PhotoUploaderProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const warningDialogRef = useRef<HTMLDialogElement>(null);
  const warningTitleId = useId();

  const [category, setCategory] = useState<PhotoCategory>(PHOTO_CATEGORIES[0]);
  const [note, setNote] = useState('');
  const [queue, setQueue] = useState<QueuedPhoto[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [itemProgress, setItemProgress] = useState<
    Record<
      string,
      {
        status: 'pending' | 'uploading' | 'analyzing' | 'done' | 'error';
        percent: number;
        message?: string;
      }
    >
  >({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [lastOcrSummary, setLastOcrSummary] = useState<OcrUploadSummary | null>(null);

  // 「外借成品架照片」辨識異常待確認清單
  const [warningPhotos, setWarningPhotos] = useState<UploadedPhotoMeta[]>([]);
  const [warningThumbs, setWarningThumbs] = useState<Record<string, string>>({});
  const [resolvingFile, setResolvingFile] = useState<string | null>(null);

  const normalizedExpectedRacks = expectedRacks.filter((r) => r && r !== '無號碼');

  useEffect(() => {
    setFeedback(null);
    setLastOcrSummary(null);
    setWarningPhotos([]);
  }, [loanNo, clearAlertsSignal]);

  const handleRefreshAndClearAlerts = async () => {
    if (uploading || refreshing) return;
    setFeedback(null);
    setLastOcrSummary(null);
    setWarningPhotos([]);
    if (onRefresh) {
      await Promise.resolve(onRefresh());
    }
  };

  const hasAlertMessages = Boolean(
    feedback ||
      (lastOcrSummary &&
        (lastOcrSummary.autoAnomalyPhotos.length > 0 ||
          (lastOcrSummary.unreadableCount > 0 && lastOcrSummary.warningCount === 0)))
  );

  // 控制異常確認原生 dialog 開關
  useEffect(() => {
    const dialog = warningDialogRef.current;
    if (!dialog) return;
    if (warningPhotos.length > 0) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [warningPhotos]);

  // 載入警示視窗內照片的授權縮圖
  useEffect(() => {
    if (warningPhotos.length === 0) {
      setWarningThumbs({});
      return;
    }
    let cancelled = false;
    const urls: string[] = [];

    async function loadThumbs() {
      for (const photo of warningPhotos) {
        if (cancelled) break;
        try {
          const url = await fetchAuthenticatedPhotoUrl(loanNo, photo.filename, photo.size, {
            thumb: true,
          });
          if (cancelled) {
            URL.revokeObjectURL(url);
            break;
          }
          urls.push(url);
          setWarningThumbs((prev) => ({ ...prev, [photo.filename]: url }));
        } catch {
          // 縮圖失敗不影響確認操作
        }
      }
    }
    loadThumbs();

    return () => {
      cancelled = true;
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [loanNo, warningPhotos]);

  const queueRef = useRef<QueuedPhoto[]>(queue);
  queueRef.current = queue;
  useEffect(() => {
    return () => {
      for (const item of queueRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    setFeedback(null);
    setLastOcrSummary(null);
    setCompressing(true);

    const picked = Array.from(fileList);
    const added: QueuedPhoto[] = [];

    try {
      for (const rawFile of picked) {
        if (
          !rawFile.type.startsWith('image/') &&
          !/\.(jpe?g|png|webp|heic|heif)$/i.test(rawFile.name)
        ) {
          continue;
        }
        const compressed = await compressImageFile(rawFile);
        const previewUrl = URL.createObjectURL(compressed.file);
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file: compressed.file,
          originalName: rawFile.name,
          originalSize: compressed.originalSize,
          compressedSize: compressed.compressedSize,
          previewUrl,
        });
      }

      if (added.length > 0) {
        setQueue((prev) => [...prev, ...added].slice(0, 20));
      } else {
        setFeedback({ type: 'error', text: '請選擇有效的圖片檔案（JPG / PNG / WebP）' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '圖片處理失敗，請重新選取',
      });
    } finally {
      setCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const removeQueued = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== id);
    });
    setItemProgress((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const clearQueue = () => {
    for (const item of queue) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setQueue([]);
    setItemProgress({});
  };

  const handleUpload = async () => {
    if (queue.length === 0 || uploading) return;

    const sentQueue = [...queue];
    const total = sentQueue.length;
    const initProgress: Record<
      string,
      { status: 'pending' | 'uploading' | 'analyzing' | 'done' | 'error'; percent: number; message?: string }
    > = {};
    for (const item of sentQueue) {
      initProgress[item.id] = { status: 'pending', percent: 0 };
    }

    setUploading(true);
    setProgress(0);
    setBatchProgress({ current: 1, total });
    setItemProgress(initProgress);
    setFeedback(null);
    setLastOcrSummary(null);

    const succeededIds = new Set<string>();
    const failedMessages: string[] = [];
    const collectedWarnings: UploadedPhotoMeta[] = [];
    const collectedAutoAnomalies: UploadedPhotoMeta[] = [];
    let totalMatched = 0;
    let totalIncomplete = 0;
    let totalUnreadable = 0;
    let totalWarningCount = 0;
    let totalAutoAnomalyCount = 0;
    let totalManualAnomalyCount = 0;
    let latestEngineError = '';
    let latestExcelResult: OcrUploadSummary['excelResult'] = null;

    try {
      for (let i = 0; i < total; i++) {
        const item = sentQueue[i];
        setBatchProgress({ current: i + 1, total });
        setItemProgress((prev) => ({
          ...prev,
          [item.id]: { status: 'uploading', percent: 2 },
        }));

        try {
          const res = await uploadPhotosApi({
            loanNo,
            files: [item.file],
            category,
            note: note.trim(),
            onProgress: (pct) => {
              const clamped = Math.max(0, Math.min(99, pct));
              setItemProgress((prev) => ({
                ...prev,
                [item.id]: {
                  status: clamped >= 99 ? 'analyzing' : 'uploading',
                  percent: clamped,
                },
              }));
              setProgress(Math.min(99, Math.round(((i + clamped / 100) / total) * 100)));
            },
          });

          if (res.uploaded && res.uploaded.length > 0) {
            await Promise.all(
              res.uploaded.map((meta) =>
                putCachedPhotoBlob(loanNo, meta.filename, meta.size, item.file)
              )
            );
          }

          succeededIds.add(item.id);
          setItemProgress((prev) => ({
            ...prev,
            [item.id]: { status: 'done', percent: 100 },
          }));
          setProgress(Math.round(((i + 1) / total) * 100));

          const s = res.ocrSummary;
          if (s) {
            totalMatched += s.matchedCount || 0;
            totalIncomplete += s.incompleteCount || 0;
            totalUnreadable += s.unreadableCount || 0;
            totalWarningCount += s.warningCount || 0;
            totalAutoAnomalyCount += s.autoAnomalyCount || 0;
            totalManualAnomalyCount += s.manualAnomalyCount || 0;
            if (s.warningPhotos?.length) collectedWarnings.push(...s.warningPhotos);
            if (s.autoAnomalyPhotos?.length) collectedAutoAnomalies.push(...s.autoAnomalyPhotos);
            if (s.engineError) latestEngineError = s.engineError;
            if (s.excelResult) latestExcelResult = s.excelResult;
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            onAuthExpired();
            return;
          }
          const errMsg = err instanceof Error ? err.message : '上傳失敗';
          failedMessages.push(`${item.originalName}：${errMsg}`);
          setItemProgress((prev) => ({
            ...prev,
            [item.id]: { status: 'error', percent: 0, message: errMsg },
          }));
        }
      }

      const uploadedCount = succeededIds.size;
      const failedCount = total - uploadedCount;

      if (uploadedCount > 0) {
        setQueue((prev) => {
          const remaining: QueuedPhoto[] = [];
          for (const q of prev) {
            if (succeededIds.has(q.id)) {
              URL.revokeObjectURL(q.previewUrl);
            } else {
              remaining.push(q);
            }
          }
          return remaining;
        });
        setItemProgress((prev) => {
          const next: typeof prev = {};
          for (const [id, val] of Object.entries(prev)) {
            if (!succeededIds.has(id)) {
              next[id] = val;
            }
          }
          return next;
        });
      }

      if (failedCount === 0) {
        setNote('');
      }

      if (uploadedCount > 0) {
        const aggregatedSummary: OcrUploadSummary = {
          warningCount: totalWarningCount,
          autoAnomalyCount: totalAutoAnomalyCount,
          manualAnomalyCount: totalManualAnomalyCount,
          matchedCount: totalMatched,
          incompleteCount: totalIncomplete,
          unreadableCount: totalUnreadable,
          engineError: latestEngineError || undefined,
          warningPhotos: collectedWarnings,
          autoAnomalyPhotos: collectedAutoAnomalies,
          excelResult: latestExcelResult,
        };
        setLastOcrSummary(aggregatedSummary);

        if (collectedWarnings.length > 0) {
          setWarningPhotos(collectedWarnings);
        }

        const baseFeedback =
          failedCount > 0
            ? `已成功上傳 ${uploadedCount} 張，${failedCount} 張失敗（保留於下方佇列可重試）：${failedMessages[0]}`
            : collectedWarnings.length > 0 || totalAutoAnomalyCount > 0 || totalManualAnomalyCount > 0
              ? `已上傳 ${uploadedCount} 張照片並完成辨識比對（含異常／待確認項目，請留意下方提示）`
              : `已成功上傳 ${uploadedCount} 張照片並完成架號比對`;

        setFeedback({
          type:
            failedCount > 0 || collectedWarnings.length > 0 || totalAutoAnomalyCount > 0 || totalManualAnomalyCount > 0
              ? 'warning'
              : 'success',
          text: `${baseFeedback}（電腦路徑：D:\\成品架外借照片\\${loanNo}\\）`,
        });

        onUploaded();
      } else {
        setFeedback({
          type: 'error',
          text: failedMessages[0] || '照片上傳失敗，請稍後重試',
        });
      }
    } finally {
      setUploading(false);
      setProgress(0);
      setBatchProgress({ current: 0, total: 0 });
    }
  };

  const handleResolveWarning = async (
    filename: string,
    action: 'delete' | 'move_to_anomaly' | 'confirm_ok'
  ) => {
    if (resolvingFile) return;
    setResolvingFile(filename);

    try {
      if (action === 'delete') {
        await deletePhotosApi(loanNo, [filename]);
        setFeedback({
          type: 'success',
          text: '已刪除異常外借照片，請重新拍攝正確成品架後上傳。',
        });
      } else {
        const res = await resolvePhotoCheckApi(loanNo, filename, action);
        setFeedback({
          type: action === 'move_to_anomaly' ? 'warning' : 'success',
          text: res.message,
        });
      }

      setWarningPhotos((prev) => prev.filter((p) => p.filename !== filename));
      onUploaded();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setWarningPhotos([]);
        onAuthExpired();
        return;
      }
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '處置異常照片失敗，請稍後再試',
      });
    } finally {
      setResolvingFile(null);
    }
  };

  const totalCompressedSize = queue.reduce((sum, q) => sum + q.compressedSize, 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
            3
          </span>
          <h2 className="text-base font-bold text-slate-900">拍照 / 上傳照片</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleRefreshAndClearAlerts()}
            disabled={uploading || refreshing}
            title="重新整理並清除上傳提示訊息"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 transition active:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            {refreshing ? '更新中' : '重新整理'}
          </button>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-sm font-extrabold tracking-wide text-blue-900">
            <FolderCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            {loanNo}
          </span>
        </div>
      </div>

      {/* 三大照片分類選擇 */}
      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-600">照片分類（電腦自動建立對應資料夾並辨識架號）</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {PHOTO_CATEGORIES.map((cat) => {
            const active = category === cat;
            let activeStyle = 'border-blue-700 bg-blue-700 text-white shadow-sm';
            if (cat === '歸還照片') {
              activeStyle = 'border-emerald-700 bg-emerald-700 text-white shadow-sm';
            } else if (cat === '異常照片') {
              activeStyle = 'border-rose-700 bg-rose-700 text-white shadow-sm';
            }

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition ${
                  active
                    ? activeStyle
                    : 'border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold leading-tight">{cat}</span>
                <span
                  className={`mt-0.5 text-[10px] ${
                    active ? 'text-white/85' : 'text-slate-400'
                  }`}
                >
                  {CATEGORY_FOLDER_DESC[cat]}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
          {category === '外借照片' &&
            '上傳後電腦將自動掃描 QR Code 與架號（須滿完整 5 碼）；若不符或被遮擋未滿 5 碼將立即警示確認。'}
          {category === '歸還照片' &&
            '上傳後電腦將自動掃描 QR Code 與架號比對；若與借出架號不同將自動歸類至「異常成品架」並記錄 Excel。'}
          {category === '異常照片' &&
            '將直接存入「異常成品架」資料夾並逐筆記錄至 D:\\成品架外借照片\\異常成品架紀錄.xlsx。'}
        </p>
      </div>

      {/* 選填備註 */}
      <div className="mb-4">
        <label htmlFor="photo-note" className="mb-1 block text-xs font-semibold text-slate-600">
          備註說明（選填）
        </label>
        <input
          id="photo-note"
          type="text"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="例如：客戶簽收單、車尾架號確認、外觀破損或少回說明..."
          className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
      </div>

      {/* 隱藏的檔案輸入框 */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => handleFilesSelected(e.target.files)}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => handleFilesSelected(e.target.files)}
        className="hidden"
      />

      {/* 拍照 + 相簿多選 雙大按鈕 */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={compressing || uploading}
          onClick={() => cameraInputRef.current?.click()}
          className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-blue-600 bg-blue-50 text-blue-800 shadow-sm transition active:scale-[0.98] active:bg-blue-100 disabled:opacity-50"
        >
          <Camera className="h-6 w-6" />
          <span className="text-sm font-bold">現場拍照</span>
        </button>

        <button
          type="button"
          disabled={compressing || uploading}
          onClick={() => galleryInputRef.current?.click()}
          className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-slate-300 bg-slate-50 text-slate-800 shadow-sm transition active:scale-[0.98] active:bg-slate-100 disabled:opacity-50"
        >
          <Images className="h-6 w-6" />
          <span className="text-sm font-bold">相簿多選</span>
        </button>
      </div>

      {compressing && (
        <div className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在自動壓縮照片以加速 4G 上傳...
        </div>
      )}

      {/* 待上傳佇列預覽 */}
      {queue.length > 0 && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">
              待上傳照片（{queue.length} 張 · 共 {formatBytes(totalCompressedSize)}）
            </span>
            <button
              type="button"
              onClick={clearQueue}
              disabled={uploading}
              className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              全部清除
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {queue.map((item, idx) => {
              const st = itemProgress[item.id];
              return (
                <div
                  key={item.id}
                  className="relative overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <img
                    src={item.previewUrl}
                    alt={item.originalName}
                    className="aspect-square w-full object-cover"
                  />
                  <span className="absolute left-1 top-1 rounded-md bg-slate-900/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    #{idx + 1}
                  </span>
                  {!uploading && (
                    <button
                      type="button"
                      onClick={() => removeQueued(item.id)}
                      aria-label="移除照片"
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {st && (
                    <div
                      className={`absolute inset-0 flex flex-col items-center justify-center px-1 text-center backdrop-blur-[1px] ${
                        st.status === 'done'
                          ? 'bg-emerald-950/55 text-white'
                          : st.status === 'error'
                            ? 'bg-rose-950/70 text-white'
                            : 'bg-slate-950/55 text-white'
                      }`}
                    >
                      {st.status === 'uploading' && (
                        <>
                          <Loader2 className="mb-1 h-4 w-4 animate-spin text-sky-300" />
                          <span className="font-mono text-xs font-bold">{st.percent}%</span>
                          <span className="text-[10px] text-sky-200">上傳中</span>
                        </>
                      )}
                      {st.status === 'analyzing' && (
                        <>
                          <Loader2 className="mb-1 h-4 w-4 animate-spin text-amber-300" />
                          <span className="text-[10px] font-bold text-amber-200">辨識中</span>
                        </>
                      )}
                      {st.status === 'done' && (
                        <>
                          <CheckCircle2 className="mb-0.5 h-5 w-5 text-emerald-300" />
                          <span className="text-[10px] font-bold text-emerald-200">完成</span>
                        </>
                      )}
                      {st.status === 'error' && (
                        <>
                          <AlertTriangle className="mb-0.5 h-4 w-4 text-rose-300" />
                          <span className="text-[10px] font-bold text-rose-200">失敗</span>
                        </>
                      )}
                      {st.status === 'pending' && (
                        <span className="text-[10px] font-medium text-slate-200">排隊中</span>
                      )}
                    </div>
                  )}

                  {st ? (
                    <div className="bg-slate-900/85 px-1.5 py-1 text-[10px] text-white">
                      <div className="mb-0.5 flex items-center justify-between">
                        <span>{formatBytes(item.compressedSize)}</span>
                        <span className="font-mono font-bold">
                          {st.status === 'done'
                            ? '100%'
                            : st.status === 'analyzing'
                              ? '辨識'
                              : st.status === 'error'
                                ? '失敗'
                                : `${st.percent}%`}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-slate-700">
                        <div
                          className={`h-full transition-all duration-150 ${
                            st.status === 'done'
                              ? 'bg-emerald-400'
                              : st.status === 'error'
                                ? 'bg-rose-400'
                                : st.status === 'analyzing'
                                  ? 'bg-amber-400'
                                  : 'bg-sky-400'
                          }`}
                          style={{
                            width: `${
                              st.status === 'done'
                                ? 100
                                : st.status === 'analyzing'
                                  ? 100
                                  : st.percent
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-white">
                      {formatBytes(item.compressedSize)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {uploading && (
            <div className="mt-3 space-y-2">
              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold text-blue-700">
                  <span>
                    總進度（第 {batchProgress.current} / {batchProgress.total} 張）
                  </span>
                  <span className="font-mono">{progress}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-2.5">
                {queue.map((item, idx) => {
                  const st = itemProgress[item.id] ?? { status: 'pending', percent: 0 };
                  const statusLabel =
                    st.status === 'done'
                      ? '上傳與辨識完成'
                      : st.status === 'analyzing'
                        ? '電腦辨識架號中...'
                        : st.status === 'uploading'
                          ? `上傳中 ${st.percent}%`
                          : st.status === 'error'
                            ? `失敗：${st.message || '請重試'}`
                            : '等待上傳';
                  const pctValue =
                    st.status === 'done' || st.status === 'analyzing' ? 100 : st.percent;
                  return (
                    <div key={item.id} className="text-[11px]">
                      <div className="mb-0.5 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-700">
                          #{idx + 1} {item.originalName}（{formatBytes(item.compressedSize)}）
                        </span>
                        <span
                          className={`shrink-0 font-mono font-semibold ${
                            st.status === 'done'
                              ? 'text-emerald-700'
                              : st.status === 'error'
                                ? 'text-rose-700'
                                : st.status === 'analyzing'
                                  ? 'text-amber-700'
                                  : st.status === 'uploading'
                                    ? 'text-blue-700'
                                    : 'text-slate-400'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all duration-150 ${
                            st.status === 'done'
                              ? 'bg-emerald-500'
                              : st.status === 'error'
                                ? 'bg-rose-500'
                                : st.status === 'analyzing'
                                  ? 'bg-amber-500'
                                  : 'bg-blue-500'
                          }`}
                          style={{ width: `${pctValue}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={uploading || compressing}
            onClick={handleUpload}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-base font-bold text-white shadow-md shadow-emerald-600/20 transition active:scale-[0.99] active:bg-emerald-700 disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <UploadCloud className="h-5 w-5" />
            )}
            {uploading
              ? `逐張上傳辨識中 (${batchProgress.current}/${batchProgress.total} · ${progress}%)`
              : `確認上傳 ${queue.length} 張（${category}）`}
          </button>
        </div>
      )}

      {/* 上傳結果訊息 */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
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

      {/* 歸還自動歸類異常摘要提示 */}
      {lastOcrSummary && lastOcrSummary.autoAnomalyPhotos.length > 0 && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900"
        >
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            歸還架號自動比對不符（已移至「歸還異常照片區」並記錄 Excel）
          </div>
          <p className="mb-1.5 text-[11px] text-rose-700">
            本單實際借出架號：
            <span className="font-mono font-bold">
              {normalizedExpectedRacks.length > 0 ? normalizedExpectedRacks.join(', ') : '無號碼'}
            </span>
          </p>
          <ul className="space-y-1 text-[11px]">
            {lastOcrSummary.autoAnomalyPhotos.map((ap) => (
              <li key={ap.filename} className="rounded-lg bg-white/80 px-2.5 py-1.5 font-mono">
                <span className="font-semibold text-slate-800">
                  {ap.displayName || ap.filename}
                </span>
                {' · '}辨識架號：{ap.detectedRacks?.join(', ') || '—'}
                {' · '}
                <span className="font-bold text-rose-700">
                  不符：{ap.mismatchedRacks?.join(', ') || '—'}
                </span>
              </li>
            ))}
          </ul>
          {lastOcrSummary.excelResult?.message && (
            <p className="mt-1.5 text-[11px] font-medium text-amber-800">
              {lastOcrSummary.excelResult.message}
            </p>
          )}
        </div>
      )}

      {/* 未能辨識出明顯架號時之輕提醒（不移入異常） */}
      {lastOcrSummary &&
        lastOcrSummary.unreadableCount > 0 &&
        lastOcrSummary.warningCount === 0 && (
          <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
            <span>
              有 {lastOcrSummary.unreadableCount}{' '}
              張照片因拍攝距離、角度、反光或本單為「無號碼」，未能自動辨識出架號，已依所選分類存檔，請現場人員目視確認無誤即可。
            </span>
          </div>
        )}

      {/* 黃框／紅框提示訊息快速清除按鈕 */}
      {hasAlertMessages && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={() => void handleRefreshAndClearAlerts()}
            disabled={uploading || refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition active:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            重新整理（清除上方訊息）
          </button>
        </div>
      )}

      {/* 原生 dialog：「外借成品架照片」異常架號警示確認視窗 */}
      <dialog
        ref={warningDialogRef}
        aria-labelledby={warningTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!resolvingFile) setWarningPhotos([]);
        }}
        className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl"
      >
        {warningPhotos.length > 0 && (
          <div className="flex max-h-[90dvh] flex-col">
            <div className="flex items-start justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h1 id={warningTitleId} className="text-sm font-bold text-rose-900">
                    成品架架號警示，請人員確認！
                  </h1>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-rose-700">
                    照片辨識結果與外借單「{loanNo}」不符或架號未滿完整 5 碼（可能遭遮擋／反光），無法自動判定合格。
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resolvingFile !== null}
                onClick={() => setWarningPhotos([])}
                aria-label="稍後於下方清單確認"
                className="rounded-lg p-1 text-rose-700 hover:bg-rose-100 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-semibold text-slate-600">本單實際借出架號：</span>
                <span className="font-mono font-bold text-blue-800">
                  {normalizedExpectedRacks.length > 0
                    ? normalizedExpectedRacks.join(', ')
                    : '無號碼'}
                </span>
              </div>

              {warningPhotos.map((wp) => {
                const thumbUrl = warningThumbs[wp.filename];
                const busy = resolvingFile === wp.filename;
                return (
                  <div
                    key={wp.filename}
                    className="rounded-xl border border-amber-300 bg-amber-50/40 p-3"
                  >
                    <div className="flex gap-3">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-200">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={wp.filename}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 text-xs">
                        <p className="truncate font-mono text-[11px] font-semibold text-slate-700">
                          {wp.displayName || wp.filename}
                        </p>
                        {wp.ocrStatus === 'incomplete' ? (
                          <>
                            <p className="mt-1 text-amber-800">
                              僅辨識到不完整架號（未滿 5 碼）：
                              <span className="font-mono font-bold">
                                {wp.partialRacks?.join(', ') || '—'}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-rose-700">
                              須完整辨識出 5 碼成品架號才可判定合格，建議刪除重拍或移入異常。
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="mt-1 text-slate-700">
                              照片辨識架號：
                              <span className="font-mono font-bold text-slate-900">
                                {wp.detectedRacks?.join(', ') || '—'}
                              </span>
                            </p>
                            <p className="mt-0.5 text-rose-700">
                              不符架號：
                              <span className="font-mono font-bold">
                                {wp.mismatchedRacks?.join(', ') || '—'}
                              </span>
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <button
                        type="button"
                        disabled={resolvingFile !== null}
                        onClick={() => handleResolveWarning(wp.filename, 'delete')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-700 active:bg-rose-50 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                        刪除此照重拍
                      </button>

                      <button
                        type="button"
                        disabled={resolvingFile !== null}
                        onClick={() => handleResolveWarning(wp.filename, 'move_to_anomaly')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white shadow-sm active:bg-amber-700 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                        移入異常＋記 Excel
                      </button>

                      <button
                        type="button"
                        disabled={resolvingFile !== null}
                        onClick={() => handleResolveWarning(wp.filename, 'confirm_ok')}
                        className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm active:bg-emerald-700 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        確認無誤保留
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-right">
              <button
                type="button"
                disabled={resolvingFile !== null}
                onClick={() => setWarningPhotos([])}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 active:bg-slate-100"
              >
                暫時關閉（待下方清單再確認）
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
