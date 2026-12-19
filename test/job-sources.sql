-- Run only in a disposable database after 011. Rolls back all fixtures.
begin;
update public.job_import_budget set used=0,daily_limit=3,day_ist=(now() at time zone 'Asia/Kolkata')::date;
do $$
declare
  src public.job_sources;
  run uuid;
  data jsonb:='[{"external_job_id":"a","title":"AI Engineer","company":"Company","location":"London","posted_at":"2025-01-01","apply_url":"https://jobs.example/a/","status":"published"},
    {"external_job_id":"b","title":"ML Engineer","company":"Company","location":"London","apply_url":"https://jobs.example/b"},
    {"external_job_id":"c","title":"Robotics Engineer","company":"Company","location":"London","apply_url":"https://jobs.example/c"},
    {"external_job_id":"d","title":"Duplicate","company":"Other","apply_url":"https://JOBS.example/a?utm_source=abc#apply"},
    {"external_job_id":"e","title":"AI Engineer","company":"company","location":"London","apply_url":"https://jobs.example/e"}]';
  ids text[]:=array['a','b','c','d','e'];
  j public.jobs;
begin
  assert not has_function_privilege('authenticated','public.apply_job_snapshot(uuid,uuid,text[],jsonb,int)','execute');
  assert not has_table_privilege('authenticated','public.job_sources','update');
  assert not has_table_privilege('authenticated','public.job_import_budget','update');
  assert not has_function_privilege('anon','public.job_import_candidates(text,jsonb)','execute');
  insert into public.job_sources(company,provider,board_id,career_url,enabled)
    values('Fixture','lever','test-fixture','https://example.com',true) returning * into src;
  for i in 1..7 loop
    insert into public.job_import_runs(source_name,provider) values(src.key,src.provider) returning id into run;
    begin
      insert into public.job_import_runs(source_name,provider) values(src.key,src.provider);
      raise exception 'Lock did not work';
    exception when unique_violation then null;
    end;
    if i=4 then
      begin
        perform public.apply_job_snapshot(run,src.revision,'{}',data,0);
        raise exception 'Accepted incomplete feed';
      exception when raise_exception then assert sqlerrm='Incomplete snapshot';
      end;
      update public.job_import_runs set status='failed' where id=run;
      assert (select missing_syncs=1 and expires_at is null from public.jobs where source_name=src.key and external_job_id='a');
      continue;
    end if;
    perform public.apply_job_snapshot(run,src.revision,ids,data,cardinality(ids));
    select * into strict j from public.jobs where source_name=src.key and external_job_id='a';
    if i=1 then
      assert (select count(*)=3 and bool_and(status='pending_review') from public.jobs where source_name=src.key);
      update public.jobs set title='Edited',status='published' where id=j.id;
      update public.jobs set status='rejected' where source_name=src.key and external_job_id='b';
      delete from public.jobs where source_name=src.key and external_job_id='c';
      data:=jsonb_set(jsonb_set(data,'{0,location}','"Berlin"'),'{0,posted_at}','"2026-01-01"');
      data:=jsonb_set(data,'{4}', '{"external_job_id":"e","title":"New robotics role","company":"Company","apply_url":"https://jobs.example/new"}');
      assert public.job_import_candidates(src.provider,data)='{"e":"https://jobs.example/new"}'::jsonb;
    elsif i=2 then
      assert (select imported=3 from public.job_import_progress);
      assert (select inserted_count=0 and (metadata->>'deferred')::int=1 from public.job_import_runs where id=run);
      assert j.title='Edited' and j.location='Berlin' and j.status='published' and j.posted_at='2025-01-01'::timestamptz;
      assert (select status='rejected' from public.jobs where source_name=src.key and external_job_id='b');
      assert (select count(*)=2 from public.jobs where source_name=src.key);
      data:='[]';ids:=array['b','c','d','e'];
    elsif i=3 then
      assert j.expires_at is null and j.missing_syncs=1;
    elsif i=5 then
      assert j.expires_at is not null and j.missing_syncs=2;
      ids:=array['a','b','c','d','e'];
    else
      assert j.expires_at is not null and j.missing_syncs=0;
    end if;
  end loop;
  update public.job_import_budget set day_ist=day_ist-1,daily_limit=1;
  assert (select imported=0 from public.job_import_progress);
  insert into public.job_import_runs(source_name,provider) values(src.key,src.provider) returning id into run;
  perform public.apply_job_snapshot(run,src.revision,ids,
    '[{"external_job_id":"d","title":"ML infra","company":"Example"},{"external_job_id":"e","title":"SLAM","company":"Example"}]',5);
  assert (select imported=1 from public.job_import_progress);
  assert (select inserted_count=1 from public.job_import_runs where id=run);
end $$;
-- Exercise the installed admin policies with Supabase-style JWT claims.
insert into public.admin_users(email) values('fixture-admin@example.invalid');
insert into public.jobs(title,company,status) values
  ('Review fixture','Fixture RLS','pending_review'),('Published fixture','Fixture RLS','published');
insert into public.jobs(title,company,status,expires_at) values ('Expired fixture','Fixture RLS','published',now()-interval '1 hour');
do $$ begin assert (select imported=1 from public.job_import_progress); end $$;
set local role anon;
select set_config('request.jwt.claims','{}',true);
do $$ begin
  assert (select count(*)=1 from public.jobs where company='Fixture RLS');
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"email":"user@example.invalid"}',true);
do $$ begin
  update public.jobs set status='rejected' where company='Fixture RLS';
  assert not found;
end $$;
select set_config('request.jwt.claims','{"email":"fixture-admin@example.invalid"}',true);
do $$ begin
  assert (select count(*)=3 from public.jobs where company='Fixture RLS');
  update public.jobs set status='published' where company='Fixture RLS' and status='pending_review';
  assert found;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims','{}',true);
do $$ begin assert (select count(*)=2 from public.jobs where company='Fixture RLS'); end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"email":"fixture-admin@example.invalid"}',true);
do $$ begin
  update public.jobs set status='expired',expires_at=now() where title='Review fixture' and company='Fixture RLS';
  assert found;
  update public.jobs set status='rejected' where title='Review fixture' and status='pending_review';
  assert not found;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims','{}',true);
do $$ begin assert (select count(*)=1 from public.jobs where company='Fixture RLS'); end $$;
reset role;
rollback;
