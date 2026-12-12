-- Painel de TCCs do curso de Ciência da Computação (pages/painel_tccs.html).
-- Postgres do aulas_senac na VPS.
--
-- Modelo
--   paineltcc_periodos        um por item da sanfona ('2027-1' = "2027.1 - TCC1")
--   paineltcc_alunos          alunos do período
--   paineltcc_professores     professores orientadores do período
--   paineltcc_projetos        projetos do período; orientador opcional (N:1 com professores)
--   paineltcc_projeto_alunos  vínculo projeto x aluno; um aluno entra em no máximo um
--                             projeto (unique em aluno_id) e um projeto tem até
--                             max_alunos do período (conferido em paineltcc_projeto_salvar)
--   paineltcc_admin           conta de acesso (hash salgado, bloqueio por tentativas)
--   paineltcc_sessoes         sessões de 12 h; o banco guarda só o hash do token
--
-- Acesso: nenhuma tabela é legível pela API (RLS sem policy). O navegador manda
-- usuário e senha para paineltcc_login e usa o token devolvido nas demais RPCs.
-- A senha não fica no JavaScript nem neste arquivo: a conta é criada por
-- postgrest/paineltcc-admin.sql.
--
-- Objetos NOVOS: prefixo paineltcc_. Não depende de hubtcc_ nem de hubbanca_.
-- Idempotente e sem drop. Aplicar com psql -U postgres -d aulas -v ON_ERROR_STOP=1 -f.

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
                           'paineltcc_projeto_alunos','paineltcc_admin','paineltcc_sessoes'] loop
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
    'periodo', jsonb_build_object('slug', per.slug, 'rotulo', per.rotulo, 'etapa', per.etapa, 'max_alunos', per.max_alunos),
    'alunos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'email', email) order by nome), '[]'::jsonb)
                 from paineltcc_alunos where periodo = per.slug),
    'professores', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'email', email) order by nome), '[]'::jsonb)
                      from paineltcc_professores where periodo = per.slug),
    'projetos', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', p.id, 'titulo', p.titulo, 'orientador', p.orientador_id,
                          'alunos', (select coalesce(jsonb_agg(pa.aluno_id), '[]'::jsonb)
                                       from paineltcc_projeto_alunos pa where pa.projeto_id = p.id)
                        ) order by p.titulo), '[]'::jsonb)
                   from paineltcc_projetos p where p.periodo = per.slug)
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

-- Projeto: título, até max_alunos alunos do mesmo período (cada um em um só projeto)
-- e orientador opcional. A lista de alunos enviada substitui a anterior.
create or replace function public.paineltcc_projeto_salvar(p_token text, p_periodo text, p_id uuid,
                                                           p_titulo text, p_alunos uuid[], p_orientador uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_titulo text := paineltcc_texto(p_titulo); per record; v_id uuid; v_ocupado text;
        v_alunos uuid[] := coalesce((select array_agg(distinct x) from unnest(p_alunos) x where x is not null), '{}');
begin
  if paineltcc_usuario(p_token) is null then
    return jsonb_build_object('ok', false, 'sessao', false, 'erro', 'Sessão expirada. Entre de novo.');
  end if;
  select * into per from paineltcc_periodos where slug = p_periodo;
  if per.slug is null then
    return jsonb_build_object('ok', false, 'erro', 'Período não cadastrado.');
  end if;
  if v_titulo is null or char_length(v_titulo) > 300 then
    return jsonb_build_object('ok', false, 'erro', 'Informe o título do projeto (até 300 caracteres).');
  end if;
  if cardinality(v_alunos) > per.max_alunos then
    return jsonb_build_object('ok', false, 'erro', 'Um projeto tem no máximo ' || per.max_alunos || ' alunos.');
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
    return jsonb_build_object('ok', false, 'erro', v_ocupado || ' já está em outro projeto.');
  end if;

  if p_id is null then
    insert into paineltcc_projetos (periodo, titulo, orientador_id)
    values (per.slug, v_titulo, p_orientador) returning id into v_id;
  else
    update paineltcc_projetos
       set titulo = v_titulo, orientador_id = p_orientador, atualizado_em = now()
     where id = p_id and periodo = per.slug returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erro', 'Projeto não encontrado.');
    end if;
    delete from paineltcc_projeto_alunos where projeto_id = v_id and aluno_id <> all(v_alunos);
  end if;

  insert into paineltcc_projeto_alunos (projeto_id, aluno_id)
  select v_id, x from unnest(v_alunos) x
  on conflict (projeto_id, aluno_id) do nothing;

  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then
  -- Dois cadastros simultâneos do mesmo aluno: a constraint decide.
  return jsonb_build_object('ok', false, 'erro', 'Um dos alunos acabou de entrar em outro projeto. Atualize a página.');
end $$;

-- Exclusão definitiva. Aluno sai do projeto em que estava; projeto fica sem o
-- orientador excluído; excluir projeto solta os alunos.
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
  else return jsonb_build_object('ok', false, 'erro', 'Tipo inválido.');
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'erro', 'Cadastro não encontrado.');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- grants

revoke all on function public.paineltcc_hash(text, text) from public, anon, authenticated;
revoke all on function public.paineltcc_novo_token() from public, anon, authenticated;
revoke all on function public.paineltcc_usuario(text) from public, anon, authenticated;
revoke all on function public.paineltcc_texto(text) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'paineltcc_login(text, text)',
    'paineltcc_sair(text)',
    'paineltcc_dados(text, text)',
    'paineltcc_pessoa_salvar(text, text, text, uuid, text, text)',
    'paineltcc_projeto_salvar(text, text, uuid, text, uuid[], uuid)',
    'paineltcc_remover(text, text, uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
