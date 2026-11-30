import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { AnthropicLlm } from './llm/anthropic.js';
import { DemoLlm } from './llm/demo.js';
import type { LlmClient } from './llm/types.js';

const env = process.env;
const model = env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5';
const demo = env.POC_FAKE_LLM === '1';
const key = env.ANTHROPIC_API_KEY?.trim();
const llm: LlmClient | null = demo ? new DemoLlm() : key ? new AnthropicLlm({ apiKey: key, model }) : null;
const label = demo ? 'fake' : llm ? 'ready' : 'missing-key';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = Number(env.PORT ?? 3000);
const app = createApp({ llm, password: env.APP_PASSWORD || undefined, staticDir: resolve(root, 'web', 'dist', 'web', 'browser'), llmLabel: label });
app.listen(port, () => console.log(JSON.stringify({ listening: true, port, llm: label, model: llm?.model ?? null, password: env.APP_PASSWORD ? 'set' : 'missing' })));
