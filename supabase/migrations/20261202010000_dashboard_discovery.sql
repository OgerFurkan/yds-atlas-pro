begin;

-- A target row proves activity or an explicit setting change from this migration forward.
-- The existing completed_goal_days receipt remains the immutable authority for completion.
create table public.atlas_dashboard_targets (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  goal integer not null check (goal between 10 and 100 and goal % 10 = 0),
  primary key (user_id, day)
);
alter table public.atlas_dashboard_targets enable row level security;
revoke all on public.atlas_dashboard_targets from public, anon, authenticated, service_role;
grant select on public.atlas_dashboard_targets to authenticated;
create policy atlas_dashboard_targets_read on public.atlas_dashboard_targets for select to authenticated
  using (user_id = (select auth.uid()) and (select public.atlas_live_session()));
create index atlas_dashboard_word_created on public.words (user_id, created_at);
create schema atlas_dashboard_private;
revoke all on schema atlas_dashboard_private from public, anon, authenticated, service_role;

create function atlas_dashboard_private.record_target() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  current_day date := (now() at time zone 'Europe/Istanbul')::date;
  effective_goal integer;
begin
  if tg_table_name = 'profiles' then
    effective_goal := new.daily_goal;
  else
    if new.day <> current_day then return new; end if;
    select p.daily_goal into effective_goal from public.profiles p where p.user_id = new.user_id;
    effective_goal := coalesce(effective_goal, 20);
  end if;
  insert into public.atlas_dashboard_targets(user_id, day, goal)
    values (new.user_id, current_day, effective_goal)
    on conflict (user_id, day) do update set goal = excluded.goal;
  return new;
end;
$$;
revoke all on function atlas_dashboard_private.record_target() from public, anon, authenticated, service_role;
create trigger atlas_dashboard_target_profile_insert after insert on public.profiles
  for each row execute function atlas_dashboard_private.record_target();
create trigger atlas_dashboard_target_goal after update of daily_goal on public.profiles
  for each row when (old.daily_goal is distinct from new.daily_goal)
  execute function atlas_dashboard_private.record_target();
create trigger atlas_dashboard_target_progress after insert on public.daily_word_completions
  for each row execute function atlas_dashboard_private.record_target();

create function public.atlas_dashboard(p_month date default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  today date := (now() at time zone 'Europe/Istanbul')::date;
  month_begin date := coalesce(p_month, date_trunc('month', today)::date);
  month_end date := (month_begin + interval '1 month')::date;
  monday date := date_trunc('week', today)::date;
begin
  if owner_id is null or public.atlas_live_session() is not true then raise insufficient_privilege; end if;
  if extract(day from month_begin) <> 1 or month_begin > today
      or month_begin < date '1900-01-01' then raise invalid_parameter_value; end if;
  return (
    with known as (
      select g.day from public.completed_goal_days g where g.user_id = owner_id and g.day <= today
    ), runs as (
      select max(day) as ending, count(*) as length
      from (select day, day - row_number() over (order by day)::integer as island from known) numbered
      group by island
    ), chosen_days as (
      select (month_begin + offset_days)::date as day
      from generate_series(0, month_end-month_begin-1) offset_days
      union
      select monday + offset_days from generate_series(0,6) offset_days
    ), states as (
      select d.day, case when d.day > today then 'future' when k.day is not null then 'completed'
        when t.day is not null or d.day = today then 'incomplete' else 'unknown' end as state
      from chosen_days d left join known k on k.day = d.day
      left join public.atlas_dashboard_targets t on t.user_id = owner_id and t.day = d.day
    ), library as (
      select count(*) as total, count(*) filter (where w.score < 40) as hard,
        count(*) filter (where w.score >= 40 and w.score < 80) as review,
        count(*) filter (where w.score >= 80) as learned,
        min(w.created_at) as earliest
      from public.words w where w.user_id = owner_id
    )
    select jsonb_build_object(
      'version',1, 'owner',owner_id, 'today',today, 'month',month_begin,
      'earliestMonth', date_trunc('month', least(today - interval '1 year',
        (select min(day) from known), (select min(t.day) from public.atlas_dashboard_targets t where t.user_id=owner_id),
        (select min(c.day) from public.daily_word_completions c where c.user_id=owner_id),
        library.earliest at time zone 'Europe/Istanbul'))::date,
      'goal',coalesce((select p.daily_goal from public.profiles p where p.user_id=owner_id),20),
      'todayCount',(select count(*) from public.daily_word_completions c where c.user_id=owner_id and c.day=today),
      'current',coalesce((select max(length) from runs where ending >= today-1),0),
      'longest',(select max(length) from runs),
      'days',(select jsonb_object_agg(day, state) from states),
      'completed',(select count(*) from states where day >= month_begin and day < month_end and state='completed'),
      'known',(select count(*) from states where day >= month_begin and day < month_end and
        (state='completed' or state='incomplete' and day < today)),
      'practiced',(select nullif(count(distinct c.word_id),0) from public.daily_word_completions c
        where c.user_id=owner_id and c.day >= month_begin and c.day < month_end and c.day <= today),
      'added',(select count(*) from public.words w where w.user_id=owner_id
        and w.created_at >= month_begin::timestamp at time zone 'Europe/Istanbul'
        and w.created_at < least(month_end,today+1)::timestamp at time zone 'Europe/Istanbul'
        and w.created_at <= now()),
      'counts',jsonb_build_object('total',library.total,'hard',library.hard,'review',library.review,'learned',library.learned)
    ) from library
  );
end;
$$;
revoke all on function public.atlas_dashboard(date) from public, anon, authenticated, service_role;
grant execute on function public.atlas_dashboard(date) to authenticated;

create schema atlas_discovery_private;
revoke all on schema atlas_discovery_private from public, anon, authenticated, service_role;
create table atlas_discovery_private.packages (
  day date primary key,
  version integer not null check (version between 1 and 99),
  id text not null unique,
  origin text not null check (origin in ('pool','scheduled')),
  document jsonb not null check (jsonb_typeof(document)='object'),
  check (id = 'discovery-' || to_char(day,'YYYY-MM-DD') || '-v' || version::text)
);
create table atlas_discovery_private.answers (
  owner uuid not null references auth.users(id) on delete cascade,
  day date not null references atlas_discovery_private.packages(day),
  choice integer not null check (choice between 0 and 3),
  primary key(owner, day)
);
create table atlas_discovery_private.jobs (
  day date primary key,
  version integer not null check (version between 1 and 99),
  lease uuid,
  expires_at timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 2)
);
alter table atlas_discovery_private.packages enable row level security;
alter table atlas_discovery_private.answers enable row level security;
alter table atlas_discovery_private.jobs enable row level security;
revoke all on all tables in schema atlas_discovery_private from public, anon, authenticated, service_role;

create function public.atlas_discovery_document(p_day date, p_recent boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
  select case when p_recent then (
    select coalesce(jsonb_agg(p.document order by p.day),'[]'::jsonb) from atlas_discovery_private.packages p
    where p.day >= p_day - 30 and p.day < p_day
  ) else (
    select jsonb_build_object('origin',p.origin,'content',p.document) from atlas_discovery_private.packages p where p.day=p_day
  ) end
$$;
create function public.atlas_discovery_publish(p_day date,p_version integer,p_document jsonb,p_lease uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare earliest date := (now() at time zone 'UTC' + interval '14 hours')::date;
begin
  if p_day < earliest-2 or p_day > earliest+7 or p_version not between 1 and 99
    or p_document->>'day' is distinct from to_char(p_day,'YYYY-MM-DD')
    or p_document->>'version' is distinct from p_version::text
    or p_document->>'id' is distinct from 'discovery-'||to_char(p_day,'YYYY-MM-DD')||'-v'||p_version
  then raise invalid_parameter_value; end if;
  if p_lease is not null then
    if p_day <= earliest or not exists (
      select 1 from atlas_discovery_private.jobs j where j.day=p_day and j.version=p_version
        and j.lease=p_lease and j.expires_at > clock_timestamp() for update
    ) then return false; end if;
  end if;
  insert into atlas_discovery_private.packages(day,version,id,origin,document)
  values (p_day,p_version,p_document->>'id',case when p_lease is null then 'pool' else 'scheduled' end,p_document)
  on conflict(day) do nothing;
  return found;
end;
$$;
create function public.atlas_discovery_job(p_day date,p_version integer,p_action text,p_lease uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  earliest date := (now() at time zone 'UTC' + interval '14 hours')::date;
  result uuid;
begin
  if p_day <= earliest or p_day > earliest+7 or p_version not between 1 and 99 then return null; end if;
  case p_action
    when 'claim' then
      insert into atlas_discovery_private.jobs as j(day,version,lease,expires_at)
      values(p_day,p_version,gen_random_uuid(),clock_timestamp()+interval '30 seconds')
      on conflict(day) do update set version=excluded.version, lease=excluded.lease, expires_at=excluded.expires_at
        where (j.lease is null or j.expires_at <= clock_timestamp()) and j.attempts < 2
      returning lease into result;
    when 'reserve' then
      update atlas_discovery_private.jobs j set attempts=attempts+1
      where j.day=p_day and j.version=p_version and j.lease=p_lease
        and j.expires_at > clock_timestamp() and j.attempts < 2 returning lease into result;
    when 'release' then
      update atlas_discovery_private.jobs j set lease=null,expires_at=null
      where j.day=p_day and j.version=p_version and j.lease=p_lease;
    else raise invalid_parameter_value;
  end case;
  return result;
end;
$$;
revoke all on function public.atlas_discovery_document(date,boolean),
  public.atlas_discovery_publish(date,integer,jsonb,uuid),
  public.atlas_discovery_job(date,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.atlas_discovery_document(date,boolean),
  public.atlas_discovery_publish(date,integer,jsonb,uuid),
  public.atlas_discovery_job(date,integer,text,uuid) to service_role;

create function public.atlas_discovery_answer(p_day date,p_id text,p_choice integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owner_id uuid := auth.uid();
  earliest date := (now() at time zone 'UTC' + interval '14 hours')::date;
  answer integer;
  question jsonb;
  inserted boolean := false;
begin
  if owner_id is null or public.atlas_live_session() is not true then raise insufficient_privilege; end if;
  if p_day > earliest or p_day < earliest-32 or (p_choice is not null and p_choice not between 0 and 3)
    then raise invalid_parameter_value; end if;
  select p.document->'question' into question from atlas_discovery_private.packages p where p.day=p_day and p.id=p_id;
  if question is null then raise sqlstate 'PT409'; end if;
  if p_choice is not null then
    insert into atlas_discovery_private.answers(owner,day,choice) values(owner_id,p_day,p_choice)
      on conflict(owner,day) do nothing;
    inserted := found;
  end if;
  select a.choice into answer from atlas_discovery_private.answers a where a.owner=owner_id and a.day=p_day;
  if answer is null then return null; end if;
  return jsonb_build_object('id',p_id,'choice',answer,'question',question,'new',inserted);
end;
$$;
revoke all on function public.atlas_discovery_answer(date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.atlas_discovery_answer(date,text,integer) to authenticated;

commit;
