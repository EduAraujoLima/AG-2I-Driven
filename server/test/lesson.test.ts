import { describe, expect, it } from 'vitest';
import { blockSchema, emptyLesson, newId, outlineResumeSchema } from '../src/lesson.js';

const item = (n: number) => ({ screenId: `s${n}`, title: `Tela ${n}`, goal: 'objetivo' });

describe('outlineResumeSchema', () => {
  it('recusa roteiro vazio', () => {
    expect(outlineResumeSchema.safeParse({ title: 'A', objectives: [], outline: [] }).success).toBe(false);
  });
  it('recusa 7 telas', () => {
    const outline = [1, 2, 3, 4, 5, 6, 7].map(item);
    expect(outlineResumeSchema.safeParse({ title: 'A', objectives: [], outline }).success).toBe(false);
  });
  it('aceita 1 tela', () => {
    expect(outlineResumeSchema.safeParse({ title: 'A', objectives: ['x'], outline: [item(1)] }).success).toBe(true);
  });
});

describe('blockSchema', () => {
  it('aceita quiz com 2 opções', () => {
    const quiz = { type: 'quiz', prompt: 'P?', options: [{ text: 'a', correct: true, feedback: 'ok' }, { text: 'b', correct: false, feedback: 'não' }] };
    expect(blockSchema.safeParse(quiz).success).toBe(true);
  });
  it('recusa tipo desconhecido', () => {
    expect(blockSchema.safeParse({ type: 'video', url: 'x' }).success).toBe(false);
  });
});

describe('emptyLesson / newId', () => {
  it('começa vazia e ociosa', () => {
    expect(emptyLesson()).toEqual({ title: '', objectives: [], outline: [], screens: [], phase: 'idle' });
  });
  it('gera ids únicos com prefixo', () => {
    const a = newId('b');
    expect(a.startsWith('b-')).toBe(true);
    expect(newId('b')).not.toBe(a);
  });
});

describe('blockSchema — tabela e gráfico', () => {
  const table = { type: 'table', caption: 'Consumo', columns: ['Aparelho', 'kWh'], rows: [['Geladeira', '30'], ['Chuveiro', '60']] };
  const bar = { type: 'chart', chartType: 'bar', title: 'Consumo', labels: ['Geladeira', 'Chuveiro'], series: [{ name: 'kWh', values: [30, 60] }] };
  const msg = (r: any) => r.error.issues.map((i: any) => i.message).join(' | ');

  it('aceita tabela e gráfico válidos', () => {
    expect(blockSchema.safeParse(table).success).toBe(true);
    expect(blockSchema.safeParse(bar).success).toBe(true);
  });
  it('recusa linha com número errado de células', () => {
    const r = blockSchema.safeParse({ ...table, rows: [['Geladeira']] });
    expect(r.success).toBe(false);
    expect(msg(r)).toMatch(/células/);
  });
  it('recusa values com tamanho diferente de labels', () => {
    const r = blockSchema.safeParse({ ...bar, labels: ['a', 'b', 'c', 'd'], series: [{ name: 's', values: [1, 2, 3] }] });
    expect(r.success).toBe(false);
    expect(msg(r)).toMatch(/values/);
  });
  it('recusa pizza com duas séries', () => {
    const r = blockSchema.safeParse({ ...bar, chartType: 'pie', series: [{ name: 'a', values: [1, 2] }, { name: 'b', values: [1, 2] }] });
    expect(r.success).toBe(false);
  });
  it('recusa pizza com valor negativo', () => {
    expect(blockSchema.safeParse({ ...bar, chartType: 'pie', series: [{ name: 'a', values: [1, -2] }] }).success).toBe(false);
  });
});
