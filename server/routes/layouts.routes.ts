import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { db } from '../db.js';
import { LAYOUTS_DIR } from '../config.js';
import { extractTagsFromDocx, humanizeTag, resolveLayoutPath } from '../services/docx.service.js';
import type { MasterLayoutRow } from '../types.js';

const router = Router();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(LAYOUTS_DIR, { recursive: true });
    cb(null, LAYOUTS_DIR);
  },
  filename: (_req, _file, cb) => {
    cb(null, `layout_${crypto.randomUUID()}.docx`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.docx') {
      cb(new Error('Only .docx files are supported.'));
      return;
    }
    cb(null, true);
  },
});

function formatLayout(row: MasterLayoutRow) {
  let detectedFields: string[] = [];
  try {
    detectedFields = JSON.parse(row.detected_fields_json);
  } catch {
    detectedFields = [];
  }
  const usageRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM presets WHERE layout_id = ?`)
    .get(row.id) as { cnt: number };

  return {
    ...row,
    detected_fields: detectedFields,
    suggested_labels: Object.fromEntries(detectedFields.map((k) => [k, humanizeTag(k)])),
    preset_count: usageRow.cnt,
  };
}

// GET /api/admin/layouts
router.get('/', (_req, res) => {
  const rows = db.prepare(`SELECT * FROM master_layouts ORDER BY id DESC`).all() as MasterLayoutRow[];
  res.json({ layouts: rows.map(formatLayout) });
});

// POST /api/admin/layouts (multipart .docx)
router.post('/', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please upload a .docx file under field name "file".' });
    return;
  }

  const relativePath = req.file.filename;
  const fullPath = resolveLayoutPath(relativePath);
  const rawName = String(req.body?.name || '').trim();
  const baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
  const layoutName = rawName || baseName || 'Untitled Layout';

  try {
    const detectedFields = extractTagsFromDocx(fullPath);
    const result = db
      .prepare(
        `INSERT INTO master_layouts (name, file_path, detected_fields_json)
         VALUES (?, ?, ?)`
      )
      .run(layoutName, relativePath, JSON.stringify(detectedFields));

    const created = db
      .prepare(`SELECT * FROM master_layouts WHERE id = ?`)
      .get(result.lastInsertRowid) as MasterLayoutRow;

    res.status(201).json({ layout: formatLayout(created) });
  } catch (err: unknown) {
    try {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // ignore
    }
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: `Could not parse .docx template: ${message}` });
  }
});

// PUT /api/admin/layouts/:id/replace (replace underlying .docx file in-place)
router.put('/:id/replace', upload.single('file'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM master_layouts WHERE id = ?`).get(id) as MasterLayoutRow | undefined;

  if (!existing) {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(404).json({ error: 'Master layout not found.' });
    return;
  }

  if (!req.file) {
    res.status(400).json({ error: 'Please upload a replacement .docx file.' });
    return;
  }

  const newRelativePath = req.file.filename;
  const newFullPath = resolveLayoutPath(newRelativePath);
  const newName = String(req.body?.name || '').trim() || existing.name;

  try {
    const detectedFields = extractTagsFromDocx(newFullPath);
    db.prepare(
      `UPDATE master_layouts
       SET name = ?, file_path = ?, detected_fields_json = ?
       WHERE id = ?`
    ).run(newName, newRelativePath, JSON.stringify(detectedFields), id);

    // Clean up previous file safely
    try {
      const oldFullPath = resolveLayoutPath(existing.file_path);
      if (fs.existsSync(oldFullPath)) fs.unlinkSync(oldFullPath);
    } catch {
      // ignore
    }

    const updated = db.prepare(`SELECT * FROM master_layouts WHERE id = ?`).get(id) as MasterLayoutRow;
    res.json({ layout: formatLayout(updated) });
  } catch (err: unknown) {
    try {
      if (fs.existsSync(newFullPath)) fs.unlinkSync(newFullPath);
    } catch {
      // ignore
    }
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: `Could not parse replacement .docx: ${message}` });
  }
});

// DELETE /api/admin/layouts/:id
router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM master_layouts WHERE id = ?`).get(id) as MasterLayoutRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Master layout not found.' });
    return;
  }

  const usage = db
    .prepare(`SELECT COUNT(*) AS cnt FROM presets WHERE layout_id = ?`)
    .get(id) as { cnt: number };

  if (usage.cnt > 0) {
    res.status(409).json({
      error: `Cannot delete: ${usage.cnt} saved preset(s) still use this layout.`,
    });
    return;
  }

  db.prepare(`DELETE FROM master_layouts WHERE id = ?`).run(id);
  try {
    const fullPath = resolveLayoutPath(existing.file_path);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore
  }

  res.json({ ok: true });
});

export default router;
