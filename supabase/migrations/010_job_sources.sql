-- After 009. No network requests, scheduling, or publishing during installation.
begin;
create table public.job_sources (
  key text primary key default gen_random_uuid()::text,
  company text not null check(length(trim(company)) between 1 and 200),
  logo text,
  provider text not null check(provider in ('greenhouse','ashby','lever')),
  board_id text not null check(board_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$'),
  career_url text not null check(career_url like 'https://%'),
  enabled boolean not null default false,
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  last_success_at timestamptz,
  previous_ids text[]
);
create unique index job_source_board on public.job_sources(provider,lower(board_id));
alter table public.job_sources enable row level security;
revoke all on public.job_sources from public,anon,authenticated;
grant select,insert,update on public.job_sources to service_role;
grant select,insert,update on public.job_import_runs to service_role;
create index job_history_by_source on public.job_import_runs(source_name,started_at desc);

-- Only verified feeds. Reuse the original stable keys for existing installations.
insert into public.job_sources(key,company,provider,board_id,career_url) values
('figure-ai-greenhouse', 'Figure AI', 'greenhouse', 'figureai', 'https://job-boards.greenhouse.io/figureai'),
('physical-intelligence-ashby', 'Physical Intelligence', 'ashby', 'physicalintelligence', 'https://jobs.ashbyhq.com/physicalintelligence'),
('waabi-lever', 'Waabi', 'lever', 'waabi', 'https://jobs.lever.co/waabi'),
('openai-ashby', 'OpenAI', 'ashby', 'openai', 'https://jobs.ashbyhq.com/openai'),
('anthropic-greenhouse', 'Anthropic', 'greenhouse', 'anthropic', 'https://job-boards.greenhouse.io/anthropic'),
('perplexity-ashby', 'Perplexity', 'ashby', 'perplexity', 'https://jobs.ashbyhq.com/perplexity'),
('mistral-ashby', 'Mistral AI', 'ashby', 'mistral.ai', 'https://jobs.ashbyhq.com/mistral.ai'),
('skild-greenhouse', 'Skild AI', 'greenhouse', 'skildai-careers', 'https://job-boards.greenhouse.io/skildai-careers'),
('1x-ashby', '1X Technologies', 'ashby', '1x', 'https://jobs.ashbyhq.com/1x'),
('agility-greenhouse', 'Agility Robotics', 'greenhouse', 'agilityrobotics', 'https://job-boards.greenhouse.io/agilityrobotics');

alter table public.jobs
  add column source_provider text,
  add column missing_syncs smallint not null default 0,
  alter column remote_type drop not null,
  alter column remote drop not null,
  alter column posted_at drop not null,
  alter column currency drop not null,
  alter column salary_min drop not null,
  alter column salary_max drop not null,
  alter column job_type drop not null,
  alter column experience_level drop not null;
update public.jobs j set source_provider=s.provider
from public.job_sources s where s.key=j.source_name and j.external_job_id is not null;
create unique index job_provider_identity on public.jobs(source_provider,external_job_id);
-- Supersede the old timer-based writer.
do $$
begin
  if to_regprocedure('public.expire_missing_source_jobs(text,text[],timestamptz,timestamptz)') is not null then
    revoke execute on function public.expire_missing_source_jobs(text,text[],timestamptz,timestamptz) from service_role;
  end if;
end $$;
grant select,insert,update on public.jobs to service_role;
-- Retain the existing admin-only update/delete RLS policies.
grant update,delete on public.jobs to authenticated;
create policy "Moderators only update" on public.jobs as restrictive for update
  to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Moderators only delete" on public.jobs as restrictive for delete
  to authenticated using (public.is_admin());

-- Keep the original path and significant query parameters (e.g. gh_jid).
create function public.job_url_key(u text) returns text language sql immutable strict
set search_path=pg_catalog as $$
  with parts as (select split_part(u,'#',1) url),
  base as (select case when url ~* '^https://jobs[.](ashbyhq[.]com|lever[.]co|eu[.]lever[.]co)/'
    then regexp_replace(split_part(url,'?',1),'/(apply|application)/?$','')
    else split_part(url,'?',1) end path,split_part(url,'?',2) query from parts)
  select lower(substring(path from '^https?://[^/]+')) ||
    regexp_replace(rtrim(path,'/'),'^https?://[^/]+','') ||
    coalesce((select '?'||string_agg(param,'&' order by param)
      from unnest(string_to_array(query,'&')) param
      where param !~* '^(utm_[^=]+|gh_src|lever-source|source|ref|ashby_jid_tracking)='),'')
  from base
$$;
create index job_apply_key on public.jobs(public.job_url_key(apply_url));
create index job_title_company on public.jobs(lower(trim(company)),lower(trim(title)));

-- Deleting spam retains only its matching keys. Edited fields stay under admin control.
create table public.job_import_controls (
  provider text, external_id text, removed boolean not null default false,
  url_key text, fingerprint text, edits text[] not null default '{}',
  primary key(provider,external_id)
);
alter table public.job_import_controls enable row level security;
revoke all on public.job_import_controls from public,anon,authenticated;
grant select on public.job_import_controls to service_role;
-- Older imports have no field provenance. Preserve their editorial copy.
insert into public.job_import_controls(provider,external_id,edits)
select source_provider,external_job_id,array['title','company','location','category','description','short_summary','apply_url']
from public.jobs where source_provider is not null and external_job_id is not null;
create function public.remember_job_changes() returns trigger language plpgsql
security definer set search_path=pg_catalog,public as $$
declare changed text[];
begin
  if tg_op='DELETE' then
    insert into public.job_import_controls(provider,external_id,removed,url_key,fingerprint)
    values(old.source_provider,old.external_job_id,true,public.job_url_key(old.apply_url),old.duplicate_hash)
    on conflict(provider,external_id) do update set removed=true,url_key=excluded.url_key,fingerprint=excluded.fingerprint;
    return old;
  end if;
  if current_setting('app.job_sync',true) is distinct from 'active' then
    select array_agg(key) into changed from jsonb_each(to_jsonb(new))
    where value is distinct from to_jsonb(old)->key and key in
      ('title','company','company_logo','location','salary_min','salary_max','currency','job_type',
       'experience_level','remote','remote_type','skills','description','short_summary','apply_url','category');
    if changed is not null then
      insert into public.job_import_controls(provider,external_id,edits)
      values(old.source_provider,old.external_job_id,changed)
      on conflict(provider,external_id) do update set edits=array(
        select distinct f from unnest(job_import_controls.edits||excluded.edits) f);
    end if;
  end if;
  return new;
end $$;
create trigger remember_import_edits before update or delete on public.jobs
  for each row when(old.source_provider is not null and old.external_job_id is not null)
  execute function public.remember_job_changes();

-- One transaction per complete board. Use row locks to recheck edits and
-- deletions, including moderator actions made while the API was responding.
create function public.apply_job_snapshot(p_run uuid,p_revision uuid,p_seen text[],p_jobs jsonb,p_fetched int)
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
    elsif existing.id is not null or exists(
      select 1 from public.job_import_controls where removed and
      ((provider=src.provider and external_id=incoming.external_job_id)
       or url_key=public.job_url_key(incoming.apply_url) or fingerprint=incoming.duplicate_hash)
    ) or exists(
      select 1 from public.jobs j where public.job_url_key(j.apply_url)=public.job_url_key(incoming.apply_url)
        or j.duplicate_hash=incoming.duplicate_hash or
        (lower(trim(j.company))=lower(trim(incoming.company)) and lower(trim(j.title))=lower(trim(incoming.title))
         and lower(trim(j.location))=lower(trim(incoming.location)))
    ) then
      skipped:=skipped+1;
    else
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
    end if;
  end loop;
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
    'expiring',missing,'filtered',p_fetched-jsonb_array_length(p_jobs));
  update public.job_sources set last_success_at=stamp,previous_ids=p_seen where key=src.key;
  update public.job_import_runs set completed_at=clock_timestamp(),status='succeeded',
    fetched_count=p_fetched,matched_count=jsonb_array_length(p_jobs),inserted_count=inserted,
    updated_count=refreshed,expiring_count=missing,metadata=result where id=p_run;
  perform set_config('app.job_sync','inactive',true);
  return result;
end $$;
revoke all on function public.apply_job_snapshot(uuid,uuid,text[],jsonb,int) from public,anon,authenticated;
grant execute on function public.apply_job_snapshot(uuid,uuid,text[],jsonb,int) to service_role;

create view public.job_source_overview with (security_invoker=true) as
select s.key,s.company,s.logo,s.career_url,s.provider,s.board_id,s.enabled,s.created_at,s.last_success_at,
  r.status,r.error_message,(select count(*) from public.jobs j where j.source_name=s.key) imported
from public.job_sources s left join lateral (
  select status,error_message from public.job_import_runs where source_name=s.key order by started_at desc limit 1
) r on true where s.removed_at is null;
revoke all on public.job_source_overview from public,anon,authenticated;
grant select on public.job_source_overview to service_role;
commit;
