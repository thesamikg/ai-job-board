import { fetchJson } from "./fetch.mjs";

function clean(value) {
  if (value == null) return "";
  if (typeof value !== "string" && !Number.isSafeInteger(value)) throw new Error("Invalid provider field.");
  return String(value).trim();
}

function asIsoDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)))
    return null;
  const date = typeof value === "number" ? new Date(value) : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function annualSalary(salaryRange) {
  if (!salaryRange || typeof salaryRange !== "object") return {};
  const interval = clean(salaryRange.interval).toLowerCase();
  if (
    salaryRange.min == null ||
    salaryRange.max == null ||
    (!interval.includes("year") && !interval.includes("annual"))
  )
    return {};
  const minimum = salaryRange.min;
  const maximum = salaryRange.max;
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 0 || maximum < minimum) {
    return {};
  }
  return {
    salaryMin: minimum,
    salaryMax: maximum,
    currency: clean(salaryRange.currency) || null,
  };
}

function ashbyAnnualSalary(compensation) {
  const components = Array.isArray(compensation?.summaryComponents) ? compensation.summaryComponents : [];
  const salary = components.find((component) => {
    const type = clean(component?.compensationType).toLowerCase();
    const interval = clean(component?.interval).toLowerCase();
    return type === "salary" && interval.includes("year");
  });

  if (salary?.minValue == null || salary?.maxValue == null) return {};
  const minimum = salary.minValue;
  const maximum = salary.maxValue;
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 0 || maximum < minimum) {
    return {};
  }
  return {
    salaryMin: minimum,
    salaryMax: maximum,
    currency: clean(salary.currencyCode) || null,
  };
}

export function mapGreenhouseJob(job, source) {
  return {
    externalId: clean(job?.id),
    title: clean(job?.title),
    company: source.company,
    location: clean(job?.location?.name),
    description: clean(job?.content),
    applyUrl: clean(job?.absolute_url),
    sourceUrl: clean(job?.absolute_url),
    postedAt: asIsoDate(job?.first_published),
    sourceUpdatedAt: asIsoDate(job?.updated_at),
    department: (job?.departments || [])
      .map((item) => clean(item?.name))
      .filter(Boolean)
      .join(" "),
    team: "",
    workplaceType: clean(job?.location?.name),
    jobType: "",
  };
}

export function mapLeverJob(job, source) {
  const locations = Array.isArray(job?.categories?.allLocations)
    ? job.categories.allLocations.map(clean).filter(Boolean)
    : [];
  const location = locations.length > 0 ? locations.join(" / ") : clean(job?.categories?.location);
  const workplaceType = clean(job?.workplaceType);
  return {
    externalId: clean(job?.id),
    title: clean(job?.text),
    company: source.company,
    location,
    description: [
      clean(job?.descriptionPlain || job?.description),
      ...(job.lists || []).flatMap((item) => [clean(item.text), clean(item.content)]),
      clean(job.additionalPlain || job.additional),
    ]
      .filter(Boolean)
      .join("\n\n"),
    applyUrl: clean(job?.applyUrl || job?.hostedUrl),
    sourceUrl: clean(job?.hostedUrl || job?.applyUrl),
    postedAt: asIsoDate(job?.createdAt),
    sourceUpdatedAt: null,
    department: clean(job?.categories?.department),
    team: clean(job?.categories?.team),
    workplaceType,
    jobType: clean(job?.categories?.commitment),
    ...annualSalary(job?.salaryRange),
  };
}

export function mapAshbyJob(job, source) {
  const secondaryLocations = (job?.secondaryLocations || [])
    .map((item) => clean(item?.location))
    .filter(Boolean);
  const primaryLocation = clean(job?.location);
  const locations = [primaryLocation, ...secondaryLocations.filter((item) => item !== primaryLocation)];
  return {
    listed: job?.isListed !== false,
    externalId: clean(job?.id),
    title: clean(job?.title),
    company: source.company,
    location: locations.filter(Boolean).join(" / "),
    description: clean(job?.descriptionPlain || job?.descriptionHtml),
    applyUrl: clean(job?.applyUrl || job?.jobUrl),
    sourceUrl: clean(job?.jobUrl || job?.applyUrl),
    postedAt: asIsoDate(job?.publishedAt),
    sourceUpdatedAt: asIsoDate(job?.publishedAt),
    department: clean(job?.department),
    team: clean(job?.team),
    workplaceType: clean(job?.workplaceType || (job?.isRemote ? "remote" : "")),
    jobType: clean(job?.employmentType),
    ...ashbyAnnualSalary(job?.shouldDisplayCompensationOnJobPostings === false ? null : job?.compensation),
  };
}

function requestOptions(source) {
  return {
    timeoutMs: source.requestTimeoutMs,
    retries: source.requestRetries,
    maxBytes: source.maxResponseBytes,
  };
}

async function fetchGreenhouse(source) {
  const token = encodeURIComponent(clean(source.boardToken));
  const url = `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
  const payload = await fetchJson(url, requestOptions(source));
  if (!Array.isArray(payload?.jobs) || payload.meta?.total !== payload.jobs.length) {
    throw new Error("Greenhouse returned an invalid jobs payload.");
  }
  return payload.jobs.map((job) => mapGreenhouseJob(job, source));
}

async function fetchAshby(source) {
  const board = encodeURIComponent(clean(source.jobBoardName));
  const url = `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`;
  const payload = await fetchJson(url, requestOptions(source));
  if (
    !Array.isArray(payload?.jobs) ||
    payload.jobs.some((job) => typeof job?.isListed !== "boolean") ||
    payload.more ||
    payload.next ||
    payload.hasMore ||
    (payload.total != null && payload.total !== payload.jobs.length)
  ) {
    throw new Error("Ashby returned an invalid jobs payload.");
  }
  return payload.jobs.map((job) => mapAshbyJob(job, source));
}

async function fetchLever(source) {
  const host = clean(source.region).toLowerCase() === "eu" ? "api.eu.lever.co" : "api.lever.co";
  const site = encodeURIComponent(clean(source.site));
  const pageSize = 100;
  const jobs = [];
  let complete = false;

  for (let offset = 0; offset < source.maxJobs; offset += pageSize) {
    const url = `https://${host}/v0/postings/${site}?mode=json&skip=${offset}&limit=${pageSize}`;
    const payload = await fetchJson(url, requestOptions(source));
    if (!Array.isArray(payload) || payload.length > pageSize) {
      throw new Error("Lever returned an invalid jobs payload.");
    }
    jobs.push(...payload);
    if (payload.length < pageSize) {
      complete = true;
      break;
    }
  }

  if (!complete) {
    throw new Error(`Lever reached the configured ${source.maxJobs}-job limit before the feed ended.`);
  }

  return jobs.map((job) => mapLeverJob(job, source));
}

export async function fetchSourceJobs(source) {
  const identifier = { greenhouse: source.boardToken, ashby: source.jobBoardName, lever: source.site }[
    source.provider
  ];
  if (typeof identifier !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(identifier))
    throw new Error("Invalid board identifier.");
  let jobs;
  if (source.provider === "greenhouse") jobs = await fetchGreenhouse(source);
  if (source.provider === "lever") jobs = await fetchLever(source);
  if (source.provider === "ashby") jobs = await fetchAshby(source);

  if (!Array.isArray(jobs)) {
    throw new Error(`No adapter found for ${source.provider}.`);
  }
  if (jobs.length === 0) {
    throw new Error("Source returned zero jobs; refusing to treat the feed as a complete snapshot.");
  }
  if (jobs.length > source.maxJobs) {
    throw new Error(`Source returned ${jobs.length} jobs, above the configured limit of ${source.maxJobs}.`);
  }
  const ids = new Set();
  for (const job of jobs) {
    if (
      !job.externalId ||
      job.externalId.length > 200 ||
      ids.has(job.externalId) ||
      !job.title ||
      !job.description ||
      ![job.sourceUrl, job.applyUrl].every(
        (value) =>
          value.length <= 2048 &&
          URL.canParse(value) &&
          new URL(value).protocol === "https:" &&
          !new URL(value).username &&
          !new URL(value).password,
      )
    )
      throw new Error("Incomplete or invalid posting in provider response.");
    ids.add(job.externalId);
  }
  return jobs;
}
