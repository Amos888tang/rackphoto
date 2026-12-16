import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FolderCheck,
  Images,
  Info,
  Loader2,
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
  }, [loanNo]);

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
          const url = await fetchAuthenticatedPhotoUrl(loanNo, photo.filename, photo.size);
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
  };

  const clearQueue = () => {
    for (const item of queue) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setQueue([]);
  };

  const handleUpload = async () => {
    if (queue.length === 0 || uploading) return;

    setUploading(true);
    setProgress(5);
    setFeedback(null);
    setLastOcrSummary(null);

    try {
      const sentQueue = queue.map((q) => ({ file: q.file, size: q.file.size, name: q.file.name }));
      const result = await uploadPhotosApi({
        loanNo,
        files: sentQueue.map((q) => q.file),
        category,
        note: note.trim(),
        onProgress: setProgress,
      });

      // 將手機剛上傳的壓縮圖檔直接寫入本機永久快取，免去從電腦重抓同一張圖
      if (result.uploaded && result.uploaded.length > 0) {
        const usedIndexes = new Set<number>();
        await Promise.all(
          result.uploaded.map(async (meta, idx) => {
            let matchIdx = sentQueue.findIndex(
              (q, qi) =>
                !usedIndexes.has(qi) &&
                q.size === meta.size &&
                (!meta.originalName || q.name === meta.originalName)
            );
            if (matchIdx === -1 && !usedIndexes.has(idx) && sentQueue[idx]) {
              matchIdx = idx;
            }
            if (matchIdx !== -1 && sentQueue[matchIdx]) {
              usedIndexes.add(matchIdx);
              await putCachedPhotoBlob(loanNo, meta.filename, meta.size, sentQueue[matchIdx].file);
            }
          })
        );
      }

      clearQueue();
      setNote('');

      const summary = result.ocrSummary ?? null;
      setLastOcrSummary(summary);

      if (summary && summary.warningPhotos && summary.warningPhotos.length > 0) {
        setWarningPhotos(summary.warningPhotos);
        setFeedback({
          type: 'warning',
          text: `${result.message}（電腦路徑：D:\\成品架外借照片\\${loanNo}\\）`,
        });
      } else if (
        summary &&
        (summary.autoAnomalyCount > 0 || summary.manualAnomalyCount > 0)
      ) {
        setFeedback({
          type: 'warning',
          text: `${result.message}（電腦路徑：D:\\成品架外借照片\\${loanNo}\\異常成品架\\）`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `${result.message}（電腦路徑：D:\\成品架外借照片\\${loanNo}\\）`,
        });
      }

      onUploaded();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '照片上傳失敗，請稍後重試',
      });
    } finally {
      setUploading(false);
      setProgress(0);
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
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
            3
          </span>
          <h2 className="text-base font-bold text-slate-900">拍照 / 上傳照片</h2>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1 font-mono text-base font-extrabold tracking-wide text-blue-900">
          <FolderCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          {loanNo}
        </span>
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
            {queue.map((item) => (
              <div
                key={item.id}
                className="relative overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <img
                  src={item.previewUrl}
                  alt={item.originalName}
                  className="aspect-square w-full object-cover"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => removeQueued(item.id)}
                  aria-label="移除照片"
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <div className="bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-white">
                  {formatBytes(item.compressedSize)}
                </div>
              </div>
            ))}
          </div>

          {uploading && (
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs font-semibold text-blue-700">
                <span>
                  {progress >= 99
                    ? '上傳完成，電腦正在自動辨識架號比對中...'
                    : '正在上傳至公司電腦...'}
                </span>
                <span>{progress}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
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
              ? progress >= 99
                ? '電腦自動辨識比對中...'
                : `上傳中 (${progress}%)`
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
