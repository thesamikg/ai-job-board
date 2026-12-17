// Only probe official provider job pages. Custom employer domains rely on
// the live board API and never receive a server-side request.
const hosts = {
  greenhouse: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
  lever: ["jobs.lever.co", "jobs.eu.lever.co"],
  ashby: ["jobs.ashbyhq.com"],
};

function quality(job, now) {
  const age = (now - Date.parse(job.posted_at)) / 86400000;
  const recency = age >= 0 ? Math.max(0, 30 - age) : 0;
  const details = [
    job.remote_type,
    job.job_type,
    job.experience_level,
    job.skills?.length,
    job.location && job.location !== "Not specified",
    job.description.length >= 500,
  ];
  return (
    recency +
    job.relevance_score / 2 +
    details.filter(Boolean).length * 2 +
    (job.currency && job.salary_max > 0 ? 10 : 0)
  );
}

function canProbe(job) {
  const url = new URL(job.apply_url);
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    hosts[job.source_provider]?.includes(url.hostname)
  );
}

async function linkBonus(job) {
  try {
    const response = await fetch(job.apply_url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
    });
    if ([404, 410].includes(response.status)) return -Infinity;
    return response.ok ? 12 : 0;
  } catch {
    // An inconclusive probe is never evidence of expiry.
    return 0;
  }
}

// Select across the entire run, reducing the score for repeat employers
// and categories after each pick. The database still enforces the ceiling.
export async function selectImports(candidates, remaining, now = Date.now()) {
  const pool = candidates
    .filter(
      ({ job }) =>
        job.description.trim().length >= 100 &&
        URL.canParse(job.apply_url) &&
        new URL(job.apply_url).protocol === "https:" &&
        new URL(job.apply_url).pathname !== "/",
    )
    .map(({ job, urlKey }) => ({
      job,
      urlKey,
      company: job.company.trim().toLowerCase(),
      score: quality(job, now),
      probe: canProbe(job),
    }));
  const companies = new Map(),
    categories = new Map();
  const selected = new Set(),
    urls = new Set(),
    fingerprints = new Set(),
    identities = new Set();
  let probes = 0;
  while (selected.size < remaining) {
    let best,
      high = -Infinity;
    for (const item of pool) {
      const { job, company, urlKey } = item;
      if (
        urls.has(urlKey) ||
        fingerprints.has(job.duplicate_hash) ||
        identities.has(job.source_provider + "/" + job.external_job_id)
      )
        continue;
      // Optimistically score unchecked links and only verify contenders.
      const score =
        item.score +
        (item.probe && probes < 60 ? 12 : 0) -
        24 * (companies.get(company) || 0) -
        5 * (categories.get(job.category) || 0);
      if (score > high) {
        best = item;
        high = score;
      }
    }
    if (!best) break;
    const { job, company, urlKey } = best;
    if (best.probe && probes < 60) {
      // Bound the total time and pace requests even on boards with many dead links.
      if (probes++) await new Promise((resolve) => setTimeout(resolve, 120));
      best.probe = false;
      const bonus = await linkBonus(job);
      best.score += bonus;
      continue;
    }
    selected.add(job);
    urls.add(urlKey);
    fingerprints.add(job.duplicate_hash);
    identities.add(job.source_provider + "/" + job.external_job_id);
    companies.set(company, (companies.get(company) || 0) + 1);
    categories.set(job.category, (categories.get(job.category) || 0) + 1);
  }
  return selected;
}
