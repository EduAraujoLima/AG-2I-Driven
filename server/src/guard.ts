import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

const digest = (s: string) => createHash('sha256').update(s).digest();

export function requirePassword(password: string | undefined): RequestHandler {
  const expected = password ? digest(password) : null;
  return (req, res, next) => {
    if (!expected) {
      res.status(503).json({ error: 'not-configured' });
      return;
    }
    const given = req.header('x-app-password');
    if (!given || !timingSafeEqual(digest(given), expected)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}

/** Teto global (a POC tem um dono só): `max` pedidos por janela deslizante de `windowMs`. */
export function rateLimit(max: number, windowMs: number): RequestHandler {
  const hits: number[] = [];
  return (_req, res, next) => {
    const now = Date.now();
    while (hits.length > 0 && hits[0] <= now - windowMs) hits.shift();
    if (hits.length >= max) {
      res.status(429).json({ error: 'rate-limited' });
      return;
    }
    hits.push(now);
    next();
  };
}
