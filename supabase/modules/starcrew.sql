-- =====================================================================
-- 아이스브레이킹 「별자리 원정대」
-- core.sql 을 실행한 다음 SQL Editor 에 통째로 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다. 별자리와 진행 상태는 지우지 않습니다.
--
-- run: 'live' 실제 게임 / 'rehearsal' 리허설. 두 자료는 서로 섞이지 않습니다.
-- 정답, 단서, 출전자의 순위, 다른 조의 답은 여기에만 있고, 공개 키로는 아래 wc_starcrew_ 함수가 돌려주는 것만 볼 수 있습니다.
-- =====================================================================

-- 1) 테이블 -------------------------------------------------------------

create table if not exists public.starcrew_state (
  run        text primary key check (run in ('live', 'rehearsal')),
  rev        integer not null default 0,
  state      jsonb not null,               -- 정답과 단서까지, 진행자만 아는 것
  updated_at timestamptz not null default now()
);

create table if not exists public.starcrew_players (
  run       text not null check (run in ('live', 'rehearsal')),
  pid       text not null,                 -- 실제 게임은 Knox ID, 리허설은 명단의 Knox ID 또는 bot.001
  uid       uuid not null default gen_random_uuid() unique, -- 휴대폰에는 Knox ID 대신 이 번호를 보냅니다
  knox_id   text references public.participants (knox_id) on delete cascade on update cascade, -- 리허설에서는 그 자리를 맡은 휴대폰의 Knox ID
  name      text,                          -- 리허설에서만 씁니다. 실제 이름과 조는 participants 에서 읽습니다
  team_no   integer,
  sign      integer check (sign between 0 and 11),
  survey    jsonb,                         -- 우리 100명 설문 답 [true, false, true]
  token     text,                          -- 처음 들어온 휴대폰의 표시(해시)
  last_seen timestamptz,
  primary key (run, pid)
);
create index if not exists starcrew_players_knox_idx on public.starcrew_players (knox_id);

create table if not exists public.starcrew_caps (
  run     text not null,
  round   integer not null,
  team_no integer not null,
  pos     integer not null check (pos in (1, 2)),   -- 1 출전자, 2 공동 출전자(9명 이상인 조)
  pid     text not null,
  primary key (run, round, team_no, pos),
  unique (run, round, pid),
  foreign key (run, pid) references public.starcrew_players (run, pid) on delete cascade on update cascade
);

create table if not exists public.starcrew_answers (
  run     text not null,
  round   integer not null,
  team_no integer not null,
  data    jsonb,          -- 답 {"v": …}
  alt     jsonb,          -- 능력 '답 두 개'의 두 번째 답
  rank    jsonb,          -- 출전자의 가치관 순위
  info    text,           -- 능력으로 알아낸 것
  aim     integer,        -- 능력으로 지목한 조
  pid     text,           -- 비어 있으면 진행자가 대신 입력
  primary key (run, round, team_no)
);

alter table public.starcrew_answers add column if not exists aim integer;

create table if not exists public.starcrew_votes (
  run     text not null,
  round   integer not null,
  pid     text not null,
  team_no integer not null,
  primary key (run, round, pid),
  foreign key (run, pid) references public.starcrew_players (run, pid) on delete cascade on update cascade
);

alter table public.starcrew_state   enable row level security;
alter table public.starcrew_players enable row level security;
alter table public.starcrew_caps    enable row level security;
alter table public.starcrew_answers enable row level security;
alter table public.starcrew_votes   enable row level security;
revoke all on public.starcrew_state, public.starcrew_players, public.starcrew_caps, public.starcrew_answers, public.starcrew_votes from public, anon, authenticated;
grant all on public.starcrew_state, public.starcrew_players, public.starcrew_caps, public.starcrew_answers, public.starcrew_votes to service_role;

-- 2) 안에서만 쓰는 도우미 --------------------------------------------------

-- 모두에게 공개된 진행 상태
create or replace function public.starcrew_pub()
returns jsonb language sql stable set search_path = '' as $$
  select s.module_state -> 'starcrew' from public.sessions s order by s.created_at limit 1;
$$;

-- 제출할 수 있는 시간인지. 네트워크 지연을 생각해 1초를 더 받습니다.
create or replace function public.starcrew_open(pub jsonb)
returns boolean language sql volatile set search_path = '' as $$
  select coalesce(jsonb_typeof(pub -> 'left') = 'number'
    or (jsonb_typeof(pub -> 'ends') = 'number' and extract(epoch from clock_timestamp()) * 1000 <= (pub ->> 'ends')::numeric + 1000), false);
$$;

-- 리허설의 조 이름: 실제 명단이면 정해 둔 조 이름, 가짜 참가자(bot.)면 번호
create or replace function public.starcrew_team_name(p_pid text, p_team integer)
returns text language sql stable set search_path = '' as $$
  select coalesce((select t.name from public.teams t where t.team_no = p_team and p_pid not like 'bot.%'), p_team || '조');
$$;

create or replace function public.starcrew_people(p_run text)
returns table (pid text, uid uuid, name text, team_no integer, team_name text, staff boolean, sign integer, survey jsonb, token text, last_seen timestamptz)
language sql stable set search_path = '' as $$
  select p.knox_id, z.uid, p.name, p.team_no, t.name, coalesce(t.is_staff, false), z.sign, z.survey, z.token, z.last_seen
    from public.participants p
    left join public.teams t on t.team_no = p.team_no
    left join public.starcrew_players z on z.run = 'live' and z.pid = p.knox_id
   where p_run = 'live'
  union all
  select z.pid, z.uid, z.name, z.team_no, public.starcrew_team_name(z.pid, z.team_no), false, z.sign, z.survey, z.token, z.last_seen
    from public.starcrew_players z where p_run = 'rehearsal' and z.run = 'rehearsal';
$$;

-- 우리 조원과 출전자로 나간 횟수. ready: 지금 게임에 들어와 있는 사람(별자리가 있고 입장함)
create or replace function public.starcrew_team(p_run text, p_team integer, p_round integer)
returns table (pid text, uid uuid, name text, sign integer, ready boolean, before integer, now integer)
language sql stable set search_path = '' as $$
  select x.pid, x.uid, x.name, x.sign, x.sign is not null and (x.token is not null or p_run = 'rehearsal'),
         (select count(*)::integer from public.starcrew_caps c where c.run = p_run and c.pid = x.pid and c.round < p_round),
         (select max(c.pos) from public.starcrew_caps c where c.run = p_run and c.pid = x.pid and c.round = p_round)
    from public.starcrew_people(p_run) x where x.team_no = p_team;
$$;

-- 지금 출전자(1)이나 공동 출전자(2)으로 나설 수 있으면 그 번호, 아니면 null
create or replace function public.starcrew_can(p_run text, p_team integer, p_round integer, p_rounds integer, p_pid text)
returns integer language sql stable set search_path = '' as $$
  with t as (select * from public.starcrew_team(p_run, p_team, p_round) where ready), me as (select * from t where pid = p_pid)
  select case
    when not exists (select 1 from me) or exists (select 1 from me where now is not null) then null
    when not exists (select 1 from t where now = 1) then case when (select before from me) = (select min(before) from t) then 1 end
    when not exists (select 1 from t where now = 2) and (select before from me) = 0
         and (select count(*) from t where before = 0 and now is null) > p_rounds - p_round then 2 end;
$$;

-- 답의 형식 확인
create or replace function public.starcrew_valid(p_mission text, d jsonb, c jsonb, n integer)
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v jsonb := d -> 'v';
  k integer;
  top integer;
begin
  if p_mission in ('hundred', 'lava', 'cave') then
    return jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^[0-9]{1,4}$'
      and case when p_mission = 'hundred' then (v #>> '{}')::integer <= n else (v #>> '{}')::integer between 1 and 5 end;
  elsif p_mission in ('values', 'island', 'case') then
    k := case p_mission when 'values' then 5 when 'island' then 3 else 2 end;
    top := case p_mission when 'island' then 5 else 4 end;
    if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) <> k
       or exists (select 1 from jsonb_array_elements_text(v) x where x !~ '^[0-9]$') then return false; end if;
    return not exists (select 1 from jsonb_array_elements_text(v) x where x::integer > top)
      and (p_mission = 'case' or (select count(distinct x) from jsonb_array_elements_text(v) x) = k);
  elsif p_mission = 'excuse' then
    return jsonb_typeof(v) = 'string' and char_length(btrim(v #>> '{}')) between 1 and 80
      and not exists (select 1 from jsonb_array_elements_text(c -> 'excuse' -> 'words') w where position(w in v #>> '{}') = 0);
  end if;
  return p_mission = 'nego' and coalesce(v #>> '{}' in ('share', 'steal'), false);
end;
$$;

-- 이 휴대폰이 누구인지. 처음 들어온 휴대폰을 기억하고, 다른 휴대폰이면 null 을 돌려줍니다.
create or replace function public.starcrew_claim(p_run text, p_knox_id text, p_token text)
returns text language plpgsql set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p_knox_id, '')));
  h text;
  out text;
begin
  if char_length(coalesce(p_token, '')) not between 16 and 100 then
    raise exception '화면을 새로고침해 주세요';
  end if;
  if not exists (select 1 from public.participants where knox_id = v) then
    raise exception '먼저 Knox ID로 입장해 주세요';
  end if;
  h := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if p_run = 'rehearsal' then
    -- 리허설: 명단에 있는 사람은 본인 자리를, 없는 사람(운영진 등)은 빈자리 하나를 맡습니다
    update public.starcrew_players set token = null, knox_id = null, last_seen = null
     where run = 'rehearsal' and token = h and knox_id is distinct from v; -- 같은 휴대폰으로 다른 사람이 들어온 경우
    if exists (select 1 from public.starcrew_players where run = 'rehearsal' and pid = v) then
      -- 다른 사람이 빌려 쓰던 자리면 본인이 돌려받습니다
      update public.starcrew_players set token = h, knox_id = v, last_seen = now()
       where run = 'rehearsal' and pid = v and (token is null or token = h or knox_id is distinct from v) returning pid into out;
      return out;
    end if;
    update public.starcrew_players set last_seen = now() where run = 'rehearsal' and token = h returning pid into out;
    if out is null then
      update public.starcrew_players set token = h, knox_id = v, last_seen = now()
       where run = 'rehearsal' and pid = (select z.pid from public.starcrew_players z where z.run = 'rehearsal' and z.token is null
                                           order by z.team_no, z.pid limit 1 for update skip locked)
      returning pid into out;
    end if;
    return out;
  end if;
  insert into public.starcrew_players (run, pid, knox_id) values ('live', v, v) on conflict do nothing;
  update public.starcrew_players set token = h, last_seen = now()
   where run = 'live' and pid = v and (token is null or token = h) returning pid into out;
  return out;
end;
$$;

-- 3) 참가자용 함수 --------------------------------------------------------

-- 내 화면에 필요한 것만. 다른 조의 답과 다른 사람의 단서는 들어 있지 않습니다.
create or replace function public.wc_starcrew_me(p_knox_id text, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pub jsonb := public.starcrew_pub();
  r text := pub ->> 'run';
  phase text := pub ->> 'phase';
  m text := pub ->> 'mission';
  n integer := coalesce((pub ->> 'round')::integer, 0);
  st jsonb;
  who text;
  me record;
  a record;
  role integer;
  out jsonb;
begin
  out := jsonb_build_object('now', floor(extract(epoch from clock_timestamp()) * 1000));
  if pub is null then
    return out || '{"status":"none"}'::jsonb;
  end if;
  if r = 'live' then
    select p.team_no, coalesce(t.is_staff, false) as staff into me
      from public.participants p left join public.teams t on t.team_no = p.team_no
     where p.knox_id = lower(btrim(coalesce(p_knox_id, '')));
    if me.team_no is null then
      return out || '{"status":"noteam"}'::jsonb;
    elsif me.staff and not (pub ->> 'staff')::boolean then
      return out || '{"status":"staff"}'::jsonb;
    end if;
  end if;
  who := public.starcrew_claim(r, p_knox_id, p_token);
  if who is null then
    return out || jsonb_build_object('status', case when r = 'live' or exists (select 1 from public.starcrew_players where run = r and pid = lower(btrim(p_knox_id))) then 'blocked' else 'full' end);
  end if;
  select * into me from public.starcrew_people(r) x where x.pid = who;
  select x.now into role from public.starcrew_team(r, me.team_no, n) x where x.pid = who;
  out := out || jsonb_build_object('status', 'ok', 'name', me.name, 'team_no', me.team_no, 'team_name', me.team_name,
    'sign', me.sign, 'surveyed', me.survey is not null, 'role', role,
    'crew', (select coalesce(jsonb_agg(jsonb_build_object('uid', x.uid, 'name', x.name, 'sign', x.sign, 'ready', x.ready, 'outs', x.before, 'now', x.now, 'me', x.pid = who) order by x.name, x.pid), '[]'::jsonb)
               from public.starcrew_team(r, me.team_no, n) x));
  if phase = 'BRIEF' then
    return out || jsonb_build_object('can', public.starcrew_can(r, me.team_no, n, (pub ->> 'rounds')::integer, who));
  end if;
  if phase in ('MEET', 'SKILL', 'VOTE', 'REVEAL') then
    select * into a from public.starcrew_answers x where x.run = r and x.round = n and x.team_no = me.team_no;
    -- 가치관 순위: 결과가 나오기 전에는 출전자에게 조의 답을, 조원에게 출전자의 순위를 보이지 않습니다
    out := out || jsonb_build_object('sent', a.data is not null, 'ranked', a.rank is not null, 'info', a.info, 'alt', a.alt, 'aim', a.aim,
      'answer', case when m = 'values' and role = 1 and phase <> 'REVEAL' then null else a.data end,
      'rank', case when role = 1 or phase = 'REVEAL' then a.rank end);
    select s.state -> 'r' -> n::text into st from public.starcrew_state s where s.run = r;
    if m = 'case' and phase = 'MEET' then
      out := out || jsonb_build_object('clues', coalesce(st -> 'clues' -> who, '[]'::jsonb));
    elsif phase = 'VOTE' then
      out := out || jsonb_build_object(
        'lines', coalesce((select jsonb_agg(jsonb_build_object('i', b.i - 1, 'text', st -> 'lines' ->> b.no) order by b.i)
                   from jsonb_array_elements_text(coalesce(st -> 'ballots' -> who, '[]'::jsonb)) with ordinality b (no, i)
                  where not coalesce(st -> 'hidden', '[]'::jsonb) @> to_jsonb(b.no::integer)), '[]'::jsonb),
        'vote', (select b.i - 1 from public.starcrew_votes v, jsonb_array_elements_text(coalesce(st -> 'ballots' -> who, '[]'::jsonb)) with ordinality b (no, i)
                  where v.run = r and v.round = n and v.pid = who and b.no::integer = v.team_no));
    end if;
  elsif phase = 'RESULTS' then
    out := out || jsonb_build_object('mine', (
      select coalesce(jsonb_agg(jsonb_build_object('mission', q.value ->> 'id', 'sign', (x ->> 'sign')::integer, 'total', (x ->> 'total')::integer) order by q.key::integer), '[]'::jsonb)
        from public.starcrew_state s, jsonb_each(s.state -> 'r') q, jsonb_array_elements(coalesce(q.value -> 'results', '[]'::jsonb)) x
       where s.run = r and who in (x ->> 'pid', x ->> 'co')));
  end if;
  return out;
end;
$$;

-- 제출 함수들이 함께 쓰는 확인. 진행자가 단계를 넘기는 것과 겹치지 않게 잠급니다.
create or replace function public.starcrew_enter(p_knox_id text, p_token text, p_round integer)
returns jsonb language plpgsql set search_path = '' as $$
declare
  pub jsonb;
  who text;
  me record;
  role integer;
begin
  perform 1 from public.sessions for share;
  pub := public.starcrew_pub();
  if pub is null then
    raise exception '아직 게임을 준비하고 있어요';
  end if;
  who := public.starcrew_claim(pub ->> 'run', p_knox_id, p_token);
  if who is null then
    raise exception '다른 휴대폰에서 이미 참여 중이에요. 진행자에게 문의해 주세요';
  end if;
  select * into me from public.starcrew_people(pub ->> 'run') x where x.pid = who;
  if me.team_no is null or (me.staff and not (pub ->> 'staff')::boolean) then
    raise exception '게임에 참가하는 조가 아니에요';
  end if;
  if p_round is not null and p_round is distinct from (pub ->> 'round')::integer then
    raise exception '다음 단계로 넘어갔어요';
  end if;
  select c.pos into role from public.starcrew_caps c where c.run = pub ->> 'run' and c.round = (pub ->> 'round')::integer and c.pid = who and c.team_no = me.team_no;
  return pub || jsonb_build_object('who', who, 'my_team', me.team_no, 'my_sign', me.sign, 'role', coalesce(role, 0));
end;
$$;

-- 명단에 별자리가 없는 사람만 한 번 고릅니다. 이미 있으면 진행자만 바꿀 수 있습니다.
create or replace function public.wc_starcrew_sign(p_knox_id text, p_token text, p_sign integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, null);
begin
  if p_sign is null or p_sign not between 0 and 11 then
    raise exception '별자리를 골라 주세요';
  elsif c ->> 'my_sign' is not null then
    raise exception '별자리는 바꿀 수 없어요. 틀렸다면 진행자에게 말씀해 주세요';
  end if;
  update public.starcrew_players set sign = p_sign where run = c ->> 'run' and pid = c ->> 'who';
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

create or replace function public.wc_starcrew_survey(p_knox_id text, p_token text, p_survey jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, null);
begin
  if jsonb_typeof(c -> 'survey') is distinct from 'array' then
    raise exception '설문이 끝났어요';
  end if;
  if jsonb_typeof(p_survey) is distinct from 'array' or jsonb_array_length(p_survey) <> 3
     or exists (select 1 from jsonb_array_elements(p_survey) x where jsonb_typeof(x) <> 'boolean') then
    raise exception '세 질문에 모두 답해 주세요';
  end if;
  update public.starcrew_players set survey = p_survey where run = c ->> 'run' and pid = c ->> 'who';
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

-- "이번 출전자는 나!" (p_on = false 이면 양보). 먼저 누른 사람이 출전자입니다.
create or replace function public.wc_starcrew_captain(p_knox_id text, p_token text, p_round integer, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, p_round);
  p integer;
begin
  if c ->> 'phase' <> 'BRIEF' then
    raise exception '출전자는 회의 전에만 정할 수 있어요';
  end if;
  if not coalesce(p_on, true) then
    delete from public.starcrew_caps where run = c ->> 'run' and round = p_round and pid = c ->> 'who';
  else
    p := public.starcrew_can(c ->> 'run', (c ->> 'my_team')::integer, p_round, (c ->> 'rounds')::integer, c ->> 'who');
    if p is not null then
      insert into public.starcrew_caps (run, round, team_no, pos, pid) values (c ->> 'run', p_round, (c ->> 'my_team')::integer, p, c ->> 'who') on conflict do nothing;
    end if;
    if p is null or not found then
      raise exception '지금은 출전자로 나갈 수 없어요. 다른 조원이 먼저 나섰을 수 있어요';
    end if;
  end if;
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

create or replace function public.wc_starcrew_answer(p_knox_id text, p_token text, p_round integer, p_data jsonb, p_alt boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, p_round);
  m text := c ->> 'mission';
  no integer := (c ->> 'my_team')::integer;
  content jsonb := (select s.state -> 'content' from public.starcrew_state s where s.run = c ->> 'run');
  d jsonb := jsonb_build_object('v', p_data -> 'v');
begin
  if c ->> 'phase' not in ('MEET', 'SKILL') or not public.starcrew_open(c) then
    raise exception '제출이 마감되었어요';
  end if;
  if not (c -> 'playing') @> to_jsonb(no) then
    raise exception '이번 라운드에 참가하는 조가 아니에요';
  end if;
  if m = 'values' then
    if (c ->> 'role')::integer = 1 then
      raise exception '출전자는 순위를 맞힐 수 없어요';
    elsif not exists (select 1 from public.starcrew_answers a where a.run = c ->> 'run' and a.round = p_round and a.team_no = no and a.rank is not null) then
      raise exception '출전자가 아직 순위를 정하지 않았어요';
    end if;
  elsif (c ->> 'role')::integer = 0 then
    raise exception '이번 라운드의 출전자만 제출할 수 있어요';
  end if;
  if not coalesce(public.starcrew_valid(m, d, content, (c -> 'data' ->> 'n')::integer), false) then
    raise exception '답을 다시 확인해 주세요';
  end if;
  if coalesce(p_alt, false) then
    if (c ->> 'role')::integer <> 1 or c -> 'skills' -> (c ->> 'my_sign')::integer ->> 'fx' is distinct from 'alt' or m not in ('hundred', 'lava', 'island', 'cave') then
      raise exception '두 번째 답을 낼 수 있는 능력이 아니에요';
    end if;
    insert into public.starcrew_answers (run, round, team_no, alt) values (c ->> 'run', p_round, no, d)
    on conflict (run, round, team_no) do update set alt = excluded.alt;
  else
    insert into public.starcrew_answers (run, round, team_no, data, pid) values (c ->> 'run', p_round, no, d, c ->> 'who')
    on conflict (run, round, team_no) do update set data = excluded.data, pid = excluded.pid;
  end if;
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

-- 출전자의 가치관 순위. 조원이 답을 낸 뒤에는 바꿀 수 없습니다.
create or replace function public.wc_starcrew_rank(p_knox_id text, p_token text, p_round integer, p_rank jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, p_round);
begin
  if c ->> 'phase' <> 'MEET' or c ->> 'mission' <> 'values' or not public.starcrew_open(c) then
    raise exception '제출이 마감되었어요';
  elsif (c ->> 'role')::integer <> 1 then
    raise exception '이번 라운드의 출전자만 정할 수 있어요';
  elsif not coalesce(public.starcrew_valid('values', jsonb_build_object('v', p_rank), null, null), false) then
    raise exception '5개의 순서를 모두 정해 주세요';
  end if;
  insert into public.starcrew_answers (run, round, team_no, rank) values (c ->> 'run', p_round, (c ->> 'my_team')::integer, p_rank)
  on conflict (run, round, team_no) do update set rank = excluded.rank where public.starcrew_answers.data is null;
  if not found then
    raise exception '조원이 이미 답을 내서 바꿀 수 없어요';
  end if;
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

-- 능력 쓰기. 별자리마다의 능력은 공개 상태의 skills 에 있습니다(진행자가 바꿀 수 있음).
--   지목하는 능력: 회의가 끝날 때까지 몇 번이든 바꿀 수 있습니다
--   정보를 보는 능력: 회의가 끝난 순간의 답을 보여 주고, 한 번만 쓸 수 있습니다
create or replace function public.wc_starcrew_skill(p_knox_id text, p_token text, p_round integer, p_team integer, p_a integer, p_b integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, p_round);
  m text := c ->> 'mission';
  no text := c ->> 'my_team';
  fx text := c -> 'skills' -> (c ->> 'my_sign')::integer ->> 'fx';
  s jsonb;
  opts jsonb;
  a integer;
  b integer;
  v text;
begin
  if fx in ('duel', 'steal', 'swap', 'share', 'ally', 'copy', 'bet') then
    if c ->> 'phase' not in ('MEET', 'SKILL') or not public.starcrew_open(c) then
      raise exception '지목이 마감되었어요';
    elsif (c ->> 'role')::integer <> 1 then
      raise exception '이번 라운드의 출전자만 쓸 수 있어요';
    elsif p_team is null or p_team::text = no or not coalesce((c -> 'playing') @> to_jsonb(p_team), false) or not coalesce((c -> 'playing') @> to_jsonb(no::integer), false) then
      raise exception '다른 조를 골라 주세요';
    end if;
    insert into public.starcrew_answers (run, round, team_no, aim) values (c ->> 'run', p_round, no::integer, p_team)
    on conflict (run, round, team_no) do update set aim = excluded.aim;
    return public.wc_starcrew_me(p_knox_id, p_token);
  end if;
  if c ->> 'phase' <> 'SKILL' or not public.starcrew_open(c) then
    raise exception '능력 시간이 끝났어요';
  elsif (c ->> 'role')::integer <> 1 then
    raise exception '이번 라운드의 출전자만 쓸 수 있어요';
  end if;
  select x.state into s from public.starcrew_state x where x.run = c ->> 'run';
  if fx = 'spy' then
    if p_team is null or p_team::text = no or s -> 'r' -> p_round::text -> 'peek' -> p_team::text is null then
      raise exception '다른 조를 골라 주세요';
    end if;
    v := (select t ->> 'name' from jsonb_array_elements(c -> 'teams') t where t ->> 'no' = p_team::text) || '의 선택: ' || (s -> 'r' -> p_round::text -> 'peek' -> p_team::text ->> 'spy');
  elsif fx = 'scale' then
    opts := case m when 'hundred' then '["우리보다 많이 적은 조", "우리보다 적게 적은 조"]'::jsonb when 'island' then s -> 'content' -> 'island' -> 'items'
      when 'lava' then '["10점 다리", "20점 다리", "30점 다리", "40점 다리", "50점 다리"]'::jsonb else '["1층", "2층", "3층", "4층", "5층"]'::jsonb end;
    if p_a is null or p_b is null or p_a = p_b or least(p_a, p_b) < 0 or greatest(p_a, p_b) >= jsonb_array_length(opts) then
      raise exception '서로 다른 선택지 2개를 골라 주세요';
    end if;
    a := (s -> 'r' -> p_round::text -> 'peek' -> no -> 'counts' ->> p_a)::integer;
    b := (s -> 'r' -> p_round::text -> 'peek' -> no -> 'counts' ->> p_b)::integer;
    v := case when a = b then (opts ->> p_a) || ' = ' || (opts ->> p_b) || ' (똑같아요)' else '더 몰린 쪽: ' || (opts ->> case when a > b then p_a else p_b end) end;
  elsif fx = 'danger' then
    v := s -> 'r' -> p_round::text -> 'peek' -> no ->> 'danger';
  end if;
  if v is null then
    raise exception '지금 쓸 수 있는 능력이 아니에요';
  end if;
  insert into public.starcrew_answers (run, round, team_no, info) values (c ->> 'run', p_round, no::integer, v)
  on conflict (run, round, team_no) do update set info = excluded.info where public.starcrew_answers.info is null;
  if not found then
    raise exception '능력은 이미 썼어요';
  end if;
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

create or replace function public.wc_starcrew_vote(p_knox_id text, p_token text, p_round integer, p_line integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.starcrew_enter(p_knox_id, p_token, p_round);
  goal integer;
begin
  if c ->> 'phase' <> 'VOTE' or not public.starcrew_open(c) then
    raise exception '투표가 마감되었어요';
  end if;
  select (s.state -> 'r' -> p_round::text -> 'ballots' -> (c ->> 'who') ->> p_line)::integer into goal
    from public.starcrew_state s where s.run = c ->> 'run' and p_line >= 0
     and not coalesce(s.state -> 'r' -> p_round::text -> 'hidden', '[]'::jsonb) @> (s.state -> 'r' -> p_round::text -> 'ballots' -> (c ->> 'who') -> p_line);
  if goal is null then
    raise exception '변명을 골라 주세요';
  end if;
  insert into public.starcrew_votes (run, round, pid, team_no) values (c ->> 'run', p_round, c ->> 'who', goal)
  on conflict (run, round, pid) do update set team_no = excluded.team_no;
  return public.wc_starcrew_me(p_knox_id, p_token);
end;
$$;

-- 발표 화면: 이름 없이 숫자와 별자리만
create or replace function public.wc_starcrew_board()
returns jsonb language sql stable security definer set search_path = '' as $$
  with pub as (select public.starcrew_pub() as j),
  people as (select x.* from pub, public.starcrew_people(pub.j ->> 'run') x where x.team_no is not null and ((pub.j ->> 'staff')::boolean or not x.staff)),
  teams as (
    select p.team_no, max(p.team_name) as name, count(*) as total, count(*) filter (where p.sign is not null and (p.token is not null or pub.j ->> 'run' = 'rehearsal')) as ready
      from people p, pub group by p.team_no)
  select jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'signs', (select jsonb_agg((select count(*) from people p where p.sign = i) order by i) from generate_series(0, 11) i),
    'surveyed', (select count(*) from people where survey is not null),
    'voted', (select count(*) from pub, public.starcrew_votes v where v.run = pub.j ->> 'run' and v.round = (pub.j ->> 'round')::integer),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('no', t.team_no, 'name', t.name, 'total', t.total, 'ready', t.ready,
        'cap', (select z.sign from pub, public.starcrew_caps c join public.starcrew_players z on z.run = c.run and z.pid = c.pid
                 where c.run = pub.j ->> 'run' and c.round = (pub.j ->> 'round')::integer and c.team_no = t.team_no and c.pos = 1),
        'sent', exists (select 1 from pub, public.starcrew_answers a where a.run = pub.j ->> 'run' and a.round = (pub.j ->> 'round')::integer and a.team_no = t.team_no and a.data is not null)) order by t.team_no) from teams t), '[]'::jsonb));
$$;

-- 4) 관리 서버 전용 함수 (Edge Function admin 만 부릅니다) --------------------

create or replace function public.admin_starcrew_load(p_run text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v text := coalesce(p_run, public.starcrew_pub() ->> 'run', 'live');
begin
  return jsonb_build_object(
    'run', v,
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'rev', coalesce((select s.rev from public.starcrew_state s where s.run = v), 0),
    'state', (select s.state from public.starcrew_state s where s.run = v),
    'teams', case when v = 'live' then coalesce((select jsonb_agg(jsonb_build_object('team_no', t.team_no, 'name', t.name, 'is_staff', t.is_staff) order by t.team_no) from public.teams t), '[]'::jsonb)
             else coalesce((select jsonb_agg(distinct jsonb_build_object('team_no', z.team_no, 'name', public.starcrew_team_name(z.pid, z.team_no), 'is_staff', false)) from public.starcrew_players z where z.run = v), '[]'::jsonb) end,
    'people', coalesce((select jsonb_agg(jsonb_build_object('pid', x.pid, 'name', x.name, 'team_no', x.team_no, 'sign', x.sign, 'survey', x.survey, 'joined', x.token is not null,
                 'seen', floor(extract(epoch from clock_timestamp() - x.last_seen))) order by x.name, x.pid) from public.starcrew_people(v) x), '[]'::jsonb),
    'caps', coalesce((select jsonb_agg(jsonb_build_object('round', c.round, 'team_no', c.team_no, 'pos', c.pos, 'pid', c.pid)) from public.starcrew_caps c where c.run = v), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('round', a.round, 'team_no', a.team_no, 'data', a.data, 'alt', a.alt, 'rank', a.rank, 'info', a.info, 'aim', a.aim, 'pid', a.pid)) from public.starcrew_answers a where a.run = v), '[]'::jsonb),
    'votes', coalesce((select jsonb_agg(jsonb_build_object('round', x.round, 'pid', x.pid, 'team_no', x.team_no)) from public.starcrew_votes x where x.run = v), '[]'::jsonb));
end;
$$;

-- 진행 상태와 그에 딸린 변경을 한 덩어리로 저장합니다. p_state 가 null 이면 p_ops 만 처리합니다.
-- p_rev 가 지금 번호와 다르면(진행자 두 명이 동시에 누름) 저장하지 않습니다.
create or replace function public.admin_starcrew_save(p_id uuid, p_run text, p_rev integer, p_state jsonb, p_public jsonb, p_ops jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  o jsonb;
  v text;
  n integer;
  t integer;
  old text;
  out jsonb;
begin
  perform 1 from public.sessions where id = p_id for update; -- 참가자의 제출과 순서를 맞춥니다
  if p_rev is not null and p_rev <> coalesce((select s.rev from public.starcrew_state s where s.run = p_run), 0) then
    raise exception 'starcrew_conflict';
  end if;
  for o in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    v := o ->> 'op';
    n := (o ->> 'round')::integer;
    t := (o ->> 'team_no')::integer;
    if v = 'clear' then
      delete from public.starcrew_answers where run = p_run and round = n;
      delete from public.starcrew_votes where run = p_run and round = n;
    elsif v = 'unvote' then
      delete from public.starcrew_votes where run = p_run and round = n;
    elsif v in ('restart', 'drop') then -- drop: 한쪽(실제 또는 리허설)의 자료를 모두 지웁니다
      old := case when v = 'drop' then o ->> 'run' else p_run end;
      delete from public.starcrew_answers where run = old;
      delete from public.starcrew_votes where run = old;
      delete from public.starcrew_caps where run = old;
      if v = 'drop' then
        delete from public.starcrew_players where run = old;
        delete from public.starcrew_state where run = old;
      end if;
    elsif v = 'resurvey' then
      update public.starcrew_players set survey = null where run = p_run;
    elsif v in ('captain', 'cocaptain') then
      if p_run = 'live' then
        insert into public.starcrew_players (run, pid, knox_id) values (p_run, o ->> 'pid', o ->> 'pid') on conflict do nothing;
      end if;
      if v = 'captain' then
        select c.pid into old from public.starcrew_caps c where c.run = p_run and c.round = n and c.team_no = t and c.pos = 1;
        delete from public.starcrew_caps c where c.run = p_run and c.round = n and ((c.team_no = t and c.pos = 1) or c.pid = o ->> 'pid');
        if old is distinct from o ->> 'pid' then
          update public.starcrew_answers set alt = null, rank = null, info = null, aim = null, data = case when coalesce((o ->> 'wipe')::boolean, false) then null else data end
           where run = p_run and round = n and team_no = t;
        end if;
      end if;
      insert into public.starcrew_caps (run, round, team_no, pos, pid) values (p_run, n, t, case v when 'captain' then 1 else 2 end, o ->> 'pid') on conflict do nothing;
    elsif v = 'answer' then
      -- 가짜 참가자(pid 있음)는 이미 낸 답을 덮지 않고, 진행자의 대리 입력은 덮습니다
      insert into public.starcrew_answers (run, round, team_no, data, pid) values (p_run, n, t, o -> 'data', o ->> 'pid')
      on conflict (run, round, team_no) do update set data = excluded.data, pid = excluded.pid where excluded.pid is null or public.starcrew_answers.data is null;
    elsif v = 'rank' then
      insert into public.starcrew_answers (run, round, team_no, rank) values (p_run, n, t, o -> 'rank')
      on conflict (run, round, team_no) do update set rank = excluded.rank where public.starcrew_answers.rank is null;
    elsif v = 'aim' then
      insert into public.starcrew_answers (run, round, team_no, aim) values (p_run, n, t, (o ->> 'aim')::integer)
      on conflict (run, round, team_no) do update set aim = excluded.aim where public.starcrew_answers.aim is null;
    elsif v = 'vote' then
      insert into public.starcrew_votes (run, round, pid, team_no) values (p_run, n, o ->> 'pid', t) on conflict do nothing;
    elsif v = 'sign' then
      insert into public.starcrew_players (run, pid, knox_id, sign) values (p_run, o ->> 'pid', case when p_run = 'live' then o ->> 'pid' end, (o ->> 'sign')::integer)
      on conflict (run, pid) do update set sign = excluded.sign;
    elsif v = 'survey' then
      update public.starcrew_players set survey = o -> 'survey' where run = p_run and pid = o ->> 'pid';
    elsif v = 'unlink' then
      update public.starcrew_players set token = null, last_seen = null where run = p_run and pid = o ->> 'pid';
    elsif v = 'bot' then
      insert into public.starcrew_players (run, pid, name, team_no, sign) values ('rehearsal', o ->> 'pid', o ->> 'name', t, (o ->> 'sign')::integer);
    else
      raise exception 'starcrew: 모르는 저장 동작 %', v;
    end if;
  end loop;
  if p_state is not null then
    insert into public.starcrew_state (run, rev, state) values (p_run, 1, p_state)
    on conflict (run) do update set state = excluded.state, rev = public.starcrew_state.rev + 1, updated_at = now();
    update public.sessions s set module_state = s.module_state || jsonb_build_object('starcrew', p_public)
     where s.id = p_id returning to_jsonb(s) into out;
  else
    select to_jsonb(s) into out from public.sessions s where s.id = p_id;
  end if;
  return out;
end;
$$;

-- 5) 함수 실행 권한 --------------------------------------------------------

revoke all on function
  public.starcrew_pub(), public.starcrew_open(jsonb), public.starcrew_people(text), public.starcrew_team_name(text, integer), public.starcrew_team(text, integer, integer),
  public.starcrew_can(text, integer, integer, integer, text), public.starcrew_valid(text, jsonb, jsonb, integer),
  public.starcrew_claim(text, text, text), public.starcrew_enter(text, text, integer),
  public.wc_starcrew_me(text, text), public.wc_starcrew_sign(text, text, integer), public.wc_starcrew_survey(text, text, jsonb),
  public.wc_starcrew_captain(text, text, integer, boolean), public.wc_starcrew_answer(text, text, integer, jsonb, boolean),
  public.wc_starcrew_rank(text, text, integer, jsonb), public.wc_starcrew_skill(text, text, integer, integer, integer, integer),
  public.wc_starcrew_vote(text, text, integer, integer), public.wc_starcrew_board(),
  public.admin_starcrew_load(text), public.admin_starcrew_save(uuid, text, integer, jsonb, jsonb, jsonb)
from public, anon, authenticated;

grant execute on function
  public.wc_starcrew_me(text, text), public.wc_starcrew_sign(text, text, integer), public.wc_starcrew_survey(text, text, jsonb),
  public.wc_starcrew_captain(text, text, integer, boolean), public.wc_starcrew_answer(text, text, integer, jsonb, boolean),
  public.wc_starcrew_rank(text, text, integer, jsonb), public.wc_starcrew_skill(text, text, integer, integer, integer, integer),
  public.wc_starcrew_vote(text, text, integer, integer), public.wc_starcrew_board()
to anon, authenticated, service_role;

grant execute on function
  public.starcrew_pub(), public.starcrew_open(jsonb), public.starcrew_people(text), public.starcrew_team_name(text, integer),
  public.admin_starcrew_load(text), public.admin_starcrew_save(uuid, text, integer, jsonb, jsonb, jsonb)
to service_role;
