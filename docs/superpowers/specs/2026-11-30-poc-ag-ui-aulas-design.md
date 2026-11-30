# POC AG-UI para geração de aulas — desenho

Data: 2026-11-30 · Repositório: `EduAraujoLima/AG-2I-Driven` (vazio no início)

## 1. Intenção

Estudar o protocolo **AG-UI** (Agent-User Interaction Protocol, `@ag-ui/*` 1.0.5) numa aplicação pequena de
geração de aulas, para tirar insights do que vale levar ao **Dasher Frame** (`EduAraujoLima/aim-v3`).

Hoje o Dasher usa IA como um assistente **por campo** no Studio (`suggestText` em `apps/api/src/llm/`): um pedido,
saída estruturada (zod), resposta inteira de uma vez, sem streaming, sem estado compartilhado, sem etapas, sem
pausa para o autor. O AG-UI trata exatamente disso: eventos em streaming, estado compartilhado entre agente e UI
(`STATE_SNAPSHOT`/`STATE_DELTA` com JSON Patch), ferramentas executadas no frontend, etapas e interrupção com
retomada (human-in-the-loop).

O produto da POC é **aprendizado**, não software para manter. Sucesso = o dono consegue ver, rodando no Railway, o
protocolo funcionando nas duas experiências, e sai com uma lista concreta de "isso serve / isso não serve" para o
Dasher.

## 2. Metas, não-metas e anti-metas

**Metas**
- Experiência 1 — **Gerar aula inteira ao vivo**: tema → roteiro → pausa para aprovação/edição → preenchimento das
  telas, com a aula aparecendo na tela enquanto é gerada.
- Experiência 2 — **Copiloto no editor**: editor simples de telas/blocos com chat ao lado; o agente altera a aula
  via ferramentas do frontend e o autor vê cada mudança.
- **Painel de eventos**: mostra cada evento AG-UI bruto que chega (tipo, horário, payload resumível/expansível), nas
  duas experiências. É o material de estudo.
- Deploy no Railway, um serviço, domínio gerado pelo Railway (`*.up.railway.app`), sem domínio próprio.
- A chave do Claude vive **só** nas variáveis de ambiente do serviço no Railway.
- Um documento de **insights** ao final (`docs/insights-dasher.md`), escrito a partir do que a POC mostrou.

**Não-metas**
- Seguir a arquitetura do aim-v3 (Nx, NestJS, Postgres, Redis, formato v3 completo). Não precisa.
- Persistência: a aula vive no navegador e no estado do run; recarregou, perdeu. Sem banco.
- Login, multiusuário, papéis.
- Exportar para o formato de pacote do Dasher, player, SCORM, LMS.
- Testes extensos, CI, cobertura. É POC: testes mínimos onde ajudam (ver §7).

**Anti-metas (falha mesmo funcionando)**
- **A chave em qualquer commit**, arquivo versionado, log, resposta HTTP ou no bundle do navegador.
- Uma biblioteca (CopilotKit etc.) esconder o protocolo: os eventos têm de ser visíveis e escritos à mão no servidor.
- URL pública que qualquer um usa para gastar os créditos sem limite (ver §6, proteção mínima).

## 3. Restrições

- **Provedor**: Claude pela API da Anthropic (`@anthropic-ai/sdk`), chave do dono. Modelo padrão `claude-sonnet-5-5`
  (custo/velocidade boas para streaming), trocável pela variável `ANTHROPIC_MODEL`.
- **Pacotes AG-UI**: `@ag-ui/core`, `@ag-ui/encoder` (servidor) e `@ag-ui/client` (`HttpAgent`, no navegador), 1.0.5.
- **Stack** (escolha do dono: opção A, protocolo puro na stack do Dasher): Node 22 + TypeScript no servidor; Angular
  no frontend (a versão atual, 22.x, como o Dasher).
- **Railway**: um serviço; o servidor serve a API AG-UI e os arquivos estáticos do Angular compilado. Porta por
  `PORT`.

## 4. Abordagens consideradas

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| A | Protocolo puro: Node/TS emitindo eventos com `@ag-ui/core`+`@ag-ui/encoder`, Claude direto pelo SDK; Angular com `@ag-ui/client` | Mais código à mão (laço do agente, etapas, interrupção), mas o protocolo fica visível e o aprendizado transfere direto ao NestJS/Studio | **Escolhida pelo dono** |
| B | CopilotKit (React + runtime pronto) | Mais rápido e polido, mas esconde o protocolo e é React (o Dasher é Angular) | Descartada |
| C | Agente Python (Pydantic AI / LangGraph com AG-UI) + CopilotKit | Orquestração pronta, mas stack alheia ao Dasher e dois serviços | Descartada |

## 5. O desenho

### 5.1 Estrutura

Um repositório simples (npm workspaces, sem Nx):

```
server/   Node + TS: HTTP (POST /agent/lesson, POST /agent/copilot), serve web/dist
web/      Angular: rotas /gerar e /editor, painel de eventos compartilhado
docs/     este desenho, o plano, insights-dasher.md
```

Framework HTTP do servidor: escolha do construtor (Express ou Hono servem); precisa de SSE.

### 5.2 Modelo da aula (simplificado, inspirado no v3)

Estado compartilhado (o `state` do AG-UI) — uma aula só:

```ts
type LessonState = {
  title: string;
  audience?: string;
  objectives: string[];
  outline: { screenId: string; title: string; goal: string }[];      // o roteiro
  screens: Screen[];
  phase: 'idle' | 'outlining' | 'awaiting-approval' | 'filling' | 'done';
};
type Screen = { id: string; title: string; blocks: Block[] };
type Block =
  | { id: string; type: 'heading'; text: string }
  | { id: string; type: 'paragraph'; text: string }
  | { id: string; type: 'callout'; text: string }                  // destaque
  | { id: string; type: 'quiz'; prompt: string; options: { text: string; correct: boolean; feedback: string }[] }
  | { id: string; type: 'true-false'; prompt: string; statements: { text: string; correct: boolean }[] };
```

Cinco tipos de bloco bastam para o estudo (o Dasher tem 14; ampliar não muda o que se aprende).

### 5.3 Experiência 1 — Gerar aula ao vivo (`/gerar`, `POST /agent/lesson`)

Fluxo, em runs AG-UI:

1. **Run 1 — roteiro.** O autor informa tema, público e nº de telas (3–6). Servidor emite `RUN_STARTED`,
   `STEP_STARTED{outline}`, `STATE_SNAPSHOT` (estado inicial, `phase: 'outlining'`), depois **`STATE_DELTA`** a
   cada objetivo/item de roteiro que o Claude produz, e mensagens de texto curtas (`TEXT_MESSAGE_*`) narrando o que
   faz. Termina com `STEP_FINISHED` e **`RUN_FINISHED` com `outcome: { type: 'interrupt', interrupts: [...] }`**
   pedindo aprovação do roteiro (`phase: 'awaiting-approval'`).
2. **Pausa.** A UI mostra o roteiro editável (renomear, remover, reordenar, adicionar tela) e "Aprovar" / "Cancelar".
3. **Run 2 — preenchimento.** A UI envia novo run com `resume: [{ interruptId, status, payload: <roteiro editado> }]`.
   Servidor emite `STEP_STARTED{fill:<screenId>}` por tela e `STATE_DELTA` por bloco criado (e, dentro de um
   parágrafo, deltas que vão aumentando o texto, para ver o streaming dentro do estado). Fim com
   `RUN_FINISHED` de sucesso, `phase: 'done'`.

A UI aplica os deltas no estado local (o `HttpAgent` faz isso) e desenha a aula conforme muda.

**Como o servidor transforma o Claude em deltas** — escolha do construtor, com a restrição de que os deltas
aconteçam *durante* a geração (não um snapshot só no fim). Caminho sugerido: o Claude usa ferramentas do lado do
servidor (`add_objective`, `add_outline_item`, `add_block`, …) em streaming; cada chamada de ferramenta concluída
vira um `STATE_DELTA`. Isso também mostra, no painel, a diferença entre ferramentas do servidor (viram estado) e
ferramentas do frontend (Experiência 2).

### 5.4 Experiência 2 — Copiloto no editor (`/editor`, `POST /agent/copilot`)

- Editor manual simples: lista de telas, blocos editáveis (texto em campos, quiz com opções), adicionar/remover/mover.
  Pode começar vazio ou com a aula gerada na Experiência 1 (botão "Abrir no editor").
- Chat ao lado. Cada mensagem do autor é um run com `messages`, `state` (a aula atual) e **`tools` definidas no
  frontend**: `update_block`, `insert_block`, `delete_block`, `add_screen`, `select_screen` (foco).
- O servidor repassa as ferramentas ao Claude; quando o Claude chama uma, o servidor emite `TOOL_CALL_START/ARGS/END`
  (com os args em streaming) e encerra o run; o **frontend executa** a ferramenta na aula, destaca o bloco mudado e
  devolve o resultado como mensagem `tool` num novo run, até o Claude responder em texto. Os argumentos aparecem
  chegando aos poucos no painel.
- **Aprovação por ferramenta (opcional, se couber):** `delete_block` pede confirmação antes de aplicar.

### 5.5 Painel de eventos

Componente compartilhado, lateral/recolhível: lista cronológica de cada evento (via `subscriber`/observable do
`HttpAgent`), com tipo colorido, tempo relativo ao `RUN_STARTED`, contagem por tipo e payload JSON expansível.
`TEXT_MESSAGE_CONTENT` e `TOOL_CALL_ARGS` consecutivos podem ser agrupados para não poluir. Botão "copiar log" (JSON)
para levar ao estudo.

### 5.6 A chave e os segredos

- O servidor lê `ANTHROPIC_API_KEY` de `process.env`. Ela **nunca** chega ao navegador, a log, a erro devolvido ao
  cliente nem ao evento `RUN_ERROR` (mensagem genérica; detalhe só um código).
- No repositório: `.gitignore` com `.env`, `.env.*` (exceto `.env.example`, que só tem nomes, sem valores).
- **Varredura de segredos antes do commit**: hook de pre-commit rodando `gitleaks` (ou equivalente) sobre o que vai
  ser commitado. O hook entra no repositório e é instalado pelo `npm install` (`prepare`).
- **No Railway**: a variável é criada direto no serviço. Ela não passa pelo repositório nem pelo chat: o construtor
  cria o serviço e as variáveis não secretas; **o dono cadastra `ANTHROPIC_API_KEY` no painel do Railway** (o
  construtor diz o nome exato e onde), e o construtor faz o redeploy depois.

### 5.7 Proteção mínima da URL pública

URL pública + chave do dono = qualquer um gasta os créditos. Proteção mínima: uma senha de acesso simples
(`APP_PASSWORD`, variável do Railway) pedida numa tela de entrada, com o servidor recusando chamadas ao agente sem
ela; mais um teto de runs por hora em memória. Sem contas.

### 5.8 Deploy

- Railway: um projeto novo (`ag-ui-aulas-poc`) no workspace pessoal do dono ("Eduardo Araújo's Projects", o único
  acessível pela integração do Railway desta sessão), um serviço ligado a este repositório GitHub, build
  `npm run build` (Angular + servidor), start `node server/dist/...`. Domínio gerado pelo Railway. Se ligar o
  repositório pelo Railway não for possível (app do GitHub do Railway sem acesso ao repo), o construtor diz ao dono
  o passo exato no painel; o resto continua igual.
- Variáveis:
  - `ANTHROPIC_API_KEY` — **o dono cadastra no painel**; nunca passa pelo chat nem pelo repositório.
  - `APP_PASSWORD` — o construtor gera uma senha aleatória, grava direto na variável do Railway (nunca em arquivo) e
    informa ao dono no chat. É a mesma senha que o construtor usa para a verificação no ar. O dono pode trocá-la
    depois no painel.
  - `ANTHROPIC_MODEL` (opcional).

### 5.9 Métricas para o estudo

O servidor registra no log, por run, só dados seguros: tipo de agente, duração total, tempo até o primeiro evento,
contagem de eventos por tipo, tokens de entrada/saída e o modelo. **Nunca** a chave, a senha, nem o conteúdo dos
prompts. O painel de eventos mostra os mesmos números do lado do navegador. É daí que saem o custo e a latência do
`docs/insights-dasher.md`.

### 5.10 Ordem final

Deploy → dono cadastra a chave → construtor verifica as duas experiências na URL pública (com `APP_PASSWORD`) e lê
as métricas no log do Railway → construtor escreve `docs/insights-dasher.md` → dono revisa.

## 6. O que fica para o construtor

- Framework HTTP do servidor, organização interna dos arquivos, bibliotecas de UI (pode ser Angular puro, sem Material).
- Como mapear o streaming do Claude para eventos (respeitando: deltas durante a geração; ferramentas do frontend
  executadas no frontend).
- Prompts. Sugestão: em português, focados em aula para adultos, no tom do Dasher.
- Visual: limpo e legível; não é o ponto do estudo.

## 7. Testes

Mínimos: um teste do servidor que roda um run com o Claude simulado e confere a sequência de eventos (incluindo o
`RUN_FINISHED` com interrupção e a retomada), e a verificação manual no Railway das duas experiências.

## 8. Entregas

1. Repositório com servidor + web + hook de segredos, em `claude/busy-cray-109cuj`, com PR de rascunho.
2. Serviço no Railway rodando, URL `*.up.railway.app`.
3. `docs/insights-dasher.md`: o que a POC ensinou e o que vale (ou não) levar ao Dasher — ex.: estado compartilhado
   no Studio, interrupção para aprovar roteiro, ferramentas de frontend no lugar do `suggestText`, custo/latência
   observados.
