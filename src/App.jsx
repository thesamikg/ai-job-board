import { useState, useEffect, useRef } from "react";
import { JobsPage, DashboardPage, LoginPage, AddJobPage, AdminPage, JobDetailPage } from "./pages";
import { filterAndSortJobs } from "./utils/filterJobs";
import { cachedCompanyLogo } from "./utils/companyLogos";
import { readJobQuery } from "./utils/jobQuery";
import { fetchJobs, addJob, updateJobStatus, deleteJob } from "./services/jobsService";
import { subscribeEmail } from "./services/newsletterService";
import { signInWithPassword, signUpWithPassword, signInWithGoogle, getSession, onAuthStateChange, signOut, isEmailRegistered } from "./services/authService";
import { ensureUserProfile, fetchUsersForAdmin, addApplication, fetchApplicationsForAdmin, fetchApplicationsForUser, fetchUserRole } from "./services/adminService";
import "./styles/global.css";

const PENDING_SIGNUP_ROLE_KEY = "ai_jobboard_pending_signup_role";
const SAVED_JOBS_BY_USER_KEY = "ai_jobboard_saved_jobs_by_user";
const LOCAL_PAGE_KEY = "ai_jobboard_current_page";
const LOCAL_USER_KEY = "ai_jobboard_current_user";
const BLOCKED_EMPLOYER_DOMAINS = new Set(["gmail.com", "yahoo.com", "outlook.com", "hotmail.com"]);
const JOBS_CACHE_KEY = "ai_jobboard_jobs_cache_v2";
const PUBLIC_JOB_STATUSES = new Set(["published", "approved"]);

function isPublicJob(job) {
  if (!PUBLIC_JOB_STATUSES.has(job?.status)) return false;
  const rawExpiry = job?.expiresAt ?? job?.expires_at;
  if (!rawExpiry) return true;
  const expiry = new Date(rawExpiry);
  return !Number.isNaN(expiry.getTime()) && expiry > new Date();
}

function getUserStorageId(user) {
  if (!user) return "";
  return String(user.id || user.email || "").toLowerCase();
}

function loadSavedJobsForUser(user) {
  const userKey = getUserStorageId(user);
  if (!userKey) return [];
  try {
    const raw = localStorage.getItem(SAVED_JOBS_BY_USER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const list = parsed?.[userKey];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveSavedJobsForUser(user, savedJobs) {
  const userKey = getUserStorageId(user);
  if (!userKey) return;
  try {
    const raw = localStorage.getItem(SAVED_JOBS_BY_USER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[userKey] = savedJobs;
    localStorage.setItem(SAVED_JOBS_BY_USER_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors.
  }
}

function getEmailDomain(email) {
  const value = String(email || "").toLowerCase().trim();
  const at = value.lastIndexOf("@");
  return at === -1 ? "" : value.slice(at + 1);
}

function loadCurrentPage() {
  try {
    if (typeof window !== "undefined") {
      const pathname = String(window.location.pathname || "");
      if (pathname && pathname !== "/") {
        return pathname;
      }
    }
    const page = localStorage.getItem(LOCAL_PAGE_KEY);
    return page || "home";
  } catch {
    return "home";
  }
}

function saveCurrentPage(page) {
  try {
    localStorage.setItem(LOCAL_PAGE_KEY, page);
  } catch {
    // Ignore storage errors.
  }
}

function loadCurrentUser() {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.id && !parsed.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCurrentUser(user) {
  try {
    if (!user) {
      localStorage.removeItem(LOCAL_USER_KEY);
      return;
    }
    localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage errors.
  }
}

function deriveDisplayName(sessionUser) {
  const fullName = sessionUser?.user_metadata?.full_name || sessionUser?.user_metadata?.name || "";
  if (fullName && String(fullName).trim()) return String(fullName).trim();
  const email = String(sessionUser?.email || "");
  const prefix = email.split("@")[0] || "User";
  return prefix;
}

function clearLegacyLocalJobCache() {
  try {
    localStorage.removeItem("ai_jobboard_local_jobs");
    localStorage.removeItem("ai_jobboard_job_status");
    localStorage.removeItem("ai_jobboard_deleted_jobs");
    localStorage.removeItem("ai_jobboard_remote_jobs_cache");
  } catch {
    // Ignore storage errors.
  }
}

function normalizeCachedJob(job) {
  return {
    ...job,
    companyLogo: cachedCompanyLogo(job),
    posted_at: job?.posted_at ? new Date(job.posted_at) : null,
  };
}

function loadJobsCache() {
  try {
    const raw = localStorage.getItem(JOBS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cachedJobs = parsed.map(normalizeCachedJob);
    const activePublicJobs = cachedJobs.filter(isPublicJob);
    if (activePublicJobs.length !== cachedJobs.length) {
      saveJobsCache(activePublicJobs);
    }
    return activePublicJobs;
  } catch {
    return [];
  }
}

function saveJobsCache(jobs) {
  try {
    localStorage.setItem(JOBS_CACHE_KEY, JSON.stringify(jobs));
  } catch {
    // Ignore storage errors.
  }
}

async function fetchJobsWithTimeout(options = {}, timeoutMs = 5000) {
  return Promise.race([
    fetchJobs(options),
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("Timed out while loading jobs")), timeoutMs);
    }),
  ]);
}

async function withTimeout(promise, timeoutMs, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(message)), timeoutMs);
    }),
  ]);
}

async function submitNewsletterToNetlify(email) {
  const body = new URLSearchParams({
    "form-name": "newsletter",
    email,
  }).toString();

  const response = await fetch("/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.ok) {
    throw new Error("Could not submit newsletter form");
  }
}

function slugifySegment(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "role";
}

function getJobUrlNumber(job) {
  const source = String(job?.id || job?.posted_at || job?.title || "1");
  let hash = 0;

  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) % 900000;
  }

  return String(hash + 100000);
}

function getPagePath(page) {
  switch (page) {
    case "jobs":
      return "/jobs";
    case "dashboard":
      return "/dashboard";
    case "login":
      return "/login";
    case "signup":
      return "/signup";
    case "addJob":
      return "/post-a-job";
    case "admin":
      return "/admin";
    case "home":
    default:
      return "/";
  }
}

function buildJobPath(job) {
  const category = slugifySegment(job?.category || "jobs");
  const title = `${slugifySegment(job?.title || "role")}-${getJobUrlNumber(job)}`;
  const id = encodeURIComponent(String(job?.id || ""));
  return `/job/${category}/${title}/${id}`;
}

function parseAppRoute(pathname) {
  const path = String(pathname || "/").replace(/\/+$/, "") || "/";
  if (path === "/") return { page: "home" };
  if (path === "/jobs") return { page: "jobs" };
  if (path === "/dashboard") return { page: "dashboard" };
  if (path === "/login") return { page: "login" };
  if (path === "/signup") return { page: "signup" };
  if (path === "/post-a-job") return { page: "addJob" };
  if (path === "/admin") return { page: "admin" };

  const parts = path.split("/").filter(Boolean);
  if (parts.length >= 4 && parts[0] === "job") {
    return {
      page: "jobDetail",
      categorySlug: decodeURIComponent(parts[1] || ""),
      titleSlug: decodeURIComponent(parts[2] || ""),
      jobId: decodeURIComponent(parts.slice(3).join("/")),
    };
  }

  return { page: "home" };
}

function findJobForRoute(jobs, route) {
  if (route?.page !== "jobDetail" || !route?.jobId) return null;
  return (jobs || []).find((job) => String(job?.id || "") === String(route.jobId || "")) || null;
}

function buildDocumentTitle(page, job) {
  if (page === "jobDetail" && job) {
    const parts = [job.title, job.category, "AIRobotics Job"].filter(Boolean);
    return parts.join(" | ");
  }

  switch (page) {
    case "jobs":
      return "Jobs | AIRobotics Job";
    case "dashboard":
      return "Dashboard | AIRobotics Job";
    case "login":
      return "Sign In | AIRobotics Job";
    case "signup":
      return "Sign Up | AIRobotics Job";
    case "addJob":
      return "Post a Job | AIRobotics Job";
    case "admin":
      return "Admin | AIRobotics Job";
    case "home":
    default:
      return "AIRobotics Job | AI & Robotics Jobs";
  }
}

export default function App() {
  const [jobs, setJobs] = useState([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsFailed, setJobsFailed] = useState(false);
  const [page, setPageState] = useState(() => parseAppRoute(loadCurrentPage()).page);
  const [selectedJob, setSelectedJob] = useState(null);
  const [jobDetailReturnPage, setJobDetailReturnPage] = useState("jobs");
  const [applyJob, setApplyJob] = useState(null);
  const [savedJobs, setSavedJobs] = useState([]);
  const [toast, setToast] = useState({ message: "", visible: false });
  const [initialQuery] = useState(() => readJobQuery(page === "jobs" ? window.location.search : ""));
  const [search, setSearch] = useState(initialQuery.search);
  const [filters, setFilters] = useState(initialQuery.filters);
  const [emailInput, setEmailInput] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [subscribeLoading, setSubscribeLoading] = useState(false);
  const [user, setUser] = useState(loadCurrentUser);
  const [sessionId, setSessionId] = useState(undefined);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [signupRole, setSignupRole] = useState("job_seeker");
  const [signupCompanyName, setSignupCompanyName] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [adminUsers, setAdminUsers] = useState([]);
  const [applications, setApplications] = useState([]);
  const [applicationState, setApplicationState] = useState({ owner: null, status: "loading" });
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminRefresh, setAdminRefresh] = useState(0);
  const [adminJobsStatus, setAdminJobsStatus] = useState("loading");
  const [adminUsersFailed, setAdminUsersFailed] = useState(false);
  const toastTimerRef = useRef(null);
  const userRole = user?.role || "job_seeker";
  const isAdmin = Boolean(sessionId && sessionId === user?.id && userRole === "admin");
  const canPostJobs = userRole === "employer";

  useEffect(() => () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
  }, []);
  
  const applySessionUser = async (sessionUser, preferredRole = "job_seeker") => {
    if (!sessionUser) {
      setUser(null);
      return null;
    }
    const pendingRole = localStorage.getItem(PENDING_SIGNUP_ROLE_KEY);
    const metaRole = sessionUser?.user_metadata?.role;
    let fetchedRole = "job_seeker";
    try {
      fetchedRole = await fetchUserRole(sessionUser.id, sessionUser.email, metaRole || preferredRole);
    } catch (err) {
      console.warn("Could not fetch role, using fallback:", err);
      fetchedRole = metaRole || preferredRole || "job_seeker";
    }
    const role = pendingRole && pendingRole !== "job_seeker" ? pendingRole : fetchedRole;
    const nextUser = { email: sessionUser.email, id: sessionUser.id, role, name: deriveDisplayName(sessionUser) };
    setUser(nextUser);
    saveCurrentUser(nextUser);
    setSavedJobs(loadSavedJobsForUser(nextUser));
    const companyName = sessionUser?.user_metadata?.company_name || "";
    ensureUserProfile(sessionUser, { role, companyName }).catch((err) => {
      console.warn("Could not ensure profile:", err);
    });
    if (pendingRole) {
      localStorage.removeItem(PENDING_SIGNUP_ROLE_KEY);
    }
    return role;
  };

  const navigateToPage = (nextPage, options = {}) => {
    setRecovering(false);
    setLoginPassword("");
    const { replace = false, preserveScroll = false } = options;
    const targetPath = getPagePath(nextPage);
    const nextTitle = buildDocumentTitle(nextPage);
    const historyMethod = replace ? "replaceState" : "pushState";

    const state = { page: nextPage };
    if (nextPage === "dashboard" && options.dashboardTab) state.dashboardTab = options.dashboardTab;
    window.history[historyMethod](state, "", targetPath);
    document.title = nextTitle;
    if (nextPage !== "jobDetail") {
      setSelectedJob(null);
    }
    setPageState(nextPage);
    if (!preserveScroll) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Keep the pending job available while previewing it from the queue.
  const loadingAdminQueue = isAdmin && (
    page === "admin" || (page === "jobDetail" && jobDetailReturnPage === "admin" && Boolean(selectedJob))
  );
  useEffect(() => {
    // The admin loader owns the full queue. A public refresh would overwrite it.
    if (loadingAdminQueue) return;
    let active = true;
    async function loadJobs() {
      setJobsFailed(false);
      clearLegacyLocalJobCache();
      const cachedJobs = loadJobsCache();
      if (cachedJobs.length > 0) {
        if (active) {
          setJobs(cachedJobs);
          setJobsLoading(false);
        }
      } else {
        if (active) setJobsLoading(true);
      }
      try {
        const data = await fetchJobsWithTimeout({ includeAll: Boolean(user?.id) }, 5000);
        if (!active) return;
        const nextJobs = Array.isArray(data) ? data : [];
        setJobs(nextJobs);
        saveJobsCache(nextJobs.filter(isPublicJob));
      } catch (err) {
        if (!active) return;
        console.warn("Could not load jobs from Supabase:", err);
        if (cachedJobs.length === 0) {
          setJobsFailed(true);
          setJobs([]);
        }
      } finally {
        if (active) setJobsLoading(false);
      }
    }
    loadJobs();
    return () => {
      active = false;
    };
  }, [user, loadingAdminQueue]);

  useEffect(() => {
    let active = true;
    async function loadAdminJobs() {
      if (!isAdmin || page !== "admin") return;
      setAdminJobsStatus("loading");
      try {
        const data = await fetchJobsWithTimeout({ includeAll: true }, 30000);
        if (active && Array.isArray(data)) {
          setJobs(data);
          setAdminJobsStatus("ready");
        }
      } catch (err) {
        if (active) setAdminJobsStatus("error");
        if (active) console.warn("Could not load full admin jobs:", err);
      } finally {
        if (active) setJobsLoading(false);
      }
    }
    loadAdminJobs();
    return () => {
      active = false;
    };
  }, [isAdmin, page, sessionId, adminRefresh]);

  useEffect(() => {
    saveCurrentPage(window.location.pathname || getPagePath(page));
  }, [page, selectedJob]);

  useEffect(() => {
    document.title = buildDocumentTitle(page, selectedJob);
  }, [page, selectedJob]);

  useEffect(() => {
    const route = parseAppRoute(window.location.pathname);
    if (page === "jobDetail" && !selectedJob && !jobsLoading && route.page !== "jobDetail") {
      navigateToPage(jobDetailReturnPage || "jobs", { replace: true, preserveScroll: true });
    }
  }, [jobDetailReturnPage, jobsLoading, page, selectedJob]);

  useEffect(() => {
    const route = parseAppRoute(window.location.pathname);
    if (route.page !== "jobDetail") {
      if (selectedJob) {
        setSelectedJob(null);
      }
      if (page !== route.page) {
        setPageState(route.page);
      }
      return;
    }

    if (jobsLoading) return;

    const matchedJob = findJobForRoute(jobs, route);
    if (matchedJob) {
      setSelectedJob((prev) => (String(prev?.id || "") === String(matchedJob.id) ? prev : matchedJob));
      setJobDetailReturnPage(window.history.state?.returnPage || "jobs");
      if (page !== "jobDetail") {
        setPageState("jobDetail");
      }
      return;
    }

    navigateToPage("jobs", { replace: true, preserveScroll: true });
  }, [jobs, jobsLoading, page, selectedJob]);

  useEffect(() => {
    let active = true;
    getSession()
      .then(async ({ data: { session } }) => {
        if (!active) return;
        setSessionId(session?.user?.id || null);
        if (session?.user) {
          await applySessionUser(session.user);
          return;
        }
        setUser(null);
        saveCurrentUser(null);
        setSavedJobs([]);
      })
      .catch(() => {
        if (active) setSessionId(null);
        console.warn("Could not restore auth session");
      });
    const unsubscribe = onAuthStateChange((event, session) => {
      if (!active) return;
      setSessionId(session?.user?.id || null);
      if (event === "PASSWORD_RECOVERY" && session?.user) {
        navigateToPage("login", { replace: true });
        setRecovering(true);
      }
      if (session?.user) {
        // SIGNED_IN can repeat on tab focus. Only explicit sign-in flows navigate.
        // Profile queries must run outside Supabase's auth notification lock.
        setTimeout(async () => {
          if (!active) return;
          await applySessionUser(session.user);
        }, 0);
      } else {
        setRecovering(false);
        setUser(null);
        saveCurrentUser(null);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRecovering(false);
      setLoginPassword("");
      const route = parseAppRoute(window.location.pathname);
      if (route.page === "jobs") {
        const query = readJobQuery(window.location.search);
        setSearch(query.search);
        setFilters(query.filters);
      }
      if (route.page !== "jobDetail") {
        setSelectedJob(null);
        setPageState(route.page);
        return;
      }

      const matchedJob = findJobForRoute(jobs, route);
      if (matchedJob) {
        setSelectedJob(matchedJob);
        setJobDetailReturnPage(window.history.state?.returnPage || "jobs");
        setPageState("jobDetail");
        return;
      }

      if (!jobsLoading) {
        setSelectedJob(null);
        setPageState("jobs");
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [jobs, jobsLoading]);

  useEffect(() => {
    let active = true;
    async function loadAdminData() {
      if (!isAdmin) {
        setAdminUsers([]);
        return;
      }
      setAdminLoading(true);
      setAdminUsersFailed(false);
      try {
        const users = await fetchUsersForAdmin();
        if (active) setAdminUsers(users);
      } catch (err) {
        if (active) setAdminUsersFailed(true);
        console.warn("Could not load admin users:", err);
      } finally {
        if (active) setAdminLoading(false);
      }
    }
    loadAdminData();
    return () => { active = false; };
  }, [isAdmin, sessionId]);

  useEffect(() => {
    let active = true;
    async function loadApplications() {
      setApplications([]);
      setApplicationState({ owner: sessionId, status: "loading" });
      if (!sessionId || sessionId !== user?.id) return;
      try {
        const rows = isAdmin
          ? await fetchApplicationsForAdmin()
          : await fetchApplicationsForUser(user.id, user.email);
        if (!active) return;
        setApplications(rows);
        setApplicationState({ owner: sessionId, status: "ready" });
      } catch (err) {
        if (!active) return;
        console.warn("Could not load applications:", err);
        setApplicationState({ owner: sessionId, status: "error" });
      }
    }
    loadApplications();
    return () => { active = false; };
  }, [sessionId, user?.id, user?.email, isAdmin]);

  const showToast = (msg) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message: msg, visible: true });
    toastTimerRef.current = setTimeout(() => {
      setToast(t => ({ ...t, visible: false }));
      toastTimerRef.current = null;
    }, 3000);
  };

  const handleCategorySelect = (category) => {
    setFilters((prev) => ({ ...prev, category: category || "" }));
    navigateToPage("jobs");
  };

  const openJobDetail = (job, originPage = page) => {
    if (!job) return;
    const returnPage = originPage === "jobDetail" ? jobDetailReturnPage : originPage || "jobs";
    const dashboardTab = returnPage === "dashboard" ? window.history.state?.dashboardTab : undefined;
    window.history.pushState({ page: "jobDetail", jobId: job.id, returnPage, dashboardTab }, "", buildJobPath(job));
    setSelectedJob(job);
    setJobDetailReturnPage(returnPage);
    setPageState("jobDetail");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeJobDetailPage = () => {
    navigateToPage(jobDetailReturnPage || "jobs", { dashboardTab: window.history.state?.dashboardTab });
  };

  const handleNewsletterSubscribe = async () => {
    const normalizedEmail = String(emailInput || "").trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes("@")) {
      showToast("Please enter a valid email");
      return;
    }

    if (subscribeLoading) return;

    try {
      setSubscribeLoading(true);
      const [dbResult, netlifyResult] = await Promise.allSettled([
        subscribeEmail(normalizedEmail, "homepage"),
        submitNewsletterToNetlify(normalizedEmail),
      ]);

      if (dbResult.status === "rejected") {
        throw dbResult.reason;
      }

      if (netlifyResult.status === "rejected") {
        console.warn("Could not submit newsletter form to Netlify:", netlifyResult.reason);
      }

      const alreadySubscribed = Boolean(dbResult.value?.alreadySubscribed);
      setSubscribed(true);
      setEmailInput("");
      showToast(alreadySubscribed ? "✓ You're already subscribed!" : "✓ You're subscribed!");
    } catch (err) {
      const message = String(err?.message || "");
      if (message.toLowerCase().includes("relation")) {
        showToast("Subscribers table missing. Run the new Supabase migration.");
      } else if (message.toLowerCase().includes("row-level security")) {
        showToast("Subscribers RLS policy is blocking inserts. Run the latest Supabase migration.");
      } else {
        showToast(message || "Could not save your email right now.");
      }
    } finally {
      setSubscribeLoading(false);
    }
  };

  const handleSave = (jobId) => {
    if (!sessionId || sessionId !== user?.id) return;
    const isSaving = !savedJobs.some(id => String(id) === String(jobId));
    const nextSaved = !isSaving
      ? savedJobs.filter((id) => String(id) !== String(jobId))
      : [...savedJobs, jobId];
    setSavedJobs(nextSaved);
    if (user) saveSavedJobsForUser(user, nextSaved);
    showToast(isSaving ? "✓ Job saved to your dashboard" : "Job removed from saved");
  };

  const handleApplySubmit = (email, job, shouldSubscribe = true) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    addApplication({ id: Date.now(), userId: user?.id || null, email: normalizedEmail, jobId: job.id }).catch((err) => {
      console.warn("Could not save application:", err);
    });
    if (shouldSubscribe) {
      subscribeEmail(normalizedEmail, "application page").catch((err) => {
        console.warn("Could not save application-page subscriber:", err);
      });
    }
    setApplications((prev) => [{
      id: Date.now(),
      applicant_id: user?.id || null,
      applicant_email: normalizedEmail,
      job_id: job.id,
      submitted_at: new Date().toISOString(),
    }, ...prev]);
    setApplyJob(null);
    showToast("✓ Opening application...");
    window.open(job.apply_url, "_blank", "noopener,noreferrer");
  };

  const handleSignIn = async () => {
    if (authLoading) return;
    if (!loginEmail.trim() || !loginEmail.includes("@")) {
      showToast("Please enter a valid email");
      return;
    }
    if (!loginPassword || loginPassword.length < 6) {
      showToast("Please enter your password (min 6 characters)");
      return;
    }
    setAuthLoading(true);
    let registrationKnown = null;
    try {
      registrationKnown = await withTimeout(
        isEmailRegistered(loginEmail.trim()),
        3000,
        "Email lookup timed out."
      ).catch(() => null);
      if (registrationKnown === false) {
        showToast("Email is not registered, continue to sign up.");
        navigateToPage("signup");
        return;
      }
      const data = await withTimeout(
        signInWithPassword(loginEmail.trim(), loginPassword),
        10000,
        "Sign-in timed out. Please try again."
      );
      if (data?.session?.user) {
        await applySessionUser(data.session.user);
        showToast("✓ Welcome back!");
        navigateToPage("dashboard");
        setLoginPassword("");
        return;
      }
      const { data: { session } } = await withTimeout(
        getSession(),
        8000,
        "Could not restore session after sign-in."
      );
      if (session?.user) {
        await applySessionUser(session.user);
        showToast("✓ Welcome back!");
        navigateToPage("dashboard");
        setLoginPassword("");
        return;
      }
      showToast("Sign-in succeeded but no active session was found. Please verify your email and try again.");
      return;
    } catch (err) {
      const msg = String(err?.message || "Sign in failed");
      if (msg.toLowerCase().includes("email not confirmed")) {
        showToast("Please confirm your email before signing in.");
      } else if (msg.toLowerCase().includes("invalid login credentials") && registrationKnown !== true) {
        showToast("Email is not registered, continue to sign up.");
        navigateToPage("signup");
      } else {
        showToast("Sign-in failed. Check your email and password and try again.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignUp = async () => {
    if (authLoading) return;
    if (!loginEmail.trim() || !loginEmail.includes("@")) {
      showToast("Please enter a valid email");
      return;
    }
    if (!loginPassword || loginPassword.length < 6) {
      showToast("Password must be at least 6 characters");
      return;
    }
    if (signupRole === "employer") {
      const domain = getEmailDomain(loginEmail);
      if (BLOCKED_EMPLOYER_DOMAINS.has(domain)) {
        showToast("Please use a company email address to register as an employer.");
        return;
      }
    }
    setAuthLoading(true);
    try {
      const companyName = signupCompanyName.trim();
      const data = await signUpWithPassword(loginEmail.trim(), loginPassword, signupRole, companyName);
      const hasIdentity = Array.isArray(data?.user?.identities) ? data.user.identities.length > 0 : true;
      if (!hasIdentity) {
        showToast("Email id is already in use.");
        return;
      }
      if (data?.user) {
        await ensureUserProfile(data.user, { role: signupRole, companyName });
      }
      if (data?.session?.user) {
        await applySessionUser(data.session.user, signupRole);
        showToast("✓ Account created and signed in!");
        navigateToPage("dashboard");
      } else {
        showToast("✓ Account created! Check your email to confirm, then sign in.");
      }
      setLoginPassword("");
      setSignupCompanyName("");
    } catch (err) {
      const msg = String(err?.message || "Sign up failed");
      if (msg.toLowerCase().includes("already registered")) {
        showToast("Email id is already in use.");
      } else {
        showToast("Could not create your account. Check your details and try again.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (authLoading) return;
    setAuthLoading(true);
    try {
      localStorage.setItem(PENDING_SIGNUP_ROLE_KEY, signupRole);
      const { url } = await withTimeout(
        signInWithGoogle(),
        10000,
        "Google sign-in timed out. Please try again."
      );
      if (url) {
        window.location.href = url;
        return;
      }
      localStorage.removeItem(PENDING_SIGNUP_ROLE_KEY);
      showToast("Google sign-in did not return a redirect URL.");
    } catch {
      localStorage.removeItem(PENDING_SIGNUP_ROLE_KEY);
      showToast("Google sign-in failed. Please try again.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setUser(null);
    saveCurrentUser(null);
    setSavedJobs([]);
    setApplications([]);
    setSelectedJob(null);
    setApplyJob(null);
    setJobs((currentJobs) => {
      const publicJobs = currentJobs.filter(isPublicJob);
      saveJobsCache(publicJobs);
      return publicJobs;
    });
    navigateToPage("home", { replace: true, preserveScroll: true });
    try {
      await signOut();
      showToast("Signed out");
    } catch (err) {
      console.warn("Remote sign out failed:", err);
      showToast("Signed out locally");
    }
  };

  const handleModerateJob = async (jobId, status) => {
    if (!isAdmin) return false;
    try {
      await updateJobStatus(jobId, status);
      setJobs((prev) => {
        const nextJobs = prev.map((job) => (String(job.id) === String(jobId)
          ? { ...job, status, expiresAt: status === "published" ? null : job.expiresAt }
          : job));
        saveJobsCache(nextJobs.filter(isPublicJob));
        return nextJobs;
      });
      showToast(status === "published" ? "✓ Job published" : "Job rejected");
      return true;
    } catch (err) {
      console.warn("Could not update remote job status:", err);
      showToast(err?.message || "Could not update job status.");
      return false;
    }
  };

  const handleDeleteJob = async (jobId) => {
    if (!isAdmin) return false;
    try {
      await deleteJob(jobId);
      setJobs((prev) => {
        const nextJobs = prev.filter((job) => String(job.id) !== String(jobId));
        saveJobsCache(nextJobs.filter(isPublicJob));
        return nextJobs;
      });
      showToast("✓ Job deleted");
      return true;
    } catch (err) {
      console.warn("Could not delete remote job:", err);
      showToast(err?.message || "Could not delete job.");
      return false;
    }
  };

  const handleAddJob = async (job) => {
    const enrichedJob = {
      ...job,
      posted_by: user?.id || null,
      status: "pending_review",
    };
    try {
      const saved = await addJob(enrichedJob);
      setJobs((prev) => {
        const nextJobs = [saved, ...prev.filter((item) => String(item.id) !== String(saved.id))];
        saveJobsCache(nextJobs.filter(isPublicJob));
        return nextJobs;
      });
      return { ok: true, persisted: "supabase" };
    } catch (err) {
      const msg = err?.message || err?.error_description || String(err);
      console.error("Add job failed:", err);
      const lowerMsg = msg.toLowerCase();
      const friendlyMessage = lowerMsg.includes("row-level security")
        ? "Could not submit job. Server-side posting is not configured correctly."
        : msg.includes("relation")
          ? "Database table missing. Run the migration in Supabase."
          : `Could not save to DB: ${msg.slice(0, 50)}`;
      showToast(friendlyMessage);
      return { ok: false, error: msg };
    }
  };

  const visibleJobs = jobs.filter(isPublicJob);
  const filteredJobs = filterAndSortJobs(visibleJobs, search, filters);

  if (page === "home") {
    return (
      <JobsPage
        jobsLoading={jobsLoading}
        page="home"
        savedJobs={savedJobs}
        handleSave={sessionId && sessionId === user?.id && userRole === "job_seeker" ? handleSave : undefined}
        setPage={navigateToPage}
        search={search}
        setSearch={setSearch}
        filters={filters}
        setFilters={setFilters}
        filteredJobs={filteredJobs}
        openJobDetail={openJobDetail}
        applyJob={applyJob}
        setApplyJob={setApplyJob}
        handleApplySubmit={handleApplySubmit}
        toast={toast}
        user={user}
        onSignOut={handleSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  if (page === "jobs") {
    return (
      <JobsPage
        totalJobs={visibleJobs.length}
        jobsLoading={jobsLoading}
        page={page}
        setPage={navigateToPage}
        search={search}
        setSearch={setSearch}
        filters={filters}
        setFilters={setFilters}
        filteredJobs={filteredJobs}
        savedJobs={savedJobs}
        handleSave={sessionId && sessionId === user?.id && userRole === "job_seeker" ? handleSave : undefined}
        openJobDetail={openJobDetail}
        applyJob={applyJob}
        setApplyJob={setApplyJob}
        handleApplySubmit={handleApplySubmit}
        toast={toast}
        user={user}
        onSignOut={handleSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  if (page === "dashboard") {
    return (
      <DashboardPage
        key={sessionId}
        sessionId={sessionId}
        jobsFailed={jobsFailed}
        applicationStatus={applicationState.owner === sessionId ? applicationState.status : "loading"}
        jobsLoading={jobsLoading}
        page={page}
        setPage={navigateToPage}
        jobs={userRole === "employer" ? jobs : visibleJobs}
        savedJobs={savedJobs}
        applications={applications}
        handleSave={handleSave}
        openJobDetail={openJobDetail}
        applyJob={applyJob}
        setApplyJob={setApplyJob}
        handleApplySubmit={handleApplySubmit}
        toast={toast}
        user={user}
        userRole={userRole}
        onSignOut={handleSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  if (page === "jobDetail" && selectedJob) {
    return (
      <JobDetailPage
        page="jobDetail"
        setPage={navigateToPage}
        job={selectedJob}
        returnPage={jobDetailReturnPage}
        onBack={closeJobDetailPage}
        applyJob={applyJob}
        setApplyJob={setApplyJob}
        handleApplySubmit={handleApplySubmit}
        emailInput={emailInput}
        setEmailInput={setEmailInput}
        subscribed={subscribed}
        subscribeLoading={subscribeLoading}
        onSubscribe={handleNewsletterSubscribe}
        toast={toast}
        user={user}
        onSignOut={handleSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  if (page === "jobDetail" && !selectedJob) {
    return (
      <div className="site-shell board board-loading" role="status">
        Loading job details...
      </div>
    );
  }

  if (page === "admin") {
    if (sessionId === undefined || (sessionId && user?.id !== sessionId)) {
      return <div className="site-shell board board-loading" role="status">Loading account…</div>;
    }
    if (!isAdmin) {
      return (
        <LoginPage
          setPage={navigateToPage}
          loginEmail={loginEmail}
          setLoginEmail={setLoginEmail}
          loginPassword={loginPassword}
          setLoginPassword={setLoginPassword}
          signupRole={signupRole}
          setSignupRole={setSignupRole}
          signupCompanyName={signupCompanyName}
          setSignupCompanyName={setSignupCompanyName}
          handleSignIn={handleSignIn}
          handleSignUp={handleSignUp}
          handleGoogleSignIn={handleGoogleSignIn}
          authLoading={authLoading}
          toast={toast.visible ? toast : { message: "Admin access required.", visible: true }}
          initialMode="signin"
        />
      );
    }
    return (
      <AdminPage
        key={sessionId}
        jobsStatus={jobsLoading ? "loading" : adminJobsStatus}
        usersStatus={adminLoading ? "loading" : adminUsersFailed ? "error" : "ready"}
        applicationsStatus={applicationState.owner === sessionId ? applicationState.status : "loading"}
        onRefresh={() => setAdminRefresh(value => value + 1)}
        onEdited={updated => setJobs(previous => {
          const next = previous.map(job => job.id === updated.id ? updated : job);
          saveJobsCache(next.filter(isPublicJob));
          return next;
        })}
        onView={job => openJobDetail(job, "admin")}
        page={page}
        setPage={navigateToPage}
        user={user}
        onSignOut={handleSignOut}
        toast={toast}
        jobs={jobs}
        users={adminUsers}
        applications={applications}
        onApprove={(id) => handleModerateJob(id, "published")}
        onReject={(id) => handleModerateJob(id, "rejected")}
        onDelete={handleDeleteJob}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  if (page === "login" || page === "signup") {
    return (
      <LoginPage
        setPage={navigateToPage}
        loginEmail={loginEmail}
        setLoginEmail={setLoginEmail}
        loginPassword={loginPassword}
        setLoginPassword={setLoginPassword}
        signupRole={signupRole}
        setSignupRole={setSignupRole}
        signupCompanyName={signupCompanyName}
        setSignupCompanyName={setSignupCompanyName}
        handleSignIn={handleSignIn}
        handleSignUp={handleSignUp}
        handleGoogleSignIn={handleGoogleSignIn}
        authLoading={authLoading}
        toast={toast}
        initialMode={recovering ? "reset" : page === "signup" ? "signup" : "signin"}
      />
    );
  }

  if (page === "addJob") {
    return (
      <AddJobPage
        page={page}
        setPage={navigateToPage}
        onAddJob={handleAddJob}
        showToast={showToast}
        toast={toast}
        user={user}
        onSignOut={handleSignOut}
        isAdmin={isAdmin}
        canPostJobs={canPostJobs}
        onSelectCategory={handleCategorySelect}
      />
    );
  }

  return null;
}
