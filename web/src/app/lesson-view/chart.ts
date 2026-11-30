import { Component, computed, input } from '@angular/core';
import type { ChartBlock } from '../core/lesson.model';

export type Range = { min: number; max: number };
export type Bar = { x: number; y: number; width: number; height: number; s: number; i: number; value: number };
export type Slice = { start: number; end: number; i: number; value: number };

const W = 480;
const PAD = { left: 44, right: 12, top: 40, bottom: 34 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = 170;
const COLORS = 6;
/** Margem lateral da linha, para o primeiro e o último ponto (e rótulo) não encostarem na borda. */
const LINE_INSET = 24;

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(1, max - 1)) + '…';
}

/** Faixa com o zero incluído; `span` 0 quando tudo é zero (a linha de base fica embaixo). */
function frame(range: Range, h: number) {
  const lo = Math.min(range.min, 0);
  const hi = Math.max(range.max, 0);
  const span = hi - lo;
  const zeroY = span === 0 ? h : (h * hi) / span;
  const scale = span === 0 ? 0 : h / span;
  return { zeroY, scale };
}

export function rangeOf(series: number[][]): Range {
  const all = series.flat();
  return { min: Math.min(0, ...all), max: Math.max(0, ...all) };
}

export function barGeometry(n: number, series: number[][], range: Range, w: number, h: number): Bar[] {
  const { zeroY, scale } = frame(range, h);
  const group = w / n;
  const barW = (group * 0.8) / series.length;
  const bars: Bar[] = [];
  series.forEach((values, s) =>
    values.forEach((value, i) => {
      const height = Math.abs(value) * scale;
      bars.push({ x: i * group + group * 0.1 + s * barW, y: value >= 0 ? zeroY - height : zeroY, width: barW, height, s, i, value });
    }),
  );
  return bars;
}

export function linePoints(values: number[], range: Range, w: number, h: number): [number, number][] {
  const { zeroY, scale } = frame(range, h);
  const n = values.length;
  const step = n > 1 ? w / (n - 1) : 0;
  return values.map((v, i) => [n > 1 ? i * step : w / 2, zeroY - v * scale]);
}

export function pieSlices(values: number[]): Slice[] {
  const clean = values.map((v) => Math.max(0, v));
  const total = clean.reduce((a, v) => a + v, 0);
  let at = 0;
  return clean.map((v, i) => {
    const sweep = total === 0 ? 360 / values.length : (v / total) * 360;
    const slice = { start: at, end: at + sweep, i, value: values[i] };
    at += sweep;
    return slice;
  });
}

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

export function slicePath(s: Slice, cx: number, cy: number, r: number): string {
  if (s.end - s.start >= 359.999) return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
  const [x1, y1] = polar(cx, cy, r, s.start);
  const [x2, y2] = polar(cx, cy, r, s.end);
  const large = s.end - s.start > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1)).replace('.', ',');

@Component({
  selector: 'poc-chart',
  template: `
    @let c = chart();
    <figure>
      <svg [attr.viewBox]="'0 0 ' + width + ' ' + height()" role="img" [attr.aria-label]="c.title">
        <text class="title" [attr.x]="width / 2" y="16" text-anchor="middle">{{ c.title }}</text>
        @if (c.chartType === 'pie') {
          @for (s of slices(); track s.i) {
            <path class="slice c{{ s.i % colors }}" [attr.d]="path(s)"><title>{{ c.labels[s.i] }}: {{ fmt(s.value) }}</title></path>
          }
          @for (s of slices(); track s.i) {
            <g [attr.transform]="'translate(' + (pieLegendX) + ',' + (40 + s.i * 18) + ')'">
              <rect width="10" height="10" class="c{{ s.i % colors }}" />
              <text x="16" y="9">{{ trunc(c.labels[s.i], 22) }} ({{ fmt(s.value) }})</text>
            </g>
          }
        } @else {
          <g [attr.transform]="'translate(' + pad.left + ',' + pad.top + ')'">
            <line class="axis" x1="0" [attr.y1]="zeroY()" [attr.x2]="plotW" [attr.y2]="zeroY()" />
            <text class="tick" x="-6" y="4" text-anchor="end">{{ fmt(range().max) }}</text>
            @if (range().min < 0) { <text class="tick" x="-6" [attr.y]="plotH" text-anchor="end">{{ fmt(range().min) }}</text> }
            <text class="tick" x="-6" [attr.y]="zeroY() + 4" text-anchor="end">0</text>
            @if (c.chartType === 'bar') {
              @for (b of bars(); track $index) {
                <rect class="bar c{{ b.s % colors }}" [attr.x]="b.x" [attr.y]="b.y" [attr.width]="b.width" [attr.height]="b.height"><title>{{ c.series[b.s].name }} · {{ c.labels[b.i] }}: {{ fmt(b.value) }}</title></rect>
                @if (c.series.length === 1) { <text class="val" [attr.x]="b.x + b.width / 2" [attr.y]="b.y - 4" text-anchor="middle">{{ fmt(b.value) }}</text> }
              }
            } @else {
              @for (line of lines(); track $index; let s = $index) {
                <polyline class="line s{{ s % colors }}" [attr.points]="line.points" [attr.transform]="'translate(' + inset + ',0)'" />
                @for (p of line.pts; track $index; let i = $index) {
                  <circle class="dot c{{ s % colors }}" [attr.cx]="p[0] + inset" [attr.cy]="p[1]" r="3.5"><title>{{ c.series[s].name }} · {{ c.labels[i] }}: {{ fmt(c.series[s].values[i]) }}</title></circle>
                }
              }
            }
            @for (l of c.labels; track $index; let i = $index) {
              <text class="label" [attr.x]="labelX(i)" [attr.y]="plotH + 16" text-anchor="middle">{{ trunc(l, labelMax()) }}<title>{{ l }}</title></text>
            }
          </g>
          @if (c.series.length > 1) {
            @for (s of c.series; track $index; let i = $index) {
              <g [attr.transform]="'translate(' + (pad.left + i * 140) + ',' + (height() - 8) + ')'">
                <rect y="-9" width="10" height="10" class="c{{ i % colors }}" />
                <text x="16">{{ trunc(s.name, 18) }}</text>
              </g>
            }
          }
        }
      </svg>
      <details>
        <summary>Ver dados</summary>
        <table>
          <thead><tr><th scope="col"></th>@for (s of c.series; track $index) { <th scope="col">{{ s.name }}</th> }</tr></thead>
          <tbody>
            @for (l of c.labels; track $index; let i = $index) {
              <tr><th scope="row">{{ l }}</th>@for (s of c.series; track $index) { <td>{{ fmt(s.values[i]) }}</td> }</tr>
            }
          </tbody>
        </table>
      </details>
    </figure>
  `,
  styles: `
    figure { margin: 0 0 8px; max-width: 560px; }
    svg { width: 100%; height: auto; display: block; font: 11px var(--sans); }
    .title { font-size: 13px; font-weight: 600; fill: var(--fg); }
    .axis { stroke: var(--line); }
    .tick, .label, .val, text { fill: var(--muted); }
    .val { font-size: 10px; }
    .line { fill: none; stroke-width: 2.5; }
    .slice { stroke: var(--surface); stroke-width: 1.5; }
    .c0 { fill: var(--series-1); } .c1 { fill: var(--series-2); } .c2 { fill: var(--series-3); }
    .c3 { fill: var(--series-4); } .c4 { fill: var(--series-5); } .c5 { fill: var(--series-6); }
    .s0 { stroke: var(--series-1); } .s1 { stroke: var(--series-2); } .s2 { stroke: var(--series-3); }
    details { font-size: 13px; margin-top: 4px; }
    summary { cursor: pointer; color: var(--muted); }
    table { border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid var(--line); padding: 3px 8px; text-align: left; }
    td { text-align: right; font-variant-numeric: tabular-nums; }
  `,
})
export class ChartView {
  readonly chart = input.required<ChartBlock>();
  readonly width = W;
  readonly pad = PAD;
  readonly plotW = PLOT_W;
  readonly plotH = PLOT_H;
  readonly colors = COLORS;
  readonly pieLegendX = 250;
  readonly inset = LINE_INSET;
  readonly fmt = fmt;
  readonly trunc = truncate;

  readonly height = computed(() => {
    const c = this.chart();
    if (c.chartType === 'pie') return Math.max(200, 50 + c.labels.length * 18);
    return PAD.top + PLOT_H + PAD.bottom + (c.series.length > 1 ? 16 : 0);
  });
  readonly range = computed(() => rangeOf(this.chart().series.map((s) => s.values)));
  readonly zeroY = computed(() => frame(this.range(), PLOT_H).zeroY);
  readonly bars = computed(() => {
    const c = this.chart();
    return barGeometry(c.labels.length, c.series.map((s) => s.values), this.range(), PLOT_W, PLOT_H);
  });
  readonly lines = computed(() =>
    this.chart().series.map((s) => {
      const pts = linePoints(s.values, this.range(), PLOT_W - 2 * LINE_INSET, PLOT_H);
      return { pts, points: pts.map((p) => p.join(',')).join(' ') };
    }),
  );
  readonly slices = computed(() => pieSlices(this.chart().series[0]?.values ?? []));
  readonly labelMax = computed(() => Math.max(4, Math.floor(PLOT_W / this.chart().labels.length / 6.5)));

  labelX(i: number): number {
    const n = this.chart().labels.length;
    if (this.chart().chartType === 'line') return LINE_INSET + (n > 1 ? (i * (PLOT_W - 2 * LINE_INSET)) / (n - 1) : (PLOT_W - 2 * LINE_INSET) / 2);
    return (i + 0.5) * (PLOT_W / n);
  }

  path(s: Slice): string {
    return slicePath(s, 120, this.height() / 2 + 6, Math.min(85, this.height() / 2 - 20));
  }
}
