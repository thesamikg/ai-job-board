import { useState } from "react";
import {
  timeSince,
  isNew,
  formatSalary,
  getCompanyInitials,
  getWorkModeLabel,
  hasSalaryRange,
  isCompanyLogoImage,
} from "../../utils/jobHelpers";

const postingDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function JobCard({ job, onClick, row = false }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const companyLogo = String(job?.companyLogo || "").trim();
  const useLogoImage = isCompanyLogoImage(companyLogo) && !logoFailed;
  const companyInitials = getCompanyInitials(job?.company, companyLogo);
  const showSalary = hasSalaryRange(job);

  if (row) {
    const posted = Date.parse(job.posted_at);
    return (
      <button className="board-row" onClick={() => onClick(job)}>
        <span className="row-logo" aria-hidden="true">
          {useLogoImage ? (
            <img src={companyLogo} alt="" loading="lazy" onError={() => setLogoFailed(true)} />
          ) : companyInitials}
        </span>
        <span className="row-info">
          <strong>{job.title}</strong>
          <span>{job.company}</span>
        </span>
        <span className="row-place">{job.location || getWorkModeLabel(job)}</span>
        <span className="row-category">{job.category || getWorkModeLabel(job)}</span>
        <time dateTime={job.posted_at}>
          {Number.isFinite(posted) ? postingDate.format(posted) : timeSince(job.posted_at)}
        </time>
      </button>
    );
  }

  return (
    <article
      className={`compact-job-card${job.featured ? " compact-job-card-featured" : ""}`}
      onClick={() => onClick(job)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick(job);
        }
      }}
      role="button"
      tabIndex={0}
    >
      <div className="compact-job-logo">
        {useLogoImage ? (
          <img
            src={companyLogo}
            alt={`${job.company} logo`}
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <span>{companyInitials}</span>
        )}
      </div>

      <div className="compact-job-main">
        <div className="compact-job-title-line">
          <h3>{job.title}</h3>
          {isNew(job.posted_at) && <span className="job-label job-label-new">New</span>}
          {job.featured && <span className="job-label job-label-featured">Featured</span>}
        </div>
        <div className="compact-job-company">{job.company}</div>
        <div className="compact-job-tags">
          {job.category && <span>{job.category}</span>}
          <span>{job.job_type}</span>
          <span>{getWorkModeLabel(job)}</span>
          {(job.skills || []).slice(0, 2).map((skill) => <span key={skill}>{skill}</span>)}
        </div>
      </div>

      <div className="compact-job-side">
        <span><i aria-hidden="true">⌖</i>{job.location}</span>
        <small><i aria-hidden="true">▣</i>{job.job_type}{showSalary ? ` · ${formatSalary(job)}` : ` · ${timeSince(job.posted_at)}`}</small>
      </div>

      <button
        className="compact-job-apply"
        onClick={(event) => {
          event.stopPropagation();
          onClick(job);
        }}
        aria-label={`View ${job.title} at ${job.company}`}
      >
        <span aria-hidden="true">→</span>
      </button>
    </article>
  );
}
