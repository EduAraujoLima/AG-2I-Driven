import { describe, expect, it } from 'vitest';
import { runLessonAgent } from '../src/agents/lesson.js';
import { FakeLlm } from '../src/llm/fake.js';
import { RunMetrics } from '../src/metrics.js';
import { collector, done, input, replay, text, tool } from './helpers/fake-turns.js';

const signal = () => new AbortController().signal;
const metrics = () => new RunMetrics('lesson', 'fake');
const ask = { topic: 'Fotossíntese', audience: 'adultos', screens: 3 };

async function run(llm: FakeLlm, inp: any) {
  const c = collector();
  await runLessonAgent(inp, llm, c.emit, signal(), metrics());
  return c;
}

describe('runLessonAgent — roteiro', () => {
  it('gera o roteiro e termina pedindo aprovação', async () => {
    const llm = new FakeLlm([
      [text('Montando o roteiro'), ...tool('set_title', { title: 'Fotossíntese' }), ...tool('add_objective', { text: 'Explicar' }), ...tool('add_objective', { text: 'Aplicar' }),
        ...tool('add_outline_item', { title: 'A', goal: 'g' }), ...tool('add_outline_item', { title: 'B', goal: 'g' }), ...tool('add_outline_item', { title: 'C', goal: 'g' }), done('tool')],
      [done('end')],
    ]);
    const c = await run(llm, input({ forwardedProps: ask }));
    const types = c.types();
    expect(types.slice(0, 3)).toEqual(['RUN_STARTED', 'STATE_SNAPSHOT', 'STEP_STARTED']);
    expect(types.slice(-3)).toEqual(['STATE_DELTA', 'STEP_FINISHED', 'RUN_FINISHED']);
    expect(types).toContain('TEXT_MESSAGE_CONTENT');
    const state = replay(c.events);
    expect(state.outline).toHaveLength(3);
    expect(state.objectives).toEqual(['Explicar', 'Aplicar']);
    expect(state.title).toBe('Fotossíntese');
    expect(state.phase).toBe('awaiting-approval');
    expect((c.events.at(-1) as any).outcome).toEqual({ type: 'interrupt', interrupts: [{ id: 'approve-outline', reason: 'outline-approval', message: expect.any(String) }] });
    // o 2º turno recebeu as respostas das ferramentas
    expect(llm.calls[1].messages.filter((m) => m.role === 'tool')).toHaveLength(6);
  });

  it('recusa número de telas fora de 3–6', async () => {
    const llm = new FakeLlm([]);
    const c = await run(llm, input({ forwardedProps: { topic: 'x', screens: 9 } }));
    expect(c.types()).toEqual(['RUN_STARTED', 'RUN_ERROR']);
    expect((c.events[1] as any).message).toBe('invalid-request');
    expect(llm.calls).toHaveLength(0);
  });

  it('max_tokens vira RUN_ERROR llm-max_tokens', async () => {
    const c = await run(new FakeLlm([[text('...'), done('max_tokens')]]), input({ forwardedProps: ask }));
    expect(c.events.at(-1)).toMatchObject({ type: 'RUN_ERROR', message: 'llm-max_tokens' });
  });
});

const outline = [
  { screenId: 's-1', title: 'Luz', goal: 'g1' },
  { screenId: 's-2', title: 'Água', goal: 'g2' },
];
const resolved = (payload: unknown) => input({ resume: [{ interruptId: 'approve-outline', status: 'resolved', payload }] });

describe('runLessonAgent — preenchimento', () => {
  it('preenche cada tela com blocos e streaming do texto', async () => {
    const para = (t: string) => tool('add_block', { block: { type: 'paragraph', text: t } }, 4);
    const llm = new FakeLlm([
      [...para('Primeiro parágrafo da luz'), ...tool('add_block', { block: { type: 'callout', text: 'Destaque' } }), done('tool')],
      [done('end')],
      [...para('Água entra pela raiz'), ...para('E sobe pelo caule'), done('tool')],
      [done('end')],
    ]);
    const c = await run(llm, resolved({ title: 'Fotossíntese', objectives: ['x'], outline }));
    const state = replay(c.events);
    expect(state.phase).toBe('done');
    expect(state.screens.map((s: any) => s.blocks.length)).toEqual([2, 2]);
    expect(state.screens[0].blocks.every((b: any) => typeof b.id === 'string')).toBe(true);
    expect(state.screens[0].blocks[0].text).toBe('Primeiro parágrafo da luz');
    const deltas = c.events.filter((e: any) => e.type === 'STATE_DELTA').map((e: any) => e.delta).flat();
    const firstPartial = deltas.findIndex((op: any) => op.op === 'replace' && op.path === '/screens/0/blocks/0/text');
    const finalBlock = deltas.findIndex((op: any) => op.op === 'replace' && op.path === '/screens/0/blocks/0');
    expect(firstPartial).toBeGreaterThanOrEqual(0);
    expect(firstPartial).toBeLessThan(finalBlock);
    expect(c.types().filter((t) => t === 'STEP_STARTED')).toHaveLength(2);
    expect((c.events.at(-1) as any).outcome).toEqual({ type: 'success' });
  });

  it('roteiro vazio é recusado sem chamar o LLM', async () => {
    const llm = new FakeLlm([]);
    const c = await run(llm, resolved({ title: 'x', objectives: [], outline: [] }));
    expect(c.types()).toEqual(['RUN_STARTED', 'RUN_ERROR']);
    expect((c.events[1] as any).message).toBe('invalid-outline');
    expect(llm.calls).toHaveLength(0);
  });

  it('cancelar volta a ociosa sem chamar o LLM', async () => {
    const llm = new FakeLlm([]);
    const c = await run(llm, input({ resume: [{ interruptId: 'approve-outline', status: 'cancelled' }] }));
    const delta = c.events.find((e: any) => e.type === 'STATE_DELTA') as any;
    expect(delta.delta).toEqual([{ op: 'replace', path: '/phase', value: 'idle' }]);
    expect((c.events.at(-1) as any).outcome).toEqual({ type: 'success' });
    expect(llm.calls).toHaveLength(0);
  });

  it('bloco inválido é removido e o run termina com sucesso', async () => {
    const llm = new FakeLlm([
      [...tool('add_block', { block: { type: 'video', text: 'x' } }), ...tool('add_block', { block: { type: 'heading', text: 'Ok' } }), done('tool')],
      [done('end')],
    ]);
    const c = await run(llm, resolved({ title: 'x', objectives: [], outline: [outline[0]] }));
    const state = replay(c.events);
    expect(state.screens[0].blocks).toEqual([{ id: expect.any(String), type: 'heading', text: 'Ok' }]);
    expect((c.events.at(-1) as any).outcome).toEqual({ type: 'success' });
    expect(llm.calls[1].messages.filter((m) => m.role === 'tool').map((m: any) => m.content)[0]).toMatch(/^erro/);
  });
});
