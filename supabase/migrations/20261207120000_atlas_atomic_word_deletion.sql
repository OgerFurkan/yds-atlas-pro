begin;
set local lock_timeout = '5s';

create role atlas_word_remover nologin noinherit;
grant atlas_word_remover to postgres with inherit false, set true;
grant usage on schema public, atlas_account to atlas_word_remover;
grant execute on function public.atlas_live_session() to atlas_word_remover;
grant select (id, user_id, updated_at), delete on public.words to atlas_word_remover;
grant select (user_id, completed_at, snapshot) on public.learning_sessions to atlas_word_remover;
grant select (id, user_id, status, expires_at) on atlas_account.online_assessments to atlas_word_remover;

create policy word_remover_read on public.words for select to atlas_word_remover
  using (user_id = nullif(current_setting('atlas.word_removal_owner', true), '')::uuid);
create policy word_remover_delete on public.words for delete to atlas_word_remover
  using (user_id = nullif(current_setting('atlas.word_removal_owner', true), '')::uuid);
create policy word_remover_legacy on public.learning_sessions for select to atlas_word_remover
  using (user_id = nullif(current_setting('atlas.word_removal_owner', true), '')::uuid);
create policy word_remover_online on atlas_account.online_assessments for select to atlas_word_remover
  using (user_id = nullif(current_setting('atlas.word_removal_owner', true), '')::uuid);

create function public.atlas_delete_words(p_items jsonb) returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  owner_id uuid := (claims->>'sub')::uuid;
  expected integer;
  removed integer;
  previous_scope text := current_setting('atlas.word_removal_owner', true);
begin
  if owner_id is null or claims->>'role' is distinct from 'authenticated'
     or claims->>'is_anonymous' = 'true' or not public.atlas_live_session() then
    raise insufficient_privilege;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise invalid_parameter_value; end if;
  expected := jsonb_array_length(p_items);
  if expected not between 1 and 500 then raise invalid_parameter_value; end if;
  if exists (select from jsonb_array_elements(p_items) i where jsonb_typeof(i) <> 'object') then
    raise invalid_parameter_value;
  end if;
  if exists (select from jsonb_array_elements(p_items) i where
       i - array['id','updatedAt'] <> '{}' or i->>'id' is null
       or coalesce(i->>'updatedAt', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$')
     or expected <> (select count(distinct (i->>'id')::uuid) from jsonb_array_elements(p_items) i) then
    raise invalid_parameter_value;
  end if;
  perform set_config('atlas.word_removal_owner', owner_id::text, true);
  -- Same order as day deletion. Both task insertion guards use the first lock.
  if not pg_try_advisory_xact_lock(hashtextextended(owner_id::text, 901))
     or not pg_try_advisory_xact_lock(hashtextextended(owner_id::text, 512)) then
    raise sqlstate 'PT409';
  end if;
  if exists (select from public.learning_sessions s where s.user_id = owner_id
             and s.completed_at is null and s.snapshot->>'discarded' is distinct from 'true')
     or exists (select from atlas_account.online_assessments s where s.user_id = owner_id
                and s.status = 'active' and s.expires_at > statement_timestamp()) then
    raise sqlstate 'PT422';
  end if;
  -- The API serializes revisions to milliseconds. The word update trigger advances
  -- by at least one millisecond. PostgreSQL rechecks this predicate after row contention.
  delete from public.words w
    using jsonb_to_recordset(p_items) as i(id uuid, "updatedAt" timestamptz)
    where w.user_id = owner_id and w.id = i.id
      and date_trunc('milliseconds', w.updated_at) = i."updatedAt";
  get diagnostics removed = row_count;
  if removed <> expected then raise sqlstate 'PT409'; end if;
  perform set_config('atlas.word_removal_owner', coalesce(previous_scope, ''), true);
  return removed;
exception when lock_not_available then
  raise sqlstate 'PT409';
end;
$$;

-- Ledger18 lacks the ledger22 start guards. Install equivalent guards only when
-- absent so a start racing a deletion cannot admit a snapshot of missing words.
create function atlas_account.guard_word_removal_start() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  input_words jsonb;
  previous_scope text := current_setting('atlas.word_removal_owner', true);
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 901));
  perform set_config('atlas.word_removal_owner', new.user_id::text, true);
  if tg_table_name = 'online_assessments' then
    input_words := new.state->'words';
  else
    if new.snapshot->>'phase' = 'complete' and exists (
      select from atlas_account.online_assessments s where s.user_id = new.user_id
        and s.id = new.id and s.status = 'complete'
    ) then
      perform set_config('atlas.word_removal_owner', coalesce(previous_scope, ''), true);
      return new;
    end if;
    input_words := new.snapshot->'words';
  end if;
  if jsonb_typeof(input_words) is distinct from 'array' or jsonb_array_length(input_words) < 1
     or exists (select from jsonb_array_elements(input_words) i
       where not exists (select from public.words w where w.user_id = new.user_id
                         and w.id = (i->>'id')::uuid)) then
    raise sqlstate 'PT409';
  end if;
  perform set_config('atlas.word_removal_owner', coalesce(previous_scope, ''), true);
  return new;
exception when lock_not_available then
  raise sqlstate 'PT409';
end;
$$;

do $$
begin
  if not exists (select from pg_trigger where tgrelid = 'public.learning_sessions'::regclass
      and tgname = 'guard_day_removal_legacy_start' and tgenabled in ('O', 'A')) then
    create trigger guard_word_removal_legacy_start before insert on public.learning_sessions
      for each row when (new.completed_at is null and new.snapshot->>'discarded' is distinct from 'true')
      execute function atlas_account.guard_word_removal_start();
  end if;
  if not exists (select from pg_trigger where tgrelid = 'atlas_account.online_assessments'::regclass
      and tgname = 'guard_day_removal_online_start' and tgenabled in ('O', 'A')) then
    create trigger guard_word_removal_online_start before insert on atlas_account.online_assessments
      for each row when (new.status = 'active') execute function atlas_account.guard_word_removal_start();
  end if;
end;
$$;

revoke all on function public.atlas_delete_words(jsonb),
  atlas_account.guard_word_removal_start() from public, anon, authenticated, service_role;
grant execute on function public.atlas_delete_words(jsonb) to authenticated;
grant create on schema public, atlas_account to atlas_word_remover;
alter function public.atlas_delete_words(jsonb) owner to atlas_word_remover;
alter function atlas_account.guard_word_removal_start() owner to atlas_word_remover;
revoke create on schema public, atlas_account from atlas_word_remover;
revoke set option for atlas_word_remover from postgres;

revoke delete on public.words from public, anon, authenticated, service_role;
do $$
begin
  if has_table_privilege('anon', 'public.words', 'delete')
     or has_table_privilege('authenticated', 'public.words', 'delete')
     or has_table_privilege('service_role', 'public.words', 'delete')
     or has_table_privilege('atlas_assessment_api', 'public.words', 'delete')
     or pg_has_role('postgres', 'atlas_word_remover', 'SET') then
    raise exception 'word removal privilege boundary did not close';
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
