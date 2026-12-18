import { useRef, useState } from 'react';
import { FileText, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { apiFetch, formatTime } from '../api';
import type { MasterLayout } from '../types';

export default function LayoutsTab({
  layouts,
  onRefresh,
  notify,
}: {
  layouts: MasterLayout[];
  onRefresh: () => void;
  notify: (msg: string, tone?: 'info' | 'error') => void;
}) {
  const [name, setName] = useState('');
  const [uploading, setUploading] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<number | null>(null);

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (name.trim()) fd.append('name', name.trim());
      const res = await apiFetch<{ layout: MasterLayout }>('/api/admin/layouts', {
        method: 'POST',
        body: fd,
      });
      setName('');
      notify(`Uploaded "${res.layout.name}" (${res.layout.detected_fields.length} tags detected)`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleReplaceFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !replaceTargetId) return;

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      await apiFetch(`/api/admin/layouts/${replaceTargetId}/replace`, {
        method: 'PUT',
        body: fd,
      });
      notify('Replaced Master Layout file');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Replace failed', 'error');
    } finally {
      setUploading(false);
      setReplaceTargetId(null);
    }
  }

  async function handleDelete(layout: MasterLayout) {
    if (!window.confirm(`Delete Master Layout "${layout.name}"?`)) return;
    try {
      await apiFetch(`/api/admin/layouts/${layout.id}`, { method: 'DELETE' });
      notify(`Deleted "${layout.name}"`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete layout', 'error');
    }
  }

  return (
    <div className="space-y-4">
      <input
        ref={uploadRef}
        type="file"
        accept=".docx"
        onChange={(e) => void handleUploadFile(e)}
        className="hidden"
      />
      <input
        ref={replaceRef}
        type="file"
        accept=".docx"
        onChange={(e) => void handleReplaceFile(e)}
        className="hidden"
      />

      {/* Upload bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Optional layout name (e.g. AKTU Lab Cover)"
          className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          disabled={uploading}
          onClick={() => uploadRef.current?.click()}
          className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          Upload .docx Layout
        </button>
      </div>

      <p className="text-xs text-slate-500 px-1">
        Put placeholders like <code className="bg-slate-200 px-1 rounded">{'{name}'}</code>,{' '}
        <code className="bg-slate-200 px-1 rounded">{'{roll}'}</code>,{' '}
        <code className="bg-slate-200 px-1 rounded">{'{subject_code}'}</code> inside your Word file. PrintFlow auto-detects them on upload.
      </p>

      {layouts.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
          <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="font-semibold text-slate-800">No Master Layouts uploaded yet</p>
          <p className="text-sm text-slate-500 mt-1">Upload a base .docx file once and reuse it across unlimited presets.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {layouts.map((layout) => (
            <div key={layout.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 truncate">{layout.name}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {layout.preset_count} preset{layout.preset_count === 1 ? '' : 's'} • Added {formatTime(layout.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => {
                      setReplaceTargetId(layout.id);
                      replaceRef.current?.click();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    title="Replace .docx file"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Replace
                  </button>
                  <button
                    onClick={() => void handleDelete(layout)}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-500"
                    title="Delete layout"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {layout.detected_fields.length === 0 ? (
                  <span className="text-xs text-amber-600">No tags detected</span>
                ) : (
                  layout.detected_fields.map((tag) => (
                    <span
                      key={tag}
                      className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100"
                    >
                      {`{${tag}}`}
                    </span>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
