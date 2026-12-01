# Insights do AG-UI para o Dasher Frame

POC: `ag-ui-aulas-poc` no Railway (`https://app-production-5d8b4bc8.up.railway.app`), AG-UI 1.0.5, Claude
`claude-sonnet-5-5`. Medido em 2026-11-30 com uma aula real ("Como funciona a fotossíntese", 3 telas, público adulto
leigo) e um pedido real ao copiloto. Os números são de uma rodada só: servem de ordem de grandeza, não de média.

## O que medimos

| Execução | Duração | 1º evento | Tokens (entrada / saída) | Eventos |
|---|---|---|---|---|
| Roteiro (run 1, até a interrupção) | ~13 s | < 10 ms | 2.573 / 1.000 | 59 (8 `STATE_DELTA`) |
| Preenchimento de 3 telas (run 2) | ~19 s | < 10 ms | 14.379 / 2.686 | 70 (58 `STATE_DELTA`) |
| Copiloto: "reescreva o parágrafo e acrescente um V/F" (2 runs) | ~5,7 s + 8,1 s | < 10 ms | 9.755 / 1.750 | 211 (95 `TOOL_CALL_ARGS`) |

- Uma aula de 3 telas custou cerca de **17 mil tokens de entrada e 3,7 mil de saída**. A entrada cresce com o número
  de telas, porque cada tela manda o roteiro inteiro de novo e devolve os resultados das ferramentas.
- O primeiro evento chega em milissegundos (o `RUN_STARTED` sai antes de chamar o Claude). Quem olha a tela vê algo
  acontecer na hora, mesmo que o Claude demore 1–3 s para começar a escrever.
- O streaming dentro do estado funciona: o parágrafo aparece crescendo na tela (deltas de `replace` no texto do
  bloco, no máximo um a cada 150 ms) antes do bloco final validado.

## O que vale levar para o Dasher

### 1. Gerar a aula com etapas e aprovação do roteiro — **serve**

A interrupção nativa (`RUN_FINISHED` com `outcome: interrupt` → novo run com `resume`) encaixa bem no fluxo de um
autor: o Claude propõe, o autor corrige o roteiro (título, ordem, telas) e só então o conteúdo é escrito. Na POC o
autor renomeou e reordenou telas e o preenchimento respeitou as mudanças.

No Dasher isso seria um modo novo ao lado do `suggestText` (`apps/api/src/llm/`), não uma troca dele:
- O roteiro vira lição/tópicos/telas do formato v3; o preenchimento usa os 14 tipos de bloco. Hoje a POC tem 5.
- O servidor pode continuar **sem estado**: o roteiro aprovado volta no `resume.payload` e é validado por zod. Não
  precisa guardar o run no banco para retomar.
- **Atenção ao nginx da frente**, que espera 300 s pela API: uma aula de 6 telas pode chegar perto disso. O SSE precisa
  de `X-Accel-Buffering: no` e `proxy_read_timeout` maior na rota do agente, ou de um run por tela.
- **Teto de gasto**: o `SpendGuard` reserva tokens antes do pedido. Com várias voltas por run, a reserva tem de ser
  feita por volta, ou por um teto do run inteiro com acerto no fim.

### 2. Estado compartilhado com `STATE_DELTA` — **serve, com cuidado**

Ver a aula se montar bloco a bloco é o ganho mais visível do protocolo, e o JSON Patch casa com o documento da aula.
Cuidados que a POC mostrou:
- O agente precisa **copiar** o que emite: um bug real da POC foi emitir referências a objetos que o agente
  continuava alterando (o estado chegava duplicado). Na API do Dasher, tudo o que vai ao `emit` deve ser clonado.
- Bloco "provisório" (criado assim que o tipo é conhecido) e depois substituído pelo bloco validado: o autor vê o
  texto chegando, e o zod continua sendo a palavra final. Bloco inválido some (`remove`) e o Claude recebe o erro.
- No Studio isso conversa com o **desfazer**: a geração inteira deve ser um passo só do histórico, aplicado no fim
  (ou numa área de pré-visualização), não 60 passos de `STATE_DELTA`.

### 3. Copiloto com ferramentas que rodam no navegador — **talvez; precisa de ajustes**

Funciona: o Claude chamou `update_block` e `insert_block`, o Studio aplicaria a mudança e mostraria onde mexeu. Mas a
rodada real mostrou dois problemas que valem para o Dasher:
- **Posição:** pedimos o V/F "no fim da tela" e ele inseriu depois do primeiro quiz (`afterBlockId` errado). Ferramenta
  de inserir precisa de `position: 'end' | 'start' | { after: id }` explícito, não só "depois de X".
- **Confusão sobre o que ele mesmo fez:** no segundo turno o Claude recebe a aula já alterada e, sem saber o que mudou,
  achou que o bloco novo era um bloco antigo com id repetido (não era: o id era novo). O resultado da ferramenta deve
  trazer o diff ("bloco b-… inserido na posição 5; texto do b-… trocado de X para Y"), e o estado mandado ao modelo
  pode marcar o que foi alterado no último turno.
- Cada pedido do autor custa no mínimo 2 runs (pedido → ferramenta → resultado → resposta). Na POC foram ~14 s e
  ~11,5 mil tokens para uma edição pequena; o `suggestText` de hoje faz uma edição de campo com um pedido só.

Para o Studio, o caminho mais barato é usar ferramentas de frontend **só** para mudanças com várias partes (criar
tela, reorganizar, inserir atividade), e manter o `suggestText` para o texto de um campo.

### 4. Painel de eventos — **serve como ferramenta interna**

Ver o `RUN_STARTED`, os `STEP_*` e cada `STATE_DELTA` com o horário relativo explicou na hora onde o tempo ia. Para o
Dasher, um log assim (só para administrador, ou no log da API com contagens, como faz `logRun` na POC) ajuda a medir
custo e latência por tipo de geração.

## O que não serve ou não vale agora

- **CopilotKit / UI pronta:** é React; o Studio é Angular com design system próprio. O `@ag-ui/client` (`HttpAgent`)
  funciona bem em Angular com signals, sem biblioteca extra.
- **Agentes em Python / LangGraph:** a orquestração da POC (laço de voltas, etapas, interrupção) coube em ~400 linhas
  de TypeScript. Não justifica um segundo serviço.
- **Streaming de texto "solto" (`TEXT_MESSAGE_*`) na geração:** o autor quer a aula, não a narração do agente. Na POC
  as frases do Claude ("Vou montar o roteiro…") só serviram de indicador de progresso; `STEP_STARTED` faz isso melhor.

## O que a POC simplificou e no Dasher pesaria

- 5 tipos de bloco em vez de 14; nada de imagem, áudio, narração ou atividades de relacionar/ordenar/classificar.
- Sem banco: a aula vive no navegador. No Dasher, o rascunho salvo (`DraftsService`) e o desfazer do Studio entram
  no desenho.
- Sem papéis nem organizações: uma senha só. No Dasher, a rota do agente segue o `assertCanEdit` do `suggestText`.
- Sem retentativa: um erro no meio do preenchimento obriga a gerar o roteiro de novo. Para produção, o run de
  preenchimento deve poder recomeçar da tela que falhou.

## Próximo passo sugerido

Uma fatia fina no Dasher: "gerar roteiro com aprovação" no Studio, usando a interrupção do AG-UI, SSE atrás do nginx
com o timeout ajustado e o `SpendGuard` por volta. O preenchimento das telas fica para depois, quando o roteiro
aprovado provar que vale a pena.

## Tabela e gráfico (2026-12-01)

A POC ganhou dois blocos novos, que o Dasher não tem: `table` (até 6 colunas × 12 linhas) e `chart` (barras, linha
ou pizza; até 3 séries e 12 rótulos), desenhados em SVG próprio, sem biblioteca. Medido com uma aula real
("Consumo de energia elétrica em casa", 4 telas):

| Execução | Duração | Tokens (entrada / saída) |
|---|---|---|
| Roteiro | ~7–10 s | 2.744 / 1.041 |
| Preenchimento de 4 telas | ~33 s | 23.993 / 4.279 |
| Copiloto: "crie uma tabela e um gráfico de barras no fim da tela" (3 runs) | ~19 s | 21.331 / 2.503 |

O que se viu:
- **Na geração, o Claude usou dado com parcimônia:** uma tabela só, em 4 telas, e nenhum gráfico. Seguiu a
  instrução de não inventar número preciso: a legenda da tabela diz "Valores aproximados, só como exemplo. Veja a
  etiqueta do seu aparelho" e os valores vêm como "cerca de 4.500 W".
- **No copiloto, os blocos de dados saíram certos de primeira:** tabela com 3 colunas e 5 linhas coerentes, e gráfico
  de barras com os mesmos 5 aparelhos e valores numéricos (`4500`, `1000`, `60`, `10`, `5`), ambos no fim da tela. A
  validação (número de células por linha, `values` do tamanho de `labels`) não precisou recusar nada nesta rodada.
- **O mesmo engano das outras rodadas, agora pela terceira vez:** depois de inserir os dois blocos, o Claude disse que
  "a tela já tinha uma tabela e um gráfico" e que tinha criado cópias e posto no lugar errado. Nada disso aconteceu
  (o log de eventos mostra uma inserção de cada, no fim). O modelo recebe a aula já alterada e confunde o que ele
  mesmo fez com o que já existia. **Para o Dasher, isso é o principal ajuste do copiloto:** o resultado da ferramenta
  precisa dizer o que mudou e onde ("tabela b-… inserida como 7º e último bloco da tela"), e o estado enviado pode
  marcar os blocos criados no turno anterior.
- **Escala do gráfico:** valores de ordens de grandeza muito diferentes (4.500 W contra 5 W) deixam as barras pequenas
  quase invisíveis. O rótulo de valor em cima de cada barra resolve a leitura; para o Dasher, valeria um aviso ao
  autor (ou escala logarítmica opcional) quando a razão entre o maior e o menor valor passar de ~100.

Para levar ao Dasher:
- **Formato:** `table` e `chart` cabem como blocos novos do formato v3 (dados em JSON, render no player). O SVG
  próprio passa na CSP do player sem exceção e não pesa no bundle; o componente da POC tem ~200 linhas.
- **Acessibilidade:** o gráfico sai com `role="img"`, `aria-label` com o título e uma tabela de dados em "Ver dados",
  o que atende o leitor de tela sem depender do desenho.
- **Edição:** editar o gráfico como uma grade (rótulos × séries) foi natural; o Studio pode reaproveitar a mesma grade
  para tabela e gráfico. Um bug encontrado e corrigido na POC vale lá também: ações seguidas na interface devem partir
  do bloco atual do estado (pelo id), não do que a tela desenhou por último, senão a segunda ação desfaz a primeira.
