// Cópia dos tipos do servidor (server/src/lesson.ts), sem o zod.
export type Phase = 'idle' | 'outlining' | 'awaiting-approval' | 'filling' | 'done';
export type OutlineItem = { screenId: string; title: string; goal: string };
export type QuizOption = { text: string; correct: boolean; feedback: string };
export type Statement = { text: string; correct: boolean };
export type ChartType = 'bar' | 'line' | 'pie';
export type ChartSeries = { name: string; values: number[] };
export type TableBlock = { id: string; type: 'table'; caption?: string; columns: string[]; rows: string[][] };
export type ChartBlock = { id: string; type: 'chart'; chartType: ChartType; title: string; labels: string[]; series: ChartSeries[] };
export type Block =
  | { id: string; type: 'heading'; text: string }
  | { id: string; type: 'paragraph'; text: string }
  | { id: string; type: 'callout'; text: string }
  | { id: string; type: 'quiz'; prompt: string; options: QuizOption[] }
  | { id: string; type: 'true-false'; prompt: string; statements: Statement[] }
  | TableBlock
  | ChartBlock;
export type BlockType = Block['type'];
export type Screen = { id: string; title: string; blocks: Block[] };
export type LessonState = {
  title: string;
  audience?: string;
  objectives: string[];
  outline: OutlineItem[];
  screens: Screen[];
  phase: Phase;
};

export function emptyLesson(): LessonState {
  return { title: '', objectives: [], outline: [], screens: [], phase: 'idle' };
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}
