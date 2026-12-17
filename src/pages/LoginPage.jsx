import PageContainer from "../components/layout/PageContainer";
import { useEffect, useRef, useState } from "react";
import { Logo } from "../components/ui";
import BoardIcon from "../components/ui/BoardIcon";
import { requestPasswordReset, updatePassword } from "../services/authService";
import "../styles/auth.css";

const screens = {
  signin: ["Welcome back", "Sign in to your account.", "Sign in", "Signing in..."],
  signup: ["Create your account", "Discover your next opportunity in AI & robotics.", "Create account", "Creating account..."],
  forgot: ["Reset your password", "Enter your email to receive a password reset link.", "Send reset link", "Sending link..."],
  reset: ["Choose a new password", "Use at least 6 characters.", "Update password", "Updating password..."],
};

export default function LoginPage({
  setPage,
  loginEmail,
  setLoginEmail,
  loginPassword,
  setLoginPassword,
  signupRole,
  setSignupRole,
  signupCompanyName,
  setSignupCompanyName,
  handleSignIn,
  handleSignUp,
  handleGoogleSignIn,
  authLoading,
  toast,
  initialMode = "signin",
}) {
  const [mode, setMode] = useState(initialMode);
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");
  const lock = useRef(false);
  const [heading, subtitle, action, loading] = screens[mode];
  const signup = mode === "signup";
  const reset = mode === "reset";
  const forgot = mode === "forgot";
  const busy = authLoading || Boolean(pending);

  useEffect(() => {
    setMode(initialMode);
    setVisible(false);
    setErrors({});
    setNotice("");
  }, [initialMode]);

  useEffect(() => {
    if (toast.visible) setNotice(toast.message);
  }, [toast.visible, toast.message]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (params.has("error") || new URLSearchParams(window.location.search).has("error")) {
      setNotice("This link is invalid or expired. Please try again.");
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, []);

  const changeMode = (next) => {
    setLoginPassword("");
    setVisible(false);
    setNotice("");
    setErrors({});
    setMode(next);
    if (next !== "forgot") setPage(next === "signin" ? "login" : "signup");
  };

  const submit = async (event, google = false) => {
    event.preventDefault();
    if (lock.current || busy) return;
    setNotice("");
    const invalid = {};
    if (!google) {
      if (!reset && (!loginEmail.trim() || !event.currentTarget.elements.email.validity.valid)) {
        invalid.email = "Enter a valid email address.";
      }
      if (!forgot && loginPassword.length < 6) invalid.password = "Use at least 6 characters.";
      setErrors(invalid);
      if (invalid.email || invalid.password) {
        event.currentTarget.elements[invalid.email ? "email" : "password"].focus();
        return;
      }
    }
    lock.current = true;
    setPending(google ? "google" : "email");
    try {
      if (google) {
        await handleGoogleSignIn();
      } else if (forgot) {
        await requestPasswordReset(loginEmail.trim());
        setNotice("If an account exists, check your email for a reset link.");
      } else if (reset) {
        await updatePassword(loginPassword);
        setLoginPassword("");
        setPage("dashboard", { replace: true });
      } else {
        await (signup ? handleSignUp() : handleSignIn());
      }
    } catch {
      setNotice(reset ? "Could not update your password. Try a different password or request a new link." :
        "Unable to continue. Please try again later.");
    } finally {
      lock.current = false;
      setPending("");
    }
  };

  return (
    <div className="site-shell board auth-page">
      <PageContainer className="auth-main">
        <Logo onClick={() => setPage("home")} />
        <header>
          <h1>{heading}</h1>
          <p>{subtitle}</p>
        </header>
        {!forgot && !reset && (
          <>
            <button className="auth-google" disabled={busy} onClick={event => submit(event, true)}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
              {pending === "google" ? "Connecting..." : "Continue with Google"}
            </button>
            <div className="auth-divider">or continue with email</div>
          </>
        )}
        <form className="ph-no-capture" noValidate onSubmit={submit} aria-busy={busy}>
          {!reset && (
            <div>
              <label htmlFor="auth-email">Email address</label>
              <input id="auth-email" name="email" type="email" autoComplete="username" required
                autoCapitalize="none" spellCheck={false} placeholder="you@example.com"
                value={loginEmail} aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-error" : undefined}
                onChange={event => { setLoginEmail(event.target.value); setErrors({ ...errors, email: "" }); }} />
              {errors.email && <p id="email-error" className="auth-error">{errors.email}</p>}
            </div>
          )}
          {!forgot && (
            <div>
              <label htmlFor="auth-password">{reset ? "New password" : "Password"}</label>
              <div className="auth-password">
                <input id="auth-password" name="password" type={visible ? "text" : "password"}
                  autoCapitalize="none" spellCheck={false}
                  required minLength={6} autoComplete={signup || reset ? "new-password" : "current-password"}
                  value={loginPassword} placeholder={signup || reset ? "At least 6 characters" : "Enter your password"}
                  aria-invalid={!!errors.password} aria-describedby={errors.password ? "password-error" : undefined}
                  onChange={event => { setLoginPassword(event.target.value); setErrors({ ...errors, password: "" }); }} />
                <button type="button" aria-label={visible ? "Hide password" : "Show password"}
                  title={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
                  <BoardIcon name={visible ? "eye-off" : "eye"} size={18} />
                </button>
              </div>
              {errors.password && <p id="password-error" className="auth-error">{errors.password}</p>}
              {mode === "signin" && <button className="auth-forgot" disabled={busy} type="button"
                onClick={() => changeMode("forgot")}>Forgot password?</button>}
            </div>
          )}
          {signup && (
            <>
              <div>
                <label htmlFor="auth-role">Account type</label>
                <select id="auth-role" value={signupRole} onChange={e => setSignupRole(e.target.value)}>
                  <option value="job_seeker">Job seeker</option>
                  <option value="employer">Employer</option>
                </select>
              </div>
              {signupRole === "employer" && (
                <div>
                  <label htmlFor="auth-company">Company name <span>(optional)</span></label>
                  <input id="auth-company" name="company" autoComplete="organization"
                    value={signupCompanyName} onChange={e => setSignupCompanyName(e.target.value)} />
                </div>
              )}
            </>
          )}
          {notice && <p role="status" className="auth-notice">{notice}</p>}
          <button className="board-primary" disabled={busy} type="submit">
            {pending === "email" ? loading : action}
          </button>
        </form>
        <p className="auth-switch">
          {mode === "signin" ? "Don't have an account? " : signup ? "Already have an account? " : ""}
          <button disabled={busy} onClick={() => changeMode(mode === "signin" ? "signup" : "signin")}>
            {mode === "signin" ? "Sign up" : signup ? "Sign in" : "Back to sign in"}
          </button>
        </p>
        <button className="auth-browse" onClick={() => setPage("home")}>
          <BoardIcon name="arrow-left" size={15} /> Continue browsing jobs
        </button>
      </PageContainer>
    </div>
  );
}
