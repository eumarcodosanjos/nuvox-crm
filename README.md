# Nuvox CRM

CRM comercial da Nuvox: software para federações esportivas e academias de artes marciais.
Identidade visual **"Ascensão"**: toda venda é uma subida.

```
Navegador ──► Vercel (site React) ──/api/*──► Cloudflare Worker (API) ──binding──► D1
```

A API roda num **Cloudflare Worker** com acesso direto ao D1 (binding, sem token). A **Vercel** só
serve o site e repassa `/api/*` para o Worker: nenhum segredo fica na Vercel.

> **Sem login:** o CRM é de uso pessoal. Quem tiver a URL vê os dados e pode marcar tarefas.
> A tabela `usuarios` já existe no banco, vazia, para quando quiser ligar um login.

- **Front:** React 19, Vite, TypeScript, Tailwind CSS 3, shadcn/ui (radius 0), TanStack Query, lucide-react
- **API:** Cloudflare Worker (`worker/index.ts`) com o roteador em `server/rotas.ts`; no `npm run dev` o mesmo roteador roda dentro do Vite
- **Banco:** Cloudflare D1 (SQLite). Schema em Drizzle (`db/schema.ts`), migrations em `drizzle/`

## App instalável (PWA)

O Nuvox CRM instala como app no celular e no computador, sem loja de aplicativos:

| Onde | Como instalar |
|---|---|
| **Android** (Chrome) | Menu do app → **Instalar app**, ou o aviso "Instalar" do Chrome |
| **iPhone / iPad** (Safari) | Menu do app → **Instalar app** mostra o passo a passo: Compartilhar → Adicionar à Tela de Início |
| **Computador** (Chrome / Edge) | Menu do app → **Instalar app**, ou o ícone de instalar na barra de endereço |
| **Mac** (Safari) | Arquivo → Adicionar ao Dock (o botão do app mostra o passo a passo) |

- **Ícones:** `public/icones/`, gerados do símbolo do manual (versão maskable para Android e apple-touch-icon para iOS).
- **Manifesto e service worker:** `vite-plugin-pwa` (configurado em `vite.config.ts`). O app abre na hora, mesmo sem
  internet. **Os dados (`/api`) nunca ficam em cache:** sempre vêm do servidor.
- **Atualizações:** depois de um merge, o app aberto recarrega sozinho e pega a versão nova. Se a pessoa está digitando, espera ela sair do campo.
- **Atalhos** (segurar o ícone no Android / clique direito no computador): Dashboard, Pipeline e Novo lead.
- Para testar o app instalável localmente: `npm run build && npm run preview` (o `npm run dev` não ativa o service worker).

## Rodar localmente (sem Cloudflare)

```bash
npm install
```

```bash
cp .env.example .env
```

No `.env`, descomente `DB_LOCAL=.dev-db/nuvox.sqlite`. Depois:

```bash
npm run db:local
```

```bash
npm run dev
```

Abra http://localhost:5173. O `db:local` cria um SQLite com as migrations e o **seed de teste**.

## Rodar localmente contra o D1 real

No `.env`, deixe `DB_LOCAL` comentado e preencha as variáveis `CLOUDFLARE_*` (veja abaixo).

## Publicar

**1. API (Cloudflare Worker)** — pede login na Cloudflare na primeira vez:

```bash
npx wrangler deploy
```

A API está em `https://nuvox-crm.kime-marco.workers.dev`. A Cloudflare está ligada ao GitHub
(Workers Builds): cada push na `main` publica o Worker de novo, sozinho.
O Worker usa *Smart Placement* para rodar perto do D1 (leste dos EUA), então várias consultas por tela continuam rápidas.

**2. Site (Vercel)** — o `vercel.json` repassa `/api/*` para a URL do Worker. O projeto `nuvox-crm`
na Vercel está ligado ao GitHub e **não precisa de variável de ambiente nenhuma**. Cada push na
`main` publica o site de novo.

## Banco de dados

| Tabela | Para quê |
|---|---|
| `produtos` | Nuvox Federações, Combat, Academia e GovEscolar, com o modelo de cobrança e a **cor** de identidade. Produto novo entra como dado (nome + cor) |
| `leads` | Contatos (`tipo` e `origem` validados por CHECK) + campos do GovEscolar: município, UF, cargo, rede de ensino, nº de escolas e de alunos |
| `negocios` | Oportunidades por etapa: novo → contato → proposta → negociacao → fechado / perdido |
| `propostas` | `vence_em` é **coluna gerada** (`enviada_em + validade_dias`) |
| `tarefas` | Agenda do comercial; `negocio_id` é opcional |
| `licencas` | Clientes com mensalidade (receita recorrente) |
| `metas` | Meta de fechamento por mês (`mes` = primeiro dia do mês) |
| `usuarios` | Reservada para um login futuro (vazia) |

- **Dinheiro em centavos** (INTEGER). O front formata com `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`.
- **Datas com hora** em ISO-8601 UTC. Os períodos (Hoje, Semana, Mês, Ano) são calculados no fuso de São Paulo, com a semana começando na segunda.
- **Tipos TypeScript** derivados do schema em `src/lib/tipos.ts`.

### Mudar o schema

```bash
npm run db:gerar
```

```bash
npx wrangler d1 migrations apply nuvox-crm --remote
```

(O `wrangler` pede login na Cloudflare na primeira vez. As migrations `0000` a `0004` já estão aplicadas e registradas (a `0003` é a das reuniões do Kime). Atenção: o D1 recusa padrões `GLOB`/`LIKE` longos em CHECK.)

### Dados de teste

`db/seed.sql` cria leads, negócios, propostas, tarefas, licenças e a meta do mês. **Todo lead e toda tarefa de teste começam com `[TESTE]`.** As datas são relativas ao dia em que o seed roda. O bloco **LIMPEZA**, no topo do arquivo, apaga tudo que o seed criou.

## Regras de negócio

- **Valor de um negócio:** `valorNegocio()` em `src/lib/negocio.ts` = implantação + mensal × 12 + avulso. É o **único** lugar com essa regra; a API inteira usa essa função.
- **Receita recorrente:** soma de `licencas.valor_mensal` com `ativa = 1`.
- **Pipeline aberto:** negócios em novo, contato, proposta ou negociação.
- **Fechado no período / Implantações:** negócios com `fechado_em` dentro do período escolhido.
- **Barra de meta:** sempre a meta do **mês corrente** contra o fechado no mês, em 5 degraus de 20%.
- **Pipeline (kanban):** colunas Novo → Fechado no mês. Arraste os cards (mouse, toque ou teclado:
  espaço pega, ←/→ trocam de coluna, ↓ marca como perdido) ou use o menu ⋯ "Mover para".
  Entrar em Fechado grava `fechado_em` e aceita as propostas abertas; Perdido limpa a data e recusa as propostas.
- **Leads:** tela `/leads` com busca e filtros de produto e modalidade. A modalidade não é uma coluna: é lida do nome, da organização e das observações (`src/lib/modalidade.ts`) e também filtra quem recebe a campanha de WhatsApp. "Novo lead" (`/leads?novo=1`) cria o lead e o negócio no
  Pipeline de uma vez; ao escolher GovEscolar aparecem município, UF, cargo, rede de ensino e nº de escolas/alunos.
  A API valida tudo e devolve erros por campo (422).
- **Cores dos produtos:** Federações `#3AA0FF` (azul), Combat `#FF5CC8` (rosa), Academia `#20D6A4` (verde-água), GovEscolar `#FFB020` (âmbar),
  guardadas em `produtos.cor`. Ficam fora de limão, roxo e alerta (que já têm significado) e foram validadas
  para daltonismo. Aparecem na faixa dos cards do Pipeline, no filtro por produto e nas barras do Dashboard.
- **Filtro por produto** (`?produto=ID`): Dashboard e Pipeline. A meta do mês continua sendo da empresa toda.
- **Funil:** as etapas abertas mostram a foto atual; "Fechado" mostra os fechados no período. Conversão, ciclo médio e ticket médio usam o histórico completo.

## Estrutura

```
worker/index.ts         Cloudflare Worker (entrada da API)
server/                 roteador, consultas, períodos, acesso ao D1
db/schema.ts            schema Drizzle (fonte da verdade)
db/seed.sql             dados de TESTE
drizzle/                migrations SQL
scripts/                db-local (SQLite de teste)
src/components/         marca, layout, ui (shadcn), app (instalar/avisos/filtro), dashboard, leads e pipeline
src/hooks/              useDashboardKpis, useFunil, usePropostasVencendo, useTarefasHoje, useOrigemLeads, usePipeline, useInstalarApp, useLeads, useProdutos
src/lib/                negocio (valorNegocio), formato, tipos, api, usuario, opcoes (listas dos formulários)
src/pages/              Dashboard, Leads, Pipeline (kanban), EmBreve
```
