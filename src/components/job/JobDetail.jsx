import { useState } from "react";
import BoardIcon from "../ui/BoardIcon";
import {
  timeSince,
  isNew,
  isHot,
  formatExperienceLevel,
  formatSalary,
  getCompanyInitials,
  getWorkModeLabel,
  isCompanyLogoImage,
} from "../../utils/jobHelpers";
import { formatRichTextForDisplay } from "../../utils/richText";

export default function JobDetail({ job, onBack, backLabel = "Back", onApply }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const descriptionHtml = formatRichTextForDisplay(job?.description || "");
  const companyLogo = String(job?.companyLogo || "").trim();
  const useLogoImage = isCompanyLogoImage(companyLogo) && !logoFailed;
  const companyInitials = getCompanyInitials(job?.company, companyLogo);
  const salary = formatSalary(job);
  const experience = formatExperienceLevel(job.experience_level);
  const mode = getWorkModeLabel(job);
  const posted = Date.parse(job.posted_at);
  const date = Number.isFinite(posted)
    ? new Date(posted).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : timeSince(job.posted_at);
  const tags = [
    job.category, job.job_type, experience, mode,
    isNew(job.posted_at) && "New", isHot(job) && "Hot", job.featured && "Featured",
  ].filter(Boolean);
  const overview = [
    ["building-complex", "Company", job.company],
    ["map-pin", "Location", job.location],
    ["banknote", "Salary", salary],
    ["briefcase-business", "Employment type", job.job_type],
    ["layers", "Category", job.category],
    ["laptop", "Work mode", mode],
    ["chart-no-axes-column", "Experience", experience],
    ["calendar-days", "Date posted", date],
  ];
  const applyButton = (
    <button className="board-primary role-apply" onClick={() => onApply(job)}>
      Apply now <BoardIcon name="external-link" size={16} />
    </button>
  );

  return (
    <article className="role">
      {onBack && (
        <button className="role-back" onClick={onBack}>
          <BoardIcon name="arrow-left" size={16} /> {backLabel}
        </button>
      )}
      <header className="role-header">
        <span className="row-logo" aria-hidden="true">
          {useLogoImage ? (
            <img src={companyLogo} alt="" onError={() => setLogoFailed(true)} />
          ) : companyInitials}
        </span>
        <div className="role-title">
          <h1>{job.title}</h1>
          <p>{[job.company, job.location].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="role-tags">
          {tags.map(tag => <span className="board-tag" key={tag}>{tag}</span>)}
        </div>
        <div className="role-facts">
          {salary && <strong>{salary}</strong>}
          <time dateTime={job.posted_at}>Posted {date}</time>
        </div>
        {applyButton}
      </header>

      <div className="role-columns">
        <aside className="role-overview">
          <h2>Job overview</h2>
          <dl>
            {overview.map(([icon, label, value]) => value && (
              <div key={label}>
                <dt><BoardIcon name={icon} size={16} />{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
        <section className="role-description">
          <h2>Job description</h2>
          <div className="job-description-rich" dangerouslySetInnerHTML={{ __html: descriptionHtml }} />
          {job.skills?.length > 0 && (
            <>
              <h2>Skills required</h2>
              <div className="role-tags">
                {job.skills.map(skill => <span className="board-tag" key={skill}>{skill}</span>)}
              </div>
            </>
          )}
          {applyButton}
        </section>
      </div>
    </article>
  );
}
