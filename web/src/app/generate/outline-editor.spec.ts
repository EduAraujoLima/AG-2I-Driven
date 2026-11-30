import { TestBed } from '@angular/core/testing';
import { OutlineEditor, type OutlineDraft } from './outline-editor';

const item = (n: number) => ({ screenId: `s${n}`, title: `Tela ${n}`, goal: `g${n}` });
async function mount(count: number) {
  const fixture = TestBed.createComponent(OutlineEditor);
  fixture.componentRef.setInput('draft', { title: 'Aula', objectives: ['o1'], outline: Array.from({ length: count }, (_, i) => item(i + 1)) } satisfies OutlineDraft);
  await fixture.whenStable();
  const el: HTMLElement = fixture.nativeElement;
  const btn = (label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  return { fixture, el, btn };
}

describe('OutlineEditor', () => {
  it('sem telas, Aprovar fica desabilitado', async () => {
    const { fixture, el, btn } = await mount(1);
    (el.querySelector('[aria-label="Remover tela 1"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(btn('Aprovar e preencher').disabled).toBe(true);
  });

  it('com 6 telas, Adicionar tela fica desabilitado', async () => {
    const { btn } = await mount(6);
    expect(btn('Adicionar tela').disabled).toBe(true);
  });

  it('aprovar emite o roteiro na ordem nova', async () => {
    const { fixture, el, btn } = await mount(3);
    let approved: OutlineDraft | undefined;
    fixture.componentInstance.approve.subscribe((d) => (approved = d));
    (el.querySelector('[aria-label="Subir tela 3"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    btn('Aprovar e preencher').click();
    expect(approved!.outline.map((o) => o.screenId)).toEqual(['s1', 's3', 's2']);
    expect(approved!.title).toBe('Aula');
  });
});
