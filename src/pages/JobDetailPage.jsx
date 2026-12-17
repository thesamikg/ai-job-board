import PageContainer from "../components/layout/PageContainer";
import "../styles/job-detail.css";
import BoardFooter from "../components/layout/BoardFooter";
import { Toast } from "../components/ui";
import { JobDetail, EmailModal } from "../components/job";
import Navbar from "../components/layout/Navbar";

export default function JobDetailPage({
  page,
  setPage,
  job,
  returnPage = "jobs",
  onBack,
  applyJob,
  setApplyJob,
  handleApplySubmit,
  emailInput,
  setEmailInput,
  subscribed,
  subscribeLoading,
  onSubscribe,
  toast,
  user,
  onSignOut,
  isAdmin,
  canPostJobs,
  onSelectCategory,
}) {
  return (
    <div className="site-shell board role-page">
      <Navbar
        page={page}
        setPage={setPage}
        user={user}
        onSignOut={onSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={onSelectCategory}
      />
      <PageContainer>
        <JobDetail
          key={job.id}
          job={job}
          onBack={onBack}
          backLabel={returnPage === "admin" ? "Back to admin" : returnPage === "dashboard" ? "Back to dashboard" : "Back to jobs"}
          onApply={setApplyJob}
        />
        <section className="role-alerts">
          <div>
            <h2>Stay ahead of the curve</h2>
            <p>Get weekly AI job alerts, salary reports, and hiring trends delivered to your inbox.</p>
          </div>
          {subscribed ? <p role="status">You're on the list!</p> : (
            <form name="newsletter" method="POST" data-netlify="true"
              onSubmit={(event) => { event.preventDefault(); onSubscribe(); }}>
              <input type="hidden" name="form-name" value="newsletter" />
              <input type="email" name="email" required aria-label="Email address"
                placeholder="your@email.com" value={emailInput} onChange={e => setEmailInput(e.target.value)} />
              <button className="board-primary" disabled={subscribeLoading}>
                {subscribeLoading ? "Saving..." : "Subscribe"}
              </button>
            </form>
          )}
        </section>
      </PageContainer>
      <BoardFooter setPage={setPage} />

      {applyJob && <EmailModal job={applyJob} onClose={() => setApplyJob(null)} onSubmit={handleApplySubmit} />}
      <Toast message={toast.message} visible={toast.visible} />
    </div>
  );
}
