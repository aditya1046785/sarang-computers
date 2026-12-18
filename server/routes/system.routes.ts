import { Router } from 'express';
import QRCode from 'qrcode';
import { db, getSettings } from '../db.js';
import { sanitizeValue } from '../services/docx.service.js';
import { getSystemDiagnostics, listSystemPrinters } from '../services/system.service.js';
import { getTunnelStatus, startTunnel, stopTunnel } from '../services/tunnel.service.js';
import { getEngineState } from '../services/print-engine.service.js';
import { broadcastOwner } from '../services/sse.service.js';

const router = Router();

// GET /api/admin/printers
router.get('/printers', async (_req, res) => {
  const printers = await listSystemPrinters();
  res.json({ printers });
});

// GET /api/admin/settings
router.get('/settings', (_req, res) => {
  res.json({
    settings: getSettings(),
    diagnostics: getSystemDiagnostics(),
    tunnel: getTunnelStatus(),
    engine: getEngineState(),
  });
});

// PUT /api/admin/settings
router.put('/settings', (req, res) => {
  const current = getSettings();
  const body = req.body || {};

  const shop_name = body.shop_name !== undefined ? sanitizeValue(body.shop_name, 80) || 'Print Shop' : current.shop_name;
  const subdomain_url =
    body.subdomain_url !== undefined ? sanitizeValue(body.subdomain_url, 200) : current.subdomain_url;
  const accepting_qr_orders =
    body.accepting_qr_orders !== undefined ? (body.accepting_qr_orders ? 1 : 0) : current.accepting_qr_orders;
  const require_wall_pin =
    body.require_wall_pin !== undefined ? (body.require_wall_pin ? 1 : 0) : current.require_wall_pin;
  const wall_pin =
    body.wall_pin !== undefined ? sanitizeValue(body.wall_pin, 12) || '1234' : current.wall_pin;
  const default_printer =
    body.default_printer !== undefined
      ? body.default_printer
        ? sanitizeValue(body.default_printer, 120)
        : null
      : current.default_printer;
  const libreoffice_path =
    body.libreoffice_path !== undefined
      ? sanitizeValue(body.libreoffice_path, 260) || 'soffice'
      : current.libreoffice_path;
  const tunnel_name =
    body.tunnel_name !== undefined ? sanitizeValue(body.tunnel_name, 120) : current.tunnel_name;
  const tunnel_config_path =
    body.tunnel_config_path !== undefined
      ? sanitizeValue(body.tunnel_config_path, 260)
      : current.tunnel_config_path;

  db.prepare(
    `UPDATE settings
     SET shop_name = ?, subdomain_url = ?, accepting_qr_orders = ?, require_wall_pin = ?,
         wall_pin = ?, default_printer = ?, libreoffice_path = ?, tunnel_name = ?, tunnel_config_path = ?
     WHERE id = 1`
  ).run(
    shop_name,
    subdomain_url,
    accepting_qr_orders,
    require_wall_pin,
    wall_pin,
    default_printer,
    libreoffice_path,
    tunnel_name,
    tunnel_config_path
  );

  const updated = getSettings();
  broadcastOwner('settings_updated', updated);
  res.json({ settings: updated, diagnostics: getSystemDiagnostics() });
});

// GET /api/admin/qr (generates offline PNG data URL for Wall QR modal)
router.get('/qr', async (_req, res) => {
  const settings = getSettings();
  const targetUrl = settings.subdomain_url?.trim() || `http://127.0.0.1:4000`;
  try {
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 420,
      margin: 2,
      errorCorrectionLevel: 'H',
    });
    res.json({
      url: targetUrl,
      shop_name: settings.shop_name,
      require_wall_pin: Boolean(settings.require_wall_pin),
      wall_pin: settings.require_wall_pin ? settings.wall_pin : null,
      data_url: dataUrl,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// GET /api/admin/tunnel/status
router.get('/tunnel/status', (_req, res) => {
  res.json({ tunnel: getTunnelStatus() });
});

// POST /api/admin/tunnel/start
router.post('/tunnel/start', (_req, res) => {
  const result = startTunnel();
  res.status(result.ok ? 200 : 500).json(result);
});

// POST /api/admin/tunnel/stop
router.post('/tunnel/stop', (_req, res) => {
  res.json({ ok: true, tunnel: stopTunnel() });
});

export default router;
