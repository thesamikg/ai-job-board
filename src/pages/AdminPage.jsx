import { useRef, useState } from "react";
import Navbar from "../components/layout/Navbar";
import BoardFooter from "../components/layout/BoardFooter";
import PageContainer from "../components/layout/PageContainer";
import { Metrics, WorkspaceTabs } from "../components/layout/Workspace";
import BoardIcon from "../components/ui/BoardIcon";
import "../styles/admin.css";

const tabs = [
  { id: "jobs", label: "Jobs" },
  { id: "users", label: "Users" },
  { id: "applications", label: "Applications" },
];
const statuses = { pending_review: "Pending", pending: "Pending", published: "Published", approved: "Published", rejected: "Rejected", expired: "Expired" };
const pageSize = 20;

function displayJobStatus(job) {
  if (job?.expiresAt) {
    const expiresAt = new Date(job.expiresAt);
    if (!Number.isNaN(expiresAt.getTime()) && expiresAt <= new Date()) return "expired";
  }
  return job?.status || "pending_review";
}

function formatDate(value) {
  if (!value) return "Not specified";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not specified" : date.toLocaleString();
}

function statusLabel(job) {
  const value = displayJobStatus(job);
  return statuses[value] || value;
}

function Records({ users, rows }) {
  const headers = users ? ["Email", "Role"] : ["Applicant email", "Job ID", "Submitted"];
  return (
    <div className="board-list">
      <table className="admin-table" aria-label={users ? "Users" : "Applications"}>
        <thead><tr>{headers.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>
          {rows.map((item, index) => {
            const values = users ? [item.email || "Unknown user", item.role || "user"] :
              [item.applicant_email || item.email, item.job_id || item.jobId, formatDate(item.submitted_at || item.at)];
            return (
              <tr key={item.id ?? index}>
                {values.map((value, i) => <td key={headers[i]} data-label={headers[i]}>{value || "Not specified"}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminPage({
  page, setPage, user, onSignOut, onSelectCategory, jobs, users, applications,
  jobsStatus, usersStatus, applicationsStatus, onApprove, onReject, onDelete, onView,
}) {
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [deleting, setDeleting] = useState(null);
  const [pending, setPending] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const dialog = useRef(null);
  const locked = useRef(false);

  const metrics = [
    { label: "Pending jobs", icon: "clock", count: jobs.filter(job => statusLabel(job) === "Pending").length },
    { label: "Published jobs", icon: "circle-check", count: jobs.filter(job => statusLabel(job) === "Published").length },
    { label: "Users", icon: "users", count: users.length },
    { label: "Applications", icon: "file-text", count: applications.length },
  ].map((item, i) => ({
    ...item, count: [jobsStatus, jobsStatus, usersStatus, applicationsStatus][i] === "ready" ? item.count : "–",
  }));

  const term = query.trim().toLowerCase();
  const matches = jobs.filter(job =>
    (!status || statusLabel(job) === status) &&
    [job.title, job.company, job.location, job.category, job.sourceName || "Manual"]
      .some(value => String(value || "").toLowerCase().includes(term))
  );
  const state = [jobsStatus, usersStatus, applicationsStatus][selected];
  const items = [matches, users, applications][selected];
  const visible = items.slice(0, limit);

  async function moderate(job, action) {
    if (locked.current) return;
    locked.current = true;
    setPending(job.id);
    setFeedback(null);
    try {
      const success = await action(job.id);
      if (!success) throw new Error();
      const result = action === onApprove ? "published" : action === onReject ? "rejected" : "deleted";
      setFeedback({ message: job.title + " was " + result + "." });
    } catch {
      setFeedback({ error: true, message: "Could not update " + job.title + ". Please try again." });
    } finally {
      locked.current = false;
      setPending(null);
    }
  }

  function renderRows() {
    if (state === "loading") return <p role="status" className="admin-state">Loading {tabs[selected].id}…</p>;
    if (state === "error") return (
      <div role="alert" className="admin-state">Could not load {tabs[selected].id}. <button onClick={() => window.location.reload()}>Retry</button></div>
    );
    if (!items.length) return (
      <div className="admin-state">
        {selected === 0 && (query || status) ? (
          <>No jobs match these filters. <button onClick={() => { setQuery(""); setStatus(""); }}>Clear filters</button></>
        ) : `No ${tabs[selected].id} available.`}
      </div>
    );
    if (selected !== 0) return <Records users={selected === 1} rows={visible} />;
    return (
      <ul className="board-list moderation-list">
        {visible.map(job => (
          <li key={job.id} aria-busy={pending === job.id}>
            <div>
              <h2>{job.title}</h2>
              <p>{[job.company, job.location].filter(Boolean).join(" · ")}</p>
              <p>{job.category || "Uncategorized"} · {job.sourceName || "Manual"} · Posted {formatDate(job.posted_at)}</p>
            </div>
            <span className="board-tag">{statusLabel(job)}</span>
            <div className="moderation-actions">
              <button className="admin-view" onClick={() => onView(job)}>View job <BoardIcon name="arrow-right" size={14} /></button>
              <button className="board-primary" disabled={pending !== null} onClick={() => moderate(job, onApprove)}>Approve</button>
              <button disabled={pending !== null} onClick={() => moderate(job, onReject)}>Reject</button>
              <button className="admin-delete" disabled={pending !== null}
                onClick={() => { setDeleting(job); dialog.current.showModal(); }}>Delete spam</button>
              {pending === job.id && <span role="status">Updating…</span>}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="site-shell board admin">
      <Navbar {...{ page, setPage, user, onSignOut, onSelectCategory }} isAdmin canPostJobs />
      <PageContainer>
        <header className="board-heading">
          <h1>Admin dashboard</h1>
          <p>Manage job listings, users and applications.</p>
        </header>
        <Metrics items={metrics} />
        <WorkspaceTabs label="Manage" tabs={tabs} selected={selected}
          onSelect={index => { setSelected(index); setLimit(pageSize); }}>
          {selected === 0 && (
            <div className="admin-tools">
              <label>
                <BoardIcon name="search" />
                <input type="search" placeholder="Search jobs, companies or sources" aria-label="Search jobs"
                  value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
              </label>
              <select aria-label="Filter by status" value={status}
                onChange={event => { setStatus(event.target.value); setLimit(pageSize); }}>
                <option value="">All statuses</option>
                {[...new Set(Object.values(statuses))].map(value => <option key={value}>{value}</option>)}
              </select>
              {state === "ready" && <span role="status">{items.length} {items.length === 1 ? "job" : "jobs"}</span>}
            </div>
          )}
          {renderRows()}
          {state === "ready" && items.length > limit && (
            <button className="admin-more" onClick={() => setLimit(limit + pageSize)}>Load more ({items.length - limit} remaining)</button>
          )}
        </WorkspaceTabs>
      </PageContainer>
      {feedback && <div className="admin-feedback" role={feedback.error ? "alert" : "status"}>
        {feedback.message}
        <button aria-label="Dismiss" onClick={() => setFeedback(null)}><BoardIcon name="x" /></button>
      </div>}
      <dialog ref={dialog} aria-labelledby="confirm-delete" onClose={() => setDeleting(null)}>
        <h2 id="confirm-delete">Delete spam permanently?</h2>
        <p>{deleting?.title} at {deleting?.company} will be deleted. This cannot be undone.</p>
        <div>
          <button onClick={() => dialog.current.close()}>Cancel</button>
          <button className="admin-delete" onClick={() => { dialog.current.close(); moderate(deleting, onDelete); }}>Delete spam</button>
        </div>
      </dialog>
      <BoardFooter setPage={setPage} />
    </div>
  );
}
