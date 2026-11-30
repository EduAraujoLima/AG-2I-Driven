import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import type { LoggedEvent } from '../core/agent.service';

export type EventRow = { key: string; type: string; family: string; at: number; count: number; first: LoggedEvent; last: LoggedEvent; items: LoggedEvent[] };

const GROUPABLE = new Set(['TEXT_MESSAGE_CONTENT', 'TOOL_CALL_ARGS']);

function groupKey(e: LoggedEvent): string | null {
  if (!GROUPABLE.has(e.type)) return null;
  const p = e.payload as { messageId?: string; toolCallId?: string };
  return `${e.type}:${p.messageId ?? p.toolCallId ?? ''}`;
}

function familyOf(type: string): string {
  if (type.startsWith('RUN_') || type.startsWith('STEP_')) return 'run';
  if (type.startsWith('TEXT_')) return 'text';
  if (type.startsWith('TOOL_')) return 'tool';
  if (type.startsWith('STATE_') || type.startsWith('MESSAGES_')) return 'state';
  return 'other';
}

/** Junta TEXT_MESSAGE_CONTENT / TOOL_CALL_ARGS seguidos do mesmo id numa linha só. */
export function groupEvents(events: LoggedEvent[]): EventRow[] {
  const rows: EventRow[] = [];
  for (const e of events) {
    const key = groupKey(e);
    const prev = rows.at(-1);
    if (key && prev && prev.key === key) {
      prev.count++;
      prev.last = e;
      prev.items.push(e);
      continue;
    }
    rows.push({ key: key ?? `#${e.seq}`, type: e.type, family: familyOf(e.type), at: e.at, count: 1, first: e, last: e, items: [e] });
  }
  return rows;
}

function summary(row: EventRow): string {
  const p = row.first.payload as Record<string, any>;
  switch (row.type) {
    case 'TEXT_MESSAGE_CONTENT':
      return row.items.map((i) => (i.payload as any).delta).join('').slice(0, 80);
    case 'TOOL_CALL_START':
      return p['toolCallName'];
    case 'TOOL_CALL_ARGS':
      return row.items.map((i) => (i.payload as any).delta).join('').slice(0, 80);
    case 'STATE_DELTA':
      return (p['delta'] as any[]).map((op) => `${op.op} ${op.path}`).join(', ').slice(0, 80);
    case 'STEP_STARTED':
    case 'STEP_FINISHED':
      return p['stepName'];
    case 'RUN_FINISHED':
      return p['outcome']?.type ?? '';
    case 'RUN_ERROR':
      return p['message'];
    default:
      return '';
  }
}

@Component({
  selector: 'poc-event-panel',
  imports: [JsonPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <header>
        <strong>Eventos AG-UI</strong>
        <span class="muted">{{ events().length }}</span>
        <span class="spacer"></span>
        <button type="button" (click)="copy()">{{ copied() ? 'Copiado' : 'Copiar log' }}</button>
        <button type="button" (click)="clear.emit()">Limpar</button>
      </header>
      <div class="counts">
        @for (c of counts(); track c[0]) {
          <span class="count fam-{{ family(c[0]) }}" [attr.data-count]="c[0]">{{ c[0] }} <b>{{ c[1] }}</b></span>
        }
      </div>
      <ol class="rows">
        @for (row of rows(); track row.key + row.first.seq) {
          <li data-row class="fam-{{ row.family }}" [class.open]="open() === row.first.seq">
            <button type="button" class="row" (click)="toggle(row.first.seq)">
              <span class="t">+{{ row.at }}ms</span>
              <span class="type">{{ row.type }}</span>
              @if (row.count > 1) {
                <span class="mult">×{{ row.count }}</span>
              }
              <span class="sum">{{ summarize(row) }}</span>
            </button>
            @if (open() === row.first.seq) {
              <pre>{{ (row.count > 1 ? itemsPayload(row) : row.first.payload) | json }}</pre>
            }
          </li>
        } @empty {
          <li class="muted empty">Nenhum evento ainda.</li>
        }
      </ol>
    </section>
  `,
  styles: `
    :host { display: block; min-height: 0; }
    .panel { display: flex; flex-direction: column; height: 100%; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
    header { display: flex; gap: 8px; align-items: center; padding: 8px; border-bottom: 1px solid var(--line); }
    header strong { font-family: var(--sans); font-size: 13px; }
    .spacer { flex: 1; }
    .counts { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px; border-bottom: 1px solid var(--line); }
    .count { padding: 1px 6px; border-radius: 4px; background: var(--chip); }
    .rows { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
    .row { all: unset; box-sizing: border-box; display: flex; gap: 8px; width: 100%; padding: 3px 8px; cursor: pointer; border-left: 3px solid transparent; }
    .row:hover, .row:focus-visible { background: var(--hover); }
    .t { color: var(--muted); min-width: 56px; text-align: right; }
    .type { font-weight: 600; }
    .mult { color: var(--muted); }
    .sum { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
    pre { margin: 0; padding: 6px 8px 8px 72px; white-space: pre-wrap; word-break: break-word; background: var(--hover); max-height: 280px; overflow: auto; }
    .fam-run .row, .count.fam-run { border-left-color: var(--c-run); }
    .fam-text .row { border-left-color: var(--c-text); }
    .fam-tool .row { border-left-color: var(--c-tool); }
    .fam-state .row { border-left-color: var(--c-state); }
    .count.fam-run { background: color-mix(in srgb, var(--c-run) 18%, transparent); }
    .count.fam-text { background: color-mix(in srgb, var(--c-text) 18%, transparent); }
    .count.fam-tool { background: color-mix(in srgb, var(--c-tool) 18%, transparent); }
    .count.fam-state { background: color-mix(in srgb, var(--c-state) 18%, transparent); }
    .muted { color: var(--muted); }
    .empty { padding: 12px 8px; }
  `,
})
export class EventPanel {
  readonly events = input.required<LoggedEvent[]>();
  readonly clear = output<void>();
  readonly open = signal<number | null>(null);
  readonly copied = signal(false);
  readonly rows = computed(() => groupEvents(this.events()));
  readonly counts = computed(() => {
    const m = new Map<string, number>();
    for (const e of this.events()) m.set(e.type, (m.get(e.type) ?? 0) + 1);
    return [...m.entries()];
  });

  summarize = summary;
  family = familyOf;

  itemsPayload(row: EventRow): unknown[] {
    return row.items.map((i) => i.payload);
  }

  toggle(seq: number): void {
    this.open.update((o) => (o === seq ? null : seq));
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(JSON.stringify(this.events(), null, 2));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      /* sem permissão */
    }
  }
}
