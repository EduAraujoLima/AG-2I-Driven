import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Message, ToolMessage } from '@ag-ui/core';
import { AgentService } from '../core/agent.service';
import { errorText } from '../core/errors';
import { LessonHandoff } from '../core/lesson-handoff';
import { newId, type Block, type BlockType, type LessonState } from '../core/lesson.model';
import { EventPanel } from '../events/event-panel';
import { BlockView } from '../lesson-view/lesson-view';
import { applyTool, FRONTEND_TOOLS } from './frontend-tools';

const MAX_ROUNDS = 5;

function sampleLesson(): LessonState {
  return {
    title: 'Exemplo: higiene das mãos',
    objectives: ['Explicar por que lavar as mãos evita infecções'],
    outline: [],
    phase: 'done',
    screens: [
      {
        id: 's-exemplo1',
        title: 'Por que lavar as mãos',
        blocks: [
          { id: 'b-ex1', type: 'heading', text: 'Por que lavar as mãos' },
          { id: 'b-ex2', type: 'paragraph', text: 'As mãos levam microrganismos de um lugar para outro. Lavar as mãos do jeito certo corta esse caminho e evita boa parte das infecções.' },
        ],
      },
    ],
  };
}

function blank(type: BlockType): Block {
  const id = newId('b');
  if (type === 'quiz') return { id, type, prompt: 'Pergunta', options: [{ text: 'Opção A', correct: true, feedback: '' }, { text: 'Opção B', correct: false, feedback: '' }] };
  if (type === 'true-false') return { id, type, prompt: 'Marque V ou F', statements: [{ text: 'Afirmação', correct: true }] };
  if (type === 'table') return { id, type, caption: '', columns: ['Coluna 1', 'Coluna 2'], rows: [['', ''], ['', '']] };
  if (type === 'chart') return { id, type, chartType: 'bar', title: 'Gráfico', labels: ['A', 'B', 'C'], series: [{ name: 'Série 1', values: [3, 5, 2] }] };
  return { id, type, text: type === 'heading' ? 'Título' : 'Texto' };
}

type ChatItem = { kind: 'user' | 'assistant' | 'tool-call' | 'tool-result'; text: string };

@Component({
  selector: 'poc-editor',
  imports: [FormsModule, EventPanel, BlockView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let l = session.state();
    <div class="layout">
      <nav class="screens card" aria-label="Telas">
        <div class="title">{{ l.title }}</div>
        @for (s of l.screens; track s.id; let i = $index) {
          <button type="button" class="screen-btn" [class.active]="s.id === currentId()" (click)="selected.set(s.id)">{{ i + 1 }}. {{ s.title }}</button>
        }
        <button type="button" class="link" (click)="addScreen()">+ tela</button>
      </nav>

      <main class="canvas">
        @if (current(); as screen) {
          <div class="card screen">
            <input class="screen-title" aria-label="Título da tela" [ngModel]="screen.title" (ngModelChange)="editScreenTitle(screen.id, $event)" />
            @for (b of screen.blocks; track b.id; let bi = $index) {
              <div class="block" [class.flash]="flash() === b.id">
                <div class="block-bar">
                  <span class="tag">{{ b.type }}</span>
                  <span class="spacer"></span>
                  <button type="button" class="link" (click)="preview.set(preview() === b.id ? null : b.id)">{{ preview() === b.id ? 'editar' : 'ver' }}</button>
                  <button type="button" class="link" [attr.aria-label]="'Apagar bloco ' + (bi + 1)" (click)="removeBlock(screen.id, b.id)">apagar</button>
                </div>
                @if (preview() === b.id) {
                  <poc-block [block]="b" />
                } @else {
                  @switch (b.type) {
                    @case ('quiz') {
                      <input aria-label="Pergunta" [ngModel]="b.prompt" (ngModelChange)="editField(screen.id, b.id, 'prompt', $event)" />
                      @for (o of b.options; track $index; let oi = $index) {
                        <div class="opt">
                          <input type="checkbox" [checked]="o.correct" (change)="editOption(screen.id, b.id, oi, 'correct', $any($event.target).checked)" [attr.aria-label]="'Opção ' + (oi + 1) + ' correta'" />
                          <input [attr.aria-label]="'Opção ' + (oi + 1)" [ngModel]="o.text" (ngModelChange)="editOption(screen.id, b.id, oi, 'text', $event)" />
                        </div>
                      }
                    }
                    @case ('true-false') {
                      <input aria-label="Enunciado" [ngModel]="b.prompt" (ngModelChange)="editField(screen.id, b.id, 'prompt', $event)" />
                      @for (s of b.statements; track $index; let si = $index) {
                        <div class="opt">
                          <input type="checkbox" [checked]="s.correct" (change)="editStatement(screen.id, b.id, si, $any($event.target).checked)" [attr.aria-label]="'Afirmação ' + (si + 1) + ' verdadeira'" />
                          <span>{{ s.text }}</span>
                        </div>
                      }
                    }
                    @default {
                      <textarea [attr.aria-label]="'Texto do bloco ' + (bi + 1)" [rows]="b.type === 'heading' ? 1 : 3" [ngModel]="$any(b).text" (ngModelChange)="editField(screen.id, b.id, 'text', $event)"></textarea>
                    }
                  }
                }
              </div>
            } @empty {
              <p class="muted">Tela vazia. Adicione um bloco ou peça ao copiloto.</p>
            }
            <div class="add">
              @for (t of types; track t) { <button type="button" (click)="addBlock(screen.id, t)">+ {{ t }}</button> }
            </div>
          </div>
        } @else {
          <p class="muted">Nenhuma tela. Crie uma ou peça ao copiloto.</p>
        }
      </main>

      <aside class="side card">
        <div class="tabs" role="tablist">
          <button type="button" role="tab" [attr.aria-selected]="tab() === 'chat'" [class.on]="tab() === 'chat'" (click)="tab.set('chat')">Copiloto</button>
          <button type="button" role="tab" [attr.aria-selected]="tab() === 'events'" [class.on]="tab() === 'events'" (click)="tab.set('events')">Eventos ({{ session.events().length }})</button>
        </div>
        @if (tab() === 'chat') {
          <div class="chat">
            <ol class="msgs">
              @for (m of chat(); track $index) {
                <li class="msg {{ m.kind }}">{{ m.text }}</li>
              } @empty {
                <li class="muted hint">Peça algo como "transforme o parágrafo em três frases curtas" ou "crie um quiz sobre esta tela".</li>
              }
              @if (session.running()) { <li class="muted">…</li> }
            </ol>
            @if (session.error(); as err) { <p class="error" role="alert">{{ errorText(err) }}</p> }
            <form class="ask" (ngSubmit)="send()">
              <textarea name="q" rows="2" aria-label="Mensagem ao copiloto" [(ngModel)]="question" (keydown.enter)="onEnter($any($event))"></textarea>
              <button type="submit" class="primary" [disabled]="busy() || !question.trim()">Enviar</button>
            </form>
          </div>
        } @else {
          <poc-event-panel [events]="session.events()" (clear)="session.clearEvents()" />
        }
      </aside>
    </div>
  `,
  styles: `
    .layout { display: grid; grid-template-columns: 220px minmax(0, 1fr) minmax(320px, 420px); gap: 16px; padding: 16px; max-width: 1500px; margin: 0 auto; }
    .screens { padding: 8px; display: grid; gap: 4px; align-content: start; }
    .title { font-weight: 700; padding: 6px 8px; }
    .screen-btn { text-align: left; border: 0; background: none; padding: 6px 8px; }
    .screen-btn.active { background: var(--chip); font-weight: 600; }
    .canvas { min-width: 0; }
    .screen { padding: 16px; display: grid; gap: 12px; }
    .screen-title { font-size: 18px; font-weight: 600; }
    .block { border: 1px solid var(--line); border-radius: 6px; padding: 8px; display: grid; gap: 6px; transition: background .6s; }
    .block.flash { background: var(--flash); }
    .block-bar { display: flex; gap: 8px; align-items: center; }
    .tag { font-size: 11px; text-transform: uppercase; color: var(--muted); }
    .spacer { flex: 1; }
    .opt { display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: center; }
    .opt input[type=checkbox] { width: auto; }
    .add { display: flex; gap: 6px; flex-wrap: wrap; }
    .add button { font-size: 13px; }
    .side { position: sticky; top: 64px; height: calc(100vh - 80px); display: flex; flex-direction: column; overflow: hidden; }
    .tabs { display: flex; border-bottom: 1px solid var(--line); }
    .tabs button { flex: 1; border: 0; border-radius: 0; background: none; padding: 10px; border-bottom: 2px solid transparent; }
    .tabs button.on { border-bottom-color: var(--accent); font-weight: 600; }
    .side poc-event-panel { flex: 1; min-height: 0; }
    .chat { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .msgs { list-style: none; margin: 0; padding: 12px; display: grid; gap: 8px; overflow: auto; flex: 1; align-content: start; }
    .msg { padding: 8px 10px; border-radius: 8px; white-space: pre-wrap; }
    .msg.user { background: var(--accent); color: var(--accent-fg); justify-self: end; max-width: 85%; }
    .msg.assistant { background: var(--chip); max-width: 90%; }
    .msg.tool-call, .msg.tool-result { font: 12px ui-monospace, monospace; color: var(--muted); padding: 2px 10px; }
    .hint { font-size: 13px; }
    .error { color: var(--bad); margin: 0 12px; }
    .ask { display: flex; gap: 8px; padding: 12px; border-top: 1px solid var(--line); align-items: end; }
    @media (max-width: 1100px) { .layout { grid-template-columns: 1fr; } .side { position: static; height: 520px; } }
  `,
})
export class EditorPage {
  private readonly agents = inject(AgentService);
  private readonly handoff = inject(LessonHandoff);
  readonly session = this.agents.create('copilot', this.handoff.lesson ?? sampleLesson());
  readonly errorText = errorText;
  readonly types: BlockType[] = ['heading', 'paragraph', 'callout', 'quiz', 'true-false'];
  readonly selected = signal<string | null>(null);
  readonly flash = signal<string | null>(null);
  readonly preview = signal<string | null>(null);
  readonly tab = signal<'chat' | 'events'>('chat');
  readonly busy = signal(false);
  question = '';

  readonly currentId = computed(() => {
    const screens = this.session.state().screens;
    const sel = this.selected();
    return screens.some((s) => s.id === sel) ? sel : (screens[0]?.id ?? null);
  });
  readonly current = computed(() => this.session.state().screens.find((s) => s.id === this.currentId()) ?? null);
  readonly chat = computed<ChatItem[]>(() => {
    const out: ChatItem[] = [];
    for (const m of this.session.messages() as any[]) {
      if (m.role === 'user') out.push({ kind: 'user', text: String(m.content).replace(/\n\n\(Tela aberta no editor: [^)]*\)$/, '') });
      if (m.role === 'assistant') {
        if (m.content) out.push({ kind: 'assistant', text: String(m.content) });
        for (const c of m.toolCalls ?? []) out.push({ kind: 'tool-call', text: `→ ${c.function.name}` });
      }
      if (m.role === 'tool') out.push({ kind: 'tool-result', text: `← ${m.content}` });
    }
    return out;
  });

  constructor() {
    this.handoff.lesson = null;
  }

  onEnter(e: KeyboardEvent): void {
    if (e.shiftKey) return;
    e.preventDefault();
    void this.send();
  }

  async send(): Promise<void> {
    const text = this.question.trim();
    if (!text || this.busy()) return;
    this.question = '';
    this.busy.set(true);
    try {
      this.session.agent.addMessage({ id: newId('u'), role: 'user', content: `${text}\n\n(Tela aberta no editor: ${this.currentId() ?? 'nenhuma'})` });
      for (let round = 0; round < MAX_ROUNDS; round++) {
        await this.session.run({ tools: FRONTEND_TOOLS });
        if (this.session.error()) break;
        const pending = this.pendingCalls();
        if (pending.length === 0) break;
        for (const call of pending) await this.execute(call.id, call.function.name, call.function.arguments);
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Chamadas da última mensagem do assistente ainda sem resposta `tool`. */
  private pendingCalls(): { id: string; function: { name: string; arguments: string } }[] {
    const msgs = this.session.agent.messages as Message[];
    const last = [...msgs].reverse().find((m) => m.role === 'assistant') as any;
    const answered = new Set(msgs.filter((m) => m.role === 'tool').map((m) => (m as ToolMessage).toolCallId));
    return (last?.toolCalls ?? []).filter((c: any) => !answered.has(c.id));
  }

  private async execute(id: string, name: string, rawArgs: string): Promise<void> {
    let args: unknown = {};
    try {
      args = JSON.parse(rawArgs || '{}');
    } catch {
      return this.reply(id, 'erro: argumentos não são JSON válido');
    }
    if (name === 'delete_block' && !confirm('O copiloto quer apagar um bloco. Permitir?')) return this.reply(id, 'recusado pelo autor');
    const out = applyTool(this.session.state(), name, args);
    if (out.lesson !== this.session.state()) this.session.setState(out.lesson);
    if (out.selectScreenId) this.selected.set(out.selectScreenId);
    if (out.changedBlockId) this.blink(out.changedBlockId);
    this.reply(id, out.result);
  }

  private reply(toolCallId: string, content: string): void {
    this.session.agent.addMessage({ id: newId('t'), role: 'tool', toolCallId, content });
    this.session.messages.set(structuredClone(this.session.agent.messages) as Message[]);
  }

  private blink(id: string): void {
    this.flash.set(id);
    setTimeout(() => this.flash() === id && this.flash.set(null), 2000);
  }

  // Edição manual: cada mudança troca o estado do agente (vai no próximo run).
  private mutate(fn: (l: LessonState) => void): void {
    const next = structuredClone(this.session.state());
    fn(next);
    this.session.setState(next);
  }
  private block(l: LessonState, sid: string, bid: string): any {
    return l.screens.find((s) => s.id === sid)?.blocks.find((b) => b.id === bid);
  }
  editScreenTitle(sid: string, title: string): void {
    this.mutate((l) => {
      const s = l.screens.find((x) => x.id === sid);
      if (s) s.title = title;
    });
  }
  editField(sid: string, bid: string, field: 'text' | 'prompt', value: string): void {
    this.mutate((l) => {
      const b = this.block(l, sid, bid);
      if (b) b[field] = value;
    });
  }
  editOption(sid: string, bid: string, i: number, field: 'text' | 'correct', value: string | boolean): void {
    this.mutate((l) => {
      const b = this.block(l, sid, bid);
      if (b?.options?.[i]) b.options[i][field] = value;
    });
  }
  editStatement(sid: string, bid: string, i: number, value: boolean): void {
    this.mutate((l) => {
      const b = this.block(l, sid, bid);
      if (b?.statements?.[i]) b.statements[i].correct = value;
    });
  }
  addBlock(sid: string, type: BlockType): void {
    this.mutate((l) => l.screens.find((s) => s.id === sid)?.blocks.push(blank(type)));
  }
  removeBlock(sid: string, bid: string): void {
    this.mutate((l) => {
      const s = l.screens.find((x) => x.id === sid);
      if (s) s.blocks = s.blocks.filter((b) => b.id !== bid);
    });
  }
  addScreen(): void {
    const id = newId('s');
    this.mutate((l) => l.screens.push({ id, title: 'Nova tela', blocks: [] }));
    this.selected.set(id);
  }
}
