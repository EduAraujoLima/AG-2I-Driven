import { TestBed } from '@angular/core/testing';
import { barGeometry, ChartView, linePoints, pieSlices, truncate } from './chart';
import type { ChartBlock } from '../core/lesson.model';

describe('geometria do gráfico', () => {
  it('pieSlices: ângulos somam 360 e a maior fatia tem 180', () => {
    const s = pieSlices([1, 1, 2]);
    expect(s.reduce((a, x) => a + (x.end - x.start), 0)).toBeCloseTo(360);
    expect(Math.max(...s.map((x) => x.end - x.start))).toBeCloseTo(180);
  });
  it('pieSlices com tudo zero não gera NaN', () => {
    expect(pieSlices([0, 0]).every((x) => Number.isFinite(x.start) && Number.isFinite(x.end))).toBe(true);
  });
  it('linePoints com todos zero não gera NaN', () => {
    const pts = linePoints([0, 0, 0], { min: 0, max: 0 }, 400, 200);
    expect(pts.flat().every(Number.isFinite)).toBe(true);
  });
  it('barGeometry com todos zero dá altura 0 sem NaN', () => {
    const bars = barGeometry(3, [[0, 0, 0]], { min: 0, max: 0 }, 400, 200);
    expect(bars).toHaveLength(3);
    expect(bars.every((b) => b.height === 0 && Number.isFinite(b.y))).toBe(true);
  });
  it('barGeometry: barra do maior valor ocupa a altura toda', () => {
    const bars = barGeometry(2, [[5, 10]], { min: 0, max: 10 }, 400, 200);
    expect(bars[1].height).toBeCloseTo(200);
    expect(bars[0].height).toBeCloseTo(100);
  });
  it('truncate corta rótulo longo com reticências', () => {
    expect(truncate('a'.repeat(40), 12)).toBe('a'.repeat(11) + '…');
    expect(truncate('curto', 12)).toBe('curto');
  });
});

describe('ChartView', () => {
  const chart: ChartBlock = { id: 'c', type: 'chart', chartType: 'bar', title: 'Consumo mensal', labels: ['Geladeira com nome muito comprido demais', 'Chuveiro'], series: [{ name: 'kWh', values: [30, 60] }] };
  it('tem role img com o título e uma tabela de dados', async () => {
    const f = TestBed.createComponent(ChartView);
    f.componentRef.setInput('chart', chart);
    await f.whenStable();
    const el: HTMLElement = f.nativeElement;
    const svg = el.querySelector('svg[role="img"]')!;
    expect(svg.getAttribute('aria-label')).toBe('Consumo mensal');
    expect(el.querySelectorAll('table td').length).toBe(2);
    expect(el.querySelectorAll('svg rect.bar').length).toBe(2);
    expect(el.textContent).toContain('…');
    expect(el.innerHTML).not.toContain('NaN');
  });
  it('desenha linha e pizza', async () => {
    for (const chartType of ['line', 'pie'] as const) {
      const f = TestBed.createComponent(ChartView);
      f.componentRef.setInput('chart', { ...chart, chartType });
      await f.whenStable();
      const el: HTMLElement = f.nativeElement;
      expect(el.querySelector(chartType === 'line' ? 'polyline' : 'path.slice')).not.toBeNull();
      expect(el.innerHTML).not.toContain('NaN');
    }
  });
});
