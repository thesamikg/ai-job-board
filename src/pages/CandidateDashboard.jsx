import { Metrics, WorkspaceTabs } from "../components/layout/Workspace";
import PageContainer from "../components/layout/PageContainer";
import { useRef, useState } from "react";
import Navbar from "../components/layout/Navbar";
import BoardFooter from "../components/layout/BoardFooter";
import BoardIcon from "../components/ui/BoardIcon";
import { JobCard } from "../components/job";
import "../styles/candidate.css";

const tabs = [
  { id: "applied", label: "Applied jobs", icon: "briefcase-business",
    empty: "No applications yet", description: "Explore AI and robotics opportunities to find your next role.", action: "Find jobs" },
  { id: "saved", label: "Saved jobs", icon: "bookmark",
    empty: "No saved jobs yet", description: "Save interesting opportunities and come back to them later.", action: "Explore jobs" },
];

export default function CandidateDashboard({
  navigation, sessionId, jobs, savedJobs, applications, jobsLoading, jobsFailed,
  applicationStatus, handleSave, openJobDetail, toast,
}) {
  const { user, setPage } = navigation;
  const [selected, setSelected] = useState(() => window.history.state?.dashboardTab === "saved" ? 1 : 0);
  const panel = useRef(null);
  const tab = tabs[selected];
  const saved = tab.id === "saved";
  const browse = () => setPage("jobs");

  const appliedIds = new Set();
  for (const record of applications) {
    // Legacy records can lack an ID. Never let an email override a different owner.
    const owned = record.applicant_id
      ? String(record.applicant_id) === user?.id
      : user?.email && record.applicant_email?.toLowerCase() === user.email.toLowerCase();
    if (owned && record.job_id != null) appliedIds.add(String(record.job_id));
  }
  const savedIds = new Set(savedJobs.map(String));
  const ids = saved ? savedIds : appliedIds;
  const listings = jobs.filter(job => ids.has(String(job.id)));
  const counts = [applicationStatus === "ready" ? appliedIds.size : "–", savedIds.size];

  function selectTab(index) {
    window.history.replaceState({ ...window.history.state, dashboardTab: tabs[index].id }, "");
    setSelected(index);
  }

  function remove(id) {
    const index = listings.findIndex(job => job.id === id);
    handleSave(id);
    requestAnimationFrame(() => {
      const buttons = panel.current?.querySelectorAll(".board-bookmark");
      (buttons?.[index] || buttons?.[index - 1] || document.getElementById("saved-tab"))?.focus();
    });
  }

  function renderList() {
    if (jobsLoading || (!saved && applicationStatus === "loading")) {
      return <div className="board-list" role="status" aria-label="Loading jobs">
        {[0, 1, 2].map(key => <div key={key} className="board-skeleton"><span /></div>)}
      </div>;
    }
    if (jobsFailed || (!saved && applicationStatus === "error")) {
      return <div className="board-empty" role="alert">
        <h2>Could not load your jobs</h2>
        <p>Check your connection and try again.</p>
        <button className="board-primary" onClick={() => window.location.reload()}>Try again</button>
      </div>;
    }
    if (!ids.size) {
      return <div className="board-empty">
        <BoardIcon name={tab.icon} size={22} />
        <h2>{tab.empty}</h2>
        <p>{tab.description}</p>
        <button className="board-primary" onClick={browse}>{tab.action}</button>
      </div>;
    }
    return (
      <>
        {!saved && <p className="candidate-note">You opened these application links. We can’t confirm whether you submitted an application.</p>}
        {listings.length > 0 && (
          <div className="board-list">
            {listings.map(job => (
              <JobCard row job={job} key={job.id} onClick={item => openJobDetail(item, "dashboard")}
                saved={saved} onSave={saved ? remove : undefined} />
            ))}
          </div>
        )}
        {ids.size > listings.length && (
          <p className="candidate-note">{ids.size - listings.length} {ids.size - listings.length === 1 ? "listing is" : "listings are"} no longer available.</p>
        )}
      </>
    );
  }

  return (
    <div className="site-shell board candidate">
      <Navbar {...navigation} />
      <PageContainer>
        <header className="board-heading">
          <div>
            <h1>Dashboard</h1>
            <p>Manage your applications and saved jobs.</p>
          </div>
          <button className="candidate-browse" onClick={browse}>Browse jobs <BoardIcon name="arrow-right" size={15} /></button>
        </header>
        {sessionId === null ? (
          <div className="board-empty">
            <h2>Sign in to view your dashboard</h2>
            <button className="board-primary" onClick={() => setPage("login")}>Sign in</button>
          </div>
        ) : !user ? <p role="status">Loading dashboard…</p> : (
          <>
            <Metrics items={tabs.map((item, i) => ({ ...item, count: counts[i] }))} />
            <WorkspaceTabs label="Your jobs" tabs={tabs.map((item, i) => ({ ...item, count: counts[i] }))}
              selected={selected} onSelect={selectTab}>
              <div ref={panel}>{renderList()}</div>
            </WorkspaceTabs>
            <div className="candidate-feedback" role="status">{toast.visible && toast.message}</div>
          </>
        )}
      </PageContainer>
      <BoardFooter setPage={setPage} />
    </div>
  );
}
