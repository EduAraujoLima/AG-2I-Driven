export type LlmTool = { name: string; description: string; parameters: Record<string, unknown> };
export type LlmToolCall = { id: string; name: string; args: unknown };
export type LlmMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text?: string; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };
export type LlmStop = 'end' | 'tool' | 'max_tokens' | 'refusal';
export type LlmChunk =
  | { type: 'text'; delta: string }
  | { type: 'tool-start'; id: string; name: string }
  | { type: 'tool-args'; id: string; delta: string }
  | { type: 'tool-end'; id: string; args: unknown }
  | { type: 'done'; stop: LlmStop; usage: { input: number; output: number } };
export type LlmRequest = { system: string; messages: LlmMessage[]; tools: LlmTool[]; signal: AbortSignal };

export interface LlmClient {
  readonly model: string;
  stream(req: LlmRequest): AsyncIterable<LlmChunk>;
}

/** Erro do provedor sem `cause` nem corpo da resposta: só um código. */
export class LlmError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'LlmError';
  }
}
