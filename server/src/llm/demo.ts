import type { LlmChunk, LlmClient, LlmRequest, LlmToolCall } from './types.js';

/**
 * LLM de demonstração (POC_FAKE_LLM=1): responde conforme as ferramentas do pedido, para ver a UI sem gastar crédito.
 * Não é o Claude: o conteúdo é fixo.
 */
export class DemoLlm implements LlmClient {
  readonly model = 'demo';
  private n = 0;
  constructor(private readonly delayMs = 40) {}

  async *stream(req: LlmRequest): AsyncIterable<LlmChunk> {
    const names = new Set(req.tools.map((t) => t.name));
    const answered = req.messages.at(-1)?.role === 'tool';
    let chunks: LlmChunk[];
    if (answered) chunks = [...this.text('Pronto.'), this.done('end')];
    else if (names.has('add_outline_item')) chunks = this.outline(req);
    else if (names.has('add_block')) chunks = this.blocks(req);
    else if (names.has('update_block')) chunks = this.copilot(req);
    else chunks = [...this.text('Modo demonstração: não há ferramentas para usar.'), this.done('end')];
    for (const c of chunks) {
      if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
      if (req.signal.aborted) return;
      yield c;
    }
  }

  private outline(req: LlmRequest): LlmChunk[] {
    const user = req.messages.find((m) => m.role === 'user');
    const topic = (user && 'text' in user ? user.text : '').match(/Tema: (.*)/)?.[1] ?? 'o tema';
    const screens = Number((user && 'text' in user ? user.text : '').match(/telas: (\d)/)?.[1] ?? 3);
    const titles = ['O que é', 'Como funciona', 'Na prática', 'Erros comuns', 'Exemplos', 'Revisão'];
    return [
      ...this.text(`Vou montar um roteiro de ${screens} telas sobre ${topic}.`),
      ...this.tool('set_title', { title: `Introdução a ${topic}` }),
      ...this.tool('add_objective', { text: `Explicar o que é ${topic}` }),
      ...this.tool('add_objective', { text: `Aplicar ${topic} num caso simples` }),
      ...titles.slice(0, screens).flatMap((t) => this.tool('add_outline_item', { title: t, goal: `Entender: ${t.toLowerCase()}` })),
      this.done('tool'),
    ];
  }

  private blocks(req: LlmRequest): LlmChunk[] {
    const m = req.system.match(/escreva só a tela (\d+), "([^"]+)"/);
    const screen = m?.[2] ?? 'Tela';
    const n = Number(m?.[1] ?? 1);
    const data: LlmChunk[] =
      n === 1
        ? this.tool('add_block', { block: { type: 'table', caption: 'Exemplo de dados (demonstração)', columns: ['Item', 'Valor'], rows: [['A', '12'], ['B', '20'], ['C', '9']] } }, 3)
        : n === 2
          ? this.tool('add_block', { block: { type: 'chart', chartType: 'bar', title: 'Exemplo de gráfico (demonstração)', labels: ['Manhã', 'Meio-dia', 'Tarde'], series: [{ name: 'Valor', values: [12, 20, 9] }] } }, 3)
          : [];
    return [
      ...this.tool('add_block', { block: { type: 'heading', text: screen } }),
      ...this.tool('add_block', { block: { type: 'paragraph', text: `Este é um texto de demonstração para a tela "${screen}". Com a chave configurada, o Claude escreve aqui o conteúdo de verdade, e você vê o texto chegando aos poucos.` } }, 12),
      ...data,
      ...this.tool('add_block', { block: { type: 'quiz', prompt: 'Qual destas frases é verdadeira?', options: [{ text: 'Este é o modo demonstração', correct: true, feedback: 'Isso.' }, { text: 'Este texto veio do Claude', correct: false, feedback: 'Ainda não.' }] } }, 4),
      this.done('tool'),
    ];
  }

  private copilot(req: LlmRequest): LlmChunk[] {
    let lesson: any = {};
    try {
      const marker = 'Aula atual (JSON):\n';
      lesson = JSON.parse(req.system.slice(req.system.indexOf(marker) + marker.length));
    } catch {
      /* sem aula */
    }
    const screen = lesson.screens?.find((s: any) => s.blocks?.some((b: any) => b.type === 'paragraph'));
    const block = screen?.blocks.find((b: any) => b.type === 'paragraph');
    if (!screen || !block) return [...this.text('Não achei um parágrafo para ajustar (modo demonstração).'), this.done('end')];
    return [
      ...this.text('Vou reescrever o primeiro parágrafo de forma mais direta.'),
      ...this.tool('update_block', { screenId: screen.id, blockId: block.id, block: { type: 'paragraph', text: `${block.text} (revisado no modo demonstração)` } }, 6),
      this.done('tool'),
    ];
  }

  private text(s: string): LlmChunk[] {
    return s.match(/.{1,12}/gs)!.map((delta) => ({ type: 'text', delta }));
  }

  private tool(name: string, args: unknown, parts = 2): LlmChunk[] {
    const call: LlmToolCall = { id: `demo-${++this.n}`, name, args };
    const json = JSON.stringify(args);
    const size = Math.ceil(json.length / parts);
    const out: LlmChunk[] = [{ type: 'tool-start', id: call.id, name }];
    for (let i = 0; i < json.length; i += size) out.push({ type: 'tool-args', id: call.id, delta: json.slice(i, i + size) });
    out.push({ type: 'tool-end', id: call.id, args });
    return out;
  }

  private done(stop: 'end' | 'tool'): LlmChunk {
    return { type: 'done', stop, usage: { input: 0, output: 0 } };
  }
}
