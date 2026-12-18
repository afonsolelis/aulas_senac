# Design System — Aulas Senac

Referência única do padrão visual das disciplinas. Fonte da verdade: este documento + `config/*.json` + `css/*.css`. Agentes (`.claude/agents/`) consomem este documento.

---

## 1. Tokens por disciplina

Cada disciplina tem um arquivo `config/disciplina-<slug>.json` com tokens canônicos. Nunca hardcode cor fora dessa paleta.

| Disciplina | Slug | Primary | Secondary | Accent | Cover gradient |
|---|---|---|---|---|---|
| Introdução à Lógica | `logica` | `#1fa2ff` | `#12d8fa` | `#a6ffcb` | `#0c4a6e → #1fa2ff → #a6ffcb` |
| Qualidade de Software (2026.1) | `qualidade` | `#DD2476` | `#FF512F` | `#ffb199` | `#5b0f2d → #DD2476 → #FF512F` |
| Qualidade de Software (2026.2) | `qualidade2` | `#DD2476` | `#FF512F` | `#ffb199` | `#5b0f2d → #DD2476 → #FF512F` |
| TCC1 | `tcc` | `#833ab4` | `#fd1d1d` | `#fcb045` | `#2b0a4a → #833ab4 → #fd1d1d → #fcb045` |
| TCC2 (2026.2) | `tcc2` | `#833ab4` | `#fd1d1d` | `#fcb045` | `#2b0a4a → #833ab4 → #fd1d1d → #fcb045` |

`tcc2`/`qualidade2` reusam as paletas de `tcc`/`qualidade`: os decks de 2026.2 usam `body.slide-body[data-disciplina="tcc"|"qualidade"]` (campo `data_disciplina` no config). Cada semestre tem sua própria pasta de slides — slides de 2026.2 não apontam para arquivos de 2026.1.

Os mesmos valores são replicados em `css/base-styles.css` como `--sl-primary|secondary|accent|cover-gradient|particles|text-on-cover`, seletados por `body[data-disciplina="<slug>"]`.

Cor associada a cursos (badge/hero/home):
- Qualidade → Bootstrap `text-danger` / `bg-quality` (gradiente laranja→rosa)
- Lógica → Bootstrap `text-info` / `bg-logic` (gradiente azul→verde)
- TCC1 / TCC2 → `bg-tcc` (roxo→vermelho→laranja)

### Seletor de semestre (`index.html`)

O hub raiz usa um tema **escuro** próprio (`body.semester-hub`, fundo radial), distinto das páginas de disciplina (claras). Cards `.semester-card` são links clicáveis com barra de destaque via `--sem-accent` (2025.2 `#4ECDC4`, 2026.1 `#FF512F`, 2026.2 `#833ab4`). As homes de semestre (`pages/home_<ano>_<sem>.html`) usam cards de disciplina clicáveis `a.subject-card` (sem botão). Registro em `config/semestres.json`.

**QR de acesso rápido (`.hub-qr`)** — painel glass entre os cards e o footer do `index.html`, com o QR Code do GitHub Pages (`https://afonsolelis.github.io/aulas_senac/`). O QR é **SVG inline** (sem CDN, sem JS, funciona offline): versão 4, correção de erro Q, 33×33 módulos, quiet zone de 4 módulos embutida no `viewBox`. Módulos escuros (`#0a0f1f`) sobre fundo branco — nunca inverter, leitores falham. Para regerar (ex.: mudança de URL), use uma lib de QR (`segno`) e substitua só o `<path d="...">`; depois valide decodificando um screenshot do elemento `.hub-qr__code`.

## 2. Tipografia

- **Fonte:** `Outfit` (Google Fonts, pesos 300/400/600/700).
- Importada via `@import` em `css/style.css`. Nunca adicionar outra família.
- Body: `font-family: 'Outfit', sans-serif`.

## 3. Camadas de CSS

| Arquivo | Quando carrega | Responsabilidade |
|---|---|---|
| `css/style.css` | Toda página | Base do hub: body, navbar, cards de disciplina (`.bg-*`), `.glass-card`, footer global, botões customizados. |
| `css/slides.css` | Slides | Layout de deck: `.slide-body`, `.slide-container`, `.slide`, `.glass-cover`, `.slide-footer`, `.slide-controls`, `@keyframes fadeIn`. |
| `css/base-styles.css` | Slides modernizados (importar **depois** dos anteriores) | Camada de modernização: variáveis `--sl-*` por disciplina, `.cover-bg`, `.cover-particles`, reset `body.anime-ready`. |
| `css/painel-tccs.css` | Painel de TCCs (depois de `style.css`) | Componentes `.ptcc-*` do painel administrativo, ativos em `<body class="ptcc">`. |

## 4. Componentes — Homes de disciplina

As páginas `pages/home_<disciplina>.html` seguem um único layout: navbar → hero (`bg-<disciplina>`) → `.glass-card` contendo cronograma.

### 4.1 Hero da disciplina

```html
<header class="hero-section bg-<slug> d-flex align-items-center py-3" style="min-height: 12vh;">
  <div class="container">
    <div class="d-flex align-items-center justify-content-between">
      <div>
        <span class="badge bg-white text-<color> mb-1"><Curso></span>
        <h1 class="h3 fw-bold text-white mb-0"><Nome da disciplina></h1>
      </div>
      <p class="text-white-50 mb-0 small d-none d-md-block">2026.1</p>
    </div>
  </div>
</header>
```

### 4.2 Cards de aula — variantes

Todos os cards ficam dentro de `<div class="row g-3"> > <div class="col-12">` e usam `.list-group-item` com padding `p-3` e `shadow-sm`. A diferença entre variantes é borda + background + presença de link.

| Variante | Uso | Container | Classes-chave |
|---|---|---|---|
| **Aula normal 2026.1** | Aula com slide + materialMap | `<a href="<slide>">` | `list-group-item-action border border-light bg-white` |
| **Aula normal 2026.2** | Aula com dois links explícitos | `<div>` | `border border-light bg-white` |
| **Feriado** | Sem aula por feriado | `<div>` | `border border-warning bg-warning-subtle`, badge `bg-warning` com ícone `fa-umbrella-beach` |
| **Acompanhamento de Projeto** | Semana dedicada a acompanhamento (sem slide) | `<div>` | `border border-warning bg-warning-subtle`, badge `bg-warning`, título fixo "Acompanhamento de Projeto" |
| **Avaliação** | Prova/avaliação sem slide | `<div>` | `border border-danger bg-danger-subtle`, badge `bg-danger` com `fa-exclamation-circle` |
| **Entrega do Projeto** | Dia da entrega com botão de envio | `<div>` | `border border-danger bg-danger-subtle`, badge extra `bg-danger text-white` "Entrega do Projeto", botão `btn-danger btn-sm` com `fab fa-github` |

**Densidade de ação:** no máximo duas ações com peso de botão por card, "Ver slide" e "Ver material". Downloads e outros recursos ficam no material. O quiz usa um chip `a.badge.rounded-pill.bg-danger-subtle.text-danger-emphasis` à esquerda da semana, com `d-inline-flex align-items-center py-2`.

#### Skeleton — Aula normal 2026.1

```html
<a href="<slug>/slide_<tema>.html"
  class="list-group-item list-group-item-action border border-light rounded shadow-sm p-3 h-100 d-flex flex-column bg-white">
  <div class="d-flex w-100 justify-content-between mb-2">
    <h5 class="mb-1 fw-bold text-dark"><Título da aula></h5>
    <span class="badge bg-light text-dark border fw-normal">
      <i class="far fa-calendar-alt me-1"></i> DD Mmm
    </span>
  </div>
  <p class="mb-1 text-muted small">Aula NN</p>
</a>
```

O link deve ter entrada correspondente no `materialMap` (bloco `<script>` no final da home) para que os botões "Ver slide" / "Ver material" sejam injetados dinamicamente.

#### Skeleton — Acompanhamento de Projeto

```html
<div class="list-group-item border border-warning rounded shadow-sm p-3 h-100 d-flex flex-column bg-warning-subtle">
  <div class="d-flex w-100 justify-content-between mb-2">
    <h5 class="mb-1 fw-bold text-dark">Acompanhamento de Projeto</h5>
    <span class="badge bg-warning text-dark border fw-normal">
      <i class="far fa-calendar-alt me-1"></i> DD Mmm
    </span>
  </div>
  <p class="mb-1 text-muted small">Aula NN</p>
</div>
```

#### Skeleton — Entrega do Projeto (com botão GitHub)

```html
<div class="list-group-item border border-danger rounded shadow-sm p-3 h-100 d-flex flex-column bg-danger-subtle">
  <div class="d-flex w-100 align-items-center mb-2 gap-2">
    <h5 class="mb-0 fw-bold text-dark">Entrega do Projeto Final</h5>
    <span class="badge bg-danger text-white border fw-normal">Entrega do Projeto</span>
    <div class="ms-auto d-flex gap-2 align-items-center">
      <a href="<URL do formulário>" target="_blank" class="btn btn-danger btn-sm">
        <i class="fab fa-github me-1"></i> Envio do link do GitHub do projeto
      </a>
      <span class="badge bg-danger text-white border fw-normal">
        <i class="far fa-calendar-alt me-1"></i> DD Mmm
      </span>
    </div>
  </div>
  <p class="mb-1 text-muted small">Aula NN</p>
</div>
```

### 4.3 `materialMap` (injeção de botões em 2026.1)

Nas homes de disciplina de 2026.1, o script final mapeia `slide → material` e injeta botões "Ver slide" (cor da disciplina) + "Ver material" (`btn-primary`). As homes de 2026.2 usam dois links explícitos dentro de cada card `<div>` e não têm `materialMap`. Regras para 2026.1:

- **Sempre** adicionar entrada no `materialMap` ao criar uma aula nova.
- **Sempre** remover a entrada ao apagar um slide (o teste `tests/home-cards.test.js` quebra se ficar inconsistente).
- Cards `<div>` (feriado/avaliação/acompanhamento/entrega) são ignorados pelo script porque o seletor só pega `a.list-group-item`.

## 5. Componentes — Slides

Detalhes operacionais (CDN, partículas, animMap, validação Playwright) vivem em `.claude/agents/slide-builder.md`. Este documento apenas fixa o padrão visual:

- Decks usam `body.slide-body[data-disciplina="<slug>"]`.
- Primeiro e último slide: `.slide.cover-bg` com `<svg class="cover-particles">` e `.glass-cover` contendo o conteúdo principal.
- Slides de conteúdo: `.slide` com `.slide-content` centralizado (`max-width: 1000px`).
- Footer fixo (`.slide-footer`, 10vh) com 4 filhos: `.slide-controls`, texto central, link de material, logo Senac.
- **Controles fixos do deck** são filhos diretos de `.slide-container` com `position-absolute`: **um de cada lado**. "Voltar ao cronograma" no topo à esquerda e, quando a aula tem quiz, "Painel do quiz" no topo à direita — o deck é a tela de quem projeta, então o botão do painel é o do professor; o aluno entra pelo QR do painel ou pelo chip do cronograma. O `css/slides.css` dá `z-index: 6` e fundo claro a esses elementos — sem isso a capa (`.slide.cover-bg`, posicionada e posterior no DOM) os cobre, e o botão de voltar some justamente no primeiro slide.
- Animação: **anime.js v4** via ESM CDN. Nunca v3.

## 6. Ícones

Font Awesome 6.0 via CDN. Padrões estabelecidos:

| Contexto | Ícone |
|---|---|
| Data | `far fa-calendar-alt` |
| Feriado | `fas fa-umbrella-beach` |
| Avaliação | `fas fa-exclamation-circle` |
| Entrega GitHub | `fab fa-github` |
| "Ver slide" | `fas fa-desktop` |
| "Ver material" | `fas fa-book` |
| "Voltar ao cronograma" | `fas fa-arrow-left` |

## 7. Ativos globais

- **Logo Senac:** `https://res.cloudinary.com/dyhjjms8y/image/upload/v1759512534/logo-SENAC_k3d68v.png` (hospedado no Cloudinary). Usado em `<link rel="icon">`, navbar e footer de toda página.
- **Favicon:** mesma URL do logo.
- Nunca adicionar imagem externa sem cadastrar em `sources.json`.

## 7.1 Quadro de avisos (sino flutuante)

Componente global de `js/avisos.js`, presente em toda página. É a **única** peça
visual que não usa Bootstrap nem Font Awesome: injeta o próprio CSS com prefixo
`.hbav-` e desenha o sino em SVG, para não herdar nem perturbar o estilo das
páginas em que pousa (hub escuro, homes claras, decks de slide).

| Elemento | Tratamento |
|---|---|
| Indicador temporal `.hbav-semana` | Número compacto acima do sino, calculado pela semana ISO da data local; expande para “Semana NN” em hover ou foco e permanece visível mesmo quando `data-sem-avisos` oculta o sino |
| Botão flutuante `.hbav-fab` | 56 px, canto inferior direito, gradiente `#2c3e50 → #4ca1af`; em `body.slide-body` sobe para `calc(10vh + 14px)`, acima do `.slide-footer` |
| Contador `.hbav-badge` | pílula `#DD2476` com o número de avisos ainda não lidos (`9+` acima de nove) |
| Painel `.hbav-painel` | gaveta de 420 px à direita (100 vw no celular), cabeçalho com o gradiente escuro do hero |
| Cartão `.hbav-aviso` | borda esquerda de 4 px — `#4ca1af` normal, `#DD2476` quando fixado; opacidade reduzida quando expirado/removido |

Regras: o indicador mostra apenas o número e revela “Semana NN” em hover ou foco,
conforme a convenção ISO 8601, sem exigir
manutenção manual. O sino **some em tela cheia** (apresentação de slide) e some por completo
em `<body data-sem-avisos>` (painéis de quiz projetados), mas o indicador semanal permanece. Enquanto o painel está
aberto, as teclas digitadas dentro dele não vazam para os atalhos ←/→/f dos slides.

## 7.2 Painel de TCCs (`.ptcc-*`)

Painel administrativo do professor, em tema claro: `pages/painel_tccs.html` (um cartão por período) e
`pages/painel_tccs_<ano>_<sem>.html` (painel do período). Os tokens `--ptcc-*` ficam no topo de
`css/painel-tccs.css`; o acento `--ptcc-accent` repete o `theme.primary` de `config/disciplina-tcc.json`.

| Peça | Classe | Uso |
|---|---|---|
| Hero compacto | `.hero-section.ptcc-hero` | trilha (`.ptcc-hero__trilha`), título e botão Sair |
| Cartão de período | `a.ptcc-periodo` | entrada: tag, período, quatro números e "Abrir o painel" |
| Layout | `.ptcc-layout` | navegação de 236 px à esquerda a partir de 992 px; abaixo disso, faixa rolável no topo |
| Navegação | `.ptcc-nav`, `.ptcc-nav__item` | seção aberta com `aria-current="page"`; contagem em `.ptcc-nav__conta` |
| Cabeçalho da seção | `.ptcc-topo` | `h2`, descrição de uma linha e ações à direita |
| Cartão | `.ptcc-card` | `__head` com `h3` e ações; `__body--rente` para tabela ou lista encostada na borda |
| Indicador | `.ptcc-kpi` | botão com ícone, número, rótulo e detalhe; leva à seção |
| Selo de estado | `.ptcc-chip--ok/warn/off` | sempre com texto, nunca só a cor |
| Ação de linha | `.ptcc-acao` | botão só com ícone, com `aria-label` e `title` |
| Botão principal | `.btn.btn-ptcc` | uma ação principal por seção |
| Estado vazio | `.ptcc-vazio` | ícone, uma frase e, se couber, a ação que resolve |
| Organizador de bancas | `.ptcc-quadro` | bandeja `.ptcc-bandeja` (fixa no topo a partir de 992 px) e uma `.ptcc-semana` por semana, com a tabela `.ptcc-cal`: dias em colunas, turnos e horários em linhas |
| Horário | `td.ptcc-slot` | recebe os cartões; no arrasto vira `--livre`, `--sobre` ou `--conflito` (hachurado, com o motivo em `data-conflito`) |
| Cartão de banca | `article.ptcc-bcard` | arrastável; título em até duas linhas, orientador, avaliadores e ações |
| Login do grupo | `.ptcc-login` | na lista de projetos: login em fonte monoespaçada, com a senha em `.ptcc-sub` logo abaixo |
| Banca no cronograma público | `li.ptcc-card.ptcc-crono__banca` | `pages/tcc1/bancas.html`: faixa `.ptcc-crono__hora` com o horário em destaque e a sala, e `.ptcc-crono__corpo` com tema, grupo e a lista `dl.ptcc-crono__dados`; um `section.ptcc-crono__dia` por dia, com selo "Hoje" ou "Já aconteceu" |
| Item da área do grupo | `.ptcc-card.ptcc-passo` | `pages/tcc1/grupo.html`: número em `.ptcc-passo__n`, selo "Preenchido" ou "A preencher" e ajuda com contador em `.ptcc-passo__rodape`; `.ptcc-passo--ok` deixa o número verde. Orientador e membros ficam num `.ptcc-card` comum, sem número, com o selo "Definidos pelo professor" e a lista `dl.ptcc-fixos`, porque o grupo só consulta |
| Depósito na área do grupo | `section.ptcc-card.ptcc-deposito` | `pages/tcc1/grupo.html`: um cartão por depósito, com o selo do estado, o prazo em `.ptcc-deposito__prazo` e o envio em `.ptcc-deposito__envio`. `--aberta` traz o campo de arquivo e a barra de progresso; `--entregue` e `--fechada` ficam cinza; `--perdida` fica com fundo `--ptcc-danger-soft`, selo `.ptcc-chip--danger` e o aviso em `.ptcc-deposito__alerta` |

Regras: uma seção por vez (a seção fica no hash da URL), sem sanfona; tabela para cadastro, calendário de
horários para banca, sem relógio na tela; conflito sempre com texto que diz quem está ocupado, nunca só a
cor; todo arrasto tem um caminho equivalente por botão; números com `font-variant-numeric: tabular-nums`.

## 8. Regras invariantes

1. Prefixos `slide_` e `material_`, com temas em minúsculas separados por hífen; preserve os nomes existentes e os links (`slide_<tema>.html`, `material_aula<NN>-<tema>.html`).
2. **Nunca** hardcode cor fora das paletas de `config/disciplina-*.json`.
3. **Nunca** remover o badge de data dos cards de home — é o único marcador temporal visível.
4. **Sempre** manter `tests/home-cards.test.js` e `tests/links-internos.test.js` verdes ao editar homes.
5. **Sempre** validar slides modificados com `node scripts/capture-slides.mjs` (ver agente `slide-builder`).

## 9. Onde cada coisa mora

```
config/
  disciplina-<slug>.json   → tokens da disciplina (paleta, nome, paths) — qualidade, qualidade2, logica, tcc, tcc2
  semestres.json           → registro dos semestres, disciplinas, marcos e calendário
  standards.json           → IDs/classes estruturais dos slides
css/
  style.css                → base do hub + cards de disciplina
  slides.css               → layout de deck (.slide, .slide-footer, ...)
  base-styles.css          → camada moderna (vars --sl-*, .cover-bg, particles)
  painel-tccs.css          → Painel de TCCs (.ptcc-*)
js/
  standard_slides.js       → navegação (prev/next/fullscreen/progress)
  avisos.js                → quadro de avisos: sino flutuante, painel e área do professor
  quiz-csv.js              → exportação em CSV do painel e do relatório de quiz
  painel-tccs.js           → Painel de TCCs: login, cartões de período e painel do período
  painel-tccs-grupo.js     → área do grupo do TCC: login do grupo, tema e resumo, orientador e membros só para consulta, e os dois depósitos em PDF
  painel-tccs-cronograma.js → cronograma público das bancas, consultado a cada minuto
.claude/agents/
  slide-builder.md         → criação/edição de slides
  home-builder.md          → cards das homes de disciplina
DESIGN_SYSTEM.md           → este documento
```
