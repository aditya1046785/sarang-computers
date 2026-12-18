import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { db, generateTokenCode } from '../db.js';
import {
  formatAndValidateOpenFields,
  renderDocxBuffer,
  sanitizeValue,
} from '../services/docx.service.js';
import { convertDocxBufferToPdf } from '../services/pdf.service.js';
import { broadcastOwner } from '../services/sse.service.js';
import type { MasterLayoutRow, OpenFieldDef, PresetRow } from '../types.js';

const router = Router();
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export function formatPreset(row: PresetRow & { layout_name?: string; detected_fields_json?: string }) {
  let fixedValues: Record<string, string> = {};
  let openFields: OpenFieldDef[] = [];
  let detectedFields: string[] = [];

  try {
    fixedValues = JSON.parse(row.fixed_values_json);
  } catch {
    fixedValues = {};
  }
  try {
    openFields = JSON.parse(row.open_fields_json);
  } catch {
    openFields = [];
  }
  if (row.detected_fields_json) {
    try {
      detectedFields = JSON.parse(row.detected_fields_json);
    } catch {
      detectedFields = [];
    }
  }

  const queuedRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM print_jobs WHERE preset_id = ? AND print_status = 'queued'`)
    .get(row.id) as { cnt: number };

  return {
    id: row.id,
    layout_id: row.layout_id,
    layout_name: row.layout_name || '',
    detected_fields: detectedFields,
    name: row.name,
    price_per_page: row.price_per_page,
    fixed_values: fixedValues,
    open_fields: openFields,
    is_online: Boolean(row.is_online),
    printer_name: row.printer_name,
    page_range: row.page_range,
    copies: row.copies,
    updated_at: row.updated_at,
    queued_count: queuedRow.cnt,
  };
}

function normalizeOpenFields(raw: unknown): OpenFieldDef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object' && typeof item.key === 'string')
    .map((item) => ({
      key: String(item.key).trim(),
      label: sanitizeValue(item.label || item.key, 60),
      format: ['none', 'upper', 'title', 'lower'].includes(item.format) ? item.format : 'none',
      maxLen: Math.max(1, Math.min(300, Number(item.maxLen) || 80)),
      required: item.required !== false,
    }));
}

function normalizeFixedValues(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    result[k] = sanitizeValue(v, 300);
  }
  return result;
}

// GET /api/admin/presets
router.get('/', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT p.*, ml.name AS layout_name, ml.detected_fields_json
       FROM presets p
       JOIN master_layouts ml ON ml.id = p.layout_id
       ORDER BY p.updated_at DESC, p.id DESC`
    )
    .all() as Array<PresetRow & { layout_name: string; detected_fields_json: string }>;

  res.json({ presets: rows.map(formatPreset) });
});

// POST /api/admin/presets
router.post('/', (req, res) => {
  const {
    layout_id,
    name,
    price_per_page = 0,
    fixed_values = {},
    open_fields = [],
    is_online = false,
    printer_name = null,
    page_range = '1',
    copies = 1,
  } = req.body || {};

  const layout = db.prepare(`SELECT * FROM master_layouts WHERE id = ?`).get(Number(layout_id)) as
    | MasterLayoutRow
    | undefined;
  if (!layout) {
    res.status(400).json({ error: 'Selected Master Layout does not exist.' });
    return;
  }

  const cleanName = sanitizeValue(name, 100);
  if (!cleanName) {
    res.status(400).json({ error: 'Preset name is required.' });
    return;
  }

  const cleanFixed = normalizeFixedValues(fixed_values);
  const cleanOpen = normalizeOpenFields(open_fields);
  const cleanPrinter = printer_name ? sanitizeValue(printer_name, 120) : null;
  const cleanRange = sanitizeValue(page_range, 30) || '1';
  const cleanCopies = Math.max(1, Math.min(99, Number(copies) || 1));
  const cleanPrice = Math.max(0, Number(price_per_page) || 0);

  const result = db
    .prepare(
      `INSERT INTO presets (layout_id, name, price_per_page, fixed_values_json, open_fields_json, is_online, printer_name, page_range, copies)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      layout.id,
      cleanName,
      cleanPrice,
      JSON.stringify(cleanFixed),
      JSON.stringify(cleanOpen),
      is_online ? 1 : 0,
      cleanPrinter,
      cleanRange,
      cleanCopies
    );

  const created = db
    .prepare(
      `SELECT p.*, ml.name AS layout_name, ml.detected_fields_json
       FROM presets p JOIN master_layouts ml ON ml.id = p.layout_id
       WHERE p.id = ?`
    )
    .get(result.lastInsertRowid) as PresetRow & { layout_name: string; detected_fields_json: string };

  broadcastOwner('preset_updated', { preset_id: created.id });
  res.status(201).json({ preset: formatPreset(created) });
});

// PUT /api/admin/presets/:id
router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM presets WHERE id = ?`).get(id) as PresetRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  const {
    layout_id,
    name,
    price_per_page,
    fixed_values,
    open_fields,
    is_online,
    printer_name,
    page_range,
    copies,
  } = req.body || {};

  const nextLayoutId = layout_id ? Number(layout_id) : existing.layout_id;
  const layout = db.prepare(`SELECT id FROM master_layouts WHERE id = ?`).get(nextLayoutId);
  if (!layout) {
    res.status(400).json({ error: 'Referenced Master Layout not found.' });
    return;
  }

  const nextName = name !== undefined ? sanitizeValue(name, 100) : existing.name;
  if (!nextName) {
    res.status(400).json({ error: 'Preset name cannot be empty.' });
    return;
  }

  const nextPrice = price_per_page !== undefined ? Math.max(0, Number(price_per_page) || 0) : existing.price_per_page;
  const nextFixed =
    fixed_values !== undefined ? JSON.stringify(normalizeFixedValues(fixed_values)) : existing.fixed_values_json;
  const nextOpen =
    open_fields !== undefined ? JSON.stringify(normalizeOpenFields(open_fields)) : existing.open_fields_json;
  const nextOnline = is_online !== undefined ? (is_online ? 1 : 0) : existing.is_online;
  const nextPrinter =
    printer_name !== undefined ? (printer_name ? sanitizeValue(printer_name, 120) : null) : existing.printer_name;
  const nextRange = page_range !== undefined ? sanitizeValue(page_range, 30) || '1' : existing.page_range;
  const nextCopies = copies !== undefined ? Math.max(1, Math.min(99, Number(copies) || 1)) : existing.copies;

  db.prepare(
    `UPDATE presets
     SET layout_id = ?, name = ?, price_per_page = ?, fixed_values_json = ?, open_fields_json = ?,
         is_online = ?, printer_name = ?, page_range = ?, copies = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(nextLayoutId, nextName, nextPrice, nextFixed, nextOpen, nextOnline, nextPrinter, nextRange, nextCopies, id);

  const updated = db
    .prepare(
      `SELECT p.*, ml.name AS layout_name, ml.detected_fields_json
       FROM presets p JOIN master_layouts ml ON ml.id = p.layout_id
       WHERE p.id = ?`
    )
    .get(id) as PresetRow & { layout_name: string; detected_fields_json: string };

  broadcastOwner('preset_updated', { preset_id: id });
  res.json({ preset: formatPreset(updated) });
});

// PATCH /api/admin/presets/:id/online
router.patch('/:id/online', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM presets WHERE id = ?`).get(id) as PresetRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  const nextOnline =
    req.body?.is_online !== undefined ? (req.body.is_online ? 1 : 0) : existing.is_online ? 0 : 1;

  db.prepare(`UPDATE presets SET is_online = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextOnline, id);
  broadcastOwner('preset_updated', { preset_id: id, is_online: Boolean(nextOnline) });
  res.json({ id, is_online: Boolean(nextOnline) });
});

// DELETE /api/admin/presets/:id
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const jobsRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM print_jobs WHERE preset_id = ?`)
    .get(id) as { cnt: number };

  if (jobsRow.cnt > 0) {
    res.status(409).json({
      error: `Cannot delete preset because ${jobsRow.cnt} job(s) in queue/history reference it.`,
    });
    return;
  }

  const result = db.prepare(`DELETE FROM presets WHERE id = ?`).run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  broadcastOwner('preset_updated', { preset_id: id, deleted: true });
  res.json({ ok: true });
});

// POST /api/admin/presets/:id/preview (returns generated PDF stream)
router.post('/:id/preview', async (req, res) => {
  const id = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT p.*, ml.file_path AS layout_file_path
       FROM presets p JOIN master_layouts ml ON ml.id = p.layout_id
       WHERE p.id = ?`
    )
    .get(id) as (PresetRow & { layout_file_path: string }) | undefined;

  if (!row) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  const fixedValues = JSON.parse(row.fixed_values_json) as Record<string, string>;
  const openFields = JSON.parse(row.open_fields_json) as OpenFieldDef[];
  const inputValues = (req.body?.values && typeof req.body.values === 'object' ? req.body.values : {}) as Record<
    string,
    unknown
  >;

  const { values: studentValues } = formatAndValidateOpenFields(openFields, inputValues, false);
  const resolvedValues = { ...fixedValues, ...studentValues };

  try {
    const docxBuffer = renderDocxBuffer(row.layout_file_path, resolvedValues);
    const pdfPath = await convertDocxBufferToPdf(docxBuffer, `preview_${id}`);
    const pdfBuffer = fs.readFileSync(pdfPath);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="preview_${id}.pdf"`);
    res.send(pdfBuffer);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

// POST /api/admin/presets/:id/import-excel (bulk queue from .xlsx/.csv)
router.post('/:id/import-excel', memoryUpload.single('file'), (req, res) => {
  const id = Number(req.params.id);
  const preset = db.prepare(`SELECT * FROM presets WHERE id = ?`).get(id) as PresetRow | undefined;

  if (!preset) {
    res.status(404).json({ error: 'Preset not found.' });
    return;
  }

  if (!req.file) {
    res.status(400).json({ error: 'Please upload an .xlsx or .csv file.' });
    return;
  }

  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      res.status(400).json({ error: 'The uploaded spreadsheet has no sheets.' });
      return;
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

    if (rows.length === 0) {
      res.status(400).json({ error: 'The spreadsheet contains no data rows.' });
      return;
    }

    const fixedValues = JSON.parse(preset.fixed_values_json) as Record<string, string>;
    const openFields = JSON.parse(preset.open_fields_json) as OpenFieldDef[];
    const paymentStatus = req.body?.payment_status === 'pay_later' ? 'pay_later' : 'paid';

    const insertTx = db.transaction(() => {
      const tokenCode = generateTokenCode('B');
      const totalAmount = rows.length * preset.price_per_page;
      const tokenRes = db
        .prepare(
          `INSERT INTO tokens (token_code, source, approval_status, payment_status, total_amount)
           VALUES (?, 'excel', 'approved', ?, ?)`
        )
        .run(tokenCode, paymentStatus, totalAmount);
      const tokenId = Number(tokenRes.lastInsertRowid);

      const insertJob = db.prepare(
        `INSERT INTO print_jobs (token_id, preset_id, student_values_json, resolved_values_json, primary_identifier, print_status, priority)
         VALUES (?, ?, ?, ?, ?, 'queued', 0)`
      );

      let importedCount = 0;

      for (const rawRow of rows) {
        // Case-insensitive & trimmed header matching against openFields key or label
        const normalizedRow: Record<string, unknown> = {};
        for (const [col, val] of Object.entries(rawRow)) {
          normalizedRow[col.trim().toLowerCase()] = val;
        }

        const mappedInput: Record<string, unknown> = {};
        let hasAnyValue = false;
        for (const field of openFields) {
          const val =
            normalizedRow[field.key.toLowerCase()] ??
            normalizedRow[field.label.toLowerCase()] ??
            '';
          if (String(val).trim()) hasAnyValue = true;
          mappedInput[field.key] = val;
        }

        if (!hasAnyValue) continue;

        const { values: studentValues, primaryIdentifier } = formatAndValidateOpenFields(
          openFields,
          mappedInput,
          false
        );
        const resolvedValues = { ...fixedValues, ...studentValues };

        insertJob.run(
          tokenId,
          preset.id,
          JSON.stringify(studentValues),
          JSON.stringify(resolvedValues),
          primaryIdentifier
        );
        importedCount++;
      }

      if (importedCount === 0) {
        throw new Error(
          `No matching rows found. Expected column headers matching: ${openFields
            .map((f) => f.label || f.key)
            .join(', ')}`
        );
      }

      db.prepare(`UPDATE tokens SET total_amount = ? WHERE id = ?`).run(
        importedCount * preset.price_per_page,
        tokenId
      );

      return { tokenCode, importedCount };
    });

    const { tokenCode, importedCount } = insertTx();
    broadcastOwner('queue_updated', { token_code: tokenCode, preset_id: preset.id, count: importedCount });

    res.status(201).json({
      ok: true,
      token_code: tokenCode,
      imported_count: importedCount,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

export default router;
