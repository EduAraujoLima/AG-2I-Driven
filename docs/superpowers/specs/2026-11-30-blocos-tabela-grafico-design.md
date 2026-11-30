# Blocos de tabela e gráfico — desenho curto

Data: 2026-11-30 · Aprovado pelo dono na conversa.

**Intenção:** dois blocos novos na POC — `table` e `chart` — para estudar se o agente gera *dados* coerentes (não só
texto) e como isso passa pelo AG-UI. O Dasher não tem nenhum dos dois (os 14 tipos não incluem), então o resultado vira
insight para lá.

**Metas:** os dois blocos funcionam na geração (Claude cria), no copiloto (cria e edita por ferramenta do frontend), na
edição manual do editor, na visualização da aula e no modo demonstração.

**Não-metas:** outros tipos de gráfico, eixos configuráveis, cores por série escolhidas pelo autor, importar CSV.

**Anti-meta:** gráfico com dados incoerentes aparecer quebrado na tela (o servidor e o frontend recusam antes).

**Formato:**
- `table`: `{ caption?: string, columns: string[] (1–6), rows: string[][] (1–12, cada linha com columns.length células) }`
- `chart`: `{ chartType: 'bar' | 'line' | 'pie', title: string, labels: string[] (2–12),
  series: { name: string, values: number[] }[] (1–3; pie = exatamente 1; values.length = labels.length; pie sem negativos) }`

**Abordagens:** (a) SVG próprio, sem biblioteca — **escolhida**: leve, sem dependência, funciona sob a CSP rígida do
Dasher; (b) Chart.js/ECharts — pesadas para 3 tipos e mais difíceis de levar ao Dasher; (c) só tabela, gráfico depois —
perderia metade do estudo.

**Decidido:** validação no servidor (zod + regra de coerência, erro volta ao Claude) e no frontend (`checkBlock`);
prompt orienta a usar tabela/gráfico só com dados reais; no editor a tabela é uma grade editável (+ linha, + coluna) e
o gráfico mostra os dados como tabelinha editável com o gráfico ao lado.

**Fica para o construtor:** paleta (tokens claro/escuro), layout exato do SVG, acessibilidade do gráfico (título +
tabela de dados como alternativa textual).
