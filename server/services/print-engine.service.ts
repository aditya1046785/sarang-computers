import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, getSettings } from '../db.js';
import { renderDocxBuffer } from './docx.service.js';
import { convertDocxBufferToPdf } from './pdf.service.js';
import { getSumatraPath } from './system.service.js';
import { broadcastOwner, broadcastToken } from './sse.service.js';

const execFileAsync = promisify(execFile);

export interface EngineState {
  isPaused: boolean;
  isProcessing: boolean;
  activeBatchPresetId: number | null;
  activeBatchTotal: number;
  activeBatchDone: number;
  currentJobId: number | null;
  currentTokenCode: string | null;
  currentPresetName: string | null;
  lastError: string | null;
}

const state: EngineState = {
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

let kickScheduled = false;

export function getEngineState(): EngineState {
  return { ...state };
}

function emitEngineState(): void {
  broadcastOwner('engine_status', getEngineState());
}

/**
 * Startup Crash Recovery: requeue any jobs left mid-flight when process crashed.
 */
export function recoverStuckJobs(): number {
  const result = db
    .prepare(
      `UPDATE print_jobs
       SET print_status = 'queued',
           error_message = 'Recovered after restart'
       WHERE print_status IN ('converting', 'printing')`
    )
    .run();
  return result.changes;
}

export function pauseEngine(): EngineState {
  state.isPaused = true;
  emitEngineState();
  return getEngineState();
}

export function resumeEngine(): EngineState {
  state.isPaused = false;
  state.lastError = null;
  emitEngineState();
  kickEngine();
  return getEngineState();
}

export function startBatchForPreset(presetId: number, testFirst = false): EngineState {
  if (testFirst) {
    // Bump only the oldest queued job for this preset to priority 50
    const firstJob = db
      .prepare(
        `SELECT id FROM print_jobs
         WHERE preset_id = ? AND print_status = 'queued'
         ORDER BY priority DESC, id ASC
         LIMIT 1`
      )
      .get(presetId) as { id: number } | undefined;

    if (firstJob) {
      db.prepare(`UPDATE print_jobs SET priority = 50 WHERE id = ?`).run(firstJob.id);
    }
    state.isPaused = false;
    state.lastError = null;
    emitEngineState();
    kickEngine();
    return getEngineState();
  }

  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM print_jobs WHERE preset_id = ? AND print_status = 'queued'`)
    .get(presetId) as { cnt: number };

  state.activeBatchPresetId = presetId;
  state.activeBatchTotal = countRow.cnt;
  state.activeBatchDone = 0;
  state.isPaused = false;
  state.lastError = null;
  emitEngineState();
  kickEngine();
  return getEngineState();
}

export function stopBatch(): EngineState {
  state.activeBatchPresetId = null;
  state.activeBatchTotal = 0;
  state.activeBatchDone = 0;
  emitEngineState();
  return getEngineState();
}

export function kickEngine(): void {
  if (kickScheduled || state.isProcessing) return;
  kickScheduled = true;
  setImmediate(() => {
    kickScheduled = false;
    void processLoop();
  });
}

interface CandidateJob {
  id: number;
  token_id: number;
  token_code: string;
  preset_id: number;
  preset_name: string;
  layout_file_path: string;
  resolved_values_json: string;
  printer_name: string | null;
  page_range: string;
  copies: number;
  priority: number;
}

function findNextJob(): CandidateJob | undefined {
  // Always honor priority 100 (Print Now) & priority 50 (single manual Print)
  // even when batch is idle or paused? Note: when engine is paused after an error,
  // we stop all printing until resumed.
  if (state.isPaused) return undefined;

  const baseSelect = `
    SELECT
      j.id,
      j.token_id,
      t.token_code,
      j.preset_id,
      p.name AS preset_name,
      ml.file_path AS layout_file_path,
      j.resolved_values_json,
      p.printer_name,
      p.page_range,
      p.copies,
      j.priority
    FROM print_jobs j
    JOIN tokens t ON t.id = j.token_id
    JOIN presets p ON p.id = j.preset_id
    JOIN master_layouts ml ON ml.id = p.layout_id
  `;

  // 1. High-priority interrupt (Print Now = 100) or single manual Print (= 50)
  const urgent = db
    .prepare(
      `${baseSelect}
       WHERE j.print_status = 'queued' AND j.priority >= 50
       ORDER BY j.priority DESC, j.id ASC
       LIMIT 1`
    )
    .get() as CandidateJob | undefined;

  if (urgent) return urgent;

  // 2. Active batch category (priority = 0)
  if (state.activeBatchPresetId !== null) {
    const batchJob = db
      .prepare(
        `${baseSelect}
         WHERE j.print_status = 'queued' AND j.preset_id = ?
         ORDER BY j.priority DESC, j.id ASC
         LIMIT 1`
      )
      .get(state.activeBatchPresetId) as CandidateJob | undefined;

    if (batchJob) return batchJob;

    // Batch completed!
    state.activeBatchPresetId = null;
    state.activeBatchTotal = 0;
    state.activeBatchDone = 0;
    emitEngineState();
  }

  return undefined;
}

async function sendPdfToPrinter(
  pdfPath: string,
  printerName: string | null,
  pageRange: string,
  copies: number
): Promise<void> {
  const sumatraPath = getSumatraPath();
  const settings = getSettings();
  const targetPrinter = (printerName || settings.default_printer || '').trim();
  const safeCopies = Math.max(1, Math.min(99, Number(copies) || 1));
  const safeRange = (pageRange || '1').trim().toLowerCase();

  // On Windows with SumatraPDF.exe bundled -> real silent printing
  if (process.platform === 'win32' && fs.existsSync(sumatraPath)) {
    const printSettings = safeRange === 'all' ? `${safeCopies}x` : `${safeRange},${safeCopies}x`;
    const args: string[] = [];
    if (targetPrinter) {
      args.push('-print-to', targetPrinter);
    } else {
      args.push('-print-to-default');
    }
    args.push('-print-settings', printSettings, '-silent', pdfPath);

    await execFileAsync(sumatraPath, args, {
      timeout: 30_000,
      windowsHide: true,
    });
    return;
  }

  if (process.platform === 'win32' && !fs.existsSync(sumatraPath)) {
    throw new Error(
      `SumatraPDF.exe not found at ${sumatraPath}. Please place portable SumatraPDF.exe inside /bin.`
    );
  }

  // Non-Windows development environment: simulate brief printing delay
  await new Promise((resolve) => setTimeout(resolve, 600));
}

function notifyJobUpdate(jobId: number, tokenCode: string, status: string, errorMessage?: string | null): void {
  const payload = {
    job_id: jobId,
    token_code: tokenCode,
    print_status: status,
    error_message: errorMessage ?? null,
    timestamp: Date.now(),
  };
  broadcastOwner('job_updated', payload);
  broadcastToken(tokenCode, 'job_updated', payload);
}

async function processLoop(): Promise<void> {
  if (state.isProcessing) return;
  state.isProcessing = true;

  try {
    while (!state.isPaused) {
      const job = findNextJob();
      if (!job) break;

      state.currentJobId = job.id;
      state.currentTokenCode = job.token_code;
      state.currentPresetName = job.preset_name;
      emitEngineState();

      try {
        // 1. Mark converting
        db.prepare(`UPDATE print_jobs SET print_status = 'converting', error_message = NULL WHERE id = ?`).run(job.id);
        notifyJobUpdate(job.id, job.token_code, 'converting');

        const resolvedValues = JSON.parse(job.resolved_values_json) as Record<string, string>;
        const docxBuffer = renderDocxBuffer(job.layout_file_path, resolvedValues);
        const pdfPath = await convertDocxBufferToPdf(docxBuffer, `job_${job.id}`);

        // 2. Mark printing
        db.prepare(`UPDATE print_jobs SET print_status = 'printing' WHERE id = ?`).run(job.id);
        notifyJobUpdate(job.id, job.token_code, 'printing');

        // 3. Execute silent print
        await sendPdfToPrinter(pdfPath, job.printer_name, job.page_range, job.copies);

        // 4. Mark printed
        db.prepare(
          `UPDATE print_jobs SET print_status = 'printed', printed_at = CURRENT_TIMESTAMP, error_message = NULL WHERE id = ?`
        ).run(job.id);
        notifyJobUpdate(job.id, job.token_code, 'printed');

        if (state.activeBatchPresetId === job.preset_id) {
          state.activeBatchDone += 1;
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        db.prepare(`UPDATE print_jobs SET print_status = 'failed', error_message = ? WHERE id = ?`).run(
          message,
          job.id
        );
        state.isPaused = true;
        state.lastError = `Job #${job.id} (${job.token_code}): ${message}`;
        notifyJobUpdate(job.id, job.token_code, 'failed', message);
        broadcastOwner('engine_error', { job_id: job.id, token_code: job.token_code, message });
      } finally {
        state.currentJobId = null;
        state.currentTokenCode = null;
        state.currentPresetName = null;
        emitEngineState();
      }
    }
  } finally {
    state.isProcessing = false;
    emitEngineState();
  }
}
