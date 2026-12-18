import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Pencil,
  Printer,
  Save,
  X,
} from 'lucide-react';
import { apiFetch, formatMoney, formatTime } from '../api';
import type { IncomingJob, IncomingToken } from '../types';

export default function IncomingTab({
  tokens,
  onRefresh,
  notify,
}: {
  tokens: IncomingToken[];
  onRefresh: () => void;
  notify: (msg: string, tone?: 'info' | 'error') => void;
}) {
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [busyTokenId, setBusyTokenId] = useState<number | null>(null);

  async function takeAction(token: IncomingToken, action: 'paid' | 'pay_later' | 'print_now' | 'reject') {
    setBusyTokenId(token.id);
    try {
      await apiFetch(`/api/admin/tokens/${token.id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const label =
        action === 'paid'
          ? 'Approved (Paid)'
          : action === 'pay_later'
            ? 'Approved (Pay Later)'
            : action === 'print_now'
              ? 'Printing now!'
              : 'Rejected';
      notify(`${token.token_code}: ${label}`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusyTokenId(null);
    }
  }

  function startEdit(job: IncomingJob) {
    setEditingJobId(job.id);
    setEditValues({ ...job.student_values });
  }

  async function saveEdit(jobId: number) {
    try {
      await apiFetch(`/api/admin/jobs/${jobId}`, {
        method: 'PUT',
        body: JSON.stringify({ values: editValues }),
      });
      setEditingJobId(null);
      notify('Job details updated');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update job', 'error');
    }
  }

  if (tokens.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
        <Clock className="w-10 h-10 text-slate-300 mx-auto mb-2" />
        <p className="font-semibold text-slate-800">No incoming QR orders</p>
        <p className="text-sm text-slate-500 mt-1">
          When students scan the wall QR and submit, their tokens appear here live with a chime.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tokens.map((token) => (
        <div
          key={token.id}
          className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden"
        >
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-lg font-black tracking-tight text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-0.5 rounded-lg">
                {token.token_code}
              </span>
              <div className="text-xs text-slate-600">
                <div className="font-semibold text-slate-800">
                  {token.jobs.length} item{token.jobs.length === 1 ? '' : 's'} • {formatMoney(token.total_amount)}
                </div>
                <div>Submitted at {formatTime(token.created_at)}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                disabled={busyTokenId === token.id}
                onClick={() => void takeAction(token, 'paid')}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" /> Paid
              </button>
              <button
                disabled={busyTokenId === token.id}
                onClick={() => void takeAction(token, 'pay_later')}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" /> Pay Later
              </button>
              <button
                disabled={busyTokenId === token.id}
                onClick={() => void takeAction(token, 'print_now')}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" /> Print Now
              </button>
              <button
                disabled={busyTokenId === token.id}
                onClick={() => void takeAction(token, 'reject')}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {token.jobs.map((job) => (
              <div key={job.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-slate-900">{job.preset_name}</span>
                    {job.is_duplicate && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                        <AlertTriangle className="w-3 h-3" /> Duplicate ({job.primary_identifier})
                      </span>
                    )}
                  </div>

                  {editingJobId === job.id ? (
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {job.open_fields.map((f) => (
                        <div key={f.key}>
                          <label className="text-[11px] font-semibold text-slate-500">{f.label}</label>
                          <input
                            type="text"
                            value={editValues[f.key] || ''}
                            onChange={(e) => setEditValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      {Object.entries(job.student_values).map(([k, v]) => (
                        <span key={k}>
                          <span className="text-slate-400">{k}:</span>{' '}
                          <span className="font-medium text-slate-800">{v || '—'}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {editingJobId === job.id ? (
                    <>
                      <button
                        onClick={() => void saveEdit(job.id)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                      >
                        <Save className="w-3 h-3" /> Save
                      </button>
                      <button
                        onClick={() => setEditingJobId(null)}
                        className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => startEdit(job)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-medium"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
