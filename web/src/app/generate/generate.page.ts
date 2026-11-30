import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AgentService } from '../core/agent.service';
import { LessonHandoff } from '../core/lesson-handoff';
import { EventPanel } from '../events/event-panel';
import { LessonView } from '../lesson-view/lesson-view';
import { OutlineEditor, type OutlineDraft } from './outline-editor';
import { errorText } from '../core/errors';

const PHASES: Record<string, string> = {
  idle: 'Pronto para começar',
  outlining: 'Montando o roteiro…',
  'awaiting-approval': 'Esperando sua aprovação',
  filling: 'Preenchendo as telas…',
  done: 'Aula pronta',
};

@Component({
  selector: 'poc-generate',
  imports: [FormsModule, LessonView, OutlineEditor, EventPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="layout">
      <main class="main">
        <form class="card ask" (ngSubmit)="start()">
          <div class="row">
            <div class="grow">
              <label for="topic">Tema da aula</label>
              <input id="topic" name="topic" [(ngModel)]="topic" placeholder="Ex.: Como funciona a fotossíntese" required />
            </div>
            <div>
              <label for="screens">Telas</label>
              <select id="screens" name="screens" [(ngModel)]="screens">
                @for (n of [3, 4, 5, 6]; track n) { <option [ngValue]="n">{{ n }}</option> }
              </select>
            </div>
          </div>
          <div class="row">
            <div class="grow">
              <label for="aud">Público (opcional)</label>
              <input id="aud" name="aud" [(ngModel)]="audience" placeholder="Ex.: técnicos de enfermagem" />
            </div>
            <button type="submit" class="primary" [disabled]="session.running() || !topic.trim()">Gerar roteiro</button>
          </div>
        </form>

        <div class="phase">
          <span class="dot" [class.live]="session.running()"></span>
          <strong>{{ phaseText() }}</strong>
          @if (step()) { <span class="muted">· etapa {{ step() }}</span> }
        </div>
        @if (session.error(); as err) { <p class="error" role="alert">{{ errorText(err) }}</p> }

        @let l = session.state();
        @if (l.title || l.objectives.length) {
          <section class="card head">
            <h2>{{ l.title || '…' }}</h2>
            @if (l.objectives.length) {
              <ul>@for (o of l.objectives; track $index) { <li>{{ o }}</li> }</ul>
            }
            @if (l.outline.length && l.phase !== 'awaiting-approval') {
              <ol class="outline">@for (o of l.outline; track o.screenId) { <li>{{ o.title }} <span class="muted">— {{ o.goal }}</span></li> }</ol>
            }
          </section>
        }
        @if (session.pendingInterrupt() && l.phase === 'awaiting-approval') {
          <poc-outline-editor [draft]="draft()" (approve)="approve($event)" (cancel)="cancelRun()" />
        }
        <poc-lesson-view [lesson]="l" [streaming]="session.running()" />
        @if (l.phase === 'done') {
          <div class="done"><button type="button" class="primary" (click)="openInEditor()">Abrir no editor</button></div>
        }
      </main>
      <aside class="side card">
        <poc-event-panel [events]="session.events()" (clear)="session.clearEvents()" />
      </aside>
    </div>
  `,
  styles: `
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 420px); gap: 16px; padding: 16px; max-width: 1400px; margin: 0 auto; }
    .main { display: grid; gap: 12px; align-content: start; min-width: 0; }
    .side { position: sticky; top: 64px; height: calc(100vh - 80px); overflow: hidden; }
    .ask { padding: 12px 16px; display: grid; gap: 8px; }
    .row { display: flex; gap: 12px; align-items: end; flex-wrap: wrap; }
    .grow { flex: 1; min-width: 200px; }
    .phase { display: flex; gap: 8px; align-items: center; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--line); }
    .dot.live { background: var(--ok); animation: pulse 1s infinite alternate; }
    @keyframes pulse { to { opacity: .3; } }
    .error { color: var(--bad); margin: 0; }
    .head { padding: 16px 18px; }
    .head h2 { margin: 0 0 8px; }
    .head ul { margin: 0 0 8px; padding-left: 20px; }
    .outline { margin: 0; padding-left: 20px; }
    .done { display: flex; justify-content: flex-end; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } .side { position: static; height: 420px; } }
  `,
})
export class GeneratePage {
  private readonly agents = inject(AgentService);
  private readonly handoff = inject(LessonHandoff);
  private readonly router = inject(Router);
  readonly session = this.agents.create('lesson');
  readonly errorText = errorText;
  topic = '';
  audience = '';
  screens = 3;

  readonly phaseText = computed(() => PHASES[this.session.state().phase] ?? this.session.state().phase);
  readonly step = computed(() => {
    const evs = this.session.events();
    for (let i = evs.length - 1; i >= 0; i--) {
      if (evs[i].type === 'STEP_FINISHED') return null;
      if (evs[i].type === 'STEP_STARTED') return (evs[i].payload as { stepName: string }).stepName;
    }
    return null;
  });
  readonly draft = computed<OutlineDraft>(() => {
    const l = this.session.state();
    return { title: l.title, objectives: l.objectives, outline: l.outline };
  });

  start(): void {
    if (!this.topic.trim()) return;
    void this.session.run({ forwardedProps: { topic: this.topic.trim(), audience: this.audience.trim() || undefined, screens: this.screens } });
  }

  approve(d: OutlineDraft): void {
    const id = this.session.pendingInterrupt()?.id;
    if (!id) return;
    void this.session.run({ resume: [{ interruptId: id, status: 'resolved', payload: d }] });
  }

  cancelRun(): void {
    const id = this.session.pendingInterrupt()?.id;
    if (!id) return;
    void this.session.run({ resume: [{ interruptId: id, status: 'cancelled' }] });
  }

  openInEditor(): void {
    this.handoff.lesson = structuredClone(this.session.state());
    void this.router.navigateByUrl('/editor');
  }
}
