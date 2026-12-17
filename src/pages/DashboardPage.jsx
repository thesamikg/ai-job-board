import PageContainer from "../components/layout/PageContainer";
import BoardFooter from "../components/layout/BoardFooter";
import { Metrics } from "../components/layout/Workspace";
import CandidateDashboard from "./CandidateDashboard";
import { JobCard, EmailModal } from "../components/job";
import Navbar from "../components/layout/Navbar";
import { Toast } from "../components/ui";

export default function DashboardPage({
  jobsLoading, page, setPage, jobs = [], savedJobs, handleSave, openJobDetail,
  applyJob, setApplyJob, handleApplySubmit, toast, user, userRole = "job_seeker", applications = [], onSignOut, isAdmin, canPostJobs,
  onSelectCategory, sessionId, jobsFailed, applicationStatus
}) {
  if (!sessionId || user?.id !== sessionId || userRole !== "employer") {
    return (
      <CandidateDashboard
        navigation={{ page, setPage, user: sessionId && user?.id === sessionId ? user : null, onSignOut,
          isAdmin: Boolean(sessionId && user?.id === sessionId && isAdmin), canPostJobs, onSelectCategory }}
        sessionId={sessionId} jobs={jobs} savedJobs={savedJobs} applications={applications}
        jobsLoading={jobsLoading} jobsFailed={jobsFailed} applicationStatus={applicationStatus}
        handleSave={handleSave} openJobDetail={openJobDetail} toast={toast}
      />
    );
  }
  const postedJobs = (jobs || []).filter((job) => {
    const owner = String(job?.posted_by || "");
    return owner && (owner === String(user?.id || "") || owner.toLowerCase() === String(user?.email || "").toLowerCase());
  });
  const isActiveJob = (job) => {
    if (!["published", "approved"].includes(job.status)) return false;
    if (!job.expiresAt) return true;
    const expiresAt = new Date(job.expiresAt);
    return !Number.isNaN(expiresAt.getTime()) && expiresAt > new Date();
  };
  const activeJobs = postedJobs.filter(isActiveJob);
  const inactiveJobs = postedJobs.filter((job) => !isActiveJob(job));
  return (
    <div className="site-shell board employer">
      <Navbar {...{ page, setPage, user, onSignOut, isAdmin, canPostJobs, onSelectCategory }} />
      <PageContainer>
        <header className="board-heading">
          <h1>Dashboard</h1>
          <p>Manage your posted jobs and listing status.</p>
        </header>
        <Metrics items={[
          { icon: "briefcase-business", label: "Posted jobs", count: postedJobs.length },
          { icon: "circle-check", label: "Active jobs", count: activeJobs.length },
          { icon: "clock", label: "Inactive jobs", count: inactiveJobs.length },
        ]} />
        <h2>Posted jobs</h2>
        {jobsLoading ? <p role="status">Loading jobs…</p> : jobsFailed ? <p role="alert">Could not load jobs.</p> :
          postedJobs.length ? (
            <div className="board-list">
              {postedJobs.map(job => <JobCard row key={job.id} job={job} onClick={item => openJobDetail(item, "dashboard")} />)}
            </div>
          ) : (
            <div className="board-empty">
              <p>No jobs posted yet.</p>
              <button className="board-primary" onClick={() => setPage("addJob")}>Post a Job</button>
            </div>
          )}
      </PageContainer>
      <BoardFooter setPage={setPage} />
      {applyJob && <EmailModal job={applyJob} onClose={() => setApplyJob(null)} onSubmit={handleApplySubmit} />}
      <Toast message={toast.message} visible={toast.visible} />
    </div>
  );
}
