import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve project root reliably in both tsx (server/) and compiled (dist/server/)
function resolveProjectRoot(): string {
  const candidates = [
    path.resolve(__dirname, '..'),
    path.resolve(__dirname, '../..'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return process.cwd();
}

export const ROOT_DIR = resolveProjectRoot();
export const DATA_DIR = process.env.PRINTFLOW_DATA_DIR
  ? path.resolve(process.env.PRINTFLOW_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const LAYOUTS_DIR = path.join(DATA_DIR, 'layouts');
export const TEMP_PDFS_DIR = path.join(DATA_DIR, 'temp_pdfs');
export const BIN_DIR = process.env.PRINTFLOW_BIN_DIR
  ? path.resolve(process.env.PRINTFLOW_BIN_DIR)
  : path.join(ROOT_DIR, 'bin');
export const DB_PATH = path.join(DATA_DIR, 'printflow.db');
export const CLIENT_DIST_DIR = process.env.PRINTFLOW_CLIENT_DIR
  ? path.resolve(process.env.PRINTFLOW_CLIENT_DIR)
  : path.join(ROOT_DIR, 'client', 'dist');

export const PORT = Number(process.env.PORT || 4000);
export const HOST = process.env.HOST || '127.0.0.1';

export function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(LAYOUTS_DIR, { recursive: true });
  fs.mkdirSync(TEMP_PDFS_DIR, { recursive: true });
  fs.mkdirSync(BIN_DIR, { recursive: true });
}
