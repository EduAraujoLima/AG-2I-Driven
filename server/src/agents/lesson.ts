import { EventType, type BaseEvent, type RunAgentInput } from '@ag-ui/core';
import { parse as parsePartial } from 'partial-json';
import { z } from 'zod';
import { blockSchema, emptyLesson, newId, outlineResumeSchema, type Block, type LessonState, type OutlineItem } from '../lesson.js';
import type { LlmClient, LlmMessage, LlmTool, LlmToolCall } from '../llm/types.js';
import type { RunMetrics } from '../metrics.js';
import { failRun, streamTurn, usageOf, type Emit } from './turn.js';

export const INTERRUPT_ID = 'approve-outline';
const MAX_OUTLINE_TURNS = 6;
const MAX_FILL_TURNS = 3;
const TEXT_THROTTLE_MS = 150;

const requestSchema = z.object({ topic: z.string().min(1).max(500), audience: z.string().max(200).optional(), screens: z.number().int().min(3).max(6) });

const BASE_PROMPT = `Você é um designer instrucional que escreve aulas curtas e claras em português do Brasil, para adultos.
Escreva frases diretas, sem jargão desnecessário. Cada tela tem uma ideia central.`;

const OUTLINE_TOOLS: LlmTool[] = [
  { name: 'set_title', description: 'Define o título da aula.', parameters: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } },
  { name: 'add_objective', description: 'Acrescenta um objetivo de aprendizagem (começa com verbo: explicar, identificar, aplicar…).', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  {
    name: 'add_outline_item',
    description: 'Acrescenta uma tela ao roteiro, em ordem.',
    parameters: { type: 'object', properties: { title: { type: 'string' }, goal: { type: 'string', description: 'o que o aluno deve entender nesta tela' } }, required: ['title', 'goal'] },
  },
];

const ADD_BLOCK: LlmTool = {
  name: 'add_block',
  description:
    'Acrescenta um bloco ao fim da tela atual. Blocos: heading, paragraph, callout (destaque), quiz (2–5 opções, uma correta, feedback em cada), true-false (afirmações com correct), ' +
    'table (columns 1–6, rows 1–12, cada linha com uma célula por coluna) e chart (chartType bar|line|pie, title, labels 2–12, series 1–3 com values numéricos do mesmo tamanho de labels; pie tem 1 série sem negativos).',
  parameters: { type: 'object', properties: { block: z.toJSONSchema(blockSchema) as Record<string, unknown> }, required: ['block'] },
};

function ev(e: Record<string, unknown>): BaseEvent {
  // Cópia: o agente continua mexendo no estado depois de emitir.
  return structuredClone(e) as unknown as BaseEvent;
}

export async function runLessonAgent(input: RunAgentInput, llm: LlmClient, emit: Emit, signal: AbortSignal, metrics: RunMetrics): Promise<void> {
  emit(ev({ type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId }));
  const finished = (outcome: unknown) => emit(ev({ type: EventType.RUN_FINISHED, threadId: input.threadId, runId: input.runId, outcome, usage: usageOf(metrics) }));
  try {
    const answer = input.resume?.find((r) => r.interruptId === INTERRUPT_ID);
    if (!answer) return await outlineRun(input, llm, emit, signal, metrics, finished);
    if (answer.status === 'cancelled') {
      emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: '/phase', value: 'idle' }] }));
      return finished({ type: 'success' });
    }
    const parsed = outlineResumeSchema.safeParse(answer.payload);
    if (!parsed.success) {
      emit(ev({ type: EventType.RUN_ERROR, message: 'invalid-outline', code: 'invalid-outline' }));
      return;
    }
    await fillRun(parsed.data, (input.state as Partial<LessonState> | undefined)?.audience, llm, emit, signal, metrics);
    finished({ type: 'success' });
  } catch (err) {
    failRun(err, emit, signal);
  }
}

async function outlineRun(input: RunAgentInput, llm: LlmClient, emit: Emit, signal: AbortSignal, metrics: RunMetrics, finished: (o: unknown) => void): Promise<void> {
  const req = requestSchema.safeParse(input.forwardedProps);
  if (!req.success) {
    emit(ev({ type: EventType.RUN_ERROR, message: 'invalid-request', code: 'invalid-request' }));
    return;
  }
  const { topic, audience, screens } = req.data;
  const state: LessonState = { ...emptyLesson(), ...(audience ? { audience } : {}), phase: 'outlining' };
  emit(ev({ type: EventType.STATE_SNAPSHOT, snapshot: state }));
  emit(ev({ type: EventType.STEP_STARTED, stepName: 'outline' }));

  const system = `${BASE_PROMPT}
Agora você monta só o roteiro: use set_title uma vez, add_objective de 2 a 4 vezes e add_outline_item exatamente ${screens} vezes.
Escreva antes uma frase curta dizendo o que vai fazer. Não escreva o conteúdo das telas.`;
  const messages: LlmMessage[] = [{ role: 'user', text: `Tema: ${topic}\nPúblico: ${audience ?? 'adultos em geral'}\nNúmero de telas: ${screens}` }];

  for (let turn = 0; turn < MAX_OUTLINE_TURNS; turn++) {
    const result = await streamTurn(llm, { system, messages, tools: OUTLINE_TOOLS, signal }, emit, metrics);
    const results = result.calls.map((call) => ({ call, content: applyOutlineTool(state, call, screens, emit) }));
    if (result.calls.length === 0 || result.stop !== 'tool') break;
    messages.push({ role: 'assistant', text: result.text || undefined, toolCalls: result.calls });
    for (const r of results) messages.push({ role: 'tool', toolCallId: r.call.id, content: r.content });
  }

  emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: '/phase', value: 'awaiting-approval' }] }));
  emit(ev({ type: EventType.STEP_FINISHED, stepName: 'outline' }));
  finished({ type: 'interrupt', interrupts: [{ id: INTERRUPT_ID, reason: 'outline-approval', message: 'Revise o roteiro e aprove para preencher as telas.' }] });
}

function applyOutlineTool(state: LessonState, call: LlmToolCall, maxScreens: number, emit: Emit): string {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');
  if (call.name === 'set_title' && str('title')) {
    state.title = str('title');
    emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: '/title', value: state.title }] }));
    return 'ok';
  }
  if (call.name === 'add_objective' && str('text')) {
    state.objectives.push(str('text'));
    emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'add', path: '/objectives/-', value: str('text') }] }));
    return 'ok';
  }
  if (call.name === 'add_outline_item' && str('title')) {
    if (state.outline.length >= maxScreens) return `erro: o roteiro já tem ${maxScreens} telas`;
    const item: OutlineItem = { screenId: newId('s'), title: str('title'), goal: str('goal') };
    state.outline.push(item);
    emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'add', path: '/outline/-', value: item }] }));
    return 'ok';
  }
  return 'erro: argumentos inválidos';
}

async function fillRun(plan: z.infer<typeof outlineResumeSchema>, audience: string | undefined, llm: LlmClient, emit: Emit, signal: AbortSignal, metrics: RunMetrics): Promise<void> {
  const state: LessonState = { title: plan.title, ...(audience ? { audience } : {}), objectives: plan.objectives, outline: plan.outline, screens: [], phase: 'filling' };
  emit(ev({ type: EventType.STATE_SNAPSHOT, snapshot: state }));

  for (const [si, item] of plan.outline.entries()) {
    const stepName = `fill:${item.screenId}`;
    emit(ev({ type: EventType.STEP_STARTED, stepName }));
    state.screens.push({ id: item.screenId, title: item.title, blocks: [] });
    emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'add', path: '/screens/-', value: { id: item.screenId, title: item.title, blocks: [] } }] }));
    const blocks = state.screens[si].blocks;

    // Blocos em construção, pela chamada de ferramenta: índice no array, args acumulados, último texto e quando foi.
    const pending = new Map<string, { index: number | null; json: string; field: 'text' | 'prompt' | null; last: string; at: number }>();
    const onToolStart = (id: string, name: string) => {
      if (name === 'add_block') pending.set(id, { index: null, json: '', field: null, last: '', at: 0 });
    };
    const onToolArgs = (id: string, delta: string) => {
      const p = pending.get(id);
      if (!p) return;
      p.json += delta;
      let partial: any;
      try {
        partial = parsePartial(p.json);
      } catch {
        return;
      }
      const block = partial?.block;
      if (p.index === null) {
        const kind = block?.type;
        if (!['heading', 'paragraph', 'callout', 'quiz', 'true-false'].includes(kind) || !partialTypeComplete(p.json)) return;
        p.field = kind === 'quiz' || kind === 'true-false' ? 'prompt' : 'text';
        const draft = provisional(kind);
        p.index = blocks.length;
        blocks.push(draft);
        emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'add', path: `/screens/${si}/blocks/-`, value: draft }] }));
      }
      const value = p.field ? block?.[p.field] : undefined;
      const now = Date.now();
      if (typeof value === 'string' && value !== p.last && now - p.at >= TEXT_THROTTLE_MS) {
        p.last = value;
        p.at = now;
        (blocks[p.index!] as any)[p.field!] = value;
        emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: `/screens/${si}/blocks/${p.index}/${p.field}`, value }] }));
      }
    };
    const results = new Map<string, string>();
    const onToolEnd = (call: LlmToolCall) => {
      const p = pending.get(call.id);
      pending.delete(call.id);
      if (call.name !== 'add_block') return results.set(call.id, 'erro: ferramenta desconhecida');
      const parsed = blockSchema.safeParse((call.args as any)?.block);
      if (!parsed.success) {
        if (p?.index != null) {
          blocks.splice(p.index, 1);
          emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'remove', path: `/screens/${si}/blocks/${p.index}` }] }));
          for (const other of pending.values()) if (other.index != null && other.index > p.index) other.index--;
        }
        const why = parsed.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).slice(0, 3).join('; ');
        return results.set(call.id, `erro: bloco inválido — ${why}`);
      }
      const final = { ...parsed.data, id: p?.index != null ? blocks[p.index].id : newId('b') } as Block;
      if (p?.index != null) {
        blocks[p.index] = final;
        emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: `/screens/${si}/blocks/${p.index}`, value: final }] }));
      } else {
        blocks.push(final);
        emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'add', path: `/screens/${si}/blocks/-`, value: final }] }));
      }
      return results.set(call.id, 'ok');
    };

    const system = `${BASE_PROMPT}
Aula: "${plan.title}". Objetivos: ${plan.objectives.join('; ') || '—'}.
Roteiro: ${plan.outline.map((o, i) => `${i + 1}. ${o.title} — ${o.goal}`).join(' | ')}.
Agora escreva só a tela ${si + 1}, "${item.title}" (objetivo: ${item.goal}), com add_block: um heading, 1 a 3 paragraph curtos,
no máximo um callout e, se fizer sentido, uma atividade (quiz ou true-false). Use table ou chart só quando a tela tiver
dados de verdade para comparar (números, categorias, etapas); nunca invente números precisos sem dizer que são exemplos.
Quando terminar, responda só "pronto".`;
    const messages: LlmMessage[] = [{ role: 'user', text: `Escreva a tela "${item.title}".` }];
    for (let turn = 0; turn < MAX_FILL_TURNS; turn++) {
      results.clear();
      const result = await streamTurn(llm, { system, messages, tools: [ADD_BLOCK], signal }, emit, metrics, { onToolStart, onToolArgs, onToolEnd });
      if (result.calls.length === 0 || result.stop !== 'tool') break;
      messages.push({ role: 'assistant', text: result.text || undefined, toolCalls: result.calls });
      for (const call of result.calls) messages.push({ role: 'tool', toolCallId: call.id, content: results.get(call.id) ?? 'ok' });
    }
    emit(ev({ type: EventType.STEP_FINISHED, stepName }));
  }
  emit(ev({ type: EventType.STATE_DELTA, delta: [{ op: 'replace', path: '/phase', value: 'done' }] }));
}

/** O valor de "type" só conta depois de fechado (evita criar "para" antes de "paragraph"). */
function partialTypeComplete(json: string): boolean {
  return /"type"\s*:\s*"[^"]*"/.test(json);
}

function provisional(kind: string): Block {
  const id = newId('b');
  if (kind === 'quiz') return { id, type: 'quiz', prompt: '', options: [] } as unknown as Block;
  if (kind === 'true-false') return { id, type: 'true-false', prompt: '', statements: [] } as unknown as Block;
  return { id, type: kind, text: '' } as Block;
}
