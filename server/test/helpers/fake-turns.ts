import type { BaseEvent } from '@ag-ui/core';
import jsonpatch from 'fast-json-patch';
import type { LlmChunk } from '../../src/llm/types.js';

let n = 0;
/** Uma chamada de ferramenta, com os args divididos em `parts` pedaços. */
export function tool(name: string, args: unknown, parts = 2): LlmChunk[] {
  const id = `tc${++n}`;
  const json = JSON.stringify(args);
  const size = Math.ceil(json.length / parts);
  const deltas: LlmChunk[] = [];
  for (let i = 0; i < json.length; i += size) deltas.push({ type: 'tool-args', id, delta: json.slice(i, i + size) });
  return [{ type: 'tool-start', id, name }, ...deltas, { type: 'tool-end', id, args }];
}
export const text = (delta: string): LlmChunk => ({ type: 'text', delta });
export const done = (stop: 'end' | 'tool' | 'max_tokens' | 'refusal' = 'end'): LlmChunk => ({ type: 'done', stop, usage: { input: 10, output: 5 } });

export function collector() {
  const events: BaseEvent[] = [];
  return { events, emit: (e: BaseEvent) => void events.push(e), types: () => events.map((e) => e.type as string) };
}

/** Aplica STATE_SNAPSHOT/STATE_DELTA em ordem, como o cliente faria. */
export function replay(events: BaseEvent[]): any {
  let state: any = undefined;
  for (const e of events as any[]) {
    if (e.type === 'STATE_SNAPSHOT') state = structuredClone(e.snapshot);
    if (e.type === 'STATE_DELTA') state = jsonpatch.applyPatch(state, structuredClone(e.delta), true, false).newDocument;
  }
  return state;
}

export function input(over: Record<string, unknown> = {}): any {
  return { threadId: 't1', runId: 'r1', messages: [], tools: [], context: [], state: {}, ...over };
}
