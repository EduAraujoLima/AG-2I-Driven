import { describe, expect, it, vi } from 'vitest';
import { AnthropicLlm } from '../src/llm/anthropic.js';
import { LlmError, type LlmChunk } from '../src/llm/types.js';

const FAKE_CRED = 'test-key-' + 'x'.repeat(10);

function sse(events: object[]): string {
  return events.map((e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

function streamBody(args: string[], stop = 'tool_use') {
  return sse([
    { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Olá' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'add_objective', input: {} } },
    ...args.map((partial_json) => ({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } },
    { type: 'message_stop' },
  ]);
}

function fakeFetch(status: number, body: string) {
  return vi.fn(async (_url: any, _init: any) => new Response(body, { status, headers: { 'content-type': status === 200 ? 'text/event-stream' : 'application/json', 'request-id': 'r' } }));
}

async function collect(llm: AnthropicLlm): Promise<LlmChunk[]> {
  const out: LlmChunk[] = [];
  for await (const c of llm.stream({ system: 's', messages: [{ role: 'user', text: 'oi' }], tools: [{ name: 'add_objective', description: 'd', parameters: { type: 'object', properties: { text: { type: 'string' } } } }], signal: new AbortController().signal })) out.push(c);
  return out;
}

describe('AnthropicLlm', () => {
  it('mapeia texto e ferramenta em streaming', async () => {
    const f = fakeFetch(200, streamBody(['{"text":', '"x"}']));
    const chunks = await collect(new AnthropicLlm({ apiKey: FAKE_CRED, model: 'm', fetch: f as any }));
    expect(chunks).toEqual([
      { type: 'text', delta: 'Olá' },
      { type: 'tool-start', id: 'tu1', name: 'add_objective' },
      { type: 'tool-args', id: 'tu1', delta: '{"text":' },
      { type: 'tool-args', id: 'tu1', delta: '"x"}' },
      { type: 'tool-end', id: 'tu1', args: { text: 'x' } },
      { type: 'done', stop: 'tool', usage: { input: 12, output: 7 } },
    ]);
  });

  it('args truncados viram invalid-tool-args', async () => {
    const f = fakeFetch(200, streamBody(['{"text":']));
    await expect(collect(new AnthropicLlm({ apiKey: FAKE_CRED, model: 'm', fetch: f as any }))).rejects.toMatchObject({ code: 'invalid-tool-args' });
  });

  it('401 vira auth sem o corpo da resposta', async () => {
    const f = fakeFetch(401, JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'SEGREDO-DO-CORPO' } }));
    const err = await collect(new AnthropicLlm({ apiKey: FAKE_CRED, model: 'm', fetch: f as any, maxRetries: 0 })).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err.code).toBe('auth');
    expect(String(err.message)).not.toContain('SEGREDO');
    expect((err as any).cause).toBeUndefined();
  });

  it('envia a chave configurada (Bearer) e não escreve no console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m));
    const f = fakeFetch(200, streamBody(['{"text":"x"}'], 'end_turn'));
    const chunks = await collect(new AnthropicLlm({ apiKey: FAKE_CRED, model: 'm', fetch: f as any }));
    expect(chunks.at(-1)).toMatchObject({ type: 'done', stop: 'end' });
    const init = f.mock.calls[0][1];
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${FAKE_CRED}`);
    expect(String(f.mock.calls[0][0])).toMatch(/^https:\/\/api\.anthropic\.com\//);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});
