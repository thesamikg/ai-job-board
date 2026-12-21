import assert from "node:assert/strict";
import test from "node:test";
import { databaseSource, loadConfig } from "../lib/job-ingestion/config.mjs";
import { fetchSourceJobs, mapGreenhouseJob } from "../lib/job-ingestion/providers.mjs";
import { normalizeCandidate, evaluateRelevance } from "../lib/job-ingestion/normalize.mjs";
import { eligiblePostings, runJobSync } from "../lib/job-ingestion/sync.mjs";
import { manage, sourceFields } from "../lib/job-ingestion/admin.mjs";
import admin from "../netlify/functions/job-sources.mjs";
import schedule from "../netlify/functions/sync-jobs.mjs";
import background from "../netlify/functions/job-sync-background.mjs";

test("the fixed rollout boundary includes later jobs even after missed syncs", () => {
  const old = { postedAt: "2026-12-19T14:22:05.999+05:30" };
  const start = { postedAt: "2026-12-19T14:22:06+05:30" };
  const later = { postedAt: "2027-01-01T00:00:00Z" };
  const undated = { externalId: "undated", postedAt: null };
  assert.deepEqual(eligiblePostings([old, start, later, undated]), [start, later]);
  assert.deepEqual(eligiblePostings([undated], ["undated"]), []);
  assert.deepEqual(eligiblePostings([undated], ["different"]), [undated]);
});

const [source] = (await loadConfig()).sources;
const board = {
  key: "example",
  company: "Example",
  provider: "greenhouse",
  board_id: "example",
  career_url: "https://example.org",
  enabled: true,
};
test("each new source starts 48 hours before registration, including delayed first syncs", () => {
  const added = databaseSource({ ...board, created_at: "2026-12-25T12:00:00+05:30" });
  const before = { postedAt: "2026-12-23T06:29:59.999Z" };
  const first = { postedAt: "2026-12-23T06:30:00Z" };
  const next = { postedAt: "2027-01-05T00:00:00Z" };
  const postings = [before, first, next];
  assert.deepEqual(eligiblePostings(postings, null, added.createdAt), [first, next]);
  assert.deepEqual(eligiblePostings(postings, ["old"], added.createdAt), [first, next]);
  assert.deepEqual(eligiblePostings(postings, null, "2026-12-17T00:00:00Z"), postings);
  assert.throws(() => eligiblePostings(postings, null, "invalid"), /creation date/);
});

const job = {
  id: 4,
  title: "ML Engineer",
  absolute_url: "https://example.org/jobs/4",
  content: "Build models",
  updated_at: "2025-01-01",
};
const payload = { jobs: [job], meta: { total: 1 } };
const req = (token) =>
  new Request("https://untrusted.example/path", {
    method: "POST",
    headers: { authorization: "Bearer " + token },
  });
test("all public roles enter review, even with legacy exclusions or no keywords", () => {
  const legacy = { ...source, minimumRelevanceScore: 100, excludeKeywords: ["finance", "sales", "recruiter"] };
  for (const title of [
    "Senior Sensor Engineer — Productization",
    "Software Engineer — Data Infrastructure & Tooling",
    "Warehouse Manager Fleet Deployment",
    "Support Delivery Lead, Japan",
    "Technical Threat Investigator (Violent Activities)",
    "Finance Systems Integration Engineer",
    "AI Recruiter",
    "AI sales engineer",
    "Legal counsel",
  ]) {
    const posting = mapGreenhouseJob({ ...job, title, content: "Join our team." }, legacy);
    const { job: row } = normalizeCandidate(posting, legacy, new Date().toISOString());
    assert.equal(row.status, "pending_review", title);
    assert.equal(row.title, title);
    if (title === "Legal counsel") {
      assert.equal(row.relevance_score, 0);
      assert.equal(row.category, "Other");
    }
  }
});

test("specialist keywords still contribute to scoring without inventing facts", () => {
  for (const title of [
    "LLM Engineer",
    "Robotics Engineer",
    "NLP Researcher",
    "Control Systems Engineer",
    "Embedded Developer",
    "AI Product Manager",
    "Generative AI Engineer",
    "SLAM Engineer",
    "Deep Learning Scientist",
    "Computer Vision Engineer",
  ])
    assert.ok(evaluateRelevance({ title }, source).score > 0, title);
  assert.ok(
    evaluateRelevance({ title: "Software Engineer", description: "Build machine learning pipelines" }, source)
      .score > 0,
  );
  const row = normalizeCandidate(mapGreenhouseJob(job, source), source, new Date().toISOString()).job;
  for (const key of [
    "salary_min",
    "salary_max",
    "currency",
    "experience_level",
    "posted_at",
    "remote_type",
    "job_type",
  ])
    assert.equal(row[key], null, key);
});

test("validate board identifiers and reject partial feeds, redirects and invalid listings", async (t) => {
  for (const board_id of ["../test", "test?other", "https://evil.org", "a/b", ""])
    assert.throws(() => sourceFields({ ...board, board_id }));
  assert.throws(() => sourceFields({ ...board, logo: "javascript:alert(1)" }));
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).hostname, "boards-api.greenhouse.io");
    assert.equal(init.redirect, "error");
    return Response.json({ ...payload, meta: { total: 2 } });
  });
  await assert.rejects(fetchSourceJobs(source), /invalid jobs/);
  mock.mock.mockImplementation(async () =>
    Response.json({ ...payload, jobs: [{ ...job, absolute_url: "javascript:bad" }] }),
  );
  await assert.rejects(fetchSourceJobs(source), /invalid posting/);
  mock.mock.mockImplementation(async () => new Response("failure", { status: 404 }));
  assert.match(
    await manage(
      {
        from() {
          return {
            select() {
              return this;
            },
            eq() {
              return this;
            },
            is() {
              return this;
            },
            single() {
              return { data: { ...board, enabled: false } };
            },
          };
        },
      },
      { action: "save", key: board.key, source: board },
    ),
    /verify/,
  );
});

test("manual and cron calls use server authorization and a fixed destination", async (t) => {
  const env = {
    JOB_SYNC_TOKEN: "a".repeat(40),
    URL: "https://site.example",
    SUPABASE_URL: "https://project.supabase.co",
    VITE_SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "private",
  };
  const before = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => {
    for (const key of Object.keys(env)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
  let allowed = false;
  const queued = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const target = String(url);
    if (target.endsWith("/rpc/is_admin")) {
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer session");
      return Response.json(allowed);
    }
    if (target.includes("/job_import_runs?")) return Response.json([]);
    if (target.includes("/job_sources?")) return Response.json(board);
    assert.equal(target, "https://site.example/internal/job-sync-background");
    assert.equal(init.headers.Authorization, "Bearer " + env.JOB_SYNC_TOKEN);
    queued.push(JSON.parse(init.body));
    return new Response(null, { status: 202 });
  });
  assert.equal((await schedule(req("wrong"))).status, 401);
  assert.equal((await background(req("wrong"))).status, 401);
  assert.equal((await admin(req("session"))).status, 403);
  allowed = true;
  const manual = req("session");
  assert.equal(
    (
      await admin(
        new Request(manual.url, {
          method: "POST",
          headers: manual.headers,
          body: JSON.stringify({ action: "sync", key: board.key }),
        }),
      )
    ).status,
    200,
  );
  assert.equal((await schedule(req(env.JOB_SYNC_TOKEN))).status, 202);
  assert.deepEqual(queued, [{ key: "example" }, { key: null }]);
});

test("a failed source records failure without expiry and the next source still commits", async (t) => {
  const logs = [],
    writes = [];
  const db = {
    from(table) {
      const query = {
        select() {
          return this;
        },
        is() {
          return this;
        },
        eq() {
          return this;
        },
        lt() {
          return this;
        },
        order() {
          return this;
        },
        insert(values) {
          logs.push(values);
          return this;
        },
        single() {
          return { data: { id: logs.length } };
        },
        update(values) {
          logs.push(values);
          return this;
        },
        data: table === "job_sources" ? [{ ...board, key: "broken", board_id: "broken" }, board] : [],
      };
      return query;
    },
    rpc(name, args) {
      writes.push({ name, args });
      return { data: { inserted: 1 } };
    },
  };
  t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("broken")
      ? new Response(null, { status: 404 })
      : Response.json({
          meta: { total: 2 },
          jobs: [
            { ...job, id: 3, first_published: "2026-12-18T00:00:00Z" },
            { ...job, title: "Finance Manager", content: "Manage budgets.", first_published: "2026-12-20T00:00:00Z" },
          ],
        }),
  );
  const result = await runJobSync({ db, logger: {} });
  assert.equal(result.failedSources, 1);
  assert.equal(result.succeededSources, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, "apply_job_snapshot");
  assert.deepEqual(writes[0].args.p_seen, ["3", "4"]);
  assert.equal(writes[0].args.p_fetched, 2);
  assert.equal(writes[0].args.p_jobs.length, 1);
  assert.equal(writes[0].args.p_jobs[0].title, "Finance Manager");
  assert.equal(writes[0].args.p_jobs[0].status, "pending_review");
  assert.ok(!writes[0].args.p_jobs[0].defer_import);
  assert.ok(logs.some((log) => log.status === "failed" && log.error_message.includes("404")));
});

test("Lever pages are bounded and rate-limited failures retry only within budget", async (t) => {
  const posting = {
    id: "1",
    text: "Embedded Engineer",
    hostedUrl: "https://jobs.lever.co/fixture/1",
    descriptionPlain: "Firmware development",
  };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.ok(url.startsWith("https://api.lever.co/v0/postings/fixture?mode=json"));
    calls++;
    if (calls === 1) return new Response(null, { status: 429, headers: { "Retry-After": "1" } });
    if (calls === 2)
      return Response.json(Array.from({ length: 100 }, (_, i) => ({ ...posting, id: String(i) })));
    assert.ok(url.includes("skip=100"));
    return Response.json([{ ...posting, id: "100" }]);
  });
  const jobs = await fetchSourceJobs({ ...source, provider: "lever", site: "fixture" });
  assert.equal(jobs.length, 101);
  assert.equal(calls, 3);
});

test("unlisted and malformed Ashby data cannot masquerade as public openings", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      jobs: [{ id: "1", title: "ML engineer", descriptionPlain: "AI", jobUrl: "https://example.com" }],
    }),
  );
  await assert.rejects(
    fetchSourceJobs({ ...source, provider: "ashby", jobBoardName: "fixture" }),
    /invalid jobs/,
  );
});

test("source lifecycle validates before enabling and restores the removed identity", async (t) => {
  let row = null;
  const db = {
    from(table) {
      assert.equal(table, "job_sources");
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        ilike() {
          return this;
        },
        maybeSingle() {
          return { data: row };
        },
        single() {
          return { data: row };
        },
        insert(fields) {
          assert.equal(row, null);
          row = { ...fields, key: "stable" };
          return this;
        },
        update(fields) {
          row = { ...row, ...fields };
          return this;
        },
      };
    },
  };
  const feed = t.mock.method(globalThis, "fetch", async () => Response.json(payload));
  assert.equal(await manage(db, { action: "save", source: board }), undefined);
  assert.equal(row.enabled, true);
  assert.equal(feed.mock.callCount(), 1);
  await manage(db, { action: "save", key: row.key, source: { ...row, company: "Edited", enabled: false } });
  assert.equal(row.company, "Edited");
  assert.equal(row.enabled, false);
  assert.equal(feed.mock.callCount(), 1);
  await manage(db, { action: "remove", key: row.key });
  assert.ok(row.removed_at);
  await manage(db, { action: "save", source: board });
  assert.equal(row.key, "stable");
  assert.equal(row.removed_at, null);
  assert.equal(feed.mock.callCount(), 2);
});
