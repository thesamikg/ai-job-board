import { createHash } from "node:crypto";

const MAX_DESCRIPTION_LENGTH = 30000;
const MAX_TITLE_LENGTH = 240;
const MAX_LOCATION_LENGTH = 300;

function clean(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntitiesOnce(value) {
  const named = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return String(value || "")
    .replace(/&#x([0-9a-f]+);?/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#([0-9]+);?/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&(amp|apos|gt|lt|nbsp|quot);/gi, (_, name) => named[name.toLowerCase()]);
}

export function plainTextFromHtml(value) {
  let decoded = decodeEntitiesOnce(decodeEntitiesOnce(value));
  decoded = decoded
    .replace(/<\s*(script|style|iframe|object)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|li|h[1-6]|blockquote)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  return decoded
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function keywordMatches(text, keyword) {
  const haystack = clean(text).toLowerCase();
  const needle = clean(keyword).toLowerCase();
  if (!needle) return false;
  if (needle.length <= 3 && /^[a-z0-9]+$/.test(needle)) {
    const tokens = haystack.split(/[^a-z0-9]+/).filter(Boolean);
    return tokens.includes(needle);
  }
  return haystack.includes(needle);
}

export function evaluateRelevance(candidate, source) {
  const searchText = [candidate.title, candidate.department, candidate.team].filter(Boolean).join(" ");
  const excludedBy = source.excludeKeywords.find((keyword) => keywordMatches(searchText, keyword));
  if (excludedBy) {
    return { accepted: false, score: 0, matchedKeywords: [], reason: `excluded:${excludedBy}` };
  }

  // Descriptions can qualify generic technical roles only with specific evidence.
  const technical =
    /\b(engineers?|scientists?|researchers?|research|developers?|architects?|product|technical staff|roboticist|intern|phd|mlops|technologist)\b/i.test(
      candidate.title,
    );
  const evidence =
    technical &&
    plainTextFromHtml(candidate.description).match(
      /\b(train(?:ing)? (?:large )?language models?|computer vision algorithms?|machine learning (?:models?|pipelines?|infrastructure)|robot control|motion planning algorithms?|deep learning frameworks?)\b/i,
    );
  const matchedKeywords = source.includeKeywords.filter((keyword) => keywordMatches(searchText, keyword));
  if (!matchedKeywords.length && evidence) matchedKeywords.push(evidence[0]);
  const score = !technical || !matchedKeywords.length ? 0 : Math.min(100, 35 + matchedKeywords.length * 15);
  return {
    accepted: score > 0 && score >= source.minimumRelevanceScore,
    score,
    matchedKeywords,
    reason: score > 0 ? "matched" : "no-keyword-match",
  };
}

function normalizeUrl(value) {
  try {
    const url = new URL(clean(value));
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.hash = "";
    for (const parameter of [
      "gh_src",
      "lever-source",
      "source",
      "utm_campaign",
      "utm_content",
      "utm_medium",
      "utm_source",
      "utm_term",
    ]) {
      url.searchParams.delete(parameter);
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return "";
  }
}

function normalizeJobType(value, title = "") {
  if (/\b(intern|internship|apprentice|apprenticeship)\b/i.test(clean(title))) return "Internship";
  const normalized = clean(value || title.match(/\b(full[- ]time|part[- ]time|contract)\b/i)?.[0])
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (normalized.includes("parttime")) return "Part-time";
  if (normalized.includes("contract") || normalized.includes("temporary")) return "Contract";
  if (normalized.includes("intern")) return "Internship";
  return normalized.includes("fulltime") ? "Full-time" : null;
}

function explicitExperience(description) {
  const match = description.match(
    /\b(\d{1,2}(?:\s*[-–]\s*\d{1,2})?\+?) years? (?:of )?(?:relevant |professional |industry |work )?experience\b/i,
  );
  return match ? match[1] + " years" : null;
}

export function inferCategory(value) {
  const text = clean(value).toLowerCase();
  if (/\b(product manager|product management|ai product)\b/.test(text)) return "AI Product";
  if (/\b(slam|navigation|localization|mapping)\b/.test(text)) return "SLAM & Navigation";
  if (/\b(embedded|firmware|fpga|microcontroller)\b/.test(text)) return "Embedded Systems";
  if (/\b(control|controls|control systems)\b/.test(text)) return "Control Systems";
  if (
    /\b(robot|robotics|robotic|manipulation|mechatronics)\b/.test(text) &&
    /\b(research|researcher|scientist)\b/.test(text)
  ) {
    return "Robotics Research";
  }
  if (/\b(robot|robotics|robotic|manipulation|mechatronics)\b/.test(text)) return "Robotics Engineering";
  if (/\b(safety|alignment|red team|responsible ai)\b/.test(text)) return "AI Safety";
  if (/\b(research|researcher|scientist)\b/.test(text)) return "AI Research";
  if (/\b(autonomy|autonomous|self-driving|self driving)\b/.test(text)) return "Autonomous Systems";
  if (
    /\b(mlops|ai infrastructure|ml infrastructure|machine learning platform|model platform|ml platform)\b/.test(
      text,
    )
  )
    return "MLOps";
  if (/\b(llms?|language models?|nlp|natural language|speech)\b/.test(text)) return "NLP";
  if (/\b(deep learning|neural network)\b/.test(text)) return "Deep Learning";
  if (/\b(computer vision|perception|vision)\b/.test(text)) return "AI/ML Engineering";
  if (/\b(ux|user experience|product design)\b/.test(text)) return "AI UX";
  if (/\b(solutions|solution architect|customer engineer)\b/.test(text)) return "AI Solutions";
  if (/\b(machine learning|\bml\b|data scientist|reinforcement learning)\b/.test(text))
    return "AI/ML Engineering";
  if (/\b(hardware|mechanical|electrical|manufacturing|actuator)\b/.test(text)) return "Robotics Engineering";
  return "AI Engineering";
}

function inferWorkplace(candidate) {
  const text = clean(candidate.workplaceType || candidate.location).toLowerCase();
  if (text.includes("hybrid")) return { remote: false, remoteType: "hybrid" };
  if (/\bremote\b/.test(text) && !/not remote|no remote/.test(text))
    return { remote: true, remoteType: "remote" };
  if (/on[- ]?site/.test(text)) return { remote: false, remoteType: "onsite" };
  return { remote: null, remoteType: null };
}

function extractSkills(value) {
  const text = ` ${clean(value).toLowerCase()} `;
  const skills = [
    ["Python", /\bpython\b/],
    ["C++", /c\+\+/],
    ["PyTorch", /\bpytorch\b/],
    ["TensorFlow", /\btensorflow\b/],
    ["JAX", /\bjax\b/],
    ["CUDA", /\bcuda\b/],
    ["ROS2", /\bros\s*2\b/],
    ["ROS", /\bros\b/],
    ["LLM", /\b(llm|large language model)\b/],
    ["NLP", /\b(nlp|natural language processing)\b/],
    ["Computer Vision", /\bcomputer vision\b/],
    ["SLAM", /\bslam\b/],
    ["Kubernetes", /\bkubernetes\b/],
    ["Docker", /\bdocker\b/],
    ["Reinforcement Learning", /\breinforcement learning\b/],
  ];
  return skills
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name)
    .slice(0, 8);
}

function shortSummary(description) {
  if (description.length <= 240) return description;
  const shortened = description.slice(0, 237);
  const lastSpace = shortened.lastIndexOf(" ");
  return `${shortened.slice(0, Math.max(120, lastSpace))}…`;
}

export function createDuplicateHash(candidate) {
  const identity = [candidate.company, candidate.title, candidate.location]
    .map((value) => clean(value).toLowerCase())
    .join("|");
  return createHash("sha256").update(identity).digest("hex");
}

export function normalizeCandidate(candidate, source, syncStartedAt) {
  if (candidate.listed === false) {
    return { job: null, reason: "not-publicly-listed" };
  }
  const relevance = evaluateRelevance(candidate, source);
  if (!relevance.accepted) return { job: null, reason: relevance.reason };

  const externalId = clean(candidate.externalId);
  const title = clean(candidate.title).slice(0, MAX_TITLE_LENGTH);
  const company = clean(candidate.company || source.company).slice(0, 200);
  const location = (clean(candidate.location) || "Not specified").slice(0, MAX_LOCATION_LENGTH);
  const description = plainTextFromHtml(candidate.description).slice(0, MAX_DESCRIPTION_LENGTH);
  const applyUrl = normalizeUrl(candidate.applyUrl || candidate.sourceUrl);
  const sourceUrl = normalizeUrl(candidate.sourceUrl || candidate.applyUrl);

  if (!externalId || !title || !company || !description || !sourceUrl || !applyUrl) {
    return { job: null, reason: "missing-required-field" };
  }

  let salaryMin = candidate.salaryMin;
  let salaryMax = candidate.salaryMax;
  if (!Number.isFinite(salaryMin) || !Number.isFinite(salaryMax) || salaryMin < 0 || salaryMax < salaryMin) {
    salaryMin = null;
    salaryMax = null;
  }
  const currency = /^[A-Z]{3}$/.test(clean(candidate.currency).toUpperCase())
    ? clean(candidate.currency).toUpperCase()
    : null;
  const workplace = inferWorkplace(candidate);
  // Provider descriptions often repeat company-wide AI/robotics boilerplate;
  // classify from the role-specific title and organization fields instead.
  const categoryText = [title, candidate.department, candidate.team].join(" ");
  const postedAt = candidate.postedAt || null;

  const normalized = {
    title,
    company,
    company_logo: source.logo || "",
    location,
    salary_min: salaryMin,
    salary_max: salaryMax,
    currency,
    job_type: normalizeJobType(candidate.jobType, title),
    experience_level: explicitExperience(description),
    remote: workplace.remote,
    remote_type: workplace.remoteType,
    skills: extractSkills(`${title} ${description}`),
    description,
    short_summary: shortSummary(description),
    apply_url: applyUrl,
    posted_at: postedAt,
    featured: false,
    category: inferCategory(categoryText + " " + relevance.matchedKeywords.join(" ")),
    status: "pending_review",
    posted_by: null,
    source_name: source.key,
    source_provider: source.provider,
    source_url: sourceUrl,
    external_job_id: externalId,
    source_updated_at: candidate.sourceUpdatedAt || null,
    last_seen_at: syncStartedAt,
    expires_at: null,
    relevance_score: relevance.score,
    updated_at: syncStartedAt,
  };
  normalized.duplicate_hash = createDuplicateHash(normalized);
  return { job: normalized, reason: "accepted", matchedKeywords: relevance.matchedKeywords };
}

export function normalizeSourceJobs(candidates, source, syncStartedAt) {
  const jobsByExternalId = new Map();
  const rejectionReasons = {};

  for (const candidate of candidates) {
    const result = normalizeCandidate(candidate, source, syncStartedAt);
    if (result.job) {
      jobsByExternalId.set(result.job.external_job_id, result.job);
    } else {
      rejectionReasons[result.reason] = (rejectionReasons[result.reason] || 0) + 1;
    }
  }

  return {
    jobs: [...jobsByExternalId.values()],
    rejectedCount: candidates.length - jobsByExternalId.size,
    rejectionReasons,
  };
}
