import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { databaseSource } from "./config.mjs";
import { fetchSourceJobs } from "./providers.mjs";
import { requireSyncToken } from "./auth.mjs";

export async function isAdministrator(request, env = process.env) {
  const authorization = request.headers.get("authorization");
  if (!/^Bearer [^\s]+$/.test(authorization || "")) return false;
  const client = createClient(env.SUPABASE_URL || env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.rpc("is_admin");
  return !error && data === true;
}

export function sourceFields(input) {
  const { company, provider, board_id, career_url, logo, enabled } = input;
  if (
    typeof company !== "string" ||
    !company.trim() ||
    company.length > 200 ||
    !["greenhouse", "ashby", "lever"].includes(provider) ||
    typeof board_id !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(board_id) ||
    typeof enabled !== "boolean"
  )
    throw new Error("Invalid source fields.");
  function https(value) {
    if (typeof value !== "string" || value.length > 2048) throw new Error();
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error();
    return parsed.href;
  }
  return {
    company: company.trim(),
    provider,
    board_id,
    logo: logo ? https(logo) : null,
    career_url: https(career_url),
    enabled,
    revision: randomUUID(),
  };
}

export async function enqueue(key = null, env = process.env) {
  // Use the configured Netlify origin, never a caller-controlled Host header.
  const url = new URL("/internal/job-sync-background", env.DEPLOY_URL || env.URL);
  if (url.protocol !== "https:") throw new Error("HTTPS required.");
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + requireSyncToken(env), "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!response.ok) throw new Error("Cannot enqueue sync.");
}

function activeLock(db) {
  const cutoff = new Date(Date.now() - 45 * 60000).toISOString();
  return db
    .from("job_import_runs")
    .select("id")
    .eq("provider", "orchestrator")
    .eq("status", "running")
    .gt("started_at", cutoff)
    .limit(1);
}

// Keep in step with supabase/schedule-job-sync.sql.
export function nextScheduledSync(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(3, 17, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

export async function dashboard(db) {
  const [sources, runs, pending, imports, lock] = await Promise.all([
    db.from("job_source_overview").select("*").order("company"),
    db
      .from("job_import_runs")
      .select("*")
      .neq("provider", "orchestrator")
      .order("started_at", { ascending: false })
      .limit(30),
    db
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review")
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`),
    db.from("job_import_progress").select("*").single(),
    activeLock(db),
  ]);
  if ([sources, runs, pending, imports, lock].some((result) => result.error))
    throw new Error("Database unavailable.");
  return {
    sources: sources.data,
    runs: runs.data,
    pending: pending.count,
    imported: imports.data.imported,
    dailyLimit: imports.data.daily_limit,
    resetsAt: imports.data.resets_at,
    nextSync: nextScheduledSync(),
    running: !!lock.data.length,
  };
}

export async function manage(db, { action, key, source, dailyLimit }) {
  if (action === "limit") {
    if (!Number.isInteger(dailyLimit) || dailyLimit < 0 || dailyLimit > 2147483647)
      return "Enter a non-negative whole number within the database range.";
    const { error } = await db
      .from("job_import_budget")
      .update({ daily_limit: dailyLimit })
      .eq("singleton", true)
      .select("daily_limit")
      .single();
    if (error) throw error;
    return;
  }
  if (key != null && (typeof key !== "string" || !/^[a-z0-9-]{1,120}$/.test(key))) return "Invalid source.";
  let current;
  if (key) {
    const { data, error } = await db
      .from("job_sources")
      .select("*")
      .eq("key", key)
      .is("removed_at", null)
      .single();
    if (error || !data) return "Source unavailable.";
    current = data;
  }
  if (action === "sync") {
    if (current && !current.enabled) return "Enable this source first.";
    const { data, error } = await activeLock(db);
    if (error) throw error;
    if (data.length) return "A sync is already running.";
    await enqueue(key);
    return;
  }
  let fields;
  if (action === "remove" && current)
    fields = { enabled: false, removed_at: new Date().toISOString(), revision: randomUUID() };
  else if (action === "save") {
    try {
      fields = sourceFields(source);
    } catch {
      return "Check the company, board identifier and HTTPS URLs.";
    }
    if (current && (current.provider !== fields.provider || current.board_id !== fields.board_id)) {
      if (current.previous_ids) return "Add a new source to change a synced board.";
    }
    if (
      fields.enabled ||
      !current ||
      current.board_id !== fields.board_id ||
      current.provider !== fields.provider
    ) {
      try {
        const jobs = await fetchSourceJobs({
          ...databaseSource({ ...fields, key: key || "validation" }),
          requestTimeoutMs: 10000,
          requestRetries: 0,
        });
        if (!jobs.some((job) => job.listed !== false)) return "No public listings found.";
      } catch {
        return "Could not verify the board. Check the identifier and try again.";
      }
    }
    if (!current) {
      const { data, error } = await db
        .from("job_sources")
        .select("*")
        .eq("provider", fields.provider)
        .ilike("board_id", fields.board_id.replaceAll("_", "\\_"))
        .maybeSingle();
      if (error) throw error;
      if (data && !data.removed_at) return "That board is already configured.";
      if (data) {
        current = data;
        fields.removed_at = null;
      }
    }
  } else return "Invalid action.";
  const { error, data } = await (
    current
      ? db.from("job_sources").update(fields).eq("key", current.key).eq("revision", current.revision)
      : db.from("job_sources").insert(fields)
  )
    .select("key")
    .single();
  if (error || !data) return "Could not save. Refresh and check for duplicate boards.";
}
