-- NEXORA progressive learning: per-category course completion.
-- Additive only; existing questions, players and scores are preserved.
begin;
alter table public.solo_answers add column if not exists run_id uuid references public.nexora_solo_runs(id) on delete cascade;
create index if not exists solo_answers_run_id_idx on public.solo_answers(run_id);
create table if not exists public.nexora_learning_progress (
  player_id uuid not null references public.players(id) on delete cascade,
  difficulty text not null check (difficulty in ('easy','medium','hard','expert')),
  category_slug text not null,
  best_correct integer not null default 0 check (best_correct between 0 and 10),
  attempts integer not null default 0 check (attempts >= 0),
  passed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (player_id,difficulty,category_slug)
);
alter table public.nexora_learning_progress enable row level security;
revoke all on public.nexora_learning_progress from public, anon, authenticated;
grant all on public.nexora_learning_progress to service_role;
-- The answer RPC is updated separately in the main schema migration before deployment.
commit;
