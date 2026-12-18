-- Painel de TCCs do curso de Ciência da Computação (pages/painel_tccs.html).
-- Postgres do aulas_senac na VPS.
--
-- Modelo
--   paineltcc_periodos        um por item da sanfona ('2027-1' = "2027.1 - TCC1")
--   paineltcc_alunos          alunos do período
--   paineltcc_professores     professores orientadores do período
--   paineltcc_projetos        projetos do período; orientador opcional (N:1 com professores).
--                             Cada projeto é um grupo: o número dele no período vira o login
--                             (grupo01) e a senha (g01 + ano, 'g012027') da página do grupo,
--                             onde os alunos informam tema e resumo, consultam o orientador
--                             e os membros, que só o painel define, e enviam os depósitos
--   paineltcc_grupo_sessoes   sessões de 12 h da página do grupo; só o hash do token
--   paineltcc_projeto_alunos  vínculo projeto x aluno; um aluno entra em no máximo um
--                             projeto (unique em aluno_id) e um projeto tem até
--                             max_alunos do período (conferido em paineltcc_projeto_salvar)
--   paineltcc_entregas        PDFs dos dois depósitos, que o grupo envia pela página dele:
--                             tipo 'parcial' (depósito intermediário) ou 'final' (depósito
--                             final), sempre ligados a um projeto; cada envio é uma versão
--                             nova, nada é sobrescrito
--   paineltcc_arquivos        o PDF em si (fechada para a API); paineltcc_partes guarda
--                             as partes de 8 MB enquanto o envio não termina
--   paineltcc_bancas          uma banca por projeto: data, início e fim. A data precisa cair
--                             no período de bancas do semestre (bancas_inicio, bancas_fim e
--                             bancas_dias em paineltcc_periodos, gravados por
--                             paineltcc_bancas_config). paineltcc_banca_professores guarda os
--                             professores da banca. O orientador não é presença obrigatória:
--                             entra só se for marcado entre eles. No mesmo dia e horário um
--                             professor não pode estar em duas bancas (paineltcc_banca_conflito)
--   paineltcc_salas           salas do período, onde as bancas acontecem. A banca aponta para
--                             a sala (sala_id, opcional) e uma sala recebe uma banca por horário
--   paineltcc_admin           conta de acesso (hash salgado, bloqueio por tentativas)
--   paineltcc_sessoes         sessões de 12 h; o banco guarda só o hash do token
--
-- Acesso: nenhuma tabela é legível pela API (RLS sem policy). O navegador manda
-- usuário e senha para paineltcc_login e usa o token devolvido nas demais RPCs.
-- A senha não fica no JavaScript nem neste arquivo: a conta é criada por
-- postgrest/paineltcc-admin.sql.
--
-- Os dois depósitos (intermediário e final) ficam na página do grupo e pedem o token do
-- grupo: paineltcc_subir_parte recebe o PDF (só PDF, até 150 MB) e paineltcc_grupo_entregar
-- registra a versão no projeto do token. Quem abre e fecha cada depósito e define o prazo
-- é o painel (paineltcc_periodo_salvar). Fechado, o grupo vê o que enviou ou, se não
-- enviou, que perdeu o prazo. O formulário público antigo (paineltcc_formulario e
-- paineltcc_entregar, sem login) saiu.
--
-- O cronograma das bancas (pages/tcc1/bancas.html) também é público: paineltcc_cronograma
-- devolve dia, horário, sala, projeto, alunos, orientador e avaliadores, só com nomes.
--
-- A página do grupo (pages/tcc1/grupo.html) tem login próprio: paineltcc_grupo_entrar
-- devolve um token que só alcança aquele projeto. O grupo informa tema e resumo, e o que
-- ele grava aparece no painel, que continua podendo editar. Orientador e membros o grupo só
-- consulta: quem escolhe o orientador e põe e tira aluno de um grupo é o painel.
--
-- Objetos NOVOS: prefixo paineltcc_. Não depende de hubtcc_ nem de hubbanca_.
-- Idempotente e sem drop de tabela ou de dado (só saem as assinaturas antigas de
-- paineltcc_projeto_salvar, de paineltcc_banca_salvar, de paineltcc_grupo_salvar e de
-- paineltcc_subir_parte, mais paineltcc_orientador_conflito, paineltcc_formulario e
-- paineltcc_entregar, que deixaram de existir). Aplicar com psql -U postgres -d aulas -v ON_ERROR_STOP=1 -f.

begin;

-- ---------------------------------------------------------------- tabelas

create table if not exists public.paineltcc_periodos (
  slug        text primary key check (slug ~ '^[0-9]{4}-[12]$'),
  rotulo      text not null,
  etapa       text not null check (etapa in ('TCC1', 'TCC2')),
  max_alunos  int  not null default 3 check (max_alunos between 1 and 10),
  criado_em   timestamptz not null default now()
);

create table if not exists public.paineltcc_alunos (
  id            uuid primary key default gen_random_uuid(),
  periodo       text not null references public.paineltcc_periodos(slug),
  nome          text not null check (char_length(btrim(nome)) between 1 and 200),
  email         text check (email is null or char_length(email) <= 200),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz
);
create index if not exists paineltcc_alunos_periodo on public.paineltcc_alunos (periodo, nome);

create table if not exists public.paineltcc_professores (
  id            uuid primary key default gen_random_uuid(),
  periodo       text not null references public.paineltcc_periodos(slug),
  nome          text not null check (char_length(btrim(nome)) between 1 and 200),
  email         text check (email is null or char_length(email) <= 200),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz
);
create index if not exists paineltcc_professores_periodo on public.paineltcc_professores (periodo, nome);

create table if not exists public.paineltcc_projetos (
  id            uuid primary key default gen_random_uuid(),
  periodo       text not null references public.paineltcc_periodos(slug),
  titulo        text not null check (char_length(btrim(titulo)) between 1 and 300),
  orientador_id uuid references public.paineltcc_professores(id) on delete set null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz
);
create index if not exists paineltcc_projetos_periodo on public.paineltcc_projetos (periodo, titulo);
create index if not exists paineltcc_projetos_orientador on public.paineltcc_projetos (orientador_id);

create table if not exists public.paineltcc_projeto_alunos (
  projeto_id uuid not null references public.paineltcc_projetos(id) on delete cascade,
  aluno_id   uuid not null references public.paineltcc_alunos(id) on delete cascade,
  primary key (projeto_id, aluno_id),
  constraint paineltcc_aluno_um_projeto unique (aluno_id)
);

-- Grupo: número do projeto no período (login e senha saem dele), resumo e a última
-- gravação feita pelo próprio grupo. O título fica vazio até alguém informar o tema.
alter table public.paineltcc_projetos
  add column if not exists numero   int  check (numero between 1 and 999),
  add column if not exists resumo   text check (resumo is null or char_length(resumo) <= 3000),
  add column if not exists grupo_em timestamptz;
alter table public.paineltcc_projetos alter column titulo drop not null;

-- Projeto anterior ao número recebe o seu, na ordem em que foi criado.
update public.paineltcc_projetos p
   set numero = n.numero
  from (select f.id,
               coalesce((select max(x.numero) from public.paineltcc_projetos x where x.periodo = f.periodo), 0)
                 + row_number() over (partition by f.periodo order by f.criado_em, f.id) as numero
          from public.paineltcc_projetos f
         where f.numero is null) n
 where p.id = n.id;
alter table public.paineltcc_projetos alter column numero set not null;
create unique index if not exists paineltcc_projetos_numero on public.paineltcc_projetos (periodo, numero);

create table if not exists public.paineltcc_grupo_sessoes (
  token_hash text primary key,
  projeto_id uuid not null references public.paineltcc_projetos(id) on delete cascade,
  criada_em  timestamptz not null default now(),
  expira_em  timestamptz not null
);

-- Janela de cada entrega do período. Prazo nulo = sem data limite enquanto aberta.
alter table public.paineltcc_periodos
  add column if not exists parcial_aberta boolean not null default false,
  add column if not exists parcial_prazo  timestamptz,
  add column if not exists final_aberta   boolean not null default false,
  add column if not exists final_prazo    timestamptz;

-- Período das bancas: primeiro e último dia e os dias da semana em que há banca
-- (1 = segunda ... 7 = domingo, como isodow). Nulo = ainda não configurado.
alter table public.paineltcc_periodos
  add column if not exists bancas_inicio date,
  add column if not exists bancas_fim    date,
  add column if not exists bancas_dias   smallint[];

create table if not exists public.paineltcc_arquivos (
  caminho    text primary key,
  conteudo   bytea not null,
  tamanho    bigint not null,
  enviado_em timestamptz not null default now()
);
alter table public.paineltcc_arquivos alter column conteudo set storage external;

create table if not exists public.paineltcc_partes (
  caminho    text not null,
  parte      int  not null,
  conteudo   bytea not null,
  enviado_em timestamptz not null default now(),
  primary key (caminho, parte)
);
alter table public.paineltcc_partes alter column conteudo set storage external;

create table if not exists public.paineltcc_entregas (
  id           uuid primary key default gen_random_uuid(),
  projeto_id   uuid not null references public.paineltcc_projetos(id) on delete cascade,
  tipo         text not null check (tipo in ('parcial', 'final')),
  arquivo      text not null unique references public.paineltcc_arquivos(caminho),
  nome_arquivo text not null,
  enviado_por  text not null check (char_length(btrim(enviado_por)) between 1 and 200),
  enviado_em   timestamptz not null default now()
);
create index if not exists paineltcc_entregas_projeto on public.paineltcc_entregas (projeto_id, tipo, enviado_em desc);

-- O depósito já foi aberto alguma vez? Separa "ainda não aberto" de "fechado": só depois de
-- aberto e fechado é que o grupo sem envio perdeu o prazo.
alter table public.paineltcc_periodos
  add column if not exists parcial_abriu boolean not null default false,
  add column if not exists final_abriu   boolean not null default false;
update public.paineltcc_periodos pe
   set parcial_abriu = true
 where not parcial_abriu
   and (parcial_aberta or exists (select 1 from public.paineltcc_entregas e join public.paineltcc_projetos p on p.id = e.projeto_id
                                   where p.periodo = pe.slug and e.tipo = 'parcial'));
update public.paineltcc_periodos pe
   set final_abriu = true
 where not final_abriu
   and (final_aberta or exists (select 1 from public.paineltcc_entregas e join public.paineltcc_projetos p on p.id = e.projeto_id
                                 where p.periodo = pe.slug and e.tipo = 'final'));

create table if not exists public.paineltcc_bancas (
  id            uuid primary key default gen_random_uuid(),
  projeto_id    uuid not null references public.paineltcc_projetos(id) on delete cascade,
  data          date not null,
  inicio        time not null,
  fim           time not null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz,
  constraint paineltcc_banca_por_projeto unique (projeto_id),
  constraint paineltcc_banca_horario check (fim > inicio)
);
create index if not exists paineltcc_bancas_data on public.paineltcc_bancas (data, inicio);

create table if not exists public.paineltcc_banca_professores (
  banca_id     uuid not null references public.paineltcc_bancas(id) on delete cascade,
  professor_id uuid not null references public.paineltcc_professores(id) on delete cascade,
  primary key (banca_id, professor_id)
);

-- Salas onde as bancas acontecem. A sala da banca é opcional, e uma sala recebe uma
-- banca por horário (conferido em paineltcc_banca_salvar).
create table if not exists public.paineltcc_salas (
  id            uuid primary key default gen_random_uuid(),
  periodo       text not null references public.paineltcc_periodos(slug),
  nome          text not null check (char_length(btrim(nome)) between 1 and 100),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz
);
create unique index if not exists paineltcc_salas_nome on public.paineltcc_salas (periodo, lower(nome));

alter table public.paineltcc_bancas
  add column if not exists sala_id uuid references public.paineltcc_salas(id) on delete set null;
create index if not exists paineltcc_bancas_sala on public.paineltcc_bancas (sala_id);

-- Tipo de retorno que o PostgREST entende como "corpo binário" (paineltcc_pdf).
do $$ begin
  create domain "*/*" as bytea;
exception when duplicate_object then null;
end $$;

create table if not exists public.paineltcc_admin (
  usuario       text primary key,
  salt          text not null,
  senha_hash    text not null,
  falhas        int  not null default 0,
  bloqueado_ate timestamptz,
  criado_em     timestamptz not null default now()
);

create table if not exists public.paineltcc_sessoes (
  token_hash text primary key,
  usuario    text not null references public.paineltcc_admin(usuario) on delete cascade,
  criada_em  timestamptz not null default now(),
  expira_em  timestamptz not null
);

do $$
declare t text;
begin
  foreach t in array array['paineltcc_periodos','paineltcc_alunos','paineltcc_professores','paineltcc_projetos',
                           'paineltcc_projeto_alunos','paineltcc_arquivos','paineltcc_partes','paineltcc_entregas',
                           'paineltcc_bancas','paineltcc_banca_professores','paineltcc_salas',
                           'paineltcc_admin','paineltcc_sessoes','paineltcc_grupo_sessoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

insert into public.paineltcc_periodos (slug, rotulo, etapa)
values ('2027-1', '2027.1 - TCC1', 'TCC1')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------- internas

create or replace function public.paineltcc_hash(p_salt text, p_valor text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(p_salt || ':' || p_valor, 'utf8')), 'hex')
$$;

create or replace function public.paineltcc_novo_token()
returns text language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- Usuário dono do token; nulo se a sessão não existe ou venceu.
create or replace function public.paineltcc_usuario(p_token text)
returns text
language sql security definer stable set search_path = public, pg_temp as $$
  select usuario from public.paineltcc_sessoes
   where token_hash = public.paineltcc_hash('sessao', coalesce(p_token, ''))
     and expira_em > now()
$$;

create or replace function public.paineltcc_texto(p text)
returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), '')
$$;

-- Identidade do grupo, toda derivada do número do projeto: 'Grupo 01', login 'grupo01'
-- e senha 'g01' + ano do período ('g012027'). A senha é uma regra que a turma conhece,
-- e não um segredo: serve para cada grupo cair no próprio cadastro. O que for gravado
-- errado, o painel corrige.
create or replace function public.paineltcc_grupo_nn(p_numero int)
returns text language sql immutable as $$
  select lpad(p_numero::text, greatest(2, length(p_numero::text)), '0')
$$;

create or replace function public.paineltcc_grupo_rotulo(p_numero int)
returns text language sql immutable as $$
  select 'Grupo ' || public.paineltcc_grupo_nn(p_numero)
$$;

create or replace function public.paineltcc_grupo_usuario(p_numero int)
returns text language sql immutable as $$
  select 'grupo' || public.paineltcc_grupo_nn(p_numero)
$$;

create or replace function public.paineltcc_grupo_senha(p_numero int, p_periodo text)
returns text language sql immutable as $$
  select 'g' || public.paineltcc_grupo_nn(p_numero) || left(p_periodo, 4)
$$;

-- Projeto dono do token da página do grupo; nulo se a sessão não existe ou venceu.
create or replace function public.paineltcc_grupo_do_token(p_token text)
returns uuid
language sql security definer stable set search_path = public, pg_temp as $$
  select projeto_id from public.paineltcc_grupo_sessoes
   where token_hash = public.paineltcc_hash('grupo', coalesce(p_token, ''))
     and expira_em > now()
$$;

-- Mensagem de conflito, ou nulo. Procura outra banca do período, na mesma data e com
-- horário sobreposto, em que esteja alguém de p_pessoas. Está na banca quem foi marcado
-- nela (paineltcc_banca_professores); orientar o projeto não põe o professor na banca.
-- p_ignorar é a banca que está sendo gravada.
create or replace function public.paineltcc_banca_conflito(p_ignorar uuid, p_periodo text, p_data date,
                                                           p_inicio time, p_fim time, p_pessoas uuid[])
returns text
language sql security definer stable set search_path = public, pg_temp as $$
  select pr.nome || ' já está na banca de "' || coalesce(p.titulo, public.paineltcc_grupo_rotulo(p.numero))
         || '" (' || to_char(b.data, 'DD/MM') || ', '
         || to_char(b.inicio, 'HH24:MI') || ' às ' || to_char(b.fim, 'HH24:MI') || ').'
    from public.paineltcc_bancas b
    join public.paineltcc_projetos p on p.id = b.projeto_id
    join public.paineltcc_professores pr
      on pr.id = any(p_pessoas)
     and exists (select 1 from public.paineltcc_banca_professores bp
                  where bp.banca_id = b.id and bp.professor_id = pr.id)
   where p.periodo = p_periodo
     and b.data = p_data and b.inicio < p_fim and p_inicio < b.fim
     and (p_ignorar is null or b.id <> p_ignorar)
   order by b.inicio, pr.nome
   limit 1
$$;

-- Enquanto o orientador contava como presente na banca do próprio projeto, trocar o
-- orientador podia criar conflito de horário. A regra saiu, e a função com ela.
drop function if exists public.paineltcc_orientador_conflito(uuid, uuid);

-- ---------------------------------------------------------------- sessão

-- Cinco erros seguidos bloqueiam a conta por 15 minutos.
create or replace function public.paineltcc_login(p_usuario text, p_senha text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a record; v_token text; v_falta int;
begin
  select * into a from paineltcc_admin where usuario = lower(btrim(coalesce(p_usuario, '')));

  if a.usuario is null then
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'erro', 'Usuário ou senha incorretos.');
  end if;

  if a.bloqueado_ate is not null and a.bloqueado_ate > now() then
    v_falta := greatest(1, ceil(extract(epoch from (a.bloqueado_ate - now())) / 60)::int);
    return jsonb_build_object('ok', false, 'erro', 'Muitas tentativas. Tente de novo em ' || v_falta || ' min.');
  end if;

  if paineltcc_hash(a.salt, coalesce(p_senha, '')) <> a.senha_hash then
    update paineltcc_admin
       set falhas = falhas + 1,
           bloqueado_ate = case when falhas + 1 >= 5 then now() + interval '15 minutes' end
     where usuario = a.usuario;
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'erro', 'Usuário ou senha incorretos.');
  end if;

  update paineltcc_admin set falhas = 0, bloqueado_ate = null where usuario = a.usuario;
  delete from paineltcc_sessoes where expira_em < now();

  v_token := paineltcc_novo_token();
  insert into paineltcc_sessoes (token_hash, usuario, expira_em)
  values (paineltcc_hash('sessao', v_token), a.usuario, now() + interval '12 hours');

  return jsonb_build_object('ok', true, 'token', v_token, 'usuario', a.usuario);
end $$;

create or replace function public.paineltcc_sair(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from paineltcc_sessoes where token_hash = paineltcc_hash('sessao', coalesce(p_token, ''));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- leitura

-- Tudo o que a sanfona de um período mostra, numa chamada só.
create or replace function public.paineltcc_dados(p_token text, p_periodo text)
returns jsonb
language plpgsql security definer stable set search_path = public, pg_temp as $$
declare per record;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select * into per from paineltcc_periodos where slug = p_periodo;
  if per.slug is null then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'periodo', jsonb_build_object('slug', per.slug, 'rotulo', per.rotulo, 'etapa', per.etapa, 'max_alunos', per.max_alunos,
                 'parcial_aberta', per.parcial_aberta, 'parcial_prazo', per.parcial_prazo,
                 'final_aberta', per.final_aberta, 'final_prazo', per.final_prazo,
                 'bancas_inicio', per.bancas_inicio, 'bancas_fim', per.bancas_fim,
                 'bancas_dias', coalesce(to_jsonb(per.bancas_dias), '[]'::jsonb)),
    'alunos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'email', email) order by nome), '[]'::jsonb)
                 from paineltcc_alunos where periodo = per.slug),
    'professores', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'email', email) order by nome), '[]'::jsonb)
                      from paineltcc_professores where periodo = per.slug),
    'projetos', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', p.id, 'numero', p.numero, 'login', paineltcc_grupo_usuario(p.numero),
                          'senha', paineltcc_grupo_senha(p.numero, p.periodo),
                          -- titulo é o nome de exibição; tema é o que foi informado (nulo = sem tema).
                          'titulo', coalesce(p.titulo, paineltcc_grupo_rotulo(p.numero)), 'tema', p.titulo,
                          'resumo', p.resumo, 'grupo_em', p.grupo_em, 'orientador', p.orientador_id,
                          'alunos', (select coalesce(jsonb_agg(pa.aluno_id), '[]'::jsonb)
                                       from paineltcc_projeto_alunos pa where pa.projeto_id = p.id),
                          'entregas', (select coalesce(jsonb_agg(jsonb_build_object(
                                                'id', e.id, 'tipo', e.tipo, 'arquivo', e.arquivo, 'nome_arquivo', e.nome_arquivo,
                                                'enviado_por', e.enviado_por, 'enviado_em', e.enviado_em
                                              ) order by e.enviado_em desc), '[]'::jsonb)
                                         from paineltcc_entregas e where e.projeto_id = p.id)
                        ) order by coalesce(p.titulo, paineltcc_grupo_rotulo(p.numero))), '[]'::jsonb)
                   from paineltcc_projetos p where p.periodo = per.slug),
    'salas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome) order by nome), '[]'::jsonb)
                from paineltcc_salas where periodo = per.slug),
    'bancas', (select coalesce(jsonb_agg(jsonb_build_object(
                        'id', b.id, 'projeto', b.projeto_id, 'data', b.data, 'sala', b.sala_id,
                        'inicio', to_char(b.inicio, 'HH24:MI'), 'fim', to_char(b.fim, 'HH24:MI'),
                        'professores', (select coalesce(jsonb_agg(bp.professor_id), '[]'::jsonb)
                                          from paineltcc_banca_professores bp where bp.banca_id = b.id)
                      ) order by b.data, b.inicio, coalesce(p.titulo, paineltcc_grupo_rotulo(p.numero))), '[]'::jsonb)
                 from paineltcc_bancas b join paineltcc_projetos p on p.id = b.projeto_id
                where p.periodo = per.slug)
  );
end $$;

-- ---------------------------------------------------------------- escrita

-- Aluno ou professor orientador: p_id nulo cria, preenchido altera.
create or replace function public.paineltcc_pessoa_salvar(p_token text, p_tipo text, p_periodo text,
                                                          p_id uuid, p_nome text, p_email text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_nome text := paineltcc_texto(p_nome); v_email text := lower(paineltcc_texto(p_email));
        v_tabela text; v_id uuid;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  if p_tipo = 'aluno' then v_tabela := 'paineltcc_alunos';
  elsif p_tipo = 'professor' then v_tabela := 'paineltcc_professores';
  else return jsonb_build_object('ok', false, 'erro', 'Tipo inválido.');
  end if;
  if v_nome is null or char_length(v_nome) > 200 then
    return jsonb_build_object('ok', false, 'erro', 'Informe o nome (até 200 caracteres).');
  end if;
  if v_email is not null and (char_length(v_email) > 200 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    return jsonb_build_object('ok', false, 'erro', 'E-mail inválido.');
  end if;

  if p_id is null then
    if not exists (select 1 from paineltcc_periodos where slug = p_periodo) then
      return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
    end if;
    execute format('insert into public.%I (periodo, nome, email) values ($1, $2, $3) returning id', v_tabela)
      into v_id using p_periodo, v_nome, v_email;
  else
    execute format('update public.%I set nome = $1, email = $2, atualizado_em = now() where id = $3 and periodo = $4 returning id', v_tabela)
      into v_id using v_nome, v_email, p_id, p_periodo;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erro', 'Cadastro não encontrado.');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Sala do período: p_id nulo cria, preenchido altera. O nome não se repete no período.
create or replace function public.paineltcc_sala_salvar(p_token text, p_periodo text, p_id uuid, p_nome text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_nome text := paineltcc_texto(p_nome); v_id uuid;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  if v_nome is null or char_length(v_nome) > 100 then
    return jsonb_build_object('ok', false, 'erro', 'Informe o nome da sala (até 100 caracteres).');
  end if;
  if not exists (select 1 from paineltcc_periodos where slug = p_periodo) then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;
  if exists (select 1 from paineltcc_salas
              where periodo = p_periodo and lower(nome) = lower(v_nome) and (p_id is null or id <> p_id)) then
    return jsonb_build_object('ok', false, 'erro', 'Já existe uma sala com esse nome.');
  end if;

  if p_id is null then
    insert into paineltcc_salas (periodo, nome) values (p_periodo, v_nome) returning id into v_id;
  else
    update paineltcc_salas set nome = v_nome, atualizado_em = now()
     where id = p_id and periodo = p_periodo returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erro', 'Sala não encontrada.');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'erro', 'Já existe uma sala com esse nome.');
end $$;

-- Grava um projeto (grupo). É o núcleo de paineltcc_projeto_salvar (painel) e de
-- paineltcc_grupo_salvar (página do grupo): a regra é a mesma para os dois, e esta função
-- não confere token, por isso fica fechada para a API. Título (o tema) e resumo são
-- opcionais; até max_alunos alunos do período, cada um em um só projeto; orientador
-- opcional. p_id nulo cria e dá ao projeto o próximo número do período. A lista de alunos
-- enviada substitui a anterior.
create or replace function public.paineltcc_projeto_aplicar(p_periodo text, p_id uuid, p_titulo text, p_resumo text,
                                                            p_alunos uuid[], p_orientador uuid, p_pelo_grupo boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_titulo text := paineltcc_texto(p_titulo);
        v_resumo text := nullif(btrim(replace(coalesce(p_resumo, ''), E'\r', '')), '');
        per record; v_id uuid; v_numero int; v_ocupado text;
        v_alunos uuid[] := coalesce((select array_agg(distinct x) from unnest(p_alunos) x where x is not null), '{}');
begin
  select * into per from paineltcc_periodos where slug = p_periodo;
  if per.slug is null then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;
  if char_length(v_titulo) > 300 then
    return jsonb_build_object('ok', false, 'erro', 'O tema tem até 300 caracteres.');
  end if;
  if char_length(v_resumo) > 3000 then
    return jsonb_build_object('ok', false, 'erro', 'O resumo tem até 3000 caracteres.');
  end if;
  if cardinality(v_alunos) > per.max_alunos then
    return jsonb_build_object('ok', false, 'erro', 'Um grupo tem no máximo ' || per.max_alunos || ' alunos.');
  end if;
  if (select count(*) from paineltcc_alunos where id = any(v_alunos) and periodo = per.slug) <> cardinality(v_alunos) then
    return jsonb_build_object('ok', false, 'erro', 'Há aluno que não pertence a este período.');
  end if;
  if p_orientador is not null
     and not exists (select 1 from paineltcc_professores where id = p_orientador and periodo = per.slug) then
    return jsonb_build_object('ok', false, 'erro', 'Professor orientador não encontrado neste período.');
  end if;

  select a.nome into v_ocupado
    from paineltcc_projeto_alunos pa join paineltcc_alunos a on a.id = pa.aluno_id
   where pa.aluno_id = any(v_alunos) and (p_id is null or pa.projeto_id <> p_id)
   limit 1;
  if v_ocupado is not null then
    return jsonb_build_object('ok', false, 'erro', v_ocupado || ' já está em outro grupo.');
  end if;

  if p_id is null then
    perform pg_advisory_xact_lock(hashtext('paineltcc_grupos:' || per.slug));
    select coalesce(max(numero), 0) + 1 into v_numero from paineltcc_projetos where periodo = per.slug;
    insert into paineltcc_projetos (periodo, numero, titulo, resumo, orientador_id)
    values (per.slug, v_numero, v_titulo, v_resumo, p_orientador) returning id into v_id;
  else
    update paineltcc_projetos
       set titulo = v_titulo, resumo = v_resumo, orientador_id = p_orientador, atualizado_em = now(),
           grupo_em = case when p_pelo_grupo then now() else grupo_em end
     where id = p_id and periodo = per.slug returning id, numero into v_id, v_numero;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erro', 'Projeto não encontrado.');
    end if;
    delete from paineltcc_projeto_alunos where projeto_id = v_id and aluno_id <> all(v_alunos);
  end if;

  insert into paineltcc_projeto_alunos (projeto_id, aluno_id)
  select v_id, x from unnest(v_alunos) x
  on conflict (projeto_id, aluno_id) do nothing;

  return jsonb_build_object('ok', true, 'id', v_id, 'numero', v_numero);
exception when unique_violation then
  -- Dois cadastros simultâneos do mesmo aluno: a constraint decide.
  return jsonb_build_object('ok', false, 'erro', 'Um dos alunos acabou de entrar em outro grupo. Atualize a página.');
end $$;

-- Projeto pelo painel. A assinatura antiga, sem o resumo, sai para não sobrar uma versão
-- que cria projeto sem número.
drop function if exists public.paineltcc_projeto_salvar(text, text, uuid, text, uuid[], uuid);

create or replace function public.paineltcc_projeto_salvar(p_token text, p_periodo text, p_id uuid, p_titulo text,
                                                           p_resumo text, p_alunos uuid[], p_orientador uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  return paineltcc_projeto_aplicar(p_periodo, p_id, p_titulo, p_resumo, p_alunos, p_orientador, false);
end $$;

-- Exclusão definitiva. Aluno sai do projeto em que estava; projeto fica sem o
-- orientador excluído; excluir projeto solta os alunos e apaga a banca e as entregas dele
-- (os PDFs órfãos saem na limpeza de paineltcc_subir_parte); banca fica sem a sala excluída.
create or replace function public.paineltcc_remover(p_token text, p_tipo text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  if p_tipo = 'aluno' then delete from paineltcc_alunos where id = p_id;
  elsif p_tipo = 'professor' then delete from paineltcc_professores where id = p_id;
  elsif p_tipo = 'projeto' then delete from paineltcc_projetos where id = p_id;
  elsif p_tipo = 'banca' then delete from paineltcc_bancas where id = p_id;
  elsif p_tipo = 'sala' then delete from paineltcc_salas where id = p_id;
  else return jsonb_build_object('ok', false, 'erro', 'Tipo inválido.');
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'erro', 'Cadastro não encontrado.');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- painel de controle

-- Liga (ou desliga, com p_professor nulo) o orientador de um projeto. A banca do projeto
-- não muda: o orientador novo só participa dela se for marcado.
create or replace function public.paineltcc_orientador_definir(p_token text, p_projeto uuid, p_professor uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_periodo text;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select periodo into v_periodo from paineltcc_projetos where id = p_projeto;
  if v_periodo is null then
    return jsonb_build_object('ok', false, 'erro', 'Projeto não encontrado.');
  end if;
  if p_professor is not null
     and not exists (select 1 from paineltcc_professores where id = p_professor and periodo = v_periodo) then
    return jsonb_build_object('ok', false, 'erro', 'Professor orientador não encontrado neste período.');
  end if;
  update paineltcc_projetos set orientador_id = p_professor, atualizado_em = now() where id = p_projeto;
  return jsonb_build_object('ok', true);
end $$;

-- Período das bancas do semestre: primeiro dia, último dia e dias da semana.
-- É o que a aba de bancas pede antes de marcar a primeira banca.
create or replace function public.paineltcc_bancas_config(p_token text, p_periodo text,
                                                          p_inicio date, p_fim date, p_dias int[])
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_dias smallint[] := array(select distinct x::smallint from unnest(coalesce(p_dias, '{}')) x where x between 1 and 7 order by 1);
        v_fora date;
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  if not exists (select 1 from paineltcc_periodos where slug = p_periodo) then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio then
    return jsonb_build_object('ok', false, 'erro', 'Informe o primeiro e o último dia das bancas, nessa ordem.');
  end if;
  if p_fim - p_inicio > 120 then
    return jsonb_build_object('ok', false, 'erro', 'O período das bancas não pode passar de 120 dias.');
  end if;
  if cardinality(v_dias) = 0 then
    return jsonb_build_object('ok', false, 'erro', 'Marque ao menos um dia da semana.');
  end if;
  if not exists (select 1 from generate_series(p_inicio, p_fim, interval '1 day') d
                  where extract(isodow from d)::smallint = any(v_dias)) then
    return jsonb_build_object('ok', false, 'erro', 'Nenhum dos dias da semana marcados cai dentro do período.');
  end if;

  perform pg_advisory_xact_lock(hashtext('paineltcc_bancas:' || p_periodo));
  select min(b.data) into v_fora
    from paineltcc_bancas b join paineltcc_projetos p on p.id = b.projeto_id
   where p.periodo = p_periodo
     and (b.data not between p_inicio and p_fim or extract(isodow from b.data)::smallint <> all(v_dias));
  if v_fora is not null then
    return jsonb_build_object('ok', false, 'erro',
      'Há banca marcada em ' || to_char(v_fora, 'DD/MM') || ', fora do novo período. Remarque essa banca antes.');
  end if;

  update paineltcc_periodos set bancas_inicio = p_inicio, bancas_fim = p_fim, bancas_dias = v_dias where slug = p_periodo;
  return jsonb_build_object('ok', true);
end $$;

-- Marca ou altera a banca de um projeto, numa data do período de bancas, com a sala
-- (opcional). p_professores é a banca inteira: o orientador do projeto pode estar nela ou
-- não. Recusa quando um desses professores já está em outra banca que cruza o horário, e
-- quando a sala já recebe outra banca nesse horário.
-- A assinatura antiga, sem a sala, sai para não sobrar uma versão que a apaga da banca.
drop function if exists public.paineltcc_banca_salvar(text, text, uuid, uuid, date, time, time, uuid[]);

create or replace function public.paineltcc_banca_salvar(p_token text, p_periodo text, p_id uuid, p_projeto uuid,
                                                         p_data date, p_inicio time, p_fim time, p_professores uuid[],
                                                         p_sala uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare proj record; per record; v_id uuid; v_conflito text;
        v_profs uuid[] := coalesce((select array_agg(distinct x) from unnest(p_professores) x where x is not null), '{}');
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select * into proj from paineltcc_projetos where id = p_projeto and periodo = p_periodo;
  if proj.id is null then
    return jsonb_build_object('ok', false, 'erro', 'Escolha o projeto.');
  end if;
  select * into per from paineltcc_periodos where slug = p_periodo;
  if per.bancas_inicio is null then
    return jsonb_build_object('ok', false, 'erro', 'Defina antes o período das bancas.');
  end if;
  if p_data is null or p_data not between per.bancas_inicio and per.bancas_fim
     or extract(isodow from p_data)::smallint <> all(per.bancas_dias) then
    return jsonb_build_object('ok', false, 'erro', 'A data está fora do período das bancas.');
  end if;
  if p_inicio is null or p_fim is null or p_fim <= p_inicio then
    return jsonb_build_object('ok', false, 'erro', 'O horário de fim precisa ser depois do início.');
  end if;
  if (select count(*) from paineltcc_professores where id = any(v_profs) and periodo = p_periodo) <> cardinality(v_profs) then
    return jsonb_build_object('ok', false, 'erro', 'Há professor que não pertence a este período.');
  end if;
  if p_sala is not null and not exists (select 1 from paineltcc_salas where id = p_sala and periodo = p_periodo) then
    return jsonb_build_object('ok', false, 'erro', 'Sala não encontrada neste período.');
  end if;

  perform pg_advisory_xact_lock(hashtext('paineltcc_bancas:' || p_periodo));

  if exists (select 1 from paineltcc_bancas where projeto_id = proj.id and (p_id is null or id <> p_id)) then
    return jsonb_build_object('ok', false, 'erro', 'Este projeto já tem banca marcada.');
  end if;
  v_conflito := paineltcc_banca_conflito(p_id, p_periodo, p_data, p_inicio, p_fim, v_profs);
  if v_conflito is not null then
    return jsonb_build_object('ok', false, 'erro', v_conflito);
  end if;
  if p_sala is not null then
    select 'A sala ' || s.nome || ' já recebe a banca de "' || coalesce(p.titulo, paineltcc_grupo_rotulo(p.numero))
           || '" (' || to_char(b.data, 'DD/MM') || ', ' || to_char(b.inicio, 'HH24:MI') || ' às ' || to_char(b.fim, 'HH24:MI') || ').'
      into v_conflito
      from paineltcc_bancas b
      join paineltcc_projetos p on p.id = b.projeto_id
      join paineltcc_salas s on s.id = b.sala_id
     where b.sala_id = p_sala and b.data = p_data and b.inicio < p_fim and p_inicio < b.fim
       and (p_id is null or b.id <> p_id)
     order by b.inicio
     limit 1;
    if v_conflito is not null then
      return jsonb_build_object('ok', false, 'erro', v_conflito);
    end if;
  end if;

  if p_id is null then
    insert into paineltcc_bancas (projeto_id, data, inicio, fim, sala_id)
    values (proj.id, p_data, p_inicio, p_fim, p_sala) returning id into v_id;
  else
    update paineltcc_bancas b
       set projeto_id = proj.id, data = p_data, inicio = p_inicio, fim = p_fim, sala_id = p_sala, atualizado_em = now()
      from paineltcc_projetos p
     where b.id = p_id and p.id = b.projeto_id and p.periodo = p_periodo
    returning b.id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erro', 'Banca não encontrada.');
    end if;
    delete from paineltcc_banca_professores where banca_id = v_id and professor_id <> all(v_profs);
  end if;

  insert into paineltcc_banca_professores (banca_id, professor_id)
  select v_id, x from unnest(v_profs) x
  on conflict (banca_id, professor_id) do nothing;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------------------------------------------------------------- cronograma público

-- Cronograma das bancas do período, sem token (pages/tcc1/bancas.html): dia, horário,
-- sala, projeto, alunos, orientador e avaliadores. Só nomes saem daqui; e-mail fica no
-- painel. A página consulta de tempos em tempos, então o que o painel marca aparece lá.
create or replace function public.paineltcc_cronograma(p_periodo text)
returns jsonb
language plpgsql security definer stable set search_path = public, pg_temp as $$
declare per record;
begin
  select * into per from paineltcc_periodos where slug = p_periodo;
  if per.slug is null then
    return jsonb_build_object('ok', false, 'erro', 'Cronograma não encontrado.');
  end if;

  return jsonb_build_object(
    'ok', true, 'rotulo', per.rotulo, 'etapa', per.etapa,
    'inicio', per.bancas_inicio, 'fim', per.bancas_fim,
    'bancas', (select coalesce(jsonb_agg(jsonb_build_object(
                        'data', b.data, 'inicio', to_char(b.inicio, 'HH24:MI'), 'fim', to_char(b.fim, 'HH24:MI'),
                        'sala', s.nome, 'grupo', paineltcc_grupo_rotulo(p.numero), 'titulo', p.titulo,
                        'alunos', (select coalesce(jsonb_agg(a.nome order by a.nome), '[]'::jsonb)
                                     from paineltcc_projeto_alunos pa join paineltcc_alunos a on a.id = pa.aluno_id
                                    where pa.projeto_id = p.id),
                        'orientador', o.nome,
                        'avaliadores', (select coalesce(jsonb_agg(pr.nome order by pr.nome), '[]'::jsonb)
                                          from paineltcc_banca_professores bp
                                          join paineltcc_professores pr on pr.id = bp.professor_id
                                         where bp.banca_id = b.id)
                      ) order by b.data, b.inicio, s.nome nulls last, p.numero), '[]'::jsonb)
                 from paineltcc_bancas b
                 join paineltcc_projetos p on p.id = b.projeto_id
                 left join paineltcc_salas s on s.id = b.sala_id
                 left join paineltcc_professores o on o.id = p.orientador_id
                where p.periodo = per.slug)
  );
end $$;

-- ---------------------------------------------------------------- entregas

-- A entrega p_tipo do período está recebendo envios agora?
create or replace function public.paineltcc_aberta(p_periodo text, p_tipo text)
returns boolean
language sql security definer stable set search_path = public, pg_temp as $$
  select coalesce((
    select case p_tipo
             when 'parcial' then parcial_aberta and now() <= coalesce(parcial_prazo, 'infinity')
             when 'final'   then final_aberta   and now() <= coalesce(final_prazo, 'infinity')
             else false end
      from public.paineltcc_periodos where slug = p_periodo), false)
$$;

-- Abre, fecha e define o prazo dos dois depósitos do período. Abrir marca que o depósito
-- já esteve aberto (*_abriu), e isso não volta atrás ao fechar.
create or replace function public.paineltcc_periodo_salvar(p_token text, p_periodo text,
                                                           p_parcial_aberta boolean, p_parcial_prazo timestamptz,
                                                           p_final_aberta boolean, p_final_prazo timestamptz)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  update paineltcc_periodos
     set parcial_aberta = coalesce(p_parcial_aberta, false), parcial_prazo = p_parcial_prazo,
         final_aberta   = coalesce(p_final_aberta, false),   final_prazo   = p_final_prazo,
         parcial_abriu  = parcial_abriu or coalesce(p_parcial_aberta, false),
         final_abriu    = final_abriu or coalesce(p_final_aberta, false)
   where slug = p_periodo;
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- O formulário público de entrega, sem login, saiu: o depósito passou para a página do grupo.
drop function if exists public.paineltcc_formulario(text, text);
drop function if exists public.paineltcc_entregar(text, text, uuid, text, text, text);

-- Recebe o PDF em partes de até 8 MB (o proxy corta corpo que demora mais de 60 s), só de
-- grupo com sessão aberta e com um depósito do período recebendo envios. Só PDF, até 150 MB.
-- Caminho: <periodo>/<uuid>.pdf, sorteado pelo navegador. A última parte junta o arquivo.
-- Erros saem por raise, que é como js/api_aulas.js os lê. A assinatura antiga, sem token,
-- sai para não sobrar envio sem login.
drop function if exists public.paineltcc_subir_parte(text, int, int, text);
create or replace function public.paineltcc_subir_parte(p_caminho text, p_parte int, p_total int, p_conteudo text, p_token text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_per  text := split_part(coalesce(p_caminho, ''), '/', 1);
  v_proj uuid := paineltcc_grupo_do_token(p_token);
  v_bin  bytea;
  v_qtd  int;
  v_tam  bigint;
begin
  if v_proj is null then
    raise exception 'Sessão expirada. Entre de novo.';
  end if;
  if coalesce(p_caminho, '') !~ '^[0-9]{4}-[12]/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then
    raise exception 'Arquivo inválido. Envie o PDF de novo.';
  end if;
  if p_total is null or p_total not between 1 and 20 or p_parte is null or p_parte not between 1 and p_total then
    raise exception 'Arquivo inválido. Envie o PDF de novo.';
  end if;
  if not exists (select 1 from paineltcc_projetos where id = v_proj and periodo = v_per) then
    raise exception 'Arquivo inválido. Envie o PDF de novo.';
  end if;
  if not (paineltcc_aberta(v_per, 'parcial') or paineltcc_aberta(v_per, 'final')) then
    raise exception 'O depósito está fechado.';
  end if;
  if exists (select 1 from paineltcc_arquivos where caminho = p_caminho) then
    raise exception 'Este arquivo já foi enviado.';
  end if;

  begin
    v_bin := decode(p_conteudo, 'base64');
  exception when others then
    raise exception 'O PDF chegou corrompido. Envie de novo.';
  end;
  if v_bin is null or length(v_bin) = 0 then
    raise exception 'O PDF chegou vazio. Envie de novo.';
  end if;
  if length(v_bin) > 8 * 1024 * 1024 then
    raise exception 'Arquivo inválido. Recarregue a página e envie de novo.';
  end if;
  if p_parte = 1 and substring(v_bin from 1 for 4) <> '\x25504446'::bytea then  -- %PDF
    raise exception 'O arquivo não é um PDF.';
  end if;

  -- Partes e arquivos que nunca viraram entrega somem depois de um dia.
  delete from paineltcc_partes where enviado_em < now() - interval '1 day';
  delete from paineltcc_arquivos a
   where a.enviado_em < now() - interval '1 day'
     and not exists (select 1 from paineltcc_entregas e where e.arquivo = a.caminho);

  if p_parte = 1 and (select count(distinct caminho) from paineltcc_partes
       where split_part(caminho, '/', 1) = v_per and parte = 1
         and enviado_em > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitos envios em poucos minutos. Aguarde e tente de novo.';
  end if;

  insert into paineltcc_partes (caminho, parte, conteudo) values (p_caminho, p_parte, v_bin)
  on conflict (caminho, parte) do update set conteudo = excluded.conteudo, enviado_em = now();

  select count(*), coalesce(sum(length(conteudo)), 0) into v_qtd, v_tam
    from paineltcc_partes where caminho = p_caminho and parte between 1 and p_total;
  if v_tam > 150 * 1024 * 1024 then
    delete from paineltcc_partes where caminho = p_caminho;
    raise exception 'O PDF passa de 150 MB. Comprima o arquivo e tente de novo.';
  end if;
  if v_qtd < p_total then
    return jsonb_build_object('caminho', p_caminho, 'completo', false, 'recebidas', v_qtd);
  end if;

  insert into paineltcc_arquivos (caminho, conteudo, tamanho)
  select p_caminho, string_agg(conteudo, ''::bytea order by parte), v_tam
    from paineltcc_partes where caminho = p_caminho and parte between 1 and p_total;
  delete from paineltcc_partes where caminho = p_caminho;
  return jsonb_build_object('caminho', p_caminho, 'completo', true, 'tamanho', v_tam);
end $$;

-- Registra o depósito do grupo: liga o PDF já enviado ao projeto do token. p_tipo é
-- 'parcial' (depósito intermediário) ou 'final'. Só com o depósito aberto e dentro do prazo.
create or replace function public.paineltcc_grupo_entregar(p_token text, p_tipo text, p_arquivo text, p_nome_arquivo text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_proj uuid := paineltcc_grupo_do_token(p_token); v_periodo text; v_numero int; v_versao int; v_quando timestamptz;
        v_nome text := coalesce(nullif(left(regexp_replace(coalesce(p_nome_arquivo, ''), '[^[:alnum:]._ -]', '_', 'g'), 150), ''), 'trabalho.pdf');
begin
  if v_proj is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select periodo, numero into v_periodo, v_numero from paineltcc_projetos where id = v_proj;
  if p_tipo is null or p_tipo not in ('parcial', 'final') or not paineltcc_aberta(v_periodo, p_tipo) then
    return jsonb_build_object('ok', false, 'erro', 'O depósito está fechado.');
  end if;
  if split_part(coalesce(p_arquivo, ''), '/', 1) <> v_periodo
     or not exists (select 1 from paineltcc_arquivos where caminho = p_arquivo) then
    return jsonb_build_object('ok', false, 'erro', 'O PDF não chegou. Envie de novo.');
  end if;

  insert into paineltcc_entregas (projeto_id, tipo, arquivo, nome_arquivo, enviado_por)
  values (v_proj, p_tipo, p_arquivo, v_nome, paineltcc_grupo_rotulo(v_numero))
  returning enviado_em into v_quando;
  select count(*) into v_versao from paineltcc_entregas where projeto_id = v_proj and tipo = p_tipo;

  return jsonb_build_object('ok', true, 'tipo', p_tipo, 'versao', v_versao, 'nome_arquivo', v_nome, 'enviado_em', v_quando);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'erro', 'Este PDF já foi registrado.');
end $$;

-- Os dois depósitos como o grupo os vê, o intermediário primeiro. 'estado':
--   aberta    recebendo envio agora (marcado no painel e dentro do prazo)
--   entregue  fechado, e o grupo enviou
--   perdida   fechado depois de ter estado aberto, e o grupo não enviou
--   fechada   o painel ainda não abriu
-- 'envio' é a versão mais recente, ou nulo. Fechada para a API: quem chama é paineltcc_grupo_dados.
create or replace function public.paineltcc_entregas_do_grupo(p_projeto uuid)
returns jsonb
language sql security definer stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', t.tipo, 'prazo', t.prazo,
           'estado', case when t.aberta then 'aberta'
                          when u.arquivo is not null then 'entregue'
                          when t.abriu then 'perdida'
                          else 'fechada' end,
           'envio', case when u.arquivo is null then null else jsonb_build_object(
                      'arquivo', u.arquivo, 'nome_arquivo', u.nome_arquivo, 'enviado_em', u.enviado_em, 'versao', u.versoes) end
         ) order by t.ordem), '[]'::jsonb)
    from public.paineltcc_projetos p
    join public.paineltcc_periodos per on per.slug = p.periodo
    cross join lateral (values
      (1, 'parcial', per.parcial_aberta and now() <= coalesce(per.parcial_prazo, 'infinity'), per.parcial_abriu or per.parcial_aberta, per.parcial_prazo),
      (2, 'final',   per.final_aberta   and now() <= coalesce(per.final_prazo, 'infinity'),   per.final_abriu or per.final_aberta,     per.final_prazo)
    ) t(ordem, tipo, aberta, abriu, prazo)
    left join lateral (
      select e.arquivo, e.nome_arquivo, e.enviado_em, count(*) over () as versoes
        from public.paineltcc_entregas e
       where e.projeto_id = p.id and e.tipo = t.tipo
       order by e.enviado_em desc limit 1) u on true
   where p.id = p_projeto
$$;

-- GET /rpc/paineltcc_pdf?p_caminho=... devolve o PDF de uma entrega registrada.
-- O caminho é um uuid sorteado e não há listagem pública.
create or replace function public.paineltcc_pdf(p_caminho text)
returns "*/*"
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_bin bytea; v_nome text;
begin
  select a.conteudo, e.nome_arquivo into v_bin, v_nome
    from paineltcc_arquivos a join paineltcc_entregas e on e.arquivo = a.caminho
   where a.caminho = p_caminho;
  if v_bin is null then
    perform set_config('response.status', '404', true);
    return null;
  end if;
  v_nome := regexp_replace(v_nome, '[^A-Za-z0-9._ -]', '_', 'g');
  perform set_config('response.headers', json_build_array(
    json_build_object('Content-Type', 'application/pdf'),
    json_build_object('Content-Disposition', 'inline; filename="' || v_nome || '"'),
    json_build_object('Cache-Control', 'private, max-age=300'))::text, true);
  return v_bin;
end $$;

-- ---------------------------------------------------------------- página do grupo

-- Login do grupo: 'grupo01' e a senha da regra. Aceita maiúsculas e espaço sobrando,
-- que é como o celular costuma mandar.
create or replace function public.paineltcc_grupo_entrar(p_periodo text, p_usuario text, p_senha text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_usuario text := lower(regexp_replace(coalesce(p_usuario, ''), '\s', '', 'g'));
        v_id uuid; v_numero int; v_token text;
begin
  if v_usuario ~ '^grupo[0-9]{1,3}$' then
    select id, numero into v_id, v_numero from paineltcc_projetos
     where periodo = p_periodo and numero = substring(v_usuario from 6)::int;
  end if;
  if v_id is null or lower(btrim(coalesce(p_senha, ''))) <> paineltcc_grupo_senha(v_numero, p_periodo) then
    perform pg_sleep(0.4);
    return jsonb_build_object('ok', false, 'erro', 'Grupo ou senha incorretos.');
  end if;

  delete from paineltcc_grupo_sessoes where expira_em < now();
  v_token := paineltcc_novo_token();
  insert into paineltcc_grupo_sessoes (token_hash, projeto_id, expira_em)
  values (paineltcc_hash('grupo', v_token), v_id, now() + interval '12 hours');

  return jsonb_build_object('ok', true, 'token', v_token, 'grupo', paineltcc_grupo_rotulo(v_numero));
end $$;

create or replace function public.paineltcc_grupo_sair(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from paineltcc_grupo_sessoes where token_hash = paineltcc_hash('grupo', coalesce(p_token, ''));
  return jsonb_build_object('ok', true);
end $$;

-- O que a página do grupo mostra: o cadastro do próprio grupo, os nomes do orientador e
-- dos membros (definidos no painel, só para consulta) e os dois depósitos
-- (paineltcc_entregas_do_grupo). Só nomes saem daqui; e-mail fica no painel.
create or replace function public.paineltcc_grupo_dados(p_token text)
returns jsonb
language plpgsql security definer stable set search_path = public, pg_temp as $$
declare v_id uuid := paineltcc_grupo_do_token(p_token); proj record; per record;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select * into proj from paineltcc_projetos where id = v_id;
  select * into per from paineltcc_periodos where slug = proj.periodo;

  return jsonb_build_object(
    'ok', true,
    'periodo', jsonb_build_object('slug', per.slug, 'rotulo', per.rotulo, 'max_alunos', per.max_alunos),
    'grupo', jsonb_build_object(
               'numero', proj.numero, 'rotulo', paineltcc_grupo_rotulo(proj.numero),
               'titulo', proj.titulo, 'resumo', proj.resumo,
               'orientador', (select nome from paineltcc_professores where id = proj.orientador_id),
               'membros', (select coalesce(jsonb_agg(a.nome order by a.nome), '[]'::jsonb)
                             from paineltcc_projeto_alunos pa join paineltcc_alunos a on a.id = pa.aluno_id
                            where pa.projeto_id = proj.id),
               'salvo_em', proj.grupo_em),
    'entregas', paineltcc_entregas_do_grupo(proj.id)
  );
end $$;

-- O grupo grava tema e resumo do próprio projeto, e só dele: o projeto vem do token, nunca
-- de um parâmetro. Orientador e membros não passam por aqui, porque quem os define é o
-- painel; a gravação mantém os que o projeto já tem. A assinatura antiga, que recebia a
-- lista de alunos e o orientador, sai para o grupo não ter por onde alterá-los.
drop function if exists public.paineltcc_grupo_salvar(text, text, text, uuid[], uuid);
create or replace function public.paineltcc_grupo_salvar(p_token text, p_titulo text, p_resumo text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := paineltcc_grupo_do_token(p_token); v_periodo text; v_orientador uuid; v_alunos uuid[];
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select periodo, orientador_id into v_periodo, v_orientador from paineltcc_projetos where id = v_id for update;
  v_alunos := array(select aluno_id from paineltcc_projeto_alunos where projeto_id = v_id);
  return paineltcc_projeto_aplicar(v_periodo, v_id, p_titulo, p_resumo, v_alunos, v_orientador, true);
end $$;

-- ---------------------------------------------------------------- grants

revoke all on function public.paineltcc_hash(text, text) from public, anon, authenticated;
revoke all on function public.paineltcc_novo_token() from public, anon, authenticated;
revoke all on function public.paineltcc_usuario(text) from public, anon, authenticated;
revoke all on function public.paineltcc_texto(text) from public, anon, authenticated;
revoke all on function public.paineltcc_aberta(text, text) from public, anon, authenticated;
revoke all on function public.paineltcc_banca_conflito(uuid, text, date, time, time, uuid[]) from public, anon, authenticated;
revoke all on function public.paineltcc_grupo_nn(int) from public, anon, authenticated;
revoke all on function public.paineltcc_grupo_rotulo(int) from public, anon, authenticated;
revoke all on function public.paineltcc_grupo_usuario(int) from public, anon, authenticated;
revoke all on function public.paineltcc_grupo_senha(int, text) from public, anon, authenticated;
revoke all on function public.paineltcc_grupo_do_token(text) from public, anon, authenticated;
revoke all on function public.paineltcc_projeto_aplicar(text, uuid, text, text, uuid[], uuid, boolean) from public, anon, authenticated;
revoke all on function public.paineltcc_entregas_do_grupo(uuid) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'paineltcc_login(text, text)',
    'paineltcc_sair(text)',
    'paineltcc_dados(text, text)',
    'paineltcc_pessoa_salvar(text, text, text, uuid, text, text)',
    'paineltcc_projeto_salvar(text, text, uuid, text, text, uuid[], uuid)',
    'paineltcc_remover(text, text, uuid)',
    'paineltcc_orientador_definir(text, uuid, uuid)',
    'paineltcc_bancas_config(text, text, date, date, int[])',
    'paineltcc_banca_salvar(text, text, uuid, uuid, date, time, time, uuid[], uuid)',
    'paineltcc_sala_salvar(text, text, uuid, text)',
    'paineltcc_cronograma(text)',
    'paineltcc_periodo_salvar(text, text, boolean, timestamptz, boolean, timestamptz)',
    'paineltcc_subir_parte(text, int, int, text, text)',
    'paineltcc_grupo_entregar(text, text, text, text)',
    'paineltcc_pdf(text)',
    'paineltcc_grupo_entrar(text, text, text)',
    'paineltcc_grupo_sair(text)',
    'paineltcc_grupo_dados(text)',
    'paineltcc_grupo_salvar(text, text, text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
