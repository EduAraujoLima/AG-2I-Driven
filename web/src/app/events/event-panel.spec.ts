import { TestBed } from '@angular/core/testing';
import { EventPanel, groupEvents } from './event-panel';
import type { LoggedEvent } from '../core/agent.service';

const e = (seq: number, type: string, payload: object = {}): LoggedEvent => ({ seq, type, at: seq * 10, runId: 'r', payload: { type, ...payload } });

describe('groupEvents', () => {
  it('agrupa conteúdo de texto consecutivo da mesma mensagem', () => {
    const rows = groupEvents([e(1, 'TEXT_MESSAGE_START', { messageId: 'm' }), e(2, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' }), e(3, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' }), e(4, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' }), e(5, 'TEXT_MESSAGE_END', { messageId: 'm' })]);
    expect(rows.map((r) => [r.type, r.count])).toEqual([['TEXT_MESSAGE_START', 1], ['TEXT_MESSAGE_CONTENT', 3], ['TEXT_MESSAGE_END', 1]]);
  });
  it('não agrupa args de ferramentas diferentes', () => {
    const rows = groupEvents([e(1, 'TOOL_CALL_ARGS', { toolCallId: 'a' }), e(2, 'TOOL_CALL_ARGS', { toolCallId: 'b' })]);
    expect(rows).toHaveLength(2);
  });
});

describe('EventPanel', () => {
  it('mostra ×3 e a contagem por tipo', async () => {
    const fixture = TestBed.createComponent(EventPanel);
    fixture.componentRef.setInput('events', [e(1, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' }), e(2, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' }), e(3, 'TEXT_MESSAGE_CONTENT', { messageId: 'm' })]);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[data-row]').length).toBe(1);
    expect(el.textContent).toContain('×3');
    expect(el.querySelector('[data-count="TEXT_MESSAGE_CONTENT"]')?.textContent).toContain('3');
  });
});
