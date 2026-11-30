import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { FakeLlm } from '../src/llm/fake.js';
import type { LlmClient } from '../src/llm/types.js';
import { done, text } from './helpers/fake-turns.js';

const PASS = 'senha-de-teste-123';
let server: Server | undefined;
afterEach(() => server?.close());

async function start(llm: LlmClient | null, runsPerHour?: number) {
  server = createApp({ llm, password: PASS, runsPerHour }).listen(0);
  await new Promise((r) => server!.once('listening', r));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}
const body = (over: object = {}) => JSON.stringify({ threadId: 't', runId: 'r', messages: [], tools: [], context: [], state: {}, ...over });
const post = (url: string, headers: Record<string, string> = {}, b = body(), signal?: AbortSignal) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...headers }, body: b, signal });

describe('app', () => {
  it('health diz missing-key sem LLM', async () => {
    const url = await start(null);
    const res = await fetch(`${url}/api/health`);
    expect(await res.json()).toMatchObject({ ok: true, llm: 'missing-key' });
  });

  it('sem senha é 401', async () => {
    const url = await start(null);
    expect((await post(`${url}/agent/lesson`)).status).toBe(401);
  });

  it('com senha e sem LLM devolve llm-not-configured por SSE', async () => {
    const url = await start(null);
    const res = await post(`${url}/agent/lesson`, { 'x-app-password': PASS });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const txt = await res.text();
    expect(txt).toContain('RUN_STARTED');
    expect(txt).toContain('llm-not-configured');
  });

  it('corpo inválido é 400', async () => {
    const url = await start(new FakeLlm([]));
    expect((await post(`${url}/agent/copilot`, { 'x-app-password': PASS }, '{"threadId":1}')).status).toBe(400);
  });

  it('copiloto responde por SSE', async () => {
    const url = await start(new FakeLlm([[text('Oi'), done('end')]]));
    const txt = await (await post(`${url}/agent/copilot`, { 'x-app-password': PASS }, body({ messages: [{ id: 'u', role: 'user', content: 'oi' }] }))).text();
    expect(txt).toContain('TEXT_MESSAGE_CONTENT');
    expect(txt).toContain('RUN_FINISHED');
  });

  it('cliente que fecha a conexão aborta a chamada ao LLM', async () => {
    const llm = new FakeLlm([[text('a'), text('b'), text('c'), text('d'), done('end')]], 200);
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((s) => void logs.push(String(s)));
    const url = await start(llm);
    const ctrl = new AbortController();
    const res = await post(`${url}/agent/copilot`, { 'x-app-password': PASS }, body({ messages: [{ id: 'u', role: 'user', content: 'oi' }] }), ctrl.signal);
    const reader = res.body!.getReader();
    await reader.read();
    ctrl.abort();
    await new Promise((r) => setTimeout(r, 400));
    expect(llm.signals[0].aborted).toBe(true);
    const run = logs.map((l) => { try { return JSON.parse(l).run; } catch { return undefined; } }).find(Boolean);
    expect(run.error).toBe('client-aborted');
    spy.mockRestore();
  });

  it('nunca escreve a senha em resposta ou log', async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((s) => void logs.push(String(s)));
    const url = await start(new FakeLlm([[text('Oi'), done('end')]]));
    const txt = await (await post(`${url}/agent/copilot`, { 'x-app-password': PASS }, body({ messages: [{ id: 'u', role: 'user', content: 'oi' }] }))).text();
    const wrong = await (await post(`${url}/agent/copilot`, { 'x-app-password': 'errada' })).text();
    expect(txt + wrong + logs.join('\n')).not.toContain(PASS);
    spy.mockRestore();
  });

  it('respeita o teto de runs por hora', async () => {
    const url = await start(new FakeLlm([[done('end')], [done('end')]]), 1);
    const h = { 'x-app-password': PASS };
    await (await post(`${url}/agent/copilot`, h)).text();
    expect((await post(`${url}/agent/copilot`, h)).status).toBe(429);
  });
});
