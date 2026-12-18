import { Router } from 'express';
import { db, generateTokenCode, getSettings } from '../db.js';
import { formatAndValidateOpenFields } from '../services/docx.service.js';
import { broadcastOwner } from '../services/sse.service.js';
import { createRateLimiter, getClientIp } from '../middleware/auth.js';
import type { OpenFieldDef, PresetRow, TokenRow } from '../types.js';

const router = Router();
const submitRateLimiter = createRateLimiter(3, 60_000);

// GET /api/public/config
router.get('/config', (_req, res) => {
  const settings = getSettings();
  res.json({
    shop_name: settings.shop_name,
    accepting_qr_orders: Boolean(settings.accepting_qr_orders),
    require_wall_pin: Boolean(settings.require_wall_pin),
  });
});

// GET /api/public/presets
router.get('/presets', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT id, name, price_per_page, open_fields_json
       FROM presets
       WHERE is_online = 1
       ORDER BY name ASC`
    )
    .all() as Array<Pick<PresetRow, 'id' | 'name' | 'price_per_page' | 'open_fields_json'>>;

  const presets = rows.map((r) => ({
    id: r.id,
    name: r.name,
    price_per_page: r.price_per_page,
    open_fields: JSON.parse(r.open_fields_json) as OpenFieldDef[],
  }));

  res.json({ presets });
});

// POST /api/public/submit (rate-limited: max 3 req/min/IP)
router.post('/submit', submitRateLimiter, (req, res) => {
  const settings = getSettings();
  if (!settings.accepting_qr_orders) {
    res.status(503).json({
      error: 'The shop is currently paused for QR orders. Please ask at the counter.',
    });
    return;
  }

  const { pin, entries } = req.body || {};

  if (settings.require_wall_pin) {
    if (String(pin || '').trim() !== String(settings.wall_pin || '').trim()) {
      res.status(403).json({ error: 'Incorrect Wall PIN. Please check the PIN displayed at the counter.' });
      return;
    }
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    res.status(400).json({ error: 'Please add at least one item before submitting.' });
    return;
  }

  if (entries.length > 20) {
    res.status(400).json({ error: 'Maximum 20 items per token submission.' });
    return;
  }

  // Validate every entry upfront before opening transaction
  const prepared: Array<{
    preset: PresetRow;
    studentValues: Record<string, string>;
    resolvedValues: Record<string, string>;
    primaryIdentifier: string | null;
  }> = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const presetId = Number(entry?.preset_id);
    const preset = db
      .prepare(`SELECT * FROM presets WHERE id = ? AND is_online = 1`)
      .get(presetId) as PresetRow | undefined;

    if (!preset) {
      res.status(400).json({ error: `Item #${i + 1}: This category is no longer accepting QR orders.` });
      return;
    }

    const fixedValues = JSON.parse(preset.fixed_values_json) as Record<string, string>;
    const openFields = JSON.parse(preset.open_fields_json) as OpenFieldDef[];
    const inputValues = (entry?.values && typeof entry.values === 'object' ? entry.values : {}) as Record<
      string,
      unknown
    >;

    const { values: studentValues, primaryIdentifier, errors } = formatAndValidateOpenFields(
      openFields,
      inputValues,
      true
    );

    if (errors.length > 0) {
      res.status(400).json({ error: `Item #${i + 1} (${preset.name}): ${errors.join(', ')}` });
      return;
    }

    prepared.push({
      preset,
      studentValues,
      resolvedValues: { ...fixedValues, ...studentValues },
      primaryIdentifier,
    });
  }

  const clientIp = getClientIp(req);
  const createTx = db.transaction(() => {
    const tokenCode = generateTokenCode('T');
    const totalAmount = prepared.reduce((sum, item) => sum + (item.preset.price_per_page || 0), 0);

    const tokenResult = db
      .prepare(
        `INSERT INTO tokens (token_code, source, approval_status, payment_status, total_amount, client_ip)
         VALUES (?, 'qr', 'pending', 'unpaid', ?, ?)`
      )
      .run(tokenCode, totalAmount, clientIp);

    const tokenId = Number(tokenResult.lastInsertRowid);
    const insertJob = db.prepare(
      `INSERT INTO print_jobs (token_id, preset_id, student_values_json, resolved_values_json, primary_identifier, print_status, priority)
       VALUES (?, ?, ?, ?, ?, 'awaiting_approval', 0)`
    );

    for (const item of prepared) {
      insertJob.run(
        tokenId,
        item.preset.id,
        JSON.stringify(item.studentValues),
        JSON.stringify(item.resolvedValues),
        item.primaryIdentifier
      );
    }

    return { tokenId, tokenCode, totalAmount, itemCount: prepared.length };
  });

  const created = createTx();

  broadcastOwner('new_token', {
    token_id: created.tokenId,
    token_code: created.tokenCode,
    total_amount: created.totalAmount,
    item_count: created.itemCount,
    timestamp: Date.now(),
  });

  res.status(201).json({
    token_code: created.tokenCode,
    total_amount: created.totalAmount,
    status_url: `/token/${created.tokenCode}`,
  });
});

// GET /api/public/token/:tokenCode
router.get('/token/:tokenCode', (req, res) => {
  const tokenCode = String(req.params.tokenCode || '').trim().toUpperCase();
  const token = db.prepare(`SELECT * FROM tokens WHERE UPPER(token_code) = ?`).get(tokenCode) as
    | TokenRow
    | undefined;

  if (!token) {
    res.status(404).json({ error: 'Token not found.' });
    return;
  }

  const jobs = db
    .prepare(
      `SELECT
         j.id,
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
       JOIN presets p ON p.id = j.preset_id
       WHERE j.token_id = ?
       ORDER BY j.id ASC`
    )
    .all(token.id) as Array<{
    id: number;
    preset_id: number;
    preset_name: string;
    price_per_page: number;
    student_values_json: string;
    primary_identifier: string | null;
    print_status: string;
    error_message: string | null;
    printed_at: string | null;
    created_at: string;
  }>;

  res.json({
    token: {
      token_code: token.token_code,
      approval_status: token.approval_status,
      payment_status: token.payment_status,
      total_amount: token.total_amount,
      created_at: token.created_at,
    },
    jobs: jobs.map((j) => ({
      id: j.id,
      preset_name: j.preset_name,
      price_per_page: j.price_per_page,
      student_values: JSON.parse(j.student_values_json),
      primary_identifier: j.primary_identifier,
      print_status: j.print_status,
      printed_at: j.printed_at,
    })),
  });
});

export default router;
