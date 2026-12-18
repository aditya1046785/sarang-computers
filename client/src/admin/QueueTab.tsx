import { useState } from 'react';
import {
  AlertCircle,
  FlaskConical,
  Layers,
  Pencil,
  Play,
  Printer,
  Save,
  Square,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { EngineState, QueueGroup, QueueJob } from '../types';

export default function QueueTab({
  groups,
  engine,
  onRefresh,
  notify,
}: {
  groups: QueueGroup[];
  engine: EngineState;
  onRefresh: () => void;
  notify: (msg: string, tone?: 'info' | 'error') => void;
}) {
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>({});

  async function startBatch(presetId: number, testFirst: boolean) {
    try {
      await apiFetch(`/api/admin/print-queue/batch/${presetId}${testFirst ? '?testFirst=true' : ''}`, {
        method: 'POST',
      });
      notify(testFirst ? 'Printing 1st test page...' : 'Batch print started!');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Batch failed', 'error');
    }
  }

  async function stopBatch() {
    try {
      await apiFetch('/api/admin/print-queue/stop-batch', { method: 'POST' });
      notify('Batch printing stopped');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not stop batch', 'error');
    }
  }

  async function printSingle(jobId: number) {
    try {
      await apiFetch(`/api/admin/print-queue/job/${jobId}/print`, { method: 'POST' });
      notify(`Job #${jobId} sent to printer`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not print job', 'error');
    }
  }

  async function removeJob(jobId: number) {
    try {
      await apiFetch(`/api/admin/jobs/${jobId}`, { method: 'DELETE' });
      notify(`Removed job #${jobId} from queue`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove job', 'error');
    }
  }

  function startEdit(job: QueueJob) {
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
      notify('Updated job values');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  }

  if (groups.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
        <Layers className="w-10 h-10 text-slate-300 mx-auto mb-2" />
        <p className="font-semibold text-slate-800">Print queue is empty</p>
        <p className="text-sm text-slate-500 mt-1">
          Approved QR orders, batch Quick Print jobs, and Excel imports appear here grouped by category.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const isActiveBatch = engine.activeBatchPresetId === group.preset_id;
        return (
          <div key={group.preset_id} className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <span>{group.preset_name}</span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                    {group.jobs.length} job{group.jobs.length === 1 ? '' : 's'}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Printer: {group.printer_name || 'Default'} • {group.page_range === 'all' ? 'All pages' : 'Page 1'} ×{group.copies}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void startBatch(group.preset_id, true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-amber-600" /> Test Print 1st
                </button>
                {isActiveBatch ? (
                  <button
                    onClick={() => void stopBatch()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white"
                  >
                    <Square className="w-3.5 h-3.5" /> Stop Batch
                  </button>
                ) : (
                  <button
                    onClick={() => void startBatch(group.preset_id, false)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    <Play className="w-3.5 h-3.5" /> Batch Print All
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/70 text-slate-500 uppercase tracking-wider text-[11px] border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-4 font-semibold">Token</th>
                    <th className="py-2 px-4 font-semibold">Details</th>
                    <th className="py-2 px-4 font-semibold">Status</th>
                    <th className="py-2 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {group.jobs.map((job) => {
                    const busy = job.print_status === 'converting' || job.print_status === 'printing';
                    return (
                      <tr key={job.id} className={job.print_status === 'failed' ? 'bg-rose-50/40' : ''}>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-bold text-slate-900">{job.token_code}</div>
                          <div className="text-[11px] text-slate-400 uppercase">{job.source}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          {editingJobId === job.id ? (
                            <div className="flex flex-wrap gap-2">
                              {group.open_fields.map((f) => (
                                <input
                                  key={f.key}
                                  type="text"
                                  value={editValues[f.key] || ''}
                                  placeholder={f.label}
                                  onChange={(e) => setEditValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                                  className="px-2 py-1 rounded border border-indigo-300 text-xs w-40"
                                />
                              ))}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-700">
                              {Object.entries(job.student_values).map(([k, v]) => (
                                <span key={k}>
                                  <span className="text-slate-400">{k}:</span>{' '}
                                  <span className="font-medium">{v || '—'}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          {job.error_message && (
                            <div className="mt-1 flex items-center gap-1 text-rose-600 text-[11px]">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>{job.error_message}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                              job.print_status === 'failed'
                                ? 'bg-rose-100 text-rose-700'
                                : busy
                                  ? 'bg-indigo-100 text-indigo-700 animate-pulse'
                                  : job.priority >= 100
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {job.print_status}
                            {job.priority >= 100 && job.print_status === 'queued' ? ' (urgent)' : ''}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            {editingJobId === job.id ? (
                              <>
                                <button
                                  onClick={() => void saveEdit(job.id)}
                                  className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold"
                                >
                                  <Save className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={() => setEditingJobId(null)}
                                  className="px-2 py-1 rounded bg-slate-100 text-slate-600 font-semibold"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  disabled={busy}
                                  onClick={() => void printSingle(job.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold disabled:opacity-40"
                                >
                                  <Printer className="w-3 h-3" /> Print
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => startEdit(job)}
                                  className="p-1.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-40"
                                  title="Edit"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  disabled={busy}
                                  onClick={() => void removeJob(job.id)}
                                  className="p-1.5 rounded hover:bg-rose-50 text-rose-500 disabled:opacity-40"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
