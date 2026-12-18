import { useEffect, useState } from 'react';
import { Loader2, Printer, X, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api';

interface QrResponse {
  url: string;
  shop_name: string;
  require_wall_pin: boolean;
  wall_pin: string | null;
  data_url: string;
}

export default function WallQrModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<QrResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<QrResponse>('/api/admin/qr')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to generate QR'));
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 no-print">
          <h2 className="font-bold text-slate-900">Wall QR Poster</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 text-center">
          {error ? (
            <p className="text-sm text-rose-600">{error}</p>
          ) : !data ? (
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto my-8" />
          ) : (
            <>
              <div className="text-xs font-bold uppercase tracking-widest text-indigo-600">
                Scan to Order Front Page
              </div>
              <h3 className="text-2xl font-black text-slate-900 mt-1">{data.shop_name}</h3>
              <div className="my-5 inline-block p-3 bg-white border-2 border-slate-900 rounded-2xl">
                <img src={data.data_url} alt="Wall QR Code" className="w-60 h-60 mx-auto" />
              </div>
              <div className="text-xs text-slate-600 font-mono break-all flex items-center justify-center gap-1.5">
                <span>{data.url}</span>
                <a
                  href={data.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-indigo-600 no-print"
                  title="Open Student Page"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              {data.require_wall_pin && data.wall_pin && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2">
                  <span className="text-xs font-semibold text-amber-800">Today's Wall PIN:</span>
                  <span className="text-lg font-black tracking-widest text-amber-900">{data.wall_pin}</span>
                </div>
              )}
              <p className="text-xs text-slate-500 mt-4">
                1. Scan QR &nbsp;•&nbsp; 2. Pick Subject &nbsp;•&nbsp; 3. Enter Details &nbsp;•&nbsp; 4. Show Token at Counter
              </p>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 no-print">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200">
            Close
          </button>
          <button
            disabled={!data}
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
          >
            <Printer className="w-4 h-4" /> Print Poster
          </button>
        </div>
      </div>
    </div>
  );
}
