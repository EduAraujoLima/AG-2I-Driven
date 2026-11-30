import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import type { Block, LessonState } from '../core/lesson.model';
import { ChartView } from './chart';

@Component({
  selector: 'poc-block',
  imports: [ChartView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let b = block();
    @switch (b.type) {
      @case ('heading') { <h3>{{ b.text }}<span class="caret"></span></h3> }
      @case ('paragraph') { <p>{{ b.text }}<span class="caret"></span></p> }
      @case ('callout') { <aside class="callout">{{ b.text }}<span class="caret"></span></aside> }
      @case ('quiz') {
        <div class="activity">
          <p class="prompt">{{ b.prompt }}<span class="caret"></span></p>
          @for (o of b.options; track $index) {
            <button type="button" class="opt" [class.right]="picked() === $index && o.correct" [class.wrong]="picked() === $index && !o.correct" (click)="picked.set($index)">{{ o.text }}</button>
            @if (picked() === $index) { <p class="feedback">{{ o.feedback }}</p> }
          }
        </div>
      }
      @case ('table') {
        <div class="table-wrap">
          <table class="data">
            @if (b.caption) { <caption>{{ b.caption }}</caption> }
            <thead><tr>@for (c of b.columns; track $index) { <th scope="col">{{ c }}</th> }</tr></thead>
            <tbody>
              @for (r of b.rows; track $index) {
                <tr>@for (cell of r; track $index) { <td>{{ cell }}</td> }</tr>
              }
            </tbody>
          </table>
        </div>
      }
      @case ('chart') { <poc-chart [chart]="b" /> }
      @case ('true-false') {
        <div class="activity">
          <p class="prompt">{{ b.prompt }}<span class="caret"></span></p>
          @for (s of b.statements; track $index) {
            <div class="tf">
              <span>{{ s.text }}</span>
              <button type="button" (click)="answer($index, true)" [class.right]="answers()[$index] === true && s.correct" [class.wrong]="answers()[$index] === true && !s.correct">V</button>
              <button type="button" (click)="answer($index, false)" [class.right]="answers()[$index] === false && !s.correct" [class.wrong]="answers()[$index] === false && s.correct">F</button>
            </div>
          }
        </div>
      }
    }
  `,
  styles: `
    :host { display: block; }
    h3 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 8px; }
    .callout { border-left: 4px solid var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); padding: 8px 12px; border-radius: 4px; margin: 0 0 8px; }
    .activity { border: 1px dashed var(--line); border-radius: 6px; padding: 10px 12px; margin: 0 0 8px; display: grid; gap: 6px; }
    .prompt { font-weight: 600; }
    .opt { text-align: left; }
    .right { border-color: var(--ok); background: color-mix(in srgb, var(--ok) 15%, transparent); }
    .wrong { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 15%, transparent); }
    .feedback { font-size: 13px; color: var(--muted); margin: 0 0 4px 8px; }
    .table-wrap { overflow-x: auto; margin: 0 0 8px; }
    .data { border-collapse: collapse; width: 100%; font-size: 14px; }
    .data caption { text-align: left; font-weight: 600; padding-bottom: 6px; }
    .data th, .data td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; }
    .data thead th { background: var(--chip); }
    .tf { display: grid; grid-template-columns: 1fr auto auto; gap: 6px; align-items: center; }
    .caret { display: none; }
    :host(.streaming) .caret { display: inline-block; width: 7px; height: 1em; margin-left: 2px; vertical-align: -2px; background: var(--accent); animation: blink 1s steps(2) infinite; }
    @keyframes blink { 50% { opacity: 0; } }
  `,
})
export class BlockView {
  readonly block = input.required<Block>();
  readonly picked = signal<number | null>(null);
  readonly answers = signal<Record<number, boolean>>({});

  answer(i: number, value: boolean): void {
    this.answers.update((a) => ({ ...a, [i]: value }));
  }
}

@Component({
  selector: 'poc-lesson-view',
  imports: [BlockView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let l = lesson();
    @for (screen of l.screens; track screen.id; let i = $index) {
      <article class="card screen" [id]="'screen-' + screen.id">
        <div class="label">Tela {{ i + 1 }} · {{ screen.title }}</div>
        @for (b of screen.blocks; track b.id; let last = $last) {
          <poc-block [block]="b" [class.flash]="highlight() === b.id" [class.streaming]="streaming() && last && screen.id === l.screens.at(-1)?.id" />
        } @empty {
          <p class="muted">Escrevendo…</p>
        }
      </article>
    }
  `,
  styles: `
    :host { display: grid; gap: 12px; }
    .screen { padding: 16px 18px; }
    .label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; margin-bottom: 8px; }
    poc-block { border-radius: 6px; transition: background .6s; }
    poc-block.flash { background: var(--flash); }
  `,
})
export class LessonView {
  readonly lesson = input.required<LessonState>();
  readonly highlight = input<string | null>(null);
  readonly streaming = input(false);
}
