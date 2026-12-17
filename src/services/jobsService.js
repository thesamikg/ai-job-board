import { supabase, isSupabaseConfigured } from "../lib/supabase";
import {
  DEFAULT_CATEGORY,
  DEFAULT_EXPERIENCE_LEVEL,
  normalizeExperienceLevel,
  normalizeJobCategory,
} from "../data/jobs";

/**
 * Convert DB row (snake_case) to app format (camelCase)
 */
function toJob(row) {
  if (!row) return null;
  let skills = [];
  if (Array.isArray(row.skills)) {
    skills = row.skills;
  } else if (row.skills) {
    try {
      const parsedSkills = JSON.parse(row.skills);
      skills = Array.isArray(parsedSkills) ? parsedSkills : [];
    } catch {
      skills = [];
    }
  }

  const postedAt = row.posted_at ? new Date(row.posted_at) : null;
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    companyLogo: row.company_logo || "",
    location: row.location || "Not specified",
    salary_min: row.salary_min ?? null,
    salary_max: row.salary_max ?? null,
    currency: row.currency || null,
    job_type: row.job_type || null,
    experience_level: row.external_job_id ? row.experience_level : normalizeExperienceLevel(row.experience_level),
    remote: Boolean(row.remote),
    hybrid: Boolean(row.hybrid) || row.remote_type === "hybrid",
    skills,
    description: row.description || "",
    apply_url: row.apply_url || "",
    posted_at: postedAt && Number.isFinite(postedAt.getTime()) ? postedAt : null,
    featured: Boolean(row.featured),
    category: normalizeJobCategory(row.category) || DEFAULT_CATEGORY,
    status: row.status || "pending_review",
    posted_by: row.posted_by || null,
    sourceProvider: row.source_provider,
    unknownMode: Boolean(row.external_job_id && !row.remote_type),
    sourceName: row.source_name || "manual",
    sourceUrl: row.source_url || "",
    externalJobId: row.external_job_id || null,
    relevanceScore: row.relevance_score ?? null,
    expiresAt: row.expires_at || null,
  };
}

/**
 * Convert app job format to DB row (snake_case)
 */
function toRow(job) {
  return {
    title: job.title,
    company: job.company,
    company_logo: job.companyLogo || "",
    location: job.location || "Remote",
    salary_min: job.salary_min ?? null,
    salary_max: job.salary_max ?? null,
    currency: job.currency || "USD",
    job_type: job.job_type || "Full-time",
    experience_level: normalizeExperienceLevel(job.experience_level) || DEFAULT_EXPERIENCE_LEVEL,
    remote: Boolean(job.remote),
    remote_type: job.hybrid ? "hybrid" : job.remote ? "remote" : "onsite",
    skills: Array.isArray(job.skills) ? job.skills : [],
    description: job.description || "",
    apply_url: job.apply_url || "",
    featured: Boolean(job.featured),
    category: normalizeJobCategory(job.category) || DEFAULT_CATEGORY,
    status: job.status || "pending_review",
    posted_by: job.posted_by || null,
  };
}

/**
 * Fetch jobs from Supabase
 */
export async function fetchJobs(options = {}) {
  const { includeAll = false } = options;
  if (!isSupabaseConfigured || !supabase) {
    return [];
  }

  let query = supabase
    .from("jobs")
    .select("*")
    .order("posted_at", { ascending: false, nullsFirst: false }).order("id");

  if (!includeAll) {
    query = query
      .eq("status", "published")
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
  }

  const jobs = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await query.range(start, start + 499);
    if (error) throw error;
    jobs.push(...data.map(toJob));
    if (data.length < 500) return jobs;
  }
}

export async function editJob(job, form) {
  const changes = {};
  for (const field of ["title","company","location","category","description","apply_url"]) {
    const value = form.get(field).trim();
    if (!value) throw new Error("Fill all fields.");
    if (value !== job[field]) changes[field] = value;
  }
  if (changes.apply_url && !/^https:\/\//i.test(changes.apply_url)) throw new Error("Use an HTTPS application URL.");
  if (changes.description) changes.short_summary = null;
  const {data,error} = await supabase.from("jobs").update({...changes,updated_at:new Date().toISOString()})
    .eq("id",job.id).select("*").single();
  if (error) throw error;
  return toJob(data);
}

/**
 * Submit a new job through the server API.
 */
export async function addJob(job) {
  const row = toRow(job);
  if (job.posted_at) {
    const postedAt = new Date(job.posted_at);
    if (!Number.isNaN(postedAt.getTime())) {
      row.posted_at = postedAt.toISOString();
    }
  }

  const headers = { "Content-Type": "application/json" };
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data?.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  }

  const response = await fetch("/api/jobs", {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...row,
      application_url: row.apply_url,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || "Could not submit job.");
  }

  return { ...job, id: payload.job?.id, status: payload.job?.status || "pending_review" };
}

// Require the exact state the moderator reviewed. A stale click in another
// tab must not overwrite a decision or delete a newly published job.
function reviewedJob(query, job) {
  const row = query.eq("id", job.id).eq("status", job.status);
  return job.expiresAt ? row.eq("expires_at", job.expiresAt) : row.is("expires_at", null);
}

export async function updateJobStatus(job, status) {
  if (!isSupabaseConfigured || !supabase) throw new Error("Supabase is not configured");
  const now = new Date().toISOString();
  const updates = { status, updated_at: now };
  if (status === "published") updates.expires_at = null;
  if (status === "expired") updates.expires_at = now;
  const { data, error } = await reviewedJob(supabase.from("jobs").update(updates), job).select("*").single();
  if (error) throw error;
  return toJob(data);
}

export async function deleteJob(job) {
  if (!isSupabaseConfigured || !supabase) throw new Error("Supabase is not configured");
  const { error } = await reviewedJob(supabase.from("jobs").delete(), job).select("id").single();
  if (error) throw error;
}
