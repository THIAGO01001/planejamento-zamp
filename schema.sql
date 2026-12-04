-- =====================================================================
-- ZAMP — Planejamento de Lojas · Esquema completo do Supabase
-- Cole este arquivo inteiro em: Supabase > SQL Editor > New query > Run
-- Pode ser executado mais de uma vez (idempotente).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1) USUÁRIOS (perfil de cada conta do Supabase Auth)
--    O primeiro usuário cadastrado vira Administrador; os demais entram
--    como Consulta (somente leitura) até um administrador mudar o perfil.
-- ---------------------------------------------------------------------
create table if not exists public.usuarios (
  id        uuid primary key references auth.users(id) on delete cascade,
  email     text,
  nome      text,
  perfil    text not null default 'Consulta',
  ativo     boolean not null default true,
  prefs     jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);

create or replace function public.pode_editar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios u
                 where u.id = auth.uid() and u.ativo and u.perfil <> 'Consulta');
$$;

create or replace function public.e_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios u
                 where u.id = auth.uid() and u.ativo and u.perfil = 'Administrador');
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuarios (id, email, nome, perfil)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
          case when exists (select 1 from public.usuarios) then 'Consulta' else 'Administrador' end)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.atualizar_meu_perfil(p_nome text, p_prefs jsonb) returns void
language sql security definer set search_path = public as $$
  update public.usuarios
     set nome = coalesce(nullif(p_nome, ''), nome), prefs = coalesce(p_prefs, prefs)
   where id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- 2) LOJAS (Base de Lojas: BKN, CNPJ, IE, início de obra, inauguração, marcos do PMO)
-- ---------------------------------------------------------------------
create table if not exists public.lojas (
  id            text primary key,
  dados         jsonb not null default '{}'::jsonb,
  bkn           text generated always as (dados->>'bkn') stored,
  nome          text generated always as (dados->>'nome') stored,
  marca         text generated always as (dados->>'marca') stored,
  cnpj          text generated always as (dados->>'cnpj') stored,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);

-- ---------------------------------------------------------------------
-- 3) PENDÊNCIAS (linhas do Controle Geral: categoria, ação, analista, empresa, pedido, NF, valor, obra, logística)
-- ---------------------------------------------------------------------
create table if not exists public.pendencias (
  id            text primary key,
  loja_id       text not null,
  n             integer not null default 0,
  dados         jsonb not null default '{}'::jsonb,
  loja          text generated always as (dados->>'loja') stored,
  categoria     text generated always as (dados->>'cat') stored,
  analista      text generated always as (dados->>'anal') stored,
  fornecedor    text generated always as (dados->>'emp') stored,
  valor         numeric generated always as (
                  case when dados->>'valor' ~ '^-?[0-9]+(\.[0-9]+)?$' then (dados->>'valor')::numeric end
                ) stored,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
create index if not exists pendencias_loja_idx on public.pendencias (loja_id);
create index if not exists pendencias_n_idx    on public.pendencias (n);

-- ---------------------------------------------------------------------
-- 4) COCA-COLA (uma linha por loja do controle Coca-Cola) e 5) CHECKLISTS (etapas/documentos por loja)
-- ---------------------------------------------------------------------
create table if not exists public.coca_cola (
  id            text primary key,
  dados         jsonb not null default '{}'::jsonb,
  bkn           text generated always as (dados->>'bkn') stored,
  nome          text generated always as (dados->>'nome') stored,
  marca         text generated always as (dados->>'marca') stored,
  bottler       text generated always as (dados->>'bot') stored,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);

create table if not exists public.checklists (
  id            text primary key,                         -- '<coca_id>:<etapa>'
  coca_id       text not null references public.coca_cola(id) on delete cascade,
  chave         text not null,
  dados         jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  atualizado_por text
);
create index if not exists checklists_coca_idx on public.checklists (coca_id);

-- ---------------------------------------------------------------------
-- 6) STATUS (listas suspensas parametrizadas: status, analistas, fornecedores, categorias…)
--    ativo = false suspende a opção sem apagá-la (reative editando a coluna "ativo").
-- ---------------------------------------------------------------------
create table if not exists public.status (
  lista text not null,
  valor text not null,
  ordem integer not null default 0,
  ativo boolean not null default true,
  primary key (lista, valor)
);

-- configurações gerais (templates por bandeira, colunas extras, ordem das colunas, parâmetros do Coca-Cola)
create table if not exists public.config (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 7) HISTÓRICO (auditoria de todas as alterações)
-- ---------------------------------------------------------------------
create table if not exists public.historico (
  id        bigint generated always as identity primary key,
  ts        timestamptz not null default now(),
  modulo    text not null default 'geral',               -- geral | coca
  usuario   text,
  loja      text,
  categoria text,
  campo     text,
  antes     text,
  depois    text
);
create index if not exists historico_ts_idx on public.historico (ts desc);

-- ---------------------------------------------------------------------
-- Atualiza "atualizado_em" automaticamente
-- ---------------------------------------------------------------------
create or replace function public.tg_atualizado() returns trigger language plpgsql as $$
begin new.atualizado_em := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['lojas','pendencias','coca_cola','checklists','config'] loop
    execute format('drop trigger if exists tg_atualizado on public.%I', t);
    execute format('create trigger tg_atualizado before update on public.%I for each row execute function public.tg_atualizado()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Funções usadas pelo sistema (edição por campo, sem sobrescrever o que outra pessoa mudou)
-- ---------------------------------------------------------------------
create or replace function public.patch_dados(p_tabela text, p jsonb, p_user text default null) returns void
language plpgsql security invoker set search_path = public as $$
declare e jsonb;
begin
  if p_tabela not in ('pendencias', 'coca_cola', 'lojas') then
    raise exception 'tabela inválida: %', p_tabela;
  end if;
  for e in select * from jsonb_array_elements(p) loop
    if p_tabela = 'pendencias' then
      update public.pendencias
         set dados = dados || (e->'patch'),
             loja_id = coalesce(e->'patch'->>'st', loja_id),
             n = coalesce((e->'patch'->>'n')::int, n),
             atualizado_por = p_user
       where id = e->>'id';
    elsif p_tabela = 'coca_cola' then
      update public.coca_cola set dados = dados || (e->'patch'), atualizado_por = p_user where id = e->>'id';
    else
      update public.lojas set dados = dados || (e->'patch'), atualizado_por = p_user where id = e->>'id';
    end if;
  end loop;
end $$;

create or replace function public.replace_lista(p_lista text, p_valores jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  delete from public.status
   where lista = p_lista and ativo
     and valor not in (select jsonb_array_elements_text(p_valores));
  insert into public.status (lista, valor, ordem, ativo)
  select p_lista, v, (min(o) - 1)::int, true
    from jsonb_array_elements_text(p_valores) with ordinality as t(v, o)
   group by v
  on conflict (lista, valor) do update set ordem = excluded.ordem, ativo = true;
end $$;

-- ---------------------------------------------------------------------
-- Tempo real: publica as tabelas no canal do Supabase Realtime
-- ---------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['lojas','pendencias','coca_cola','checklists','status','config','historico'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Anexos de NF (Storage privado; o sistema gera links temporários)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('anexos', 'anexos', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

-- ---------------------------------------------------------------------
-- SEGURANÇA (RLS) — dois modos, troque quando quiser:
--   select public.set_modo_acesso('aberto');        -- qualquer pessoa com o link lê e edita (sem login)
--   select public.set_modo_acesso('autenticado');   -- só logados; edita quem não é "Consulta"
-- ---------------------------------------------------------------------
create or replace function public.set_modo_acesso(modo text) returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if modo not in ('aberto', 'autenticado') then raise exception 'use aberto ou autenticado'; end if;

  foreach t in array array['lojas','pendencias','coca_cola','checklists','status','config','historico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists zamp_aberto  on public.%I', t);
    execute format('drop policy if exists zamp_leitura on public.%I', t);
    execute format('drop policy if exists zamp_escrita on public.%I', t);
    if modo = 'aberto' then
      execute format('create policy zamp_aberto on public.%I for all to anon, authenticated using (true) with check (true)', t);
    else
      execute format('create policy zamp_leitura on public.%I for select to authenticated using (true)', t);
      execute format('create policy zamp_escrita on public.%I for all to authenticated using (public.pode_editar()) with check (public.pode_editar())', t);
    end if;
  end loop;

  drop policy if exists zamp_anexos_aberto on storage.objects;
  drop policy if exists zamp_anexos_leitura on storage.objects;
  drop policy if exists zamp_anexos_escrita on storage.objects;
  if modo = 'aberto' then
    create policy zamp_anexos_aberto on storage.objects for all to anon, authenticated
      using (bucket_id = 'anexos') with check (bucket_id = 'anexos');
  else
    create policy zamp_anexos_leitura on storage.objects for select to authenticated
      using (bucket_id = 'anexos');
    create policy zamp_anexos_escrita on storage.objects for all to authenticated
      using (bucket_id = 'anexos' and public.pode_editar())
      with check (bucket_id = 'anexos' and public.pode_editar());
  end if;
end $$;

-- usuarios: todos os logados veem a lista; só administrador altera perfis
alter table public.usuarios enable row level security;
drop policy if exists usuarios_leitura on public.usuarios;
drop policy if exists usuarios_admin   on public.usuarios;
create policy usuarios_leitura on public.usuarios for select to authenticated using (true);
create policy usuarios_admin   on public.usuarios for all    to authenticated using (public.e_admin()) with check (public.e_admin());

-- Modo inicial: aberto (qualquer pessoa com o link). Para exigir login, rode:
--   select public.set_modo_acesso('autenticado');
select public.set_modo_acesso('aberto');
