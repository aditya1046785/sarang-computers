import { Router } from 'express';
import { db, generateTokenCode } from '../db.js';
import { formatAndValidateOpenFields } from '../services/docx.service.js';
import {
  getEngineState,
  kickEngine,
  pauseEngine,
  resumeEngine,
  startBatchForPreset,
  stopBatch,
} from '../services/print-engine.service.js';
import { broadcastOwner, broadcastToken } from '../services/sse.service.js';
import type { OpenFieldDef, PresetRow, PrintJobRow, TokenRow } from '../types.js';

const router = Router();

// POST /api/admin/quick-print
router.post('/quick-print', (req, res) => {
  const { preset_id, values = {}, mode = 'print_now', payment_status = 'paid' } = req.body || {};

  const preset = db.prepare(`SELECT * FROM presets WHERE id = ?`).get(Number(preset_id)) as
    | PresetRow
    | undefined;

  if (!preset) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  const fixedValues = JSON.parse(preset.fixed_values_json) as Record<string, string>;
  const openFields = JSON.parse(preset.open_fields_json) as OpenFieldDef[];

  const { values: studentValues, primaryIdentifier, errors } = formatAndValidateOpenFields(
    openFields,
    values,
    true
  );

  if (errors.length > 0) {
    res.status(400).json({ error: errors.join(', ') });
    return;
  }

  const safePayment = payment_status === 'pay_later' ? 'pay_later' : 'paid';
  const priority = mode === 'batch' ? 0 : 100;
  const resolvedValues = { ...fixedValues, ...studentValues };

  const createTx = db.transaction(() => {
    const tokenCode = generateTokenCode('W');
    const tokenRes = db
      .prepare(
        `INSERT INTO tokens (token_code, source, approval_status, payment_status, total_amount)
         VALUES (?, 'manual', 'approved', ?, ?)`
      )
      .run(tokenCode, safePayment, preset.price_per_page);

    const tokenId = Number(tokenRes.lastInsertRowid);
    const jobRes = db
      .prepare(
        `INSERT INTO print_jobs (token_id, preset_id, student_values_json, resolved_values_json, primary_identifier, print_status, priority)
         VALUES (?, ?, ?, ?, ?, 'queued', ?)`
      )
      .run(
        tokenId,
        preset.id,
        JSON.stringify(studentValues),
        JSON.stringify(resolvedValues),
        primaryIdentifier,
        priority
      );

    return { tokenId, tokenCode, jobId: Number(jobRes.lastInsertRowid) };
  });

  const created = createTx();
  broadcastOwner('queue_updated', { token_code: created.tokenCode, job_id: created.jobId, mode });

  if (priority >= 50) {
    kickEngine();
  }

  res.status(201).json({
    ok: true,
    ...created,
    mode,
    priority,
  });
});

// GET /api/admin/incoming (Pending QR tokens with duplicate-identifier flags)
router.get('/incoming', (_req, res) => {
  const tokens = db
    .prepare(
      `SELECT * FROM tokens
       WHERE approval_status = 'pending'
       ORDER BY id ASC`
    )
    .all() as TokenRow[];

  const jobsStmt = db.prepare(
    `SELECT j.*, p.name AS preset_name, p.price_per_page, p.open_fields_json
     FROM print_jobs j
     JOIN presets p ON p.id = j.preset_id
     WHERE j.token_id = ?
     ORDER BY j.id ASC`
  );

  const dupStmt = db.prepare(
    `SELECT COUNT(*) AS cnt FROM print_jobs
     WHERE preset_id = ?
       AND primary_identifier = ?
       AND id != ?
       AND print_status NOT IN ('cancelled', 'failed')
       AND created_at >= datetime('now', '-24 hours')`
  );

  const result = tokens.map((token) => {
    const rawJobs = jobsStmt.all(token.id) as Array<
      PrintJobRow & { preset_name: string; price_per_page: number; open_fields_json: string }
    >;

    return {
      ...token,
      jobs: rawJobs.map((j) => {
        const isDuplicate =
          Boolean(j.primary_identifier) &&
          (dupStmt.get(j.preset_id, j.primary_identifier, j.id) as { cnt: number }).cnt > 0;

        return {
          id: j.id,
          preset_id: j.preset_id,
          preset_name: j.preset_name,
          price_per_page: j.price_per_page,
          open_fields: JSON.parse(j.open_fields_json),
          student_values: JSON.parse(j.student_values_json),
          primary_identifier: j.primary_identifier,
          print_status: j.print_status,
          is_duplicate: isDuplicate,
          created_at: j.created_at,
        };
      }),
    };
  });

  res.json({ tokens: result });
});

// POST /api/admin/tokens/:id/action
router.post('/tokens/:id/action', (req, res) => {
  const tokenId = Number(req.params.id);
  const { action, payment_status } = req.body || {};

  const token = db.prepare(`SELECT * FROM tokens WHERE id = ?`).get(tokenId) as TokenRow | undefined;
  if (!token) {
    res.status(404).json({ error: 'Token not found.' });
    return;
  }

  if (!['paid', 'pay_later', 'print_now', 'reject'].includes(action)) {
    res.status(400).json({ error: 'Invalid action.' });
    return;
  }

  const updateTx = db.transaction(() => {
    if (action === 'paid') {
      db.prepare(`UPDATE tokens SET approval_status = 'approved', payment_status = 'paid' WHERE id = ?`).run(
        tokenId
      );
      db.prepare(
        `UPDATE print_jobs SET print_status = 'queued', priority = 0 WHERE token_id = ? AND print_status = 'awaiting_approval'`
      ).run(tokenId);
    } else if (action === 'pay_later') {
      db.prepare(`UPDATE tokens SET approval_status = 'approved', payment_status = 'pay_later' WHERE id = ?`).run(
        tokenId
      );
      db.prepare(
        `UPDATE print_jobs SET print_status = 'queued', priority = 0 WHERE token_id = ? AND print_status = 'awaiting_approval'`
      ).run(tokenId);
    } else if (action === 'print_now') {
      const nextPay =
        payment_status === 'pay_later' ? 'pay_later' : payment_status === 'unpaid' ? 'unpaid' : 'paid';
      db.prepare(`UPDATE tokens SET approval_status = 'approved', payment_status = ? WHERE id = ?`).run(
        nextPay,
        tokenId
      );
      db.prepare(
        `UPDATE print_jobs SET print_status = 'queued', priority = 100 WHERE token_id = ? AND print_status IN ('awaiting_approval', 'queued', 'failed')`
      ).run(tokenId);
    } else if (action === 'reject') {
      db.prepare(`UPDATE tokens SET approval_status = 'rejected' WHERE id = ?`).run(tokenId);
      db.prepare(
        `UPDATE print_jobs SET print_status = 'cancelled' WHERE token_id = ? AND print_status IN ('awaiting_approval', 'queued')`
      ).run(tokenId);
    }
  });

  updateTx();

  const updatedToken = db.prepare(`SELECT * FROM tokens WHERE id = ?`).get(tokenId) as TokenRow;
  broadcastOwner('queue_updated', { token_id: tokenId, token_code: token.token_code, action });
  broadcastToken(token.token_code, 'token_updated', {
    token_code: updatedToken.token_code,
    approval_status: updatedToken.approval_status,
    payment_status: updatedToken.payment_status,
  });

  if (action === 'print_now') {
    kickEngine();
  }

  res.json({ ok: true, token: updatedToken });
});

// PUT /api/admin/jobs/:id (Inline edit of student fields before printing)
router.put('/jobs/:id', (req, res) => {
  const jobId = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT j.*, p.fixed_values_json, p.open_fields_json, t.token_code
       FROM print_jobs j
       JOIN presets p ON p.id = j.preset_id
       JOIN tokens t ON t.id = j.token_id
       WHERE j.id = ?`
    )
    .get(jobId) as
    | (PrintJobRow & { fixed_values_json: string; open_fields_json: string; token_code: string })
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  if (['converting', 'printing'].includes(row.print_status)) {
    res.status(409).json({ error: 'Cannot edit a job while it is actively printing.' });
    return;
  }

  const fixedValues = JSON.parse(row.fixed_values_json) as Record<string, string>;
  const openFields = JSON.parse(row.open_fields_json) as OpenFieldDef[];
  const inputValues = (req.body?.values && typeof req.body.values === 'object' ? req.body.values : {}) as Record<
    string,
    unknown
  >;

  const { values: studentValues, primaryIdentifier, errors } = formatAndValidateOpenFields(
    openFields,
    inputValues,
    false
  );

  if (errors.length > 0) {
    res.status(400).json({ error: errors.join(', ') });
    return;
  }

  const resolvedValues = { ...fixedValues, ...studentValues };

  db.prepare(
    `UPDATE print_jobs
     SET student_values_json = ?, resolved_values_json = ?, primary_identifier = ?
     WHERE id = ?`
  ).run(JSON.stringify(studentValues), JSON.stringify(resolvedValues), primaryIdentifier, jobId);

  broadcastOwner('queue_updated', { job_id: jobId, token_code: row.token_code });
  broadcastToken(row.token_code, 'job_updated', { job_id: jobId, student_values: studentValues });

  res.json({ ok: true, id: jobId, student_values: studentValues, primary_identifier: primaryIdentifier });
});

// DELETE /api/admin/jobs/:id (remove from queue)
router.delete('/jobs/:id', (req, res) => {
  const jobId = Number(req.params.id);
  const job = db
    .prepare(`SELECT j.*, t.token_code FROM print_jobs j JOIN tokens t ON t.id = j.token_id WHERE j.id = ?`)
    .get(jobId) as (PrintJobRow & { token_code: string }) | undefined;

  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  if (['converting', 'printing'].includes(job.print_status)) {
    res.status(409).json({ error: 'Cannot remove a job while it is actively printing.' });
    return;
  }

  db.prepare(`UPDATE print_jobs SET print_status = 'cancelled' WHERE id = ?`).run(jobId);
  broadcastOwner('queue_updated', { job_id: jobId });
  broadcastToken(job.token_code, 'job_updated', { job_id: jobId, print_status: 'cancelled' });
  res.json({ ok: true });
});

// GET /api/admin/print-queue (Unprinted approved jobs grouped by preset_id)
router.get('/print-queue', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT
         j.id,
         j.token_id,
         t.token_code,
         t.source,
         t.payment_status,
         j.preset_id,
         p.name AS preset_name,
         p.price_per_page,
         p.printer_name,
         p.page_range,
         p.copies,
         p.open_fields_json,
         j.student_values_json,
         j.primary_identifier,
         j.print_status,
         j.priority,
         j.error_message,
         j.created_at
       FROM print_jobs j
       JOIN tokens t ON t.id = j.token_id
       JOIN presets p ON p.id = j.preset_id
       WHERE j.print_status IN ('queued', 'converting', 'printing', 'failed')
       ORDER BY j.preset_id ASC, j.priority DESC, j.id ASC`
    )
    .all() as Array<{
    id: number;
    token_id: number;
    token_code: string;
    source: string;
    payment_status: string;
    preset_id: number;
    preset_name: string;
    price_per_page: number;
    printer_name: string | null;
    page_range: string;
    copies: number;
    open_fields_json: string;
    student_values_json: string;
    primary_identifier: string | null;
    print_status: string;
    priority: number;
    error_message: string | null;
    created_at: string;
  }>;

  const groupsMap = new Map<
    number,
    {
      preset_id: number;
      preset_name: string;
      price_per_page: number;
      printer_name: string | null;
      page_range: string;
      copies: number;
      open_fields: OpenFieldDef[];
      jobs: Array<Record<string, unknown>>;
    }
  >();

  for (const r of rows) {
    if (!groupsMap.has(r.preset_id)) {
      groupsMap.set(r.preset_id, {
        preset_id: r.preset_id,
        preset_name: r.preset_name,
        price_per_page: r.price_per_page,
        printer_name: r.printer_name,
        page_range: r.page_range,
        copies: r.copies,
        open_fields: JSON.parse(r.open_fields_json),
        jobs: [],
      });
    }
    groupsMap.get(r.preset_id)!.jobs.push({
      id: r.id,
      token_id: r.token_id,
      token_code: r.token_code,
      source: r.source,
      payment_status: r.payment_status,
      student_values: JSON.parse(r.student_values_json),
      primary_identifier: r.primary_identifier,
      print_status: r.print_status,
      priority: r.priority,
      error_message: r.error_message,
      created_at: r.created_at,
    });
  }

  res.json({
    groups: Array.from(groupsMap.values()),
    engine: getEngineState(),
  });
});

// POST /api/admin/print-queue/batch/:presetId
router.post('/print-queue/batch/:presetId', (req, res) => {
  const presetId = Number(req.params.presetId);
  const testFirst = req.query.testFirst === 'true' || req.body?.testFirst === true;
  const engine = startBatchForPreset(presetId, testFirst);
  res.json({ ok: true, engine });
});

// POST /api/admin/print-queue/stop-batch
router.post('/print-queue/stop-batch', (_req, res) => {
  const engine = stopBatch();
  res.json({ ok: true, engine });
});

// POST /api/admin/print-queue/job/:id/print
router.post('/print-queue/job/:id/print', (req, res) => {
  const jobId = Number(req.params.id);
  const job = db.prepare(`SELECT * FROM print_jobs WHERE id = ?`).get(jobId) as PrintJobRow | undefined;

  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }

  db.prepare(
    `UPDATE print_jobs
     SET print_status = 'queued', priority = 50, error_message = NULL
     WHERE id = ?`
  ).run(jobId);

  broadcastOwner('queue_updated', { job_id: jobId });
  kickEngine();
  res.json({ ok: true, engine: getEngineState() });
});

// POST /api/admin/print-engine/pause
router.post('/print-engine/pause', (_req, res) => {
  res.json({ ok: true, engine: pauseEngine() });
});

// POST /api/admin/print-engine/resume
router.post('/print-engine/resume', (_req, res) => {
  res.json({ ok: true, engine: resumeEngine() });
});

export default router;
