import { useEffect, useState } from 'react';
import { Loader2, Save, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { FieldFormat, MasterLayout, OpenFieldDef, Preset, PrinterInfo } from '../types';

interface FieldConfigRow {
  key: string;
  mode: 'fixed' | 'open';
  fixedValue: string;
  label: string;
  format: FieldFormat;
  maxLen: number;
  required: boolean;
}

export default function PresetModal({
  layouts,
  preset,
  onSaved,
  onClose,
}: {
  layouts: MasterLayout[];
  preset: Preset | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(preset?.name || '');
  const [layoutId, setLayoutId] = useState<number>(preset?.layout_id || layouts[0]?.id || 0);
  const [pricePerPage, setPricePerPage] = useState(String(preset?.price_per_page ?? 10));
  const [printerName, setPrinterName] = useState(preset?.printer_name || '');
  const [pageRange, setPageRange] = useState(preset?.page_range || '1');
  const [copies, setCopies] = useState(String(preset?.copies ?? 1));
  const [isOnline, setIsOnline] = useState(preset?.is_online ?? false);
  const [rows, setRows] = useState<FieldConfigRow[]>([]);
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ printers: PrinterInfo[] }>('/api/admin/printers')
      .then((res) => setPrinters(res.printers))
      .catch(() => setPrinters([]));
  }, []);

  // Build field rows whenever selected layout changes
  useEffect(() => {
    const layout = layouts.find((l) => l.id === layoutId);
    if (!layout) {
      setRows([]);
      return;
    }

    const existingOpenMap = new Map<string, OpenFieldDef>();
    if (preset && preset.layout_id === layoutId) {
      for (const f of preset.open_fields) existingOpenMap.set(f.key, f);
    }

    const built: FieldConfigRow[] = layout.detected_fields.map((key) => {
      const openDef = existingOpenMap.get(key);
      if (openDef) {
        return {
          key,
          mode: 'open',
          fixedValue: '',
          label: openDef.label,
          format: openDef.format,
          maxLen: openDef.maxLen,
          required: openDef.required,
        };
      }
      const fixedVal =
        preset && preset.layout_id === layoutId ? preset.fixed_values[key] ?? '' : '';
      const hasFixed = preset && preset.layout_id === layoutId && key in preset.fixed_values;
      return {
        key,
        mode: hasFixed ? 'fixed' : 'open',
        fixedValue: fixedVal,
        label: layout.suggested_labels[key] || key,
        format: /roll|code|id/i.test(key) ? 'upper' : 'title',
        maxLen: 60,
        required: true,
      };
    });

    setRows(built);
  }, [layoutId, layouts, preset]);

  function updateRow(index: number, patch: Partial<FieldConfigRow>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Preset name is required.');
      return;
    }
    if (!layoutId) {
      setError('Please select a Master Layout first.');
      return;
    }

    const fixed_values: Record<string, string> = {};
    const open_fields: OpenFieldDef[] = [];

    for (const r of rows) {
      if (r.mode === 'fixed') {
        fixed_values[r.key] = r.fixedValue;
      } else {
        open_fields.push({
          key: r.key,
          label: r.label.trim() || r.key,
          format: r.format,
          maxLen: Number(r.maxLen) || 60,
          required: r.required,
        });
      }
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        layout_id: layoutId,
        name: name.trim(),
        price_per_page: Number(pricePerPage) || 0,
        fixed_values,
        open_fields,
        is_online: isOnline,
        printer_name: printerName || null,
        page_range: pageRange.trim() || '1',
        copies: Number(copies) || 1,
      };

      if (preset) {
        await apiFetch(`/api/admin/presets/${preset.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/presets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preset');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-bold text-slate-900">{preset ? 'Edit Preset' : 'Create Saved Preset'}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Preset Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 3rd Year - AI Lab"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Master Layout *</label>
              <select
                value={layoutId}
                onChange={(e) => setLayoutId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.detected_fields.length} tags)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Price (₹)</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={pricePerPage}
                onChange={(e) => setPricePerPage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Page Range</label>
              <select
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="1">Page 1 only</option>
                <option value="all">All pages</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Copies</label>
              <input
                type="number"
                min="1"
                max="50"
                value={copies}
                onChange={(e) => setCopies(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Printer Override</label>
              <select
                value={printerName}
                onChange={(e) => setPrinterName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">Use Default</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={isOnline}
              onChange={(e) => setIsOnline(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
            <div>
              <div className="text-xs font-bold text-slate-800">Visible on Student QR Page (Online)</div>
              <div className="text-[11px] text-slate-500">Leave off for counter-only / offline presets.</div>
            </div>
          </label>

          {/* Field Mapping */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Template Fields ({rows.length})
            </h3>
            {rows.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                No <code>{'{tags}'}</code> detected in this layout.
              </div>
            ) : (
              <div className="space-y-2.5">
                {rows.map((row, idx) => (
                  <div
                    key={row.key}
                    className={`p-3 rounded-xl border ${
                      row.mode === 'fixed' ? 'border-slate-200 bg-slate-50' : 'border-indigo-200 bg-indigo-50/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-xs font-bold text-slate-800 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                        {`{${row.key}}`}
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => updateRow(idx, { mode: 'fixed' })}
                          className={`px-2.5 py-1 rounded-md ${
                            row.mode === 'fixed' ? 'bg-slate-800 text-white' : 'text-slate-600'
                          }`}
                        >
                          Fixed Value
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRow(idx, { mode: 'open' })}
                          className={`px-2.5 py-1 rounded-md ${
                            row.mode === 'open' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                          }`}
                        >
                          Student Field
                        </button>
                      </div>
                    </div>

                    {row.mode === 'fixed' ? (
                      <input
                        type="text"
                        value={row.fixedValue}
                        onChange={(e) => updateRow(idx, { fixedValue: e.target.value })}
                        placeholder={`Pre-filled value for {${row.key}}`}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                      />
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => updateRow(idx, { label: e.target.value })}
                          placeholder="Label"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                        <select
                          value={row.format}
                          onChange={(e) => updateRow(idx, { format: e.target.value as FieldFormat })}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          <option value="title">Title Case</option>
                          <option value="upper">UPPERCASE</option>
                          <option value="lower">lowercase</option>
                          <option value="none">As typed</option>
                        </select>
                        <input
                          type="number"
                          min="1"
                          max="250"
                          value={row.maxLen}
                          onChange={(e) => updateRow(idx, { maxLen: Number(e.target.value) })}
                          placeholder="Max length"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                        <label className="flex items-center gap-1.5 px-2 text-xs text-slate-700 font-medium">
                          <input
                            type="checkbox"
                            checked={row.required}
                            onChange={(e) => updateRow(idx, { required: e.target.checked })}
                            className="accent-indigo-600"
                          />
                          Required
                        </label>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {preset ? 'Update Preset' : 'Save Preset'}
          </button>
        </div>
      </form>
    </div>
  );
}
