import { Router } from 'express';
import * as XLSX from 'xlsx';
import { db } from '../db.js';
import { kickEngine } from '../services/print-engine.service.js';
import { broadcastOwner, broadcastToken } from '../services/sse.service.js';
import type { PrintJobRow, TokenRow } from '../types.js';

const router = Router();

interface HistoryQueryResult {
  id: number;
  token_id: number;
  token_code: string;
  source: string;
  approval_status: string;
  payment_status: string;
  preset_id: number;
  preset_name: string;
  price_per_page: number;
  student_values_json: string;
  primary_identifier: string | null;
  print_status: string;
  error_message: string | null;
  printed_at: string | null;
  created_at: string;
}

function buildWhereClause(query: Record<string, unknown>) {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const status = String(query.status || '').trim();
  const payment = String(query.payment || '').trim();
  const presetId = Number(query.presetId || 0);
  const q = String(query.q || '').trim();

  if (status === 'paid_not_printed') {
    conditions.push(`t.payment_status = 'paid' AND j.print_status IN ('queued', 'converting', 'printing')`);
  } else if (status && status !== 'all') {
    conditions.push(`j.print_status = ?`);
    params.push(status);
  }

  if (payment && payment !== 'all') {
    conditions.push(`t.payment_status = ?`);
    params.push(payment);
  }

  if (presetId > 0) {
    conditions.push(`j.preset_id = ?`);
    params.push(presetId);
  }

  if (q) {
    const like = `%${q}%`;
    conditions.push(
      `(t.token_code LIKE ? OR j.primary_identifier LIKE ? OR j.student_values_json LIKE ? OR p.name LIKE ?)`
    );
    params.push(like, like, like, like);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

// GET /api/admin/history
router.get('/', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 50));
  const offset = (page - 1) * limit;

  const { whereSql, params } = buildWhereClause(req.query as Record<string, unknown>);

  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       ${whereSql}`
    )
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT
         j.id,
         j.token_id,
         t.token_code,
         t.source,
         t.approval_status,
         t.payment_status,
         j.preset_id,
         p.name AS preset_name,
         p.price_per_page,
         j.student_values_json,
         j.primary_identifier,
         j.print_status,
         j.error_message,
         j.printed_at,
         j.created_at
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       ${whereSql}
       ORDER BY j.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as HistoryQueryResult[];

  // Daily summary (local server day)
  const summaryRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN t.payment_status = 'paid' AND j.print_status != 'cancelled' THEN p.price_per_page ELSE 0 END), 0) AS today_cash,
         COALESCE(SUM(CASE WHEN t.payment_status = 'pay_later' AND j.print_status != 'cancelled' THEN p.price_per_page ELSE 0 END), 0) AS today_udhaar,
         COUNT(CASE WHEN j.print_status = 'printed' THEN 1 END) AS today_printed_count,
         COUNT(CASE WHEN j.print_status != 'cancelled' THEN 1 END) AS today_jobs_count
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       WHERE date(j.created_at, 'localtime') = date('now', 'localtime')`
    )
    .get() as {
    today_cash: number;
    today_udhaar: number;
    today_printed_count: number;
    today_jobs_count: number;
  };

  // All-time pending udhaar so owner never misses unpaid balances from yesterday
  const totalUdhaarRow = db
    .prepare(
      `SELECT COALESCE(SUM(p.price_per_page), 0) AS total_pending_udhaar
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       WHERE t.payment_status = 'pay_later' AND j.print_status != 'cancelled'`
    )
    .get() as { total_pending_udhaar: number };

  res.json({
    items: rows.map((r) => ({
      ...r,
      student_values: JSON.parse(r.student_values_json),
    })),
    total: countRow.total,
    page,
    limit,
    summary: {
      ...summaryRow,
      total_pending_udhaar: totalUdhaarRow.total_pending_udhaar,
    },
  });
});

// PATCH /api/admin/tokens/:id/mark-paid
router.patch('/tokens/:id/mark-paid', (req, res) => {
  const tokenId = Number(req.params.id);
  const token = db.prepare(`SELECT * FROM tokens WHERE id = ?`).get(tokenId) as TokenRow | undefined;
  if (!token) {
    res.status(404).json({ error: 'Token not found.' });
    return;
  }

  db.prepare(`UPDATE tokens SET payment_status = 'paid' WHERE id = ?`).run(tokenId);
  broadcastOwner('history_updated', { token_id: tokenId, payment_status: 'paid' });
  broadcastToken(token.token_code, 'token_updated', {
    token_code: token.token_code,
    payment_status: 'paid',
  });

  res.json({ ok: true, id: tokenId, payment_status: 'paid' });
});

// POST /api/admin/jobs/:id/reprint (clones job into queue with priority = 100)
router.post('/jobs/:id/reprint', (req, res) => {
  const jobId = Number(req.params.id);
  const original = db.prepare(`SELECT * FROM print_jobs WHERE id = ?`).get(jobId) as PrintJobRow | undefined;

  if (!original) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO print_jobs (token_id, preset_id, student_values_json, resolved_values_json, primary_identifier, print_status, priority)
       VALUES (?, ?, ?, ?, ?, 'queued', 100)`
    )
    .run(
      original.token_id,
      original.preset_id,
      original.student_values_json,
      original.resolved_values_json,
      original.primary_identifier
    );

  const newJobId = Number(result.lastInsertRowid);
  broadcastOwner('queue_updated', { job_id: newJobId, reprinted_from: jobId });
  kickEngine();

  res.status(201).json({ ok: true, job_id: newJobId });
});

// GET /api/admin/history/export (streams .xlsx)
router.get('/export', (req, res) => {
  const { whereSql, params } = buildWhereClause(req.query as Record<string, unknown>);
  const rows = db
    .prepare(
      `SELECT
         j.id,
         t.token_code,
         t.source,
         p.name AS preset_name,
         p.price_per_page,
         t.payment_status,
         j.print_status,
         j.primary_identifier,
         j.student_values_json,
         j.printed_at,
         j.created_at
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       ${whereSql}
       ORDER BY j.id DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const exportData = rows.map((row) => {
    let studentObj: Record<string, string> = {};
    try {
      studentObj = JSON.parse(String(row.student_values_json || '{}'));
    } catch {
      studentObj = {};
    }
    return {
      'Job ID': row.id,
      Token: row.token_code,
      Source: row.source,
      Category: row.preset_name,
      Amount: row.price_per_page,
      Payment: row.payment_status,
      Status: row.print_status,
      Identifier: row.primary_identifier || '',
      Details: Object.entries(studentObj)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | '),
      'Printed At': row.printed_at || '',
      'Created At': row.created_at || '',
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(exportData);
  XLSX.utils.book_append_sheet(wb, ws, 'PrintFlow History');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="printflow-history-${stamp}.xlsx"`);
  res.send(buf);
});

// DELETE /api/admin/history (deletes selected job IDs)
router.delete('/', (req, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];

  if (ids.length === 0) {
    res.status(400).json({ error: 'Provide an array of job ids to delete.' });
    return;
  }

  const placeholders = ids.map(() => '?').join(',');
  const result = db
    .prepare(
      `DELETE FROM print_jobs
       WHERE id IN (${placeholders}) AND print_status NOT IN ('converting', 'printing')`
    )
    .run(...ids);

  // Clean up orphan tokens with zero remaining jobs
  db.prepare(`DELETE FROM tokens WHERE id NOT IN (SELECT DISTINCT token_id FROM print_jobs)`).run();

  broadcastOwner('history_updated', { deleted_count: result.changes });
  res.json({ ok: true, deleted_count: result.changes });
});

export default router;
