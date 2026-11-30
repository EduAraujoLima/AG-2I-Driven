import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { newId, type OutlineItem } from '../core/lesson.model';

export type OutlineDraft = { title: string; objectives: string[]; outline: OutlineItem[] };
export const MAX_SCREENS = 6;

@Component({
  selector: 'poc-outline-editor',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card editor">
      <header>
        <h3>Revise o roteiro</h3>
        <p class="muted">O agente parou e está esperando você (interrupção do AG-UI). Edite à vontade e aprove para ele preencher as telas.</p>
      </header>
      <label for="ot">Título</label>
      <input id="ot" [ngModel]="title()" (ngModelChange)="title.set($event)" />
      <ol class="items">
        @for (item of items(); track item.screenId; let i = $index, first = $first, last = $last) {
          <li>
            <span class="n">{{ i + 1 }}</span>
            <div class="fields">
              <input [attr.aria-label]="'Título da tela ' + (i + 1)" [ngModel]="item.title" (ngModelChange)="patch(i, { title: $event })" />
              <input class="goal" [attr.aria-label]="'Objetivo da tela ' + (i + 1)" [ngModel]="item.goal" (ngModelChange)="patch(i, { goal: $event })" placeholder="O que o aluno deve entender" />
            </div>
            <div class="ops">
              <button type="button" [disabled]="first" (click)="move(i, -1)" [attr.aria-label]="'Subir tela ' + (i + 1)">↑</button>
              <button type="button" [disabled]="last" (click)="move(i, 1)" [attr.aria-label]="'Descer tela ' + (i + 1)">↓</button>
              <button type="button" (click)="remove(i)" [attr.aria-label]="'Remover tela ' + (i + 1)">✕</button>
            </div>
          </li>
        }
      </ol>
      <div class="actions">
        <button type="button" (click)="add()" [disabled]="items().length >= max">Adicionar tela</button>
        <span class="spacer"></span>
        <button type="button" (click)="cancel.emit()">Cancelar</button>
        <button type="button" class="primary" (click)="submit()" [disabled]="!valid()">Aprovar e preencher</button>
      </div>
    </section>
  `,
  styles: `
    .editor { padding: 16px; display: grid; gap: 8px; border-color: var(--accent); }
    h3 { margin: 0; }
    header p { margin: 4px 0 8px; font-size: 13px; }
    .items { list-style: none; padding: 0; margin: 8px 0; display: grid; gap: 8px; }
    li { display: grid; grid-template-columns: 24px 1fr auto; gap: 8px; align-items: start; }
    .n { color: var(--muted); padding-top: 8px; text-align: right; }
    .fields { display: grid; gap: 4px; }
    .goal { font-size: 13px; }
    .ops { display: flex; gap: 4px; }
    .ops button { padding: 6px 8px; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .spacer { flex: 1; }
  `,
})
export class OutlineEditor {
  readonly draft = input.required<OutlineDraft>();
  readonly approve = output<OutlineDraft>();
  readonly cancel = output<void>();
  readonly max = MAX_SCREENS;
  readonly title = signal('');
  readonly items = signal<OutlineItem[]>([]);

  constructor() {
    effect(() => {
      const d = this.draft();
      this.title.set(d.title);
      this.items.set(d.outline.map((o) => ({ ...o })));
    });
  }

  valid(): boolean {
    const n = this.items().length;
    return n >= 1 && n <= MAX_SCREENS && this.title().trim() !== '' && this.items().every((i) => i.title.trim() !== '');
  }

  patch(i: number, change: Partial<OutlineItem>): void {
    this.items.update((list) => list.map((it, j) => (j === i ? { ...it, ...change } : it)));
  }

  move(i: number, delta: number): void {
    this.items.update((list) => {
      const next = [...list];
      const [it] = next.splice(i, 1);
      next.splice(i + delta, 0, it);
      return next;
    });
  }

  remove(i: number): void {
    this.items.update((list) => list.filter((_, j) => j !== i));
  }

  add(): void {
    if (this.items().length >= MAX_SCREENS) return;
    this.items.update((list) => [...list, { screenId: newId('s'), title: 'Nova tela', goal: '' }]);
  }

  submit(): void {
    if (!this.valid()) return;
    this.approve.emit({ title: this.title().trim(), objectives: this.draft().objectives, outline: this.items() });
  }
}
