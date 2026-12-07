import { useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  MapPin,
  Package,
  Truck,
} from 'lucide-react';
import type { LoanDetail } from '../types';

interface LoanDetailCardProps {
  detail: LoanDetail | null;
  loading: boolean;
}

const INITIAL_VISIBLE_RACKS = 12;

export function LoanDetailCard({ detail, loading }: LoanDetailCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (loading) {
    return (
      <section className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500 shadow-sm">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        正在載入外借單詳細資料...
      </section>
    );
  }

  if (!detail) {
    return null;
  }

  const racks = detail.racks;
  const hasMoreRacks = racks.length > INITIAL_VISIBLE_RACKS;
  const visibleRacks = expanded ? racks : racks.slice(0, INITIAL_VISIBLE_RACKS);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 標題列 */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-500 text-xs font-bold text-slate-950">
            2
          </span>
          <div>
            <p className="text-[11px] text-slate-400">外借單號</p>
            <p className="font-mono text-base font-bold tracking-wide">{detail.fullDocNo}</p>
          </div>
        </div>
        <div className="text-right">
          <span className="inline-block rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-sky-200">
            {detail.status || '借出中'}
          </span>
          <p className="mt-0.5 text-[11px] text-slate-400">歸檔目錄：{detail.fullDocNo}</p>
        </div>
      </div>

      {/* 核心欄位網格 */}
      <div className="grid grid-cols-2 gap-3 p-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Calendar className="h-3.5 w-3.5 text-blue-600" />
            外借日期
          </div>
          <p className="mt-1 text-sm font-bold text-slate-900">{detail.lendDate || '—'}</p>
          {detail.expectedReturnDate ? (
            <p className="mt-0.5 text-[11px] text-slate-500">
              預計歸還：{detail.expectedReturnDate}
            </p>
          ) : null}
        </div>

        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Layers className="h-3.5 w-3.5 text-blue-600" />
            外借架數
          </div>
          <p className="mt-1 text-lg font-extrabold text-blue-700">
            {detail.rackCount} <span className="text-xs font-semibold text-slate-600">架</span>
          </p>
          {detail.staffKeeper ? (
            <p className="mt-0.5 text-[11px] text-slate-500">倉管：{detail.staffKeeper}</p>
          ) : null}
        </div>

        <div className="col-span-2 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-blue-600" />
            客戶
          </div>
          <p className="mt-1 text-sm font-bold text-slate-900">{detail.vendorName || '—'}</p>
          {detail.loanLocation ? (
            <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              外借地點：{detail.loanLocation}
            </p>
          ) : null}
        </div>

        <div className="col-span-2 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Truck className="h-3.5 w-3.5 text-blue-600" />
            司機
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-900">{detail.driverInfo || '—'}</span>
            {detail.driverPlate ? (
              <span className="rounded-md bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
                車牌 {detail.driverPlate}
              </span>
            ) : null}
          </div>
        </div>

        {/* 外借架號 */}
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Package className="h-3.5 w-3.5 text-blue-600" />
              外借架號（共 {racks.length} 筆編號）
            </div>
            {hasMoreRacks && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-blue-700"
              >
                {expanded ? (
                  <>
                    收合 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    展開全部 <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </div>

          {racks.length === 0 ? (
            <p className="text-xs text-slate-400">此單據未登錄明細架號</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {visibleRacks.map((rk, i) => (
                <span
                  key={`${rk.rackCode}-${i}`}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-xs font-semibold ${
                    rk.isReturned
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 line-through'
                      : 'border-slate-200 bg-slate-100 text-slate-800'
                  }`}
                >
                  {rk.rackCode}
                </span>
              ))}
              {!expanded && hasMoreRacks && (
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700"
                >
                  + 還有 {racks.length - INITIAL_VISIBLE_RACKS} 個架號
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
