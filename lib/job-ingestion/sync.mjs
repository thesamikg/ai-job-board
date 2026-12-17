import { createClient } from "@supabase/supabase-js";
import { databaseSource, loadConfig } from "./config.mjs";
import { fetchSourceJobs } from "./providers.mjs";
import { selectImports } from "./selection.mjs";
import { normalizeSourceJobs } from "./normalize.mjs";

const STALE_RUN_MINUTES = 45;
const ORCHESTRATION_SOURCE = Object.freeze({
  key: "__job-sync__",
  provider: "orchestrator",
});

export function adminClient(env = process.env) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Dry-run mode does not require them.");
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function isCurrentlyActive(row, now) {
  if (!row?.expires_at) return true;
  const expiry = new Date(row.expires_at);
  return !Number.isNaN(expiry.getTime()) && expiry > now;
}

async function createRunLog(db, source, startedAt) {
  const staleBefore = new Date(new Date(startedAt).getTime() - STALE_RUN_MINUTES * 60 * 1000).toISOString();
  const { error: staleRunError } = await db
    .from("job_import_runs")
    .update({
      status: "failed",
      completed_at: startedAt,
      error_message: `Automatically released after ${STALE_RUN_MINUTES} minutes without completion.`,
    })
    .eq("source_name", source.key)
    .eq("status", "running")
    .lt("started_at", staleBefore);
  if (staleRunError) {
    throw new Error(`Could not release stale ${source.key} import lock: ${staleRunError.message}`);
  }

  const { data, error } = await db
    .from("job_import_runs")
    .insert({
      source_name: source.key,
      provider: source.provider,
      status: "running",
      started_at: startedAt,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new Error(`A job sync is already running for ${source.key}.`);
    }
    throw new Error(`Could not create import log. Apply migration 009 first: ${error.message}`);
  }
  return data.id;
}

async function finishRunLog(db, runId, values) {
  if (!runId) return;
  const { error } = await db
    .from("job_import_runs")
    .update({ ...values, completed_at: new Date().toISOString() })
    .eq("id", runId)
    .eq("status", "running");
  if (error) throw new Error(`Could not finish import log: ${error.message}`);
}

export function assertSafeSnapshot(source, incomingJobs, existingRows, syncStartedAt) {
  const normalizedCount = incomingJobs.length;
  if (normalizedCount === 0) {
    throw new Error("No listed jobs in snapshot; refusing to expire the existing snapshot.");
  }

  const now = new Date(syncStartedAt);
  const activeExistingCount = existingRows.filter((row) => isCurrentlyActive(row, now)).length;
  if (activeExistingCount === 0) return;

  const minimumSafeCount = Math.ceil(activeExistingCount * source.minimumActiveRatio);
  if (normalizedCount < minimumSafeCount) {
    throw new Error(
      `Snapshot shrank from ${activeExistingCount} active jobs to ${normalizedCount}; ` +
        `minimum safe count is ${minimumSafeCount}.`,
    );
  }

  const incomingIds = new Set(incomingJobs.map((job) => String(job.external_job_id)));
  const overlapCount = existingRows.filter(
    (row) => isCurrentlyActive(row, now) && incomingIds.has(String(row.external_job_id)),
  ).length;
  const minimumOverlap = Math.ceil(activeExistingCount * (source.minimumOverlapRatio ?? 0.25));
  if (overlapCount < minimumOverlap) {
    throw new Error(
      `Snapshot overlaps only ${overlapCount} of ${activeExistingCount} active jobs; ` +
        `minimum safe overlap is ${minimumOverlap}.`,
    );
  }
}

async function prepareSource({ db, source, dryRun, logger, remaining }) {
  const syncStartedAt = new Date().toISOString();
  let runId = null;
  if (!dryRun) runId = await createRunLog(db, source, syncStartedAt);

  let fetched = 0;
  try {
    const postings = await fetchSourceJobs(source);
    fetched = postings.length;
    const normalized = normalizeSourceJobs(postings, source, syncStartedAt);

    if (normalized.rejectionReasons["missing-required-field"])
      throw new Error("Incomplete posting after normalization.");
    const seen = postings.filter((job) => job.listed !== false).map((job) => job.externalId);
    assertSafeSnapshot(
      source,
      seen.map((external_job_id) => ({ external_job_id })),
      (source.previousIds || []).map((external_job_id) => ({ external_job_id })),
      syncStartedAt,
    );
    if (dryRun) {
      const summary = {
        source: source.key,
        provider: source.provider,
        dryRun: true,
        fetched: postings.length,
        matched: normalized.jobs.length,
        filtered: normalized.rejectedCount,
        rejectionReasons: normalized.rejectionReasons,
        sample: normalized.jobs.slice(0, 3).map((job) => ({ title: job.title, category: job.category })),
      };
      logger.info?.(
        `[job-sync] ${source.key}: fetched ${summary.fetched}, matched ${summary.matched} (dry run)`,
      );
      return summary;
    }

    const jobs = normalized.jobs;
    let candidates = [];
    if (remaining && jobs.length) {
      const { data, error } = await db.rpc("job_import_candidates", {
        p_provider: source.provider,
        p_jobs: jobs.map(({ external_job_id, apply_url, company, title, location, duplicate_hash }) => ({
          external_job_id,
          apply_url,
          company,
          title,
          location,
          duplicate_hash,
        })),
      });
      if (error || !data) throw new Error("Snapshot duplicate check failed.");
      candidates = jobs
        .filter((job) => Object.hasOwn(data, job.external_job_id))
        .map((job) => ({ job, urlKey: data[job.external_job_id] }));
    }
    return { source, runId, seen, fetched, jobs, candidates };
  } catch (error) {
    if (runId) await recordFailure(db, runId, fetched, error, logger);
    throw error;
  }
}

async function recordFailure(db, runId, fetched, error, logger) {
  try {
    await finishRunLog(db, runId, {
      status: "failed",
      fetched_count: fetched,
      error_message: safeError(error),
    });
  } catch {
    logger.error?.("[job-sync] Could not record failure.");
  }
}

async function applySnapshot(db, { source, runId, seen, fetched, jobs }, selected) {
  const { data, error } = await db.rpc("apply_job_snapshot", {
    p_run: runId,
    p_revision: source.revision,
    p_seen: seen,
    p_fetched: fetched,
    // Send every match for refreshes and every listed identity for expiry.
    p_jobs: jobs.map((job) => (selected.has(job) ? job : { ...job, defer_import: true })),
  });
  if (error)
    throw new Error(
      "Snapshot write failed (" + (error.code || "database") + "). Check migrations and source settings.",
    );
  return { source: source.key, provider: source.provider, fetched, matched: jobs.length, ...data };
}

function safeError(error) {
  if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError)
    return "Network error or malformed provider response.";
  return /^(Snapshot|No listed|Incomplete|Invalid|Source |Greenhouse |Ashby |Lever |Response exceeds|A job sync)/.test(
    error.message,
  )
    ? error.message.slice(0, 240)
    : "Source sync failed. Check connection and configuration.";
}

export async function runJobSync(options = {}) {
  const { configPath, dryRun = false, env = process.env, logger = console, sourceKeys = [] } = options;
  const db = dryRun ? null : options.db || adminClient(env);
  let config;
  if (dryRun) config = await loadConfig(configPath);
  else {
    const { data, error } = await db
      .from("job_sources")
      .select("*")
      .eq("enabled", true)
      .is("removed_at", null)
      .order("created_at")
      .order("key");
    if (error) throw new Error("Cannot load job sources. Check migration 010.");
    config = { sources: data.map(databaseSource) };
  }
  const requested = new Set(sourceKeys.map(String));
  const unknownSources = [...requested].filter((key) => !config.sources.some((source) => source.key === key));
  if (unknownSources.length > 0) {
    throw new Error(`Unknown job source(s): ${unknownSources.join(", ")}`);
  }

  const sources = config.sources.filter(
    (source) => source.enabled !== false && (requested.size === 0 || requested.has(source.key)),
  );

  let remaining = 0;
  if (!dryRun) {
    const { data, error } = await db.from("job_import_progress").select("daily_limit,imported").single();
    if (error || !data) throw new Error("Cannot load import allowance. Check migration 011.");
    remaining = Math.max(0, data.daily_limit - data.imported);
  }
  const orchestrationStartedAt = new Date().toISOString();
  const orchestrationRunId = dryRun
    ? null
    : await createRunLog(db, ORCHESTRATION_SOURCE, orchestrationStartedAt);
  const results = [];
  const failures = [];
  const snapshots = [];
  function failed(source, error) {
    failures.push({ source: source.key, error: safeError(error) });
    logger.error?.(`[job-sync] ${source.key} failed: ${safeError(error)}`);
  }
  for (const source of sources) {
    try {
      const snapshot = await prepareSource({ db, source, dryRun, logger, remaining });
      if (dryRun) results.push(snapshot);
      else snapshots.push(snapshot);
    } catch (error) {
      failed(source, error);
    }
  }

  const selected = await selectImports(
    snapshots.flatMap((snapshot) => snapshot.candidates),
    remaining,
  );
  for (const snapshot of snapshots) {
    try {
      results.push(await applySnapshot(db, snapshot, selected));
    } catch (error) {
      await recordFailure(db, snapshot.runId, snapshot.fetched, error, logger);
      failed(snapshot.source, error);
    }
  }

  const summary = {
    ok: failures.length === 0,
    dryRun,
    startedSources: sources.length,
    succeededSources: results.length,
    failedSources: failures.length,
    results,
    failures,
  };
  if (orchestrationRunId) {
    const totals = (field) => results.reduce((sum, result) => sum + (Number(result[field]) || 0), 0);
    try {
      await finishRunLog(db, orchestrationRunId, {
        status: summary.ok ? "succeeded" : "failed",
        fetched_count: totals("fetched"),
        matched_count: totals("matched"),
        inserted_count: totals("inserted"),
        updated_count: totals("updated"),
        expiring_count: totals("expiring"),
        error_message: summary.ok ? null : `${summary.failedSources} source(s) failed.`,
        metadata: {
          startedSources: summary.startedSources,
          succeededSources: summary.succeededSources,
          failedSources: summary.failedSources,
          failures,
        },
      });
    } catch (logError) {
      logger.error?.(`[job-sync] Could not release orchestration lock: ${logError.message}`);
    }
  }
  return summary;
}
