import { useCallback, useEffect, useState } from 'react';
import { Camera, Loader2, LogOut, Settings } from 'lucide-react';
import {
  ApiError,
  fetchLoanDetailApi,
  fetchLoansApi,
  fetchMeApi,
  getApiBaseUrl,
  getAuthToken,
  logoutApi,
} from './api/client';
import { ApiSettingsDialog } from './components/ApiSettingsDialog';
import { LoanDetailCard } from './components/LoanDetailCard';
import { LoanSelector } from './components/LoanSelector';
import { LoginView } from './components/LoginView';
import { PhotoUploader } from './components/PhotoUploader';
import { UploadedGallery } from './components/UploadedGallery';
import type { LoanDetail, LoanSummary, UserProfile } from './types';

export default function App() {
  const [apiUrl, setApiUrl] = useState<string>(() => getApiBaseUrl());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [loans, setLoans] = useState<LoanSummary[]>([]);
  const [loansLoading, setLoansLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all'>('active');

  const [selectedDocNo, setSelectedDocNo] = useState('');
  const [loanDetail, setLoanDetail] = useState<LoanDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailRefreshing, setDetailRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [clearAlertsSignal, setClearAlertsSignal] = useState(0);

  const handleAuthExpired = useCallback(() => {
    setUser(null);
    setSelectedDocNo('');
    setLoanDetail(null);
    setLoans([]);
  }, []);

  // 啟動時檢查既有 Token 是否仍有效
  useEffect(() => {
    let active = true;
    async function verifySavedSession() {
      const token = getAuthToken();
      if (!token || !apiUrl) {
        if (active) setCheckingAuth(false);
        return;
      }
      try {
        const profile = await fetchMeApi();
        if (active) setUser(profile);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setCheckingAuth(false);
      }
    }
    verifySavedSession();
    return () => {
      active = false;
    };
  }, [apiUrl]);

  // 載入外借單清單（搜尋 debounce 280ms）
  const loadLoans = useCallback(
    async (q: string, status: 'active' | 'all') => {
      if (!user) return;
      setLoansLoading(true);
      setBannerError('');
      try {
        const list = await fetchLoansApi({ q, status, limit: 1000 });
        setLoans(list);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleAuthExpired();
          return;
        }
        setBannerError(err instanceof Error ? err.message : '載入外借單失敗');
      } finally {
        setLoansLoading(false);
      }
    },
    [user, handleAuthExpired]
  );

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      loadLoans(searchQuery, statusFilter);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [user, searchQuery, statusFilter, loadLoans]);

  // 載入選定外借單詳細資料（silent=true 時保留現有區塊與操作提示，僅靜默更新照片與明細）
  const loadLoanDetail = useCallback(
    async (docNo: string, options: { silent?: boolean } = {}) => {
      if (!docNo || !user) return;
      const silent = Boolean(options.silent);
      if (silent) {
        setDetailRefreshing(true);
      } else {
        setDetailLoading(true);
      }
      setBannerError('');
      try {
        const detail = await fetchLoanDetailApi(docNo);
        setLoanDetail(detail);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleAuthExpired();
          return;
        }
        setBannerError(err instanceof Error ? err.message : '載入外借單詳細資料失敗');
      } finally {
        if (silent) {
          setDetailRefreshing(false);
        } else {
          setDetailLoading(false);
        }
      }
    },
    [user, handleAuthExpired]
  );

  const handleSelectLoan = (docNo: string) => {
    setSelectedDocNo(docNo);
    loadLoanDetail(docNo);
  };

  const handlePhotoUploaded = useCallback(async () => {
    await Promise.all([
      selectedDocNo ? loadLoanDetail(selectedDocNo, { silent: true }) : Promise.resolve(),
      loadLoans(searchQuery, statusFilter),
    ]);
  }, [selectedDocNo, loadLoanDetail, loadLoans, searchQuery, statusFilter]);

  // 手動按「重新整理」時，同步刷新資料並清除第 3 步上傳結果黃框 / 紅框等警示訊息
  const handleManualRefreshAll = useCallback(async () => {
    setClearAlertsSignal((n) => n + 1);
    setBannerError('');
    await Promise.all([
      selectedDocNo ? loadLoanDetail(selectedDocNo, { silent: true }) : Promise.resolve(),
      loadLoans(searchQuery, statusFilter),
    ]);
  }, [selectedDocNo, loadLoanDetail, loadLoans, searchQuery, statusFilter]);

  const handleLogout = async () => {
    await logoutApi();
    handleAuthExpired();
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
        <p className="text-sm">正在檢查登入狀態...</p>
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <LoginView
          apiUrl={apiUrl}
          onOpenSettings={() => setSettingsOpen(true)}
          onLoginSuccess={(profile) => {
            setUser(profile);
            setBannerError('');
          }}
        />
      ) : (
        <div className="min-h-dvh bg-slate-100 pb-10">
          {/* 頂部導覽列 */}
          <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 text-white backdrop-blur">
            <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600/25 ring-1 ring-blue-400/30">
                  <Camera className="h-5 w-5 text-sky-300" />
                </div>
                <div>
                  <h1 className="text-sm font-bold leading-tight">
                    成品架外借照片上傳{' '}
                    <span className="font-mono text-[10px] font-normal text-sky-300/80">
                      v1216.3
                    </span>
                  </h1>
                  <p className="text-[11px] text-slate-300">
                    {user.name}
                    {user.empNo ? ` (${user.empNo})` : ''}
                    {user.department ? ` · ${user.department}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="連線設定"
                  className="rounded-lg p-2 text-slate-300 active:bg-slate-800"
                >
                  <Settings className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 active:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  登出
                </button>
              </div>
            </div>
          </header>

          {/* 主操作流程 */}
          <main className="mx-auto max-w-xl space-y-4 px-4 pt-4">
            {bannerError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
              >
                {bannerError}
              </div>
            )}

            <LoanSelector
              loans={loans}
              selectedDocNo={selectedDocNo}
              searchQuery={searchQuery}
              statusFilter={statusFilter}
              loading={loansLoading}
              onSearchChange={setSearchQuery}
              onStatusFilterChange={setStatusFilter}
              onSelectLoan={handleSelectLoan}
              onRefresh={() => loadLoans(searchQuery, statusFilter)}
            />

            {(detailLoading || loanDetail) && (
              <LoanDetailCard detail={loanDetail} loading={detailLoading} />
            )}

            {loanDetail && !detailLoading && (
              <>
                <PhotoUploader
                  loanNo={loanDetail.fullDocNo}
                  expectedRacks={loanDetail.rackCodes}
                  clearAlertsSignal={clearAlertsSignal}
                  refreshing={detailRefreshing}
                  onRefresh={handleManualRefreshAll}
                  onUploaded={handlePhotoUploaded}
                  onAuthExpired={handleAuthExpired}
                />

                <UploadedGallery
                  loanNo={loanDetail.fullDocNo}
                  expectedRacks={loanDetail.rackCodes}
                  photos={loanDetail.photos}
                  refreshing={detailRefreshing}
                  onRefresh={handleManualRefreshAll}
                  onPhotosDeleted={handlePhotoUploaded}
                  onAuthExpired={handleAuthExpired}
                />
              </>
            )}
          </main>
        </div>
      )}

      <ApiSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(newUrl) => {
          setApiUrl(newUrl);
          setBannerError('');
        }}
      />
    </>
  );
}
