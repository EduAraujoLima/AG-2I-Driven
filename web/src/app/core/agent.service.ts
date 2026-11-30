import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { HttpAgent, type AgentSubscriber, type RunAgentParameters } from '@ag-ui/client';
import type { BaseEvent, Interrupt, Message } from '@ag-ui/core';
import { AuthService } from './auth.service';
import { emptyLesson, type LessonState } from './lesson.model';

export type LoggedEvent = { seq: number; type: string; at: number; runId: string; payload: unknown };
export type AgentKind = 'lesson' | 'copilot';
type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** Um agente AG-UI no navegador, com o estado e o log de eventos em signals. */
export class AgentSession {
  readonly agent: HttpAgent;
  readonly state = signal<LessonState>(emptyLesson());
  readonly messages = signal<Message[]>([]);
  readonly running = signal(false);
  readonly events = signal<LoggedEvent[]>([]);
  readonly pendingInterrupt = signal<Interrupt | null>(null);
  readonly error = signal<string | null>(null);
  private seq = 0;
  private runStart = 0;
  private runId = '';

  constructor(kind: AgentKind, private readonly auth: AuthService, private readonly router: Router, initial?: LessonState, fetchFn?: FetchFn) {
    const state = initial ?? emptyLesson();
    this.state.set(state);
    this.agent = new HttpAgent({
      url: `/agent/${kind}`,
      initialState: state,
      ...(fetchFn ? { fetch: fetchFn as never } : {}),
    });
    const subscriber: AgentSubscriber = {
      onEvent: ({ event }) => this.log(event),
      onStateChanged: ({ state }) => this.state.set(structuredClone(state) as LessonState),
      onMessagesChanged: ({ messages }) => this.messages.set(structuredClone(messages) as Message[]),
      onRunFinishedEvent: (params) => {
        const p = params as { outcome?: string; interrupts?: Interrupt[]; event: { outcome?: { type: string; interrupts?: Interrupt[] } } };
        const interrupts = p.interrupts ?? p.event.outcome?.interrupts ?? [];
        this.pendingInterrupt.set((p.outcome ?? p.event.outcome?.type) === 'interrupt' ? (interrupts[0] ?? null) : null);
      },
      onRunErrorEvent: ({ event }) => this.error.set(event.message),
    };
    this.agent.subscribe(subscriber);
  }

  async run(params: RunAgentParameters = {}): Promise<void> {
    const password = this.auth.password();
    this.agent.headers = { 'x-app-password': password ?? '' };
    this.error.set(null);
    this.pendingInterrupt.set(null);
    this.running.set(true);
    try {
      await this.agent.runAgent(params);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        this.auth.clear();
        this.error.set('unauthorized');
        void this.router.navigateByUrl('/entrar');
      } else if (status === 429) {
        this.error.set('rate-limited');
      } else if (!this.error()) {
        this.error.set(status ? `http-${status}` : 'network-error');
      }
    } finally {
      this.running.set(false);
    }
  }

  /** Troca o estado local (edição do autor) e o que vai no próximo run. */
  setState(state: LessonState): void {
    this.agent.setState(state);
    this.state.set(structuredClone(state));
  }

  clearEvents(): void {
    this.events.set([]);
  }

  private log(event: BaseEvent): void {
    const now = Date.now();
    if (event.type === 'RUN_STARTED') {
      this.runStart = now;
      this.runId = (event as unknown as { runId: string }).runId;
    }
    const entry: LoggedEvent = { seq: ++this.seq, type: String(event.type), at: now - this.runStart, runId: this.runId, payload: event };
    this.events.update((list) => [...list, entry]);
  }
}

@Injectable({ providedIn: 'root' })
export class AgentService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  create(kind: AgentKind, initial?: LessonState, fetchFn?: FetchFn): AgentSession {
    return new AgentSession(kind, this.auth, this.router, initial, fetchFn);
  }
}
