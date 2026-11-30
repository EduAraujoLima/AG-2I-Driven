# Blocos de tabela e gráfico — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Blocos `table` e `chart` (bar/line/pie) na geração, no copiloto, no editor e na visualização.

**Architecture:** O servidor ganha os dois tipos no `blockSchema` (zod + regra de coerência) e nos prompts; o frontend
ganha os tipos no modelo, a validação em `checkBlock`, um componente `poc-chart` em SVG próprio e a edição em grade.

**Tech Stack:** a mesma da POC (Node/Express/zod; Angular 22 signals; Vitest).

**Spec:** `docs/superpowers/specs/2026-11-30-blocos-tabela-grafico-design.md`

## Global Constraints

- `table`: `caption?`, `columns` 1–6, `rows` 1–12, cada linha com `columns.length` células.
- `chart`: `chartType` `bar|line|pie`, `title` não vazio, `labels` 2–12, `series` 1–3 com `values.length === labels.length`; `pie` = exatamente 1 série e sem valor negativo.
- Sem biblioteca de gráfico (SVG próprio). Cores por tokens CSS, com tema claro e escuro.
- Gráfico acessível: `role="img"` com `aria-label` = título, e os dados disponíveis como tabela.

## Review Focus

1. Claude manda `values` com tamanho diferente de `labels` → bloco recusado com erro explicativo ao Claude (Task 1).
2. Valor não numérico vindo do copiloto (`"12"` string) → recusado no frontend com `erro:` (Task 2).
3. Todos os valores zero ou série única num gráfico de linha → SVG não divide por zero nem desenha `NaN` (Task 3).
4. Autor apaga a última coluna/linha no editor → não deixa a tabela vazia (mínimo 1) (Task 4).
5. Rótulo muito longo no eixo → texto cortado com reticências, sem estourar o SVG (Task 3).

---

### Task 1: Servidor — schema, prompts e demo

**Files:** Modify `server/src/lesson.ts`, `server/src/agents/lesson.ts`, `server/src/agents/copilot.ts`, `server/src/llm/demo.ts`; Test `server/test/lesson.test.ts`, `server/test/demo.test.ts`

**Interfaces:** Produces `blockSchema` com `table` e `chart`; `blockProblem(block: BlockContent): string | null` (regras de coerência acima, texto em português).

- [ ] Testes: tabela com linha de tamanho errado → `safeParse` falha; chart com `values` 3 e `labels` 4 → falha com mensagem citando "values"; pie com 2 séries → falha; pie com negativo → falha; bar válido e tabela válida passam; demo preenche ao menos uma tela com `table` e uma com `chart`.
- [ ] Rodar `npm test -w server` → FAIL.
- [ ] Implementar (regras via `superRefine` no zod para a mensagem voltar ao Claude no `tool_result`; `provisional()` aceita `table`/`chart` sem streaming de texto — o bloco aparece quando completo); prompts citam os dois tipos e "só com dados reais".
- [ ] `npm test -w server` → PASS. Commit `feat(server): blocos de tabela e gráfico`.

### Task 2: Frontend — modelo e ferramentas do copiloto

**Files:** Modify `web/src/app/core/lesson.model.ts`, `web/src/app/editor/frontend-tools.ts`; Test `web/src/app/editor/frontend-tools.spec.ts`

**Interfaces:** Produces tipos `TableBlock`, `ChartBlock`, `ChartType`; `checkBlock` aceita/valida os dois com as mesmas regras; `blockParam` documenta os campos.

- [ ] Testes: `insert_block` com chart válido → ok; com `values: ["12", 3]` → `erro:`; tabela com linha curta → `erro:`; pie com 2 séries → `erro:`.
- [ ] FAIL → implementar → PASS. Commit `feat(web): tabela e gráfico no modelo e nas ferramentas do copiloto`.

### Task 3: Frontend — componente de gráfico e visualização

**Files:** Create `web/src/app/lesson-view/chart.ts`; Modify `web/src/app/lesson-view/lesson-view.ts`; Test `web/src/app/lesson-view/chart.spec.ts`

**Interfaces:** Produces `<poc-chart [chart]="ChartBlock">`; funções puras `barGeometry`, `linePoints`, `pieSlices` exportadas para teste.

- [ ] Testes: `pieSlices([1,1,2])` → ângulos somam 360° e a maior fatia tem 180°; `linePoints` com todos zero → nenhum `NaN`; barra com valores todos zero → alturas 0 sem `NaN`; componente renderiza `role="img"` com `aria-label` igual ao título e uma tabela de dados (`<table>` visualmente oculta ou em `<details>`); rótulo com 40 caracteres aparece cortado (`…`).
- [ ] FAIL → implementar (SVG 480×260 com `viewBox`, largura 100%; legenda quando >1 série; cores `--series-1..3`) → PASS. `lesson-view` renderiza `table` como `<table>` com `caption`. Commit `feat(web): visualização de tabela e gráfico em SVG`.

### Task 4: Editor — edição manual

**Files:** Modify `web/src/app/editor/editor.page.ts`; Test `web/src/app/editor/grid-edit.spec.ts`; Create `web/src/app/editor/grid-edit.ts`

**Interfaces:** Produces funções puras `addRow`, `removeRow`, `addColumn`, `removeColumn`, `setCell` sobre `TableBlock`, e `chartToGrid`/`gridToChart` para editar dados do gráfico na mesma grade.

- [ ] Testes: `removeColumn` na única coluna → tabela igual; `addColumn` acrescenta célula vazia em todas as linhas; `gridToChart` com célula "abc" mantém o valor anterior; ida e volta `chartToGrid → gridToChart` preserva o gráfico.
- [ ] FAIL → implementar; editor ganha "+ table" e "+ chart" e a grade editável (gráfico: seletor de tipo + grade + pré-visualização) → PASS.
- [ ] Verificação manual em modo demonstração (Playwright): gerar aula, ver tabela e gráfico, abrir no editor, editar uma célula do gráfico e ver a barra mudar. Commit `feat(web): edição de tabela e gráfico no editor`.

### Task 5: Deploy e verificação no ar

- [ ] `npm test` e `npm run build` na raiz; varredura de segredos limpa; push (o Railway redeploya o branch).
- [ ] Na URL pública, gerar uma aula com dados (ex.: "Consumo de energia elétrica em casa") e pedir ao copiloto "transforme esta lista em uma tabela" e "crie um gráfico de barras com esses dados". Anotar o que o Claude acertou e errou em `docs/insights-dasher.md` (seção nova). Commit e push.
