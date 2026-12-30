# CLAUDE.md

Guia operacional para o Claude Code neste repositório. Leia antes de editar.
Padrões de processo e infra ficam em [STANDARDS.md](./STANDARDS.md); a fonte da verdade visual é [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md).

## O que é este projeto

**Hub de Aulas Senac** — site **estático** (HTML + CSS + JS puro, Bootstrap 5/Font Awesome via CDN, fonte Outfit) que centraliza cronogramas, slides e materiais das disciplinas. **Sem build, sem bundler, sem TypeScript.** É servido cru.

> ⚠️ **Sem pipeline de CI/CD, por decisão de projeto.** Não crie `.github/workflows/`. Validação roda **localmente** antes de commitar (ver [STANDARDS.md](./STANDARDS.md)). `.github/agents/` contém só personas do framework AIOX — não há Actions.

## Comandos reais

```bash
python3 -m http.server 8000      # servir o site (http://localhost:8000) — não há build
npm install                      # instalar devDependencies (Jest, Playwright, Polly, jsdom)
npm test                         # Jest: valida estrutura de slides, links, homes, logo
npm run test:watch               # Jest em watch
npm run test:coverage            # Jest com cobertura
npm run capture                  # validação visual (Playwright) — scripts/capture-slides.mjs
node scripts/capture-slides.mjs pages/<slug>/slide_<arq>.html .tmp/shots 1280 720   # captura 1 slide
```

> **Não existem** `npm run lint`, `typecheck`, `build`, `sync:ide`, `validate:structure`, `validate:agents`. Os scripts de validação são `test`, `test:watch`, `test:coverage` e `capture`; este último exige entrada e diretório de saída. Também existem `discord:post`, `discord:channel`, `discord:check` e `discord:welcome`, ferramentas locais de operação, não de validação.

## Arquitetura (navegação em 4 níveis)

1. **`index.html`** — seletor de semestre. `body.semester-hub`, exatamente **4** cards `.semester-card` (cada um é um `<a>`), apontando para `pages/home_2025_2.html`, `pages/home_2026_1.html`, `pages/home_2026_2.html`, `pages/home_2027_1.html`. 2027.1: `qualidade3` com conteúdo; `tcc1` com cronograma, área do grupo e os depósitos intermediário e final. O header tem o botão **Painel de TCCs** (`pages/painel_tccs.html`, que leva ao painel de cada período, `pages/painel_tccs_<ano>_<sem>.html`).
2. **`pages/home_<ano>_<sem>.html`** — home do semestre: lista as disciplinas daquele período como cartões.
3. **`pages/home_<disciplina>.html`** — cronograma da disciplina (cards de aula → slides). Padrão de nome **não uniforme**: 2026.1 usa `home_<slug>.html` (`home_qualidade.html`); 2026.2 usa nome dedicado (`home_qualidade_2026_2.html`, `home_tcc2.html`).
4. **`pages/<slug>/slide_*.html`** e **`pages/<slug>/material/material_*.html`** — slides e materiais escritos, linkados nos dois sentidos.

Navegação dos slides vem de `js/standard_slides.js` (prev/next/fullscreen/progress + teclado ←/→/f). CSS sempre nesta ordem: `css/style.css` → `css/slides.css` → `css/base-styles.css`.

## Config-driven (nada é lido em runtime — é documentação/dados)

- **`config/semestres.json`** — registro-mestre: `atual`, `index`, e `semestres[]` com `{periodo, home, accent, calendario, disciplinas[]}`. Cada disciplina: `{name, slug, config, home, slides_dir, material_dir, status, turmas, marcos}`; `turmas[]` registra `{sigla, numero_aula, pagina, curso, campus, modalidade, dia_semana, horarios[]}` (cada horário: `{inicio, fim, sala}`); `tests/turmas.test.js` confere que a página da turma exibe `dia_semana` e cada `inicio–fim · sala`. As páginas administrativas das turmas ficam em `pages/turmas/`. As de 2027.1 levam o sufixo `_2027_1` (as siglas se repetem entre semestres) e nascem com `dia_semana` e `sala` nulos no registro e "A definir" na página, mais uma linha de placeholder na lista de alunos; ao receber dia, sala e lista, preencha registro e página juntos. Cada turma de Qualidade 2026.2 tem um botão "Correção da prova escrita" apontando para `pages/qualidade2/prova/correcao-<turma>.html`; a fonte dessas páginas é o gabarito comentado dos `.tex` em `~/repos/correcoes-senac/2026_2/senac_qualidade/<turma>/prova_escrita/`. **Ninguém lê isso em runtime** — as homes são HTML escrito à mão; mantenha em sincronia manual.
- **Privacidade das turmas** — antes de inserir alunos em qualquer arquivo, use `.codex/skills/proteger-dados-turmas/SKILL.md`. O site é público: nomes podem ser exibidos, mas matrículas devem estar mascaradas com `*`; nunca versione matrícula completa ou outros dados pessoais desnecessários.
- **`config/disciplina-<slug>.json`** (5 arquivos: `qualidade`, `qualidade2`, `logica`, `tcc`, `tcc2`) — tokens de cor/tema por disciplina (`theme.primary/secondary/accent/cover_gradient/...`, `font`, `particle_count`).
- **`config/standards.json`** — contrato estrutural dos slides (IDs/classes canônicos: `slide-container`, `slide`, `active`, `slide-footer`, `progressBar`, `prevBtn`, `nextBtn`, `fullscreenBtn`; snippets; paths de CSS/JS).
- **`sources.json`** — catálogo de URLs de mídia externa (logos Senac no Cloudinary). **Não use imagem externa sem cadastrar aqui** (specs/cloudinary.spec.js exige rastreabilidade).

### Reuso de paleta 2026.2 (crítico)

`css/base-styles.css` só define blocos `body[data-disciplina=...]` para **`logica`, `qualidade`, `tcc`** (não existe `qualidade2` nem `tcc2`). Por isso os decks de 2026.2 herdam paleta via o campo `data_disciplina` do config: **`qualidade2` → `data-disciplina="qualidade"`** e **`tcc2` → `data-disciplina="tcc"`**. Setar `data-disciplina="qualidade2"`/`"tcc2"` no `<body>` **quebra o visual silenciosamente** (perde todos os tokens `--sl-*`, sem erro de teste).

### Case Foot Fanatics (Qualidade 2026.2)

A partir da **Semana 34 (Aula 03)**, Qualidade 2026.2 tem um case fio-condutor **das aulas**: **Foot Fanatics** — API de conteúdo esportivo (espinha dorsal do `remo-api`) **com assinatura**: conta, controle de acesso e gestão de sessão. É o que se codifica ao vivo em aula.

> ⚠️ **Foot Fanatics ≠ projeto avaliado.** O trabalho semestral das equipes é **"Organização de Recursos"** (alocação de salas, professores e materiais sem conflito), em `pages/qualidade2/especificacao-projeto.html`. Não troque o case dessa página pelo Foot Fanatics: a aula demonstra a técnica no Foot Fanatics, as equipes aplicam no projeto delas. No `config/semestres.json`, `case` é o case de aula e `projeto_avaliado` é o trabalho.

- Stack: **Java 21 LTS + Spring Boot 3.x**, Maven, PostgreSQL, JUnit 5, JaCoCo, Testcontainers, WireMock, SonarCloud, JMeter. **Não use Jest/VCR** nas aulas de 2026.2 — foram migrados para o equivalente Java (aulas 07 e 08).
- Escopos: `E1` Identidade & Conta, `E2` Sessão & Acesso, `E3` Assinatura, `E4` Conteúdo.
- **Aulas 09 a 17 (Semanas 41–50) são só prática em sala com prompts**, aplicadas ao projeto das equipes (Organização de Recursos), sem teoria. Cada deck segue capa → agenda dos dois blocos → "Antes de abrir o agente" → um slide por prompt (com "Antes de aceitar") → entregável e checagem na mesa → dúvidas; o material repete os prompts com botão de copiar. Os nove pares são gerados a partir de um único conjunto de dados; edite os prompts no slide e no material juntos.
- Registrado em `config/semestres.json` no campo `case` da disciplina `qualidade2` (nome, stack, escopos, personas, fora de escopo); o trabalho avaliado fica em `projeto_avaliado`. Ao criar aula nova, alinhe o incremento com a tabela "Incremento por semana" da especificação — a coluna do projeto fala de salas/professores/materiais, não do Foot Fanatics.

## Qualidade 2027.1 (`qualidade3`)

Home `pages/home_qualidade_2027_1.html`, slides e materiais em `pages/qualidade3/`. Paleta herdada por
`data-disciplina="qualidade"` (mesma regra de 2026.2).

- **Tudo individual, sem grupos.** Dois trabalhos no mesmo repositório do aluno (`organizacao-recursos`):
  `trabalho-1.html` (entrega semana 10, prova oral 11–12) e `trabalho-2.html` (entrega 16, oral 17–18);
  revisão na 19, recuperação na 20 e acompanhamento (sem conteúdo novo) nas semanas 21 e 22. Orientações da oral em `prova-oral.html`.
- **Entrega, correção e feedback no GitHub.** Cards de entrega não têm slide nem material, só o botão
  **Entregar** → `qualidade3/entrega/entrega.html` (turma, trabalho, nome completo + link do repositório; um formulário por
  trabalho e turma, `senac-qs-2027-1-trabalho-{1,2}-stadscas4n{a,b}`, em `supabase/entregas-qualidade3-2027-1.sql`, `max_integrantes = 1`).
  Feedback chega como issue; o aluno responde com commit `... (#N)` e `Closes #N`. Sem pull request.
- **Stack JavaScript puro:** Node 22, ES modules, node:test, cobertura nativa, ESLint 9, GitHub Actions; sem
  SonarCloud: o quality gate é `npm run qualidade` (sonarjs, security, jscpd, secretlint, knip, npm audit) no CI,
  Express 5 + supertest, PostgreSQL + Testcontainers, cucumber-js, k6. Ambiente: Codespace padrão, sem
  devcontainer (já traz Node, npm, Git e Docker). Agente: GitHub Copilot no modo Agent; opção opencode
  instalado só com `npm install -g opencode-ai` (OpenRouter, ou OpenLLM local). Git trunk-based.
- **Demonstrações simuladas:** todo deck usa `css/labs.css` + `js/labs.js` (VS Code em tela cheia,
  terminal, navegador, diagrama e `Labs.video`, que substitui GIF). Tecla G abre o roteiro do laboratório.
  Os labs são escritos com `opencode run "<pedido>"`; por padrão o `labs.js` mostra o pedido no painel
  de chat do Copilot, e o botão "◆ Agente" da barra de status troca para o opencode (`cfg.agent` fixa um).
  O código das demos aparece sendo gerado pelo agente e revisado pelo aluno. O case das demos é
  `biblioteca-campus`; o projeto avaliado é Organização de Recursos.

## Banco das atividades: PostgREST na VPS

Desde 07/11/2026, quiz, TBL, entregas, depósito do TCC2 e avisos rodam no Postgres + PostgREST
do projeto `aulas_senac` no Coolify (`https://aulas-senac-api.afonsolelis.tech`), separado do
Mackenzie. As páginas usam `js/api_aulas.js`; não há chave nem Realtime. Operação, túnel e
aplicação de SQL em `postgrest/README.md`.

O Supabase `lwamaovuxcevsjfvtqhf` ficou só como histórico do Hub e continua servindo às aulas do
**Einstein** (`~/repos/einstein`), dono dos objetos `tbl_*`. Não escreva mais nele pelo Hub; se
precisar, siga `.claude/skills/supabase-compartilhado/SKILL.md`.

## Quiz ao vivo

`pages/<slug>/quiz/` guarda quizzes projetados em aula: `<aula>-quiz.html` (celular do aluno),
`<aula>-painel.html` (projetado, com QR, cronômetro e placar) e `<aula>-relatorio.html`
(por tema, questão e estudante). São páginas estáticas: falam por RPC com o PostgREST do
Senac (`js/api_aulas.js`), sem chave; quem limita o alcance são os grants e a RLS.

- SQL em `supabase/` (`quiz-schema.sql` → `quiz-peso-strike.sql` → `quiz-relatorio.sql` →
  `quiz-ingestao.sql` → `quiz-gabarito.sql` → `quiz-banco.sql` → `quiz-tempo.sql` → `quiz-seed-<aula>.sql`),
  aplicado à mão com `psql` no banco da VPS (`postgrest/README.md`). Ver `supabase/README.md`. As RPCs do jogo (`quiz_responder`,
  `quiz_strike`, `quiz_estado`, `quiz_host`) moram em `quiz-peso-strike.sql`, que não destrói
  dado; `quiz-schema.sql` apaga as tabelas e só deve rodar em instalação nova.
- **Peso (toda sala):** a última questão tem `peso = 2` e vale o dobro; painel e celular mostram o
  selo *Vale o dobro*. Sala instalada antes dessa regra recebe o peso por
  `supabase/quiz-ajuste-peso-secao.sql` (só `update`, não apaga dado).
- **Strike (toda sala):** quem sai da aba com a pergunta aberta leva strike e zera o
  ponto daquela questão; as sete páginas de aluno chamam `quiz_strike`, e painel, relatório e
  CSV trazem a coluna de strikes.
- **A pergunta fica à vista (toda sala):** depois de responder e na revelação, o celular repete o
  enunciado (`ecoDaPergunta`, `#eco-respondido`/`#eco-revelacao`) e o painel o mostra em
  `#rev-enunciado`, junto do placar acumulado.
- **`secao` de cada questão** é a seção numerada do material da aula cobrada (`seção N` = `<h2>` "N. …");
  vira o "o que retomar" do aluno e do relatório. `tests/quiz-retomada.test.js` confere que ela existe.
- Acesso do professor: botão **Painel do quiz** no topo do slide da aula e central em
  `pages/qualidade2/quiz/index.html`. No card da home o quiz é um **chip**, não um botão
  (o cronograma tem no máximo duas ações por card — ver DESIGN_SYSTEM). A aba
  *Perguntas e gabarito* do relatório mostra as oito questões com a correta e a explicação.
- **Token do professor:** o valor fixo registrado nos seeds também autoriza relatórios
  individuais, gabaritos e publicação do banco. Como está versionado, não é um segredo
  nem protege a confidencialidade desses relatórios. Antes de usar dados reais com acesso
  restrito, substitua-o no banco por uma credencial privada não versionada. Alterar só
  a documentação ou o seed local não troca o token de uma sala já instalada.
- **Tempo calibrável:** o seed grava 90 s por pergunta; o campo **Tempo** no rodapé do painel
  (10–600 s) chama `quiz_tempo` (`supabase/quiz-tempo.sql`), que troca `quiz_questions.segundos`
  de toda a sala. Só entre perguntas (com pergunta aberta o servidor recusa) e persiste entre
  turmas até ser trocado. `tests/quiz-tempo.test.js` guarda o controle nos painéis.
- **Ritmo da pergunta: 90 segundos (ou o calibrado), e o painel revela sozinho** — assim que `respostas >=
  jogadores` (ou quando o cronômetro zera), o painel chama `revelar` e mostra gabarito,
  distribuição e placar sem clique do professor. `Revelar resposta` continua no rodapé para
  adiantar. A checagem mora na leitura periódica de 1 s (`talvezRevelar` em `aula0N-painel.html`),
  então a revelação chega até um segundo depois do gatilho. `scripts/quiz-e2e.mjs` **valida
  esse avanço** — ele não clica mais em Revelar; se o painel voltar a depender do clique, o
  script falha.
- Só `quiz_sessions` é legível pela API (herança do Realtime do Supabase). Gabarito, jogadores,
  respostas e token ficam sob RLS sem policy, acessíveis só pelas funções `security definer`.
- **Banco público** (`pages/qualidade2/quiz/banco.html`, botão próprio na home da
  disciplina): as questões com gabarito e explicação mais o desempenho de **cada rodada**
  — por questão e por tema, **nunca por aluno**. Lê `quiz_relatorios` por `quiz_banco`,
  sem token. Uma aula só aparece depois do botão **Publicar banco** do painel
  (`quiz_publicar`), e isso se faz **depois que as três turmas jogaram** — publicar antes
  entrega o gabarito a quem ainda vai jogar. Rodadas com menos de 3 participantes ficam
  fora, e as rodadas são rotuladas "Rodada N", não pela turma (o `ts` do arquivamento
  ordena, mas pode cair no dia da turma seguinte).
- **Histórico:** `reiniciar` arquiva a rodada em `quiz_relatorios` (uma linha por estudante
  e questão, `data_tag` = `2026-2-<sala>`) **antes** de apagar — a mesma sala é jogada pelas
  três turmas. O botão Reiniciar do painel abre um diálogo que oferece `Baixar CSV` primeiro,
  mas o arquivamento não depende disso. A ação `descartar` zera **sem** arquivar e é a que a
  validação usa, para não lançar jogador de teste na série. A exportação em CSV é de
  `js/quiz-csv.js`, compartilhada pelo painel e pelo relatório.
- Cada aula abre cobrando a **aula anterior**: `caixa-q2-a04` (Aula 04 cobra a Aula 03 —
  caixas e cobertura) e `atam-q2-a05` (Aula 05 cobra a Aula 04 — arquitetura e ATAM).
- Para montar o próximo, use a skill `quiz-da-aula` (`.claude/skills/quiz-da-aula/`).
- Validação: `node scripts/quiz-e2e.mjs <prefixo> <slug-da-sala>` percorre lobby → pergunta →
  revelação → encerramento → relatório contra o PostgREST do Senac e descarta a sala no fim.

## TBL ao vivo

`pages/qualidade2/tbl/` guarda salas de Team-Based Learning: `<aula>-tbl.html` (celular) e
`<aula>-painel.html` (projetado, com QR, cronômetro e `data-sem-avisos`). Um caso único e
questões de quatro táticas com ganho e custo, **sem alternativa correta**; cada questão passa por
decisão individual → discussão (justificativas sem nome e, se houver, o dado novo) → segunda
decisão → síntese. Portado de `~/repos/aulas` com prefixo **`hubtbl_`** — `tbl_*` é do Einstein.

- SQL: `supabase/hubtbl-schema.sql` → `hubtbl-funcoes.sql` → `hubtbl-seed-<aula>.sql`, todos
  idempotentes e sem `drop`. Detalhes em `supabase/README.md`.
- Estreia: Aula 07 (sala `ff-q2-a07-tbl`, caso Foot Fanatics costurando as Aulas 01–07). Botão
  **Painel do TBL** no topo do slide e chip **TBL** no card da home.
- As quatro táticas ficam na tela em **todas** as fases a partir da primeira decisão, com o placar
  de cada rodada dentro do próprio cartão — a síntese e o fechamento são onde a discussão acontece.
- Seção **Zerar a sala** no painel, do mais leve ao mais pesado: zerar respostas (mantém a turma),
  voltar ao lobby, `descartar` (apaga respostas e participantes) e **Arquivar e limpar**, que guarda
  a rodada em `hubtbl_historico` antes de apagar.
- Validação: `node scripts/tbl-e2e.mjs aula07 ff-q2-a07-tbl` (descarta a sala no fim; não rode em aula).

## Entregas e depósitos

- **Qualidade 2026.2** (`pages/qualidade2/entrega/`) e o formulário de turmas usam as tabelas e funções
  `entrega_*`, que são do repositório `aulas_mackenzie`. Daqui só se inserem formulários `senac-*`
  (`supabase/entregas-*.sql`). Token do professor: o mesmo da área de entregas do Mackenzie.
- **TCC2 2026.2** (`pages/tcc2/entrega/`): o aluno informa o **título exato do trabalho** (obrigatório,
  coluna `titulo`, conferido em `hubdeposito_enviar`) e deposita o **PDF final**, que fica no próprio
  Postgres (`hubdeposito_arquivos`, fechada para a API): a página manda o PDF em partes de 8 MB
  por `hubdeposito_subir_parte` (só PDF, até 150 MB; nome sorteado `<turma>/<uuid>.pdf`; a última
  parte junta o arquivo), porque o Traefik corta corpo que leva mais de 60 s, e `hubdeposito_pdf` o devolve
  pelo link público `GET /rpc/hubdeposito_pdf?p_caminho=...`, sem listagem. `hubdeposito_enviar`
  confere o arquivo e grava em `hubdeposito_respostas`. SQL do armazenamento:
  `postgrest/hubdeposito-arquivos.sql`. Abertura da turma vem de `entrega_formularios`
  (`senac-tcc2-*`). SQL: `supabase/hubdeposito-tcc2.sql` → `hubdeposito-coordenacao.sql`.
- `professor.html` (token do professor, nota e comentário) e `coordenacao.html` (PDFs só leitura,
  token próprio em `hubdeposito_acesso`, hash salgado, nunca versionado; baixa todos em .zip).
- PDF enviado que não virou depósito some depois de um dia; PDF de depósito só sai com `delete` em `hubdeposito_arquivos`.
- **Banca do TCC2:** em `coordenacao.html`, cada trabalho tem **Alocar banca**. A coordenação informa o nome do
  professor e recebe o link de `pages/tcc2/entrega/banca.html` com um token único (`<codigo>-<segredo>`), para
  copiar e mandar; não há e-mail nem SMTP. O token abre só aquele trabalho (PDF + campo de considerações, salvo
  sozinho e editável sempre). O banco guarda só o hash: token perdido se troca por **Gerar novo token**. A
  coordenação copia as considerações e repassa aos alunos. SQL: `postgrest/hubbanca.sql` (`hubbanca_*`).
- **Notas e devolutiva do TCC2:** o professor lança a nota (0 a 10) em `banca.html`; a coordenação também lança ou
  corrige a de qualquer um no diálogo da banca. Por trabalho, a coordenação grava prazo de revisão, "o que mudar
  para o depósito final", nota final opcional (sem ela vale a média) e libera; **Gerar link do grupo** cria o link
  `resultado.html#t=<token>` (só o hash fica no banco). O grupo só vê notas e considerações depois de liberado.
  O quadro "Notas das bancas" da coordenação copia tudo para planilha.

## TCC1 2027.1: área do grupo na disciplina, gestão no Painel de TCCs (`paineltcc_*`)

A partir de 2027.1 a gestão do TCC sai da disciplina e fica no **Painel de TCCs**. A home da disciplina
(`pages/home_tcc1_2027_1.html`) leva à área do grupo e ao cronograma das bancas, sem link de entrega: os dois
depósitos ficam dentro da área do grupo. Quem cria grupo, cadastra aluno, professor e sala, escolhe
orientador e membros, monta banca e abre depósito é o painel. Tudo no mesmo banco,
`postgrest/paineltcc.sql` (idempotente, sem `drop` de tabela ou de dado).

### Área do grupo (`pages/tcc1/grupo.html`)

- **Cada projeto é um grupo.** O painel cria o grupo, que recebe o próximo número do período
  (`paineltcc_projetos.numero`). Do número saem o login (`grupo01`) e a senha (`g01` + ano do período,
  `g012027`), que o painel mostra na lista de projetos. A senha é uma regra que a turma conhece, e não um
  segredo: serve para cada grupo cair no próprio cadastro, e o painel corrige o que for gravado errado.
- A página marca `<body data-periodo="2027-1">` e usa `js/painel-tccs-grupo.js`. O grupo edita só
  **tema e resumo**, e envia os dois depósitos.
- **Orientador e membros só no painel:** a página mostra os dois como texto de consulta. Quem escolhe o
  orientador e põe e tira aluno de um grupo é o professor, no painel. `paineltcc_grupo_salvar` recebe só
  tema e resumo e mantém o orientador e os membros que o projeto já tem, então o grupo não os altera nem
  chamando a API direto. `paineltcc_grupo_dados` devolve só os nomes do próprio grupo, sem a lista de
  alunos e professores do período.
- O que o grupo grava aparece no painel na hora (com `grupo_em`, a última gravação do grupo), e o painel
  continua podendo editar tudo. As duas gravações passam pela mesma função, `paineltcc_projeto_aplicar`,
  fechada para a API: `paineltcc_projeto_salvar` (token do painel) e `paineltcc_grupo_salvar` (token do
  grupo, que só alcança o próprio projeto).
- Projeto sem tema aparece como "Grupo NN" no painel e nas mensagens de conflito.
- A página confere o banco a cada minuto e quando a aba volta a ficar visível, e redesenha orientador,
  membros e depósitos sem mexer no tema e no resumo que estão sendo digitados.

### Depósitos intermediário e final (dentro da área do grupo)

- Dois cartões na área do grupo: **Depósito intermediário** (tipo `parcial` no banco, Semana 8) e
  **Depósito final** (tipo `final`, Semana 26). Não existe mais formulário público de entrega:
  `pages/tcc1/entrega/` e `js/painel-tccs-entrega.js` foram removidos, e `paineltcc_formulario` e
  `paineltcc_entregar` saíram do banco.
- **Só PDF, até 150 MB**, em partes de 8 MB pelo balde `painel-tcc` de `js/api_aulas.js`.
  `paineltcc_subir_parte` exige o token do grupo e um depósito aberto; `paineltcc_grupo_entregar` registra a
  versão no projeto do token. Cada envio é uma versão nova de `paineltcc_entregas`; vale a mais recente.
- **Quem libera é o painel** (seção Depósitos): o envio só existe com o depósito marcado como aberto e
  dentro do prazo. O prazo definido pelo professor aparece no cartão.
- **Estados** (`paineltcc_entregas_do_grupo`, campo `estado`): `aberta` mostra o campo de envio; `entregue`
  (fechado e o grupo enviou) fica cinza, com o envio registrado; `perdida` (fechado depois de ter estado
  aberto, sem envio) fica vermelho, dizendo que o grupo perdeu o prazo; `fechada` (ainda não aberto) fica
  cinza. `parcial_abriu` e `final_abriu` em `paineltcc_periodos` guardam se o depósito já esteve aberto,
  para um depósito que nunca abriu não aparecer como prazo perdido.
- PDFs em `paineltcc_arquivos` (fechada para a API), lidos por `GET /rpc/paineltcc_pdf?p_caminho=...`.

### Cronograma público das bancas (`pages/tcc1/bancas.html`)

- Página sem login, com `<body data-periodo="2027-1">` e `js/painel-tccs-cronograma.js`. Lê
  `paineltcc_cronograma` e mostra, por dia, cada banca com horário de relógio (19:00 às 20:30), sala,
  tema, grupo, alunos, orientador e avaliadores. Só nomes saem do banco; e-mail fica no painel.
- **Atualiza sozinha:** consulta ao abrir, a cada minuto e quando a aba volta a ficar visível, e só
  redesenha quando a resposta muda. O que o painel marca, move ou desmarca aparece sem recarregar.
  Não há botão de publicar: a página mostra o estado atual das bancas.
- Tem busca por aluno, professor, tema ou sala. O que falta aparece como "A definir" ou "Sala a definir".

### Painel (`pages/painel_tccs.html`, botão **Painel de TCCs** no header do `index.html`)

São duas páginas, com o mesmo login, o mesmo `js/painel-tccs.js` e o mesmo `css/painel-tccs.css`
(`<body class="ptcc">`, classes `.ptcc-*`):

- **Entrada (`pages/painel_tccs.html`):** um cartão `a.ptcc-periodo[data-periodo]` por ano.semestre, com o
  resumo do período (alunos, projetos, professores e bancas marcadas). Hoje só `2027.1`.
- **Painel do período (`pages/painel_tccs_2027_1.html`):** um
  `<div class="painel-periodo" data-periodo="2027-1" data-form-grupo="..." data-form-bancas="...">`, que o JS
  transforma em navegação lateral (faixa rolável no celular) mais a seção aberta. A seção fica no hash da
  URL (`#bancas`), então recarregar e o Voltar do navegador funcionam. Não há mais sanfona.

Seções do painel do período:

- **Visão geral:** quatro indicadores, a lista de pendências (aluno sem projeto, grupo sem tema, projeto sem orientador,
  projeto sem banca, banca sem avaliador, banca sem sala, depósito aberto sem envio), as próximas bancas e o estado dos depósitos.
- **Alunos, Projetos e Professores:** lista com busca, cadastrar, editar e excluir. Um aluno entra em no
  máximo um projeto; um projeto tem até `max_alunos` (3). Em Projetos, o botão **Criar grupo** cria o
  projeto com tudo opcional, e a lista mostra o login e a senha do grupo, o tema e o resumo, a banca e o
  link do PDF mais recente de cada depósito. Orientador e membros de cada grupo são definidos só aqui.
- **Salas:** cadastro só com o nome (`paineltcc_salas`, por `paineltcc_sala_salvar`), que não se repete no
  período. A sala é atrelada à banca no formulário da banca e é opcional. Excluir a sala deixa as bancas
  dela sem sala.
- **Orientação:** liga professor e projeto num seletor por linha.
- **Bancas:** pede primeiro o período das bancas (primeiro dia, último dia e dias da semana, gravados em
  `paineltcc_periodos` por `paineltcc_bancas_config`) e então mostra o **organizador**: uma bandeja com os
  projetos sem banca e um calendário por semana, com os dias escolhidos em colunas e seis horários por dia
  (manhã, tarde e noite, dois por turno). Cada banca ocupa um horário, e várias podem ficar no mesmo
  horário, em paralelo. Marca-se **arrastando** o cartão do projeto; cada movimento chama
  `paineltcc_banca_salvar` na hora, e soltar uma banca na bandeja a desmarca. O botão do cartão abre o
  formulário (dia, horário, sala e avaliadores), que é o caminho sem arrastar, usado no celular e no teclado.
  Arrastar mantém a sala e os avaliadores da banca.
  - **Horário é uma janela fixa de 1h30**, definida em `SLOTS` no `js/painel-tccs.js` (08:00, 09:30, 14:00,
    15:30, 19:00 e 20:30). O banco continua guardando `data`, `inicio` e `fim`; o painel grava a janela e
    nunca mostra o relógio. Mudar as janelas exige migrar as bancas já gravadas.
  - **Orientador fora da banca:** o orientador **não é presença obrigatória**. A banca é quem foi marcado
    nela (`paineltcc_banca_professores`), e o orientador entra só se for marcado, como qualquer professor.
    Por isso ele pode ter dois orientandos em banca no mesmo horário, e trocar o orientador de um projeto
    não mexe na banca nem é recusado por conflito.
  - **Conflito:** `paineltcc_banca_conflito` recusa professor em duas bancas com horário sobreposto na
    mesma data, contando só quem está marcado na banca. O painel antecipa a mesma regra: durante o
    arrasto, o horário em que um professor da banca já está ocupado fica marcado com o nome dele e não
    aceita o cartão; no formulário, o professor ocupado fica desabilitado.
  - **Sala:** uma sala recebe uma banca por horário. `paineltcc_banca_salvar` recusa a segunda, e o painel
    antecipa: no formulário, a sala ocupada naquele dia e horário fica desabilitada; no arrasto, o horário
    em que a sala da banca já está ocupada não aceita o cartão e mostra o motivo.
- **Depósitos** (hash `#entregas`): abre e fecha o intermediário e o final, define o prazo de cada um e lista o
  que chegou por projeto. É o único lugar que libera o envio do grupo.

Regras do banco e do acesso:

- **Login no servidor:** `paineltcc_login` confere usuário e senha (hash salgado, 5 erros bloqueiam por
  15 min) e devolve um token de 12 h, guardado em `sessionStorage`; o banco guarda só o hash do token.
  A senha não fica no JS nem em arquivo: a conta nasce de `postgrest/paineltcc-admin.sql`, com
  `-v senha=...` no `psql`. Nenhuma tabela é legível pela API; só o cronograma das bancas e o link do PDF
  depositado (`paineltcc_pdf`) saem sem token.
- **Período novo:** `insert` em `paineltcc_periodos`, uma cópia de `pages/painel_tccs_2027_1.html` com o
  `data-periodo` do slug e os formulários do semestre, mais um cartão `a.ptcc-periodo` na entrada apontando
  para ela, a página do grupo e o cronograma das bancas do semestre
  (`data-form-grupo` e `data-form-bancas` no painel).
- **`hubtcc_*` é legado.** As páginas `pages/tcc1/acompanhamento/` e `js/hubtcc.js` foram removidas; as
  tabelas e funções de `postgrest/hubtcc.sql` continuam no banco, sem uso e sem dado. Não escreva mais nelas.
  O TCC2 2026.2 (`hubdeposito_*`, `hubbanca_*`) não mudou.

## Quadro de avisos

Botão flutuante (sino) em **todas** as páginas: `js/avisos.js`, carregado por uma tag
`<script src="<../>js/avisos.js" defer>` antes de `</body>`. O widget injeta o próprio CSS
(prefixo `.hbav-`) e desenha os ícones em SVG — **não depende** de Bootstrap, Font Awesome
nem supabase-js; fala com o PostgREST do Senac por `fetch` nas RPCs `avisos_*`.

- **Página dedicada:** `pages/avisos.html` (mesmo quadro, embutido via `HubAvisos.montarEm`).
  Ela marca `<body data-avisos-inline>` para esconder o sino redundante.
- **Escopo por página:** o widget deduz a disciplina do caminho (`pages/<slug>/…`) ou do nome
  da home (`home_qualidade_2026_2.html` → `qualidade2`) e pede ao servidor os avisos `geral`
  **mais** os daquela disciplina. Sem escopo detectado (index, homes de semestre), o servidor
  devolve todos. Para forçar, use `<body data-avisos-escopo="<slug>">`.
- **Omitir o sino numa página:** `<body data-sem-avisos>` — é o caso dos painéis de quiz
  (`aula0N-painel.html`), projetados para a turma inteira.
- **Login do professor:** a senha **não está no JS**. `avisos_login(usuario, senha)` compara
  no Postgres com o hash salgado (sha256 nativo, sem pgcrypto) e devolve um token de sessão
  de 12 h, guardado no `localStorage`. Cinco erros seguidos bloqueiam a conta por 15 minutos.
  A conta é criada com `supabase/avisos-admin.sql`, que **é versionado com a senha vazia**
  (`SENHA-AQUI`): o repositório é público, a senha real só é digitada no `psql` do banco da VPS.
- **SQL:** `supabase/avisos-schema.sql` (idempotente e **não destrutivo**) e depois
  `supabase/avisos-admin.sql`. Nenhuma tabela de avisos é legível pela API — RLS sem policy
  alguma; tudo passa pelas funções `security definer`. Vale a mesma armadilha de grants do
  quiz: `revoke ... from public, anon, authenticated` em toda função interna.
- Remoção é **lógica** (`removido_em`), então um clique errado é reversível pelo botão
  Restaurar da área do professor.
- Validação: `node scripts/avisos-e2e.mjs <senha-do-professor>` percorre login → publicar →
  listar → editar → remover → restaurar → sair contra o PostgREST do Senac, confere que as
  funções internas continuam fechadas à API e retira o aviso de teste no fim.

## Convenções de nomenclatura

- Slide body: `<body class="slide-body" data-disciplina="<slug-de-paleta>">`.
- 1º slide = capa (`.glass-cover`) com logo Senac + keywords; 2º slide contém "Agenda"; `footer.slide-footer` com **exatamente 4 filhos diretos**.
- **Logo Senac (Cloudinary) obrigatório em TODA página `.html`**, com `alt` contendo "senac".
- Nunca hardcode cor fora de `config/disciplina-<slug>.json`.
- Cronograma: 2026.2 usa "Semana NN" (ISO 32–50); 2026.1 usa "DD Mês".

## Invariantes que mantêm os testes verdes

Alterar conteúdo **sem** respeitar isto quebra `npm test`:

- **`index.html`**: exatamente **4** `.semester-card` com hrefs fixos → `tests/index.test.js`. Adicionar/renomear semestre exige atualizar o teste.
- **Homes 2026.1** (`home_qualidade/logica/tcc`): todo `a[href*="slide_"]` (sem `.no-actions`) precisa de entrada no objeto `materialMap` do `<script>` no fim da home → `tests/home-cards.test.js`. O regex `materialMap = {...}` **para no primeiro `}`**: não aninhe chaves, não deixe vazio.
- **Homes 2026.2**: **não têm `materialMap`** — os botões "Ver slide"/"Ver material" já vão escritos no HTML do card. Não misture os dois estilos numa mesma home.
- **Todo `slide_*.html`**: `footer.slide-footer` com **exatamente 4 filhos** (`.slide-controls` com `#slideCounter`, link "Ver material escrito" com href `material/`, link do logo Senac) → `specs/footer-layout-standard.spec.js`. Mudar o texto ou adicionar um 5º filho quebra.
- **Novo diretório de disciplina** `pages/<slug>/`: precisa entrar em `DISCIPLINE_HOME_MAP` de `specs/slide-structure.spec.js` (e no mapa de `tests/slides-footer.test.js`) — senão o teste **lança erro** "Disciplina desconhecida".
- **Todo href relativo** em qualquer `.html` deve resolver no disco → `tests/links-internos.test.js`. Adicione card e arquivo-alvo **juntos**.
- **Toda página `.html`** carrega `js/avisos.js` antes de `</body>`, com o número certo de `../` → `tests/avisos.test.js`. Página nova sem a tag fica sem o quadro de avisos, silenciosamente.
- **Testes de rede** (`aulas.test.js`, `external-links.test.js`, `logo-senac.test.js`, `cloudinary.spec.js`) fazem HTTP real ao Cloudinary/LinkedIn — podem falhar **offline**. `external-links` usa cassetes Polly em `tests/cassettes/`.

Detalhe completo dos testes: ver a seção "Testes" do [STANDARDS.md](./STANDARDS.md).

## Onde vive a verdade & automação local

- **Design/visual:** [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) (paletas, tipografia, variantes de card, padrão de slides).
- **Agentes locais** (`.claude/agents/`): **`slide-builder`** (cria/edita slides e materiais, detecta disciplina pelo path, valida com Playwright) e **`home-builder`** (edita `index.html` e `pages/home_*.html`, mantém `materialMap`/marcos/testes). Preferir esses agentes para conteúdo.
- **Hook de persona:** `.claude/settings.json` injeta `.claude/persona-router.md` a cada prompt (roteia para uma persona AIOX).

## Instruções do projeto e personas

`AGENTS.md` contém as instruções específicas deste repositório. `.codex/skills/` e `.agents/skills/` existem e guardam skills locais. As personas genéricas de `.aiox-core/` não implicam que o site tenha CLI, build ou um fluxo obrigatório por stories. Confira os comandos no `package.json`; o frontend estático usa o Supabase para os quizzes.

## Escrita (obrigatório)

Todo texto destinado ao aluno (slides, materiais, páginas, quizzes, atividades) segue as skills `escrita-afonso` e `humanizacao`, em `.claude/skills/`. Aplique-as já na redação, e não só numa revisão posterior. Evite linguagem de rede social: título em forma de aforismo, travessão como conector, "não é X, é Y", negrito na prosa, setas decorativas e frases de efeito no fechamento. Títulos de slide devem ser descritivos e curtos, cabendo em uma linha na projeção. Preserve números, fatos, código e prompts.
