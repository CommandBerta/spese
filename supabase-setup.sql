-- =============================================================
--  LE MIE SPESE - configurazione database Supabase
--  Incolla tutto in Supabase > SQL Editor > New query > Run
--  Si può eseguire più volte senza problemi.
-- =============================================================

-- Aggiorna automaticamente la data di modifica di ogni riga
create or replace function public.spese_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end $$;

-- ---------- Movimenti (spese ed entrate) ----------
create table if not exists public.movimenti (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id           text not null,
  type         text not null default 'out' check (type in ('out','in')),
  amount       integer not null check (amount > 0),   -- in centesimi
  date         date not null,
  category     text not null default '',
  method       text not null default '',
  note         text not null default '',
  merchant     text not null default '',
  card         text not null default '',
  recurring_id text not null default '',
  deleted      boolean not null default false,
  updated_at   timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists movimenti_sync_idx on public.movimenti (user_id, updated_at);

-- ---------- Ricorrenze mensili ----------
create table if not exists public.ricorrenze (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  type        text not null default 'out' check (type in ('out','in')),
  amount      integer not null check (amount > 0),
  category    text not null default '',
  method      text not null default '',
  note        text not null default '',
  day         integer not null check (day between 1 and 31),
  start_month text not null,
  end_month   text not null default '',
  paused      boolean not null default false,
  deleted     boolean not null default false,
  updated_at  timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists ricorrenze_sync_idx on public.ricorrenze (user_id, updated_at);

-- ---------- Impostazioni (categorie, budget, ecc.) ----------
create table if not exists public.impostazioni (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default clock_timestamp()
);

-- Trigger data di modifica
drop trigger if exists movimenti_updated_at on public.movimenti;
create trigger movimenti_updated_at before insert or update on public.movimenti
  for each row execute function public.spese_set_updated_at();
drop trigger if exists ricorrenze_updated_at on public.ricorrenze;
create trigger ricorrenze_updated_at before insert or update on public.ricorrenze
  for each row execute function public.spese_set_updated_at();
drop trigger if exists impostazioni_updated_at on public.impostazioni;
create trigger impostazioni_updated_at before insert or update on public.impostazioni
  for each row execute function public.spese_set_updated_at();

-- ---------- Sicurezza: ognuno vede e modifica SOLO i propri dati ----------
alter table public.movimenti    enable row level security;
alter table public.ricorrenze   enable row level security;
alter table public.impostazioni enable row level security;

revoke all on public.movimenti, public.ricorrenze, public.impostazioni from anon;
grant select, insert, update, delete on public.movimenti, public.ricorrenze, public.impostazioni to authenticated;

drop policy if exists "movimenti_propri" on public.movimenti;
create policy "movimenti_propri" on public.movimenti for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "ricorrenze_proprie" on public.ricorrenze;
create policy "ricorrenze_proprie" on public.ricorrenze for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "impostazioni_proprie" on public.impostazioni;
create policy "impostazioni_proprie" on public.impostazioni for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
