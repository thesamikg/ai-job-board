import assert from "node:assert/strict";
import test from "node:test";
import { validateConfig } from "../lib/job-ingestion/config.mjs";
import {
  mapAshbyJob,
  mapGreenhouseJob,
  mapLeverJob,
} from "../lib/job-ingestion/providers.mjs";
import {
  createDuplicateHash,
  evaluateRelevance,
  inferCategory,
  normalizeCandidate,
  normalizeSourceJobs,
  plainTextFromHtml,
} from "../lib/job-ingestion/normalize.mjs";
import { assertSafeSnapshot } from "../lib/job-ingestion/sync.mjs";
import { hasValidBearerToken, requireSyncToken } from "../lib/job-ingestion/auth.mjs";

const source = {
  key: "test-greenhouse",
  provider: "greenhouse",
  company: "Robotics Co",
  autoPublish: true,
  includeKeywords: ["ai", "robot", "software engineer"],
};

test("Greenhouse HTML is decoded into safe readable plaintext", () => {
  assert.equal(
    plainTextFromHtml("&lt;p&gt;Build &amp;amp; test robots.&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;"),
    "Build & test robots.",
  );
});

test("short AI keyword only matches a complete token", () => {
  const paidMedia = evaluateRelevance({ title: "Paid Media Manager" }, source);
  const aiEngineer = evaluateRelevance({ title: "AI Engineer" }, source);
  assert.deepEqual(paidMedia.matchedKeywords, []);
  assert.deepEqual(aiEngineer.matchedKeywords, ["ai"]);
});

test("provider adapters retain stable IDs, dates, and annual salary", () => {
  const greenhouse = mapGreenhouseJob({
    id: 42,
    title: "Robotics Engineer",
    location: { name: "Remote" },
    content: "&lt;p&gt;Build robots&lt;/p&gt;",
    absolute_url: "https://example.com/jobs/42",
    first_published: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    departments: [{ name: "Robotics" }],
  }, source);
  assert.equal(greenhouse.externalId, "42");
  assert.equal(greenhouse.department, "Robotics");

  const lever = mapLeverJob({
    id: "lever-1",
    text: "Software Engineer, Autonomy",
    categories: { location: "Toronto", commitment: "Fulltime", team: "Autonomy" },
    descriptionPlain: "Build autonomous vehicles.",
    applyUrl: "https://jobs.lever.co/company/lever-1/apply",
    hostedUrl: "https://jobs.lever.co/company/lever-1",
    createdAt: 1767225600000,
    workplaceType: "hybrid",
    salaryRange: { min: 100000, max: 150000, currency: "CAD", interval: "per-year-salary" },
  }, { ...source, provider: "lever" });
  assert.equal(lever.salaryMin, 100000);
  assert.equal(lever.currency, "CAD");

  const ashby = mapAshbyJob({
    id: "ashby-1",
    isListed: true,
    title: "Research Engineer",
    location: "San Francisco",
    descriptionPlain: "Train robot foundation models.",
    applyUrl: "https://jobs.ashbyhq.com/company/ashby-1/application",
    jobUrl: "https://jobs.ashbyhq.com/company/ashby-1",
    publishedAt: "2026-01-01T00:00:00Z",
    compensation: {
      summaryComponents: [{
        compensationType: "Salary",
        interval: "1 YEAR",
        currencyCode: "USD",
        minValue: 200000,
        maxValue: 250000,
      }],
    },
  }, { ...source, provider: "ashby" });
  assert.equal(ashby.salaryMax, 250000);
  assert.equal(ashby.listed, true);
});

test("unlisted Ashby roles are excluded from publication", () => {
  const candidate = mapAshbyJob({
    id: "ashby-hidden",
    isListed: false,
    title: "Robotics Engineer",
    location: "San Francisco",
    descriptionPlain: "Build robots.",
    applyUrl: "https://jobs.ashbyhq.com/company/ashby-hidden/application",
    jobUrl: "https://jobs.ashbyhq.com/company/ashby-hidden",
  }, { ...source, provider: "ashby" });
  const normalized = normalizeSourceJobs([candidate], source, "2026-01-01T00:00:00.000Z");
  assert.equal(normalized.jobs.length, 0);
  assert.equal(normalized.rejectionReasons["not-publicly-listed"], 1);
});

test("normalization queues even legacy auto-publish jobs and produces a stable dedupe hash", () => {
  const candidate = {
    externalId: "abc",
    title: "Senior Robotics Software Engineer",
    company: "Robotics Co",
    location: "Remote",
    description: "Build robot software with Python and ROS2.",
    applyUrl: "https://example.com/jobs/abc?utm_source=test",
    sourceUrl: "https://example.com/jobs/abc",
    postedAt: "2026-01-01T00:00:00Z",
    workplaceType: "remote",
    jobType: "FullTime",
  };
  const { job } = normalizeCandidate(candidate, source, "2026-01-02T00:00:00.000Z");
  assert.equal(job.status, "pending_review");
  assert.equal(job.remote_type, "remote");
  assert.equal(job.experience_level, null);
  assert.equal(job.category, "Robotics Engineering");
  assert.equal(job.apply_url, "https://example.com/jobs/abc");
  assert.deepEqual(job.skills, ["Python", "ROS2"]);
  assert.equal(job.duplicate_hash, createDuplicateHash(job));
});

test("duplicate external IDs collapse within a source snapshot", () => {
  const base = {
    externalId: "same-id",
    title: "Robot Engineer",
    company: "Robotics Co",
    location: "Austin",
    description: "Build robots.",
    applyUrl: "https://example.com/jobs/same-id",
    sourceUrl: "https://example.com/jobs/same-id",
  };
  const normalized = normalizeSourceJobs([base, { ...base, description: "Updated robot role." }], source, "2026-01-01T00:00:00.000Z");
  assert.equal(normalized.jobs.length, 1);
  assert.equal(normalized.jobs[0].description, "Updated robot role.");
});

test("category inference follows the existing job board taxonomy", () => {
  assert.equal(inferCategory("Senior Sensor Engineer — Productization"), "Robotics Engineering");
  assert.equal(inferCategory("Software Engineer — Data Infrastructure & Tooling"), "MLOps");
  assert.equal(inferCategory("AI Support Engineer"), "AI Engineering");
  assert.equal(inferCategory("Support Delivery Lead"), "Other");
  assert.equal(inferCategory("SLAM and localization engineer"), "SLAM & Navigation");
  assert.equal(inferCategory("LLM research scientist"), "AI Research");
  assert.equal(inferCategory("AI product manager"), "AI Product");
});

test("source configuration rejects duplicate stable keys", () => {
  assert.throws(() => validateConfig({
    version: 1,
    defaults: {},
    sources: [
      { key: "duplicate", provider: "greenhouse", company: "A", boardToken: "a" },
      { key: "duplicate", provider: "greenhouse", company: "B", boardToken: "b" },
    ],
  }), /Duplicate source key/);
});

// Moderator decisions are exercised against the database in job-sources.sql.
test("a suspiciously small snapshot is rejected before stale jobs can expire", () => {
  const existing = Array.from({ length: 20 }, (_, index) => ({
    external_job_id: String(index),
    expires_at: null,
  }));
  assert.throws(
    () => assertSafeSnapshot(
      { minimumActiveRatio: 0.25, minimumOverlapRatio: 0.25 },
      [{ external_job_id: "0" }, { external_job_id: "1" }],
      existing,
      "2026-01-01T00:00:00.000Z",
    ),
    /Snapshot shrank/,
  );
});

test("snapshot shrink protection also applies to small feeds", () => {
  const existing = Array.from({ length: 7 }, (_, index) => ({
    external_job_id: String(index),
    expires_at: null,
  }));
  assert.throws(
    () => assertSafeSnapshot(
      { minimumActiveRatio: 0.5, minimumOverlapRatio: 0.25 },
      [{ external_job_id: "0" }],
      existing,
      "2026-01-01T00:00:00.000Z",
    ),
    /Snapshot shrank/,
  );
});

test("a same-sized but unrelated replacement snapshot is rejected", () => {
  const existing = Array.from({ length: 10 }, (_, index) => ({
    external_job_id: `old-${index}`,
    expires_at: null,
  }));
  const incoming = Array.from({ length: 10 }, (_, index) => ({ external_job_id: `new-${index}` }));
  assert.throws(
    () => assertSafeSnapshot(
      { minimumActiveRatio: 0.5, minimumOverlapRatio: 0.25 },
      incoming,
      existing,
      "2026-01-01T00:00:00.000Z",
    ),
    /minimum safe overlap/,
  );
});

test("configuration rejects string booleans that could reverse safeguards", () => {
  assert.throws(() => validateConfig({
    version: 1,
    defaults: {},
    sources: [{
      key: "unsafe",
      provider: "greenhouse",
      company: "Unsafe Co",
      boardToken: "unsafe",
      enabled: "false",
    }],
  }), /enabled must be true or false/);
});

test("configuration rejects coerced numeric safety limits", () => {
  assert.throws(() => validateConfig({
    version: 1,
    defaults: {},
    sources: [{
      key: "unsafe-number",
      provider: "greenhouse",
      company: "Unsafe Co",
      boardToken: "unsafe",
      minimumOverlapRatio: "0",
    }],
  }), /minimumOverlapRatio/);
});

test("background sync authorization uses a sufficiently long bearer token", () => {
  const token = "0123456789abcdef0123456789abcdef";
  const request = new Request("https://example.com", {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(requireSyncToken({ JOB_SYNC_TOKEN: token }), token);
  assert.equal(hasValidBearerToken(request, token), true);
  assert.equal(hasValidBearerToken(request, `${token}x`), false);
  assert.throws(() => requireSyncToken({ JOB_SYNC_TOKEN: "too-short" }), /at least 32 bytes/);
  assert.throws(
    () => requireSyncToken({ JOB_SYNC_TOKEN: "replace-with-at-least-32-random-characters" }),
    /not an example placeholder/,
  );
});
