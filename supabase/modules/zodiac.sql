-- =====================================================================
-- 아이스브레이킹 「별자리 탐정」
-- core.sql 을 실행한 다음 SQL Editor 에 통째로 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다. 입력한 생일과 진행 상태는 지우지 않습니다.
--
-- run: 'live' 실제 게임 / 'rehearsal' 리허설. 두 자료는 서로 섞이지 않습니다.
-- 생일과 추리는 여기에만 있고, 공개 키로는 아래 wc_zodiac_ 함수가 돌려주는 것만 볼 수 있습니다.
-- =====================================================================

-- 1) 테이블 -------------------------------------------------------------

create table if not exists public.zodiac_state (
  run        text primary key check (run in ('live', 'rehearsal')),
  rev        integer not null default 0,
  state      jsonb not null,               -- 문제, 정답, 카드 지정 여부 등 진행자만 아는 것까지
  updated_at timestamptz not null default now()
);

create table if not exists public.zodiac_players (
  run       text not null check (run in ('live', 'rehearsal')),
  pid       text not null,                 -- 실제 게임은 Knox ID, 리허설은 bot.001
  uid       uuid not null default gen_random_uuid() unique, -- 휴대폰에는 Knox ID 대신 이 번호를 보냅니다
  knox_id   text references public.participants (knox_id) on delete cascade on update cascade,
  name      text,                          -- 리허설에서만 씁니다. 실제 이름과 조는 participants 에서 읽습니다
  team_no   integer,
  month     integer check (month between 1 and 12),
  day       integer check (day between 1 and 31),
  token     text,                          -- 처음 들어온 휴대폰의 표시(해시)
  last_seen timestamptz,
  primary key (run, pid),
  check ((month is null) = (day is null))
);
create index if not exists zodiac_players_knox_idx on public.zodiac_players (knox_id);

create table if not exists public.zodiac_answers (
  run     text not null,
  round   integer not null,
  team_no integer not null,
  a       boolean not null,
  chip    integer not null check (chip in (1, 2, 4)),   -- 4 = 올인
  pid     text,                                         -- 비어 있으면 진행자가 대신 입력
  primary key (run, round, team_no)
);

create table if not exists public.zodiac_guesses (
  run    text not null,
  pid    text not null,
  target text not null,
  sign   integer not null check (sign between 0 and 11),
  primary key (run, pid, target),
  foreign key (run, pid) references public.zodiac_players (run, pid) on delete cascade on update cascade,
  foreign key (run, target) references public.zodiac_players (run, pid) on delete cascade on update cascade
);

create table if not exists public.zodiac_hints (
  run     text not null,
  round   integer not null,
  team_no integer not null,
  label   text not null,
  count   integer not null,
  primary key (run, round, team_no)
);

alter table public.zodiac_state   enable row level security;
alter table public.zodiac_players enable row level security;
alter table public.zodiac_answers enable row level security;
alter table public.zodiac_guesses enable row level security;
alter table public.zodiac_hints   enable row level security;
revoke all on public.zodiac_state, public.zodiac_players, public.zodiac_answers, public.zodiac_guesses, public.zodiac_hints from public, anon, authenticated;
grant all on public.zodiac_state, public.zodiac_players, public.zodiac_answers, public.zodiac_guesses, public.zodiac_hints to service_role;

-- 2) 안에서만 쓰는 도우미 --------------------------------------------------

-- 별자리 번호: 0 양자리 … 11 물고기자리. 원소는 번호 % 4 (불, 흙, 바람, 물)
create or replace function public.zodiac_sign(m integer, d integer)
returns integer language sql immutable set search_path = '' as $$
  select case when m is null then null
    when m * 100 + d between 321 and 419 then 0   when m * 100 + d between 420 and 520 then 1
    when m * 100 + d between 521 and 621 then 2   when m * 100 + d between 622 and 722 then 3
    when m * 100 + d between 723 and 822 then 4   when m * 100 + d between 823 and 922 then 5
    when m * 100 + d between 923 and 1022 then 6  when m * 100 + d between 1023 and 1122 then 7
    when m * 100 + d between 1123 and 1221 then 8 when m * 100 + d between 120 and 218 then 10
    when m * 100 + d between 219 and 320 then 11  else 9 end;
$$;

-- 모두에게 공개된 진행 상태
create or replace function public.zodiac_pub()
returns jsonb language sql stable set search_path = '' as $$
  select s.module_state -> 'zodiac' from public.sessions s order by s.created_at limit 1;
$$;

-- 제출할 수 있는 시간인지. 네트워크 지연을 생각해 1초를 더 받습니다.
create or replace function public.zodiac_open(pub jsonb)
returns boolean language sql volatile set search_path = '' as $$
  select coalesce(jsonb_typeof(pub -> 'left') = 'number'
    or (jsonb_typeof(pub -> 'ends') = 'number' and extract(epoch from clock_timestamp()) * 1000 <= (pub ->> 'ends')::numeric + 1000), false);
$$;

create or replace function public.zodiac_people(p_run text)
returns table (pid text, uid uuid, name text, team_no integer, team_name text, staff boolean, m integer, d integer, token text, last_seen timestamptz)
language sql stable set search_path = '' as $$
  select p.knox_id, z.uid, p.name, p.team_no, t.name, coalesce(t.is_staff, false), z.month, z.day, z.token, z.last_seen
    from public.participants p
    left join public.teams t on t.team_no = p.team_no
    left join public.zodiac_players z on z.run = 'live' and z.pid = p.knox_id
   where p_run = 'live'
  union all
  select z.pid, z.uid, z.name, z.team_no, z.team_no || '조', false, z.month, z.day, z.token, z.last_seen
    from public.zodiac_players z where p_run = 'rehearsal' and z.run = 'rehearsal';
$$;

-- 이 휴대폰이 누구인지. 처음 들어온 휴대폰을 기억하고, 다른 휴대폰이면 null 을 돌려줍니다.
create or replace function public.zodiac_claim(p_run text, p_knox_id text, p_token text)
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
    -- 리허설: 가짜 참가자 한 명의 자리를 맡습니다
    update public.zodiac_players set last_seen = now() where run = 'rehearsal' and token = h returning pid into out;
    if out is null then
      update public.zodiac_players set token = h, last_seen = now()
       where run = 'rehearsal' and pid = (select z.pid from public.zodiac_players z where z.run = 'rehearsal' and z.token is null
                                           order by z.team_no, z.pid limit 1 for update skip locked)
      returning pid into out;
    end if;
    return out;
  end if;
  insert into public.zodiac_players (run, pid, knox_id) values ('live', v, v) on conflict do nothing;
  update public.zodiac_players set token = h, last_seen = now()
   where run = 'live' and pid = v and (token is null or token = h) returning pid into out;
  return out;
end;
$$;

-- 3) 참가자용 함수 --------------------------------------------------------

-- 내 화면에 필요한 것만. 다른 사람의 별자리는 진행자가 공개한 것만 들어 있습니다.
create or replace function public.wc_zodiac_me(p_knox_id text, p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pub jsonb := public.zodiac_pub();
  st jsonb;
  who text;
  me record;
  phase text := pub ->> 'phase';
  n integer := coalesce((pub ->> 'round')::integer, 0);
  shown integer := coalesce((pub ->> 'revealed')::integer, 0);
  lucky integer := (pub -> 'lucky' ->> 'sign')::integer;
  rep text;
  out jsonb;
begin
  out := jsonb_build_object('now', floor(extract(epoch from clock_timestamp()) * 1000));
  if pub is null then
    return out || '{"status":"none"}'::jsonb;
  end if;
  if pub ->> 'run' = 'live' then
    select p.team_no, coalesce(t.is_staff, false) as staff into me
      from public.participants p left join public.teams t on t.team_no = p.team_no
     where p.knox_id = lower(btrim(coalesce(p_knox_id, '')));
    if me.team_no is null then
      return out || '{"status":"noteam"}'::jsonb;
    elsif me.staff and not (pub ->> 'staff')::boolean then
      return out || '{"status":"staff"}'::jsonb;
    end if;
  end if;
  who := public.zodiac_claim(pub ->> 'run', p_knox_id, p_token);
  if who is null then
    return out || jsonb_build_object('status', case when pub ->> 'run' = 'live' then 'blocked' else 'full' end);
  end if;
  select * into me from public.zodiac_people(pub ->> 'run') x where x.pid = who;
  select s.state into st from public.zodiac_state s where s.run = pub ->> 'run';
  out := out || jsonb_build_object('status', 'ok', 'name', me.name, 'team_no', me.team_no, 'team_name', me.team_name,
    'birth', case when me.m is null then null else jsonb_build_object('m', me.m, 'd', me.d) end,
    'sign', public.zodiac_sign(me.m, me.d));

  if phase in ('QUESTION', 'LOCKED', 'ANSWER') then
    rep := st -> 'r' -> n::text -> 'reps' ->> me.team_no::text;
    out := out || jsonb_build_object(
      'is_rep', coalesce(rep = who, false),
      'rep', (select x.name from public.zodiac_people(pub ->> 'run') x where x.pid = rep),
      'answer', (select jsonb_build_object('a', a.a, 'chip', a.chip) from public.zodiac_answers a
                  where a.run = pub ->> 'run' and a.round = n and a.team_no = me.team_no),
      'hint', (select jsonb_build_object('label', h.label, 'count', h.count) from public.zodiac_hints h
                where h.run = pub ->> 'run' and h.round = n and h.team_no = me.team_no));
  elsif phase = 'FINAL_GUESS' and me.m is not null then
    out := out || jsonb_build_object('mates', coalesce((
      select jsonb_agg(jsonb_build_object('uid', x.uid, 'sign', g.sign,
               'name', case when x.same > 1 or x.name = me.name then x.name || '(' || x.pid || ')' else x.name end) order by x.name, x.pid)
        from (select y.*, count(*) over (partition by y.name) as same from public.zodiac_people(pub ->> 'run') y where y.team_no = me.team_no and y.pid <> who and y.m is not null) x
        left join public.zodiac_guesses g on g.run = pub ->> 'run' and g.pid = who and g.target = x.pid), '[]'::jsonb));
  end if;

  if phase in ('LUCKY', 'SIGN_REVEAL', 'RESULTS') and me.m is not null then
    -- 이미 공개된 별자리의 조원만 보냅니다
    out := out || (
      select jsonb_build_object(
        'reveals', coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'sign', r.sign, 'guess', r.guess, 'points', r.points) order by r.sign, r.name), '[]'::jsonb),
        'score', coalesce(sum(r.points), 0) + case when lucky is not null and lucky = public.zodiac_sign(me.m, me.d) then 3 else 0 end)
      from (select x.name, public.zodiac_sign(x.m, x.d) as sign, g.sign as guess,
                   case when g.sign = public.zodiac_sign(x.m, x.d) then 2 + case when g.sign = lucky then 1 else 0 end
                        when g.sign % 4 = public.zodiac_sign(x.m, x.d) % 4 then 1 else 0 end as points
              from public.zodiac_guesses g join public.zodiac_people(pub ->> 'run') x on x.pid = g.target
             where g.run = pub ->> 'run' and g.pid = who and x.team_no = me.team_no and x.m is not null
               and public.zodiac_sign(x.m, x.d) < shown) r);
  end if;
  if phase = 'RESULTS' then
    out := out || jsonb_build_object('caught', (
      select count(*) from public.zodiac_guesses g join public.zodiac_people(pub ->> 'run') x on x.pid = g.pid
       where g.run = pub ->> 'run' and g.target = who and x.team_no = me.team_no and x.m is not null and g.sign = public.zodiac_sign(me.m, me.d)));
  end if;
  return out;
end;
$$;

-- 제출 함수들이 함께 쓰는 확인. 진행자가 단계를 넘기는 것과 겹치지 않게 잠급니다.
create or replace function public.zodiac_enter(p_knox_id text, p_token text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  pub jsonb;
  who text;
  me record;
begin
  perform 1 from public.sessions for share;
  pub := public.zodiac_pub();
  if pub is null then
    raise exception '아직 게임을 준비하고 있어요';
  end if;
  who := public.zodiac_claim(pub ->> 'run', p_knox_id, p_token);
  if who is null then
    raise exception '다른 휴대폰에서 이미 참여 중이에요. 진행자에게 문의해 주세요';
  end if;
  select * into me from public.zodiac_people(pub ->> 'run') x where x.pid = who;
  if me.team_no is null or (me.staff and not (pub ->> 'staff')::boolean) then
    raise exception '게임에 참가하는 조가 아니에요';
  end if;
  return pub || jsonb_build_object('who', who, 'my_team', me.team_no, 'born', me.m is not null);
end;
$$;

create or replace function public.wc_zodiac_birth(p_knox_id text, p_token text, p_month integer, p_day integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.zodiac_enter(p_knox_id, p_token);
begin
  if p_month is null or p_day is null or p_month not between 1 and 12
     or p_day not between 1 and (array[31,29,31,30,31,30,31,31,30,31,30,31])[p_month] then
    raise exception '날짜를 확인해 주세요';
  end if;
  if c ->> 'phase' in ('FINAL_GUESS', 'LUCKY', 'SIGN_REVEAL', 'RESULTS') then
    raise exception '이제는 입력할 수 없어요. 진행자에게 문의해 주세요';
  elsif c ->> 'phase' <> 'LOBBY' and (c ->> 'born')::boolean then
    raise exception '게임이 시작되어 바꿀 수 없어요. 진행자에게 문의해 주세요';
  end if;
  update public.zodiac_players set month = p_month, day = p_day where run = c ->> 'run' and pid = c ->> 'who';
  return public.wc_zodiac_me(p_knox_id, p_token);
end;
$$;

create or replace function public.wc_zodiac_answer(p_knox_id text, p_token text, p_round integer, p_answer boolean, p_chip integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.zodiac_enter(p_knox_id, p_token);
  chip integer := p_chip;
begin
  if c ->> 'phase' <> 'QUESTION' or (c ->> 'round')::integer is distinct from p_round or not public.zodiac_open(c) then
    raise exception '제출이 마감되었어요';
  end if;
  if (select s.state -> 'r' -> p_round::text -> 'reps' ->> (c ->> 'my_team') from public.zodiac_state s where s.run = c ->> 'run') is distinct from c ->> 'who' then
    raise exception '이번 라운드의 대표만 제출할 수 있어요';
  end if;
  if c ->> 'card' = 'storm' then chip := 2; end if;
  if p_answer is null or chip is null or chip not in (1, 2, 4) then
    raise exception '답과 베팅을 골라 주세요';
  end if;
  if chip = 4 and not (c -> 'allin') @> to_jsonb((c ->> 'my_team')::integer) then
    raise exception '올인은 이미 썼어요';
  end if;
  insert into public.zodiac_answers (run, round, team_no, a, chip, pid)
  values (c ->> 'run', p_round, (c ->> 'my_team')::integer, p_answer, chip, c ->> 'who')
  on conflict (run, round, team_no) do update set a = excluded.a, chip = excluded.chip, pid = excluded.pid;
  return public.wc_zodiac_me(p_knox_id, p_token);
end;
$$;

-- 익명 집계권: 먼저 쓴 사람의 질문 하나만 저장되고, 숫자만 조원에게 보입니다.
create or replace function public.wc_zodiac_hint(p_knox_id text, p_token text, p_round integer, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.zodiac_enter(p_knox_id, p_token);
  k text := split_part(p_kind, ':', 1);
  v text := split_part(p_kind, ':', 2);
  title text;
  n integer;
begin
  if c ->> 'phase' <> 'QUESTION' or (c ->> 'round')::integer is distinct from p_round or c ->> 'card' is distinct from 'luck' or not public.zodiac_open(c) then
    raise exception '지금은 집계권을 쓸 수 없어요';
  end if;
  title := case
    when p_kind = 'h1' then '상반기(1~6월) 생일' when p_kind = 'oddm' then '홀수 달 생일' when p_kind = 'd15' then '생일의 ''일''이 15 이하'
    when k = 'el' and v in ('0', '1', '2', '3') then (array['불', '흙', '바람', '물'])[v::integer + 1] || ' 원소'
    when p_kind = 'se:spring' then '봄(3~5월) 생일' when p_kind = 'se:summer' then '여름(6~8월) 생일'
    when p_kind = 'se:autumn' then '가을(9~11월) 생일' when p_kind = 'se:winter' then '겨울(12~2월) 생일' end;
  if title is null then
    raise exception '질문을 골라 주세요';
  end if;
  -- 이번 문제의 정답을 계산하는 사람들과 같은 사람들을 셉니다
  select count(*) into n
    from public.zodiac_people(c ->> 'run') x
   where x.team_no = (c ->> 'my_team')::integer and x.m is not null
     and (select s.state -> 'r' -> p_round::text -> 'members' from public.zodiac_state s where s.run = c ->> 'run') ? x.pid
     and case when p_kind = 'h1' then x.m <= 6 when p_kind = 'oddm' then x.m % 2 = 1 when p_kind = 'd15' then x.d <= 15
              when k = 'el' then public.zodiac_sign(x.m, x.d) % 4 = v::integer
              when v = 'spring' then x.m in (3, 4, 5) when v = 'summer' then x.m in (6, 7, 8)
              when v = 'autumn' then x.m in (9, 10, 11) else x.m in (12, 1, 2) end;
  insert into public.zodiac_hints (run, round, team_no, label, count)
  values (c ->> 'run', p_round, (c ->> 'my_team')::integer, title, n) on conflict do nothing;
  if not found then
    raise exception '우리 조 집계권은 이미 썼어요';
  end if;
  return public.wc_zodiac_me(p_knox_id, p_token);
end;
$$;

create or replace function public.wc_zodiac_guess(p_knox_id text, p_token text, p_uid uuid, p_sign integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := public.zodiac_enter(p_knox_id, p_token);
  goal text;
begin
  if c ->> 'phase' <> 'FINAL_GUESS' or not public.zodiac_open(c) then
    raise exception '추리가 마감되었어요';
  end if;
  if not (c ->> 'born')::boolean then
    raise exception '생일을 입력한 사람만 참여할 수 있어요';
  end if;
  if p_sign is null or p_sign not between 0 and 11 then
    raise exception '별자리를 골라 주세요';
  end if;
  select x.pid into goal from public.zodiac_people(c ->> 'run') x
   where x.uid = p_uid and x.team_no = (c ->> 'my_team')::integer and x.pid <> c ->> 'who' and x.m is not null;
  if goal is null then
    raise exception '우리 조원만 고를 수 있어요';
  end if;
  insert into public.zodiac_guesses (run, pid, target, sign) values (c ->> 'run', c ->> 'who', goal, p_sign)
  on conflict (run, pid, target) do update set sign = excluded.sign;
  return public.wc_zodiac_me(p_knox_id, p_token);
end;
$$;

-- 발표 화면: 숫자만
create or replace function public.wc_zodiac_board()
returns jsonb language sql stable security definer set search_path = '' as $$
  with pub as (select public.zodiac_pub() as j),
  people as (select x.* from pub, public.zodiac_people(pub.j ->> 'run') x where x.team_no is not null and ((pub.j ->> 'staff')::boolean or not x.staff)),
  teams as (
    select p.team_no, max(p.team_name) as name, count(*) as total, count(p.token) as joined, count(p.m) as born from people p group by p.team_no)
  select jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('no', t.team_no, 'name', t.name, 'total', t.total, 'joined', t.joined, 'born', t.born,
        'sent', exists (select 1 from pub, public.zodiac_answers a where a.run = pub.j ->> 'run' and a.round = (pub.j ->> 'round')::integer and a.team_no = t.team_no)) order by t.team_no) from teams t), '[]'::jsonb),
    'guess_total', (select count(*) from people where m is not null),
    'guess_done', (select count(distinct g.pid) from pub, public.zodiac_guesses g join people p on p.pid = g.pid where g.run = pub.j ->> 'run'));
$$;

-- 4) 관리 서버 전용 함수 (Edge Function admin 만 부릅니다) --------------------

create or replace function public.admin_zodiac_load(p_run text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v text := coalesce(p_run, public.zodiac_pub() ->> 'run', 'live');
begin
  return jsonb_build_object(
    'run', v,
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'rev', coalesce((select s.rev from public.zodiac_state s where s.run = v), 0),
    'state', (select s.state from public.zodiac_state s where s.run = v),
    'teams', case when v = 'live' then coalesce((select jsonb_agg(jsonb_build_object('team_no', t.team_no, 'name', t.name, 'is_staff', t.is_staff) order by t.team_no) from public.teams t), '[]'::jsonb)
             else coalesce((select jsonb_agg(distinct jsonb_build_object('team_no', z.team_no, 'name', z.team_no || '조', 'is_staff', false)) from public.zodiac_players z where z.run = v), '[]'::jsonb) end,
    'people', coalesce((select jsonb_agg(jsonb_build_object('pid', x.pid, 'name', x.name, 'team_no', x.team_no, 'm', x.m, 'd', x.d, 'joined', x.token is not null,
                 'seen', floor(extract(epoch from clock_timestamp() - x.last_seen))) order by x.name, x.pid) from public.zodiac_people(v) x), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('round', a.round, 'team_no', a.team_no, 'a', a.a, 'chip', a.chip, 'pid', a.pid)) from public.zodiac_answers a where a.run = v), '[]'::jsonb),
    'guesses', coalesce((select jsonb_agg(jsonb_build_object('pid', g.pid, 'target', g.target, 'sign', g.sign)) from public.zodiac_guesses g where g.run = v), '[]'::jsonb),
    'hints', coalesce((select jsonb_agg(jsonb_build_object('round', h.round, 'team_no', h.team_no, 'label', h.label, 'count', h.count)) from public.zodiac_hints h where h.run = v), '[]'::jsonb));
end;
$$;

-- 진행 상태와 그에 딸린 변경을 한 덩어리로 저장합니다. p_state 가 null 이면 p_ops 만 처리합니다.
-- p_rev 가 지금 번호와 다르면(진행자 두 명이 동시에 누름) 저장하지 않습니다.
create or replace function public.admin_zodiac_save(p_id uuid, p_run text, p_rev integer, p_state jsonb, p_public jsonb, p_ops jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  o jsonb;
  v text;
  out jsonb;
begin
  perform 1 from public.sessions where id = p_id for update; -- 참가자의 제출과 순서를 맞춥니다
  if p_rev is not null and p_rev <> coalesce((select s.rev from public.zodiac_state s where s.run = p_run), 0) then
    raise exception 'zodiac_conflict';
  end if;
  for o in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    v := o ->> 'op';
    if v = 'clear' then
      delete from public.zodiac_answers where run = p_run and round = (o ->> 'round')::integer;
      delete from public.zodiac_hints where run = p_run and round = (o ->> 'round')::integer;
    elsif v = 'restart' then
      delete from public.zodiac_answers where run = p_run;
      delete from public.zodiac_hints where run = p_run;
      delete from public.zodiac_guesses where run = p_run;
    elsif v = 'drop' then -- 한쪽(실제 또는 리허설)의 자료를 모두 지웁니다
      delete from public.zodiac_answers where run = o ->> 'run';
      delete from public.zodiac_hints where run = o ->> 'run';
      delete from public.zodiac_guesses where run = o ->> 'run';
      delete from public.zodiac_players where run = o ->> 'run';
      delete from public.zodiac_state where run = o ->> 'run';
    elsif v = 'answer' then
      -- 가짜 참가자(pid 있음)는 이미 낸 답을 덮지 않고, 진행자의 대리 입력은 덮습니다
      insert into public.zodiac_answers (run, round, team_no, a, chip, pid)
      values (p_run, (o ->> 'round')::integer, (o ->> 'team_no')::integer, (o ->> 'a')::boolean, (o ->> 'chip')::integer, o ->> 'pid')
      on conflict (run, round, team_no) do update set a = excluded.a, chip = excluded.chip, pid = excluded.pid where excluded.pid is null;
    elsif v = 'birth' then
      insert into public.zodiac_players (run, pid, knox_id, month, day)
      values (p_run, o ->> 'pid', case when p_run = 'live' then o ->> 'pid' end, (o ->> 'm')::integer, (o ->> 'd')::integer)
      on conflict (run, pid) do update set month = excluded.month, day = excluded.day;
    elsif v = 'unlink' then
      update public.zodiac_players set token = null, last_seen = null where run = p_run and pid = o ->> 'pid';
    elsif v = 'guess' then
      insert into public.zodiac_guesses (run, pid, target, sign) values (p_run, o ->> 'pid', o ->> 'target', (o ->> 'sign')::integer)
      on conflict (run, pid, target) do update set sign = excluded.sign;
    elsif v = 'bot' then
      insert into public.zodiac_players (run, pid, name, team_no) values ('rehearsal', o ->> 'pid', o ->> 'name', (o ->> 'team_no')::integer);
    end if;
  end loop;
  if p_state is not null then
    insert into public.zodiac_state (run, rev, state) values (p_run, 1, p_state)
    on conflict (run) do update set state = excluded.state, rev = public.zodiac_state.rev + 1, updated_at = now();
    update public.sessions s set module_state = s.module_state || jsonb_build_object('zodiac', p_public)
     where s.id = p_id returning to_jsonb(s) into out;
  else
    select to_jsonb(s) into out from public.sessions s where s.id = p_id;
  end if;
  return out;
end;
$$;

-- 5) 함수 실행 권한 --------------------------------------------------------

revoke all on function
  public.zodiac_sign(integer, integer), public.zodiac_pub(), public.zodiac_open(jsonb), public.zodiac_people(text),
  public.zodiac_claim(text, text, text), public.zodiac_enter(text, text),
  public.wc_zodiac_me(text, text), public.wc_zodiac_birth(text, text, integer, integer),
  public.wc_zodiac_answer(text, text, integer, boolean, integer), public.wc_zodiac_hint(text, text, integer, text),
  public.wc_zodiac_guess(text, text, uuid, integer), public.wc_zodiac_board(),
  public.admin_zodiac_load(text), public.admin_zodiac_save(uuid, text, integer, jsonb, jsonb, jsonb)
from public, anon, authenticated;

grant execute on function
  public.wc_zodiac_me(text, text), public.wc_zodiac_birth(text, text, integer, integer),
  public.wc_zodiac_answer(text, text, integer, boolean, integer), public.wc_zodiac_hint(text, text, integer, text),
  public.wc_zodiac_guess(text, text, uuid, integer), public.wc_zodiac_board()
to anon, authenticated, service_role;

grant execute on function
  public.zodiac_sign(integer, integer), public.zodiac_pub(), public.zodiac_open(jsonb), public.zodiac_people(text),
  public.admin_zodiac_load(text), public.admin_zodiac_save(uuid, text, integer, jsonb, jsonb, jsonb)
to service_role;
