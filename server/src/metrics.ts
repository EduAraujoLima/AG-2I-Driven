export type RunSummary = {
  agent: 'lesson' | 'copilot';
  model: string;
  durationMs: number;
  firstEventMs: number | null;
  counts: Record<string, number>;
  tokens: { input: number; output: number };
  error?: string;
};

/** Só números e tipos de evento: nunca chave, senha ou conteúdo. */
export class RunMetrics {
  private readonly start = Date.now();
  private first: number | null = null;
  private readonly counts: Record<string, number> = {};
  private readonly tokens = { input: 0, output: 0 };
  error?: string;

  constructor(readonly agent: 'lesson' | 'copilot', readonly model: string) {}

  event(type: string): void {
    if (this.first === null) this.first = Date.now() - this.start;
    this.counts[type] = (this.counts[type] ?? 0) + 1;
  }

  usage(input: number, output: number): void {
    this.tokens.input += input;
    this.tokens.output += output;
  }

  get totals(): { input: number; output: number } {
    return { ...this.tokens };
  }

  summary(): RunSummary {
    return {
      agent: this.agent,
      model: this.model,
      durationMs: Date.now() - this.start,
      firstEventMs: this.first ?? 0,
      counts: { ...this.counts },
      tokens: { ...this.tokens },
      ...(this.error ? { error: this.error } : {}),
    };
  }
}

export function logRun(summary: RunSummary): void {
  console.log(JSON.stringify({ run: summary }));
}
