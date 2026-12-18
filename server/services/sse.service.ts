import type { Response } from 'express';

const ownerClients = new Set<Response>();
const tokenClients = new Map<string, Set<Response>>();

function writeEvent(res: Response, event: string, data: unknown): void {
  try {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Ignore broken pipe; cleanup happens on 'close'
  }
}

export function addOwnerClient(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  ownerClients.add(res);
  writeEvent(res, 'connected', { ok: true, timestamp: Date.now() });

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      ownerClients.delete(res);
    }
  }, 20000);

  res.on('close', () => {
    clearInterval(heartbeat);
    ownerClients.delete(res);
  });
}

export function addTokenClient(tokenCode: string, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const key = tokenCode.toUpperCase();
  if (!tokenClients.has(key)) {
    tokenClients.set(key, new Set());
  }
  tokenClients.get(key)!.add(res);
  writeEvent(res, 'connected', { token_code: key, timestamp: Date.now() });

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      tokenClients.get(key)?.delete(res);
    }
  }, 20000);

  res.on('close', () => {
    clearInterval(heartbeat);
    const set = tokenClients.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) tokenClients.delete(key);
    }
  });
}

export function broadcastOwner(event: string, data: unknown): void {
  for (const res of ownerClients) {
    writeEvent(res, event, data);
  }
}

export function broadcastToken(tokenCode: string, event: string, data: unknown): void {
  const key = tokenCode.toUpperCase();
  const set = tokenClients.get(key);
  if (!set) return;
  for (const res of set) {
    writeEvent(res, event, data);
  }
}

export function getConnectedCounts(): { owner: number; tokens: number } {
  let tokenCount = 0;
  for (const set of tokenClients.values()) tokenCount += set.size;
  return { owner: ownerClients.size, tokens: tokenCount };
}
