import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  FileText,
  History,
  Layers,
  LayoutGrid,
  Pause,
  Play,
  Printer,
  QrCode,
  Settings as SettingsIcon,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch, playChime } from '../api';
import type {
  EngineState,
  IncomingToken,
  MasterLayout,
  Preset,
  QueueGroup,
  Settings,
  SystemDiagnostics,
  TunnelStatus,
} from '../types';
import PresetsTab from './PresetsTab';
import IncomingTab from './IncomingTab';
import QueueTab from './QueueTab';
import LayoutsTab from './LayoutsTab';
import HistoryTab from './HistoryTab';
import SettingsModal from './SettingsModal';
import WallQrModal from './WallQrModal';

type TabId = 'presets' | 'incoming' | 'queue' | 'layouts' | 'history';

const DEFAULT_ENGINE: EngineState = {
  isPaused: false,
  isProcessing: false,
  activeBatchPresetId: null,
  activeBatchTotal: 0,
  activeBatchDone: 0,
  currentJobId: null,
  currentTokenCode: null,
  currentPresetName: null,
  lastError: null,
};

export default function AdminApp() {
  const [activeTab, setActiveTab] = useState<TabId>('presets');
  const [layouts, setLayouts] = useState<MasterLayout[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [incoming, setIncoming] = useState<IncomingToken[]>([]);
  const [queueGroups, setQueueGroups] = useState<QueueGroup[]>([]);
  const [engine, setEngine] = useState<EngineState>(DEFAULT_ENGINE);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'error' } | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const notify = useCallback((msg: string, tone: 'info' | 'error' = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4000);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [lRes, pRes, iRes, qRes, sRes] = await Promise.all([
        apiFetch<{ layouts: MasterLayout[] }>('/api/admin/layouts'),
        apiFetch<{ presets: Preset[] }>('/api/admin/presets'),
        apiFetch<{ tokens: IncomingToken[] }>('/api/admin/incoming'),
        apiFetch<{ groups: QueueGroup[]; engine: EngineState }>('/api/admin/print-queue'),
        apiFetch<{
          settings: Settings;
          diagnostics: SystemDiagnostics;
          tunnel: TunnelStatus;
          engine: EngineState;
        }>('/api/admin/settings'),
      ]);
      setLayouts(lRes.layouts);
      setPresets(pRes.presets);
      setIncoming(iRes.tokens);
      setQueueGroups(qRes.groups);
      setEngine(qRes.engine);
      setSettings(sRes.settings);
      setDiagnostics(sRes.diagnostics);
      setTunnel(sRes.tunnel);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load dashboard data', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Real-time SSE updates for Owner Dashboard
  useEffect(() => {
    const es = new EventSource('/api/events/owner');

    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    es.addEventListener('new_token', (e: MessageEvent) => {
      playChime();
      try {
        const data = JSON.parse(e.data);
        notify(`New QR Order: ${data.token_code} (${data.item_count} item${data.item_count === 1 ? '' : 's'})`);
      } catch {
        notify('New QR Order received!');
      }
      void refreshAll();
    });

    es.addEventListener('queue_updated', () => {
      void refreshAll();
      setHistoryTick((t) => t + 1);
    });

    es.addEventListener('job_updated', () => {
      void refreshAll();
      setHistoryTick((t) => t + 1);
    });

    es.addEventListener('engine_status', (e: MessageEvent) => {
      try {
        setEngine(JSON.parse(e.data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('engine_error', (e: MessageEvent) => {
      playChime();
      try {
        const data = JSON.parse(e.data);
        notify(`Print Error (${data.token_code}): ${data.message}`, 'error');
      } catch {
        notify('Printer error occurred — engine paused', 'error');
      }
      void refreshAll();
    });

    es.addEventListener('tunnel_status', (e: MessageEvent) => {
      try {
        setTunnel(JSON.parse(e.data));
      } catch {
        // ignore
      }
    });

    es.addEventListener('preset_updated', () => void refreshAll());
    es.addEventListener('settings_updated', (e: MessageEvent) => {
      try {
        setSettings(JSON.parse(e.data));
      } catch {
        // ignore
      }
    });

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [refreshAll, notify]);

  async function toggleAcceptingQr() {
    if (!settings) return;
    const next = !settings.accepting_qr_orders;
    try {
      const res = await apiFetch<{ settings: Settings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ accepting_qr_orders: next }),
      });
      setSettings(res.settings);
      notify(next ? 'Now accepting QR orders' : 'QR orders paused');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  }

  async function toggleTunnel() {
    const isRunning = tunnel?.running;
    try {
      const res = await apiFetch<{ tunnel: TunnelStatus }>(
        isRunning ? '/api/admin/tunnel/stop' : '/api/admin/tunnel/start',
        { method: 'POST' }
      );
      setTunnel(res.tunnel);
      notify(isRunning ? 'Cloudflare Tunnel stopped' : 'Starting Cloudflare Tunnel...');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tunnel action failed', 'error');
    }
  }

  async function toggleEnginePause() {
    try {
      const res = await apiFetch<{ engine: EngineState }>(
        engine.isPaused ? '/api/admin/print-engine/resume' : '/api/admin/print-engine/pause',
        { method: 'POST' }
      );
      setEngine(res.engine);
      notify(res.engine.isPaused ? 'Print engine paused' : 'Print engine resumed');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Engine toggle failed', 'error');
    }
  }

  const totalQueuedJobs = queueGroups.reduce((sum, g) => sum + g.jobs.length, 0);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Persistent Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-xs no-print">
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Live indicator */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-black text-slate-900 text-base leading-none">
                  {settings?.shop_name || 'PrintFlow'}
                </h1>
                <span
                  className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-slate-300'}`}
                  title={sseConnected ? 'Live sync active' : 'Reconnecting...'}
                />
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">Owner Dashboard (Localhost Only)</p>
            </div>
          </div>

          {/* Live Printer Strip */}
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
            <div className="text-xs">
              {engine.isProcessing ? (
                <span className="font-semibold text-indigo-700">
                  Printing {engine.currentTokenCode}
                  {engine.activeBatchTotal > 0 ? ` (${engine.activeBatchDone}/${engine.activeBatchTotal})` : ''}
                </span>
              ) : engine.isPaused ? (
                <span className="font-semibold text-rose-600">Engine Paused</span>
              ) : (
                <span className="text-slate-600 font-medium">
                  Printer Idle{totalQueuedJobs > 0 ? ` • ${totalQueuedJobs} queued` : ''}
                </span>
              )}
            </div>
            <button
              onClick={() => void toggleEnginePause()}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                engine.isPaused
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
              }`}
            >
              {engine.isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              {engine.isPaused ? 'Resume' : 'Pause'}
            </button>
          </div>

          {/* Tunnel + QR + Accepting Toggle + Settings */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void toggleTunnel()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                tunnel?.state === 'running'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  : tunnel?.state === 'starting'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
              }`}
              title="Start/Stop Cloudflare Named Tunnel"
            >
              {tunnel?.running ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>
                {tunnel?.state === 'running'
                  ? 'Tunnel Online'
                  : tunnel?.state === 'starting'
                    ? 'Connecting...'
                    : 'Tunnel Offline'}
              </span>
            </button>

            <button
              onClick={() => setShowQrModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white"
            >
              <QrCode className="w-3.5 h-3.5" /> Wall QR
            </button>

            <button
              onClick={() => void toggleAcceptingQr()}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                settings?.accepting_qr_orders
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {settings?.accepting_qr_orders ? 'QR Open' : 'QR Paused'}
            </button>

            <button
              onClick={() => setShowSettingsModal(true)}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
              title="Shop & System Settings"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto border-t border-slate-100">
          {[
            { id: 'presets' as TabId, label: 'Saved Presets & Quick Print', icon: LayoutGrid, badge: 0 },
            { id: 'incoming' as TabId, label: 'Incoming QR Queue', icon: Bell, badge: incoming.length },
            { id: 'queue' as TabId, label: 'Print Queue', icon: Layers, badge: totalQueuedJobs },
            { id: 'layouts' as TabId, label: 'Master Layouts', icon: FileText, badge: 0 },
            { id: 'history' as TabId, label: 'History & Ledger', icon: History, badge: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition ${
                  active
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      tab.id === 'incoming'
                        ? 'bg-rose-600 text-white'
                        : active
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Engine error alert banner */}
      {engine.lastError && (
        <div className="max-w-7xl mx-auto px-4 pt-3 no-print">
          <div className="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 text-xs text-rose-800">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span className="font-medium">{engine.lastError}</span>
            </div>
            <button
              onClick={() => void toggleEnginePause()}
              className="shrink-0 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
            >
              Resume Engine
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-5 no-print">
        {activeTab === 'presets' && (
          <PresetsTab
            presets={presets}
            layouts={layouts}
            onRefresh={() => void refreshAll()}
            notify={notify}
            goToLayouts={() => setActiveTab('layouts')}
          />
        )}
        {activeTab === 'incoming' && (
          <IncomingTab tokens={incoming} onRefresh={() => void refreshAll()} notify={notify} />
        )}
        {activeTab === 'queue' && (
          <QueueTab
            groups={queueGroups}
            engine={engine}
            onRefresh={() => void refreshAll()}
            notify={notify}
          />
        )}
        {activeTab === 'layouts' && (
          <LayoutsTab layouts={layouts} onRefresh={() => void refreshAll()} notify={notify} />
        )}
        {activeTab === 'history' && (
          <HistoryTab
            refreshTick={historyTick}
            onQueueChanged={() => void refreshAll()}
            notify={notify}
          />
        )}
      </main>

      {/* Modals */}
      {showQrModal && <WallQrModal onClose={() => setShowQrModal(false)} />}
      {showSettingsModal && settings && (
        <SettingsModal
          initialSettings={settings}
          diagnostics={diagnostics}
          tunnel={tunnel}
          onSaved={(nextSettings, nextDiag) => {
            setSettings(nextSettings);
            setDiagnostics(nextDiag);
            notify('Settings saved');
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 no-print">
          <div
            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold ${
              toast.tone === 'error' ? 'bg-rose-700 text-white' : 'bg-slate-900 text-white'
            }`}
          >
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
