import type { Tool } from '@ag-ui/core';
import { newId, type Block, type LessonState } from '../core/lesson.model';

const blockParam = {
  type: 'object',
  description: 'O bloco completo (sem id).',
  properties: {
    type: { type: 'string', enum: ['heading', 'paragraph', 'callout', 'quiz', 'true-false', 'table', 'chart'] },
    text: { type: 'string', description: 'heading, paragraph, callout' },
    prompt: { type: 'string', description: 'quiz, true-false' },
    options: { type: 'array', description: 'quiz: 2–5, uma correta', items: { type: 'object', properties: { text: { type: 'string' }, correct: { type: 'boolean' }, feedback: { type: 'string' } }, required: ['text', 'correct', 'feedback'] } },
    statements: { type: 'array', description: 'true-false', items: { type: 'object', properties: { text: { type: 'string' }, correct: { type: 'boolean' } }, required: ['text', 'correct'] } },
    caption: { type: 'string', description: 'table (opcional)' },
    columns: { type: 'array', description: 'table: 1–6 títulos de coluna', items: { type: 'string' } },
    rows: { type: 'array', description: 'table: 1–12 linhas, cada uma com uma célula por coluna', items: { type: 'array', items: { type: 'string' } } },
    chartType: { type: 'string', enum: ['bar', 'line', 'pie'], description: 'chart' },
    title: { type: 'string', description: 'chart' },
    labels: { type: 'array', description: 'chart: 2–12 rótulos', items: { type: 'string' } },
    series: { type: 'array', description: 'chart: 1–3 séries (pie: 1); values do mesmo tamanho de labels', items: { type: 'object', properties: { name: { type: 'string' }, values: { type: 'array', items: { type: 'number' } } }, required: ['name', 'values'] } },
  },
  required: ['type'],
};

/** Ferramentas que rodam no navegador: o agente pede, a tela aplica e devolve o resultado. */
export const FRONTEND_TOOLS: Tool[] = [
  { name: 'update_block', description: 'Substitui um bloco existente.', parameters: { type: 'object', properties: { screenId: { type: 'string' }, blockId: { type: 'string' }, block: blockParam }, required: ['screenId', 'blockId', 'block'] } },
  { name: 'insert_block', description: 'Insere um bloco depois de outro (afterBlockId null = no início da tela).', parameters: { type: 'object', properties: { screenId: { type: 'string' }, afterBlockId: { type: ['string', 'null'] }, block: blockParam }, required: ['screenId', 'afterBlockId', 'block'] } },
  { name: 'delete_block', description: 'Apaga um bloco (o autor confirma antes).', parameters: { type: 'object', properties: { screenId: { type: 'string' }, blockId: { type: 'string' } }, required: ['screenId', 'blockId'] } },
  { name: 'add_screen', description: 'Cria uma tela vazia depois de outra (afterScreenId null = no fim).', parameters: { type: 'object', properties: { title: { type: 'string' }, afterScreenId: { type: ['string', 'null'] } }, required: ['title', 'afterScreenId'] } },
  { name: 'select_screen', description: 'Mostra uma tela ao autor.', parameters: { type: 'object', properties: { screenId: { type: 'string' } }, required: ['screenId'] } },
];

export type ToolOutcome = { lesson: LessonState; result: string; changedBlockId?: string; selectScreenId?: string };

const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** Confere o bloco que o agente mandou; devolve o bloco com `id` ou uma mensagem de erro. */
export function checkBlock(raw: unknown, id: string): Block | string {
  const b = (raw ?? {}) as Record<string, any>;
  switch (b['type']) {
    case 'heading':
    case 'paragraph':
    case 'callout':
      return str(b['text']) ? ({ id, type: b['type'], text: b['text'] } as Block) : 'falta o campo text';
    case 'quiz': {
      const options = Array.isArray(b['options']) ? b['options'] : [];
      const ok = str(b['prompt']) && options.length >= 2 && options.every((o: any) => str(o?.text) && typeof o?.correct === 'boolean');
      return ok ? { id, type: 'quiz', prompt: b['prompt'], options: options.map((o: any) => ({ text: o.text, correct: o.correct, feedback: String(o.feedback ?? '') })) } : 'quiz precisa de prompt e 2+ opções com text e correct';
    }
    case 'true-false': {
      const statements = Array.isArray(b['statements']) ? b['statements'] : [];
      const ok = str(b['prompt']) && statements.length >= 1 && statements.every((s: any) => str(s?.text) && typeof s?.correct === 'boolean');
      return ok ? { id, type: 'true-false', prompt: b['prompt'], statements: statements.map((s: any) => ({ text: s.text, correct: s.correct })) } : 'true-false precisa de prompt e afirmações com text e correct';
    }
    case 'table':
      return checkTable(b, id);
    case 'chart':
      return checkChart(b, id);
    default:
      return `tipo de bloco desconhecido: ${String(b['type'])}`;
  }
}

const isText = (v: unknown): v is string => typeof v === 'string';

function checkTable(b: Record<string, any>, id: string): Block | string {
  const columns = b['columns'];
  const rows = b['rows'];
  if (!Array.isArray(columns) || columns.length < 1 || columns.length > 6 || !columns.every(isText)) return 'table precisa de 1 a 6 columns (texto)';
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 12) return 'table precisa de 1 a 12 rows';
  const bad = rows.findIndex((r: unknown) => !Array.isArray(r) || r.length !== columns.length || !r.every(isText));
  if (bad >= 0) return `a linha ${bad + 1} precisa de ${columns.length} células de texto`;
  return { id, type: 'table', ...(isText(b['caption']) && b['caption'] ? { caption: b['caption'] } : {}), columns: [...columns], rows: rows.map((r: string[]) => [...r]) };
}

function checkChart(b: Record<string, any>, id: string): Block | string {
  const chartType = b['chartType'];
  if (!['bar', 'line', 'pie'].includes(chartType)) return 'chartType precisa ser bar, line ou pie';
  if (!str(b['title'])) return 'chart precisa de title';
  const labels = b['labels'];
  if (!Array.isArray(labels) || labels.length < 2 || labels.length > 12 || !labels.every((l: unknown) => str(l))) return 'chart precisa de 2 a 12 labels';
  const series = b['series'];
  if (!Array.isArray(series) || series.length < 1 || series.length > 3) return 'chart precisa de 1 a 3 series';
  for (const s of series) {
    if (!str(s?.name)) return 'toda série precisa de name';
    if (!Array.isArray(s.values) || !s.values.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) return `a série "${s.name}" precisa de values numéricos`;
    if (s.values.length !== labels.length) return `a série "${s.name}" tem ${s.values.length} values, mas há ${labels.length} labels`;
  }
  if (chartType === 'pie' && series.length !== 1) return 'gráfico de pizza tem exatamente 1 série';
  if (chartType === 'pie' && series[0].values.some((v: number) => v < 0)) return 'gráfico de pizza não aceita valor negativo';
  return { id, type: 'chart', chartType, title: b['title'], labels: [...labels], series: series.map((s: any) => ({ name: s.name, values: [...s.values] })) };
}

/** Aplica uma ferramenta à aula, sem alterar a de entrada. Erro → aula igual e `result` começando com "erro: ". */
export function applyTool(input: LessonState, name: string, rawArgs: unknown): ToolOutcome {
  const lesson = structuredClone(input);
  const args = (rawArgs ?? {}) as Record<string, any>;
  const fail = (msg: string): ToolOutcome => ({ lesson: input, result: `erro: ${msg}` });
  const screen = lesson.screens.find((s) => s.id === args['screenId']);

  switch (name) {
    case 'update_block': {
      if (!screen) return fail(`tela ${args['screenId']} não existe`);
      const i = screen.blocks.findIndex((b) => b.id === args['blockId']);
      if (i < 0) return fail(`bloco ${args['blockId']} não existe`);
      const block = checkBlock(args['block'], screen.blocks[i].id);
      if (typeof block === 'string') return fail(block);
      screen.blocks[i] = block;
      return { lesson, result: 'ok', changedBlockId: block.id, selectScreenId: screen.id };
    }
    case 'insert_block': {
      if (!screen) return fail(`tela ${args['screenId']} não existe`);
      const after = args['afterBlockId'];
      const at = after == null ? 0 : screen.blocks.findIndex((b) => b.id === after) + 1;
      if (after != null && at === 0) return fail(`bloco ${after} não existe`);
      const block = checkBlock(args['block'], newId('b'));
      if (typeof block === 'string') return fail(block);
      screen.blocks.splice(at, 0, block);
      return { lesson, result: `ok, id ${block.id}`, changedBlockId: block.id, selectScreenId: screen.id };
    }
    case 'delete_block': {
      if (!screen) return fail(`tela ${args['screenId']} não existe`);
      const i = screen.blocks.findIndex((b) => b.id === args['blockId']);
      if (i < 0) return fail(`bloco ${args['blockId']} não existe`);
      screen.blocks.splice(i, 1);
      return { lesson, result: 'ok', selectScreenId: screen.id };
    }
    case 'add_screen': {
      const title = str(args['title']);
      if (!title) return fail('falta o título');
      const after = args['afterScreenId'];
      const at = after == null ? lesson.screens.length : lesson.screens.findIndex((s) => s.id === after) + 1;
      if (after != null && at === 0) return fail(`tela ${after} não existe`);
      const created = { id: newId('s'), title, blocks: [] };
      lesson.screens.splice(at, 0, created);
      return { lesson, result: `ok, id ${created.id}`, selectScreenId: created.id };
    }
    case 'select_screen':
      if (!screen) return fail(`tela ${args['screenId']} não existe`);
      return { lesson: input, result: 'ok', selectScreenId: screen.id };
    default:
      return fail(`ferramenta desconhecida: ${name}`);
  }
}
