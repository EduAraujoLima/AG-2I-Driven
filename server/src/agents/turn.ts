import { EventType, type BaseEvent } from '@ag-ui/core';
import { LlmError, type LlmClient, type LlmMessage, type LlmStop, type LlmTool, type LlmToolCall } from '../llm/types.js';
import { newId } from '../lesson.js';
import type { RunMetrics } from '../metrics.js';

export type Emit = (e: BaseEvent) => void;
export type TurnHandlers = {
  onToolStart?: (id: string, name: string, parentMessageId?: string) => void;
  onToolArgs?: (id: string, delta: string) => void;
  onToolEnd?: (call: LlmToolCall) => void;
};
export type TurnResult = { text: string; calls: LlmToolCall[]; stop: LlmStop };

/** Uma volta com o LLM: o texto vira TEXT_MESSAGE_*; as ferramentas vão aos handlers; o uso vai à métrica. */
export async function streamTurn(
  llm: LlmClient,
  req: { system: string; messages: LlmMessage[]; tools: LlmTool[]; signal: AbortSignal },
  emit: Emit,
  metrics: RunMetrics,
  handlers: TurnHandlers = {},
): Promise<TurnResult> {
  let messageId: string | null = null;
  let lastMessageId: string | undefined;
  let text = '';
  const names = new Map<string, string>();
  const calls: LlmToolCall[] = [];
  let stop: LlmStop = 'end';
  const closeText = () => {
    if (messageId) emit({ type: EventType.TEXT_MESSAGE_END, messageId } as BaseEvent);
    messageId = null;
  };
  for await (const chunk of llm.stream(req)) {
    if (req.signal.aborted) throw new LlmError('aborted');
    switch (chunk.type) {
      case 'text':
        if (!messageId) {
          messageId = newId('msg');
          lastMessageId = messageId;
          emit({ type: EventType.TEXT_MESSAGE_START, messageId, role: 'assistant' } as BaseEvent);
        }
        text += chunk.delta;
        emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: chunk.delta } as BaseEvent);
        break;
      case 'tool-start':
        closeText();
        names.set(chunk.id, chunk.name);
        handlers.onToolStart?.(chunk.id, chunk.name, lastMessageId);
        break;
      case 'tool-args':
        handlers.onToolArgs?.(chunk.id, chunk.delta);
        break;
      case 'tool-end': {
        const call = { id: chunk.id, name: names.get(chunk.id) ?? '', args: chunk.args };
        calls.push(call);
        handlers.onToolEnd?.(call);
        break;
      }
      case 'done':
        stop = chunk.stop;
        metrics.usage(chunk.usage.input, chunk.usage.output);
        break;
    }
  }
  closeText();
  if (req.signal.aborted) throw new LlmError('aborted');
  if (stop === 'max_tokens' || stop === 'refusal') throw new LlmError(`llm-${stop}`);
  return { text, calls, stop };
}

export function usageOf(metrics: RunMetrics, provider = 'anthropic') {
  const t = metrics.totals;
  return [{ provider, model: metrics.model, inputTokens: t.input, outputTokens: t.output, totalTokens: t.input + t.output }];
}

/** Fecha o run com erro: aborto não emite nada; LlmError vira o código; o resto, `internal-error`. */
export function failRun(err: unknown, emit: Emit, signal: AbortSignal): void {
  if (signal.aborted) return;
  const code = err instanceof LlmError ? err.code : 'internal-error';
  emit({ type: EventType.RUN_ERROR, message: code, code } as BaseEvent);
}
