import Anthropic from '@anthropic-ai/sdk';
import { LlmError, type LlmChunk, type LlmClient, type LlmMessage, type LlmRequest, type LlmStop } from './types.js';

const BASE_URL = 'https://api.anthropic.com';
export const MAX_TOKENS = 8000;

export type AnthropicOptions = { apiKey: string; model: string; fetch?: typeof fetch; maxRetries?: number };

function toAnthropic(messages: LlmMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.text });
    } else if (m.role === 'assistant') {
      const content: Anthropic.ContentBlockParam[] = [];
      if (m.text) content.push({ type: 'text', text: m.text });
      for (const call of m.toolCalls ?? []) content.push({ type: 'tool_use', id: call.id, name: call.name, input: call.args ?? {} });
      if (content.length > 0) out.push({ role: 'assistant', content });
    } else {
      const block: Anthropic.ToolResultBlockParam = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content };
      const last = out.at(-1);
      // Respostas de ferramenta seguidas vão num único turno do usuário.
      if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every((b) => b.type === 'tool_result')) {
        (last.content as Anthropic.ContentBlockParam[]).push(block);
      } else {
        out.push({ role: 'user', content: [block] });
      }
    }
  }
  return out;
}

function stopOf(reason: string | null | undefined): LlmStop {
  if (reason === 'tool_use') return 'tool';
  if (reason === 'max_tokens') return 'max_tokens';
  if (reason === 'refusal') return 'refusal';
  return 'end';
}

/** Converte a falha do SDK num código, pela classe (nunca pelo texto); a mensagem e o corpo do provedor ficam de fora. */
export function failure(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new LlmError('aborted');
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new LlmError('timeout');
  if (err instanceof Anthropic.APIConnectionError) return new LlmError('unavailable');
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return new LlmError('auth');
  if (err instanceof Anthropic.RateLimitError) return new LlmError('busy');
  if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError || err instanceof Anthropic.UnprocessableEntityError) return new LlmError('rejected');
  return new LlmError('unavailable');
}

export class AnthropicLlm implements LlmClient {
  readonly model: string;
  private readonly client: Anthropic;

  constructor(opts: AnthropicOptions) {
    this.model = opts.model;
    this.client = new Anthropic({
      apiKey: opts.apiKey,
      authToken: null,
      baseURL: BASE_URL,
      maxRetries: opts.maxRetries ?? 2,
      timeout: 120_000,
      logLevel: 'off',
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  }

  async *stream(req: LlmRequest): AsyncIterable<LlmChunk> {
    let events: AsyncIterable<Anthropic.RawMessageStreamEvent>;
    try {
      events = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: MAX_TOKENS,
          system: req.system,
          messages: toAnthropic(req.messages),
          ...(req.tools.length > 0
            ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Tool.InputSchema })) }
            : {}),
          stream: true,
        },
        { signal: req.signal },
      );
    } catch (err) {
      throw failure(err);
    }

    const tools = new Map<number, { id: string; json: string }>();
    const usage = { input: 0, output: 0 };
    let stop: LlmStop = 'end';
    try {
      for await (const ev of events) {
        switch (ev.type) {
          case 'message_start':
            usage.input = (ev.message.usage.input_tokens ?? 0) + (ev.message.usage.cache_creation_input_tokens ?? 0) + (ev.message.usage.cache_read_input_tokens ?? 0);
            usage.output = ev.message.usage.output_tokens ?? 0;
            break;
          case 'content_block_start':
            if (ev.content_block.type === 'tool_use') {
              tools.set(ev.index, { id: ev.content_block.id, json: '' });
              yield { type: 'tool-start', id: ev.content_block.id, name: ev.content_block.name };
            }
            break;
          case 'content_block_delta':
            if (ev.delta.type === 'text_delta') {
              yield { type: 'text', delta: ev.delta.text };
            } else if (ev.delta.type === 'input_json_delta') {
              const t = tools.get(ev.index);
              if (t) {
                t.json += ev.delta.partial_json;
                yield { type: 'tool-args', id: t.id, delta: ev.delta.partial_json };
              }
            }
            break;
          case 'content_block_stop': {
            const t = tools.get(ev.index);
            if (t) {
              let args: unknown;
              try {
                args = t.json.trim() === '' ? {} : JSON.parse(t.json);
              } catch {
                throw new LlmError('invalid-tool-args');
              }
              yield { type: 'tool-end', id: t.id, args };
            }
            break;
          }
          case 'message_delta':
            stop = stopOf(ev.delta.stop_reason);
            if (ev.usage?.output_tokens != null) usage.output = ev.usage.output_tokens;
            break;
        }
      }
    } catch (err) {
      throw failure(err);
    }
    yield { type: 'done', stop, usage };
  }
}
