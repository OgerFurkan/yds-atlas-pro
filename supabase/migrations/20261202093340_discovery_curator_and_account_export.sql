begin;

-- Export uses the existing recent-login check and one stable snapshot. The account
-- mutator is NOLOGIN and sees only the authenticated owner's rows for these grants.
grant select on public.atlas_dashboard_targets to atlas_account_mutator;
grant usage on schema atlas_discovery_private to atlas_account_mutator;
grant select on atlas_discovery_private.answers to atlas_account_mutator;
create policy atlas_dashboard_targets_export on public.atlas_dashboard_targets for select to atlas_account_mutator
  using (user_id = (select auth.uid()) and (select public.atlas_live_session()));
create policy atlas_discovery_answers_export on atlas_discovery_private.answers for select to atlas_account_mutator
  using (owner = (select auth.uid()) and (select public.atlas_live_session()));

create or replace function public.atlas_export_account(p_owner uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb := '{}'::jsonb; counts jsonb := '{}'::jsonb; records jsonb; used bigint:=0; bytes bigint; collection text; projection text; relation text; owner_column text;
begin
 if public.atlas_confirm_account(p_owner) is not true then raise insufficient_privilege; end if;
 for collection,relation,projection,owner_column in select * from (values
  ('profile','public.profiles','daily_goal,created_at','user_id'),
  ('words','public.words','id,word,score,content,created_at,updated_at','user_id'),
  ('sessions','public.learning_sessions','id,snapshot,revision,completed_at,updated_at,assessment_protocol','user_id'),
  ('results','public.learning_results','session_id,scores,completed_at','user_id'),
  ('wordCompletions','public.daily_word_completions','day,word_id','user_id'),
  ('goalDays','public.completed_goal_days','day,goal','user_id'),
  ('usage','public.ai_usage','bucket,requests','user_id'),
  ('plan','atlas_account.plans','revision,document','user_id'),
  ('dashboardTargets','public.atlas_dashboard_targets','day,goal','user_id'),
  ('discoveryAnswers','atlas_discovery_private.answers','day,choice','owner')
 ) allowed loop
  execute format('select coalesce(sum(octet_length(to_jsonb(r)::text)+2),0) from (select %s from %s where %I=$1) r',projection,relation,owner_column) into bytes using p_owner;
  used:=used+bytes;
  if used>16777216 then raise exception 'export size limit' using errcode='54000'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(r)),''[]'') from (select %s from %s where %I=$1) r',projection,relation,owner_column) into records using p_owner;
  result:=result||jsonb_build_object(collection,records);
  counts:=counts||jsonb_build_object(collection,jsonb_array_length(records));
 end loop;
 return jsonb_build_object('format',1,'owner',p_owner,'at',statement_timestamp(),'data',result,'counts',counts);
end;
$$;

-- Dedicated executor for the curated pool only. It has no login, table grants,
-- service role membership or access to personal rows or the AI worker.
create role atlas_discovery_curator nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema atlas_discovery_private to atlas_discovery_curator;

create function atlas_discovery_private.curate_pool_day(p_day date,p_document jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  inserted boolean;
  persisted jsonb;
begin
  inserted := public.atlas_discovery_publish(p_day,1,p_document,null);
  persisted := public.atlas_discovery_document(p_day);
  if persisted->'content'->>'day' is distinct from to_char(p_day,'YYYY-MM-DD') then
    raise exception 'curated discovery package is missing or has an invalid date';
  end if;
  if persisted->>'origin' = 'pool' then
    if persisted->'content' is distinct from p_document then
      raise exception 'curated discovery package differs from the pinned pool';
    end if;
    return case when inserted then 'published' else 'existing' end;
  end if;
  if persisted->>'origin' = 'scheduled' and not inserted then return 'scheduled'; end if;
  raise exception 'curated discovery publication could not be confirmed';
end;
$$;
revoke all on function atlas_discovery_private.curate_pool_day(date,jsonb) from public,anon,authenticated,service_role;
grant execute on function atlas_discovery_private.curate_pool_day(date,jsonb) to atlas_discovery_curator;

commit;
