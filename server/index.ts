import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { CLIENT_DIST_DIR, ensureDirectories, HOST, PORT } from './config.js';
import { initDatabase } from './db.js';
import { requireLocalAdmin } from './middleware/auth.js';
import layoutsRoutes from './routes/layouts.routes.js';
import presetsRoutes from './routes/presets.routes.js';
import publicRoutes from './routes/public.routes.js';
import queueRoutes from './routes/queue.routes.js';
import historyRoutes from './routes/history.routes.js';
import systemRoutes from './routes/system.routes.js';
import { cleanupOldTempPdfs } from './services/pdf.service.js';
import { recoverStuckJobs } from './services/print-engine.service.js';
import { addOwnerClient, addTokenClient } from './services/sse.service.js';
import { stopTunnel } from './services/tunnel.service.js';

ensureDirectories();
initDatabase();

const recovered = recoverStuckJobs();
if (recovered > 0) {
  console.log(`[PrintFlow] Crash recovery: re-queued ${recovered} interrupted job(s).`);
}

// Clean up PDFs older than 24h on boot and every hour
cleanupOldTempPdfs(24);
setInterval(() => {
  const removed = cleanupOldTempPdfs(24);
  if (removed > 0) {
    console.log(`[PrintFlow] Cleaned up ${removed} expired temp PDF(s).`);
  }
}, 60 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'printflow', uptime: Math.round(process.uptime()) });
});

// Public Student Routes (accessible via Cloudflare Tunnel)
app.use('/api/public', publicRoutes);
app.get('/api/events/token/:tokenCode', (req, res) => {
  addTokenClient(req.params.tokenCode, res);
});

// Owner SSE stream (localhost only)
app.get('/api/events/owner', requireLocalAdmin, (_req, res) => {
  addOwnerClient(res);
});

// Owner Admin API Routes (strictly guarded to localhost / 127.0.0.1)
app.use('/api/admin/layouts', requireLocalAdmin, layoutsRoutes);
app.use('/api/admin/presets', requireLocalAdmin, presetsRoutes);
app.use('/api/admin/history', requireLocalAdmin, historyRoutes);
app.use('/api/admin', requireLocalAdmin, queueRoutes);
app.use('/api/admin', requireLocalAdmin, systemRoutes);

// Protect /admin HTML & SPA routes from remote tunnel visitors
app.use('/admin', requireLocalAdmin);

// Serve built React/Vite frontend statically
if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR, { index: false }));

  app.get('/admin*', requireLocalAdmin, (_req, res) => {
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.send(
      `<h1>PrintFlow server is running</h1><p>Build the frontend with <code>npm run build:client</code> or run Vite dev server.</p>`
    );
  });
}

// 404 handler for unknown API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Error handler (including multer upload errors)
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[PrintFlow Error]', err.message);
  res.status(400).json({ error: err.message || 'Internal server error' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[PrintFlow] Server listening on http://${HOST}:${PORT}`);
  console.log(`[PrintFlow] Owner Dashboard : http://127.0.0.1:${PORT}/admin`);
  console.log(`[PrintFlow] Student QR Web  : http://127.0.0.1:${PORT}/`);
});

function shutdown() {
  console.log('\n[PrintFlow] Shutting down gracefully...');
  stopTunnel();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
