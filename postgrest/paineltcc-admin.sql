-- Conta de acesso ao Painel de TCCs. Rodar DEPOIS de postgrest/paineltcc.sql.
--
-- A senha entra pela linha de comando e não fica em arquivo (o repositório é público):
--   psql ... -v ON_ERROR_STOP=1 -v usuario=admin -v senha='<senha>' -f postgrest/paineltcc-admin.sql
--
-- Reexecutar troca a senha, zera o bloqueio por tentativas e encerra as sessões abertas.

\if :{?usuario}
\else
  \set usuario admin
\endif
\if :{?senha}
\else
  \echo 'Faltou a senha: acrescente -v senha=... ao psql.'
  \quit
\endif

with nova as (
  select lower(:'usuario') as usuario, public.paineltcc_novo_token() as salt, :'senha'::text as senha
)
insert into public.paineltcc_admin (usuario, salt, senha_hash)
select usuario, salt, public.paineltcc_hash(salt, senha) from nova
on conflict (usuario) do update
   set salt = excluded.salt, senha_hash = excluded.senha_hash, falhas = 0, bloqueado_ate = null;

delete from public.paineltcc_sessoes where usuario = lower(:'usuario');

select usuario, criado_em from public.paineltcc_admin;
