import type { Message } from '@ag-ui/core';
import type { LlmMessage } from '../llm/types.js';

const asText = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((p: any) => (p?.type === 'text' ? p.text : '')).join('') : '';

function parseArgs(raw: string): unknown {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const ORPHAN_RESULT = 'erro: execução interrompida, a ferramenta não rodou';

/**
 * Toda chamada de ferramenta precisa de uma resposta antes da próxima mensagem (o Claude recusa o pedido sem ela).
 * Um run que caiu no meio deixa chamadas sem resposta: elas ganham uma resposta de erro.
 */
function closeOrphans(messages: LlmMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  let open: string[] = [];
  const flush = () => {
    for (const id of open) out.push({ role: 'tool', toolCallId: id, content: ORPHAN_RESULT });
    open = [];
  };
  for (const m of messages) {
    if (m.role === 'tool') {
      if (!open.includes(m.toolCallId)) continue; // resposta sem chamada: o Claude também recusaria
      open = open.filter((id) => id !== m.toolCallId);
      out.push(m);
      continue;
    }
    flush();
    out.push(m);
    if (m.role === 'assistant') open = (m.toolCalls ?? []).map((c) => c.id);
  }
  flush();
  return out;
}

/** AG-UI → mensagens do LLM. Só user, assistant e tool; o resto (system, developer, activity, reasoning) fica de fora. */
export function toLlmMessages(messages: Message[]): LlmMessage[] {
  return closeOrphans(convert(messages));
}

function convert(messages: Message[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const m of messages as any[]) {
    if (m.role === 'user') {
      const text = asText(m.content);
      if (text) out.push({ role: 'user', text });
    } else if (m.role === 'assistant') {
      const text = asText(m.content);
      const toolCalls = (m.toolCalls ?? []).map((c: any) => ({ id: c.id, name: c.function?.name, args: parseArgs(c.function?.arguments ?? '') }));
      if (!text && toolCalls.length === 0) continue;
      out.push({ role: 'assistant', ...(text ? { text } : {}), ...(toolCalls.length > 0 ? { toolCalls } : {}) });
    } else if (m.role === 'tool') {
      out.push({ role: 'tool', toolCallId: m.toolCallId, content: asText(m.content) || (m.error ? `erro: ${m.error}` : '') });
    }
  }
  return out;
}
