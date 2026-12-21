# AIRoboticsJob job imports

Supabase Cron sends one authenticated POST per day to the existing Netlify site. A Netlify background function processes enabled sources sequentially. Supabase holds the source registry, jobs, moderation decisions and run history. No LLM, scraper, paid data feed or separate server is required. Existing hosting, transfer and database usage still count toward plan quotas.

## Rollout

1. Review the SQL against your project in staging. Check existing policies, the admin allowlist, job status values, and any custom checks on nullable fields. Public REST metadata alone cannot verify those details. Apply only outstanding migrations, in the order below. Each of 009 and 010 is transactional. Resolve any conflicting status constraints or duplicate identities before retrying. Do not rerun old migrations on production.
2. Configure the Netlify environment and deploy the Vite app with the functions in this repository. The old six-hour schedule must be inactive. Use a separate Supabase project and secrets for previews or omit production credentials there. The standalone Vite dev server does not run Netlify functions.
3. Confirm the administrator's verified Supabase email appears in public.admin_users. If upgrading from a project without that table, run 008 and add the trusted admin with `insert into public.admin_users(email) values(lower('replace-with-verified-admin-email')) on conflict do nothing;` in the same maintenance window. Never copy unverified profile roles. Migration 008 defines public.is_admin(). The browser role or email configuration alone cannot authorize source management. In staging, enable one approved board under **Admin → Job Sources**. Select **Sync**, wait for a completed history entry, and open **Jobs → Pending**. Check the original link, edit, then approve or reject. Sync again and check the moderation decision and row count.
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

The following additional boards were checked on December 21, 2026. Their live settings are in **Admin → Job Sources**. The bundled dry-run examples remain the original ten sources.

| Company | Provider | Verified board identifier |
| --- | --- | --- |
| Cohere | Ashby | [cohere](https://jobs.ashbyhq.com/cohere) |
| ElevenLabs | Ashby | [ElevenLabs](https://jobs.ashbyhq.com/ElevenLabs) |
| Harvey | Ashby | [harvey](https://jobs.ashbyhq.com/harvey) |
| Replit | Ashby | [replit](https://jobs.ashbyhq.com/replit) |
| Sierra | Ashby | [Sierra](https://jobs.ashbyhq.com/Sierra) |
| Thinking Machines Lab | Ashby | [ThinkingMachines](https://jobs.ashbyhq.com/ThinkingMachines) |
| Suno | Ashby | [suno](https://jobs.ashbyhq.com/suno) |
| LangChain | Ashby | [langchain](https://jobs.ashbyhq.com/langchain) |
| Baseten | Ashby | [baseten](https://jobs.ashbyhq.com/baseten) |
| Sarvam AI | Ashby | [sarvam](https://jobs.ashbyhq.com/sarvam) |
| Together AI | Greenhouse | [togetherai](https://job-boards.greenhouse.io/togetherai) |
| Scale AI | Greenhouse | [scaleai](https://job-boards.greenhouse.io/scaleai) |
| Glean | Greenhouse | [gleanwork](https://job-boards.greenhouse.io/gleanwork) |
| Mercor | Ashby | [mercor](https://jobs.ashbyhq.com/mercor) |
| Cognition | Ashby | [cognition](https://jobs.ashbyhq.com/cognition) |
| Deepgram | Ashby | [Deepgram](https://jobs.ashbyhq.com/Deepgram) |
| Synthesia | Ashby | [synthesia](https://jobs.ashbyhq.com/synthesia) |
| Tenstorrent | Greenhouse | [tenstorrent](https://job-boards.greenhouse.io/tenstorrent) |
| Modal | Ashby | [modal](https://jobs.ashbyhq.com/modal) |
| Decagon | Ashby | [decagon](https://jobs.ashbyhq.com/decagon) |
| Apptronik | Greenhouse | [apptronik](https://apptronik.com/careers/job-listings) |
| Waymo | Greenhouse | [waymo](https://careers.withwaymo.com/) |
| Nuro | Greenhouse | [nuro](https://www.nuro.ai/careers) |
| Path Robotics | Greenhouse | [pathrobotics](https://www.path-robotics.com/careers) |
| Zoox | Lever | [zoox](https://jobs.lever.co/zoox) |
| Dexterity | Lever | [dexterity](https://jobs.lever.co/dexterity) |
| Standard Bots | Ashby | [StandardBots](https://jobs.ashbyhq.com/StandardBots) |
| Sunday Robotics | Ashby | [sunday](https://jobs.ashbyhq.com/sunday) |
| Tutor Intelligence | Ashby | [tutor-intelligence](https://jobs.ashbyhq.com/tutor-intelligence) |
| Sereact | Ashby | [sereact](https://jobs.ashbyhq.com/sereact) |
| Generalist | Ashby | [generalist](https://jobs.ashbyhq.com/generalist) |
| Eka Robotics | Ashby | [ekarobotics](https://jobs.ashbyhq.com/ekarobotics) |
| Bedrock Robotics | Ashby | [bedrock-robotics](https://jobs.ashbyhq.com/bedrock-robotics) |
| Wayve | Ashby | [wayve](https://jobs.ashbyhq.com/wayve) |
| Dexmate | Ashby | [dexmate](https://jobs.ashbyhq.com/dexmate) |
| General Robotics | Ashby | [generalrobotics](https://jobs.ashbyhq.com/generalrobotics) |
| Calder | Ashby | [calder](https://jobs.ashbyhq.com/calder) |
| Analog | Ashby | [analog](https://jobs.ashbyhq.com/analog) |
| Outrider | Greenhouse | [outrider](https://job-boards.greenhouse.io/outrider) |
| Locus Robotics | Greenhouse | [locusrobotics](https://job-boards.greenhouse.io/locusrobotics) |

### Additional 50 sources verified December 21, 2026

The first 25 boards cover AI applications, models and infrastructure. The remaining 25 cover robotics, embodied AI and autonomy. Check **Job Sources → Recent syncs** for the latest 100 source runs.

| Company | Provider | Verified board identifier |
| --- | --- | --- |
| OpenRouter | Ashby | [OpenRouter](https://jobs.ashbyhq.com/OpenRouter) |
| Cartesia | Ashby | [cartesia](https://jobs.ashbyhq.com/cartesia) |
| OpenArt AI | Ashby | [openart](https://jobs.ashbyhq.com/openart) |
| Lovable | Ashby | [lovable](https://jobs.ashbyhq.com/lovable) |
| Granola | Ashby | [granola](https://jobs.ashbyhq.com/granola) |
| Legora | Ashby | [legora](https://jobs.ashbyhq.com/legora) |
| Exa | Ashby | [exa](https://jobs.ashbyhq.com/exa) |
| Factory | Ashby | [factory](https://jobs.ashbyhq.com/factory) |
| Braintrust | Ashby | [braintrust](https://jobs.ashbyhq.com/braintrust) |
| Pinecone | Ashby | [pinecone](https://jobs.ashbyhq.com/pinecone) |
| Pika | Ashby | [pika](https://jobs.ashbyhq.com/pika) |
| Anyscale | Ashby | [anyscale](https://jobs.ashbyhq.com/anyscale) |
| Lambda | Ashby | [lambda](https://jobs.ashbyhq.com/lambda) |
| Crusoe | Ashby | [crusoe](https://jobs.ashbyhq.com/crusoe) |
| WRITER | Ashby | [writer](https://jobs.ashbyhq.com/writer) |
| Abridge | Ashby | [abridge](https://jobs.ashbyhq.com/abridge) |
| Prime Intellect | Ashby | [primeintellect](https://jobs.ashbyhq.com/primeintellect) |
| SambaNova Systems | Greenhouse | [sambanovasystems](https://sambanova.ai/company/careers/job-openings) |
| Nebius | Greenhouse | [nebius](https://careers.nebius.com/) |
| HeyGen | Greenhouse | [heygen](https://job-boards.greenhouse.io/heygen) |
| CoreWeave | Greenhouse | [coreweave](https://coreweave.com/careers) |
| Databricks | Greenhouse | [databricks](https://www.databricks.com/company/careers/open-positions) |
| AssemblyAI | Greenhouse | [assemblyai](https://job-boards.greenhouse.io/assemblyai) |
| Graphcore | Greenhouse | [graphcore](https://job-boards.greenhouse.io/graphcore) |
| Snorkel AI | Greenhouse | [snorkelai](https://snorkel.ai/join-us/) |
| Applied Intuition | Ashby | [applied](https://jobs.ashbyhq.com/applied) |
| Aurora | Ashby | [aurora-operations-inc](https://jobs.ashbyhq.com/aurora-operations-inc) |
| Skydio | Ashby | [skydio](https://jobs.ashbyhq.com/skydio) |
| Venti Technologies | Ashby | [GoVenti](https://jobs.ashbyhq.com/GoVenti) |
| Torc Robotics | Greenhouse | [torcrobotics](https://job-boards.greenhouse.io/torcrobotics) |
| May Mobility | Greenhouse | [maymobility](https://job-boards.greenhouse.io/maymobility) |
| Motional | Greenhouse | [motional](https://motional.com/open-positions) |
| Gravis Robotics | Lever | [gravisrobotics](https://jobs.lever.co/gravisrobotics) |
| Maven Robotics | Greenhouse | [mavenrobotics](https://careers.mavenrobotics.ai/) |
| RobCo | Ashby | [robco](https://jobs.ashbyhq.com/robco) |
| Dyna Robotics | Ashby | [dyna-robotics](https://jobs.ashbyhq.com/dyna-robotics) |
| Orchard Robotics | Ashby | [orchard](https://jobs.ashbyhq.com/orchard) |
| Carbon Robotics | Ashby | [carbon-robotics](https://jobs.ashbyhq.com/carbon-robotics) |
| Rhoda AI | Ashby | [rhoda-ai](https://jobs.ashbyhq.com/rhoda-ai) |
| Contoro Robotics | Ashby | [contoro](https://jobs.ashbyhq.com/contoro) |
| Mecka AI | Ashby | [mecka.ai](https://jobs.ashbyhq.com/mecka.ai) |
| XDOF | Ashby | [xdof](https://jobs.ashbyhq.com/xdof) |
| Embo | Ashby | [Embo](https://jobs.ashbyhq.com/Embo) |
| Infi Robotics | Ashby | [infirobotics](https://jobs.ashbyhq.com/infirobotics) |
| WorldEngine AI | Ashby | [worldengine](https://jobs.ashbyhq.com/worldengine) |
| Andromeda Surgical | Ashby | [andromedasurgical](https://jobs.ashbyhq.com/andromedasurgical) |
| microagi | Ashby | [microagi](https://jobs.ashbyhq.com/microagi) |
| Somm Robotics | Ashby | [sommrobotics](https://jobs.ashbyhq.com/sommrobotics) |
| Navflex | Ashby | [navflex](https://jobs.ashbyhq.com/navflex) |
| ANYbotics | Lever | [anybotics](https://jobs.lever.co/anybotics) |

The December 17 checks found that [Hugging Face](https://apply.workable.com/huggingface) uses Workable, [Boston Dynamics](https://bostondynamics.com/careers/) links to Workday, and [NVIDIA](https://jobs.nvidia.com/) uses its own hiring portal. [Google DeepMind](https://deepmind.google/careers/) directs applicants to Google Careers. Wayve now has a verified Ashby board.

To add a company, follow its careers link to the public board. Copy the board slug alone. In **Job Sources → Add source**, enter company, provider, identifier, HTTPS careers page and optional HTTPS logo. Save and enable when authorized. The server validates the provider feed before enabling it. Confirm the company identity manually, since a working slug can belong to another company. Synced identifiers stay fixed to preserve history. Disable the old source and add a new board if the company changes provider. Disabling stops refreshes and expiry checks for that source.

### Provider checks and limits

- [Greenhouse](https://docs.greenhouse.io/job-board.html) documents public GET listings, encoded content and meta.total. Requests may be rate limited. The adapter checks totals and uses first_published when present.
- [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) describes an organization's own careers page. The jobs array includes isListed, publishedAt (most recent publication) and optional compensation. Direct-link-only postings are excluded. [Customer terms](https://www.ashbyhq.com/terms) do not establish blanket third-party publication permission.
- [Lever](https://github.com/lever/postings-api) describes public postings as accessible to third parties. The adapter pages through the JSON array with skip and limit. The numeric application submission limit concerns POSTs. All applications go to the employer. See also [Lever terms](https://www.lever.co/terms-of-service/).

No fixed GET allowance was established in these public endpoint guides. Requests are server-side, spaced by at least 350 ms within a run, with a 20-second request timeout, one bounded retry for transient errors, and Retry-After handling. A long Retry-After defers work until a later run. Admin validation uses a 10-second request timeout without retries. Fixed hosts, validated identifiers and disabled redirects prevent use of arbitrary fetch destinations. Board limits are 2,000 jobs and 20 MiB per response. Watch the 15-minute background runtime as the registry grows. A stale lease is recoverable after 45 minutes.

## Data handling

- Each new board starts 48 hours before its registration time (job_sources.created_at). Existing boards retain the original lower bound of December 19, 2026 at 14:22:06 IST. Editing or temporarily disabling a board keeps its original start. Later daily and manual syncs can pick up missed postings without a rolling age limit. Older openings stay in the presence check for expiry, but their contents are skipped. Undated listings need a prior board snapshot and a newly observed ID. Dates come from each provider, so republications can carry a new date. Existing moderation and duplicate checks still apply.

- [config/job-sources.json](config/job-sources.json) contains shared thresholds, keywords and the dry-run examples. Live syncs read enabled rows from Supabase. [normalize.mjs](lib/job-ingestion/normalize.mjs) scores and classifies roles by title, team, department and specific description phrases. All valid public openings from enabled boards qualify for review across every department. Keywords never block a listing. Unclassified jobs use the editable Other category. Descriptions become plain text. Missing pay, dates, work mode and experience stay unknown. Only explicit annual ranges are displayed. Review classification and pay before approval.
- Every new listing enters pending_review. Matching uses provider and ID, normalized URL, and company/title/location. Identical titles at the same location may collapse distinct requisitions. History counts updated rows as refreshed matches. Delete spam retains suppression keys. Field-level overrides protect administrator edits, including during a concurrent sync. Original posting dates and moderation decisions never refresh automatically. Existing imports without field history retain their editorial copy.
- Each complete feed commits with its history in one transaction. Presence uses all publicly listed IDs. Missing once flags a listing. Missing twice sets expires_at and hides it through RLS. A reappearance requires explicit reapproval to clear expiry. Empty, malformed, truncated, over-limit, low-overlap and sharply reduced feeds fail closed. Providers without totals can silently omit individual records, so two consistent responses are evidence, not a guarantee of closure. Investigate legitimate large reductions before resetting a baseline.
- **Imported today** uses completed source runs since UTC midnight. **Pending review** counts unexpired imports. **Missing** includes first and second absences. History stores counts, times, source keys and bounded errors. It does not store payloads, candidate information or tokens.

## Verification

Run `npm test`, `npm run build` and `npm run jobs:sync:dry`. To isolate a fixture, run `npm run jobs:sync:dry -- --source figure-ai-greenhouse`. Dry runs never write. Run [test/job-sources.sql](test/job-sources.sql) with an administrative SQL session in a disposable migrated database to check RLS, moderation, duplicates, leases and expiry. It rolls back fixtures. For live writes, `npm run jobs:sync` uses server credentials and enabled sources. Pass `-- --source <key>` to restrict a live run. The custom JSON configuration option applies only to dry runs.
