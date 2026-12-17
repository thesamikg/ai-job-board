import { ALL_SKILLS, CATEGORY_OPTIONS, EXPERIENCE_LEVEL_SUGGESTIONS, JOB_TYPE_OPTIONS } from "../data/jobs.js";

export const workModes = ["Remote", "Hybrid", "On-site"];
export const fieldNames = CATEGORY_OPTIONS.map(category => category.name);
export const sorts = { newest: "Newest first", salary: "Highest salary", remote: "Remote first" };

export function readJobQuery(query = "") {
  const params = new URLSearchParams(query);
  const one = (key, options) => options.includes(params.get(key)) ? params.get(key) : "";
  const many = (key, options) => options.filter(value => params.getAll(key).includes(value));
  return {
    search: { title: params.get("q") || "", location: params.get("location") || "" },
    filters: {
      category: one("field", fieldNames),
      mode: one("mode", workModes),
      exp: one("experience", EXPERIENCE_LEVEL_SUGGESTIONS),
      skills: many("skill", ALL_SKILLS),
      types: many("type", JOB_TYPE_OPTIONS),
      salary: params.get("salary") === "listed",
      sort: one("sort", Object.keys(sorts)) || "newest",
    },
  };
}

export function writeJobQuery(url, search, filters) {
  const values = {
    q: search.title, location: search.location, field: filters.category, mode: filters.mode,
    experience: filters.exp, skill: filters.skills, type: filters.types,
    salary: filters.salary && "listed", sort: filters.sort !== "newest" && filters.sort,
  };
  for (const [key, value] of Object.entries(values)) {
    url.searchParams.delete(key);
    for (const item of [value].flat()) {
      if (item) url.searchParams.append(key, item);
    }
  }
  return url;
}
