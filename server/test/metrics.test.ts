import { describe, expect, it, vi } from 'vitest';
import { logRun, RunMetrics } from '../src/metrics.js';

describe('RunMetrics', () => {
  it('conta eventos por tipo e soma tokens', () => {
    const m = new RunMetrics('lesson', 'modelo-x');
    m.event('A');
    m.event('A');
    m.event('B');
    m.usage(10, 5);
    const s = m.summary();
    expect(s.counts).toEqual({ A: 2, B: 1 });
    expect(s.tokens).toEqual({ input: 10, output: 5 });
    expect(s.firstEventMs).toBeTypeOf('number');
    expect(s.agent).toBe('lesson');
    expect(s.model).toBe('modelo-x');
  });
  it('logRun escreve uma linha JSON com a chave run', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logRun(new RunMetrics('copilot', 'm').summary());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0][0] as string).run.agent).toBe('copilot');
    spy.mockRestore();
  });
});
