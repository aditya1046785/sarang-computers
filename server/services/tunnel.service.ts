import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { BIN_DIR } from '../config.js';
import { getSettings } from '../db.js';
import { broadcastOwner } from './sse.service.js';

export type TunnelState = 'stopped' | 'starting' | 'running' | 'error';

let child: ChildProcess | null = null;
let state: TunnelState = 'stopped';
let lastError: string | null = null;
let startedAt: number | null = null;
let lastLogs: string[] = [];

function resolveCloudflaredBinary(): string {
  const bundled = path.join(BIN_DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (fs.existsSync(bundled)) return bundled;
  return process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
}

function pushLog(line: string): void {
  const trimmed = line.trim();
  if (!trimmed) return;
  lastLogs.push(`[${new Date().toLocaleTimeString()}] ${trimmed}`);
  if (lastLogs.length > 40) lastLogs = lastLogs.slice(-40);

  if (
    state === 'starting' &&
    /registered tunnel connection|connection registered|serving/i.test(trimmed)
  ) {
    state = 'running';
    emitStatus();
  }
}

export function getTunnelStatus() {
  const settings = getSettings();
  return {
    state,
    running: state === 'running' || state === 'starting',
    subdomain_url: settings.subdomain_url || '',
    tunnel_name: settings.tunnel_name || '',
    last_error: lastError,
    started_at: startedAt,
    logs: lastLogs.slice(-15),
    binary_path: resolveCloudflaredBinary(),
  };
}

function emitStatus(): void {
  broadcastOwner('tunnel_status', getTunnelStatus());
}

export function startTunnel(): { ok: boolean; status: ReturnType<typeof getTunnelStatus>; message?: string } {
  if (child) {
    return { ok: true, status: getTunnelStatus(), message: 'Tunnel is already running' };
  }

  const settings = getSettings();
  const bin = resolveCloudflaredBinary();
  const args: string[] = ['tunnel'];

  if (settings.tunnel_config_path && settings.tunnel_config_path.trim()) {
    args.push('--config', settings.tunnel_config_path.trim());
  }

  args.push('run');

  if (settings.tunnel_name && settings.tunnel_name.trim()) {
    args.push(settings.tunnel_name.trim());
  }

  lastError = null;
  state = 'starting';
  startedAt = Date.now();
  lastLogs = [];
  emitStatus();

  try {
    child = spawn(bin, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout?.on('data', (chunk: Buffer) => pushLog(chunk.toString('utf8')));
    child.stderr?.on('data', (chunk: Buffer) => pushLog(chunk.toString('utf8')));

    child.on('error', (err) => {
      lastError = `Failed to start cloudflared (${bin}): ${err.message}`;
      state = 'error';
      child = null;
      startedAt = null;
      emitStatus();
    });

    child.on('exit', (code, signal) => {
      if (state !== 'stopped') {
        lastError =
          code && code !== 0
            ? `cloudflared exited with code ${code}`
            : signal
              ? `cloudflared terminated (${signal})`
              : null;
        state = code && code !== 0 ? 'error' : 'stopped';
      }
      child = null;
      startedAt = null;
      emitStatus();
    });

    return { ok: true, status: getTunnelStatus() };
  } catch (err: unknown) {
    lastError = err instanceof Error ? err.message : String(err);
    state = 'error';
    child = null;
    startedAt = null;
    emitStatus();
    return { ok: false, status: getTunnelStatus(), message: lastError };
  }
}

export function stopTunnel(): ReturnType<typeof getTunnelStatus> {
  state = 'stopped';
  lastError = null;
  startedAt = null;

  if (child) {
    const proc = child;
    child = null;
    try {
      proc.kill('SIGTERM');
    } catch {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    }
  }

  emitStatus();
  return getTunnelStatus();
}
