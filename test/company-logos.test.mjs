import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { databaseSource } from "../lib/job-ingestion/config.mjs";
import { normalizeCandidate } from "../lib/job-ingestion/normalize.mjs";
import { cachedCompanyLogo, companyLogoUrl } from "../src/utils/companyLogos.js";

test("each of the 100 launch companies has a distinct self-hosted WebP", () => {
  const list = readFileSync(new URL("../docs/company-logos.md", import.meta.url), "utf8");
  const files = new Set();
  for (const [, company, file] of list.matchAll(/^\| (.+?) \| \[([\w-]+\.webp)\]/gm)) {
    const logo = companyLogoUrl(company);
    assert.equal(logo, "https://airoboticsjob.com/company-logos/" + file);
    const data = readFileSync(new URL("../public/company-logos/" + file, import.meta.url));
    assert.equal(data.toString("ascii", 8, 12), "WEBP");
    files.add(data.toString("base64"));
  }
  assert.equal(files.size, 100);
});

test("manual matches support known short names and ignore unrelated employers", () => {
  assert.equal(companyLogoUrl("  FIGURE "), companyLogoUrl("Figure AI"));
  assert.equal(companyLogoUrl("Sarvam"), companyLogoUrl("Sarvam AI"));
  assert.equal(companyLogoUrl("Sunday"), companyLogoUrl("Sunday Robotics"));
  assert.equal(companyLogoUrl("Sunday Bakery"), "");
  assert.equal(companyLogoUrl(""), "");
});

test("new jobs inherit the registered logo and still require review", () => {
  const logo = companyLogoUrl("OpenAI");
  const source = databaseSource({
    key: "openai", company: "OpenAI", provider: "ashby", board_id: "openai", enabled: true, logo,
  });
  const { job } = normalizeCandidate({
    externalId: "test", title: "Account Manager", description: "Help customers.",
    location: "London", applyUrl: "https://example.com/apply", sourceUrl: "https://example.com/job",
    postedAt: "2026-01-01T12:00:00Z",
  }, source, "2026-01-02T00:00:00Z");
  assert.equal(job.company_logo, logo);
  assert.equal(job.status, "pending_review");
});

test("cached jobs with missing logos resolve immediately and keep custom images", () => {
  const company = "OpenAI";
  const custom = "https://example.com/upload.webp";
  assert.equal(cachedCompanyLogo({ company }), companyLogoUrl(company));
  assert.equal(cachedCompanyLogo({ company, companyLogo: "OP" }), companyLogoUrl(company));
  assert.equal(cachedCompanyLogo({ company, companyLogo: custom }), custom);
  assert.equal(cachedCompanyLogo({ company: "Unrelated", companyLogo: "UN" }), "UN");
});
