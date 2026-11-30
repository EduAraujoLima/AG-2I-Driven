import { describe, expect, it } from 'vitest';
import { runCopilotAgent } from '../src/agents/copilot.js';
import { runLessonAgent } from '../src/agents/lesson.js';
import { DemoLlm } from '../src/llm/demo.js';
import { RunMetrics } from '../src/metrics.js';
import { collector, input, replay } from './helpers/fake-turns.js';

describe('DemoLlm', () => {
  it('faz roteiro e preenchimento completos', async () => {
    const llm = new DemoLlm(0);
    const c1 = collector();
    await runLessonAgent(input({ forwardedProps: { topic: 'Água', screens: 3 } }), llm, c1.emit, new AbortController().signal, new RunMetrics('lesson', 'demo'));
    const s1 = replay(c1.events);
    expect(s1.outline).toHaveLength(3);
    const c2 = collector();
    await runLessonAgent(input({ resume: [{ interruptId: 'approve-outline', status: 'resolved', payload: { title: s1.title, objectives: s1.objectives, outline: s1.outline } }] }), llm, c2.emit, new AbortController().signal, new RunMetrics('lesson', 'demo'));
    const s2 = replay(c2.events);
    expect(s2.phase).toBe('done');
    expect(s2.screens.every((s: any) => s.blocks.length >= 2)).toBe(true);
    const types = s2.screens.flatMap((s: any) => s.blocks.map((b: any) => b.type));
    expect(types).toContain('table');
    expect(types).toContain('chart');
  });

  it('copiloto chama update_block com um id real da aula', async () => {
    const lesson = { title: 'A', objectives: [], outline: [], phase: 'done', screens: [{ id: 's-1', title: 'T', blocks: [{ id: 'b-9', type: 'paragraph', text: 'x' }] }] };
    const c = collector();
    await runCopilotAgent(input({ state: lesson, tools: [{ name: 'update_block', description: 'd', parameters: {} }], messages: [{ id: 'u', role: 'user', content: 'melhore' }] }), new DemoLlm(0), c.emit, new AbortController().signal, new RunMetrics('copilot', 'demo'));
    const args = JSON.parse(c.events.filter((e: any) => e.type === 'TOOL_CALL_ARGS').map((e: any) => e.delta).join(''));
    expect(args).toMatchObject({ screenId: 's-1', blockId: 'b-9', block: { type: 'paragraph' } });
  });
});
