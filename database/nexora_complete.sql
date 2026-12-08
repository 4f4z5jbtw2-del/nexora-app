-- NEXORA database bootstrap
-- Run once in Supabase SQL Editor. This script is designed for a fresh NEXORA schema.
-- It does not drop existing user data or tables.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  pseudo text not null unique,
  total_points integer not null default 0 check (total_points >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_fr text not null,
  name_es text not null,
  name_en text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id),
  language text not null check (language in ('fr','es','en')),
  difficulty text not null check (difficulty in ('easy','medium','hard','expert')),
  prompt text not null,
  options jsonb not null check (jsonb_typeof(options)='array' and jsonb_array_length(options)=4),
  correct_index integer not null check (correct_index between 0 and 3),
  explanation text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.solo_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  language text not null check (language in ('fr','es','en')),
  difficulty text not null check (difficulty in ('easy','medium','hard','expert')),
  category_id uuid references public.categories(id),
  status text not null default 'active' check (status in ('active','finished')),
  question_count integer not null default 0,
  correct_count integer not null default 0,
  points_awarded integer not null default 0,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.solo_session_questions (
  session_id uuid not null references public.solo_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  position integer not null,
  primary key(session_id, question_id),
  unique(session_id, position)
);

create table if not exists public.solo_answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.solo_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  selected_index integer not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  points_awarded integer not null default 0,
  answered_at timestamptz not null default now(),
  unique(session_id, question_id)
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references public.profiles(id),
  status text not null default 'waiting' check (status in ('waiting','running','finished')),
  language text not null check (language in ('fr','es','en')),
  difficulty text not null check (difficulty in ('easy','medium','hard','expert')),
  max_players integer not null default 5 check (max_players between 2 and 5),
  current_question_index integer not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists public.room_players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null default 0,
  joined_at timestamptz not null default now(),
  primary key(room_id,user_id)
);

create table if not exists public.room_questions (
  room_id uuid not null references public.rooms(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  position integer not null,
  primary key(room_id,question_id),
  unique(room_id,position)
);

create table if not exists public.room_answers (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  selected_index integer not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  points_awarded integer not null default 0,
  answered_at timestamptz not null default now(),
  unique(room_id,question_id,user_id)
);

create table if not exists public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null,
  source_id uuid,
  points integer not null,
  created_at timestamptz not null default now()
);

create or replace view public.leaderboard as
select pseudo,total_points from public.profiles order by total_points desc,pseudo asc;

create or replace function public.nexora_new_profile()
returns trigger language plpgsql security definer set search_path=public
as $$
declare v_pseudo text;
begin
  v_pseudo := coalesce(new.raw_user_meta_data->>'pseudo', split_part(new.email,'@',1));
  insert into public.profiles(id,pseudo) values(new.id,v_pseudo)
  on conflict(id) do nothing;
  return new;
end; $$;

drop trigger if exists on_nexora_user_created on auth.users;
create trigger on_nexora_user_created after insert on auth.users
for each row execute procedure public.nexora_new_profile();

create or replace function public.start_solo_session(p_language text,p_difficulty text,p_category_slug text default null)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_session uuid; v_category uuid; v_count integer; v_questions jsonb;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  if p_language not in ('fr','es','en') or p_difficulty not in ('easy','medium','hard','expert') then raise exception 'Paramètres invalides.'; end if;
  if p_category_slug is not null then select id into v_category from public.categories where slug=p_category_slug and is_active; if v_category is null then raise exception 'Catégorie inconnue.'; end if; end if;
  insert into public.solo_sessions(user_id,language,difficulty,category_id) values(v_uid,p_language,p_difficulty,v_category) returning id into v_session;
  insert into public.solo_session_questions(session_id,question_id,position)
  select v_session,q.id,row_number() over(order by random())::integer
  from public.questions q
  where q.is_active and q.language=p_language and q.difficulty=p_difficulty and (v_category is null or q.category_id=v_category)
  order by random() limit 10;
  select count(*) into v_count from public.solo_session_questions where session_id=v_session;
  if v_count=0 then delete from public.solo_sessions where id=v_session; raise exception 'Aucune question disponible pour cette langue, catégorie et difficulté. Ajoute des questions dans la table questions.'; end if;
  update public.solo_sessions set question_count=v_count where id=v_session;
  select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'options',q.options,'position',sq.position) order by sq.position)
  into v_questions from public.solo_session_questions sq join public.questions q on q.id=sq.question_id where sq.session_id=v_session;
  return jsonb_build_object('session_id',v_session,'questions',v_questions,'total_questions',v_count);
end; $$;

create or replace function public.submit_solo_answer(p_session_id uuid,p_question_id uuid,p_selected_index integer)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_correct integer; v_explanation text; v_difficulty text; v_points integer:=0; v_is_correct boolean; v_total integer; v_finished boolean;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  if p_selected_index not between 0 and 3 then raise exception 'Réponse invalide.'; end if;
  select q.correct_index,q.explanation,s.difficulty into v_correct,v_explanation,v_difficulty
  from public.solo_sessions s join public.solo_session_questions sq on sq.session_id=s.id
  join public.questions q on q.id=sq.question_id
  where s.id=p_session_id and s.user_id=v_uid and s.status='active' and q.id=p_question_id;
  if not found then raise exception 'Question ou partie invalide.'; end if;
  v_is_correct := (p_selected_index=v_correct);
  if v_is_correct then v_points:=case v_difficulty when 'easy' then 100 when 'medium' then 150 when 'hard' then 200 else 300 end; end if;
  insert into public.solo_answers(session_id,question_id,user_id,selected_index,is_correct,points_awarded)
  values(p_session_id,p_question_id,v_uid,p_selected_index,v_is_correct,v_points);
  update public.solo_sessions set correct_count=correct_count+case when v_is_correct then 1 else 0 end,points_awarded=points_awarded+v_points
  where id=p_session_id;
  if v_points>0 then
    update public.profiles set total_points=total_points+v_points where id=v_uid returning total_points into v_total;
    insert into public.points_ledger(user_id,source,source_id,points) values(v_uid,'solo',p_session_id,v_points);
  else select total_points into v_total from public.profiles where id=v_uid; end if;
  select (count(*)=(select question_count from public.solo_sessions where id=p_session_id)) into v_finished from public.solo_answers where session_id=p_session_id;
  if v_finished then update public.solo_sessions set status='finished',finished_at=now() where id=p_session_id; end if;
  return jsonb_build_object('is_correct',v_is_correct,'correct_index',v_correct,'explanation',v_explanation,'points_awarded',v_points,'total_points',v_total,'finished',v_finished);
exception when unique_violation then raise exception 'Cette question a déjà été répondue.';
end; $$;

create or replace function public.create_room(p_language text,p_difficulty text,p_max_players integer default 5)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_code text;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  if p_language not in ('fr','es','en') or p_difficulty not in ('easy','medium','hard','expert') or p_max_players not between 2 and 5 then raise exception 'Paramètres invalides.'; end if;
  loop v_code:=upper(substr(encode(gen_random_bytes(5),'hex'),1,6)); exit when not exists(select 1 from public.rooms where code=v_code and status<>'finished'); end loop;
  insert into public.rooms(code,host_id,language,difficulty,max_players) values(v_code,v_uid,p_language,p_difficulty,p_max_players) returning * into v_room;
  insert into public.room_players(room_id,user_id) values(v_room.id,v_uid);
  return jsonb_build_object('id',v_room.id,'code',v_room.code,'host_id',v_room.host_id,'status',v_room.status);
end; $$;

create or replace function public.join_room(p_code text)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_count integer;
begin
  if v_uid is null then raise exception 'Connexion requise.'; end if;
  select * into v_room from public.rooms where code=upper(trim(p_code)) and status='waiting' for update;
  if not found then raise exception 'Salle introuvable ou déjà commencée.'; end if;
  select count(*) into v_count from public.room_players where room_id=v_room.id;
  if v_count>=v_room.max_players and not exists(select 1 from public.room_players where room_id=v_room.id and user_id=v_uid) then raise exception 'Cette salle est complète.'; end if;
  insert into public.room_players(room_id,user_id) values(v_room.id,v_uid) on conflict do nothing;
  return jsonb_build_object('id',v_room.id,'code',v_room.code,'host_id',v_room.host_id,'status',v_room.status);
end; $$;

create or replace function public.start_room(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_count integer;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id<>v_uid then raise exception 'Seul l’hôte peut lancer la partie.'; end if;
  if v_room.status<>'waiting' then raise exception 'La partie a déjà commencé.'; end if;
  insert into public.room_questions(room_id,question_id,position)
  select p_room_id,q.id,row_number() over(order by random())::integer
  from public.questions q where q.is_active and q.language=v_room.language and q.difficulty=v_room.difficulty
  order by random() limit 10;
  select count(*) into v_count from public.room_questions where room_id=p_room_id;
  if v_count=0 then raise exception 'Aucune question disponible pour ces critères.'; end if;
  update public.rooms set status='running',current_question_index=1,started_at=now() where id=p_room_id;
  return jsonb_build_object('status','running','question_count',v_count);
end; $$;

create or replace function public.get_room_state(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_players jsonb; v_question jsonb; v_count integer; v_answered boolean;
begin
  select * into v_room from public.rooms r where r.id=p_room_id and exists(select 1 from public.room_players rp where rp.room_id=r.id and rp.user_id=v_uid);
  if not found then raise exception 'Salle inaccessible.'; end if;
  select jsonb_agg(jsonb_build_object('user_id',rp.user_id,'pseudo',p.pseudo,'score',rp.score) order by rp.score desc,p.pseudo)
  into v_players from public.room_players rp join public.profiles p on p.id=rp.user_id where rp.room_id=p_room_id;
  select count(*) into v_count from public.room_questions where room_id=p_room_id;
  if v_room.status='running' then
    select jsonb_build_object('id',q.id,'prompt',q.prompt,'options',q.options,'position',rq.position)
    into v_question from public.room_questions rq join public.questions q on q.id=rq.question_id
    where rq.room_id=p_room_id and rq.position=v_room.current_question_index;
    select exists(select 1 from public.room_answers where room_id=p_room_id and question_id=(v_question->>'id')::uuid and user_id=v_uid) into v_answered;
  end if;
  return jsonb_build_object('id',v_room.id,'code',v_room.code,'host_id',v_room.host_id,'status',v_room.status,'question_index',v_room.current_question_index,'question_count',v_count,'players',coalesce(v_players,'[]'::jsonb),'current_question',v_question,'answered',coalesce(v_answered,false));
end; $$;

create or replace function public.submit_room_answer(p_room_id uuid,p_question_id uuid,p_selected_index integer)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_correct integer; v_points integer:=0; v_ok boolean;
begin
  if p_selected_index not between 0 and 3 then raise exception 'Réponse invalide.'; end if;
  select * into v_room from public.rooms where id=p_room_id and status='running';
  if not found or not exists(select 1 from public.room_players where room_id=p_room_id and user_id=v_uid) then raise exception 'Partie inaccessible.'; end if;
  if not exists(select 1 from public.room_questions where room_id=p_room_id and question_id=p_question_id and position=v_room.current_question_index) then raise exception 'Cette question n’est plus active.'; end if;
  select correct_index into v_correct from public.questions where id=p_question_id;
  v_ok:=p_selected_index=v_correct;
  if v_ok then v_points:=case v_room.difficulty when 'easy' then 100 when 'medium' then 150 when 'hard' then 200 else 300 end; end if;
  insert into public.room_answers(room_id,question_id,user_id,selected_index,is_correct,points_awarded)
  values(p_room_id,p_question_id,v_uid,p_selected_index,v_ok,v_points);
  update public.room_players set score=score+v_points where room_id=p_room_id and user_id=v_uid;
  if v_points>0 then
    update public.profiles set total_points=total_points+v_points where id=v_uid;
    insert into public.points_ledger(user_id,source,source_id,points) values(v_uid,'multiplayer',p_room_id,v_points);
  end if;
  return jsonb_build_object('is_correct',v_ok,'points_awarded',v_points);
exception when unique_violation then raise exception 'Tu as déjà répondu à cette question.';
end; $$;

create or replace function public.advance_room(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_uid uuid:=auth.uid(); v_room public.rooms; v_total integer;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id<>v_uid then raise exception 'Seul l’hôte peut avancer.'; end if;
  select count(*) into v_total from public.room_questions where room_id=p_room_id;
  if v_room.current_question_index>=v_total then
    update public.rooms set status='finished',finished_at=now() where id=p_room_id;
    return jsonb_build_object('status','finished');
  end if;
  update public.rooms set current_question_index=current_question_index+1 where id=p_room_id;
  return jsonb_build_object('status','running','question_index',v_room.current_question_index+1);
end; $$;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.questions enable row level security;
alter table public.solo_sessions enable row level security;
alter table public.solo_session_questions enable row level security;
alter table public.solo_answers enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_questions enable row level security;
alter table public.room_answers enable row level security;
alter table public.points_ledger enable row level security;

drop policy if exists "Profiles visible" on public.profiles;
create policy "Profiles visible" on public.profiles for select to authenticated using (true);
drop policy if exists "Own profile insert" on public.profiles;
create policy "Own profile insert" on public.profiles for insert to authenticated with check (id=auth.uid());
drop policy if exists "Categories readable" on public.categories;
create policy "Categories readable" on public.categories for select to authenticated using (is_active=true);
drop policy if exists "Questions readable" on public.questions;
create policy "Questions readable" on public.questions for select to authenticated using (is_active=true);
drop policy if exists "Own solo sessions" on public.solo_sessions;
create policy "Own solo sessions" on public.solo_sessions for select to authenticated using (user_id=auth.uid());
drop policy if exists "Own solo answers" on public.solo_answers;
create policy "Own solo answers" on public.solo_answers for select to authenticated using (user_id=auth.uid());
drop policy if exists "Room members can read rooms" on public.rooms;
create policy "Room members can read rooms" on public.rooms for select to authenticated using (exists(select 1 from public.room_players rp where rp.room_id=id and rp.user_id=auth.uid()));
drop policy if exists "Room members can read players" on public.room_players;
create policy "Room members can read players" on public.room_players for select to authenticated using (exists(select 1 from public.room_players mine where mine.room_id=room_id and mine.user_id=auth.uid()));
drop policy if exists "Room members can read room questions" on public.room_questions;
create policy "Room members can read room questions" on public.room_questions for select to authenticated using (exists(select 1 from public.room_players rp where rp.room_id=room_id and rp.user_id=auth.uid()));
drop policy if exists "Own room answers" on public.room_answers;
create policy "Own room answers" on public.room_answers for select to authenticated using (user_id=auth.uid());
drop policy if exists "Own points ledger" on public.points_ledger;
create policy "Own points ledger" on public.points_ledger for select to authenticated using (user_id=auth.uid());

grant usage on schema public to authenticated;
grant select on public.profiles,public.categories,public.questions,public.solo_sessions,public.solo_answers,public.rooms,public.room_players,public.room_questions,public.room_answers,public.points_ledger,public.leaderboard to authenticated;
grant execute on function public.start_solo_session(text,text,text) to authenticated;
grant execute on function public.submit_solo_answer(uuid,uuid,integer) to authenticated;
grant execute on function public.create_room(text,text,integer) to authenticated;
grant execute on function public.join_room(text) to authenticated;
grant execute on function public.start_room(uuid) to authenticated;
grant execute on function public.get_room_state(uuid) to authenticated;
grant execute on function public.submit_room_answer(uuid,uuid,integer) to authenticated;
grant execute on function public.advance_room(uuid) to authenticated;

insert into public.categories(slug,name_fr,name_es,name_en,sort_order) values
('general','Culture générale','Cultura general','General knowledge',1),
('science','Sciences','Ciencias','Science',2),
('history','Histoire','Historia','History',3),
('geography','Géographie','Geografía','Geography',4),
('sport','Sport','Deporte','Sports',5),
('technology','Technologie','Tecnología','Technology',6),
('arts','Arts et littérature','Arte y literatura','Arts and literature',7),
('games','Jeux vidéo','Videojuegos','Video games',8)
on conflict(slug) do update set name_fr=excluded.name_fr,name_es=excluded.name_es,name_en=excluded.name_en,sort_order=excluded.sort_order;

-- Starter questions: expand this bank progressively. Each question is stored separately by language and difficulty.
with c as (select id,slug from public.categories)
insert into public.questions(category_id,language,difficulty,prompt,options,correct_index,explanation)
select c.id,v.language,v.difficulty,v.prompt,v.options::jsonb,v.correct_index,v.explanation
from (values
('science','fr','easy','Quelle planète est surnommée la planète rouge ?','["Mars","Vénus","Jupiter","Mercure"]',0,'Mars paraît rouge à cause des oxydes de fer présents à sa surface.'),
('science','es','easy','¿Qué planeta es conocido como el planeta rojo?','["Marte","Venus","Júpiter","Mercurio"]',0,'Marte parece rojo por los óxidos de hierro de su superficie.'),
('science','en','easy','Which planet is known as the Red Planet?','["Mars","Venus","Jupiter","Mercury"]',0,'Mars looks red because of iron oxides on its surface.'),
('geography','fr','easy','Quelle est la capitale du Portugal ?','["Lisbonne","Porto","Madrid","Faro"]',0,'Lisbonne est la capitale du Portugal.'),
('geography','es','easy','¿Cuál es la capital de Portugal?','["Lisboa","Oporto","Madrid","Faro"]',0,'Lisboa es la capital de Portugal.'),
('geography','en','easy','What is the capital of Portugal?','["Lisbon","Porto","Madrid","Faro"]',0,'Lisbon is the capital of Portugal.'),
('history','fr','medium','En quelle année le mur de Berlin est-il tombé ?','["1989","1975","1991","1961"]',0,'Le mur de Berlin est tombé en novembre 1989.'),
('history','es','medium','¿En qué año cayó el muro de Berlín?','["1989","1975","1991","1961"]',0,'El muro de Berlín cayó en noviembre de 1989.'),
('history','en','medium','In which year did the Berlin Wall fall?','["1989","1975","1991","1961"]',0,'The Berlin Wall fell in November 1989.'),
('technology','fr','medium','Que signifie le sigle HTML ?','["HyperText Markup Language","High Transfer Machine Language","Hyperlink Text Management Logic","Home Tool Markup Language"]',0,'HTML signifie HyperText Markup Language.'),
('technology','es','medium','¿Qué significa HTML?','["HyperText Markup Language","High Transfer Machine Language","Hyperlink Text Management Logic","Home Tool Markup Language"]',0,'HTML significa HyperText Markup Language.'),
('technology','en','medium','What does HTML stand for?','["HyperText Markup Language","High Transfer Machine Language","Hyperlink Text Management Logic","Home Tool Markup Language"]',0,'HTML stands for HyperText Markup Language.'),
('sport','fr','hard','Combien de joueurs une équipe de football aligne-t-elle au début du match ?','["11","10","12","9"]',0,'Une équipe de football commence normalement avec onze joueurs.'),
('sport','es','hard','¿Cuántos jugadores tiene un equipo de fútbol en el campo al comenzar?','["11","10","12","9"]',0,'Un equipo de fútbol comienza normalmente con once jugadores.'),
('sport','en','hard','How many players does a football team start with on the field?','["11","10","12","9"]',0,'A football team normally starts with eleven players.'),
('arts','fr','expert','Quel écrivain a créé le personnage de Sherlock Holmes ?','["Arthur Conan Doyle","Agatha Christie","Bram Stoker","Jules Verne"]',0,'Arthur Conan Doyle a créé Sherlock Holmes.'),
('arts','es','expert','¿Qué escritor creó al personaje Sherlock Holmes?','["Arthur Conan Doyle","Agatha Christie","Bram Stoker","Julio Verne"]',0,'Arthur Conan Doyle creó a Sherlock Holmes.'),
('arts','en','expert','Which author created Sherlock Holmes?','["Arthur Conan Doyle","Agatha Christie","Bram Stoker","Jules Verne"]',0,'Arthur Conan Doyle created Sherlock Holmes.')
) as v(category_slug,language,difficulty,prompt,options,correct_index,explanation)
join c on c.slug=v.category_slug
where not exists(select 1 from public.questions q where q.prompt=v.prompt and q.language=v.language);
