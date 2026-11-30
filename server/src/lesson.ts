import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export type Phase = 'idle' | 'outlining' | 'awaiting-approval' | 'filling' | 'done';
export type OutlineItem = { screenId: string; title: string; goal: string };

const quizOption = z.strictObject({ text: z.string().min(1), correct: z.boolean(), feedback: z.string() });
const statement = z.strictObject({ text: z.string().min(1), correct: z.boolean() });

const series = z.strictObject({ name: z.string().min(1), values: z.array(z.number().finite()) });

/** Coerência que o formato sozinho não garante. A mensagem volta ao Claude no resultado da ferramenta. */
export function blockProblem(block: { type: string } & Record<string, any>): string | null {
  if (block.type === 'table') {
    const n = block.columns.length;
    const bad = block.rows.findIndex((r: string[]) => r.length !== n);
    return bad >= 0 ? `a linha ${bad + 1} tem ${block.rows[bad].length} células, mas a tabela tem ${n} colunas` : null;
  }
  if (block.type === 'chart') {
    const n = block.labels.length;
    for (const s of block.series) if (s.values.length !== n) return `a série "${s.name}" tem ${s.values.length} values, mas há ${n} labels`;
    if (block.chartType === 'pie' && block.series.length !== 1) return 'gráfico de pizza tem exatamente 1 série';
    if (block.chartType === 'pie' && block.series[0].values.some((v: number) => v < 0)) return 'gráfico de pizza não aceita valor negativo';
  }
  return null;
}

/** Bloco sem `id`: é o que o Claude manda; o servidor gera o id. */
export const blockSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('heading'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('paragraph'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('callout'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('quiz'), prompt: z.string().min(1), options: z.array(quizOption).min(2).max(5) }),
  z.strictObject({ type: z.literal('true-false'), prompt: z.string().min(1), statements: z.array(statement).min(1).max(6) }),
  z.strictObject({
    type: z.literal('table'),
    caption: z.string().optional(),
    columns: z.array(z.string().min(1)).min(1).max(6),
    rows: z.array(z.array(z.string())).min(1).max(12),
  }),
  z.strictObject({
    type: z.literal('chart'),
    chartType: z.enum(['bar', 'line', 'pie']),
    title: z.string().min(1),
    labels: z.array(z.string().min(1)).min(2).max(12),
    series: z.array(series).min(1).max(3),
  }),
]).superRefine((block, ctx) => {
  const problem = blockProblem(block);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});
export type BlockContent = z.infer<typeof blockSchema>;
export type Block = BlockContent & { id: string };
export type Screen = { id: string; title: string; blocks: Block[] };

export type LessonState = {
  title: string;
  audience?: string;
  objectives: string[];
  outline: OutlineItem[];
  screens: Screen[];
  phase: Phase;
};

export const outlineItemSchema = z.object({ screenId: z.string().min(1), title: z.string().min(1), goal: z.string() });
export const outlineResumeSchema = z.object({
  title: z.string().min(1),
  objectives: z.array(z.string()),
  outline: z.array(outlineItemSchema).min(1).max(6),
});
export type OutlineResume = z.infer<typeof outlineResumeSchema>;

export function emptyLesson(): LessonState {
  return { title: '', objectives: [], outline: [], screens: [], phase: 'idle' };
}

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}
