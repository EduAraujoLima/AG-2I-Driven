import type { LlmChunk, LlmClient, LlmRequest } from './types.js';

/** LLM de roteiro fixo: cada `stream` consome o próximo turno. `delayMs` simula um provedor lento. */
export class FakeLlm implements LlmClient {
  readonly model = 'fake';
  readonly calls: Omit<LlmRequest, 'signal'>[] = [];
  signals: AbortSignal[] = [];
  private next = 0;

  constructor(private readonly turns: LlmChunk[][], private readonly delayMs = 0, private readonly cycle = false) {}

  async *stream(req: LlmRequest): AsyncIterable<LlmChunk> {
    this.calls.push({ system: req.system, messages: structuredClone(req.messages), tools: req.tools });
    this.signals.push(req.signal);
    const index = this.cycle ? this.next % this.turns.length : this.next;
    this.next++;
    const turn = this.turns[index] ?? [{ type: 'done', stop: 'end', usage: { input: 0, output: 0 } }];
    for (const chunk of turn) {
      if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
      if (req.signal.aborted) return;
      yield chunk;
    }
  }
}
