import PageContainer from "../components/layout/PageContainer";
import { useEffect, useRef, useState } from "react";
import { JobCard, EmailModal } from "../components/job";
import BoardFooter from "../components/layout/BoardFooter";
import Navbar from "../components/layout/Navbar";
import { Toast } from "../components/ui";
import JobFilters from "../components/job/JobFilters";
import BoardIcon from "../components/ui/BoardIcon";
import { readJobQuery, sorts, writeJobQuery } from "../utils/jobQuery";


const fields = {
  "All Jobs": () => true,
  "AI / ML": ({ category }) => /^(AI\b|ML|Machine Learning|Deep Learning|NLP|Computer Vision|Data Science)/i.test(category),
  Robotics: ({ category }) => /^(Robotics|Embedded Systems|Control Systems|Autonomous Systems|SLAM)/i.test(category),
  Research: ({ category, title }) => /research/i.test(category) || /\bresearch(er)?\b/i.test(title),
  Remote: (job) => job.remote,
};

export default function JobsPage({
  totalJobs, jobsLoading, page, setPage, search, setSearch, filters, setFilters, filteredJobs,
  openJobDetail, applyJob, setApplyJob, handleApplySubmit, toast,
  user, onSignOut, isAdmin, canPostJobs, onSelectCategory, savedJobs = [], handleSave
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersButton = useRef(null);
  const isDirectoryHome = page === "home";

  useEffect(() => {
    if (isDirectoryHome) return;
    const url = writeJobQuery(new URL(window.location.href), search, filters);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [isDirectoryHome, search, filters]);

  const clearFilters = () => setFilters({ ...readJobQuery().filters, sort: filters.sort });
  const clearAll = () => {
    clearFilters();
    setSearch({ title: "", location: "" });
    setField("All Jobs");
  };
  const activeFilterCount = [
    filters.category, filters.mode, filters.exp, filters.salary, ...filters.skills, ...filters.types,
  ].filter(Boolean).length;

  const [field, setField] = useState("All Jobs");
  const results = isDirectoryHome ? filteredJobs.filter(fields[field]) : filteredJobs;
  const savedIds = new Set(savedJobs.map(String));

  const resultLabel = jobsLoading ? "jobs" : `${results.length} ${results.length === 1 ? "job" : "jobs"}`;

  return (
    <div className="site-shell board">
      <Navbar
        page={page}
        setPage={setPage}
        user={user}
        onSignOut={onSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={onSelectCategory}
      />

      <PageContainer className={isDirectoryHome ? "directory-home-main" : "browse-main"}>
        <header className="board-heading">
          <h1>{isDirectoryHome ? "Find your next AI & Robotics job." : "Explore AI & Robotics jobs."}</h1>
          {isDirectoryHome ? <p>Discover opportunities at the forefront of technology.</p> :
            !jobsLoading && <span>{totalJobs} {totalJobs === 1 ? "job" : "jobs"} available</span>}
        </header>
        <form className="board-search" role="search" onSubmit={(event) => {
          event.preventDefault();
          document.getElementById("board-results")?.focus();
        }}>
          <label>
            <BoardIcon name="search" />
            <input type="search" value={search.title} placeholder="Job title, skill or company"
              aria-label="Search jobs" onChange={(event) => setSearch({ ...search, title: event.target.value })} />
          </label>
          <label>
            <BoardIcon name="map-pin" />
            <input type="search" value={search.location} placeholder="Location"
              aria-label="Search by location" onChange={(event) => setSearch({ ...search, location: event.target.value })} />
          </label>
          <button type="submit">Search</button>
        </form>
        {isDirectoryHome && (
          <div className="board-fields" role="group" aria-label="Filter jobs">
            {Object.keys(fields).map((name) => (
              <button key={name} aria-pressed={field === name && !activeFilterCount}
                onClick={() => { clearFilters(); setField(name); }}>
                {name}
              </button>
            ))}
            <button className="board-advanced" aria-label="Advanced filters" title="Advanced filters" onClick={() => setPage("jobs")}>
              <BoardIcon name="sliders-horizontal" />
              <span>Filters</span>{activeFilterCount > 0 && ` (${activeFilterCount})`}
            </button>
          </div>
        )}

        <div className={isDirectoryHome ? undefined : "browse-grid"}>
          {!isDirectoryHome && (
            <JobFilters filters={filters} setFilters={setFilters} clear={clearAll}
              count={activeFilterCount} resultLabel={resultLabel}
              open={filtersOpen} close={() => {
                setFiltersOpen(false);
                filtersButton.current?.focus();
              }} />
          )}
          <div>
            {!isDirectoryHome && (
              <div className="browse-tools">
                <button ref={filtersButton} aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
                  <BoardIcon name="sliders-horizontal" size={15} /> Filters ({activeFilterCount})
                </button>
                <span role="status">{jobsLoading ? "Loading…" : resultLabel}</span>
                <label>
                  <span>Sort by</span>
                  <select aria-label="Sort jobs" value={filters.sort} onChange={event => setFilters({ ...filters, sort: event.target.value })}>
                    {Object.entries(sorts).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                  </select>
                </label>
              </div>
            )}
            <section className="board-list" id="board-results" tabIndex={-1} aria-label="Job listings" aria-busy={jobsLoading}>
              {jobsLoading ? (
                Array.from({ length: 6 }, (_, index) => <div className="board-skeleton" key={index} aria-hidden="true"><span /></div>)
              ) : results.length === 0 ? (
                <div className="board-empty">
                  <h2>No matching jobs</h2>
                  <p>Try a different title or location, or remove some filters.</p>
                  <button className="board-primary" onClick={clearAll}>Clear filters</button>
                </div>
              ) : results.map(job => (
                <JobCard key={job.id} job={job} row onClick={selected => openJobDetail(selected, page)}
                  onSave={handleSave} saved={savedIds.has(String(job.id))} />
              ))}
            </section>
          </div>
        </div>
      </PageContainer>
      <BoardFooter setPage={setPage} />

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
