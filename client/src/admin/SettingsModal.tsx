import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Loader2, Save, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { PrinterInfo, Settings, SystemDiagnostics, TunnelStatus } from '../types';

export default function SettingsModal({
  initialSettings,
  diagnostics,
  tunnel,
  onSaved,
  onClose,
}: {
  initialSettings: Settings;
  diagnostics: SystemDiagnostics | null;
  tunnel: TunnelStatus | null;
  onSaved: (settings: Settings, diagnostics: SystemDiagnostics) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    shop_name: initialSettings.shop_name,
    subdomain_url: initialSettings.subdomain_url,
    accepting_qr_orders: Boolean(initialSettings.accepting_qr_orders),
    require_wall_pin: Boolean(initialSettings.require_wall_pin),
    wall_pin: initialSettings.wall_pin,
    default_printer: initialSettings.default_printer || '',
    libreoffice_path: initialSettings.libreoffice_path || 'soffice',
    tunnel_name: initialSettings.tunnel_name || '',
    tunnel_config_path: initialSettings.tunnel_config_path || '',
  });
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ printers: PrinterInfo[] }>('/api/admin/printers')
      .then((res) => setPrinters(res.printers))
      .catch(() => setPrinters([]));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{ settings: Settings; diagnostics: SystemDiagnostics }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            ...form,
            default_printer: form.default_printer || null,
          }),
        }
      );
      onSaved(res.settings, res.diagnostics);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-bold text-slate-900">Shop & System Settings</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>
          )}

          {/* Diagnostics */}
          {diagnostics && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-2">
                {diagnostics.sumatra_available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">SumatraPDF.exe</div>
                  <div className="text-slate-500 truncate">
                    {diagnostics.sumatra_available
                      ? 'Ready in /bin'
                      : diagnostics.is_windows
                        ? 'Missing in /bin'
                        : 'Simulated (non-Windows)'}
                  </div>
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-2">
                {diagnostics.libreoffice_available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800">LibreOffice</div>
                  <div className="text-slate-500 truncate">{diagnostics.libreoffice_path}</div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Shop Name</label>
              <input
                type="text"
                value={form.shop_name}
                onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default Printer</label>
              <select
                value={form.default_printer}
                onChange={(e) => setForm({ ...form, default_printer: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">System Default Printer</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} {p.isDefault ? '(Default)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Public Subdomain URL (for Wall QR)</label>
              <input
                type="url"
                value={form.subdomain_url}
                onChange={(e) => setForm({ ...form, subdomain_url: e.target.value })}
                placeholder="https://print.yourshop.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">LibreOffice Path</label>
              <input
                type="text"
                value={form.libreoffice_path}
                onChange={(e) => setForm({ ...form, libreoffice_path: e.target.value })}
                placeholder="soffice"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-800">Require Wall PIN on QR Orders</div>
                <div className="text-[11px] text-slate-500">Prevents spam from outside the shop</div>
              </div>
              <input
                type="checkbox"
                checked={form.require_wall_pin}
                onChange={(e) => setForm({ ...form, require_wall_pin: e.target.checked })}
                className="w-4 h-4 accent-indigo-600"
              />
            </div>
            {form.require_wall_pin && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Code</label>
                <input
                  type="text"
                  maxLength={12}
                  value={form.wall_pin}
                  onChange={(e) => setForm({ ...form, wall_pin: e.target.value })}
                  className="w-40 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-bold tracking-widest"
                />
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="text-xs font-bold text-slate-800">Cloudflare Named Tunnel</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tunnel Name</label>
                <input
                  type="text"
                  value={form.tunnel_name}
                  onChange={(e) => setForm({ ...form, tunnel_name: e.target.value })}
                  placeholder="printflow-shop"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Config Path (optional)</label>
                <input
                  type="text"
                  value={form.tunnel_config_path}
                  onChange={(e) => setForm({ ...form, tunnel_config_path: e.target.value })}
                  placeholder="C:\cloudflared\config.yml"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-mono bg-white"
                />
              </div>
            </div>
            {tunnel?.last_error && (
              <p className="text-[11px] text-rose-600 font-mono">{tunnel.last_error}</p>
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
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
}
