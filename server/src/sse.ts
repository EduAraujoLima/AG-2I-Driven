import { EventType, type BaseEvent } from '@ag-ui/core';
import { EventEncoder } from '@ag-ui/encoder';
import type { Request, Response } from 'express';
import { logRun, type RunMetrics } from './metrics.js';

export type Emit = (event: BaseEvent) => void;

/**
 * Abre a resposta SSE do AG-UI e roda o agente. Cada evento é contado na métrica; o `signal` é abortado quando o
 * cliente fecha a conexão antes do fim. Erro não tratado vira `RUN_ERROR` genérico (o detalhe nunca vai ao cliente).
 */
export async function runStream(req: Request, res: Response, metrics: RunMetrics, body: (emit: Emit, signal: AbortSignal) => Promise<void>): Promise<void> {
  const encoder = new EventEncoder({ accept: req.header('accept') ?? undefined });
  const abort = new AbortController();
  let finished = false;
  res.on('close', () => {
    if (!finished) abort.abort();
  });
  res.status(200);
  res.setHeader('Content-Type', encoder.getContentType());
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const emit: Emit = (event) => {
    if (abort.signal.aborted) return;
    const stamped = { ...event, timestamp: event.timestamp ?? Date.now() };
    metrics.event(stamped.type);
    if (stamped.type === EventType.RUN_ERROR) metrics.error = (stamped as { message?: string }).message;
    res.write(encoder.encode(stamped));
  };

  try {
    await body(emit, abort.signal);
  } catch {
    if (!abort.signal.aborted) emit({ type: EventType.RUN_ERROR, message: 'internal-error' } as BaseEvent);
  } finally {
    finished = true;
    if (abort.signal.aborted) metrics.error = metrics.error ?? 'client-aborted';
    logRun(metrics.summary());
    res.end();
  }
}
