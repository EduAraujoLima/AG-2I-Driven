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
