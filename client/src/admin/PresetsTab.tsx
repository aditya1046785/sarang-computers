import { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Globe,
  GlobeLock,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatMoney } from '../api';
import type { MasterLayout, Preset } from '../types';
import PresetModal from './PresetModal';
import QuickPrintModal from './QuickPrintModal';

export default function PresetsTab({
  presets,
  layouts,
  onRefresh,
  notify,
  goToLayouts,
}: {
  presets: Preset[];
  layouts: MasterLayout[];
  onRefresh: () => void;
  notify: (msg: string, tone?: 'info' | 'error') => void;
  goToLayouts: () => void;
}) {
  const [search, setSearch] = useState('');
  const [quickPrintPreset, setQuickPrintPreset] = useState<Preset | null>(null);
  const [editingPreset, setEditingPreset] = useState<Preset | null>(null);
  const [creating, setCreating] = useState(false);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [excelPresetId, setExcelPresetId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter(
      (p) => p.name.toLowerCase().includes(q) || p.layout_name.toLowerCase().includes(q)
    );
  }, [presets, search]);

  async function toggleOnline(preset: Preset) {
    try {
      await apiFetch(`/api/admin/presets/${preset.id}/online`, {
        method: 'PATCH',
        body: JSON.stringify({ is_online: !preset.is_online }),
      });
      notify(
        !preset.is_online
          ? `"${preset.name}" is now live on Student QR`
          : `"${preset.name}" set to offline only`
      );
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Toggle failed', 'error');
    }
  }

  async function deletePreset(preset: Preset) {
    if (!window.confirm(`Delete preset "${preset.name}"?`)) return;
    try {
      await apiFetch(`/api/admin/presets/${preset.id}`, { method: 'DELETE' });
      notify(`Deleted "${preset.name}"`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete preset', 'error');
    }
  }

  function triggerExcelImport(presetId: number) {
    setExcelPresetId(presetId);
    excelInputRef.current?.click();
  }

  async function handleExcelFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !excelPresetId) return;

    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch<{ imported_count: number; token_code: string }>(
        `/api/admin/presets/${excelPresetId}/import-excel`,
        { method: 'POST', body: fd }
      );
      notify(`Imported ${res.imported_count} rows into Batch Queue (${res.token_code})`);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Excel import failed', 'error');
    } finally {
      setExcelPresetId(null);
    }
  }

  return (
    <div className="space-y-4">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => void handleExcelFile(e)}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved presets..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <button
          onClick={() => {
            if (layouts.length === 0) {
              notify('Upload a Master .docx Layout first', 'error');
              goToLayouts();
              return;
            }
            setCreating(true);
          }}
          className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-xs"
        >
          <Plus className="w-4 h-4" /> New Preset
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
          <p className="font-semibold text-slate-800">No saved presets yet</p>
          <p className="text-sm text-slate-500 mt-1">
            {layouts.length === 0
              ? 'Start by uploading a Master .docx Layout in Tab 4.'
              : 'Create a preset to pre-fill subject, faculty, and code for 1-click printing.'}
          </p>
          <button
            onClick={() => (layouts.length === 0 ? goToLayouts() : setCreating(true))}
            className="mt-4 bg-indigo-600 text-white text-sm font-semibold px-4 py-2 rounded-xl"
          >
            {layouts.length === 0 ? 'Upload Master Layout' : 'Create First Preset'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((preset) => (
            <div
              key={preset.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-4 hover:border-slate-300 transition"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 truncate">{preset.name}</h3>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{preset.layout_name}</p>
                  </div>
                  <button
                    onClick={() => void toggleOnline(preset)}
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                      preset.is_online
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                    title="Toggle visibility on Student QR page"
                  >
                    {preset.is_online ? <Globe className="w-3 h-3" /> : <GlobeLock className="w-3 h-3" />}
                    {preset.is_online ? 'Online' : 'Offline'}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold">
                    {formatMoney(preset.price_per_page)}/pg
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                    {preset.open_fields.length} open field{preset.open_fields.length === 1 ? '' : 's'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                    {preset.page_range === 'all' ? 'All pages' : 'Page 1'} ×{preset.copies}
                  </span>
                  {preset.queued_count > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-semibold">
                      {preset.queued_count} queued
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  onClick={() => setQuickPrintPreset(preset)}
                  className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2 px-3 rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" /> Quick Print
                </button>
                <button
                  onClick={() => triggerExcelImport(preset.id)}
                  className="flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                  title="Bulk import from Excel/CSV"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Excel
                </button>
                <button
                  onClick={() => setEditingPreset(preset)}
                  className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                  title="Edit preset"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => void deletePreset(preset)}
                  className="p-2 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-500"
                  title="Delete preset"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {quickPrintPreset && (
        <QuickPrintModal
          preset={quickPrintPreset}
          onSuccess={(msg) => {
            notify(msg);
            onRefresh();
          }}
          onClose={() => setQuickPrintPreset(null)}
        />
      )}

      {(creating || editingPreset) && (
        <PresetModal
          layouts={layouts}
          preset={editingPreset}
          onSaved={() => {
            notify(editingPreset ? 'Preset updated' : 'Preset created');
            onRefresh();
          }}
          onClose={() => {
            setCreating(false);
            setEditingPreset(null);
          }}
        />
      )}
    </div>
  );
}
