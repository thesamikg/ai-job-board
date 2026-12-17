# AIRoboticsJob job imports

Supabase Cron sends one authenticated POST per day to the existing Netlify site. A Netlify background function processes enabled sources sequentially. Supabase holds the source registry, jobs, moderation decisions and run history. No LLM, scraper, paid data feed or separate server is required. Existing hosting, transfer and database usage still count toward plan quotas.

## Rollout

1. Review the SQL against your project in staging. Check existing policies, the admin allowlist, job status values, and any custom checks on nullable fields. Public REST metadata alone cannot verify those details. Apply only outstanding migrations, in the order below. Migrations 009 through 011 are transactional. Resolve any conflicting status constraints or duplicate identities before retrying. Do not rerun old migrations on production.
2. Configure the Netlify environment and deploy the Vite app with the functions in this repository. The old six-hour schedule must be inactive. Use a separate Supabase project and secrets for previews or omit production credentials there. The standalone Vite dev server does not run Netlify functions.
3. Confirm the administrator's verified Supabase email appears in public.admin_users. If upgrading from a project without that table, run 008 and add the trusted admin with `insert into public.admin_users(email) values(lower('replace-with-verified-admin-email')) on conflict do nothing;` in the same maintenance window. Never copy unverified profile roles. Migration 008 defines public.is_admin(). The browser role or email configuration alone cannot authorize source management. In staging, enable one approved board under **Admin → Job Sources**. Select **Sync**, wait for a completed history entry, and open **Jobs → Pending review**. Check the original link, edit, then approve or reject. Sync again and check the moderation decision and row count.
4. Enable Supabase Cron (pg_cron) and pg_net in the project. In **Vault**, create secrets named `airjob_origin` (canonical HTTPS Netlify site origin, no trailing slash or redirect) and `airjob_sync_token` (the same value as JOB_SYNC_TOKEN). Use Vault's UI to avoid putting the token into SQL history. Run [schedule-job-sync.sql](supabase/schedule-job-sync.sql) once. It schedules `airjob-daily-sync` at **03:17 UTC every day**. See [Supabase scheduling](https://supabase.com/docs/guides/functions/schedule-functions) and [Netlify background functions](https://docs.netlify.com/build/functions/background-functions/).
5. Check Cron history, pg_net HTTP responses, then **Job Sources → Recent syncs**. HTTP 202 confirms queueing only. A failed source is isolated. Use **View sync errors** or the row's **View error**, repair the board and retry. To pause automation, disable sources or run `select cron.unschedule('airjob-daily-sync');`. Removing a source retains listings, decisions, and history. Re-adding its board restores its identity.

### Migration order

For an empty project, run these files under `supabase/migrations` in order. The three historical 002 files require manual ordering in the Supabase SQL editor.

1. `001_create_jobs.sql`
2. `002_update_job_taxonomy.sql`
3. `002_admin_dashboard.sql`
4. `002_fix_policies.sql`
5. `003_newsletter_subscribers.sql`
6. `004_fix_subscribers_rls.sql`
7. `005_jobs_insert_rls.sql`
8. `006_direct_job_posting.sql`
9. `007_secure_server_job_submissions.sql`
10. `008_harden_admin_rls.sql`
11. [009_job_listing_automation.sql](supabase/migrations/009_job_listing_automation.sql) adds listing metadata, history, leases and published/unexpired visibility. It translates legacy pending and approved states. If the earlier 009 already ran, skip it.
12. [010_job_sources.sql](supabase/migrations/010_job_sources.sql) adds the private registry, edit and deletion records, source overview, provider identity, absence counter and service-only snapshot function. Optional job fields accept null. Existing manual defaults remain. Any old expiry writer loses service-role execution. Review previously scheduled future expiry dates separately before launch, as the migration preserves them.

13. [011_daily_import_limit.sql](supabase/migrations/011_daily_import_limit.sql) adds a private shared budget and duplicate preflight, and replaces the snapshot function. Apply once between syncs **before** deploying the updated functions. It initializes today's usage from successful provider runs, excluding orchestration totals. A previous day's overage never carries forward. No changes to credentials or Cron are required.

### Moderation and daily allowance

**Jobs** opens on **Pending review**. Approval publishes a job. **Published → Unpublish** retains the row in **Expired**. Only an explicit approval or republish can make a rejected or expired job public again. Delete spam permanently removes the row after confirmation.

**Job Sources → Daily limit** sets a shared ceiling (default 30). Zero pauses new imports. Changes apply to future writes that day, including manual syncs. Lowering the ceiling preserves prior imports. Successful inserts consume a slot even if later rejected or deleted. Employer and admin postings bypass the importer. At midnight in Asia/Kolkata the allowance resets. The next scheduled sync is derived from the daily 03:17 UTC schedule (08:47 IST). Keep nextScheduledSync in admin.mjs aligned if the cron expression changes.

[selection.mjs](lib/job-ingestion/selection.mjs) ranks new candidates together across the boards in the run. It requires a substantive description (100 characters) and a listing link. Recent publication, keyword relevance, pay, completeness and working provider links add weight. Repeated companies and categories receive decreasing priority. Up to 60 paced HEAD checks per run go only to known provider hosts, without following redirects. HTTP 404 and 410 skip that candidate. Inconclusive checks and custom domains rely on the live posting API without a verification bonus. Verify the destination during review. The cap is a maximum. Deferred candidates are reconsidered on future syncs. Source updates and absence checks continue at the cap.

### Environment

| Name | Scope and purpose |
| --- | --- |
| VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY | Browser build and functions. Use the same project as the server. |
| VITE_ADMIN_EMAILS | Existing dashboard visibility setting. Keep aligned with public.admin_users. |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Server functions and live CLI only. Never expose the role key through Vite. |
| JOB_SYNC_TOKEN | Server functions and Supabase Vault only. Generate with `openssl rand -hex 32`. |
| DEPLOY_URL or URL | Netlify-provided HTTPS origin for internal background dispatch. |

## Sources and permissions

The registry is seeded **disabled**. Enable only after checking employer authorization for listing text and logo use. No public endpoint establishes blanket rights to redistribute all employers' content. An administrator should verify each employer's terms, attribution, permitted fields and removal requests. Leave the optional logo blank unless an authorized HTTPS asset is available.

| Company | Provider | Verified board identifier |
| --- | --- | --- |
| OpenAI | Ashby | [openai](https://jobs.ashbyhq.com/openai) |
| Anthropic | Greenhouse | [anthropic](https://job-boards.greenhouse.io/anthropic) |
| Figure AI | Greenhouse | [figureai](https://job-boards.greenhouse.io/figureai) |
| Physical Intelligence | Ashby | [physicalintelligence](https://jobs.ashbyhq.com/physicalintelligence) |
| Perplexity | Ashby | [perplexity](https://jobs.ashbyhq.com/perplexity) |
| Mistral AI | Ashby | [mistral.ai](https://jobs.ashbyhq.com/mistral.ai) |
| Skild AI | Greenhouse | [skildai-careers](https://job-boards.greenhouse.io/skildai-careers) |
| 1X Technologies | Ashby | [1x](https://jobs.ashbyhq.com/1x) |
| Agility Robotics | Greenhouse | [agilityrobotics](https://www.agilityrobotics.com/careers) |
| Waabi (existing Lever example) | Lever | [waabi](https://jobs.lever.co/waabi) |

All ten public feeds returned nonempty responses during the December 17, 2026 dry run. Five requested companies were omitted. [Hugging Face](https://apply.workable.com/huggingface) uses Workable, [Boston Dynamics](https://bostondynamics.com/careers/) links to Workday, and [NVIDIA](https://jobs.nvidia.com/) uses its own hiring portal. [Wayve](https://wayve.ai/careers/) and [Google DeepMind](https://deepmind.google/careers/) returned HTTP 404 at the previously indexed Greenhouse tokens `wayve` and `deepmind`. DeepMind directs applicants to Google Careers.

To add a company, follow its careers link to the public board. Copy the board slug alone. In **Job Sources → Add source**, enter company, provider, identifier, HTTPS careers page and optional HTTPS logo. Save and enable when authorized. The server validates the provider feed before enabling it. Confirm the company identity manually, since a working slug can belong to another company. Synced identifiers stay fixed to preserve history. Disable the old source and add a new board if the company changes provider. Disabling stops refreshes and expiry checks for that source.

### Provider checks and limits

- [Greenhouse](https://docs.greenhouse.io/job-board.html) documents public GET listings, encoded content and meta.total. Requests may be rate limited. The adapter checks totals and uses first_published when present.
- [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) describes an organization's own careers page. The jobs array includes isListed, publishedAt (most recent publication) and optional compensation. Direct-link-only postings are excluded. [Customer terms](https://www.ashbyhq.com/terms) do not establish blanket third-party publication permission.
- [Lever](https://github.com/lever/postings-api) describes public postings as accessible to third parties. The adapter pages through the JSON array with skip and limit. The numeric application submission limit concerns POSTs. All applications go to the employer. See also [Lever terms](https://www.lever.co/terms-of-service/).

No fixed GET allowance was established in these public endpoint guides. Requests are server-side, spaced by at least 350 ms within a run, with a 20-second request timeout, one bounded retry for transient errors, and Retry-After handling. A long Retry-After defers work until a later run. Admin validation uses a 10-second request timeout without retries. Fixed hosts, validated identifiers and disabled redirects prevent use of arbitrary fetch destinations. Board limits are 2,000 jobs and 20 MiB per response. Watch the 15-minute background runtime as the registry grows. A stale lease is recoverable after 45 minutes.

## Data handling

- [config/job-sources.json](config/job-sources.json) contains shared thresholds, keywords and the dry-run examples. Live syncs read enabled rows from Supabase. [normalize.mjs](lib/job-ingestion/normalize.mjs) maps technical titles, teams, departments and specific supplementary description phrases into the existing taxonomy. Descriptions become plain text. Missing pay, dates, work mode and experience stay unknown. Only explicit annual ranges are displayed. Review classification and pay before approval.
- Every new listing enters pending_review. Matching uses provider and ID, normalized URL, and company/title/location. Identical titles at the same location may collapse distinct requisitions. History counts updated rows as refreshed matches. Delete spam retains suppression keys. Field-level overrides protect administrator edits, including during a concurrent sync. Original posting dates and moderation decisions never refresh automatically. Existing imports without field history retain their editorial copy.
- Each complete feed commits with its history in one transaction. Presence uses all publicly listed IDs before keyword filtering. Missing once flags a listing. Missing twice sets expires_at and hides it through RLS. A reappearance requires explicit reapproval to clear expiry. Empty, malformed, truncated, over-limit, low-overlap and sharply reduced feeds fail closed. Providers without totals can silently omit individual records, so two consistent responses are evidence, not a guarantee of closure. Investigate legitimate large reductions before resetting a baseline.
- **Today's imports** uses the IST budget. **Pending review** counts all unexpired pending jobs. **Missing** includes first and second absences. History stores counts, times, source keys and bounded errors. It does not store payloads, candidate information or tokens.

## Verification

Run `npm test`, `npm run build` and `npm run jobs:sync:dry`. To isolate a fixture, run `npm run jobs:sync:dry -- --source figure-ai-greenhouse`. Dry runs never write. Run [test/job-sources.sql](test/job-sources.sql) with an administrative SQL session in a disposable migrated database to check RLS, moderation, duplicates, leases and expiry. It rolls back fixtures. For live writes, `npm run jobs:sync` uses server credentials and enabled sources. Pass `-- --source <key>` to restrict a live run. The custom JSON configuration option applies only to dry runs.
