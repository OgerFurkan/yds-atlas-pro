-- An expired library revision is a conflict, independent of SQL transaction retries.
do $guard$
begin
  if (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc
      where oid='public.atlas_word_page(text,timestamptz,uuid)'::regprocedure)
      is distinct from '61ad8ec19285e35acda4fa1aabc57855e49e1e1338496954dbe7f13bb6d06735'
  then
    raise exception 'Unexpected atlas_word_page predecessor';
  end if;
end;
$guard$;

create or replace function public.atlas_word_page(p_revision text, p_time timestamptz, p_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid(); version text; total bigint; page jsonb; candidate_count integer;
begin
  if owner_id is null or not public.atlas_live_session() then raise insufficient_privilege; end if;
  if (p_time is null) <> (p_id is null) or (p_revision is null) <> (p_id is null)
    then raise exception 'invalid cursor' using errcode='22023'; end if;
  select coalesce((select revision from atlas_account.library_versions where user_id=owner_id),0)::text into version;
  if p_revision is not null and version <> p_revision then raise sqlstate 'PT409' using message = 'Word list changed'; end if;
  if p_id is null then select count(*) into total from public.words where user_id=owner_id; end if;
  with candidates as materialized (
    (select id,word,score,content,created_at,updated_at from public.words
      where user_id=owner_id and p_time is null order by updated_at desc,id limit 128)
    union all
    (select id,word,score,content,created_at,updated_at from public.words
      where user_id=owner_id and updated_at=p_time and id>p_id order by id limit 128)
    union all
    (select id,word,score,content,created_at,updated_at from public.words
      where user_id=owner_id and updated_at<p_time order by updated_at desc,id limit 128)
    order by updated_at desc,id limit 128
  ), sized as (
    select to_jsonb(c) item, updated_at,id,
      sum(octet_length(to_jsonb(c)::text)+2) over(order by updated_at desc,id) bytes
    from candidates c
  )
  select coalesce(jsonb_agg(item order by updated_at desc,id) filter(where bytes<=4194304),'[]'),
    count(*) into page, candidate_count from sized;
  if candidate_count>0 and page='[]' then raise program_limit_exceeded; end if;
  return jsonb_build_object('owner',owner_id,'revision',version,'total',total,'rows',page);
end;
$$;
