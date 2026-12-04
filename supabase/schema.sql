-- Corre Certo — tabelas, regras de acesso (RLS) e "o mais recente ganha"
-- Cole tudo no Supabase: SQL Editor → New query → Run.
-- Pode rodar de novo sem medo: só cria o que ainda não existe e recria as políticas.

-- ============ Tabelas ============

create table if not exists public.dias (
  id            bigint generated always as identity primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data          date not null,
  ganho         numeric(10,2),
  horas         numeric(5,2),
  entregas      integer,
  gas           numeric(10,2),
  comida        numeric(10,2),
  outros        numeric(10,2),
  atualizado_em timestamptz not null default now(),
  unique (user_id, data)
);

create table if not exists public.config (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  meta          numeric(10,2) not null default 3000,
  folgas        integer not null default 5,
  ferias        integer not null default 0,
  fixos         jsonb not null default '[]'::jsonb,
  lembrete      boolean not null default false,
  pagos         jsonb not null default '{}'::jsonb,  -- { "2026-12": { "<id da conta>": "2026-12-08" } }
  nome          text,                                 -- nome de quem lança (boas-vindas); null = config antiga
  boas_vindas_em timestamptz,                          -- quando terminou a configuração inicial
  tanque        numeric(10,2),                         -- custos do corre previstos (null = padrão do app)
  tanques_semana numeric(5,2),
  margem_comida numeric(10,2),
  ultimo_fechamento text,
  reserva_mov   jsonb not null default '[]'::jsonb,     -- reserva acumulada: [{ data, valor, tipo: entrada|saida, motivo }]
  reserva_meta  numeric(10,2),                          -- meta da reserva (null = 3× as contas fixas)                              -- último mês com a tela de fechamento vista ('AAAA-MM')
  atualizado_em timestamptz not null default now()
);
-- Pra quem já tinha criado a tabela antes das contas com vencimento:
alter table public.config add column if not exists pagos jsonb not null default '{}'::jsonb;
alter table public.config add column if not exists nome text;
alter table public.config add column if not exists boas_vindas_em timestamptz;
alter table public.config add column if not exists tanque numeric(10,2);
alter table public.config add column if not exists tanques_semana numeric(5,2);
alter table public.config add column if not exists margem_comida numeric(10,2);
alter table public.config add column if not exists ultimo_fechamento text;
alter table public.config add column if not exists reserva_mov jsonb not null default '[]'::jsonb;
alter table public.config add column if not exists reserva_meta numeric(10,2);

-- Quem pode ver os dados de quem: o leitor_id vê (só lê) os dados do dono_id
create table if not exists public.acesso (
  dono_id   uuid not null references auth.users (id) on delete cascade,
  leitor_id uuid not null references auth.users (id) on delete cascade,
  primary key (dono_id, leitor_id),
  check (dono_id <> leitor_id)
);
create index if not exists acesso_leitor_idx on public.acesso (leitor_id);

-- ============ Conflito: ganha o atualizado_em mais recente ============
-- Se chegar uma alteração mais velha do que a que já está salva
-- (ex.: celular que ficou offline e sincronizou depois), ela é ignorada.

create or replace function public.mais_recente_ganha()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.atualizado_em < old.atualizado_em then
    return null;  -- mantém o registro que já estava
  end if;
  return new;
end;
$$;

drop trigger if exists dias_mais_recente_ganha on public.dias;
create trigger dias_mais_recente_ganha
  before update on public.dias
  for each row execute function public.mais_recente_ganha();

drop trigger if exists config_mais_recente_ganha on public.config;
create trigger config_mais_recente_ganha
  before update on public.config
  for each row execute function public.mais_recente_ganha();

-- ============ Permissões ============

grant select, insert, update, delete on public.dias, public.config to authenticated;
grant select, insert, delete on public.acesso to authenticated;
revoke all on public.dias, public.config, public.acesso from anon;

alter table public.dias   enable row level security;
alter table public.config enable row level security;
alter table public.acesso enable row level security;

-- dias: o dono lê e escreve; quem está em acesso como leitor só lê
drop policy if exists "dias: dono e leitores leem" on public.dias;
create policy "dias: dono e leitores leem" on public.dias
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.acesso a
               where a.dono_id = dias.user_id and a.leitor_id = (select auth.uid()))
  );

drop policy if exists "dias: dono insere" on public.dias;
create policy "dias: dono insere" on public.dias
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "dias: dono altera" on public.dias;
create policy "dias: dono altera" on public.dias
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "dias: dono apaga" on public.dias;
create policy "dias: dono apaga" on public.dias
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- config: mesma regra
drop policy if exists "config: dono e leitores leem" on public.config;
create policy "config: dono e leitores leem" on public.config
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.acesso a
               where a.dono_id = config.user_id and a.leitor_id = (select auth.uid()))
  );

drop policy if exists "config: dono insere" on public.config;
create policy "config: dono insere" on public.config
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "config: dono altera" on public.config;
create policy "config: dono altera" on public.config
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "config: dono apaga" on public.config;
create policy "config: dono apaga" on public.config
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- acesso: dono e leitor veem a linha; só o dono dá ou tira acesso
drop policy if exists "acesso: dono e leitor veem" on public.acesso;
create policy "acesso: dono e leitor veem" on public.acesso
  for select to authenticated
  using (dono_id = (select auth.uid()) or leitor_id = (select auth.uid()));

drop policy if exists "acesso: dono concede" on public.acesso;
create policy "acesso: dono concede" on public.acesso
  for insert to authenticated
  with check (dono_id = (select auth.uid()));

drop policy if exists "acesso: dono revoga" on public.acesso;
create policy "acesso: dono revoga" on public.acesso
  for delete to authenticated
  using (dono_id = (select auth.uid()));

-- ============ Lembrete (Web Push) ============
-- Uma linha por celular inscrito. O endpoint sai da própria inscrição.

create table if not exists public.push_subs (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subscription jsonb not null,
  endpoint     text generated always as (subscription ->> 'endpoint') stored,
  criado_em    timestamptz not null default now(),
  unique (user_id, endpoint)
);

grant select, insert, update, delete on public.push_subs to authenticated;
-- A Edge Function (chave de serviço) lê e limpa as inscrições e lê as contas.
-- Em projeto criado sem "Grant API access to new tables automatically", isso não vem sozinho.
grant select, insert, update, delete on public.dias, public.config, public.acesso, public.push_subs to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke all on public.push_subs from anon;
alter table public.push_subs enable row level security;

-- Cada um só mexe nas próprias inscrições (a Edge Function usa a chave de serviço e lê todas)
drop policy if exists "push_subs: dono gerencia" on public.push_subs;
create policy "push_subs: dono gerencia" on public.push_subs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ============ Recados (quem acompanha → dono) ============
-- O leitor deixa um recado (até 140 letras); aparece no topo da aba Hoje do dono até ele tocar em "Vi".
create table if not exists public.recados (
  id        bigint generated always as identity primary key,
  dono_id   uuid not null references auth.users (id) on delete cascade,
  leitor_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  texto     text not null check (char_length(btrim(texto)) between 1 and 140),
  criado_em timestamptz not null default now(),
  visto_em  timestamptz
);
create index if not exists recados_dono_idx on public.recados (dono_id, criado_em desc);

-- Permissões por coluna: o leitor só escolhe dono e texto; o dono só muda visto_em
revoke all on public.recados from anon, authenticated;
grant select on public.recados to authenticated;
grant insert (dono_id, leitor_id, texto) on public.recados to authenticated;
grant update (visto_em) on public.recados to authenticated;
grant select, insert, update, delete on public.recados to service_role;
alter table public.recados enable row level security;

drop policy if exists "recados: leitor cria" on public.recados;
create policy "recados: leitor cria" on public.recados
  for insert to authenticated
  with check (
    leitor_id = (select auth.uid())
    and exists (select 1 from public.acesso a where a.dono_id = recados.dono_id and a.leitor_id = (select auth.uid()))
  );
drop policy if exists "recados: leitor e dono leem" on public.recados;
create policy "recados: leitor e dono leem" on public.recados
  for select to authenticated
  using (leitor_id = (select auth.uid()) or dono_id = (select auth.uid()));
drop policy if exists "recados: dono marca visto" on public.recados;
create policy "recados: dono marca visto" on public.recados
  for update to authenticated
  using (dono_id = (select auth.uid()))
  with check (dono_id = (select auth.uid()));
-- O aviso no celular do dono (push) é ligado em supabase/cron-lembrete.sql (precisa do endereço da função).
