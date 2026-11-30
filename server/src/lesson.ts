import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export type Phase = 'idle' | 'outlining' | 'awaiting-approval' | 'filling' | 'done';
export type OutlineItem = { screenId: string; title: string; goal: string };

const quizOption = z.strictObject({ text: z.string().min(1), correct: z.boolean(), feedback: z.string() });
const statement = z.strictObject({ text: z.string().min(1), correct: z.boolean() });

/** Bloco sem `id`: é o que o Claude manda; o servidor gera o id. */
export const blockSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('heading'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('paragraph'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('callout'), text: z.string().min(1) }),
  z.strictObject({ type: z.literal('quiz'), prompt: z.string().min(1), options: z.array(quizOption).min(2).max(5) }),
  z.strictObject({ type: z.literal('true-false'), prompt: z.string().min(1), statements: z.array(statement).min(1).max(6) }),
]);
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
