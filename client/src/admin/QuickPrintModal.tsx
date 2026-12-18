import { useState } from 'react';
import { Eye, Layers, Loader2, Printer, X } from 'lucide-react';
import { apiFetch, formatMoney } from '../api';
import type { Preset } from '../types';

export default function QuickPrintModal({
  preset,
  onSuccess,
  onClose,
}: {
  preset: Preset;
  onSuccess: (msg: string) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(preset.open_fields.map((f) => [f.key, '']))
  );
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pay_later'>('paid');
  const [submitting, setSubmitting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePreview() {
    setPreviewing(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/presets/${preset.id}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Preview generation failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewing(false);
    }
  }

  async function submitJob(mode: 'print_now' | 'batch') {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ token_code: string }>('/api/admin/quick-print', {
        method: 'POST',
        body: JSON.stringify({
          preset_id: preset.id,
          values,
          mode,
          payment_status: paymentStatus,
        }),
      });
      onSuccess(
        mode === 'print_now'
          ? `Sent ${res.token_code} to printer immediately`
          : `Added ${res.token_code} to batch queue`
      );
      // Keep modal open for rapid walk-in typing; just clear inputs
      setValues(Object.fromEntries(preset.open_fields.map((f) => [f.key, ''])));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not queue print job');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h2 className="font-bold text-slate-900 text-base">Quick Print</h2>
            <p className="text-xs text-slate-500">
              {preset.name} • {formatMoney(preset.price_per_page)}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
          )}

          {preset.open_fields.length === 0 ? (
            <p className="text-sm text-slate-600">All fields in this preset are pre-filled. Ready to print!</p>
          ) : (
            preset.open_fields.map((field, idx) => (
              <div key={field.key}>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {field.label || field.key}
                  {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                </label>
                <input
                  type="text"
                  autoFocus={idx === 0}
                  maxLength={field.maxLen || 100}
                  value={values[field.key] || ''}
                  onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && idx === preset.open_fields.length - 1) {
                      e.preventDefault();
                      void submitJob('print_now');
                    }
                  }}
                  placeholder={`Enter ${field.label || field.key}`}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            ))
          )}

          <div className="pt-1 flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Payment:</span>
            <button
              type="button"
              onClick={() => setPaymentStatus('paid')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                paymentStatus === 'paid'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-600 border-slate-300'
              }`}
            >
              Paid
            </button>
            <button
              type="button"
              onClick={() => setPaymentStatus('pay_later')}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                paymentStatus === 'pay_later'
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-white text-slate-600 border-slate-300'
              }`}
            >
              Pay Later
            </button>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={previewing}
            onClick={() => void handlePreview()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
            Preview
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitJob('batch')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Layers className="w-3.5 h-3.5" />
              Add to Batch
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitJob('print_now')}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              Print Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
