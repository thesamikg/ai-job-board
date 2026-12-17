import { useState } from "react";
import BoardIcon from "../ui/BoardIcon";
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

export default function JobCard({ job, onClick, row = false, onSave, saved = false }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const companyLogo = String(job?.companyLogo || "").trim();
  const useLogoImage = isCompanyLogoImage(companyLogo) && !logoFailed;
  const companyInitials = getCompanyInitials(job?.company, companyLogo);
  const showSalary = hasSalaryRange(job);

  if (row) {
    const posted = job.posted_at ? new Date(job.posted_at).getTime() : NaN;
    const listing = (
      <button className="board-row" onClick={() => onClick(job)}>
        <span className="row-logo" aria-hidden="true">
          {useLogoImage ? (
            <img src={companyLogo} alt="" loading="lazy" onError={() => setLogoFailed(true)} />
          ) : companyInitials}
        </span>
        <span className="row-info">
          <strong>{job.title}</strong>
          <span>{[job.company, job.location || getWorkModeLabel(job)].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="row-tags">
          {job.category && <span className="board-tag">{job.category}</span>}
          {job.job_type && <span className="board-tag">{job.job_type}</span>}
        </span>
        <span className="row-pay">
          {showSalary && <strong>{formatSalary(job)}</strong>}
          <time dateTime={Number.isFinite(posted) ? new Date(posted).toISOString() : undefined}>
            {Number.isFinite(posted) ? postingDate.format(posted) : timeSince(job.posted_at)}
          </time>
        </span>
        <BoardIcon name="arrow-right" size={16} />
      </button>
    );
    if (!onSave) return listing;
    const action = saved ? "Remove from saved jobs" : "Save job";
    return (
      <div className="board-bookmark-row">
        {listing}
        <button type="button" className="board-bookmark" aria-pressed={saved}
          aria-label={action + ": " + job.title} title={action} onClick={() => onSave(job.id)}>
          <BoardIcon name="bookmark" size={18} />
        </button>
      </div>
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
