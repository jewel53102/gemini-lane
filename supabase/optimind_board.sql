-- OptiMind sprint board: shared progress (statuses, checkmarks, recommendation status)
-- Run once in the Supabase SQL editor. Safe to run again.

create table if not exists public.optimind_board_state (
  store       text not null check (store in ('status', 'checks', 'recs')),
  key         text not null,
  value       text not null,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (store, key)
);

create table if not exists public.optimind_board_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_name  text,
  store      text,
  key        text,
  value      text,
  action     text
);

-- Only the website's server (service role) may read or write these tables.
alter table public.optimind_board_state enable row level security;
alter table public.optimind_board_log enable row level security;
revoke all on public.optimind_board_state from anon, authenticated;
revoke all on public.optimind_board_log from anon, authenticated;

-- Newer Supabase projects don't grant new tables to the server role automatically.
grant select, insert, update, delete on public.optimind_board_state to service_role;
grant select, insert, update, delete on public.optimind_board_log to service_role;
grant usage, select on sequence public.optimind_board_log_id_seq to service_role;
