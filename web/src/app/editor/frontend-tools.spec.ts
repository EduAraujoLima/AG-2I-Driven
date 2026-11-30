import { applyTool, FRONTEND_TOOLS } from './frontend-tools';
import type { LessonState } from '../core/lesson.model';

const lesson = (): LessonState => ({
  title: 'A', objectives: [], outline: [], phase: 'done',
  screens: [{ id: 's1', title: 'T1', blocks: [{ id: 'b1', type: 'paragraph', text: 'velho' }, { id: 'b2', type: 'heading', text: 'H' }] }],
});

describe('applyTool', () => {
  it('declara as cinco ferramentas', () => {
    expect(FRONTEND_TOOLS.map((t) => t.name)).toEqual(['update_block', 'insert_block', 'delete_block', 'add_screen', 'select_screen']);
  });
  it('update_block troca o texto e aponta o bloco mudado', () => {
    const r = applyTool(lesson(), 'update_block', { screenId: 's1', blockId: 'b1', block: { type: 'paragraph', text: 'novo' } });
    expect(r.lesson.screens[0].blocks[0]).toEqual({ id: 'b1', type: 'paragraph', text: 'novo' });
    expect(r.changedBlockId).toBe('b1');
    expect(r.result).toBe('ok');
  });
  it('delete_block com id inexistente devolve erro e não muda a aula', () => {
    const before = lesson();
    const r = applyTool(before, 'delete_block', { screenId: 's1', blockId: 'nada' });
    expect(r.result.startsWith('erro: ')).toBe(true);
    expect(r.lesson).toEqual(before);
  });
  it('insert_block com afterBlockId null insere no início com id novo', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: null, block: { type: 'callout', text: 'Atenção' } });
    const first = r.lesson.screens[0].blocks[0];
    expect(first.type).toBe('callout');
    expect(first.id).not.toBe('b1');
    expect(r.changedBlockId).toBe(first.id);
    expect(r.lesson.screens[0].blocks).toHaveLength(3);
  });
  it('add_screen acrescenta tela vazia no fim', () => {
    const r = applyTool(lesson(), 'add_screen', { title: 'Nova', afterScreenId: null });
    expect(r.lesson.screens.at(-1)).toMatchObject({ title: 'Nova', blocks: [] });
    expect(r.selectScreenId).toBe(r.lesson.screens.at(-1)!.id);
  });
  it('bloco inválido é recusado', () => {
    const r = applyTool(lesson(), 'update_block', { screenId: 's1', blockId: 'b1', block: { type: 'video' } });
    expect(r.result.startsWith('erro: ')).toBe(true);
  });
  it('não altera o objeto de entrada', () => {
    const before = lesson();
    applyTool(before, 'update_block', { screenId: 's1', blockId: 'b1', block: { type: 'paragraph', text: 'novo' } });
    expect(before.screens[0].blocks[0]).toMatchObject({ text: 'velho' });
  });
});

describe('applyTool — tabela e gráfico', () => {
  const chart = { type: 'chart', chartType: 'bar', title: 'Consumo', labels: ['A', 'B'], series: [{ name: 'kWh', values: [3, 4] }] };
  it('insere gráfico válido', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: 'b2', block: chart });
    expect(r.result.startsWith('ok')).toBe(true);
    expect(r.lesson.screens[0].blocks[2]).toMatchObject({ type: 'chart', labels: ['A', 'B'] });
  });
  it('recusa valor que não é número', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: null, block: { ...chart, series: [{ name: 'kWh', values: ['12', 3] }] } });
    expect(r.result.startsWith('erro: ')).toBe(true);
  });
  it('recusa pizza com duas séries', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: null, block: { ...chart, chartType: 'pie', series: [{ name: 'a', values: [1, 2] }, { name: 'b', values: [1, 2] }] } });
    expect(r.result.startsWith('erro: ')).toBe(true);
  });
  it('recusa tabela com linha curta', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: null, block: { type: 'table', columns: ['a', 'b'], rows: [['x']] } });
    expect(r.result.startsWith('erro: ')).toBe(true);
  });
  it('insere tabela válida', () => {
    const r = applyTool(lesson(), 'insert_block', { screenId: 's1', afterBlockId: null, block: { type: 'table', caption: 'T', columns: ['a', 'b'], rows: [['1', '2']] } });
    expect(r.lesson.screens[0].blocks[0]).toMatchObject({ type: 'table', columns: ['a', 'b'], rows: [['1', '2']] });
  });
});
