import fs from "node:fs/promises";
import bundledConfig from "../../config/job-sources.json" with { type: "json" };

const SUPPORTED_PROVIDERS = new Set(["ashby", "greenhouse", "lever"]);

function clean(value) {
  return String(value || "").trim();
}

function asFiniteNumber(value, fallback) {
  if (value === undefined) return fallback;
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

function mergeSource(defaults, source) {
  const merged = {
    ...defaults,
    ...source,
    includeKeywords: source.includeKeywords || defaults.includeKeywords || [],
    excludeKeywords: source.excludeKeywords || defaults.excludeKeywords || [],
  };

  merged.key = clean(merged.key);
  merged.provider = clean(merged.provider).toLowerCase();
  merged.company = clean(merged.company);
  merged.enabled = merged.enabled ?? true;

  merged.minimumRelevanceScore = asFiniteNumber(merged.minimumRelevanceScore, 35);
  merged.minimumActiveRatio = asFiniteNumber(merged.minimumActiveRatio, 0.5);
  merged.minimumOverlapRatio = asFiniteNumber(merged.minimumOverlapRatio, 0.25);

  merged.maxJobs = asFiniteNumber(merged.maxJobs, 1000);
  merged.maxResponseBytes = asFiniteNumber(merged.maxResponseBytes, 10 * 1024 * 1024);
  merged.requestTimeoutMs = asFiniteNumber(merged.requestTimeoutMs, 12000);
  merged.requestRetries = asFiniteNumber(merged.requestRetries, 1);
  return merged;
}

export function validateConfig(rawConfig) {
  if (!rawConfig || typeof rawConfig !== "object") {
    throw new Error("Job source configuration must be a JSON object.");
  }

  if (rawConfig.version !== 1) {
    throw new Error(`Unsupported job source configuration version: ${rawConfig.version}`);
  }

  if (!Array.isArray(rawConfig.sources)) {
    throw new Error("Job source configuration must contain a sources array.");
  }

  const seenKeys = new Set();
  const sources = rawConfig.sources.map((source) => mergeSource(rawConfig.defaults || {}, source));

  for (const source of sources) {
    if (!source.key || !/^[a-z0-9][a-z0-9-]*$/.test(source.key)) {
      throw new Error(`Invalid source key: ${source.key || "(empty)"}`);
    }
    if (seenKeys.has(source.key)) {
      throw new Error(`Duplicate source key: ${source.key}`);
    }
    seenKeys.add(source.key);

    if (!SUPPORTED_PROVIDERS.has(source.provider)) {
      throw new Error(`Unsupported provider for ${source.key}: ${source.provider}`);
    }
    if (!source.company) {
      throw new Error(`Missing company for source ${source.key}.`);
    }
    if (source.provider === "greenhouse" && !clean(source.boardToken)) {
      throw new Error(`Missing boardToken for source ${source.key}.`);
    }
    if (source.provider === "ashby" && !clean(source.jobBoardName)) {
      throw new Error(`Missing jobBoardName for source ${source.key}.`);
    }
    if (source.provider === "lever" && !clean(source.site)) {
      throw new Error(`Missing site for source ${source.key}.`);
    }
    if (
      !Number.isFinite(source.minimumActiveRatio) ||
      source.minimumActiveRatio < 0 ||
      source.minimumActiveRatio > 1
    ) {
      throw new Error(`minimumActiveRatio must be between 0 and 1 for ${source.key}.`);
    }
    if (
      !Number.isFinite(source.minimumOverlapRatio) ||
      source.minimumOverlapRatio < 0 ||
      source.minimumOverlapRatio > 1
    ) {
      throw new Error(`minimumOverlapRatio must be between 0 and 1 for ${source.key}.`);
    }
    if (
      !Number.isFinite(source.minimumRelevanceScore) ||
      source.minimumRelevanceScore < 0 ||
      source.minimumRelevanceScore > 100
    ) {
      throw new Error(`minimumRelevanceScore must be between 0 and 100 for ${source.key}.`);
    }
    if (!Number.isInteger(source.maxJobs) || source.maxJobs < 1 || source.maxJobs > 5000) {
      throw new Error(`maxJobs must be an integer between 1 and 5000 for ${source.key}.`);
    }
    if (
      !Number.isInteger(source.maxResponseBytes) ||
      source.maxResponseBytes < 1024 ||
      source.maxResponseBytes > 20 * 1024 * 1024
    ) {
      throw new Error(`maxResponseBytes must be an integer between 1024 and 20971520 for ${source.key}.`);
    }
    if (
      !Number.isInteger(source.requestTimeoutMs) ||
      source.requestTimeoutMs < 1000 ||
      source.requestTimeoutMs > 30000
    ) {
      throw new Error(`requestTimeoutMs must be an integer between 1000 and 30000 for ${source.key}.`);
    }
    if (!Number.isInteger(source.requestRetries) || source.requestRetries < 0 || source.requestRetries > 3) {
      throw new Error(`requestRetries must be an integer between 0 and 3 for ${source.key}.`);
    }
    for (const field of ["enabled"]) {
      if (typeof source[field] !== "boolean") {
        throw new Error(`${field} must be true or false for ${source.key}.`);
      }
    }
    if (!Array.isArray(source.includeKeywords) || !Array.isArray(source.excludeKeywords)) {
      throw new Error(`Keyword filters must be arrays for ${source.key}.`);
    }
  }

  return { version: 1, sources };
}

export async function loadConfig(configPath) {
  if (!configPath) {
    return validateConfig(structuredClone(bundledConfig));
  }

  const raw = JSON.parse(await fs.readFile(configPath, "utf8"));
  return validateConfig(raw);
}

export function databaseSource(row) {
  const field = { greenhouse: "boardToken", ashby: "jobBoardName", lever: "site" }[row.provider];
  const source = {
    key: row.key,
    company: row.company,
    provider: row.provider,
    enabled: row.enabled,
    logo: row.logo,
    [field]: row.board_id,
    revision: row.revision,
    previousIds: row.previous_ids,
  };
  return validateConfig({ ...bundledConfig, sources: [source] }).sources[0];
}
