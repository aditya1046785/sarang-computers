import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  XCircle,
  Edit3,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatMoney } from '../api';
import type { PublicPreset } from '../types';

interface PublicConfig {
  shop_name: string;
  accepting_qr_orders: boolean;
  require_wall_pin: boolean;
}

interface CartItem {
  id: string;
  preset: PublicPreset;
  values: Record<string, string>;
}

interface TokenDetails {
  token: {
    token_code: string;
    approval_status: 'pending' | 'approved' | 'rejected';
    payment_status: 'unpaid' | 'paid' | 'pay_later';
    total_amount: number;
    created_at: string;
  };
  jobs: Array<{
    id: number;
    preset_name: string;
    price_per_page: number;
    student_values: Record<string, string>;
    primary_identifier: string | null;
    print_status: string;
    printed_at: string | null;
  }>;
}

type Screen = 'categories' | 'form' | 'review' | 'token';

const LAST_TOKEN_KEY = 'printflow_active_token';
const SAVED_FIELDS_KEY = 'printflow_saved_student_fields';

function readSavedFields(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SAVED_FIELDS_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeSavedFields(values: Record<string, string>): void {
  try {
    const prev = readSavedFields();
    const merged = { ...prev };
    for (const [k, v] of Object.entries(values)) {
      if (v.trim()) merged[k] = v.trim();
    }
    localStorage.setItem(SAVED_FIELDS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

export default function StudentApp({ initialTokenCode }: { initialTokenCode: string | null }) {
  const [config, setConfig] = useState<PublicConfig>({
    shop_name: 'PrintFlow',
    accepting_qr_orders: true,
    require_wall_pin: false,
  });
  const [presets, setPresets] = useState<PublicPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [screen, setScreen] = useState<Screen>(initialTokenCode ? 'token' : 'categories');
  const [search, setSearch] = useState('');

  // Form state
  const [activePreset, setActivePreset] = useState<PublicPreset | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [editingCartId, setEditingCartId] = useState<string | null>(null);

  // Cart & Submit state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [wallPin, setWallPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Active token state
  const [activeTokenCode, setActiveTokenCode] = useState<string | null>(() => {
    if (initialTokenCode) return initialTokenCode.toUpperCase();
    try {
      return localStorage.getItem(LAST_TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [tokenDetails, setTokenDetails] = useState<TokenDetails | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const [cfg, ps] = await Promise.all([
          apiFetch<PublicConfig>('/api/public/config'),
          apiFetch<{ presets: PublicPreset[] }>('/api/public/presets'),
        ]);
        setConfig(cfg);
        setPresets(ps.presets);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to print shop.');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  // Load token status & subscribe to live SSE when on Token screen
  useEffect(() => {
    if (screen !== 'token' || !activeTokenCode) return;

    const code = activeTokenCode.toUpperCase();
    let cancelled = false;

    async function fetchToken() {
      setTokenLoading(true);
      try {
        const data = await apiFetch<TokenDetails>(`/api/public/token/${encodeURIComponent(code)}`);
        if (!cancelled) {
          setTokenDetails(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Token not found');
        }
      } finally {
        if (!cancelled) setTokenLoading(false);
      }
    }

    void fetchToken();

    const es = new EventSource(`/api/events/token/${encodeURIComponent(code)}`);
    const refresh = () => void fetchToken();
    es.addEventListener('token_updated', refresh);
    es.addEventListener('job_updated', refresh);

    return () => {
      cancelled = true;
      es.close();
    };
  }, [screen, activeTokenCode]);

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter((p) => p.name.toLowerCase().includes(q));
  }, [presets, search]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + (item.preset.price_per_page || 0), 0),
    [cart]
  );

  function openPresetForm(preset: PublicPreset, prefillFromSaved = true) {
    setError(null);
    setActivePreset(preset);
    setEditingCartId(null);
    const saved = prefillFromSaved ? readSavedFields() : {};
    const initial: Record<string, string> = {};
    for (const f of preset.open_fields) {
      initial[f.key] = saved[f.key] || '';
    }
    setFormValues(initial);
    setScreen('form');
  }

  function validateCurrentForm(): boolean {
    if (!activePreset) return false;
    for (const f of activePreset.open_fields) {
      if (f.required && !(formValues[f.key] || '').trim()) {
        setError(`Please enter ${f.label || f.key}`);
        return false;
      }
    }
    setError(null);
    return true;
  }

  function saveCurrentToCart(): CartItem[] | null {
    if (!activePreset || !validateCurrentForm()) return null;
    const cleanValues: Record<string, string> = {};
    for (const f of activePreset.open_fields) {
      cleanValues[f.key] = (formValues[f.key] || '').trim();
    }
    writeSavedFields(cleanValues);

    let nextCart: CartItem[];
    if (editingCartId) {
      nextCart = cart.map((item) =>
        item.id === editingCartId ? { ...item, values: cleanValues } : item
      );
      setEditingCartId(null);
    } else {
      nextCart = [
        ...cart,
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          preset: activePreset,
          values: cleanValues,
        },
      ];
    }
    setCart(nextCart);
    return nextCart;
  }

  function handleAddFriend() {
    if (!saveCurrentToCart() || !activePreset) return;
    // Clear values for the next friend on the same preset
    const cleared: Record<string, string> = {};
    for (const f of activePreset.open_fields) cleared[f.key] = '';
    setFormValues(cleared);
  }

  function handleAddAnotherFile() {
    if (!saveCurrentToCart()) return;
    setScreen('categories');
  }

  function handleGoToReview() {
    if (!saveCurrentToCart()) return;
    setScreen('review');
  }

  function editCartItem(item: CartItem) {
    setError(null);
    setActivePreset(item.preset);
    setEditingCartId(item.id);
    setFormValues({ ...item.values });
    setScreen('form');
  }

  function removeCartItem(id: string) {
    setCart((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleSubmitOrder() {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        pin: config.require_wall_pin ? wallPin.trim() : undefined,
        entries: cart.map((item) => ({
          preset_id: item.preset.id,
          values: item.values,
        })),
      };
      const res = await apiFetch<{ token_code: string; status_url: string }>('/api/public/submit', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const code = res.token_code.toUpperCase();
      setActiveTokenCode(code);
      try {
        localStorage.setItem(LAST_TOKEN_KEY, code);
      } catch {
        // ignore
      }
      setCart([]);
      setWallPin('');
      window.history.pushState({}, '', `/token/${encodeURIComponent(code)}`);
      setScreen('token');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  function openTokenScreen(code: string) {
    const upper = code.toUpperCase();
    setActiveTokenCode(upper);
    window.history.pushState({}, '', `/token/${encodeURIComponent(upper)}`);
    setScreen('token');
  }

  function goHome() {
    setError(null);
    window.history.pushState({}, '', '/');
    setScreen('categories');
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
      </div>
    );
  }

  // Overall status step for live token tracker
  const jobStatuses = tokenDetails?.jobs.map((j) => j.print_status) || [];
  const allPrinted = jobStatuses.length > 0 && jobStatuses.every((s) => s === 'printed');
  const anyPrinting = jobStatuses.some((s) => s === 'converting' || s === 'printing');
  const isRejected = tokenDetails?.token.approval_status === 'rejected';
  const isApproved = tokenDetails?.token.approval_status === 'approved';
  const progressStep = isRejected ? -1 : allPrinted ? 3 : anyPrinting ? 2 : isApproved ? 1 : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      {/* Sticky mobile header */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 shadow-xs">
        <div className="max-w-md mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {screen !== 'categories' && (
              <button
                onClick={() => (screen === 'token' ? goHome() : setScreen('categories'))}
                className="p-1.5 -ml-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight truncate">{config.shop_name}</h1>
              <div className="flex items-center gap-1.5 text-xs">
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    config.accepting_qr_orders ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                />
                <span className={config.accepting_qr_orders ? 'text-emerald-700 font-medium' : 'text-rose-600 font-medium'}>
                  {config.accepting_qr_orders ? 'Accepting QR Orders' : 'Paused at Counter'}
                </span>
              </div>
            </div>
          </div>

          {cart.length > 0 && screen !== 'review' && (
            <button
              onClick={() => setScreen('review')}
              className="flex items-center gap-1.5 bg-indigo-600 text-white text-xs font-semibold px-3 py-2 rounded-full shadow-xs"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{cart.length}</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 py-4">
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* SCREEN 1: CATEGORIES */}
        {screen === 'categories' && (
          <div className="space-y-4">
            {!config.accepting_qr_orders && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                QR submissions are temporarily paused. Please walk up to the counter.
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search subject or front page..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {filteredPresets.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-2xl border border-slate-200 px-4">
                <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No online front pages available</p>
                <p className="text-xs text-slate-500 mt-1">Ask the shop owner to turn on a category.</p>
              </div>
            ) : (
              <div className="grid gap-3">
                {filteredPresets.map((preset) => (
                  <button
                    key={preset.id}
                    disabled={!config.accepting_qr_orders}
                    onClick={() => openPresetForm(preset, true)}
                    className="w-full text-left bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:border-indigo-400 hover:shadow-sm transition active:scale-[0.99] disabled:opacity-60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 text-base truncate">{preset.name}</div>
                        <div className="text-xs text-slate-500 mt-1">
                          {preset.open_fields.length} field{preset.open_fields.length === 1 ? '' : 's'} to fill
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-xs px-2.5 py-1">
                        {formatMoney(preset.price_per_page)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SCREEN 2: DYNAMIC FORM */}
        {screen === 'form' && activePreset && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="font-bold text-slate-900 text-base">{activePreset.name}</h2>
                  <p className="text-xs text-slate-500">
                    {formatMoney(activePreset.price_per_page)} per page
                  </p>
                </div>
                {editingCartId && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    Editing item
                  </span>
                )}
              </div>

              <div className="space-y-3.5">
                {activePreset.open_fields.map((field) => (
                  <div key={field.key}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {field.label || field.key}
                      {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                    </label>
                    <input
                      type="text"
                      value={formValues[field.key] || ''}
                      maxLength={field.maxLen || 100}
                      onChange={(e) =>
                        setFormValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={`Enter ${field.label || field.key}`}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {field.format !== 'none' && (
                      <p className="text-[11px] text-slate-400 mt-1">
                        Auto-formatted as {field.format === 'upper' ? 'UPPERCASE' : field.format === 'title' ? 'Title Case' : 'lowercase'}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-2.5">
              <button
                onClick={handleGoToReview}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3 rounded-xl shadow-xs text-sm"
              >
                {editingCartId ? 'Save Changes & Review' : 'Continue to Review'}
              </button>

              {!editingCartId && (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={handleAddFriend}
                    className="flex items-center justify-center gap-1.5 bg-white border border-slate-300 text-slate-700 font-medium py-2.5 px-3 rounded-xl text-xs hover:bg-slate-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>+ Friend (Same File)</span>
                  </button>
                  <button
                    onClick={handleAddAnotherFile}
                    className="flex items-center justify-center gap-1.5 bg-white border border-slate-300 text-slate-700 font-medium py-2.5 px-3 rounded-xl text-xs hover:bg-slate-50"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Another File</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SCREEN 3: REVIEW & SUBMIT */}
        {screen === 'review' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Review Your Order ({cart.length})</h2>

            {cart.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                <p className="text-sm text-slate-600 mb-3">Your order list is empty.</p>
                <button
                  onClick={() => setScreen('categories')}
                  className="bg-indigo-600 text-white text-sm font-semibold px-4 py-2 rounded-xl"
                >
                  Browse Front Pages
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  {cart.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {item.preset.name}
                          </div>
                          <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                            {Object.entries(item.values).map(([k, v]) => (
                              <div key={k} className="truncate">
                                <span className="text-slate-400">{k}:</span> {v || '—'}
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-2 shrink-0">
                          <span className="text-xs font-bold text-indigo-700">
                            {formatMoney(item.preset.price_per_page)}
                          </span>
                          <div className="flex gap-1">
                            <button
                              onClick={() => editCartItem(item)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                              aria-label="Edit item"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => removeCartItem(item.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  onClick={() => setScreen('categories')}
                  className="w-full py-2.5 rounded-xl border border-dashed border-slate-300 text-slate-600 text-xs font-medium hover:bg-white"
                >
                  + Add another item
                </button>

                {config.require_wall_pin && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Wall PIN (ask or look at counter)
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={8}
                      value={wallPin}
                      onChange={(e) => setWallPin(e.target.value)}
                      placeholder="Enter 4-digit PIN"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-center tracking-widest text-lg font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-600">Total Payable at Counter</span>
                  <span className="text-xl font-bold text-slate-900">{formatMoney(cartTotal)}</span>
                </div>

                <button
                  disabled={submitting || !config.accepting_qr_orders}
                  onClick={() => void handleSubmitOrder()}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold py-3.5 rounded-xl shadow-sm text-base flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Submit to Counter</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* SCREEN 4: LIVE TOKEN */}
        {screen === 'token' && (
          <div className="space-y-4">
            {tokenLoading && !tokenDetails ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-indigo-600 mx-auto" />
              </div>
            ) : tokenDetails ? (
              <>
                <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-xs">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Your Token Number
                  </div>
                  <div className="text-5xl font-black tracking-tight text-indigo-600 mt-1">
                    {tokenDetails.token.token_code}
                  </div>
                  <div className="mt-3 flex items-center justify-center gap-2">
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                      Total: {formatMoney(tokenDetails.token.total_amount)}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                        tokenDetails.token.payment_status === 'paid'
                          ? 'bg-emerald-100 text-emerald-700'
                          : tokenDetails.token.payment_status === 'pay_later'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tokenDetails.token.payment_status === 'paid'
                        ? 'Paid'
                        : tokenDetails.token.payment_status === 'pay_later'
                          ? 'Pay Later'
                          : 'Unpaid'}
                    </span>
                  </div>
                </div>

                {/* Live Progress Tracker */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                  {isRejected ? (
                    <div className="flex items-center gap-3 text-rose-700">
                      <XCircle className="w-6 h-6 shrink-0" />
                      <div>
                        <div className="font-bold text-sm">Order Rejected</div>
                        <div className="text-xs text-rose-600">Please check with the counter.</div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {[
                        { label: 'Waiting at Counter', desc: 'Show this token to the shop owner', icon: Clock },
                        { label: 'Approved (In Queue)', desc: 'Added to the printer queue', icon: CheckCircle2 },
                        { label: 'Printing...', desc: 'Your pages are being printed now', icon: Printer },
                        { label: 'Printed! Ready to Collect', desc: 'Pick up your front pages at the counter', icon: CheckCircle2 },
                      ].map((step, idx) => {
                        const active = progressStep >= idx;
                        const current = progressStep === idx;
                        const Icon = step.icon;
                        return (
                          <div key={step.label} className="flex items-start gap-3">
                            <div
                              className={`mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                                active
                                  ? idx === 3
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 text-slate-400'
                              } ${current && idx < 3 ? 'ring-4 ring-indigo-100' : ''}`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </div>
                            <div>
                              <div className={`text-sm font-semibold ${active ? 'text-slate-900' : 'text-slate-400'}`}>
                                {step.label}
                              </div>
                              <div className="text-xs text-slate-500">{step.desc}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Items */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Items ({tokenDetails.jobs.length})
                    </h3>
                    <button
                      onClick={() => activeTokenCode && openTokenScreen(activeTokenCode)}
                      className="text-xs text-indigo-600 font-medium flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Refresh
                    </button>
                  </div>
                  {tokenDetails.jobs.map((job) => (
                    <div key={job.id} className="border-t border-slate-100 pt-2.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{job.preset_name}</div>
                        <div className="text-xs text-slate-500 truncate">
                          {Object.values(job.student_values).filter(Boolean).join(' • ') || '—'}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 capitalize shrink-0">
                        {job.print_status.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  onClick={goHome}
                  className="w-full py-3 rounded-xl bg-slate-900 text-white font-semibold text-sm"
                >
                  Place Another Order
                </button>
              </>
            ) : null}
          </div>
        )}
      </main>

      {/* Sticky "View My Token" banner on Categories screen */}
      {screen === 'categories' && activeTokenCode && (
        <div className="fixed bottom-4 left-0 right-0 px-4 z-30">
          <button
            onClick={() => openTokenScreen(activeTokenCode)}
            className="max-w-md mx-auto w-full bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-lg flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <div className="text-left">
                <div className="text-xs text-slate-300">Active Token</div>
                <div className="text-sm font-bold">{activeTokenCode}</div>
              </div>
            </div>
            <span className="text-xs font-semibold text-emerald-300">View Status →</span>
          </button>
        </div>
      )}
    </div>
  );
}
