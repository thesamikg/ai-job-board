import { useEffect, useRef, useState } from "react";
import Navbar from "../components/layout/Navbar";
import { Toast } from "../components/ui";
import {
  ALL_SKILLS,
  CATEGORY_OPTIONS,
  DEFAULT_CATEGORY,
  DEFAULT_EXPERIENCE_LEVEL,
  EXPERIENCE_LEVEL_SUGGESTIONS,
  JOB_TYPE_OPTIONS,
} from "../data/jobs";
import { getCompanyInitials } from "../utils/jobHelpers";
import { companyLogoUrl } from "../utils/companyLogos";
import { extractPlainText, sanitizeRichText } from "../utils/richText";

import BoardIcon from "../components/ui/BoardIcon";
import BoardFooter from "../components/layout/BoardFooter";
import PageContainer from "../components/layout/PageContainer";
import "../styles/post-job.css";

const SPONSORED_JOB_CHECKOUT_URL = "https://checkout.dodopayments.com/buy/pdt_0Nd5ugJMgvqp2vu79KUUC?quantity=1";
const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

function validateForm(form) {
  const errors = {};
  const title = form.title.trim();
  const company = form.company.trim();
  const description = extractPlainText(form.description);
  const url = form.apply_url.trim();
  const minRaw = String(form.salary_min ?? "").trim();
  const maxRaw = String(form.salary_max ?? "").trim();
  const min = Number(form.salary_min);
  const max = Number(form.salary_max);

  if (!title) errors.title = "Please enter a job title.";
  const companyLogo = String(form.company_logo || "").trim();
  if ((!companyLogo && !companyLogoUrl(company)) || (companyLogo && !/^data:image\/[a-zA-Z]+;base64,/i.test(companyLogo))) errors.company_logo = "Company logo image is required.";
  if (!company) errors.company = "Please enter a company name.";
  if (title.length > 240) errors.title = "Use 240 characters or fewer.";
  if (company.length > 200) errors.company = "Use 200 characters or fewer.";
  if (form.location.trim().length > 300) errors.location = "Use 300 characters or fewer.";
  if (form.skills.length > 20 || form.skills.some(skill => skill.length > 80)) {
    errors.skills = "Use at most 20 skills, with 80 characters or fewer per skill.";
  }
  if (minRaw || maxRaw) {
    if (!minRaw || !maxRaw) {
      errors.salary = "Please enter both min and max salary, or leave both blank.";
    } else if (isNaN(min) || min < 0 || isNaN(max) || max < 0 || min > max) {
      errors.salary = "Please enter a valid salary range.";
    }
  }
  if (!description) errors.description = "Please add a job description.";
  if (description.length > 30000) errors.description = "Use 30,000 characters or fewer.";
  if (!url) {
    errors.apply_url = "Please add an application URL.";
  } else if (!/^https?:\/\/.+/i.test(url) && !/^[a-z0-9.-]+\.[a-z]{2,}.+/i.test(url)) {
    errors.apply_url = "Please enter a valid application URL.";
  }

  if (url.length + (url.startsWith("http") ? 0 : 8) > 2048) {
    errors.apply_url = "Use a URL of 2,048 characters or fewer, including the protocol.";
  }
  return errors;
}

function RichTextEditor({ value, onChange, placeholder, inputRef, hasError }) {
  const editorRef = useRef(null);
  const selectionRef = useRef(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.innerHTML !== value) {
      editor.innerHTML = value || "";
    }
    if (inputRef && typeof inputRef === "object") {
      inputRef.current = editor;
    }
  }, [inputRef, value]);

  const syncValue = () => {
    const editor = editorRef.current;
    if (!editor) return;
    onChange(editor.innerHTML);
  };

  const saveSelection = () => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    selectionRef.current = selection.getRangeAt(0);
  };

  const restoreSelection = () => {
    const selection = window.getSelection();
    if (!selection || !selectionRef.current) return;
    selection.removeAllRanges();
    selection.addRange(selectionRef.current);
  };

  const runCommand = (command, commandValue = null) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    restoreSelection();
    document.execCommand(command, false, commandValue);
    saveSelection();
    syncValue();
  };

  const addLink = () => {
    const url = window.prompt("Enter a URL", "https://");
    if (!url) return;
    runCommand("createLink", url);
  };

  const tools = [
    ["bold", "Bold", "bold"],
    ["italic", "Italic", "italic"],
    ["pilcrow", "Paragraph", "formatBlock", "<p>"],
    ["heading-2", "Heading", "formatBlock", "<h2>"],
    ["heading-3", "Subheading", "formatBlock", "<h3>"],
    ["list", "Bullet list", "insertUnorderedList"],
    ["list-ordered", "Numbered list", "insertOrderedList"],
    ["link", "Insert link", "createLink"],
  ];

  return (
    <div className="post-editor" data-error={hasError}>
      <div className="post-tools" role="group" aria-label="Text formatting">
        {tools.map(([icon, label, command, argument]) => (
          <button type="button" key={icon} title={label} aria-label={label}
            onMouseDown={event => event.preventDefault()}
            onClick={() => command === "createLink" ? addLink() : runCommand(command, argument)}>
            <BoardIcon name={icon} size={16} />
          </button>
        ))}
      </div>
      <div
        ref={editorRef}
        className="rich-editor-surface"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-labelledby="description-label"
        aria-multiline="true"
        aria-required="true"
        aria-invalid={hasError}
        aria-describedby={hasError ? "description-error" : undefined}
        onInput={syncValue}
        onBlur={() => { saveSelection(); syncValue(); }}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        data-placeholder={placeholder}
      />
    </div>
  );
}

function FieldError({ name, message }) {
  return message ? <p className="post-error" id={name + "-error"}>{message}</p> : null;
}

export default function AddJobPage({ page, setPage, onAddJob, showToast, toast, user, onSignOut, isAdmin, canPostJobs, onSelectCategory }) {
  const [form, setForm] = useState({
    title: "",
    company: "",
    company_logo: "",
    company_logo_name: "",
    location: "",
    salary_min: "",
    salary_max: "",
    currency: "USD",
    job_type: "Full-time",
    experience_level: DEFAULT_EXPERIENCE_LEVEL,
    remote: false,
    hybrid: false,
    skills: [],
    description: "",
    apply_url: "",
    category: DEFAULT_CATEGORY,
  });
  const [skillInput, setSkillInput] = useState("");
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const submissionLock = useRef(false);
  const fieldRefs = {
    title: useRef(null),
    company: useRef(null),
    company_logo: useRef(null),
    location: useRef(null),
    skills: useRef(null),
    salary_min: useRef(null),
    description: useRef(null),
    apply_url: useRef(null),
  };

  const defaultLogo = companyLogoUrl(form.company);
  const logoPreview = form.company_logo || defaultLogo;

  const focusField = (name) => {
    const ref = fieldRefs[name];
    if (!ref?.current) return;
    ref.current.scrollIntoView({ behavior: "smooth", block: "center" });
    ref.current.focus();
  };

  const update = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSubmitError("");
    setErrors((prev) => {
      if (!prev[key] && !(key === "company" && prev.company_logo) && !(key === "salary_min" && prev.salary) && !(key === "salary_max" && prev.salary)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      if (key === "company" && companyLogoUrl(value)) delete next.company_logo;
      if (key === "salary_min" || key === "salary_max") delete next.salary;
      return next;
    });
  };

  const updateWorkMode = (mode) => {
    setForm(prev => ({ ...prev, remote: mode === "Remote", hybrid: mode === "Hybrid" }));
    setSubmitError("");
  };

  const addSkill = () => {
    const s = skillInput.trim();
    if (s && !form.skills.includes(s)) update("skills", [...form.skills, s]);
    setSkillInput("");
  };

  const removeSkill = (s) => update("skills", form.skills.filter(x => x !== s));

  const handleCompanyLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      update("company_logo", "");
      update("company_logo_name", "");
      return;
    }
    if (!String(file.type || "").startsWith("image/")) {
      update("company_logo", "");
      update("company_logo_name", "");
      e.target.value = "";
      setErrors((prev) => ({ ...prev, company_logo: "Please upload an image file." }));
      setSubmitError("Please upload an image file for the company logo.");
      showToast("Please upload an image file for the company logo.");
      return;
    }
    if (file.size > MAX_LOGO_SIZE_BYTES) {
      update("company_logo", "");
      update("company_logo_name", "");
      e.target.value = "";
      setErrors((prev) => ({ ...prev, company_logo: "Image must be 2MB or smaller." }));
      setSubmitError("Company logo image must be 2MB or smaller.");
      showToast("Company logo image must be 2MB or smaller.");
      return;
    }
    try {
      setIsReading(true);
      const dataUrl = await readFileAsDataUrl(file);
      update("company_logo", dataUrl);
      update("company_logo_name", file.name);
    } catch (err) {
      setErrors((prev) => ({ ...prev, company_logo: "Could not read selected image." }));
      setSubmitError("Could not read selected image.");
      showToast(err?.message || "Could not read selected image.");
    } finally {
      setIsReading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submissionLock.current || isReading) return;
    const urlCandidate = form.apply_url.trim();
    const minRaw = String(form.salary_min ?? "").trim();
    const maxRaw = String(form.salary_max ?? "").trim();
    const min = minRaw ? Number(form.salary_min) : null;
    const max = maxRaw ? Number(form.salary_max) : null;
    const nextErrors = validateForm(form);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setSubmitError("Fix the highlighted fields and try again.");
      showToast("Please complete the required fields.");
      if (nextErrors.company) focusField("company");
      else if (nextErrors.title) focusField("title");
      else if (nextErrors.company_logo) focusField("company_logo");
      else if (nextErrors.location) focusField("location");
      else if (nextErrors.skills) focusField("skills");
      else if (nextErrors.salary) focusField("salary_min");
      else if (nextErrors.description) focusField("description");
      else if (nextErrors.apply_url) focusField("apply_url");
      return;
    }

    try {
      submissionLock.current = true;
      setIsSubmitting(true);
      setSubmitError("");
      const description = sanitizeRichText(form.description);
      const location = form.location.trim() || (form.remote ? "Remote" : form.hybrid ? "Hybrid" : "On-site");
      const job = {
        id: Date.now(),
        title: form.title.trim(),
        company: form.company.trim(),
        companyLogo: logoPreview || getCompanyInitials(form.company),
        location,
        salary_min: min,
        salary_max: max,
        currency: form.currency,
        job_type: form.job_type,
        experience_level: form.experience_level.trim() || DEFAULT_EXPERIENCE_LEVEL,
        remote: form.remote,
        hybrid: form.hybrid,
        skills: form.skills.length ? form.skills : ["Python", "AI"],
        description,
        apply_url: urlCandidate.startsWith("http") ? urlCandidate : `https://${urlCandidate}`,
        category: form.category,
        posted_at: new Date(),
        featured: false,
        status: "pending_review",
      };

      const result = await onAddJob(job);
      if (result?.ok === false) {
        const message = result?.error ? String(result.error) : "Could not post job. Please try again.";
        showToast(message);
        setSubmitError(message);
        return;
      }
      showToast("Job submitted successfully. It will appear after review.");
      setPage("jobs");
    } catch (err) {
      const message = err?.message || "Could not post job. Please try again.";
      setSubmitError(message);
      showToast(message);
    } finally {
      submissionLock.current = false;
      setIsSubmitting(false);
    }
  };

  const bind = (name, errorKey = name) => ({
    id: name,
    ref: fieldRefs[name],
    value: form[name],
    onChange: event => update(name, event.target.value),
    "aria-invalid": Boolean(errors[errorKey]),
    "aria-describedby": errors[errorKey] ? errorKey + "-error" : undefined,
  });

  return (
    <div className="site-shell board">
      <Navbar page={page} setPage={setPage} user={user} onSignOut={onSignOut} isAdmin={isAdmin} canPostJobs={canPostJobs} onSelectCategory={onSelectCategory} />
      <PageContainer className="post-main">
        <header className="board-heading">
          <div className="post-heading">
            <h1>Post a job</h1>
            <span className="board-tag">Free listing</span>
          </div>
          <p>Find the right talent in AI and robotics.</p>
        </header>
        <form className="post-form" noValidate onSubmit={handleSubmit} aria-busy={isSubmitting}>
          <section>
            <div className="post-heading">
              <h2>Company information</h2>
              <small>* Required</small>
            </div>
            <div>
              <label htmlFor="company">Company name *</label>
              <input {...bind("company")} placeholder="Company name" autoComplete="organization" required />
              <FieldError name="company" message={errors.company} />
            </div>
            <div>
              <label htmlFor="company_logo">Company logo *</label>
              <div className="post-upload">
                <span className="row-logo">
                  {logoPreview ? <img src={logoPreview} alt="Company logo preview" /> : <BoardIcon name="image" size={20} />}
                </span>
                <label className="post-outline">
                  <BoardIcon name="upload" size={15} />
                  {isReading ? "Reading..." : logoPreview ? "Change logo" : "Upload logo"}
                  <input id="company_logo" ref={fieldRefs.company_logo} type="file" required={!defaultLogo} accept="image/*"
                    disabled={isReading || isSubmitting} onChange={handleCompanyLogoUpload}
                    aria-invalid={Boolean(errors.company_logo)}
                    aria-describedby={errors.company_logo ? "company_logo-error" : "logo-help"} />
                </label>
                {form.company_logo && <button type="button" aria-label="Remove logo" title="Remove logo"
                  onClick={() => {
                    fieldRefs.company_logo.current.value = "";
                    update("company_logo", "");
                    update("company_logo_name", "");
                  }}><BoardIcon name="x" /></button>}
                <small id="logo-help">{form.company_logo_name || (defaultLogo ? "Using the company logo" : "JPG, PNG or WebP · Max 2 MB")}</small>
              </div>
              <FieldError name="company_logo" message={errors.company_logo} />
            </div>
          </section>

          <section>
            <h2>Job information</h2>
            <div>
              <label htmlFor="title">Job title *</label>
              <input {...bind("title")} placeholder="e.g. Robotics engineer" required />
              <FieldError name="title" message={errors.title} />
            </div>
            <div className="post-pair">
              <div>
                <label htmlFor="category">Category</label>
                <select {...bind("category")}>
                  {CATEGORY_OPTIONS.map(({ name }) => <option key={name}>{name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="job_type">Employment type</label>
                <select {...bind("job_type")}>
                  {JOB_TYPE_OPTIONS.map(type => <option key={type}>{type}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="experience_level">Experience level</label>
                <input {...bind("experience_level")} list="experience-level-suggestions" placeholder="e.g. 5+ years" />
                <datalist id="experience-level-suggestions">
                  {EXPERIENCE_LEVEL_SUGGESTIONS.map(level => <option key={level} value={level} />)}
                </datalist>
              </div>
              <div>
                <label htmlFor="location">Location</label>
                <input {...bind("location")} placeholder="City, country or region" />
                <FieldError name="location" message={errors.location} />
              </div>
            </div>
            <fieldset>
              <legend>Work mode</legend>
              <div className="post-modes">
                {["On-site", "Hybrid", "Remote"].map(mode => (
                  <label key={mode}>
                    <input type="radio" name="work-mode" value={mode}
                      checked={mode === (form.remote ? "Remote" : form.hybrid ? "Hybrid" : "On-site")}
                      onChange={() => updateWorkMode(mode)} />
                    <span>{mode}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="skill">Skills</label>
              <div className="post-skill-input">
                <input id="skill" ref={fieldRefs.skills} value={skillInput} placeholder="Add a skill" list="post-skills"
                  aria-invalid={Boolean(errors.skills)} aria-describedby={errors.skills ? "skills-error" : undefined}
                  onChange={e => setSkillInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addSkill(); }
                  }} />
                <datalist id="post-skills">
                  {ALL_SKILLS.map(skill => <option key={skill} value={skill} />)}
                </datalist>
                <button type="button" className="post-outline" disabled={!skillInput.trim()} onClick={addSkill}>
                  <BoardIcon name="plus" size={16} /> Add
                </button>
              </div>
              <FieldError name="skills" message={errors.skills} />
              <div className="post-skills">
                {Array.from(new Set([...ALL_SKILLS.slice(0, 6), ...form.skills])).map(skill => {
                  const selected = form.skills.includes(skill);
                  return (
                    <button key={skill} type="button" aria-pressed={selected}
                      onClick={() => selected ? removeSkill(skill) : update("skills", [...form.skills, skill])}>
                      {skill} <BoardIcon name={selected ? "x" : "plus"} size={13} />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section>
            <div className="post-heading"><h2>Compensation</h2><small>Optional</small></div>
            <div>
              <div className="post-pair post-pay">
                <div>
                  <label htmlFor="salary_min">Minimum salary</label>
                  <input type="number" {...bind("salary_min", "salary")} placeholder="80000" min={0} />
                </div>
                <div>
                  <label htmlFor="salary_max">Maximum salary</label>
                  <input type="number" {...bind("salary_max", "salary")} placeholder="150000" min={0} />
                </div>
                <div>
                  <label htmlFor="currency">Currency</label>
                  <select {...bind("currency")}>
                    {["USD", "EUR", "GBP", "INR"].map(currency => <option key={currency}>{currency}</option>)}
                  </select>
                </div>
              </div>
              <FieldError name="salary" message={errors.salary} />
            </div>
          </section>

          <section>
            <h2 id="description-label">Job description *</h2>
            <div>
              <RichTextEditor inputRef={fieldRefs.description} value={form.description}
                onChange={value => update("description", value)}
                placeholder="Describe the role, responsibilities and qualifications."
                hasError={Boolean(errors.description)} />
              <FieldError name="description" message={errors.description} />
            </div>
          </section>

          <section>
            <h2>Application details</h2>
            <div>
              <label htmlFor="apply_url">Application URL *</label>
              <input {...bind("apply_url")} inputMode="url" placeholder="https://company.com/careers" required />
              <FieldError name="apply_url" message={errors.apply_url} />
            </div>
          </section>

          {submitError && <p role="alert" className="post-error">{submitError}</p>}
          <button className="board-primary" type="submit" disabled={isSubmitting || isReading}>
            {isSubmitting ? "Submitting..." : "Submit job listing"}
          </button>
          <button className="post-cancel" type="button" disabled={isSubmitting}
            onClick={() => { window.location.href = SPONSORED_JOB_CHECKOUT_URL; }}>
            Post a sponsored job
          </button>
          <button className="post-cancel" type="button" disabled={isSubmitting} onClick={() => setPage("jobs")}>Cancel</button>
        </form>
      </PageContainer>
      <BoardFooter setPage={setPage} />
      <Toast message={toast.message} visible={toast.visible} />
    </div>
  );
}
