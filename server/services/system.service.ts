import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BIN_DIR } from '../config.js';
import { checkLibreOfficeAvailable } from './pdf.service.js';

const execFileAsync = promisify(execFile);

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
  status: string;
  driverName?: string;
}

export async function listSystemPrinters(): Promise<PrinterInfo[]> {
  if (process.platform !== 'win32') {
    return [
      {
        name: 'Simulated Printer (Dev Mode)',
        isDefault: true,
        status: 'ready',
        driverName: 'PrintFlow Virtual Driver',
      },
    ];
  }

  try {
    const psScript =
      'Get-Printer | Select-Object Name, PrinterStatus, DriverName, Default | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 10_000, windowsHide: true }
    );

    const trimmed = stdout.trim();
    if (!trimmed) return [];

    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed) ? parsed : [parsed];

    return items
      .filter((item) => item && item.Name)
      .map((item) => ({
        name: String(item.Name),
        isDefault: Boolean(item.Default),
        status: String(item.PrinterStatus ?? 'Unknown'),
        driverName: item.DriverName ? String(item.DriverName) : undefined,
      }));
  } catch {
    // Fallback to wmic-free empty list with clear error handled by UI
    return [];
  }
}

export function getSumatraPath(): string {
  return path.join(BIN_DIR, 'SumatraPDF.exe');
}

export function getSystemDiagnostics() {
  const sumatraPath = getSumatraPath();
  const sumatraAvailable = fs.existsSync(sumatraPath);
  const lo = checkLibreOfficeAvailable();

  return {
    platform: process.platform,
    is_windows: process.platform === 'win32',
    sumatra_available: sumatraAvailable,
    sumatra_path: sumatraPath,
    libreoffice_available: lo.available,
    libreoffice_path: lo.path,
  };
}
