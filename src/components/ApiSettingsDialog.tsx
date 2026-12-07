import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Globe, Loader2, X, XCircle } from 'lucide-react';
import { checkHealth, getApiBaseUrl, setApiBaseUrl } from '../api/client';

interface ApiSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (newUrl: string) => void;
}

export function ApiSettingsDialog({ open, onClose, onSaved }: ApiSettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [urlInput, setUrlInput] = useState(() => getApiBaseUrl());
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setUrlInput(getApiBaseUrl());
      setTestResult(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleTest = async () => {
    const trimmed = urlInput.trim().replace(/\/+$/, '');
    if (!trimmed) {
      setTestResult({ ok: false, message: '請先輸入 API 網址' });
      return;
    }
    if (window.location.protocol === 'https:' && trimmed.startsWith('http://')) {
      setTestResult({
        ok: false,
        message: '目前為 HTTPS 網頁，API 網址也必須為 https://（請填入 Tailscale Funnel 網址）',
      });
      return;
    }

    const previous = getApiBaseUrl();
    setTesting(true);
    setTestResult(null);
    try {
      setApiBaseUrl(trimmed);
      const res = await checkHealth();
      setTestResult({
        ok: true,
        message: `連線成功！伺服器時間：${res.serverTime}`,
      });
    } catch (err) {
      setApiBaseUrl(previous);
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '連線測試失敗',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim().replace(/\/+$/, '');
    setApiBaseUrl(trimmed);
    onSaved(trimmed);
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 text-slate-900 shadow-2xl"
    >
      <form onSubmit={handleSave} className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">公司電腦連線設定</h2>
              <p className="text-xs text-slate-500">設定 Tailscale Funnel 或 XAMPP API 網址</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="api-base-url-input">
          API 伺服器網址
        </label>
        <input
          id="api-base-url-input"
          type="url"
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value);
            setTestResult(null);
          }}
          placeholder="https://your-pc.tailxxxx.ts.net/rack-upload-api"
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
          範例：<code className="rounded bg-slate-100 px-1 py-0.5 text-slate-700">https://主機名.tailxxx.ts.net/rack-upload-api</code>
          （結尾不需加斜線）。設定後此手機會自動記住。
        </p>

        {testResult && (
          <div
            className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 active:bg-slate-50 disabled:opacity-60"
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            測試連線
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm active:bg-blue-800"
          >
            儲存設定
          </button>
        </div>
      </form>
    </dialog>
  );
}
