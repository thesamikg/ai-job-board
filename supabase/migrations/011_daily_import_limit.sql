-- Apply after 010 between syncs. No changes to existing listings or RLS policies.
begin;
lock table public.job_import_runs in share row exclusive mode;
do $$ begin
  if exists (select from public.job_import_runs where status='running'
             and started_at > now() - interval '45 minutes') then
    raise exception 'Wait for the current job sync to finish before applying 011';
  end if;
end $$;

-- A single shared row serializes all providers, including manual source syncs.
create table public.job_import_budget (
  singleton boolean primary key default true check (singleton),
  daily_limit integer not null default 30 check (daily_limit >= 0),
  day_ist date not null,
  used integer not null check (used >= 0)
);
alter table public.job_import_budget enable row level security;
revoke all on public.job_import_budget from public, anon, authenticated;
grant select, update on public.job_import_budget to service_role;

insert into public.job_import_budget(day_ist, used)
select (now() at time zone 'Asia/Kolkata')::date, coalesce(sum(inserted_count),0)
from public.job_import_runs
where provider in ('greenhouse','ashby','lever') and status='succeeded'
  and (completed_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;

-- Reads roll over even before the first write of the new day.
create view public.job_import_progress with (security_invoker=true) as
select daily_limit, case when day_ist=today then used else 0 end imported,
  (today+1)::timestamp at time zone 'Asia/Kolkata' resets_at
from public.job_import_budget, (select (now() at time zone 'Asia/Kolkata')::date today) d;
revoke all on public.job_import_progress from public, anon, authenticated;
grant select on public.job_import_progress to service_role;

-- Preflight compact identity fields before ranking. Repeat the same checks
-- in the write transaction in case another job was posted or moderated.
create function public.job_import_duplicate(p_provider text, j public.jobs)
returns boolean language sql stable set search_path=pg_catalog,public as $$
  select exists(
    select 1 from public.job_import_controls where removed and
    ((provider=p_provider and external_id=j.external_job_id)
     or url_key=public.job_url_key(j.apply_url) or fingerprint=j.duplicate_hash)
  ) or exists(
    select 1 from public.jobs x where public.job_url_key(x.apply_url)=public.job_url_key(j.apply_url)
      or x.duplicate_hash=j.duplicate_hash or
      (lower(trim(x.company))=lower(trim(j.company)) and lower(trim(x.title))=lower(trim(j.title))
       and lower(trim(x.location))=lower(trim(j.location)))
  )
$$;
create function public.job_import_candidates(p_provider text, p_jobs jsonb)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select coalesce(jsonb_object_agg(j.external_job_id,public.job_url_key(j.apply_url)), '{}')
  from jsonb_populate_recordset(null::public.jobs,p_jobs) j
  where not exists(select from public.jobs x where x.source_provider=p_provider
                   and x.external_job_id=j.external_job_id)
    and not public.job_import_duplicate(p_provider,j)
$$;
revoke all on function public.job_import_duplicate(text,public.jobs), public.job_import_candidates(text,jsonb)
  from public,anon,authenticated;
grant execute on function public.job_import_duplicate(text,public.jobs), public.job_import_candidates(text,jsonb)
  to service_role;

-- One transaction per complete board. Use row locks to recheck edits and
-- deletions, including moderator actions made while the API was responding.
create or replace function public.apply_job_snapshot(p_run uuid,p_revision uuid,p_seen text[],p_jobs jsonb,p_fetched int)
returns jsonb language plpgsql set search_path=pg_catalog,public as $$
declare
  src public.job_sources;
  row_data jsonb;
  incoming public.jobs;
  existing public.jobs;
  kept text[];
  inserted int:=0; refreshed int:=0; skipped int:=0; missing int:=0;
  stamp timestamptz:=clock_timestamp();
  result jsonb;
  deferred int:=0;
  today date;
  budget public.job_import_budget;
begin
  select s.* into strict src from public.job_sources s join public.job_import_runs r on r.source_name=s.key
    where r.id=p_run and r.status='running' and r.provider=s.provider and s.revision=p_revision and s.enabled and s.removed_at is null
    for update of s,r;
  if coalesce(cardinality(p_seen),0)=0 or cardinality(p_seen)>p_fetched or array_position(p_seen,null) is not null
    or jsonb_typeof(p_jobs) is distinct from 'array' then raise exception 'Incomplete snapshot'; end if;
  if src.previous_ids is not null and
    (cardinality(p_seen)*2 < cardinality(src.previous_ids) or
     (select count(*) from unnest(src.previous_ids) v where v=any(p_seen))*4 < cardinality(src.previous_ids))
  then raise exception 'Suspicious snapshot'; end if;
  select * into strict budget from public.job_import_budget where singleton for update;
  perform set_config('app.job_sync','active',true);
  for row_data in select value from jsonb_array_elements(p_jobs) loop
    incoming:=jsonb_populate_record(null::public.jobs,row_data);
    if incoming.external_job_id is null or not (incoming.external_job_id=any(p_seen)) then
      raise exception 'Invalid posting identity';
    end if;
    select * into existing from public.jobs where source_provider=src.provider
      and external_job_id=incoming.external_job_id for update;
    if found and existing.source_name=src.key then
      select edits into kept from public.job_import_controls where provider=src.provider and external_id=incoming.external_job_id;
      incoming:=jsonb_populate_record(existing,row_data - coalesce(kept,'{}'::text[]));
      update public.jobs set title=incoming.title,company=incoming.company,company_logo=incoming.company_logo,
        location=incoming.location,salary_min=incoming.salary_min,salary_max=incoming.salary_max,currency=incoming.currency,
        job_type=incoming.job_type,experience_level=incoming.experience_level,remote=incoming.remote,
        remote_type=incoming.remote_type,skills=incoming.skills,description=incoming.description,
        short_summary=incoming.short_summary,apply_url=incoming.apply_url,category=incoming.category,
        source_url=incoming.source_url,source_updated_at=incoming.source_updated_at,
        duplicate_hash=incoming.duplicate_hash,relevance_score=incoming.relevance_score,
        updated_at=stamp where id=existing.id;
      refreshed:=refreshed+1;
    elsif existing.id is not null or public.job_import_duplicate(src.provider,incoming) then
      skipped:=skipped+1;
    else
      today:=(clock_timestamp() at time zone 'Asia/Kolkata')::date;
      if budget.day_ist <> today then
        budget.day_ist:=today;
        budget.used:=0;
      end if;
      if coalesce((row_data->>'defer_import')::boolean,false) or budget.used >= budget.daily_limit then
        deferred:=deferred+1;
        continue;
      end if;
      insert into public.jobs(title,company,company_logo,location,salary_min,salary_max,currency,job_type,
        experience_level,remote,remote_type,skills,description,short_summary,apply_url,category,
        source_url,source_updated_at,duplicate_hash,relevance_score,posted_at,source_provider,external_job_id,
        source_name,status,last_seen_at)
      values(incoming.title,incoming.company,incoming.company_logo,incoming.location,incoming.salary_min,
        incoming.salary_max,incoming.currency,incoming.job_type,incoming.experience_level,incoming.remote,
        incoming.remote_type,incoming.skills,incoming.description,incoming.short_summary,incoming.apply_url,
        incoming.category,incoming.source_url,incoming.source_updated_at,incoming.duplicate_hash,incoming.relevance_score,
        incoming.posted_at,src.provider,incoming.external_job_id,src.key,'pending_review',stamp);
      inserted:=inserted+1;
      budget.used:=budget.used+1;
    end if;
  end loop;
  if inserted>0 then
    update public.job_import_budget set day_ist=budget.day_ist,used=budget.used where singleton;
  end if;
  -- Presence includes jobs that no longer match the classifier. Never clear an
  -- expired timestamp automatically, even on a later reappearance.
  update public.jobs set missing_syncs=0,last_seen_at=stamp
    where source_name=src.key and external_job_id=any(p_seen);
  update public.jobs set missing_syncs=least(missing_syncs+1,2),
    expires_at=case when missing_syncs>=1 then stamp end,updated_at=stamp
    where source_name=src.key and external_job_id is not null and expires_at is null
      and not(external_job_id=any(p_seen));
  get diagnostics missing=row_count;
  result:=jsonb_build_object('inserted',inserted,'updated',refreshed,'duplicates',skipped,
    'expiring',missing,'deferred',deferred,'filtered',p_fetched-jsonb_array_length(p_jobs));
  update public.job_sources set last_success_at=stamp,previous_ids=p_seen where key=src.key;
  update public.job_import_runs set completed_at=clock_timestamp(),status='succeeded',
    fetched_count=p_fetched,matched_count=jsonb_array_length(p_jobs),inserted_count=inserted,
    updated_count=refreshed,expiring_count=missing,metadata=result where id=p_run;
  perform set_config('app.job_sync','inactive',true);
  return result;
end $$;
revoke all on function public.apply_job_snapshot(uuid,uuid,text[],jsonb,int) from public,anon,authenticated;
grant execute on function public.apply_job_snapshot(uuid,uuid,text[],jsonb,int) to service_role;

commit;
