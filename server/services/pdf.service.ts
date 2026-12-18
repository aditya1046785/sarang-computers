import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { BIN_DIR, TEMP_PDFS_DIR } from '../config.js';
import { getSettings } from '../db.js';

const execFileAsync = promisify(execFile);

const WINDOWS_SOFFICE_CANDIDATES = [
  path.join(BIN_DIR, 'LibreOffice', 'program', 'soffice.exe'),
  path.join(BIN_DIR, 'LibreOfficePortable', 'App', 'libreoffice', 'program', 'soffice.exe'),
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
];

export function resolveLibreOfficeBinary(): string {
  const settings = getSettings();
  const configured = (settings?.libreoffice_path || '').trim();

  if (configured && configured !== 'soffice' && fs.existsSync(configured)) {
    return configured;
  }

  if (process.platform === 'win32') {
    for (const candidate of WINDOWS_SOFFICE_CANDIDATES) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return configured || 'soffice';
}

export function checkLibreOfficeAvailable(): { available: boolean; path: string } {
  const bin = resolveLibreOfficeBinary();
  if (path.isAbsolute(bin)) {
    return { available: fs.existsSync(bin), path: bin };
  }
  return { available: true, path: bin }; // Assume in PATH until invocation proves otherwise
}

// Strict sequential mutex (concurrency = 1) so LibreOffice headless never collides
let conversionChain: Promise<unknown> = Promise.resolve();

async function convertDocxBufferInternal(docxBuffer: Buffer, filePrefix = 'job'): Promise<string> {
  fs.mkdirSync(TEMP_PDFS_DIR, { recursive: true });

  const id = `${filePrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const tempDocxPath = path.join(TEMP_PDFS_DIR, `${id}.docx`);
  const expectedPdfPath = path.join(TEMP_PDFS_DIR, `${id}.pdf`);
  const userProfileDir = path.join(os.tmpdir(), `printflow_lo_${crypto.randomBytes(4).toString('hex')}`);

  fs.writeFileSync(tempDocxPath, docxBuffer);
  fs.mkdirSync(userProfileDir, { recursive: true });

  const soffice = resolveLibreOfficeBinary();
  const userInstallUri = pathToFileURL(userProfileDir).href;

  try {
    await execFileAsync(
      soffice,
      [
        `-env:UserInstallation=${userInstallUri}`,
        '--headless',
        '--norestore',
        '--nofirststartwizard',
        '--convert-to',
        'pdf',
        '--outdir',
        TEMP_PDFS_DIR,
        tempDocxPath,
      ],
      {
        timeout: 30_000,
        windowsHide: true,
      }
    );

    if (!fs.existsSync(expectedPdfPath)) {
      throw new Error('LibreOffice finished without producing a PDF file.');
    }

    return expectedPdfPath;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`PDF conversion failed (${soffice}): ${message}`);
  } finally {
    // Always remove temporary docx & isolated LibreOffice profile
    try {
      if (fs.existsSync(tempDocxPath)) fs.unlinkSync(tempDocxPath);
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userProfileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

export function convertDocxBufferToPdf(docxBuffer: Buffer, filePrefix = 'job'): Promise<string> {
  const next = conversionChain.then(
    () => convertDocxBufferInternal(docxBuffer, filePrefix),
    () => convertDocxBufferInternal(docxBuffer, filePrefix)
  );
  conversionChain = next.catch(() => undefined);
  return next;
}

/**
 * Cleans up generated PDFs & stray docx files older than maxAgeHours (default 24h).
 */
export function cleanupOldTempPdfs(maxAgeHours = 24): number {
  if (!fs.existsSync(TEMP_PDFS_DIR)) return 0;
  const cutoff = Date.now() - maxAgeHours * 60 * 60 * 1000;
  let removed = 0;

  for (const entry of fs.readdirSync(TEMP_PDFS_DIR)) {
    const fullPath = path.join(TEMP_PDFS_DIR, entry);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && stat.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
        removed++;
      }
    } catch {
      // ignore locked files
    }
  }
  return removed;
}
