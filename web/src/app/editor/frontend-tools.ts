import type { Tool } from '@ag-ui/core';
import { newId, type Block, type LessonState } from '../core/lesson.model';

const blockParam = {
  type: 'object',
  description: 'O bloco completo (sem id).',
  properties: {
    type: { type: 'string', enum: ['heading', 'paragraph', 'callout', 'quiz', 'true-false'] },
    text: { type: 'string', description: 'heading, paragraph, callout' },
    prompt: { type: 'string', description: 'quiz, true-false' },
    options: { type: 'array', description: 'quiz: 2–5, uma correta', items: { type: 'object', properties: { text: { type: 'string' }, correct: { type: 'boolean' }, feedback: { type: 'string' } }, required: ['text', 'correct', 'feedback'] } },
    statements: { type: 'array', description: 'true-false', items: { type: 'object', properties: { text: { type: 'string' }, correct: { type: 'boolean' } }, required: ['text', 'correct'] } },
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
    default:
      return `tipo de bloco desconhecido: ${String(b['type'])}`;
  }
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
