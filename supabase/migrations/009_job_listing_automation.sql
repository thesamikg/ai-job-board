-- Automated job source metadata, import history, deduplication, and expiry.
-- This migration also reconciles the legacy pending/approved status names with
-- the pending_review/published names used by the production database.

begin;

alter table public.jobs
  add column if not exists remote_type text default 'onsite',
  add column if not exists short_summary text,
  add column if not exists source_name text default 'manual',
  add column if not exists source_url text,
  add column if not exists external_job_id text,
  add column if not exists source_updated_at timestamptz,
  add column if not exists last_seen_at timestamptz,
  add column if not exists relevance_score numeric,
  add column if not exists duplicate_hash text,
  add column if not exists expires_at timestamptz,
  add column if not exists updated_at timestamptz default now();

update public.jobs
set source_name = 'manual'
where source_name is null or btrim(source_name) = '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'jobs'
      AND column_name = 'hybrid'
  ) THEN
    EXECUTE $sql$
      update public.jobs
      set remote_type = case
        when hybrid then 'hybrid'
        when remote_type = 'hybrid' then 'hybrid'
        when remote then 'remote'
        when remote_type in ('remote', 'onsite') then remote_type
        else 'onsite'
      end where remote_type is null or hybrid or remote
    $sql$;
  ELSE
    update public.jobs set remote_type = 'remote'
    where remote and remote_type is distinct from 'hybrid';
  END IF;
END$$;

update public.jobs
set updated_at = coalesce(created_at, now()) where updated_at is null;

-- Only replace the legacy check defined in 002. Unexpected statuses or
-- conflicting custom constraints abort this transaction for manual review.
alter table public.jobs drop constraint if exists jobs_status_check;
update public.jobs set status=case when status='approved' then 'published' else 'pending_review' end
where status in ('approved','pending') or status is null;

alter table public.jobs
  alter column source_name set default 'manual',
  alter column source_name set not null,
  alter column remote_type set default 'onsite',
  alter column status set default 'pending_review',
  alter column status set not null,
  alter column updated_at set default now(),
  alter column updated_at set not null;

alter table public.jobs
  add constraint jobs_status_check
    check (status in ('pending_review', 'published', 'rejected', 'expired'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.jobs'::regclass
      AND conname = 'jobs_remote_type_check'
  ) THEN
    alter table public.jobs
      add constraint jobs_remote_type_check
        check (remote_type in ('remote', 'hybrid', 'onsite'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.jobs'::regclass
      AND conname = 'jobs_relevance_score_check'
  ) THEN
    alter table public.jobs
      add constraint jobs_relevance_score_check
        check (relevance_score is null or (relevance_score >= 0 and relevance_score <= 100));
  END IF;
END$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.jobs
    WHERE external_job_id is not null
    GROUP BY source_name, external_job_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate (source_name, external_job_id) rows exist. Resolve them before applying migration 009.';
  END IF;
END$$;

create unique index if not exists jobs_source_external_job_uidx
  on public.jobs (source_name, external_job_id);

create index if not exists jobs_public_listing_idx
  on public.jobs (status, posted_at desc);

create index if not exists jobs_source_last_seen_idx
  on public.jobs (source_name, last_seen_at desc)
  where external_job_id is not null;

create index if not exists jobs_expires_at_idx
  on public.jobs (expires_at)
  where expires_at is not null;

create index if not exists jobs_duplicate_hash_idx
  on public.jobs (duplicate_hash)
  where duplicate_hash is not null;

create table if not exists public.job_import_runs (
  id uuid primary key default gen_random_uuid(),
  source_name text not null,
  provider text not null,
  status text not null default 'running'
    check (status in ('running', 'succeeded', 'failed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  fetched_count integer not null default 0,
  matched_count integer not null default 0,
  inserted_count integer not null default 0,
  updated_count integer not null default 0,
  expiring_count integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists job_import_runs_started_at_idx
  on public.job_import_runs (started_at desc);

-- The importer uses a reserved source name as a global orchestration lease,
-- then creates a source row before that source's network/data work. Together
-- these prevent overlapping writes; abandoned rows are released after a
-- bounded stale interval.
create unique index if not exists job_import_runs_one_running_source_uidx
  on public.job_import_runs (source_name)
  where status = 'running';

alter table public.job_import_runs enable row level security;
revoke all on table public.job_import_runs from anon, authenticated;
grant select on table public.job_import_runs to authenticated;

drop policy if exists "Admins can read job import runs" on public.job_import_runs;
create policy "Admins can read job import runs"
  on public.job_import_runs
  for select
  to authenticated
  using (public.is_admin());

-- Keep unrelated policies. A restrictive guard also covers installations
-- with an additional permissive SELECT policy.
drop policy if exists "Public can read approved jobs" on public.jobs;
drop policy if exists "Published unexpired jobs are public" on public.jobs;
drop policy if exists "Job visibility guard" on public.jobs;
create policy "Job visibility guard" on public.jobs as restrictive
  for select to anon, authenticated
  using (
    (status = 'published' and (expires_at is null or expires_at > now()))
    or auth.uid()::text = posted_by::text or public.is_admin()
  );

create policy "Published unexpired jobs are public"
  on public.jobs
  for select
  to anon, authenticated
  using (
    (
      status = 'published'
      and (expires_at is null or expires_at > now())
    )
    or auth.uid()::text = posted_by::text
    or public.is_admin()
  );

drop policy if exists "Authenticated update jobs" on public.jobs;
drop policy if exists "Authenticated delete jobs" on public.jobs;
drop policy if exists "Admins can update jobs" on public.jobs;
drop policy if exists "Admins can delete jobs" on public.jobs;

create policy "Admins can update jobs"
  on public.jobs
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admins can delete jobs"
  on public.jobs
  for delete
  to authenticated
  using (public.is_admin());

grant select on table public.jobs to anon, authenticated;

commit;
