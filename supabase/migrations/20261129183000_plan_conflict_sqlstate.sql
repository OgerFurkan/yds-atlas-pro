-- The hosted Auth compatibility migration changed two function bodies.
-- Replace only the business SQLSTATE in either accepted predecessor version.
-- CREATE OR REPLACE retains function owners and grants. Genuine SQLSTATE 40001
-- still comes from PostgreSQL's transaction machinery.
do $migration$
declare
  target record;
  body_hash text;
  definition text;
begin
  for target in
    select * from (values
      ('public.atlas_save_plan(integer,uuid,jsonb)'::regprocedure, array[
        '4f7bc70d3327a85819efbd5a7ae844fa4a2d91c37eb7cb1ff9d34e8ab9abe756',
        '4e406163afb0e2025649ef8333880c177ee887642c037b45fb8d3ba410fb093d'
      ]),
      ('atlas_account.record_import(uuid,bytea,jsonb)'::regprocedure, array[
        'd2b8d1ceff0bac33a84423d22aad8629231ec1eee3852e7d3b12022e6bf76dd0',
        '5c17dd218b3314893ea58946435eb559cf04e8d89dae34968d3d3a5f5e00bc64'
      ]),
      ('public.atlas_import_to_day(integer,uuid,integer,jsonb,jsonb,boolean)'::regprocedure, array[
        '97939cd0f125f1d9299c89a07d56e2cc7ea076352131b764659bc3dd5e3d8482'
      ])
    ) as targets(signature, accepted_hashes)
  loop
    select encode(sha256(convert_to(prosrc, 'UTF8')), 'hex'), pg_get_functiondef(oid)
      into strict body_hash, definition from pg_proc where oid = target.signature;
    if not body_hash = any(target.accepted_hashes) then
      raise exception 'Unexpected predecessor for %', target.signature;
    end if;
    definition := replace(definition, 'raise serialization_failure;',
      'raise sqlstate ''PT409'' using message = ''Plan revision conflict'';');
    definition := replace(definition, 'using errcode=''40001'';', 'using errcode=''PT409'';');
    execute definition;
  end loop;
end;
$migration$;
