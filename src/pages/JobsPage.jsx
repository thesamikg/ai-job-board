import { useState } from "react";
import { JobCard, EmailModal } from "../components/job";
import BoardFooter from "../components/layout/BoardFooter";
import Navbar from "../components/layout/Navbar";
import { Toast } from "../components/ui";
import { ALL_SKILLS, CATEGORY_OPTIONS, EXPERIENCE_LEVEL_SUGGESTIONS } from "../data/jobs";

import "../styles/board.css";

const fields = {
  "All Jobs": () => true,
  "AI / ML": ({ category }) => /^(AI\b|ML|Machine Learning|Deep Learning|NLP|Computer Vision|Data Science)/i.test(category),
  Robotics: ({ category }) => /^(Robotics|Embedded Systems|Control Systems|Autonomous Systems|SLAM)/i.test(category),
  Research: ({ category, title }) => /research/i.test(category) || /\bresearch(er)?\b/i.test(title),
  Remote: (job) => job.remote,
};

export default function JobsPage({
  jobsLoading, page, setPage, search, setSearch, filters, setFilters, filteredJobs,
  openJobDetail, applyJob, setApplyJob, handleApplySubmit, toast,
  user, onSignOut, isAdmin, canPostJobs, onSelectCategory
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isDirectoryHome = page === "home";

  const clearFilters = () => {
    setFilters((current) => ({
      ...current,
      category: "",
      remote: false,
      exp: "",
      skills: [],
    }));
  };

  const activeFilterCount = [
    filters.category,
    filters.remote,
    filters.exp,
    ...(filters.skills || []),
  ].filter(Boolean).length;

  const [field, setField] = useState("All Jobs");
  const results = isDirectoryHome ? filteredJobs.filter(fields[field]) : filteredJobs;

  return (
    <div className={isDirectoryHome ? "site-shell board" : "site-shell jobs-page-shell"}>
      <Navbar
        page={page}
        setPage={setPage}
        user={user}
        onSignOut={onSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={onSelectCategory}
      />

      <main className={`jobs-main${isDirectoryHome ? " board-width directory-home-main" : ""}`}>
        {isDirectoryHome ? (
          <>
            <header className="board-heading">
              <h1>Find your next AI &amp; Robotics job.</h1>
              <p>Discover opportunities at the forefront of technology.</p>
            </header>
            <form className="board-search" role="search" onSubmit={(event) => {
              event.preventDefault();
              document.getElementById("board-results")?.focus();
            }}>
              <label>
                <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>
                <input type="search" value={search.title} placeholder="Job title, skill or company"
                  aria-label="Search jobs" onChange={(event) => setSearch({ ...search, title: event.target.value })} />
              </label>
              <label>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></svg>
                <input type="search" value={search.location} placeholder="Location"
                  aria-label="Search by location" onChange={(event) => setSearch({ ...search, location: event.target.value })} />
              </label>
              <button type="submit">Search</button>
            </form>
            <div className="board-fields" role="group" aria-label="Filter jobs">
              {Object.keys(fields).map((name) => (
                <button key={name} aria-pressed={field === name && !activeFilterCount}
                  onClick={() => { clearFilters(); setField(name); }}>
                  {name}
                </button>
              ))}
              <button className="board-advanced" aria-label="Advanced filters" title="Advanced filters" onClick={() => setPage("jobs")}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h4m6 0h8M3 17h9m6 0h3"/><circle cx="10" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>
                <span>Filters</span>{activeFilterCount > 0 && ` (${activeFilterCount})`}
              </button>
            </div>
          </>
        ) : (
          <section className="jobs-intro">
            <div>
              <span className="section-kicker">Specialist opportunities</span>
              <h1>Find work at the frontier.</h1>
              <p>AI, machine learning, and robotics roles from ambitious teams around the world.</p>
            </div>
            <div className="jobs-count-card">
              <strong>{filteredJobs.length}</strong>
              <span>open roles</span>
            </div>
          </section>
        )}

        {!isDirectoryHome && <section className="jobs-search-bar" aria-label="Search jobs">
          <label>
            <span>What</span>
            <input
              value={search.title}
              onChange={(event) => setSearch((current) => ({ ...current, title: event.target.value }))}
              placeholder="Role, company, or skill"
            />
          </label>
          <label>
            <span>Where</span>
            <input
              value={search.location}
              onChange={(event) => setSearch((current) => ({ ...current, location: event.target.value }))}
              placeholder="Remote or location"
            />
          </label>
          <label className="jobs-sort-label">
            <span>Sort by</span>
            <select
              className="jobs-sort"
              value={filters.sort}
              onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value }))}
            >
              <option value="newest">Newest first</option>
              <option value="salary">Highest salary</option>
              <option value="remote">Remote first</option>
            </select>
          </label>
        </section>}

        <section className={`jobs-content${isDirectoryHome ? " directory-content" : ""}`}>
          {!isDirectoryHome && <aside className="jobs-sidebar">
            <div className={`jobs-sidebar-inner${filtersOpen ? " filters-open" : ""}`}>
              <div className="filter-header">
                <button
                  className="filter-toggle"
                  onClick={() => setFiltersOpen((open) => !open)}
                  aria-expanded={filtersOpen}
                >
                  <span>Filter jobs</span>
                  {activeFilterCount > 0 && <small>{activeFilterCount} active</small>}
                  <i>{filtersOpen ? "Hide" : "Show"}</i>
                </button>
                <button className="filter-clear" onClick={clearFilters}>Clear</button>
              </div>

              <div className="filter-body">
                <details className="filter-group" open>
                  <summary>Field <span>+</span></summary>
                  <div className="filter-options">
                    {CATEGORY_OPTIONS.map((category) => (
                      <label key={category.name}>
                        <input
                          type="radio"
                          name="category"
                          checked={filters.category === category.name}
                          onChange={() => setFilters((current) => ({ ...current, category: category.name }))}
                        />
                        <span>{category.icon} {category.name}</span>
                      </label>
                    ))}
                  </div>
                </details>

                <details className="filter-group" open>
                  <summary>Work style <span>+</span></summary>
                  <div className="filter-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={filters.remote}
                        onChange={(event) => setFilters((current) => ({ ...current, remote: event.target.checked }))}
                      />
                      <span>Remote only</span>
                    </label>
                  </div>
                </details>

                <details className="filter-group">
                  <summary>Experience <span>+</span></summary>
                  <div className="filter-options">
                    {EXPERIENCE_LEVEL_SUGGESTIONS.map((experience) => (
                      <label key={experience}>
                        <input
                          type="radio"
                          name="experience"
                          checked={filters.exp === experience}
                          onChange={() => setFilters((current) => ({ ...current, exp: experience }))}
                        />
                        <span>{experience}</span>
                      </label>
                    ))}
                  </div>
                </details>

                <details className="filter-group">
                  <summary>Skills <span>+</span></summary>
                  <div className="filter-options">
                    {ALL_SKILLS.map((skill) => (
                      <label key={skill}>
                        <input
                          type="checkbox"
                          checked={filters.skills.includes(skill)}
                          onChange={(event) => setFilters((current) => ({
                            ...current,
                            skills: event.target.checked
                              ? [...current.skills, skill]
                              : current.skills.filter((item) => item !== skill),
                          }))}
                        />
                        <span>{skill}</span>
                      </label>
                    ))}
                  </div>
                </details>
              </div>
            </div>
          </aside>}

          <div className="jobs-results">
            {!isDirectoryHome && <div className="results-header">
              <div><strong>{filteredJobs.length} jobs</strong><span> matching your search</span></div>
              {filters.category && (
                <button
                  className="active-filter-pill"
                  onClick={() => setFilters((current) => ({ ...current, category: "" }))}
                >
                  {filters.category} ×
                </button>
              )}
            </div>}

            <div className={isDirectoryHome ? "board-list" : "job-list-shell"}
              id="board-results" role="region" tabIndex={-1} aria-label="Job listings">
              {jobsLoading ? (
                <div className="list-state" role="status">Loading the latest roles…</div>
              ) : results.length === 0 ? (
                <div className="empty-jobs-state">
                  <span>0 roles</span>
                  <h2>No exact matches yet.</h2>
                  <p>Try a broader title, location, or fewer filters.</p>
                  <button onClick={() => {
                    clearFilters();
                    setField("All Jobs");
                    setSearch({ ...search, title: "", location: "" });
                  }}>Clear filters</button>
                </div>
              ) : (
                results.map((job) => (
                  <JobCard
                    key={job.id}
                    row={isDirectoryHome}
                    job={job}
                    onClick={(selectedJob) => openJobDetail(selectedJob, isDirectoryHome ? "home" : "jobs")}
                  />
                ))
              )}
            </div>
          </div>
        </section>
      </main>
      {isDirectoryHome && <BoardFooter setPage={setPage} />}

      {applyJob && (
        <EmailModal
          job={applyJob}
          onClose={() => setApplyJob(null)}
          onSubmit={handleApplySubmit}
        />
      )}
      <Toast message={toast.message} visible={toast.visible} />
    </div>
  );
}
