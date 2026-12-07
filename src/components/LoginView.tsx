import { useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Settings,
  ShieldCheck,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ApiError, getCompanyPin, loginApi } from '../api/client';
import type { UserProfile } from '../types';

interface LoginViewProps {
  apiUrl: string;
  onOpenSettings: () => void;
  onLoginSuccess: (user: UserProfile) => void;
}

export function LoginView({ apiUrl, onOpenSettings, onLoginSuccess }: LoginViewProps) {
  const [companyPin, setCompanyPin] = useState(() => getCompanyPin());
  const [showPin, setShowPin] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!apiUrl) {
      setErrorMsg('請先點擊上方「連線設定」，填入公司電腦的 Tailscale HTTPS 網址');
      return;
    }

    if (!companyPin.trim()) {
      setErrorMsg('請輸入公司通行 PIN 碼');
      return;
    }

    if (!username.trim() || !password) {
      setErrorMsg('請輸入成品架系統帳號（或工號）與密碼');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginApi(companyPin.trim(), username.trim(), password);
      onLoginSuccess(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('登入失敗，請稍後再試');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-slate-950 px-4 py-8 text-slate-900">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex items-center justify-between text-slate-300">
          <div className="flex items-center gap-2 text-xs">
            {apiUrl ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span className="max-w-[220px] truncate text-slate-400">{apiUrl}</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300">尚未設定伺服器網址</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 active:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
            連線設定
          </button>
        </div>

        <div className="overflow-hidden rounded-3xl bg-white shadow-2xl">
          <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 px-6 py-7 text-white">
            <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
              <Camera className="h-6 w-6 text-sky-300" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">成品架外借照片上傳</h1>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              雙重門禁保護：公司通行 PIN 碼 ＋ 成品架系統個人帳密
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            <div>
              <label htmlFor="login-company-pin" className="mb-1.5 block text-sm font-semibold text-slate-700">
                公司通行 PIN 碼
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-600" />
                <input
                  id="login-company-pin"
                  type={showPin ? 'text' : 'password'}
                  autoComplete="off"
                  autoCapitalize="none"
                  value={companyPin}
                  onChange={(e) => setCompanyPin(e.target.value)}
                  placeholder="請輸入公司內部通行 PIN 碼"
                  className="h-12 w-full rounded-xl border border-blue-200 bg-blue-50/40 pl-10 pr-12 text-base text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  aria-label={showPin ? '隱藏 PIN 碼' : '顯示 PIN 碼'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:text-slate-600"
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="login-username" className="mb-1.5 block text-sm font-semibold text-slate-700">
                成品架系統帳號或工號
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="請輸入系統帳號或員工工號"
                  className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-4 text-base text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-slate-700">
                密碼
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="請輸入系統密碼"
                  className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-12 text-base text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? '隱藏密碼' : '顯示密碼'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 text-base font-bold text-white shadow-md shadow-blue-700/20 transition active:scale-[0.99] active:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              {submitting ? '雙重驗證中...' : '驗證並登入系統'}
            </button>
          </form>
        </div>
      </div>

      <p className="mt-6 text-center text-xs text-slate-500">
        所有資料皆存於公司本機系統，連續輸錯 5 次將自動鎖定 15 分鐘
      </p>
    </div>
  );
}
