import { addColumn, addRow, chartToGrid, gridToChart, removeColumn, removeRow, setCell } from './grid-edit';
import type { ChartBlock, TableBlock } from '../core/lesson.model';

const table: TableBlock = { id: 't', type: 'table', columns: ['A', 'B'], rows: [['1', '2']] };
const chart: ChartBlock = { id: 'c', type: 'chart', chartType: 'bar', title: 'T', labels: ['x', 'y'], series: [{ name: 's1', values: [1, 2] }, { name: 's2', values: [3, 4] }] };

describe('grade da tabela', () => {
  it('addColumn acrescenta célula vazia em todas as linhas', () => {
    const t = addColumn(addRow(table));
    expect(t.columns).toHaveLength(3);
    expect(t.rows.every((r) => r.length === 3 && r[2] === '')).toBe(true);
  });
  it('não remove a única coluna nem a única linha', () => {
    const one: TableBlock = { ...table, columns: ['A'], rows: [['1']] };
    expect(removeColumn(one, 0)).toEqual(one);
    expect(removeRow(one, 0)).toEqual(one);
  });
  it('não passa de 6 colunas nem 12 linhas', () => {
    let t = table;
    for (let i = 0; i < 10; i++) t = addColumn(t);
    for (let i = 0; i < 20; i++) t = addRow(t);
    expect(t.columns).toHaveLength(6);
    expect(t.rows).toHaveLength(12);
  });
  it('setCell troca uma célula sem mexer no original', () => {
    const t = setCell(table, 0, 1, 'novo');
    expect(t.rows[0][1]).toBe('novo');
    expect(table.rows[0][1]).toBe('2');
  });
});

describe('grade do gráfico', () => {
  it('ida e volta preserva o gráfico', () => {
    expect(gridToChart(chart, chartToGrid(chart))).toEqual(chart);
  });
  it('célula não numérica mantém o valor anterior', () => {
    const g = chartToGrid(chart);
    g.rows[0][1] = 'abc';
    expect(gridToChart(chart, g).series[0].values[0]).toBe(1);
  });
  it('aceita vírgula decimal', () => {
    const g = chartToGrid(chart);
    g.rows[1][2] = '4,5';
    expect(gridToChart(chart, g).series[1].values[1]).toBe(4.5);
  });
});
