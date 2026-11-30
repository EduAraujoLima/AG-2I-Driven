# POC AG-UI para aulas — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma app no Railway com duas experiências de aula (gerar ao vivo com aprovação; copiloto no editor) falando AG-UI escrito à mão, com painel de eventos, para estudar o protocolo.

**Architecture:** Servidor Node/TS (Express 5) sem estado: recebe `RunAgentInput` por POST, chama o Claude em streaming e emite eventos AG-UI por SSE com `EventEncoder`. Frontend Angular usa `HttpAgent` do `@ag-ui/client`; o estado da aula vive no agente do navegador e vai em cada run. Um serviço no Railway serve API e o Angular compilado.

**Tech Stack:** Node 22, TypeScript 5, Express 5, `@ag-ui/core`/`@ag-ui/encoder`/`@ag-ui/client` 1.0.5, `@anthropic-ai/sdk` 1.14, `fast-json-patch`, `partial-json`, Angular 22 (standalone, signals), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-poc-ag-ui-aulas-design.md`

## Global Constraints

- `ANTHROPIC_API_KEY` só em `process.env` no servidor; nunca em arquivo versionado, log, resposta HTTP, `RUN_ERROR.message` ou bundle do navegador.
- `.gitignore` ignora `.env` e `.env.*` exceto `.env.example` (só nomes, sem valores).
- Hook de pre-commit bloqueia segredos no que vai ser commitado; instalado no `npm install` (`prepare`).
- Modelo padrão `claude-sonnet-5-5`, trocável por `ANTHROPIC_MODEL`.
- Chamadas ao agente exigem `APP_PASSWORD` (header `x-app-password`); teto de runs por hora em memória: **60** (escolha do construtor).
- Log por run só com: agente, duração total, tempo até o primeiro evento, contagem de eventos por tipo, tokens in/out, modelo. Nunca chave, senha ou conteúdo de prompt.
- Roteiro: 3–6 telas. Blocos: `heading`, `paragraph`, `callout`, `quiz`, `true-false`.
- Interrupção do roteiro: `RUN_FINISHED` com `outcome: { type: 'interrupt', interrupts: [{ id: 'approve-outline', reason: 'outline-approval' }] }`; retomada por `resume: [{ interruptId: 'approve-outline', status: 'resolved' | 'cancelled', payload }]`.
- Textos da interface e prompts em português.
- Porta por `PORT` (padrão 3000).

## Review Focus

1. **Cliente fecha a aba no meio do run** → o servidor aborta a chamada ao Claude (não gasta crédito à toa). Teste na Task 5.
2. **Claude termina por `max_tokens` ou manda args de ferramenta inválidos** → o run termina em `RUN_ERROR` com mensagem genérica, nunca fica pendurado. Testes nas Tasks 4 e 5.
3. **Chave ausente no Railway** → `/api/health` diz `llm: "missing-key"` e o run emite `RUN_ERROR` `"llm-not-configured"`, sem derrubar o servidor. Teste na Task 5.
4. **Roteiro editado com 0 telas, ou mais de 6** → a retomada recusa (`RUN_ERROR` `"invalid-outline"`) e a UI desabilita "Aprovar" fora de 1–6. (A edição pode reduzir abaixo de 3; o mínimo 3 vale só para o que o Claude gera.) Testes nas Tasks 4 e 7.
5. **Senha errada ou ausente** → 401 antes de qualquer chamada ao Claude; a UI volta à tela de entrada. Testes nas Tasks 2 e 6.

---

## Estrutura de arquivos

```
package.json                 workspaces [server, web]; scripts build/test/start/prepare
.gitignore  .env.example  .githooks/pre-commit  tools/check-secrets.mjs  tools/check-secrets.test.mjs
railway.json                 build/start do Railway
server/
  package.json tsconfig.json vitest.config.ts
  src/lesson.ts              tipos LessonState/Screen/Block/OutlineItem, validação zod, emptyLesson()
  src/sse.ts                 runStream(): abre SSE, encoder, métricas, abort
  src/guard.ts               requirePassword, rateLimit
  src/metrics.ts             RunMetrics (contagem/tempos/tokens) → logRun()
  src/llm/types.ts           LlmClient, LlmChunk, LlmMessage, LlmTool
  src/llm/anthropic.ts       AnthropicLlm implements LlmClient
  src/llm/fake.ts            FakeLlm (roteiro de chunks para testes)
  src/llm/demo.ts            FakeLlm de demonstração (POC_FAKE_LLM=1)
  src/agents/lesson.ts       runLessonAgent()
  src/agents/copilot.ts      runCopilotAgent()
  src/agents/convert.ts      toLlmMessages() (AG-UI Message[] → LlmMessage[])
  src/app.ts                 createApp(deps) — rotas + estático
  src/main.ts                lê env, cria AnthropicLlm, listen
  test/*.test.ts
web/                          Angular (ng new, standalone)
  src/app/core/agent.service.ts     AgentSession (HttpAgent + log de eventos)
  src/app/core/auth.service.ts      senha em sessionStorage
  src/app/core/lesson.model.ts      cópia dos tipos (sem zod)
  src/app/events/event-panel.ts     painel de eventos
  src/app/login/login.page.ts
  src/app/generate/generate.page.ts  /gerar
  src/app/generate/outline-editor.ts
  src/app/lesson-view/lesson-view.ts render da aula (usado nas duas páginas)
  src/app/editor/editor.page.ts      /editor
  src/app/editor/frontend-tools.ts   definição + execução das ferramentas
docs/insights-dasher.md
```

---

### Task 1: Esqueleto do repositório e proteção contra segredos

**Files:**
- Create: `package.json`, `.gitignore`, `.env.example`, `.githooks/pre-commit`, `tools/check-secrets.mjs`, `tools/check-secrets.test.mjs`

**Interfaces:**
- Produces: `node tools/check-secrets.mjs [--staged | <arquivos…>]` → sai 1 e lista `arquivo:linha` (sem imprimir o valor) se achar segredo; 0 caso contrário. Exporta `findSecrets(text: string): { line: number; rule: string }[]` e `isForbiddenPath(path: string): boolean`.

- [ ] **Step 1: Testes** (`node --test`):
  - `findSecrets('x=sk-ant-api03-' + 'a'.repeat(40))` → 1 achado, `rule: 'anthropic-key'`.
  - `findSecrets('ANTHROPIC_API_KEY=')` → 0 (nome sem valor é permitido).
  - `findSecrets('ANTHROPIC_API_KEY' + '=abc123def456ghi789')` → 1, `rule: 'assigned-secret'` (qualquer `*_KEY`/`*_PASSWORD`/`*_SECRET`/`*_TOKEN` com valor ≥ 8 chars).
  - `findSecrets('-----BEGIN PRIVATE ' + 'KEY-----')` → 1.
  - `isForbiddenPath('.env')`, `isForbiddenPath('server/.env.local')` → true; `isForbiddenPath('.env.example')` → false.
- [ ] **Step 2:** `node --test tools/` → FAIL.
- [ ] **Step 3:** Implementar. `--staged` lê `git diff --cached --name-only --diff-filter=ACM` e o conteúdo por `git show :<path>`. Nunca imprime o trecho achado.
- [ ] **Step 4:** `node --test tools/` → PASS.
- [ ] **Step 5:** `.githooks/pre-commit` roda `node tools/check-secrets.mjs --staged`; raiz `package.json` com `"prepare": "git config core.hooksPath .githooks"`, `workspaces: ["server","web"]`, scripts `build` (web depois server), `test`, `start` (`node server/dist/main.js`). `.gitignore`: `node_modules`, `dist`, `.angular`, `.env`, `.env.*`, `!.env.example`. `.env.example`: `ANTHROPIC_API_KEY=`, `APP_PASSWORD=`, `ANTHROPIC_MODEL=claude-sonnet-5-5`, `PORT=3000`.
- [ ] **Step 6: Verificar o hook:** `npm install`; criar `.env` com uma chave falsa `sk-ant-api03-` + 40 `a` e `git add -f .env` → `git commit` falha com `.env: arquivo proibido`. `git reset .env && rm .env`.
- [ ] **Step 7: Commit** `chore: esqueleto do repositório e bloqueio de segredos no commit`

---

### Task 2: Servidor — modelo da aula, SSE, guarda e métricas

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/lesson.ts`, `server/src/sse.ts`, `server/src/guard.ts`, `server/src/metrics.ts`
- Test: `server/test/lesson.test.ts`, `server/test/guard.test.ts`, `server/test/metrics.test.ts`

**Interfaces:**
- Produces:
  - `lesson.ts`: tipos `LessonState`, `Screen`, `Block`, `OutlineItem` exatamente como §5.2 do spec; `Phase`; `emptyLesson(): LessonState`; `blockSchema` (zod, união por `type`, sem `id` — o servidor gera o id); `outlineResumeSchema = z.object({ title: z.string().min(1), objectives: z.array(z.string()), outline: z.array(outlineItemSchema).min(1).max(6) })`; `newId(prefix: string): string`.
  - `metrics.ts`: `class RunMetrics { constructor(agent: 'lesson'|'copilot', model: string); event(type: string): void; usage(input: number, output: number): void; summary(): RunSummary }`; `logRun(s: RunSummary): void` (uma linha JSON `{"run":…}` no stdout).
  - `sse.ts`: `runStream(req, res, metrics, body: (emit: (e: BaseEvent) => void, signal: AbortSignal) => Promise<void>): Promise<void>` — seta headers do `EventEncoder`, cada `emit` codifica (`encodeSSE`) e conta na métrica; `signal` aborta quando `res` fecha (`res.on('close')` antes do fim); exceção não tratada vira `RUN_ERROR { message: 'internal-error' }`; ao fim chama `logRun`.
  - `guard.ts`: `requirePassword(password: string | undefined): RequestHandler` (sem senha configurada → 503 `{error:'not-configured'}`; header errado/ausente → 401; compara com `timingSafeEqual`); `rateLimit(max: number, windowMs: number): RequestHandler` (429 `{error:'rate-limited'}`).

- [ ] **Step 1: Testes**
  - `outlineResumeSchema` recusa `outline: []` e 7 itens; aceita 1.
  - `blockSchema` aceita um `quiz` com 2 opções; recusa `type: 'video'`.
  - `RunMetrics`: após `event('A'); event('A'); event('B'); usage(10, 5)` → `summary().counts` = `{A:2,B:1}`, `tokens` = `{input:10, output:5}`, `firstEventMs` definido.
  - `requirePassword('s3')`: sem header → 401; `x-app-password: s3` → `next()`; `requirePassword(undefined)` → 503. (Usar req/res falsos.)
  - `rateLimit(2, 1000)`: 3ª chamada → 429.
- [ ] **Step 2:** `npm test -w server` → FAIL.
- [ ] **Step 3:** Implementar os quatro arquivos com as assinaturas acima.
- [ ] **Step 4:** `npm test -w server` → PASS.
- [ ] **Step 5: Commit** `feat(server): modelo da aula, SSE, senha, limite e métricas`

---

### Task 3: Adaptador do LLM (Claude + falso)

**Files:**
- Create: `server/src/llm/types.ts`, `server/src/llm/anthropic.ts`, `server/src/llm/fake.ts`
- Test: `server/test/anthropic.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type LlmTool = { name: string; description: string; parameters: Record<string, unknown> }; // JSON Schema
  type LlmMessage =
    | { role: 'user'; text: string }
    | { role: 'assistant'; text?: string; toolCalls?: { id: string; name: string; args: unknown }[] }
    | { role: 'tool'; toolCallId: string; content: string };
  type LlmChunk =
    | { type: 'text'; delta: string }
    | { type: 'tool-start'; id: string; name: string }
    | { type: 'tool-args'; id: string; delta: string }
    | { type: 'tool-end'; id: string; args: unknown }          // args já parseados
    | { type: 'done'; stop: 'end' | 'tool' | 'max_tokens' | 'refusal'; usage: { input: number; output: number } };
  interface LlmClient { readonly model: string; stream(req: { system: string; messages: LlmMessage[]; tools: LlmTool[]; signal: AbortSignal }): AsyncIterable<LlmChunk> }
  ```
  - `class AnthropicLlm implements LlmClient { constructor(opts: { apiKey: string; model: string; fetch?: typeof fetch }) }` — `messages.stream`, `max_tokens: 8000`, `baseURL` fixo `https://api.anthropic.com`, `authToken: null`, `logLevel: 'off'`; mapeia `content_block_start(tool_use)` → `tool-start`, `input_json_delta` → `tool-args`, `content_block_stop` de tool → `tool-end` (JSON.parse dos args acumulados; inválido → lança `LlmError('invalid-tool-args')`), `text_delta` → `text`, `message_stop` → `done`. Mensagens `tool` consecutivas viram um só turno `user` com vários `tool_result`. Erros do SDK viram `LlmError(code)` sem `cause` nem corpo (`auth`, `busy`, `unavailable`, `rejected`).
  - `class LlmError extends Error { constructor(public code: string) }`.
  - `class FakeLlm implements LlmClient { constructor(turns: LlmChunk[][]) ; calls: {system: string; messages: LlmMessage[]; tools: LlmTool[]}[] }` — cada `stream` consome o próximo turno; respeita `signal` (para de emitir se abortado).
- [ ] **Step 1: Testes** com `fetch` falso devolvendo um corpo SSE da Messages API gravado à mão (texto "Olá" + um `tool_use` `add_objective` com args `{"text":"x"}` em 2 deltas + `message_delta stop_reason: tool_use`):
  - chunks = `text "Olá"`, `tool-start`, 2× `tool-args`, `tool-end {args:{text:'x'}}`, `done {stop:'tool'}`.
  - corpo com args `{"text":` (truncado) → lança `LlmError` `invalid-tool-args`.
  - `fetch` devolvendo 401 → `LlmError` `auth`; a mensagem do erro não contém o corpo da resposta.
  - O header `x-api-key` enviado é a chave passada (confere que vai ao `fetch`), e nenhum `console.*` foi chamado.
- [ ] **Step 2:** `npm test -w server` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(server): adaptador de streaming do Claude e LLM falso`

---

### Task 4: Agente "gerar aula" (roteiro → interrupção → preenchimento)

**Files:**
- Create: `server/src/agents/lesson.ts`
- Test: `server/test/lesson-agent.test.ts`

**Interfaces:**
- Consumes: `LlmClient`, `LessonState`, `outlineResumeSchema`, `blockSchema`, `newId` (Tasks 2–3).
- Produces: `runLessonAgent(input: RunAgentInput, llm: LlmClient, emit: (e: BaseEvent) => void, signal: AbortSignal, metrics: RunMetrics): Promise<void>`.
  - **Sem `resume`** (run 1): pedido do autor em `forwardedProps: { topic: string; audience?: string; screens: number }` (screens fora de 3–6 → `RUN_ERROR invalid-request`). Emite `RUN_STARTED`, `STATE_SNAPSHOT` (`emptyLesson()` com `phase:'outlining'`), `STEP_STARTED {stepName:'outline'}`. Ferramentas do servidor: `set_title{title}`, `add_objective{text}`, `add_outline_item{title, goal}`. Laço: a cada `tool-end` válido aplica e emite `STATE_DELTA` (`add` em `/objectives/-` ou `/outline/-` com `screenId: newId('s')`; `replace` em `/title`); devolve `tool` "ok" e repete enquanto `stop==='tool'`, no máximo 6 voltas. `text` vira `TEXT_MESSAGE_START/CONTENT/END` (uma mensagem por volta). No fim: `STATE_DELTA replace /phase 'awaiting-approval'`, `STEP_FINISHED`, `RUN_FINISHED` com o `outcome` de interrupção das Global Constraints e `usage`.
  - **Com `resume[0].status==='cancelled'`**: `RUN_STARTED`, `STATE_DELTA phase 'idle'`, `RUN_FINISHED {outcome:{type:'success'}}`.
  - **Com `resume[0].status==='resolved'`**: valida `payload` com `outlineResumeSchema` (falha → `RUN_ERROR invalid-outline`). `STATE_SNAPSHOT` com título/objetivos/roteiro do payload, `screens: []`, `phase:'filling'`. Para cada item do roteiro, em ordem: `STEP_STARTED {stepName:'fill:'+screenId}`, `STATE_DELTA add /screens/- {id: screenId, title, blocks: []}`, uma chamada ao LLM com ferramenta `add_block{block}` (schema = `blockSchema`) e o contexto da aula; em cada `tool-start` de `add_block` emite `add /screens/<i>/blocks/- ` com um bloco provisório assim que os args parciais (`partial-json`) tiverem `type`, e depois `replace` do campo de texto (`text` ou `prompt`) conforme cresce, no máximo a cada **150 ms**; no `tool-end` valida com `blockSchema` e emite `replace` do bloco inteiro (inválido → `remove` do provisório e segue). `STEP_FINISHED`. Fim: `phase:'done'`, `RUN_FINISHED success`.
  - `done.stop` `max_tokens`/`refusal` em qualquer chamada → `RUN_ERROR` com `message: 'llm-' + stop` e sai. `LlmError` → `RUN_ERROR message: e.code`. Abort → para sem emitir mais nada.
  - Prompts (em português, aula para adultos, objetivos claros, telas curtas) ficam como constantes no arquivo.
- [ ] **Step 1: Testes** com `FakeLlm`, coletando eventos:
  - Run 1 com 1 volta (`set_title`, `add_objective`×2, `add_outline_item`×3, `done tool`) + 1 volta `done end`: tipos na ordem começam com `RUN_STARTED, STATE_SNAPSHOT, STEP_STARTED` e terminam com `STATE_DELTA, STEP_FINISHED, RUN_FINISHED`; aplicar todos os deltas ao snapshot (`fast-json-patch`) dá `outline.length===3`, `phase==='awaiting-approval'`; `RUN_FINISHED.outcome` = `{type:'interrupt', interrupts:[{id:'approve-outline', reason:'outline-approval'}]}`.
  - Run 2 `resolved` com 2 telas, cada uma com 2 `add_block` (args em vários deltas): estado final tem 2 telas × 2 blocos, todos com `id`; existe pelo menos um `STATE_DELTA` com `replace` em `/screens/0/blocks/0/text` antes do `replace` final do bloco.
  - Run 2 com `payload.outline: []` → só `RUN_STARTED`, `RUN_ERROR {message:'invalid-outline'}`; `FakeLlm.calls.length===0`.
  - `cancelled` → `phase:'idle'`, `outcome.type==='success'`, nenhuma chamada ao LLM.
  - Turno com `done {stop:'max_tokens'}` → último evento `RUN_ERROR {message:'llm-max_tokens'}`.
  - `add_block` com bloco inválido (`type:'video'`) → o provisório é removido e o run termina `success`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(server): agente de geração de aula com interrupção para aprovar o roteiro`

---

### Task 5: Agente copiloto (ferramentas do frontend) e rotas HTTP

**Files:**
- Create: `server/src/agents/convert.ts`, `server/src/agents/copilot.ts`, `server/src/app.ts`, `server/src/main.ts`
- Test: `server/test/copilot-agent.test.ts`, `server/test/app.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `toLlmMessages(messages: Message[]): LlmMessage[]` — `user`/`assistant` (com `toolCalls`, args `JSON.parse`)/`tool`; ignora `system`/`developer`/`activity`/`reasoning`.
  - `runCopilotAgent(input, llm, emit, signal, metrics): Promise<void>` — `tools` = `input.tools` (mapeia `parameters` → `LlmTool.parameters`), system prompt com a aula de `input.state` em JSON. Uma chamada ao LLM: `text` → `TEXT_MESSAGE_*` (`role:'assistant'`); `tool-start/args/end` → `TOOL_CALL_START {toolCallId, toolCallName, parentMessageId}` / `TOOL_CALL_ARGS {delta}` / `TOOL_CALL_END`. **Não executa ferramenta**: o run termina com `RUN_FINISHED {outcome:{type:'success'}}` e o frontend executa e dispara o próximo run. Erros como na Task 4.
  - `createApp(deps: { llm: LlmClient | null; password?: string; staticDir?: string; runsPerHour?: number }): Express` — `GET /api/health` → `{ ok: true, llm: llm ? 'ready' : 'missing-key', model }` (sem senha); `POST /agent/lesson` e `POST /agent/copilot` com `express.json({limit:'1mb'})`, `requirePassword`, `rateLimit(runsPerHour ?? 60, 3_600_000)`, valida corpo como `RunAgentInput` (schema do `@ag-ui/core`; inválido → 400), `llm === null` → SSE com `RUN_STARTED` + `RUN_ERROR {message:'llm-not-configured'}`; senão `runStream` + agente. Estático de `staticDir` com fallback para `index.html` (rotas do Angular).
  - `main.ts`: lê `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL ?? 'claude-sonnet-5-5'`, `APP_PASSWORD`, `PORT ?? 3000`; `staticDir` = `web/dist/web/browser` relativo à raiz; loga só `{listening, port, llm:'ready'|'missing-key'|'fake', model}`. Com `POC_FAKE_LLM=1` usa `FakeLlm` de demonstração (`server/src/llm/demo.ts`: um roteiro fixo de 3 telas para o agente de aula; para o copiloto, um `update_block` no 1º turno e texto no 2º, repetindo), para ver a UI sem gastar crédito.
- [ ] **Step 1: Testes**
  - `toLlmMessages` converte `[user, assistant{toolCalls:[{id:'t1', function:{name:'update_block', arguments:'{"a":1}'}}]}, tool{toolCallId:'t1', content:'ok'}]` → 3 `LlmMessage` com `args:{a:1}`.
  - Copiloto com `FakeLlm` [texto "Vou ajustar" + tool `update_block` em 2 deltas + `done tool`]: tipos = `RUN_STARTED, TEXT_MESSAGE_START, TEXT_MESSAGE_CONTENT, TEXT_MESSAGE_END, TOOL_CALL_START, TOOL_CALL_ARGS, TOOL_CALL_ARGS, TOOL_CALL_END, RUN_FINISHED`; o `FakeLlm` recebeu `tools[0].name==='update_block'` e o system contém o título da aula do `state`.
  - `app` (servidor real em porta 0, `fetch`): `/api/health` com `llm:null` → `{llm:'missing-key'}`; `POST /agent/lesson` sem senha → 401; com senha e `llm:null` → corpo SSE contendo `llm-not-configured`; corpo inválido → 400.
  - **Abort:** `FakeLlm` com turno lento (espera 200 ms entre chunks); o teste faz o POST, lê o 1º evento e aborta o `fetch`; após 300 ms o `signal` passado ao `FakeLlm` está `aborted` e nenhum `logRun` mostra erro.
  - Nenhuma resposta nem linha de log contém o valor de `password`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. `npm run build -w server` compila.
- [ ] **Step 5: Smoke local sem chave:** `PORT=3001 APP_PASSWORD=x node server/dist/main.js` e `curl localhost:3001/api/health` → `{"ok":true,"llm":"missing-key",…}`.
- [ ] **Step 6: Commit** `feat(server): copiloto com ferramentas do frontend e rotas HTTP`

---

### Task 6: Web — Angular, entrada com senha, sessão de agente e painel de eventos

**Files:**
- Create: `web/` (via `npx @angular/cli@22 new web --standalone --routing --style=css --skip-git --ssr=false`), `web/src/app/core/{auth.service,agent.service,lesson.model}.ts`, `web/src/app/events/event-panel.ts`, `web/src/app/login/login.page.ts`, rotas `/entrar`, `/gerar`, `/editor` (padrão `/gerar`), `web/proxy.conf.json` (`/agent`, `/api` → `localhost:3000`).
- Test: `web/src/app/core/agent.service.spec.ts`, `web/src/app/events/event-panel.spec.ts`

**Interfaces:**
- Produces:
  - `AuthService { password(): string | null; set(p: string): void; clear(): void }` (sessionStorage `poc-password`; guarda de rota manda a `/entrar` sem senha).
  - `class AgentSession` (criada por `AgentService.create(kind: 'lesson'|'copilot', initialState?: LessonState)`): `agent: HttpAgent` (url `/agent/<kind>`, header `x-app-password`); sinais `state: Signal<LessonState>`, `messages: Signal<Message[]>`, `running: Signal<boolean>`, `events: Signal<LoggedEvent[]>`, `pendingInterrupt: Signal<Interrupt | null>`, `error: Signal<string | null>`; `run(params?: RunAgentParameters): Promise<void>`. Assina `onEvent` (anexa `LoggedEvent {seq, type, at (ms desde RUN_STARTED), runId, payload}`), `onStateChanged`, `onMessagesChanged`, `onRunFinishedEvent` (lê `outcome` → `pendingInterrupt`), `onRunErrorEvent`/`onRunFailed` (HTTP 401 → `auth.clear()` + navega a `/entrar`).
  - `type LoggedEvent = { seq: number; type: string; at: number; runId: string; payload: unknown }`.
  - `<poc-event-panel [events]="…">`: lista cronológica; `TEXT_MESSAGE_CONTENT`/`TOOL_CALL_ARGS` consecutivos do mesmo id agrupados numa linha "×N"; cor por família (RUN/STEP, TEXT, TOOL, STATE); contagem por tipo no topo; clique expande o JSON; botões "copiar log" (JSON completo para a área de transferência) e "limpar"; recolhível.
- [ ] **Step 1: Testes** (Vitest do Angular 22):
  - `event-panel`: 3 `TEXT_MESSAGE_CONTENT` seguidos com mesmo `messageId` → 1 linha com "×3"; contagem mostra `TEXT_MESSAGE_CONTENT 3`.
  - `AgentSession` com `fetch` falso devolvendo SSE de `RUN_STARTED, STATE_SNAPSHOT, RUN_FINISHED(interrupt)` → `state().phase` igual ao do snapshot, `pendingInterrupt().id==='approve-outline'`, `events().length===3`.
  - `fetch` falso devolvendo 401 → `auth.password()===null`.
- [ ] **Step 2:** `npm test -w web` → FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Tela `/entrar`: campo senha + "Entrar"; mostra o estado de `GET /api/health` (Claude pronto ou sem chave). A senha é conferida no primeiro run (401 → volta a `/entrar`).
- [ ] **Step 6: Commit** `feat(web): app Angular, entrada com senha, sessão AG-UI e painel de eventos`

---

### Task 7: Web — página "Gerar aula"

**Files:**
- Create: `web/src/app/generate/generate.page.ts`, `web/src/app/generate/outline-editor.ts`, `web/src/app/lesson-view/lesson-view.ts`
- Test: `web/src/app/generate/outline-editor.spec.ts`

**Interfaces:**
- Consumes: `AgentSession`, `LessonState`, `<poc-event-panel>`.
- Produces: `<poc-lesson-view [lesson]="…" [highlight]="blockId | null">` (render das telas e dos 5 blocos; quiz e V/F clicáveis com feedback); `<poc-outline-editor [outline] (approve)="…" (cancel)="…">` emitindo `{ title, objectives, outline }`.
- Layout: formulário (tema, público, nº de telas 3–6) → área da aula ao vivo (fase atual em destaque, título, objetivos, roteiro, telas aparecendo) → painel de eventos à direita. Durante `awaiting-approval` aparece o editor de roteiro (renomear, editar objetivo da tela, remover, subir/descer, adicionar). "Aprovar" → `session.run({ resume: [{ interruptId, status:'resolved', payload }] })`; "Cancelar" → `status:'cancelled'`. Em `done`, botão "Abrir no editor" navega a `/editor` passando o estado (serviço em memória `LessonHandoff`).
- [ ] **Step 1: Teste** `outline-editor`: com 1 item, remover → botão "Aprovar" desabilitado; com 6, "Adicionar tela" desabilitado; aprovar emite o roteiro editado com a ordem nova após "subir".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Verificação manual local** com o servidor apontando para um `FakeLlm` de demonstração: `server/src/main.ts` usa `FakeLlm` com um roteiro fixo quando `POC_FAKE_LLM=1` (Task 5). `npm run build && POC_FAKE_LLM=1 APP_PASSWORD=x npm start`, abrir via Playwright, gerar, aprovar, ver a aula completa e o painel com `RUN_FINISHED` de interrupção. Screenshot em scratchpad.
- [ ] **Step 6: Commit** `feat(web): geração de aula ao vivo com aprovação do roteiro`

---

### Task 8: Web — página "Editor + copiloto"

**Files:**
- Create: `web/src/app/editor/editor.page.ts`, `web/src/app/editor/frontend-tools.ts`
- Test: `web/src/app/editor/frontend-tools.spec.ts`

**Interfaces:**
- Consumes: `AgentSession('copilot', estado)`, `<poc-lesson-view>`, `LessonHandoff`.
- Produces:
  - `FRONTEND_TOOLS: Tool[]` (AG-UI `Tool`, `parameters` em JSON Schema): `update_block{screenId, blockId, block}`, `insert_block{screenId, afterBlockId|null, block}`, `delete_block{screenId, blockId}`, `add_screen{title, afterScreenId|null}`, `select_screen{screenId}`.
  - `applyTool(lesson: LessonState, name: string, args: unknown): { lesson: LessonState; result: string; changedBlockId?: string; selectScreenId?: string }` — pura; erro (id inexistente, bloco inválido) → `lesson` igual e `result` começando com `"erro: "`.
  - Laço na página: `run({ tools: FRONTEND_TOOLS })`; ao terminar, se a última mensagem `assistant` tem `toolCalls` sem resposta, para cada uma: `delete_block` pede `confirm()` ao autor (recusa → result `"recusado pelo autor"`); aplica `applyTool`, atualiza `agent.setState`, adiciona `ToolMessage` em `agent.messages`, destaca `changedBlockId` por 2 s; e roda de novo. Máximo **5** rodadas por mensagem do autor.
- Layout: lista de telas à esquerda; tela selecionada editável no centro (campos de texto; quiz com opções e "correta"); chat + painel de eventos à direita (abas).
- [ ] **Step 1: Testes** `applyTool`: `update_block` troca o texto e devolve `changedBlockId`; `delete_block` com id inexistente → `result` começa com `"erro: "` e aula inalterada; `insert_block` com `afterBlockId:null` insere no início com id novo; `add_screen` acrescenta tela vazia.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Verificação manual local** com `POC_FAKE_LLM=1` (o falso do copiloto responde com um `update_block` na primeira chamada e texto na segunda): pedir "melhore o primeiro parágrafo", ver `TOOL_CALL_ARGS` chegando no painel, o bloco destacado, e o segundo run com a mensagem `tool`.
- [ ] **Step 6: Commit** `feat(web): editor com copiloto usando ferramentas do frontend`

---

### Task 9: Deploy no Railway e verificação no ar

**Files:**
- Create: `railway.json` (`build.builder: NIXPACKS` ou `RAILPACK`, `buildCommand: npm ci && npm run build`, `startCommand: npm start`, `healthcheckPath: /api/health`), `.nvmrc` (`22`)

- [ ] **Step 1:** `npm ci && npm run build && npm test` na raiz → tudo passa. Rodar `node tools/check-secrets.mjs $(git ls-files)` → 0 achados.
- [ ] **Step 2:** Push do branch `claude/busy-cray-109cuj`; PR de rascunho.
- [ ] **Step 3:** Railway (MCP): `create-project` `ag-ui-aulas-poc` no workspace `43613d62-5c4f-422d-a538-c2225657170c`; `create-service` ligado a `EduAraujoLima/AG-2I-Driven`, branch `claude/busy-cray-109cuj`. Se a ligação falhar por acesso do app do GitHub, passar ao dono o passo exato do painel.
- [ ] **Step 4:** `set-variables`: `ANTHROPIC_MODEL=claude-sonnet-5-5` e `APP_PASSWORD=<gerada com openssl rand -base64 18, nunca escrita em arquivo>`. **Não** criar `ANTHROPIC_API_KEY`.
- [ ] **Step 5:** `generate-domain`; esperar o deploy; `curl https://<domínio>/api/health` → `llm:"missing-key"`.
- [ ] **Step 6:** Pedir ao dono: cadastrar `ANTHROPIC_API_KEY` no painel do Railway (projeto `ag-ui-aulas-poc` → serviço → Variables). Passar a URL e a `APP_PASSWORD` no chat. Depois, redeploy e `/api/health` → `llm:"ready"`.
- [ ] **Step 7: Verificação no ar** (Playwright, URL pública): gerar uma aula de 3 telas, aprovar com uma edição, ver a aula completa; abrir no editor e pedir uma alteração ao copiloto. Screenshots no scratchpad. Ler as linhas `{"run":…}` com `get-logs` e confirmar que nenhuma contém a chave nem a senha.
- [ ] **Step 8: Commit** `chore: configuração de deploy no Railway`

---

### Task 10: Insights para o Dasher Frame

**Files:**
- Create: `docs/insights-dasher.md`

- [ ] **Step 1:** Escrever, com dados da Task 9 (métricas do log e log copiado do painel):
  - o que se viu de cada parte do protocolo (estado compartilhado, deltas durante a geração, interrupção/retomada, ferramentas do frontend, etapas);
  - custo e latência observados por experiência (tokens, tempo até o primeiro evento, duração);
  - para cada ideia, "serve / não serve / talvez" para o Dasher, apontando onde no aim-v3 encaixaria (`apps/api/src/llm/`, `suggestText`, `aim-ai-write-dialog` no Studio) e o que custaria (ex.: SSE atrás do nginx com o timeout de 300 s, o `SpendGuard`, o teto de 60 pedidos/hora);
  - o que a POC simplificou e que no Dasher pesaria (14 tipos de bloco, rascunho salvo, desfazer).
- [ ] **Step 2: Commit** `docs: insights do AG-UI para o Dasher Frame` e push.
