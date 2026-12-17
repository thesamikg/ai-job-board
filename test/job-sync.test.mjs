import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../lib/job-ingestion/config.mjs";
import { fetchSourceJobs, mapGreenhouseJob } from "../lib/job-ingestion/providers.mjs";
import { normalizeCandidate, evaluateRelevance } from "../lib/job-ingestion/normalize.mjs";
import { runJobSync } from "../lib/job-ingestion/sync.mjs";
import { selectImports } from "../lib/job-ingestion/selection.mjs";
import { manage, sourceFields, nextScheduledSync } from "../lib/job-ingestion/admin.mjs";
import admin from "../netlify/functions/job-sources.mjs";
import schedule from "../netlify/functions/sync-jobs.mjs";
import background from "../netlify/functions/job-sync-background.mjs";

const [source] = (await loadConfig()).sources;
const board = {
  key: "example",
  company: "Example",
  provider: "greenhouse",
  board_id: "example",
  career_url: "https://example.org",
  enabled: true,
};
const job = {
  id: 4,
  title: "ML Engineer",
  absolute_url: "https://example.org/jobs/4",
  content:
    "Build models and deploy machine learning systems for autonomous robots. Work closely with the robotics research team.",
  updated_at: "2025-01-01",
};
const payload = { jobs: [job], meta: { total: 1 } };
const req = (token) =>
  new Request("https://untrusted.example/path", {
    method: "POST",
    headers: { authorization: "Bearer " + token },
  });
test("classify specialist roles without company boilerplate or invented facts", () => {
  for (const title of [
    "AI marketing manager",
    "Finance AI Engineer",
    "Software Engineer",
    "AI Recruiter",
    "HR manager",
    "AI sales engineer",
    "Legal counsel",
    "AI executive assistant",
  ])
    assert.equal(
      evaluateRelevance({ title, description: "We are an AI company." }, source).accepted,
      false,
      title,
    );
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
    assert.ok(evaluateRelevance({ title }, source).accepted, title);
  assert.ok(
    evaluateRelevance({ title: "Software Engineer", description: "Build machine learning pipelines" }, source)
      .accepted,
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
          if (table === "job_import_progress") return { data: { daily_limit: 30, imported: 0 } };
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
      if (name === "job_import_candidates") return { data: { 4: job.absolute_url } };
      writes.push({ name, args });
      return { data: { inserted: 1 } };
    },
  };
  t.mock.method(globalThis, "fetch", async (url) =>
    url.includes("broken") ? new Response(null, { status: 404 }) : Response.json(payload),
  );
  const result = await runJobSync({ db, logger: {} });
  assert.equal(result.failedSources, 1);
  assert.equal(result.succeededSources, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, "apply_job_snapshot");
  assert.deepEqual(writes[0].args.p_seen, ["4"]);
  assert.equal(writes[0].args.p_jobs[0].status, "pending_review");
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

test("daily settings reject invalid inputs and the next sync follows 03:17 UTC", async () => {
  for (const dailyLimit of [-1, 0.5, "30", null, 2147483648]) {
    assert.match(await manage({}, { action: "limit", dailyLimit }), /whole number/);
  }
  assert.equal(nextScheduledSync(new Date("2026-12-31T03:16:59Z")), "2026-12-31T03:17:00.000Z");
  assert.equal(nextScheduledSync(new Date("2026-12-31T03:17:00Z")), "2027-01-01T03:17:00.000Z");
});

function candidate(i, fields = {}) {
  const url = "https://example.org/jobs/" + i;
  return {
    urlKey: url,
    job: {
      company: "A",
      category: "Robotics",
      source_provider: "greenhouse",
      external_job_id: String(i),
      apply_url: url,
      duplicate_hash: String(i),
      description: job.content,
      relevance_score: 65,
      posted_at: "2026-12-01",
      ...fields,
    },
  };
}

test("ranking favors recent, complete, relevant, paid roles and diverse choices", async () => {
  const now = Date.parse("2026-12-02");
  const first = candidate(1, { salary_min: 80000, salary_max: 120000, currency: "USD", skills: ["ROS"] });
  const other = candidate(2, { company: "B", category: "ML" });
  const pool = [
    candidate(3),
    candidate(4, { company: "B" }),
    first,
    other,
    candidate(5, { company: "C", description: "Coming soon" }),
  ];
  assert.deepEqual([...(await selectImports(pool, 2, now))], [first.job, other.job]);
  for (const fields of [{ posted_at: "2020-01-01" }, { posted_at: null }, { relevance_score: 50 }]) {
    assert.deepEqual([...(await selectImports([candidate(0, fields), other], 1, now))], [other.job]);
  }
  const repeated = [first, { ...candidate(7), urlKey: first.urlKey }, candidate(9, { duplicate_hash: "1" })];
  assert.equal((await selectImports(repeated, 30, now)).size, 1);
  assert.equal((await selectImports(pool, 0)).size, 0);
});

test("only provider pages receive bounded HEAD checks, confirmed dead links are skipped", async (t) => {
  const checks = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "jobs.lever.co");
    assert.equal(options.method, "HEAD");
    assert.equal(options.redirect, "manual");
    checks.push(url);
    return new Response(null, { status: url.endsWith("dead") ? 410 : 200 });
  });
  const live = candidate(3, { source_provider: "lever", apply_url: "https://jobs.lever.co/site/live" });
  const dead = candidate(2, { source_provider: "lever", apply_url: "https://jobs.lever.co/site/dead" });
  const selected = await selectImports([candidate(1), dead, live], 1);
  assert.deepEqual([...selected], [live.job]);
  assert.equal(checks.length, 2);
});

test("single-source and all-source syncs refresh complete snapshots when the shared limit is reached", async (t) => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async () => Response.json(payload));
  const db = {
    from(table) {
      return {
        data: table === "job_sources" ? [board] : [],
        select() {
          return this;
        },
        order() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        lt() {
          return this;
        },
        update() {
          return this;
        },
        insert() {
          return this;
        },
        single() {
          return {
            data: table === "job_import_progress" ? { imported: 30, daily_limit: 30 } : { id: "run" },
          };
        },
      };
    },
    rpc(name, args) {
      assert.equal(name, "apply_job_snapshot");
      writes.push(args);
      return { data: { inserted: 0, updated: 1 } };
    },
  };
  for (const sourceKeys of [[], [board.key]]) assert.ok((await runJobSync({ db, sourceKeys })).ok);
  assert.equal(writes.length, 2);
  for (const snapshot of writes) {
    assert.deepEqual(snapshot.p_seen, ["4"]);
    assert.equal(snapshot.p_jobs[0].defer_import, true);
  }
});
