import { createClient } from "@supabase/supabase-js";

const REQUIRED_FIELDS = ["title", "company", "location", "description", "application_url"];
// A 2 MiB image selected by the existing posting UI expands to roughly
// 2.7 MiB when encoded as a data URL.
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_LENGTHS = {
  title: 240,
  company: 200,
  company_logo: 3 * 1024 * 1024,
  location: 300,
  description: 30000,
  application_url: 2048,
};

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function cleanString(value) {
  return String(value || "").trim();
}

function plainTextFromHtml(value) {
  return cleanString(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeUrl(value) {
  const trimmed = cleanString(value);
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isValidUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function parseOptionalNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function validateJob(body) {
  const errors = {};
  const applicationUrl = normalizeUrl(body.application_url || body.apply_url);
  const descriptionText = plainTextFromHtml(body.description);

  for (const field of REQUIRED_FIELDS) {
    if (field === "application_url") {
      if (!applicationUrl) errors.application_url = "Application URL is required.";
      continue;
    }
    if (field === "description") {
      if (!descriptionText) errors.description = "Description is required.";
      continue;
    }
    if (!cleanString(body[field])) {
      errors[field] = `${field.replace("_", " ")} is required.`;
    }
  }

  if (applicationUrl && !isValidUrl(applicationUrl)) {
    errors.application_url = "Application URL must be a valid URL.";
  }

  for (const [field, maxLength] of Object.entries(MAX_LENGTHS)) {
    const value = field === "application_url"
      ? applicationUrl
      : field === "description"
        ? descriptionText
        : cleanString(body[field]);
    if (value.length > maxLength) {
      errors[field] = `${field.replace("_", " ")} must be ${maxLength} characters or fewer.`;
    }
  }

  if (Array.isArray(body.skills)) {
    if (body.skills.length > 20 || body.skills.some((skill) => cleanString(skill).length > 80)) {
      errors.skills = "Use at most 20 skills, with 80 characters or fewer per skill.";
    }
  }

  const salaryMin = parseOptionalNumber(body.salary_min);
  const salaryMax = parseOptionalNumber(body.salary_max);
  const hasSalaryMin = body.salary_min !== null && body.salary_min !== undefined && body.salary_min !== "";
  const hasSalaryMax = body.salary_max !== null && body.salary_max !== undefined && body.salary_max !== "";

  if (hasSalaryMin !== hasSalaryMax) {
    errors.salary = "Enter both min and max salary, or leave both blank.";
  } else if (hasSalaryMin && (salaryMin === null || salaryMax === null || salaryMin > salaryMax)) {
    errors.salary = "Salary range is invalid.";
  }

  return {
    applicationUrl,
    descriptionText,
    errors,
    salaryMin,
    salaryMax,
  };
}

function bearerToken(req) {
  const authorization = cleanString(req?.headers?.authorization || req?.headers?.Authorization);
  return authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
}

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { ok: false, error: "Method not allowed." });
  }

  let requestBodyBytes = 0;
  try {
    requestBodyBytes = Buffer.byteLength(
      typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}),
      "utf8",
    );
  } catch {
    return json(res, 400, { ok: false, error: "Invalid request body." });
  }
  if (requestBodyBytes > MAX_BODY_BYTES) {
    return json(res, 413, { ok: false, error: "Request body is too large." });
  }

  let body = req.body && typeof req.body === "object" ? req.body : {};
  if (typeof req.body === "string") {
    try {
      body = JSON.parse(req.body);
    } catch {
      return json(res, 400, { ok: false, error: "Invalid JSON body." });
    }
  }
  const {
    applicationUrl,
    descriptionText,
    errors,
    salaryMin,
    salaryMax,
  } = validateJob(body);

  if (Object.keys(errors).length > 0) {
    return json(res, 400, { ok: false, error: "Please fix the highlighted fields.", errors });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return json(res, 500, { ok: false, error: "Job submission service is not configured." });
  }

  let postedBy = null;
  const accessToken = bearerToken(req);
  if (accessToken) {
    const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !authData?.user?.id) {
      return json(res, 401, { ok: false, error: "Your session is invalid or expired. Please sign in again." });
    }
    postedBy = authData.user.id;
  }

  const row = {
    title: cleanString(body.title),
    company: cleanString(body.company),
    company_logo: cleanString(body.company_logo),
    location: cleanString(body.location),
    salary_min: salaryMin,
    salary_max: salaryMax,
    currency: cleanString(body.currency) || "USD",
    job_type: cleanString(body.job_type) || "Full-time",
    experience_level: cleanString(body.experience_level) || "2+ years",
    remote: Boolean(body.remote),
    remote_type: body.hybrid || body.remote_type === "hybrid" ? "hybrid" : body.remote ? "remote" : "onsite",
    skills: Array.isArray(body.skills) ? body.skills.map(cleanString).filter(Boolean).slice(0, 20) : [],
    description: descriptionText,
    apply_url: applicationUrl,
    featured: false,
    category: cleanString(body.category) || "AI Engineering",
    status: "pending_review",
    posted_by: postedBy,
    source_name: "manual",
    source_url: applicationUrl,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("jobs")
    .insert(row)
    .select("id,status")
    .single();

  if (error) {
    console.error("Job submission failed:", error);
    return json(res, 500, { ok: false, error: "Could not submit job. Please try again." });
  }

  return json(res, 201, {
    ok: true,
    job: {
      id: data.id,
      status: data.status || "pending_review",
    },
  });
}
