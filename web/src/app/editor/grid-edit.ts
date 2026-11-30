import type { ChartBlock, TableBlock } from '../core/lesson.model';

export const MAX_COLUMNS = 6;
export const MAX_ROWS = 12;
export type Grid = { columns: string[]; rows: string[][] };

export function addRow(t: TableBlock): TableBlock {
  if (t.rows.length >= MAX_ROWS) return t;
  return { ...t, rows: [...t.rows, t.columns.map(() => '')] };
}

export function removeRow(t: TableBlock, i: number): TableBlock {
  if (t.rows.length <= 1) return t;
  return { ...t, rows: t.rows.filter((_, j) => j !== i) };
}

export function addColumn(t: TableBlock): TableBlock {
  if (t.columns.length >= MAX_COLUMNS) return t;
  return { ...t, columns: [...t.columns, `Coluna ${t.columns.length + 1}`], rows: t.rows.map((r) => [...r, '']) };
}

export function removeColumn(t: TableBlock, c: number): TableBlock {
  if (t.columns.length <= 1) return t;
  return { ...t, columns: t.columns.filter((_, j) => j !== c), rows: t.rows.map((r) => r.filter((_, j) => j !== c)) };
}

export function setCell(t: TableBlock, r: number, c: number, value: string): TableBlock {
  return { ...t, rows: t.rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? value : cell)) : row)) };
}

export function setColumnName(t: TableBlock, c: number, value: string): TableBlock {
  return { ...t, columns: t.columns.map((col, j) => (j === c ? value : col)) };
}

const show = (v: number) => String(v).replace('.', ',');

/** O gráfico como grade: 1ª coluna = rótulos, as outras = uma por série. */
export function chartToGrid(c: ChartBlock): Grid {
  return { columns: ['Rótulo', ...c.series.map((s) => s.name)], rows: c.labels.map((l, i) => [l, ...c.series.map((s) => show(s.values[i] ?? 0))]) };
}

/** Volta da grade; célula que não é número mantém o valor anterior (0 se não havia). */
export function gridToChart(prev: ChartBlock, g: Grid): ChartBlock {
  const series = g.columns.slice(1).map((name, s) => ({
    name,
    values: g.rows.map((row, i) => {
      const n = Number(String(row[s + 1] ?? '').trim().replace(',', '.'));
      return row[s + 1]?.trim() !== '' && Number.isFinite(n) ? n : (prev.series[s]?.values[i] ?? 0);
    }),
  }));
  return { ...prev, labels: g.rows.map((r) => r[0]), series };
}
