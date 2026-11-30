import { describe, expect, it } from 'vitest';
import { toLlmMessages } from '../src/agents/convert.js';
import { runCopilotAgent } from '../src/agents/copilot.js';
import { FakeLlm } from '../src/llm/fake.js';
import { RunMetrics } from '../src/metrics.js';
import { collector, done, input, text, tool } from './helpers/fake-turns.js';

describe('toLlmMessages', () => {
  it('converte user, assistant com tool call e tool', () => {
    const out = toLlmMessages([
      { id: '1', role: 'user', content: 'oi' },
      { id: '2', role: 'assistant', content: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'update_block', arguments: '{"a":1}' } }] },
      { id: '3', role: 'tool', toolCallId: 't1', content: 'ok' },
      { id: '4', role: 'system', content: 'ignorar' },
    ] as any);
    expect(out).toEqual([
      { role: 'user', text: 'oi' },
      { role: 'assistant', toolCalls: [{ id: 't1', name: 'update_block', args: { a: 1 } }] },
      { role: 'tool', toolCallId: 't1', content: 'ok' },
    ]);
  });
});

describe('runCopilotAgent', () => {
  it('repassa texto e chamada de ferramenta do frontend como eventos', async () => {
    const llm = new FakeLlm([[text('Vou ajustar'), ...tool('update_block', { screenId: 's', blockId: 'b', block: { type: 'paragraph', text: 'novo' } }), done('tool')]]);
    const c = collector();
    const frontendTools = [{ name: 'update_block', description: 'Atualiza um bloco', parameters: { type: 'object', properties: {} } }];
    await runCopilotAgent(
      input({ tools: frontendTools, state: { title: 'Aula de Física', objectives: [], outline: [], screens: [], phase: 'done' }, messages: [{ id: 'u1', role: 'user', content: 'melhore' }] }),
      llm, c.emit, new AbortController().signal, new RunMetrics('copilot', 'fake'),
    );
    expect(c.types()).toEqual(['RUN_STARTED', 'TEXT_MESSAGE_START', 'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_END', 'TOOL_CALL_START', 'TOOL_CALL_ARGS', 'TOOL_CALL_ARGS', 'TOOL_CALL_END', 'RUN_FINISHED']);
    const start = c.events[4] as any;
    expect(start.toolCallName).toBe('update_block');
    expect(start.parentMessageId).toBe((c.events[1] as any).messageId);
    const args = c.events.filter((e: any) => e.type === 'TOOL_CALL_ARGS').map((e: any) => e.delta).join('');
    expect(JSON.parse(args).block.text).toBe('novo');
    expect(llm.calls[0].tools[0].name).toBe('update_block');
    expect(llm.calls[0].system).toContain('Aula de Física');
    expect((c.events.at(-1) as any).outcome).toEqual({ type: 'success' });
  });

  it('refusal vira RUN_ERROR', async () => {
    const c = collector();
    await runCopilotAgent(input({ messages: [{ id: 'u', role: 'user', content: 'x' }] }), new FakeLlm([[done('refusal')]]), c.emit, new AbortController().signal, new RunMetrics('copilot', 'f'));
    expect(c.events.at(-1)).toMatchObject({ type: 'RUN_ERROR', message: 'llm-refusal' });
  });
});

describe('toLlmMessages — chamada sem resposta', () => {
  it('responde com erro a tool call que ficou sem resultado', () => {
    const out = toLlmMessages([
      { id: '1', role: 'user', content: 'oi' },
      { id: '2', role: 'assistant', content: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'update_block', arguments: '{"a":' } }] },
      { id: '3', role: 'user', content: 'de novo' },
    ] as any);
    expect(out).toEqual([
      { role: 'user', text: 'oi' },
      { role: 'assistant', toolCalls: [{ id: 't1', name: 'update_block', args: {} }] },
      { role: 'tool', toolCallId: 't1', content: 'erro: execução interrompida, a ferramenta não rodou' },
      { role: 'user', text: 'de novo' },
    ]);
  });
});
