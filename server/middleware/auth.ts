import type { Request, Response, NextFunction } from 'express';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Strictly blocks any request coming through Cloudflare Tunnel / proxy / non-loopback socket.
 */
export function requireLocalAdmin(req: Request, res: Response, next: NextFunction): void {
  const remoteIp = req.socket.remoteAddress || '';
  const hasCfHeader = Boolean(
    req.headers['cf-connecting-ip'] ||
      req.headers['cf-ray'] ||
      req.headers['cf-visitor'] ||
      req.headers['x-forwarded-for']
  );
  const hostname = (req.hostname || '').toLowerCase();

  if (!LOOPBACK_IPS.has(remoteIp) || hasCfHeader || !LOOPBACK_HOSTS.has(hostname)) {
    res.status(403).json({
      error: 'Admin access is restricted to the local shop computer (localhost / 127.0.0.1).',
    });
    return;
  }

  next();
}

/**
 * Resolves the real client IP for rate limiting & audit logging.
 */
export function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (rateBuckets.get(ip) || []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      const retryAfterSec = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({
        error: `Too many submissions. Please wait ${Math.max(1, retryAfterSec)}s and try again.`,
      });
      return;
    }

    timestamps.push(now);
    rateBuckets.set(ip, timestamps);
    next();
  };
}
