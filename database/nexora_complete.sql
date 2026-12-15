-- NEXORA v2 — additive migration for the existing Quiz Arena database.
-- Keeps the current players, credentials, 192 questions, translations and cosmetics.
-- Run only after reviewing this file. No tables or user data are dropped.

begin;

alter table public.players
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;
create unique index if not exists players_auth_user_id_uq
  on public.players(auth_user_id) where auth_user_id is not null;

alter table public.games
  add column if not exists language text not null default 'fr',
  add column if not exists difficulty text not null default 'medium',
  add column if not exists category text,
  add column if not exists max_players integer not null default 5;
alter table public.games
  drop constraint if exists games_language_check;
alter table public.games
  add constraint games_language_check check (language in ('fr','en','es'));
alter table public.games
  drop constraint if exists games_difficulty_check;
alter table public.games
  add constraint games_difficulty_check check (difficulty in ('easy','medium','hard','expert'));
alter table public.games
  drop constraint if exists games_max_players_check;
alter table public.games
  add constraint games_max_players_check check (max_players between 2 and 5);

create table if not exists public.nexora_solo_runs (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  language text not null check (language in ('fr','en','es')),
  difficulty text not null check (difficulty in ('easy','medium','hard','expert')),
  category text,
  question_ids bigint[] not null,
  current_question integer not null default 0,
  points integer not null default 0,
  status text not null default 'playing' check (status in ('playing','finished')),
  question_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists nexora_solo_runs_player_created_idx
  on public.nexora_solo_runs(player_id, created_at desc);

create or replace function public.nexora_record_solo_answer(
  p_run_id uuid, p_player_id uuid, p_question_id bigint, p_answer_index integer
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_run public.nexora_solo_runs%rowtype;
  v_q public.questions%rowtype;
  v_translation public.question_translations%rowtype;
  v_elapsed double precision;
  v_correct boolean;
  v_timed_out boolean;
  v_points integer;
  v_total bigint;
  v_event uuid := gen_random_uuid();
  v_finished boolean;
begin
  select * into v_run from public.nexora_solo_runs
  where id=p_run_id and player_id=p_player_id
  for update;
  if not found or v_run.status <> 'playing' then
    raise exception 'Session solo introuvable ou terminée.';
  end if;
  if v_run.current_question < 0 or v_run.current_question >= cardinality(v_run.question_ids)
     or v_run.question_ids[v_run.current_question+1] <> p_question_id then
    raise exception 'Cette question ne correspond pas à la question active.';
  end if;
  if p_answer_index not between -1 and 3 then
    raise exception 'Réponse invalide.';
  end if;

  select * into v_q from public.questions where id=p_question_id;
  if not found then raise exception 'Question introuvable.'; end if;
  select * into v_translation from public.question_translations
  where question_id=p_question_id and language=v_run.language limit 1;

  v_elapsed := greatest(0,extract(epoch from(clock_timestamp()-v_run.question_started_at)));
  v_timed_out := v_elapsed >= 15 or p_answer_index = -1;
  v_correct := not v_timed_out and p_answer_index=v_q.correct_index;
  v_points := public.nexora_points(v_correct,least(v_elapsed,15));

  insert into public.solo_answers(event_id,player_id,question_id,answer_index,is_correct,points,elapsed_seconds)
  values(v_event,p_player_id,p_question_id::text,
    case when v_timed_out then -1 else p_answer_index end,v_correct,v_points,least(v_elapsed,15));

  update public.players
  set total_score=greatest(total_score,total_points)+v_points,
      total_points=greatest(total_score,total_points)+v_points
  where id=p_player_id
  returning greatest(total_score,total_points) into v_total;

  v_finished := v_run.current_question+1 >= cardinality(v_run.question_ids);
  update public.nexora_solo_runs
  set points=points+v_points,
      current_question=current_question+1,
      question_started_at=clock_timestamp(),
      status=case when v_finished then 'finished' else 'playing' end,
      finished_at=case when v_finished then clock_timestamp() else null end
  where id=p_run_id;

  return jsonb_build_object(
    'is_correct',v_correct,
    'timed_out',v_timed_out,
    'correct_index',v_q.correct_index,
    'explanation',coalesce(v_translation.explanation,v_q.explanation,''),
    'points_awarded',v_points,
    'total_points',v_total,
    'finished',v_finished
  );
end;
$$;

create or replace function public.nexora_record_game_answer(
  p_game_id uuid, p_player_id uuid, p_answer_index integer
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_game public.games%rowtype;
  v_question_id bigint;
  v_q public.questions%rowtype;
  v_translation public.question_translations%rowtype;
  v_elapsed double precision;
  v_correct boolean;
  v_timed_out boolean;
  v_points integer;
  v_total bigint;
  v_players integer;
  v_answers integer;
begin
  select * into v_game from public.games where id=p_game_id for update;
  if not found or v_game.status <> 'playing' then
    raise exception 'La partie n’est pas en cours.';
  end if;
  if not exists(select 1 from public.game_players where game_id=p_game_id and player_id=p_player_id) then
    raise exception 'Joueur non inscrit dans cette salle.';
  end if;
  if p_answer_index not between -1 and 3 then raise exception 'Réponse invalide.'; end if;

  v_question_id := (v_game.question_ids->>v_game.current_question)::bigint;
  if v_question_id is null then raise exception 'Question active introuvable.'; end if;
  if exists(select 1 from public.game_answers
    where game_id=p_game_id and player_id=p_player_id and question_id=v_question_id) then
    return jsonb_build_object('already_answered',true,'points_awarded',0);
  end if;

  select * into v_q from public.questions where id=v_question_id;
  if not found then raise exception 'Question introuvable.'; end if;
  select * into v_translation from public.question_translations
  where question_id=v_question_id and language=v_game.language limit 1;

  v_elapsed := greatest(0,extract(epoch from(clock_timestamp()-coalesce(v_game.question_started_at,clock_timestamp()))));
  v_timed_out := v_elapsed >= 15 or p_answer_index = -1;
  v_correct := not v_timed_out and p_answer_index=v_q.correct_index;
  v_points := public.nexora_points(v_correct,least(v_elapsed,15));

  insert into public.game_answers(
    game_id,player_id,question_id,question_index,answer_index,is_correct,points,elapsed_seconds
  ) values (
    p_game_id,p_player_id,v_question_id,v_game.current_question,
    case when v_timed_out then -1 else p_answer_index end,
    v_correct,v_points,least(v_elapsed,15)
  );

  update public.game_players set score=coalesce(score,0)+v_points
  where game_id=p_game_id and player_id=p_player_id;
  update public.players
  set total_score=greatest(total_score,total_points)+v_points,
      total_points=greatest(total_score,total_points)+v_points
  where id=p_player_id
  returning greatest(total_score,total_points) into v_total;

  select count(*) into v_players from public.game_players where game_id=p_game_id;
  select count(*) into v_answers from public.game_answers
  where game_id=p_game_id and question_index=v_game.current_question;

  if v_players>0 and v_answers>=v_players then
    if v_game.current_question+1>=jsonb_array_length(v_game.question_ids) then
      update public.games set status='finished' where id=p_game_id;
    else
      update public.games set current_question=current_question+1,
        question_started_at=clock_timestamp()
      where id=p_game_id and current_question=v_game.current_question;
    end if;
  end if;

  return jsonb_build_object(
    'already_answered',false,'is_correct',v_correct,'timed_out',v_timed_out,
    'points_awarded',v_points,'total_points',v_total,
    'answered_players',v_answers,'total_players',v_players,
    'explanation',coalesce(v_translation.explanation,v_q.explanation,'')
  );
exception when unique_violation then
  return jsonb_build_object('already_answered',true,'points_awarded',0);
end;
$$;

alter table public.nexora_solo_runs enable row level security;
revoke all on public.nexora_solo_runs from public, anon, authenticated;
grant all on public.nexora_solo_runs to service_role;

-- The web client must use the Edge Functions. These old RPCs accept caller-supplied player IDs;
-- leaving them executable by anon/authenticated would allow account impersonation.
revoke execute on function public.nexora_login(text,text) from public, anon, authenticated;
revoke execute on function public.nexora_start_game(uuid,uuid,jsonb) from public, anon, authenticated;
revoke execute on function public.nexora_submit_answer(uuid,uuid,bigint,integer) from public, anon, authenticated;
revoke execute on function public.nexora_submit_answer(uuid,uuid,integer,integer) from public, anon, authenticated;
revoke execute on function public.nexora_submit_multi(uuid,uuid,text,integer,double precision) from public, anon, authenticated;
revoke execute on function public.nexora_submit_solo(uuid,uuid,text,integer,double precision) from public, anon, authenticated;
revoke execute on function public.nexora_tick_game(uuid) from public, anon, authenticated;

grant execute on function public.nexora_login(text,text) to service_role;
grant execute on function public.nexora_start_game(uuid,uuid,jsonb) to service_role;
grant execute on function public.nexora_submit_answer(uuid,uuid,bigint,integer) to service_role;
grant execute on function public.nexora_submit_answer(uuid,uuid,integer,integer) to service_role;
grant execute on function public.nexora_submit_multi(uuid,uuid,text,integer,double precision) to service_role;
grant execute on function public.nexora_submit_solo(uuid,uuid,text,integer,double precision) to service_role;
grant execute on function public.nexora_tick_game(uuid) to service_role;
grant execute on function public.nexora_record_solo_answer(uuid,uuid,bigint,integer) to service_role;
grant execute on function public.nexora_record_game_answer(uuid,uuid,integer) to service_role;
revoke execute on function public.nexora_record_solo_answer(uuid,uuid,bigint,integer) from public, anon, authenticated;
revoke execute on function public.nexora_record_game_answer(uuid,uuid,integer) from public, anon, authenticated;
alter function public.nexora_points(boolean,double precision) set search_path = public, extensions;

-- Remove direct browser access to player credentials, answer keys and match mutations.
revoke all on public.players, public.nexora_credentials, public.games, public.game_players,
  public.game_answers, public.solo_answers, public.nexora_solo_answers,
  public.questions, public.question_translations, public.question_categories,
  public.player_profiles, public.nexora_cosmetics, public.nexora_character_skins,
  public.player_inventory, public.player_loadouts, public.battle_pass_seasons,
  public.battle_pass_rewards, public.player_progress, public.nexora_profiles,
  public.nexora_rooms, public.nexora_room_players, public.nexora_mission_claims
from public, anon, authenticated;

grant all on public.players, public.nexora_credentials, public.games, public.game_players,
  public.game_answers, public.solo_answers, public.nexora_solo_answers,
  public.questions, public.question_translations, public.question_categories,
  public.player_profiles, public.nexora_cosmetics, public.nexora_character_skins,
  public.player_inventory, public.player_loadouts, public.battle_pass_seasons,
  public.battle_pass_rewards, public.player_progress, public.nexora_profiles,
  public.nexora_rooms, public.nexora_room_players, public.nexora_mission_claims
to service_role;

commit;
