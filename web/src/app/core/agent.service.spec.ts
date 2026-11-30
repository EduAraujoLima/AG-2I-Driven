import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AgentService } from './agent.service';
import { AuthService } from './auth.service';

function sse(events: object[]): Response {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('AgentSession', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    sessionStorage.clear();
    TestBed.inject(AuthService).set('senha');
  });

  it('aplica o snapshot, registra eventos e guarda a interrupção pendente', async () => {
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('x-app-password')).toBe('senha');
      const run = JSON.parse(String(init.body));
      return sse([
        { type: 'RUN_STARTED', threadId: run.threadId, runId: run.runId },
        { type: 'STATE_SNAPSHOT', snapshot: { title: 'T', objectives: [], outline: [], screens: [], phase: 'awaiting-approval' } },
        { type: 'RUN_FINISHED', threadId: run.threadId, runId: run.runId, outcome: { type: 'interrupt', interrupts: [{ id: 'approve-outline', reason: 'outline-approval' }] } },
      ]);
    });
    const session = TestBed.inject(AgentService).create('lesson', undefined, fetchFn as any);
    await session.run({ forwardedProps: { topic: 'x', screens: 3 } });
    expect(session.state().phase).toBe('awaiting-approval');
    expect(session.pendingInterrupt()?.id).toBe('approve-outline');
    expect(session.events().map((e) => e.type)).toEqual(['RUN_STARTED', 'STATE_SNAPSHOT', 'RUN_FINISHED']);
    expect(session.running()).toBe(false);
  });

  it('401 limpa a senha e volta para a entrada', async () => {
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } }));
    const session = TestBed.inject(AgentService).create('copilot', undefined, fetchFn as any);
    await session.run();
    expect(TestBed.inject(AuthService).password()).toBeNull();
    expect(nav).toHaveBeenCalledWith('/entrar');
    expect(session.error()).toBe('unauthorized');
  });

  it('RUN_ERROR aparece em error()', async () => {
    const fetchFn = vi.fn(async (_u: string, init: RequestInit) => {
      const run = JSON.parse(String(init.body));
      return sse([{ type: 'RUN_STARTED', threadId: run.threadId, runId: run.runId }, { type: 'RUN_ERROR', message: 'llm-not-configured' }]);
    });
    const session = TestBed.inject(AgentService).create('lesson', undefined, fetchFn as any);
    await session.run();
    expect(session.error()).toBe('llm-not-configured');
  });
});
