-- =====================================================================
-- Gen Z Lab. 워크샵 플랫폼 — 기본 기능 전체
-- 새 Supabase 프로젝트의 SQL Editor 에 통째로 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다. 이미 있는 명단과 투표는 지우지 않습니다.
-- =====================================================================

-- 1) 테이블 -------------------------------------------------------------

create table if not exists public.sessions (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  -- 이름을 나열하지 않고 형식만 검사합니다. 프로그램 목록은 js/programs.js 한 곳에만 있습니다.
  program         text not null default 'lobby' check (program ~ '^[a-z][a-z0-9_]{0,29}$'),
  notice          text check (char_length(notice) <= 120),
  settings        jsonb not null default '{}'::jsonb,   -- 배경과 문구. 누구나 읽을 수 있으므로 비밀을 넣지 않습니다
  teamvote_reveal text not null default 'hidden' check (teamvote_reveal in ('hidden', 'top', 'all')),
  module_state    jsonb not null default '{}'::jsonb,   -- 추가 프로그램의 공개 진행 상태 {프로그램id: {...}}
  roster_rev      integer not null default 0,           -- 명단·조·투표 초기화 때 1씩 증가 → 휴대폰이 내 정보를 다시 읽음
  entry_rev       integer not null default 0,           -- 출석 초기화 때 1씩 증가 → 휴대폰이 로그아웃
  created_at      timestamptz not null default now()
);

create table if not exists public.teams (
  team_no  integer primary key check (team_no between 1 and 99),
  name     text not null check (char_length(btrim(name)) between 1 and 20),
  votable  boolean not null default true,    -- 우수팀 투표 후보인지
  is_staff boolean not null default false,   -- 운영진 조인지 (출석 집계에서 제외)
  cc_name  text check (char_length(cc_name) <= 20)
);

create table if not exists public.participants (
  knox_id          text primary key check (knox_id = lower(btrim(knox_id)) and char_length(knox_id) between 1 and 40),
  name             text not null check (char_length(btrim(name)) between 1 and 30),
  team_no          integer references public.teams (team_no) on delete set null,
  is_preregistered boolean not null default false,
  joined_at        timestamptz,
  last_seen        timestamptz,
  late_min         integer check (late_min between 0 and 999)
);
-- 지각 예정: 비어 있으면 아님, 0 이면 몇 분인지 모름, 1~999 는 늦는 분. 출석하거나 출석을 초기화해도 남습니다.
alter table public.participants add column if not exists late_min integer check (late_min between 0 and 999);
create index if not exists participants_team_idx on public.participants (team_no);

create table if not exists public.dinner_rsvp (
  knox_id    text primary key references public.participants (knox_id) on delete cascade on update cascade,
  choice     text not null check (choice in ('yes', 'no')),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_votes (
  knox_id    text primary key references public.participants (knox_id) on delete cascade on update cascade,
  team_no    integer not null references public.teams (team_no) on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists team_votes_team_idx on public.team_votes (team_no);

-- 2) 자동 규칙 -----------------------------------------------------------

-- 조 이름에 Chief·치프가 들어가게 바꾸면 운영진 조로 봅니다. 운영진 조는 우수팀 후보에서 빠집니다.
create or replace function public.teams_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.name ~* '(chief|치프)' and (tg_op = 'INSERT' or new.name is distinct from old.name) then
    new.is_staff := true;
  end if;
  if tg_op = 'INSERT' then
    if new.is_staff then new.votable := false; end if;
  elsif new.is_staff is distinct from old.is_staff then
    new.votable := not new.is_staff;
  end if;
  return new;
end;
$$;
drop trigger if exists teams_before_write on public.teams;
create trigger teams_before_write before insert or update on public.teams
  for each row execute function public.teams_before_write();

-- 후보에서 빠진 조가 받은 표는 지웁니다.
create or replace function public.teams_after_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.votable and not new.votable then
    delete from public.team_votes v where v.team_no = new.team_no;
  end if;
  return null;
end;
$$;
drop trigger if exists teams_after_update on public.teams;
create trigger teams_after_update after update on public.teams
  for each row execute function public.teams_after_update();

-- 조가 바뀌어 이미 투표한 조의 조원이 되면 그 표를 지웁니다.
create or replace function public.participants_after_team_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.team_votes v where v.knox_id = new.knox_id and v.team_no = new.team_no;
  return null;
end;
$$;
drop trigger if exists participants_after_team_change on public.participants;
create trigger participants_after_team_change after update of team_no on public.participants
  for each row when (new.team_no is distinct from old.team_no)
  execute function public.participants_after_team_change();

-- 3) 권한 ---------------------------------------------------------------
--    공개 키는 sessions 읽기만 됩니다. 이름·Knox ID·투표는 아래 함수나 관리 서버로만 다룹니다.

alter table public.sessions     enable row level security;
alter table public.teams        enable row level security;
alter table public.participants enable row level security;
alter table public.dinner_rsvp  enable row level security;
alter table public.team_votes   enable row level security;

grant usage on schema public to anon, authenticated, service_role;
revoke all on public.sessions, public.teams, public.participants, public.dinner_rsvp, public.team_votes
  from anon, authenticated;
grant select on public.sessions to anon, authenticated;
grant all on public.sessions, public.teams, public.participants, public.dinner_rsvp, public.team_votes
  to service_role;

drop policy if exists "sessions_read" on public.sessions;
create policy "sessions_read" on public.sessions for select to anon, authenticated using (true);

-- 4) 참여자용 함수 -------------------------------------------------------

-- 내 정보. 부르면 출석으로 기록합니다.
create or replace function public.wc_me(p_knox_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p_knox_id, '')));
  p public.participants%rowtype;
begin
  update public.participants
     set last_seen = now(), joined_at = coalesce(joined_at, now())
   where knox_id = v
  returning * into p;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'knox_id', p.knox_id,
    'name', p.name,
    'team_no', p.team_no,
    'team_name', (select t.name from public.teams t where t.team_no = p.team_no),
    'teammates', coalesce((select jsonb_agg(m.name order by m.name) from public.participants m
                            where m.team_no = p.team_no and m.knox_id <> p.knox_id), '[]'::jsonb),
    'dinner', (select r.choice from public.dinner_rsvp r where r.knox_id = p.knox_id)
  );
end;
$$;

-- 입장. 명단에 없으면 이름을 받아 '조 미배정'으로 등록합니다.
create or replace function public.wc_enter(p_knox_id text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p_knox_id, '')));
  n text := btrim(coalesce(p_name, ''));
begin
  if char_length(v) not between 1 and 40 or v ~ '\s' then
    raise exception 'Knox ID를 확인해 주세요';
  end if;
  if not exists (select 1 from public.participants where knox_id = v) then
    if n = '' then
      return jsonb_build_object('found', false, 'needs_name', true);
    end if;
    if char_length(n) > 30 then
      raise exception '이름은 30자까지 적어 주세요';
    end if;
    insert into public.participants (knox_id, name) values (v, n) on conflict (knox_id) do nothing;
  end if;
  return public.wc_me(v);
end;
$$;

-- 로그아웃. 출석만 취소하고 투표는 남깁니다.
create or replace function public.wc_leave(p_knox_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update public.participants set joined_at = null, last_seen = null
   where knox_id = lower(btrim(coalesce(p_knox_id, '')));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.wc_dinner(p_knox_id text, p_choice text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p_knox_id, '')));
begin
  if p_choice is null or p_choice not in ('yes', 'no') then
    raise exception '참석이나 미참석을 골라 주세요';
  end if;
  if not exists (select 1 from public.participants where knox_id = v) then
    raise exception '먼저 Knox ID로 입장해 주세요';
  end if;
  insert into public.dinner_rsvp (knox_id, choice) values (v, p_choice)
  on conflict (knox_id) do update set choice = excluded.choice, updated_at = now();
  return jsonb_build_object('dinner', p_choice);
end;
$$;

-- 내 표와 고를 수 있는 조 (본인 조와 후보에서 뺀 조는 제외)
create or replace function public.wc_teamvote_state(p_knox_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.participants%rowtype;
  mine integer;
begin
  select * into p from public.participants where knox_id = lower(btrim(coalesce(p_knox_id, '')));
  if not found then
    raise exception '먼저 Knox ID로 입장해 주세요';
  end if;
  select v.team_no into mine from public.team_votes v where v.knox_id = p.knox_id;
  return jsonb_build_object(
    'vote', mine,
    'vote_name', (select t.name from public.teams t where t.team_no = mine),
    'closed', exists (select 1 from public.sessions s where s.teamvote_reveal <> 'hidden'),
    'candidates', coalesce((select jsonb_agg(jsonb_build_object('team_no', t.team_no, 'name', t.name) order by t.team_no)
                              from public.teams t
                             where t.votable and t.team_no is distinct from p.team_no), '[]'::jsonb)
  );
end;
$$;

create or replace function public.wc_teamvote(p_knox_id text, p_team_no integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.participants%rowtype;
begin
  -- 결과 공개와 투표가 겹치지 않게 잠급니다. 공개한 뒤에는 표가 바뀌지 않습니다.
  perform 1 from public.sessions for share;
  if exists (select 1 from public.sessions s where s.teamvote_reveal <> 'hidden') then
    raise exception '투표가 마감되었어요';
  end if;
  select * into p from public.participants where knox_id = lower(btrim(coalesce(p_knox_id, '')));
  if not found then
    raise exception '먼저 Knox ID로 입장해 주세요';
  end if;
  if not exists (select 1 from public.teams t where t.team_no = p_team_no and t.votable) then
    raise exception '투표할 수 없는 조예요';
  end if;
  if p.team_no = p_team_no then
    raise exception '우리 조에는 투표할 수 없어요';
  end if;
  insert into public.team_votes (knox_id, team_no) values (p.knox_id, p_team_no)
  on conflict (knox_id) do update set team_no = excluded.team_no, updated_at = now();
  return public.wc_teamvote_state(p.knox_id);
end;
$$;

-- 5) 발표 화면용 함수: 숫자와 공개된 결과만 -------------------------------

create or replace function public.wc_progress()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total',       count(*) filter (where not coalesce(t.is_staff, false)),
    'joined',      count(*) filter (where not coalesce(t.is_staff, false) and p.joined_at is not null),
    'dinner_total', count(*),
    'dinner_done', count(d.knox_id),
    'vote_total',  count(*) filter (where p.joined_at is not null),
    'vote_done',   count(v.knox_id) filter (where p.joined_at is not null)
  )
  from public.participants p
  left join public.teams t       on t.team_no = p.team_no
  left join public.dinner_rsvp d on d.knox_id = p.knox_id
  left join public.team_votes v  on v.knox_id = p.knox_id;
$$;

create or replace function public.wc_teamvote_result()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  mode text;
begin
  select s.teamvote_reveal into mode from public.sessions s where s.teamvote_reveal <> 'hidden' limit 1;
  if mode is null then
    return null;
  end if;
  return jsonb_build_object('mode', mode, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('rank', r.rank, 'name', r.name, 'votes', r.votes) order by r.rank, r.team_no)
      from (select t.team_no, t.name, count(v.knox_id) as votes, rank() over (order by count(v.knox_id) desc) as rank
              from public.teams t left join public.team_votes v on v.team_no = t.team_no
             where t.votable group by t.team_no, t.name) r
     where mode = 'all' or (r.rank = 1 and r.votes > 0)), '[]'::jsonb));
end;
$$;

-- 6) 관리 서버 전용 함수 (Edge Function admin 만 부릅니다) -------------------

create or replace function public.admin_bump(p_id uuid)
returns jsonb language sql set search_path = '' as $$
  update public.sessions s set roster_rev = s.roster_rev + 1 where s.id = p_id returning to_jsonb(s);
$$;

-- settings 나 module_state 의 한 칸만 바꿉니다. 다른 칸은 건드리지 않습니다. 값이 null 이면 그 칸을 지웁니다.
create or replace function public.admin_set_key(p_id uuid, p_column text, p_key text, p_value jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  out jsonb;
  gone boolean := p_value is null or p_value = 'null'::jsonb;
begin
  if p_column = 'settings' then
    update public.sessions s
       set settings = case when gone then s.settings - p_key else s.settings || jsonb_build_object(p_key, p_value) end
     where s.id = p_id returning to_jsonb(s) into out;
  elsif p_column = 'module_state' then
    update public.sessions s
       set module_state = case when gone then s.module_state - p_key else s.module_state || jsonb_build_object(p_key, p_value) end
     where s.id = p_id returning to_jsonb(s) into out;
  else
    raise exception '바꿀 수 없는 칸입니다';
  end if;
  return out;
end;
$$;

-- 명단 올리기. 한 덩어리로 처리하므로 중간에 실패하면 기존 명단이 그대로 남습니다.
create or replace function public.admin_roster_import(p_id uuid, p_rows jsonb, p_replace boolean)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if p_replace then
    delete from public.participants where true;
  end if;
  insert into public.teams (team_no, name)
  select distinct (r ->> 'team_no')::integer, (r ->> 'team_no') || '조'
    from jsonb_array_elements(p_rows) r where r ->> 'team_no' is not null
  on conflict (team_no) do nothing;
  insert into public.participants (knox_id, name, team_no, is_preregistered)
  select r ->> 'knox_id', r ->> 'name', (r ->> 'team_no')::integer, true
    from jsonb_array_elements(p_rows) r
  on conflict (knox_id) do update
    set name = excluded.name, team_no = excluded.team_no, is_preregistered = true;
  if p_replace then
    delete from public.teams t where not exists (select 1 from public.participants p where p.team_no = t.team_no);
  end if;
  return public.admin_bump(p_id);
end;
$$;

create or replace function public.admin_attendance_reset(p_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  out jsonb;
begin
  update public.participants set joined_at = null, last_seen = null where joined_at is not null or last_seen is not null;
  update public.sessions s set entry_rev = s.entry_rev + 1, roster_rev = s.roster_rev + 1
   where s.id = p_id returning to_jsonb(s) into out;
  return out;
end;
$$;

-- 7) 함수 실행 권한 -------------------------------------------------------
--    Supabase 는 새 함수에 공개 권한을 자동으로 주기도 하므로 모두 거둔 뒤 필요한 것만 줍니다.

revoke all on function
  public.wc_me(text), public.wc_enter(text, text), public.wc_leave(text), public.wc_dinner(text, text),
  public.wc_teamvote_state(text), public.wc_teamvote(text, integer), public.wc_progress(), public.wc_teamvote_result(),
  public.admin_bump(uuid), public.admin_set_key(uuid, text, text, jsonb),
  public.admin_roster_import(uuid, jsonb, boolean), public.admin_attendance_reset(uuid),
  public.teams_before_write(), public.teams_after_update(), public.participants_after_team_change()
from public, anon, authenticated;

grant execute on function
  public.wc_me(text), public.wc_enter(text, text), public.wc_leave(text), public.wc_dinner(text, text),
  public.wc_teamvote_state(text), public.wc_teamvote(text, integer), public.wc_progress(), public.wc_teamvote_result()
to anon, authenticated, service_role;

grant execute on function
  public.admin_bump(uuid), public.admin_set_key(uuid, text, text, jsonb),
  public.admin_roster_import(uuid, jsonb, boolean), public.admin_attendance_reset(uuid),
  public.teams_before_write(), public.teams_after_update(), public.participants_after_team_change()
to service_role;

-- 8) Realtime: 세션이 바뀌면 모든 화면에 알립니다 ----------------------------

do $$
begin
  alter publication supabase_realtime add table public.sessions;
exception when duplicate_object then null;
end;
$$;

-- 9) 배경 이미지 저장소 ----------------------------------------------------
--    보기만 공개입니다. 올리기는 관리 서버가 만들어 준 일회용 주소로만 됩니다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 10) 첫 세션 (config.js 의 sessionCode 와 같아야 합니다) ---------------------

insert into public.sessions (code) values ('27q1') on conflict (code) do nothing;
