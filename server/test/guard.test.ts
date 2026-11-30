import { describe, expect, it } from 'vitest';
import { rateLimit, requirePassword } from '../src/guard.js';

function call(handler: any, headers: Record<string, string> = {}) {
  const res: any = { statusCode: 200, body: undefined, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; return this; } };
  let nexted = false;
  handler({ header: (n: string) => headers[n.toLowerCase()], ip: '1.1.1.1' }, res, () => { nexted = true; });
  return { res, nexted };
}

describe('requirePassword', () => {
  it('sem header devolve 401', () => {
    const { res, nexted } = call(requirePassword('s3'));
    expect(res.statusCode).toBe(401);
    expect(nexted).toBe(false);
  });
  it('senha errada devolve 401', () => {
    expect(call(requirePassword('s3'), { 'x-app-password': 'nope' }).res.statusCode).toBe(401);
  });
  it('senha certa segue', () => {
    expect(call(requirePassword('s3'), { 'x-app-password': 's3' }).nexted).toBe(true);
  });
  it('sem senha configurada devolve 503', () => {
    const { res } = call(requirePassword(undefined), { 'x-app-password': 'x' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: 'not-configured' });
  });
});

describe('rateLimit', () => {
  it('a terceira chamada na janela é 429', () => {
    const h = rateLimit(2, 1000);
    expect(call(h).nexted).toBe(true);
    expect(call(h).nexted).toBe(true);
    const third = call(h);
    expect(third.res.statusCode).toBe(429);
    expect(third.res.body).toEqual({ error: 'rate-limited' });
  });
});
