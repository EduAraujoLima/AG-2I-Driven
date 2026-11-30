import { EventType, type BaseEvent, type RunAgentInput } from '@ag-ui/core';
import type { LlmClient, LlmTool } from '../llm/types.js';
import type { RunMetrics } from '../metrics.js';
import { toLlmMessages } from './convert.js';
import { failRun, streamTurn, usageOf, type Emit } from './turn.js';

const SYSTEM = `Você é o copiloto de um editor de aulas em português do Brasil. O autor pede mudanças e você as faz
chamando as ferramentas do editor (elas rodam na tela do autor e devolvem o resultado). Use os ids exatos da aula abaixo.
Faça só o que foi pedido; explique em uma frase curta o que vai fazer antes de chamar a ferramenta, e confirme em uma
frase quando terminar. Blocos possíveis: heading{text}, paragraph{text}, callout{text},
quiz{prompt, options:[{text, correct, feedback}]}, true-false{prompt, statements:[{text, correct}]},
table{caption?, columns:[...], rows:[[...]]} (cada linha com uma célula por coluna) e
chart{chartType: bar|line|pie, title, labels:[...], series:[{name, values:[números]}]} (values do mesmo tamanho de labels; pie com 1 série).
Para pôr um bloco no fim da tela, use insert_block com afterBlockId = id do último bloco da tela.`;

const ev = (e: Record<string, unknown>) => e as unknown as BaseEvent;

/** O copiloto não executa ferramenta: repassa a chamada ao frontend e encerra o run; o frontend devolve o resultado num novo run. */
export async function runCopilotAgent(input: RunAgentInput, llm: LlmClient, emit: Emit, signal: AbortSignal, metrics: RunMetrics): Promise<void> {
  emit(ev({ type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId }));
  try {
    const tools: LlmTool[] = (input.tools ?? []).map((t) => ({ name: t.name, description: t.description, parameters: (t.parameters as Record<string, unknown>) ?? { type: 'object', properties: {} } }));
    const system = `${SYSTEM}\n\nAula atual (JSON):\n${JSON.stringify(input.state ?? {})}`;
    await streamTurn(llm, { system, messages: toLlmMessages(input.messages ?? []), tools, signal }, emit, metrics, {
      onToolStart: (toolCallId, toolCallName, parentMessageId) =>
        emit(ev({ type: EventType.TOOL_CALL_START, toolCallId, toolCallName, ...(parentMessageId ? { parentMessageId } : {}) })),
      onToolArgs: (toolCallId, delta) => emit(ev({ type: EventType.TOOL_CALL_ARGS, toolCallId, delta })),
      onToolEnd: (call) => emit(ev({ type: EventType.TOOL_CALL_END, toolCallId: call.id })),
    });
    emit(ev({ type: EventType.RUN_FINISHED, threadId: input.threadId, runId: input.runId, outcome: { type: 'success' }, usage: usageOf(metrics) }));
  } catch (err) {
    failRun(err, emit, signal);
  }
}
