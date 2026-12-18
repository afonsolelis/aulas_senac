# PostgREST do Senac na VPS

Desde 07/11/2026, o quiz, o TBL, as entregas, o depósito do TCC2 e o quadro de
avisos rodam no Postgres + PostgREST do projeto `aulas_senac` no Coolify da VPS
Hostinger, e não mais no Supabase cloud (`lwamaovuxcevsjfvtqhf`). O desenho é o
mesmo do `aulas_mackenzie`, em projeto separado.

| Item | Valor |
|------|-------|
| API | `https://aulas-senac-api.afonsolelis.tech` |
| Cliente das páginas | `js/api_aulas.js` (`window.aulasApi.cliente()`) |
| Coolify | projeto `aulas_senac` (`ulcy9nnyuhsaq6womhwbklda`), service `y1hatznx1a0b19hjjoenxmvr` |
| Compose | `hostinger/aulas-senac/docker-compose.yml` (repositório de infraestrutura) |
| Banco | `aulas`, timezone UTC, dados em `/data/aulas-senac/pgdata` na VPS |
| Porta | sem porta pública; só `127.0.0.1:55433` na VPS |
| Senhas | `SENAC_PG_*` no `.env` do repositório `hostinger` |

## O que mudou para as páginas

- O supabase-js saiu. As páginas carregam `js/api_aulas.js`, que imita `db.rpc()`
  e `db.storage.from(...)` do supabase-js. Não há chave: a API só aceita o papel
  `anon`, e o que ele alcança continua definido por grants e RLS, copiados do Supabase.
- Não há Realtime. `db.channel(...)` existe só para não quebrar o código; quiz,
  painéis e TBL consultam o estado a cada segundo. O quiz mostra "Conectado por
  consulta periódica".
- O PDF do TCC2 fica no próprio Postgres (`hubdeposito_arquivos`), porque o PostgREST
  não tem storage. `hubdeposito_subir` recebe o arquivo em base64 e
  `GET /rpc/hubdeposito_pdf?p_caminho=<turma>/<uuid>.pdf` devolve o PDF, que é o
  link público usado pelo comprovante, pelo professor e pela coordenação. SQL em
  `postgrest/hubdeposito-arquivos.sql`. Upload que não vira depósito é apagado
  depois de um dia.
- A banca do TCC2 (`postgrest/hubbanca.sql`, prefixo `hubbanca_`) roda só aqui. A coordenação
  aloca professores por trabalho e recebe um token único por professor; a página
  `pages/tcc2/entrega/banca.html` usa esse token para abrir o PDF e gravar as considerações.
  O arquivo é idempotente e também substitui `hubdeposito_coordenacao`, que passou a devolver o slug.
  Também guarda a nota de cada professor e a devolutiva do grupo (`hubbanca_resultados`: prazo de revisão,
  ajustes, nota final, liberação e token do grupo), lida por `pages/tcc2/entrega/resultado.html`.
- O Painel de TCCs (`postgrest/paineltcc.sql`, prefixo `paineltcc_`) concentra o TCC a partir de 2027.1: alunos,
  projetos e professores orientadores por período, orientação, bancas (com o período de bancas do semestre e a
  checagem de conflito de horário) e os depósitos intermediário e final. `pages/painel_tccs.html` (entrada) e
  `pages/painel_tccs_<ano>_<sem>.html` (painel de cada período) usam as RPCs com token;
  Os depósitos ficam na área do grupo e pedem o token do grupo: `paineltcc_subir_parte` (só PDF, até 150 MB) e
  `paineltcc_grupo_entregar`. O formulário público antigo (`paineltcc_formulario`, `paineltcc_entregar`) saiu.
  Os PDFs ficam em `paineltcc_arquivos` e saem por `GET /rpc/paineltcc_pdf?p_caminho=<periodo>/<uuid>.pdf`.
  As salas do período ficam em `paineltcc_salas`; a banca aponta para a sala e uma sala recebe uma banca por
  horário. `pages/tcc1/bancas.html` é o cronograma público, que lê `paineltcc_cronograma` sem token.
  Cada projeto é um grupo com login próprio (`grupo01`, senha `g01` + ano): `pages/tcc1/grupo.html` usa
  `paineltcc_grupo_entrar`, `paineltcc_grupo_dados` e `paineltcc_grupo_salvar`, com um token que só alcança o
  projeto do grupo, para informar tema e resumo. Orientador e membros o grupo só consulta: quem os define é o painel.
  Não depende de `hubtcc_` nem de `hubbanca_`. Depois do schema, crie a conta de acesso com
  `postgrest/paineltcc-admin.sql`, passando a senha na linha de comando:
  `psql ... -v ON_ERROR_STOP=1 -v senha='<senha>' -f postgrest/paineltcc-admin.sql`.
  Rodar de novo troca a senha e encerra as sessões abertas.
- `postgrest/hubtcc.sql` (prefixo `hubtcc_`) é legado: era o acompanhamento do TCC1 2027.1, substituído pelo
  painel antes de receber dado. As páginas saíram do site; as tabelas e funções continuam no banco, sem uso.

## Aplicar SQL (seed de quiz ou TBL, ajuste de função)

Os arquivos de `supabase/` continuam valendo como fonte das questões e das funções,
mas agora rodam com `psql` no banco da VPS, não no SQL Editor do Supabase. Não
rode `quiz-schema.sql`: ele recria as tabelas.

Pelo túnel SSH (precisa da chave da VPS):

```bash
ssh -N -L 55433:127.0.0.1:55433 root@<ip-da-vps>
psql "postgresql://postgres:<SENAC_PG_ADMIN_PASSWORD>@127.0.0.1:55433/aulas" -v ON_ERROR_STOP=1 -f supabase/quiz-seed-<aula>.sql
psql "postgresql://postgres:<SENAC_PG_ADMIN_PASSWORD>@127.0.0.1:55433/aulas" -c "notify pgrst, 'reload schema'"
```

Na VPS, sem túnel: `docker exec -i postgres-y1hatznx1a0b19hjjoenxmvr psql -U postgres -d aulas`.

Depois de criar ou trocar função, rode `notify pgrst, 'reload schema'` para o
PostgREST enxergar a mudança.

## Validação

- `node scripts/quiz-e2e.mjs <prefixo> <slug-da-sala>`, `node scripts/tbl-e2e.mjs aula07 ff-q2-a07-tbl`
  e `node scripts/avisos-e2e.mjs <senha>` falam com esta API. Eles descartam a sala no fim:
  não rode em aula.
- Na virada (07/11/2026), passaram o ensaio de carga com 20 alunos no TBL (5 questões) e no quiz
  (8 perguntas), o depósito de um PDF de 25 MB e a carga das 30 páginas alteradas.
