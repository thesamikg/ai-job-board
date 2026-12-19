import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { Metrics } from "../components/layout/Workspace";
import BoardIcon from "../components/ui/BoardIcon";

const providers = { greenhouse: "Greenhouse", ashby: "Ashby", lever: "Lever" };
const empty = { company: "", provider: "greenhouse", board_id: "", logo: "", career_url: "", enabled: false };
const date = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

async function request(body) {
  const session = (await supabase?.auth.getSession())?.data.session;
  if (!session) throw new Error("Sign in as an administrator.");
  const response = await fetch("/api/job-sources", {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "Job sources unavailable.");
  return data;
}

function Table({ label, headers, rows }) {
  return (
    <div className="board-list">
      <table className="admin-table" aria-label={label}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, ...values]) => (
            <tr key={key}>
              {values.map((value, i) => (
                <td key={headers[i]} data-label={headers[i]}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function JobSources() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useState(0);
  const [version, setVersion] = useState(0);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    let live = true,
      timer;
    request()
      .then((result) => {
        if (!live) return;
        setData(result);
        if (result.running || Date.now() < watch) timer = setTimeout(refresh, 5000);
        else if (!watch) {
          const next = Math.min(Date.parse(result.resetsAt), Date.parse(result.nextSync) + 15000);
          if (Number.isFinite(next)) timer = setTimeout(refresh, Math.max(5000, next - Date.now() + 1000));
        } else {
          setWatch(0);
          setNotice("Check recent syncs for results.");
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [version, watch]);
  async function act(action, source) {
    if (
      action === "remove" &&
      !window.confirm("Remove " + source.company + "? Imported jobs and history will be kept.")
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(
        action === "limit"
          ? { action, dailyLimit: source }
          : { action, key: source?.key, source: action === "save" ? source : undefined },
      );
      if (action === "sync") {
        setWatch(Date.now() + 15000);
        setNotice("Sync queued. Results will refresh here.");
      } else if (action === "limit") {
        setData((current) => ({ ...current, dailyLimit: source }));
        setNotice("Daily import limit saved.");
      } else {
        setDraft(null);
        setNotice(action === "save" ? "Source saved." : "Source removed.");
      }
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const remaining = data && Math.max(0, data.dailyLimit - data.imported);
  const sources = data?.sources || [];
  const active = sources.filter((s) => s.enabled).length;
  const running = busy || data?.running;
  const last = sources
    .map((s) => s.last_success_at)
    .filter(Boolean)
    .sort()
    .at(-1);
  const runs = data?.runs.filter((r) => !errorsOnly || r.status === "failed") || [];
  const field = (name, label, type = "text") => (
    <label>
      {label}
      <input
        required={name !== "logo"}
        type={type}
        value={draft[name] || ""}
        onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
        disabled={busy || (name === "board_id" && !!draft.last_success_at)}
      />
    </label>
  );
  return (
    <div className="source-panel">
      {data && (
        <Metrics
          items={[
            { label: "Active sources", count: active, icon: "circle-check" },
            { label: "Today's imports", count: data.imported + " / " + data.dailyLimit, icon: "file-text" },
            { label: "Pending review", count: data.pending, icon: "clock" },
            { label: "Last successful sync", count: date(last), icon: "calendar-days" },
          ]}
        />
      )}
      {data && (
        <div className="daily-imports">
          <div>
            <strong>
              {remaining} remaining{remaining === 0 && " · Daily limit reached"}
            </strong>
            <p>
              Resets at midnight IST · Next scheduled sync{" "}
              {new Date(data.nextSync).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              })}{" "}
              IST
            </p>
          </div>
          <form
            className="moderation-actions"
            onSubmit={(event) => {
              event.preventDefault();
              act("limit", event.currentTarget.elements.dailyLimit.valueAsNumber);
            }}
          >
            <label>
              Daily limit{" "}
              <input
                key={data.dailyLimit}
                name="dailyLimit"
                type="number"
                required
                min="0"
                max="2147483647"
                step="1"
                defaultValue={data.dailyLimit}
                disabled={busy}
              />
            </label>
            <button disabled={busy} className="board-primary">
              Save limit
            </button>
          </form>
        </div>
      )}
      <div className="moderation-actions">
        <button
          className="board-primary"
          disabled={busy}
          onClick={() => {
            setDraft(empty);
            setError("");
            setNotice("");
          }}
        >
          Add source
        </button>
        <button disabled={running || !active || Date.now() < watch} onClick={() => act("sync")}>
          {data?.running ? "Syncing…" : "Sync all sources"}
        </button>
        <button
          onClick={() => {
            setError("");
            refresh();
          }}
        >
          Refresh
        </button>
      </div>
      {draft && (
        <form
          className="source-form"
          onSubmit={(e) => {
            e.preventDefault();
            act("save", draft);
          }}
        >
          <h2>{draft.key ? "Edit source" : "Add source"}</h2>
          {field("company", "Company")}
          <label>
            Provider
            <select
              value={draft.provider}
              disabled={busy || !!draft.last_success_at}
              onChange={(e) => setDraft({ ...draft, provider: e.target.value })}
            >
              {Object.entries(providers).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {field("board_id", "Board identifier")}
          {field("career_url", "Careers page", "url")}
          {field("logo", "Logo URL (optional)", "url")}
          <label>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            />{" "}
            Enable daily sync
          </label>
          <div className="moderation-actions">
            <button className="board-primary" disabled={busy}>
              {busy ? "Saving…" : "Save source"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(null);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p role="status">{busy ? "Working…" : !data ? "Loading sources…" : notice}</p>
      )}
      {data &&
        (!sources.length ? (
          <p className="admin-state">No company sources yet.</p>
        ) : (
          <Table
            label="Company sources"
            headers={[
              "Company",
              "Provider",
              "Board identifier",
              "Status",
              "Last synced",
              "Imported",
              "Actions",
            ]}
            rows={sources.map((s) => [
              s.key,
              <a href={s.career_url} target="_blank" rel="noreferrer">
                {s.company} <BoardIcon name="external-link" size={12} />
              </a>,
              providers[s.provider],
              s.board_id,
              <div>
                {s.enabled ? "Enabled" : "Disabled"}
                <br />
                {s.status || "Never synced"}
                {s.error_message && (
                  <details>
                    <summary>View error</summary>
                    {s.error_message}
                  </details>
                )}
              </div>,
              date(s.last_success_at),
              s.imported,
              <div className="moderation-actions">
                <button
                  disabled={busy}
                  onClick={() => {
                    setDraft(s);
                    setError("");
                    document.getElementById("sources-panel").scrollIntoView();
                  }}
                >
                  Edit
                </button>
                <button disabled={busy} onClick={() => act("save", { ...s, enabled: !s.enabled })}>
                  {s.enabled ? "Disable" : "Enable"}
                </button>
                <button disabled={running || !s.enabled || Date.now() < watch} onClick={() => act("sync", s)}>
                  Sync
                </button>
                <button className="admin-delete" disabled={busy} onClick={() => act("remove", s)}>
                  Remove
                </button>
              </div>,
            ])}
          />
        ))}
      <div className="moderation-actions">
        <h2>Recent syncs</h2>
        <button onClick={() => setErrorsOnly(!errorsOnly)}>
          {errorsOnly ? "Show all" : "View sync errors"}
        </button>
      </div>
      {data &&
        (runs.length ? (
          <Table
            label="Recent syncs"
            headers={[
              "Source",
              "Started",
              "Completed",
              "Fetched",
              "Imported",
              "Updated",
              "Duplicates",
              "Filtered",
              "Missing",
              "Result",
            ]}
            rows={runs.map((r) => [
              r.id,
              sources.find((s) => s.key === r.source_name)?.company || r.source_name,
              date(r.started_at),
              date(r.completed_at),
              r.fetched_count,
              r.inserted_count,
              r.updated_count,
              r.metadata?.duplicates ?? "—",
              r.metadata?.filtered ?? "—",
              r.expiring_count,
              r.error_message || r.status,
            ])}
          />
        ) : (
          <p className="admin-state">{errorsOnly ? "No recent errors." : "No syncs yet."}</p>
        ))}
    </div>
  );
}
