import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FolderCheck,
  Images,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { ApiError, uploadPhotosApi } from '../api/client';
import { PHOTO_CATEGORIES, type QueuedPhoto } from '../types';
import { compressImageFile, formatBytes } from '../utils/compressImage';

interface PhotoUploaderProps {
  loanNo: string;
  onUploaded: () => void;
  onAuthExpired: () => void;
}

export function PhotoUploader({ loanNo, onUploaded, onAuthExpired }: PhotoUploaderProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [category, setCategory] = useState<string>(PHOTO_CATEGORIES[0]);
  const [note, setNote] = useState('');
  const [queue, setQueue] = useState<QueuedPhoto[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 切換外借單號時重置成功提示
  useEffect(() => {
    setFeedback(null);
  }, [loanNo]);

  // 元件卸載時釋放所有預覽 Object URL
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
    setCompressing(true);

    const picked = Array.from(fileList);
    const added: QueuedPhoto[] = [];

    try {
      for (const rawFile of picked) {
        if (!rawFile.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(rawFile.name)) {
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

    try {
      const result = await uploadPhotosApi({
        loanNo,
        files: queue.map((q) => q.file),
        category,
        note: note.trim(),
        onProgress: setProgress,
      });

      clearQueue();
      setNote('');
      setFeedback({
        type: 'success',
        text: `${result.message}（電腦路徑：D:\\成品架外借照片\\${loanNo}\\）`,
      });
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

  const totalCompressedSize = queue.reduce((sum, q) => sum + q.compressedSize, 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
            3
          </span>
          <h2 className="text-base font-bold text-slate-900">拍照 / 上傳照片</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
          <FolderCheck className="h-3.5 w-3.5 text-emerald-600" />
          {loanNo}
        </span>
      </div>

      {/* 照片分類標籤 */}
      <div className="mb-3">
        <p className="mb-1.5 text-xs font-semibold text-slate-600">照片分類</p>
        <div className="flex flex-wrap gap-1.5">
          {PHOTO_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 active:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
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
          placeholder="例如：客戶簽收單、車尾架號確認、外觀異常..."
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
                <span>正在上傳至公司電腦...</span>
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
            {uploading ? `上傳中 (${progress}%)` : `確認上傳 ${queue.length} 張照片`}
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
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : null}
          <span className="break-all leading-relaxed">{feedback.text}</span>
        </div>
      )}
    </section>
  );
}
