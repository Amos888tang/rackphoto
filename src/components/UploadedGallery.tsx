import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Loader2, X } from 'lucide-react';
import { fetchAuthenticatedPhotoUrl } from '../api/client';
import type { UploadedPhotoMeta } from '../types';
import { formatBytes } from '../utils/compressImage';

interface UploadedGalleryProps {
  loanNo: string;
  photos: UploadedPhotoMeta[];
}

export function UploadedGallery({ loanNo, photos }: UploadedGalleryProps) {
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [previewPhoto, setPreviewPhoto] = useState<UploadedPhotoMeta | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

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

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (previewPhoto) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewPhoto]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FolderOpen className="h-5 w-5 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">
            本單已歸檔照片（{photos.length} 張）
          </h2>
        </div>
        <span className="font-mono text-[11px] text-slate-400">/{loanNo}/</span>
      </div>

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
            return (
              <button
                key={photo.filename}
                type="button"
                onClick={() => setPreviewPhoto(photo)}
                className="group overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition active:scale-[0.98]"
              >
                <div className="relative aspect-[4/3] w-full bg-slate-200">
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={photo.filename}
                      loading="lazy"
                      className="h-full w-full object-cover"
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

      {/* 原生 dialog 照片大圖預覽 */}
      <dialog
        ref={dialogRef}
        onCancel={() => setPreviewPhoto(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setPreviewPhoto(null);
        }}
        className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl bg-slate-950 p-0 text-white shadow-2xl"
      >
        {previewPhoto && (
          <div className="flex max-h-[92dvh] flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="min-w-0 pr-2">
                <p className="truncate font-mono text-xs font-semibold text-slate-200">
                  {previewPhoto.filename}
                </p>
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
                  className="max-h-[68dvh] w-auto rounded-lg object-contain"
                />
              ) : (
                <Loader2 className="my-12 h-8 w-8 animate-spin text-slate-400" />
              )}
            </div>

            <div className="border-t border-slate-800 bg-slate-900 px-4 py-3 text-xs text-slate-300">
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
                <p className="mt-1 text-sky-300">備註：{previewPhoto.note}</p>
              )}
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
