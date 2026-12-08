begin;
set local lock_timeout = '5s';

create role atlas_day_remover nologin noinherit;
grant atlas_day_remover to postgres with inherit false, set true;
create role atlas_day_removal_guard nologin noinherit;
grant atlas_day_removal_guard to postgres with inherit false, set true;
grant usage on schema public, atlas_account to atlas_day_remover;
grant execute on function public.atlas_live_session() to atlas_day_remover;

-- PostgREST sets the verified JWT for the authenticated caller. The existing
-- live-session gate validates it. The remover needs no access to managed Auth.
create function atlas_account.day_removal_owner() returns uuid
language sql stable security invoker set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid;
$$;
revoke all on function atlas_account.day_removal_owner() from public, anon, authenticated, service_role;
grant execute on function atlas_account.day_removal_owner() to atlas_day_remover;

create table atlas_account.day_removal_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  command_id uuid not null,
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  response jsonb not null,
  primary key (user_id, command_id)
);
alter table atlas_account.day_removal_receipts enable row level security;
revoke all on atlas_account.day_removal_receipts from public, anon, authenticated, service_role;
grant select, insert on atlas_account.day_removal_receipts to atlas_day_remover;
create policy own_day_removal_receipts on atlas_account.day_removal_receipts to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner())) with check (user_id = (select atlas_account.day_removal_owner()));

grant select(user_id, revision, document), update(document) on atlas_account.plans to atlas_day_remover;
create policy day_removal_plan on atlas_account.plans to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner())) with check (user_id = (select atlas_account.day_removal_owner()));
grant select(user_id, revision) on atlas_account.library_versions to atlas_day_remover;
create policy day_removal_library_revision on atlas_account.library_versions for select to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner()));
grant select(id, user_id), delete on public.words to atlas_day_remover;
create policy day_removal_word_read on public.words for select to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner()));
create policy day_removal_word_delete on public.words for delete to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner()));
grant select(user_id, completed_at, snapshot) on public.learning_sessions to atlas_day_remover;
create policy day_removal_legacy_read on public.learning_sessions for select to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner()));
grant select(user_id, status, expires_at) on atlas_account.online_assessments to atlas_day_remover;
create policy day_removal_online_read on atlas_account.online_assessments for select to atlas_day_remover
  using (user_id = (select atlas_account.day_removal_owner()));

create function public.atlas_preview_day_removal(p_day integer) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  plan_revision integer;
  library_revision bigint;
  word_rows jsonb;
begin
  if owner_id is null or not public.atlas_live_session() then raise insufficient_privilege; end if;
  if p_day is null or p_day not between 1 and 60 then raise invalid_parameter_value; end if;
  select revision into plan_revision from atlas_account.plans where user_id = owner_id;
  if plan_revision is null then raise sqlstate 'PT409'; end if;
  select revision into library_revision from atlas_account.library_versions where user_id = owner_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.word, 'updatedAt', w.updated_at) order by w.id), '[]')
    into word_rows
    from atlas_account.plans p cross join lateral jsonb_array_elements(p.document->'groups') g
    cross join lateral jsonb_array_elements_text(g->'words') ids(id)
    join public.words w on w.id = ids.id::uuid and w.user_id = owner_id
    where p.user_id = owner_id and (g->>'day')::integer = p_day;
  return jsonb_build_object('owner', owner_id, 'day', p_day, 'revision', plan_revision,
    'libraryRevision', coalesce(library_revision, 0)::text, 'words', word_rows);
end;
$$;
revoke all on function public.atlas_preview_day_removal(integer) from public, anon, authenticated, service_role;
grant execute on function public.atlas_preview_day_removal(integer) to authenticated;

create function public.atlas_remove_day_words(
  p_day integer, p_revision integer, p_library_revision bigint, p_command uuid, p_word_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  owner_id uuid := atlas_account.day_removal_owner();
  expected_ids uuid[];
  actual_ids uuid[];
  current_revision integer;
  current_document jsonb;
  library_revision bigint;
  request_hash bytea;
  prior_hash bytea;
  answer jsonb;
  removed integer;
begin
  if owner_id is null or not public.atlas_live_session() then raise insufficient_privilege; end if;
  if p_day is null or p_day not between 1 and 60 or p_revision is null or p_revision < 1
     or p_library_revision is null or p_library_revision < 0 or p_command is null
     or p_word_ids is null or cardinality(p_word_ids) not between 1 and 40 then
    raise invalid_parameter_value;
  end if;
  select array_agg(distinct id order by id) into expected_ids from unnest(p_word_ids) as input(id)
    where id is not null;
  if cardinality(expected_ids) is distinct from cardinality(p_word_ids) then
    raise invalid_parameter_value;
  end if;
  request_hash := sha256(convert_to(jsonb_build_array(p_day, p_revision, p_library_revision, expected_ids)::text, 'UTF8'));

  -- The assessment lock precedes the existing plan lock. Row contention aborts and leaves no receipt.
  if not pg_try_advisory_xact_lock(hashtextextended(owner_id::text, 901)) then raise sqlstate 'PT409'; end if;
  select fingerprint, response into prior_hash, answer from atlas_account.day_removal_receipts
    where user_id = owner_id and command_id = p_command;
  if found then
    if prior_hash is distinct from request_hash then raise sqlstate 'PT409'; end if;
    return answer;
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(owner_id::text, 512)) then raise sqlstate 'PT409'; end if;

  if exists (select from public.learning_sessions s where s.user_id = owner_id
             and s.completed_at is null and s.snapshot->>'discarded' is distinct from 'true')
     or exists (select from atlas_account.online_assessments s where s.user_id = owner_id
                and s.status = 'active' and s.expires_at > statement_timestamp()) then
    raise sqlstate 'PT422';
  end if;
  select revision, document into current_revision, current_document from atlas_account.plans where user_id = owner_id;
  select revision into library_revision from atlas_account.library_versions where user_id = owner_id;
  if current_revision is distinct from p_revision or coalesce(library_revision, 0) <> p_library_revision
    then raise sqlstate 'PT409'; end if;

  select array_agg(ids.id::uuid order by ids.id::uuid) into actual_ids
    from jsonb_array_elements(current_document->'groups') g
    cross join lateral jsonb_array_elements_text(g->'words') ids(id)
    where (g->>'day')::integer = p_day;
  if actual_ids is distinct from expected_ids or exists (
    select from jsonb_array_elements(current_document->'groups') g
    cross join lateral jsonb_array_elements_text(g->'words') ids(id)
    where (g->>'day')::integer <> p_day and ids.id::uuid = any(expected_ids)
  ) then raise sqlstate 'PT409'; end if;

  delete from public.words where user_id = owner_id and id = any(expected_ids);
  get diagnostics removed = row_count;
  if removed <> cardinality(expected_ids) then raise sqlstate 'PT409'; end if;
  -- Existing deletion triggers bump both revisions before these checks. A concurrent library change
  -- or an incomplete cascade aborts the entire command, including those trigger writes.
  select revision into library_revision from atlas_account.library_versions where user_id = owner_id;
  select revision, document into current_revision, current_document from atlas_account.plans where user_id = owner_id;
  if library_revision is distinct from p_library_revision + 1
     or current_revision is distinct from p_revision + 1
     or not exists (select from jsonb_array_elements(current_document->'groups') g
        where (g->>'day')::integer = p_day and g->'words' = '[]'::jsonb)
     then raise sqlstate 'PT409'; end if;
  update atlas_account.plans p set document = p.document || jsonb_build_object('groups',
    coalesce((select jsonb_agg(g.value order by g.ordinality)
      from jsonb_array_elements(p.document->'groups') with ordinality g
      where (g.value->>'day')::integer <> p_day), '[]'::jsonb))
    where p.user_id = owner_id returning document into current_document;
  if not found then raise sqlstate 'PT409'; end if;

  answer := jsonb_build_object('owner', owner_id, 'day', p_day, 'revision', current_revision,
    'libraryRevision', library_revision::text, 'plan', current_document, 'removed', removed);
  insert into atlas_account.day_removal_receipts values(owner_id, p_command, request_hash, answer);
  return answer;
exception when lock_not_available or deadlock_detected then
  raise sqlstate 'PT409';
end;
$$;
revoke all on function public.atlas_remove_day_words(integer, integer, bigint, uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.atlas_remove_day_words(integer, integer, bigint, uuid, uuid[]) to authenticated;
grant create on schema public to atlas_day_remover;
alter function public.atlas_remove_day_words(integer, integer, bigint, uuid, uuid[]) owner to atlas_day_remover;
revoke create on schema public from atlas_day_remover;

-- Old runtimes also pass through these guards. If deletion wins the lock, a stale
-- task payload cannot open a new assessment over words that no longer exist.
grant usage on schema public, atlas_account to atlas_day_removal_guard;
grant select(id, user_id) on public.words to atlas_day_removal_guard;
grant select(id, user_id, status) on atlas_account.online_assessments to atlas_day_removal_guard;
create policy day_removal_guard_words on public.words for select to atlas_day_removal_guard
  using (user_id = nullif(current_setting('atlas.day_removal_guard_owner', true), '')::uuid);
create policy day_removal_guard_assessments on atlas_account.online_assessments for select to atlas_day_removal_guard
  using (user_id = nullif(current_setting('atlas.day_removal_guard_owner', true), '')::uuid);

create function atlas_account.guard_day_removal_start() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  input_words jsonb;
  completed_online_bridge boolean := false;
  previous_scope text := current_setting('atlas.day_removal_guard_owner', true);
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 901));
  perform set_config('atlas.day_removal_guard_owner', new.user_id::text, true);
  if tg_table_name = 'online_assessments' then
    input_words := new.state->'words';
  else
    -- The online completion transaction legitimately records historical words that disappeared
    -- while the task was running. Only an already-complete private server row releases that bridge.
    completed_online_bridge := new.snapshot->>'phase' = 'complete' and exists (
      select from atlas_account.online_assessments s where s.user_id = new.user_id
        and s.id = new.id and s.status = 'complete'
    );
    input_words := new.snapshot->'words';
  end if;
  if not coalesce(completed_online_bridge, false) and (
     jsonb_typeof(input_words) is distinct from 'array' or jsonb_array_length(input_words) < 1
     or exists (select from jsonb_array_elements(input_words) w
       where not exists (select from public.words own where own.user_id = new.user_id and own.id = (w->>'id')::uuid)))
    then raise sqlstate 'PT409'; end if;
  perform set_config('atlas.day_removal_guard_owner', coalesce(previous_scope, ''), true);
  return new;
exception when lock_not_available then
  raise sqlstate 'PT409';
end;
$$;
revoke all on function atlas_account.guard_day_removal_start() from public, anon, authenticated, service_role;
create trigger guard_day_removal_legacy_start before insert on public.learning_sessions
  for each row when (new.completed_at is null and new.snapshot->>'discarded' is distinct from 'true')
  execute function atlas_account.guard_day_removal_start();
create trigger guard_day_removal_online_start before insert on atlas_account.online_assessments
  for each row when (new.status = 'active') execute function atlas_account.guard_day_removal_start();

grant create on schema atlas_account to atlas_day_removal_guard;
alter function atlas_account.guard_day_removal_start() owner to atlas_day_removal_guard;
revoke create on schema atlas_account from atlas_day_removal_guard;

revoke set option for atlas_day_remover, atlas_day_removal_guard from postgres;

commit;
