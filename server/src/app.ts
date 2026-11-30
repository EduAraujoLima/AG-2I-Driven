import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EventType, type BaseEvent, type RunAgentInput } from '@ag-ui/core';
import { RunAgentInputSchema } from '@ag-ui/core/schemas';
import express, { type Express, type Request, type Response } from 'express';
import { runCopilotAgent } from './agents/copilot.js';
import { runLessonAgent } from './agents/lesson.js';
import { rateLimit, requirePassword } from './guard.js';
import type { LlmClient } from './llm/types.js';
import { RunMetrics } from './metrics.js';
import { runStream, type Emit } from './sse.js';

export type AppDeps = { llm: LlmClient | null; password?: string; staticDir?: string; runsPerHour?: number; llmLabel?: string };
type Agent = (input: RunAgentInput, llm: LlmClient, emit: Emit, signal: AbortSignal, metrics: RunMetrics) => Promise<void>;

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, llm: deps.llm ? (deps.llmLabel ?? 'ready') : 'missing-key', model: deps.llm?.model ?? null });
  });

  const guard = [express.json({ limit: '1mb' }), requirePassword(deps.password), rateLimit(deps.runsPerHour ?? 60, 3_600_000)];
  const route = (kind: 'lesson' | 'copilot', agent: Agent) => async (req: Request, res: Response) => {
    const parsed = RunAgentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid-input' });
      return;
    }
    const input = parsed.data as RunAgentInput;
    const metrics = new RunMetrics(kind, deps.llm?.model ?? 'none');
    await runStream(req, res, metrics, async (emit, signal) => {
      if (!deps.llm) {
        emit({ type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId } as BaseEvent);
        emit({ type: EventType.RUN_ERROR, message: 'llm-not-configured', code: 'llm-not-configured' } as BaseEvent);
        return;
      }
      await agent(input, deps.llm, emit, signal, metrics);
    });
  };
  app.post('/agent/lesson', ...guard, route('lesson', runLessonAgent));
  app.post('/agent/copilot', ...guard, route('copilot', runCopilotAgent));

  // JSON malformado no corpo → 400 (em vez da página de erro do Express).
  app.use((err: any, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      res.status(400).json({ error: 'invalid-input' });
      return;
    }
    next(err);
  });

  if (deps.staticDir && existsSync(deps.staticDir)) {
    const dir = deps.staticDir;
    app.use(express.static(dir, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api\/|agent\/).*/, (_req, res) => res.sendFile(join(dir, 'index.html')));
  }
  return app;
}
