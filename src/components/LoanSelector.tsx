import { useMemo } from 'react';
import { ChevronRight, Image as ImageIcon, Loader2, RefreshCw, Search } from 'lucide-react';
import type { LoanSummary } from '../types';

interface LoanSelectorProps {
  loans: LoanSummary[];
  selectedDocNo: string;
  searchQuery: string;
  statusFilter: 'active' | 'all';
  loading: boolean;
  onSearchChange: (q: string) => void;
  onStatusFilterChange: (status: 'active' | 'all') => void;
  onSelectLoan: (docNo: string) => void;
  onRefresh: () => void;
}

interface DropdownCustomerGroup {
  key: string;
  prefix: string;
  vendorName: string;
  items: LoanSummary[];
}

function statusBadgeClass(status: string): string {
  if (status === '借出中') return 'bg-amber-100 text-amber-800 border-amber-200';
  if (status === '部分歸還') return 'bg-sky-100 text-sky-800 border-sky-200';
  if (status === '逾期') return 'bg-rose-100 text-rose-800 border-rose-200';
  if (status === '已歸還') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function parseDocNoParts(loan: LoanSummary): { prefix: string; serialNum: number; docNo: string } {
  const docNo = (loan.fullDocNo || '').trim().toUpperCase();
  const match = /^([A-Z]+)(\d+)(.*)$/.exec(docNo);
  const prefix = (loan.releaseType || (match ? match[1] : docNo.slice(0, 1))).trim().toUpperCase();
  const rawSerial = (loan.serialNumber || (match ? match[2] : docNo.slice(1))).replace(/\D/g, '');
  const serialNum = rawSerial ? Number.parseInt(rawSerial, 10) : Number.MAX_SAFE_INTEGER;
  return { prefix, serialNum, docNo };
}

/** 依外借單號 A、B、C 開頭 ＋ 流水號排序 */
function compareByPrefixAndSerial(a: LoanSummary, b: LoanSummary): number {
  const pa = parseDocNoParts(a);
  const pb = parseDocNoParts(b);
  const prefixCmp = pa.prefix.localeCompare(pb.prefix, 'en');
  if (prefixCmp !== 0) return prefixCmp;
  if (pa.serialNum !== pb.serialNum) return pa.serialNum - pb.serialNum;
  return pa.docNo.localeCompare(pb.docNo, 'en', { numeric: true });
}

export function LoanSelector({
  loans,
  selectedDocNo,
  searchQuery,
  statusFilter,
  loading,
  onSearchChange,
  onStatusFilterChange,
  onSelectLoan,
  onRefresh,
}: LoanSelectorProps) {
  const isSearching = searchQuery.trim() !== '';

  // 下方卡片清單（含搜尋模式）：一律依「外借單號 A、B、C 開頭 ＋ 流水號」排序
  const listLoans = useMemo(() => {
    return [...loans].sort(compareByPrefixAndSerial);
  }, [loans]);

  // 下拉選單（未搜尋時）：依「外借單號 A、B、C 開頭 ＋ 同客戶排在一起 ＋ 同客戶的不同流水號」分組排序
  const dropdownGroups = useMemo<DropdownCustomerGroup[]>(() => {
    if (isSearching) return [];

    const groupMap = new Map<string, DropdownCustomerGroup>();
    for (const loan of loans) {
      const { prefix } = parseDocNoParts(loan);
      const vendorName = (loan.vendorName || '').trim() || '未填客戶';
      const key = `${prefix}::${vendorName}`;
      let group = groupMap.get(key);
      if (!group) {
        group = { key, prefix, vendorName, items: [] };
        groupMap.set(key, group);
      }
      group.items.push(loan);
    }

    const groups = Array.from(groupMap.values());
    for (const g of groups) {
      g.items.sort(compareByPrefixAndSerial);
    }

    groups.sort((a, b) => {
      const prefixCmp = a.prefix.localeCompare(b.prefix, 'en');
      if (prefixCmp !== 0) return prefixCmp;
      return a.vendorName.localeCompare(b.vendorName, 'zh-Hant-TW');
    });

    return groups;
  }, [loans, isSearching]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
            1
          </span>
          <h2 className="text-base font-bold text-slate-900">選擇外借單號</h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 active:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新整理
        </button>
      </div>

      {/* 狀態切換 + 關鍵字搜尋 */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onStatusFilterChange('active')}
            className={`rounded-lg py-2 transition ${
              statusFilter === 'active'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            借出中 / 部分歸還
          </button>
          <button
            type="button"
            onClick={() => onStatusFilterChange('all')}
            className={`rounded-lg py-2 transition ${
              statusFilter === 'all'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            全部外借單據
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜尋單號、客戶、司機、車牌、架號..."
            className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {/* 快速下拉選單 */}
        <div>
          <label htmlFor="loan-select" className="sr-only">
            快速選擇外借單號
          </label>
          <select
            id="loan-select"
            value={selectedDocNo}
            onChange={(e) => {
              if (e.target.value) onSelectLoan(e.target.value);
            }}
            className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">
              {loading
                ? '載入外借單號中...'
                : loans.length > 0
                  ? isSearching
                    ? `— 搜尋結果（共 ${listLoans.length} 筆｜依單號＋流水號）—`
                    : `— 從清單選擇外借單（共 ${loans.length} 筆｜依單號開頭＋同客戶＋流水號）—`
                  : '— 查無符合條件的外借單 —'}
            </option>

            {isSearching
              ? listLoans.map((item) => (
                  <option key={item.fullDocNo} value={item.fullDocNo}>
                    {item.fullDocNo}｜{item.vendorName || '未填客戶'}｜{item.lendDate}（{item.rackCount}架 / 已傳{item.photoCount}張）
                  </option>
                ))
              : dropdownGroups.map((group) => (
                  <optgroup
                    key={group.key}
                    label={`${group.prefix} 開頭｜${group.vendorName}（${group.items.length} 筆）`}
                  >
                    {group.items.map((item) => (
                      <option key={item.fullDocNo} value={item.fullDocNo}>
                        {item.fullDocNo}｜{item.vendorName || '未填客戶'}｜{item.lendDate}（{item.rackCount}架 / 已傳{item.photoCount}張）
                      </option>
                    ))}
                  </optgroup>
                ))}
          </select>
        </div>
      </div>

      {/* 卡片式快選清單（依外借單號 A/B/C 開頭＋流水號排序） */}
      <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-0.5">
        {loading && listLoans.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            正在從成品架系統載入外借單...
          </div>
        ) : listLoans.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
            查無符合條件的外借單號，請嘗試切換「全部外借單據」或修改關鍵字。
          </div>
        ) : (
          listLoans.map((loan) => {
            const isSelected = loan.fullDocNo === selectedDocNo;
            return (
              <button
                key={loan.fullDocNo}
                type="button"
                onClick={() => onSelectLoan(loan.fullDocNo)}
                className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/15'
                    : 'border-slate-200 bg-slate-50/50 active:bg-slate-100'
                }`}
              >
                <div className="min-w-0 flex-1 pr-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {loan.fullDocNo}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(
                        loan.status
                      )}`}
                    >
                      {loan.status || '未知'}
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      <ImageIcon className="h-3 w-3" />
                      {loan.photoCount} 張
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800">
                    {loan.vendorName || '未填客戶'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {loan.lendDate} · 司機：{loan.driverInfo || '—'} · 共 {loan.rackCount} 架
                  </p>
                </div>
                <ChevronRight
                  className={`h-5 w-5 shrink-0 ${isSelected ? 'text-blue-700' : 'text-slate-400'}`}
                />
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
