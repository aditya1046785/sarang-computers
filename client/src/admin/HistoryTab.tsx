import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatMoney, formatTime } from '../api';
import type { HistoryItem, HistorySummary } from '../types';

type FilterPill = 'all' | 'printed' | 'paid_not_printed' | 'pay_later' | 'cancelled' | 'failed';

const FILTER_OPTIONS: Array<{ id: FilterPill; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'printed', label: 'Printed' },
  { id: 'paid_not_printed', label: 'Paid - Not Printed' },
  { id: 'pay_later', label: 'Pay Later' },
  { id: 'cancelled', label: 'Rejected' },
  { id: 'failed', label: 'Failed' },
];

export default function HistoryTab({
  refreshTick,
  onQueueChanged,
  notify,
}: {
  refreshTick: number;
  onQueueChanged: () => void;
  notify: (msg: string, tone?: 'info' | 'error') => void;
}) {
  const [filter, setFilter] = useState<FilterPill>('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [summary, setSummary] = useState<HistorySummary>({
    today_cash: 0,
    today_udhaar: 0,
    today_printed_count: 0,
    today_jobs_count: 0,
    total_pending_udhaar: 0,
  });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  function buildQueryParams() {
    const params = new URLSearchParams();
    if (filter === 'pay_later') {
      params.set('payment', 'pay_later');
    } else if (filter !== 'all') {
      params.set('status', filter);
    }
    if (search.trim()) params.set('q', search.trim());
    return params;
  }

  async function loadHistory() {
    setLoading(true);
    try {
      const params = buildQueryParams();
      const res = await apiFetch<{
        items: HistoryItem[];
        total: number;
        summary: HistorySummary;
      }>(`/api/admin/history?${params.toString()}`);
      setItems(res.items);
      setTotal(res.total);
      setSummary(res.summary);
      setSelectedIds(new Set());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load history', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHistory();
  }, [filter, refreshTick]);

  async function markPaid(tokenId: number, tokenCode: string) {
    try {
      await apiFetch(`/api/admin/tokens/${tokenId}/mark-paid`, { method: 'PATCH' });
      notify(`Marked ${tokenCode} as Paid`);
      void loadHistory();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to mark paid', 'error');
    }
  }

  async function reprintJob(jobId: number) {
    try {
      await apiFetch(`/api/admin/jobs/${jobId}/reprint`, { method: 'POST' });
      notify(`Reprinting job #${jobId}...`);
      onQueueChanged();
      void loadHistory();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reprint failed', 'error');
    }
  }

  async function deleteSelected() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!window.confirm(`Delete ${ids.length} selected history record(s)?`)) return;
    try {
      await apiFetch('/api/admin/history', {
        method: 'DELETE',
        body: JSON.stringify({ ids }),
      });
      notify(`Deleted ${ids.length} record(s)`);
      void loadHistory();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  }

  function exportExcel() {
    const params = buildQueryParams();
    window.location.href = `/api/admin/history/export?${params.toString()}`;
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  }

  return (
    <div className="space-y-4">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Today's Cash</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{formatMoney(summary.today_cash)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Today's Udhaar</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{formatMoney(summary.today_udhaar)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">All Pending Udhaar</div>
          <div className="text-2xl font-black text-rose-600 mt-1">{formatMoney(summary.total_pending_udhaar)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Printed Today</div>
          <div className="text-2xl font-black text-indigo-700 mt-1">
            {summary.today_printed_count}{' '}
            <span className="text-xs font-medium text-slate-400">/ {summary.today_jobs_count}</span>
          </div>
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setFilter(opt.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                filter === opt.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadHistory();
              }}
              placeholder="Search token, roll, name..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-52 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            onClick={exportExcel}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
          </button>
          {selectedIds.size > 0 && (
            <button
              onClick={() => void deleteSelected()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600 mx-auto" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No records match the current filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 w-8">
                    <input
                      type="checkbox"
                      checked={selectedIds.size === items.length && items.length > 0}
                      onChange={toggleAll}
                      className="accent-indigo-600"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-semibold">Token</th>
                  <th className="py-2.5 px-3 font-semibold">Category</th>
                  <th className="py-2.5 px-3 font-semibold">Student Details</th>
                  <th className="py-2.5 px-3 font-semibold">Payment</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold">Time</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(item.id)}
                        onChange={() => toggleOne(item.id)}
                        className="accent-indigo-600"
                      />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{item.token_code}</div>
                      <div className="text-[10px] uppercase text-slate-400">{item.source}</div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800">
                      {item.preset_name}
                      <div className="text-[11px] text-slate-400">{formatMoney(item.price_per_page)}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-xs truncate text-slate-600">
                      {Object.values(item.student_values).filter(Boolean).join(' • ') || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.payment_status === 'paid'
                            ? 'bg-emerald-100 text-emerald-700'
                            : item.payment_status === 'pay_later'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.payment_status === 'pay_later' ? 'Pay Later' : item.payment_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                          item.print_status === 'printed'
                            ? 'bg-indigo-100 text-indigo-700'
                            : item.print_status === 'failed'
                              ? 'bg-rose-100 text-rose-700'
                              : item.print_status === 'cancelled'
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {item.print_status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">
                      {formatTime(item.printed_at || item.created_at)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {item.payment_status === 'pay_later' && (
                          <button
                            onClick={() => void markPaid(item.token_id, item.token_code)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Mark Paid
                          </button>
                        )}
                        <button
                          onClick={() => void reprintJob(item.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold"
                        >
                          <RotateCcw className="w-3 h-3" /> Reprint
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 py-2.5 border-t border-slate-100 text-xs text-slate-500 bg-slate-50 flex justify-between">
          <span>Showing {items.length} of {total} record(s)</span>
        </div>
      </div>
    </div>
  );
}
