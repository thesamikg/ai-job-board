import test from "node:test";
import assert from "node:assert/strict";
import { readJobQuery, writeJobQuery } from "../src/utils/jobQuery.js";
import { filterAndSortJobs } from "../src/utils/filterJobs.js";

test("directory links restore selections without dropping unrelated parameters", () => {
  const url = new URL("https://example.org/jobs?ref=nav&type=Contract&type=Full-time&skill=Python&mode=Hybrid&q=C%2B%2B&sort=salary");
  const { search, filters } = readJobQuery(url.search);
  assert.equal(search.title, "C++");
  assert.equal(filters.types.length, 2);
  assert.deepEqual(filters.skills, ["Python"]);
  assert.equal(filters.mode, "Hybrid");
  assert.equal(filters.sort, "salary");
  writeJobQuery(url, search, filters);
  assert.deepEqual(readJobQuery(url.search), { search, filters });
  const cleared = readJobQuery();
  writeJobQuery(url, cleared.search, cleared.filters);
  assert.equal(url.search, "?ref=nav");
});

test("work mode, salary and employment types combine with skill search and salary sorting", () => {
  const job = { hybrid: true, job_type: "Contract", salary_min: 100, salary_max: 200, skills: ["Python"] };
  const higher = { ...job, job_type: "Full-time", salary_max: 300 };
  const jobs = [job, higher, { ...job, hybrid: false }, { ...job, salary_min: null },
    { ...job, skills: [] }, { ...job, job_type: "Internship" }];
  const { search, filters } = readJobQuery("?q=python&mode=Hybrid&salary=listed&type=Contract&type=Full-time&sort=salary");
  assert.deepEqual(filterAndSortJobs(jobs, search, filters), [higher, job]);
});
