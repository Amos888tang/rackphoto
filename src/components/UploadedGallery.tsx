import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, deletePhotosApi, fetchAuthenticatedPhotoUrl } from '../api/client';
import type { UploadedPhotoMeta } from '../types';
import { formatBytes } from '../utils/compressImage';

interface UploadedGalleryProps {
  loanNo: string;
  photos: UploadedPhotoMeta[];
  onPhotosDeleted: () => void;
  onAuthExpired: () => void;
}

function isPointerOutside(e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  );
}

export function UploadedGallery({
  loanNo,
  photos,
  onPhotosDeleted,
  onAuthExpired,
}: UploadedGalleryProps) {
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [previewPhoto, setPreviewPhoto] = useState<UploadedPhotoMeta | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [confirmTargets, setConfirmTargets] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsidePreviewRef = useRef(false);

  const previewTitleId = useId();
  const confirmTitleId = useId();

  // 切換外借單號時重設選取與提示狀態
  useEffect(() => {
    setSelectionMode(false);
    setSelectedFiles([]);
    setConfirmTargets(null);
    setPreviewPhoto(null);
    setFeedback(null);
  }, [loanNo]);

  // 照片清單更新時移除已不存在的勾選項目
  useEffect(() => {
    const existing = new Set(photos.map((p) => p.filename));
    setSelectedFiles((prev) => prev.filter((name) => existing.has(name)));
    if (photos.length === 0) {
      setSelectionMode(false);
    }
  }, [photos]);

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    setBlobUrls({});

    async function loadAll() {
      for (const photo of photos) {
        if (cancelled) break;
        try {
          const url = await fetchAuthenticatedPhotoUrl(loanNo, photo.filename);
          if (cancelled) {
            URL.revokeObjectURL(url);
            break;
          }
          createdUrls.push(url);
          setBlobUrls((prev) => ({ ...prev, [photo.filename]: url }));
        } catch {
          // 單張縮圖載入失敗不影響其餘照片
        }
      }
    }

    if (photos.length > 0) {
      loadAll();
    }

    return () => {
      cancelled = true;
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [loanNo, photos]);

  // 控制大圖預覽 dialog 開關
  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewPhoto) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewPhoto]);

  // 控制刪除確認 dialog 開關
  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (confirmTargets && confirmTargets.length > 0) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmTargets]);

  const toggleFileSelection = (filename: string) => {
    setSelectedFiles((prev) =>
      prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename]
    );
  };

  const handleToggleAll = () => {
    if (selectedFiles.length === photos.length) {
      setSelectedFiles([]);
    } else {
      setSelectedFiles(photos.map((p) => p.filename));
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedFiles([]);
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
      onPhotosDeleted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setConfirmTargets(null);
        onAuthExpired();
        return;
      }
      setConfirmTargets(null);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '刪除照片失敗，請稍後再試',
      });
    } finally {
      setDeleting(false);
    }
  };

  const allSelected = photos.length > 0 && selectedFiles.length === photos.length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderOpen className="h-5 w-5 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">
            本單已歸檔照片（{photos.length} 張）
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-slate-400">/{loanNo}/</span>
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

      {/* 多選刪除操作列 */}
      {selectionMode && photos.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleAll}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 active:bg-slate-100"
            >
              {allSelected ? '取消全選' : '全選'}
            </button>
            <span className="text-xs font-semibold text-slate-700">
              已選 {selectedFiles.length} / {photos.length} 張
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
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="break-all leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center">
          <ImageIcon className="mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-500">此外借單尚未上傳任何照片</p>
          <p className="mt-0.5 text-xs text-slate-400">
            上傳後會自動建立電腦資料夾並顯示於此
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {photos.map((photo) => {
            const imgUrl = blobUrls[photo.filename];
            const isSelected = selectedFiles.includes(photo.filename);

            return (
              <button
                key={photo.filename}
                type="button"
                aria-pressed={selectionMode ? isSelected : undefined}
                onClick={() => {
                  if (selectionMode) {
                    toggleFileSelection(photo.filename);
                  } else {
                    setPreviewPhoto(photo);
                  }
                }}
                className={`group overflow-hidden rounded-xl border text-left transition active:scale-[0.98] ${
                  selectionMode && isSelected
                    ? 'border-rose-600 bg-rose-50/60 ring-2 ring-rose-500/40'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="relative aspect-[4/3] w-full bg-slate-200">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={photo.filename}
                      loading="lazy"
                      className={`h-full w-full object-cover transition ${
                        selectionMode && isSelected ? 'opacity-85' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                    </div>
                  )}

                  {photo.category ? (
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {photo.category}
                    </span>
                  ) : null}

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
                  {photo.note ? (
                    <p className="mt-0.5 truncate text-[10px] text-blue-700">{photo.note}</p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 原生 dialog 照片大圖預覽（支援 Esc / 點擊外部關閉） */}
      <dialog
        ref={previewDialogRef}
        aria-labelledby={previewTitleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          setPreviewPhoto(null);
        }}
        onPointerDown={(e) => {
          const dialog = previewDialogRef.current;
          pressedOutsidePreviewRef.current = dialog ? isPointerOutside(e, dialog) : false;
        }}
        onPointerUp={(e) => {
          const dialog = previewDialogRef.current;
          if (dialog && pressedOutsidePreviewRef.current && isPointerOutside(e, dialog)) {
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
                  {previewPhoto.filename}
                </h1>
                <p className="text-[11px] text-slate-400">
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
              {blobUrls[previewPhoto.filename] ? (
                <img
                  src={blobUrls[previewPhoto.filename]}
                  alt={previewPhoto.filename}
                  className="max-h-[64dvh] w-auto rounded-lg object-contain"
                />
              ) : (
                <Loader2 className="my-12 h-8 w-8 animate-spin text-slate-400" />
              )}
            </div>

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

      {/* 原生 dialog 同步刪除確認視窗（安全選項「取消」預設聚焦） */}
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
