/**
 * WorkspaceAdminRoutes.tsx — App Admin Center → Personal Workspace Management.
 * Every page reads real data from /admin/personal-workspace (RbacGuard +
 * personal_workspace.* permissions on the server). Administrators see
 * configuration, counts and job metadata — never users' notes, contacts or
 * email content. Major changes show their impact and need a reason.
 */

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";

import { AdminPageHeader } from "../../admin/components/AdminPageHeader";
import { PERMISSIONS } from "../../admin/permissions/permission.constants";
import { PermissionRouteGuard } from "../../admin/routes/PermissionRouteGuard";
import { Confirm, EmailPreview, Field, Modal } from "../wsParts";
import { fmtWhen, wsAdminApi, wsError, type Lean, type ListItem } from "../wsApi";
import "../workspace.scss";

const P = PERMISSIONS;
const errText = (e: unknown) => wsError(e).message;

const TABS: [string, string][] = [
  ["", "Overview"],
  ["policies", "Availability & Policies"],
  ["features", "Features & Visibility"],
  ["plans", "Plan Entitlements & Limits"],
  ["users", "User Access"],
  ["emails", "Email Operations"],
  ["reminders", "Reminder Operations"],
  ["templates", "System Templates"],
  ["lists", "Selection Lists"],
  ["audit", "Audit Log"],
];

const LABEL: Record<string, string> = {
  public: "Available to everyone",
  admins: "Administrators only",
  selected: "Selected users only",
  maintenance: "Maintenance (read-only)",
  disabled: "Disabled",
  free: "Free for everyone",
  subscription_entry: "Subscription required to enter",
  subscription_save: "Free to try, subscription required to save",
  limited_free: "Limited free activities, then subscription",
  trial: "Free trial, then subscription",
  read_only: "Read-only",
  hidden: "Hidden",
  locked: "Shown as locked",
  subscription: "Shown with subscription offer",
  preview: "Preview only",
  save_restricted: "Can use, cannot save",
  unavailable: "Shown as unavailable",
  continue: "Keep sending scheduled emails",
  pause: "Pause scheduled emails and reminders",
  cancel: "Cancel scheduled emails and reminders",
};
const lbl = (k: string) => LABEL[k] ?? k.replace(/_/g, " ");

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="wsx wsx-admin" style={{ minHeight: 0, display: "block", background: "transparent" }}>
      <AdminPageHeader title="Personal Workspace Management" description="Availability, access policies, plan entitlements, limits and job health for the Personal Workspace. User content is private and never shown here." />
      <nav className="wsx-tabs" aria-label="Personal Workspace Management">
        {TABS.map(([k, v]) => (
          <NavLink key={k} end={k === ""} to={`/admin/personal-workspace${k ? `/${k}` : ""}`} className={({ isActive }) => (isActive ? "is-on" : "")}>
            {v}
          </NavLink>
        ))}
      </nav>
      {children}
    </div>
  );
}

const g = (perms: string[], el: ReactNode) => <PermissionRouteGuard requireAny={perms as never}>{el}</PermissionRouteGuard>;

export default function WorkspaceAdminRoutes(): React.JSX.Element {
  return (
    <Shell>
      <Routes>
        <Route index element={<OverviewTab />} />
        <Route path="policies" element={g([P.WORKSPACE_AVAILABILITY, P.WORKSPACE_POLICIES], <PoliciesTab />)} />
        <Route path="features" element={g([P.WORKSPACE_FEATURES], <FeaturesTab />)} />
        <Route path="plans" element={g([P.WORKSPACE_ENTITLEMENTS, P.WORKSPACE_LIMITS], <PlansTab />)} />
        <Route path="users" element={g([P.WORKSPACE_USERS], <UsersTab />)} />
        <Route path="emails" element={g([P.WORKSPACE_EMAIL_OPS], <EmailsTab />)} />
        <Route path="reminders" element={g([P.WORKSPACE_REMINDERS], <RemindersTab />)} />
        <Route path="templates" element={g([P.WORKSPACE_TEMPLATES], <TemplatesTab />)} />
        <Route path="lists" element={g([P.WORKSPACE_SELECTIONS], <ListsTab />)} />
        <Route path="audit" element={g([P.WORKSPACE_AUDIT], <AuditTab />)} />
        <Route path="*" element={<Navigate to="/admin/personal-workspace" replace />} />
      </Routes>
    </Shell>
  );
}

/* ---------------------------------------------------------------- helpers */

function Box({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="wsx-sec">
      <header className="wsx-sec__head">
        <h2 style={{ fontSize: 17 }}>{title}</h2>
        {extra && <div className="wsx-sec__extra">{extra}</div>}
      </header>
      <div className="wsx-sec__body">{children}</div>
    </section>
  );
}

function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    fn()
      .then(setData)
      .catch((e) => setError(errText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(load, [load]);
  return { data, error, load, setError };
}

const Stat = ({ n, label }: { n: number | string; label: string }) => (
  <div className="wsx-stat">
    <strong>{n}</strong>
    <span>{label}</span>
  </div>
);

/** Saves a config patch: shows the impact first when the server asks for confirmation. */
function useConfigSave(onSaved: () => void) {
  const [pending, setPending] = useState<{ patch: Lean; impact: Lean } | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const save = async (patch: Lean, reason = "") => {
    try {
      const r = await wsAdminApi.updateConfig({ ...patch, reason, confirm: Boolean(reason) });
      if (r.needsConfirmation) setPending({ patch, impact: r.impact });
      else {
        setPending(null);
        setMsg({ tone: "ok", text: "Saved. The change applies immediately." });
        onSaved();
      }
    } catch (e) {
      setMsg({ tone: "error", text: errText(e) });
    }
  };
  const dialog = pending && (
    <Confirm
      title="Confirm this change"
      reason
      confirm="Apply change"
      onClose={() => setPending(null)}
      text={
        <>
          <p style={{ marginTop: 0 }}>This change affects workspace users:</p>
          <ul>
            {(pending.impact.notes as string[]).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p>Existing records are never deleted. The change is recorded in the audit log with your reason.</p>
        </>
      }
      onYes={(reason) => save(pending.patch, reason)}
    />
  );
  const banner = msg && <div className={`wsx-toast wsx-toast--${msg.tone}`} style={{ marginBottom: 10 }}>{msg.text}</div>;
  return { save, dialog, banner };
}

/* ---------------------------------------------------------------- overview */

function OverviewTab() {
  const { data: d, error } = useLoad(() => wsAdminApi.overview());
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  return (
    <>
      <div className={`wsx-toast wsx-toast--${d.status.availability === "public" ? "ok" : "info"}`} style={{ marginBottom: 12 }}>
        <span>
          <b>{lbl(d.status.availability)}</b> · Access policy: {lbl(d.status.mode)}
          {d.status.emailPaused && " · Email delivery paused"}
          {d.status.remindersPaused && " · Reminders paused"}
        </span>
      </div>
      <div className="wsx-stats">
        <Stat n={d.users.total} label="Workspace users" />
        <Stat n={d.users.active30d} label="Active in last 30 days" />
        <Stat n={d.users.eligibleSubscriptions} label="With an eligible plan" />
        <Stat n={d.users.restricted} label="Restricted accounts" />
      </div>
      <div className="wsx-stats">
        <Stat n={d.records.meetings} label="Meeting records" />
        <Stat n={d.records.contacts} label="Contacts" />
        <Stat n={d.records.notes} label="Notes" />
        <Stat n={d.records.tasks} label="Tasks" />
      </div>
      <div className="wsx-cols">
        <Box title="Emails">
          <dl className="wsx-kv">
            {Object.entries(d.emails as Record<string, number>).map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt style={{ textTransform: "capitalize" }}>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Box>
        <Box title="Background Jobs">
          <dl className="wsx-kv">
            <dt>Worker</dt>
            <dd>{d.jobs.worker.running ? "Running" : "Not running on this instance"}</dd>
            <dt>Last run</dt>
            <dd>{fmtWhen(d.jobs.worker.lastRunAt) || "—"}</dd>
            <dt>Email provider</dt>
            <dd>{d.jobs.worker.mailConfigured ? "Configured" : "Not configured — emails cannot be sent"}</dd>
            <dt>Pending emails</dt>
            <dd>{d.jobs.pendingEmails}</dd>
            <dt>Reminders next hour</dt>
            <dd>{d.jobs.remindersNextHour}</dd>
            <dt>Active reminders</dt>
            <dd>{d.reminders.active}</dd>
            {d.jobs.worker.lastError && (
              <>
                <dt>Last error</dt>
                <dd>{d.jobs.worker.lastError}</dd>
              </>
            )}
          </dl>
        </Box>
        <Box title="Feature Usage (all time)">
          {Object.keys(d.featureUsage).length ? (
            <dl className="wsx-kv">
              {Object.entries(d.featureUsage as Record<string, number>).map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt style={{ textTransform: "capitalize" }}>{k.replace(/_/g, " ")}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p style={{ margin: 0 }}>No usage recorded yet.</p>
          )}
        </Box>
        <Box title="Storage">
          <p style={{ margin: 0 }}>{d.storage.note}</p>
        </Box>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- policies */

function toLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function PoliciesTab() {
  const { data, error, load } = useLoad(() => wsAdminApi.config());
  const [v, setV] = useState<Lean | null>(null);
  useEffect(() => setV(data), [data]);
  const { save, dialog, banner } = useConfigSave(load);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!v) return <div className="wsx-loading">Loading…</div>;
  const iso = (s: string) => (s ? new Date(s).toISOString() : null);
  return (
    <>
      {banner}
      <div className="wsx-cols">
        <Box title="Availability">
          <Field label="Who can use the Personal Workspace">
            <select className="wsx-select" value={v.availability} onChange={(e) => setV({ ...v, availability: e.target.value })}>
              {v.catalog.availability.map((k: string) => (
                <option key={k} value={k}>
                  {lbl(k)}
                </option>
              ))}
            </select>
          </Field>
          <div className="wsx-grid wsx-grid--2" style={{ marginTop: 8 }}>
            <Field label="Activate at (optional)">
              <input className="wsx-input" type="datetime-local" value={toLocal(v.activateAt)} onChange={(e) => setV({ ...v, activateAt: iso(e.target.value) })} />
            </Field>
            <span />
            <Field label="Temporary restriction from">
              <input className="wsx-input" type="datetime-local" value={toLocal(v.restrictFrom)} onChange={(e) => setV({ ...v, restrictFrom: iso(e.target.value) })} />
            </Field>
            <Field label="Until">
              <input className="wsx-input" type="datetime-local" value={toLocal(v.restrictUntil)} onChange={(e) => setV({ ...v, restrictUntil: iso(e.target.value) })} />
            </Field>
          </div>
          <Field label="Message shown to users during maintenance">
            <input className="wsx-input" value={v.maintenanceMessage} onChange={(e) => setV({ ...v, maintenanceMessage: e.target.value })} />
          </Field>
          <button type="button" className="wsx-btn wsx-btn--primary" style={{ marginTop: 10 }} onClick={() => void save({ availability: v.availability, activateAt: v.activateAt, restrictFrom: v.restrictFrom, restrictUntil: v.restrictUntil, maintenanceMessage: v.maintenanceMessage })}>
            Save availability
          </button>
        </Box>
        <Box title="Access Policy">
          <Field label="Policy">
            <select className="wsx-select" value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}>
              {v.catalog.modes.map((k: string) => (
                <option key={k} value={k}>
                  {lbl(k)}
                </option>
              ))}
            </select>
          </Field>
          <div className="wsx-grid wsx-grid--2" style={{ marginTop: 8 }}>
            <Field label="Trial length (days)">
              <input className="wsx-input" type="number" min={1} max={365} value={v.trialDays} onChange={(e) => setV({ ...v, trialDays: Number(e.target.value) })} />
            </Field>
            <Field label="Free activities">
              <input className="wsx-input" type="number" min={0} value={v.freeActivities} onChange={(e) => setV({ ...v, freeActivities: Number(e.target.value) })} />
            </Field>
          </div>
          <Field label="When a subscription ends">
            <select className="wsx-select" value={v.expiredPolicy} onChange={(e) => setV({ ...v, expiredPolicy: e.target.value })}>
              {["continue", "pause", "cancel"].map((k) => (
                <option key={k} value={k}>
                  {lbl(k)}
                </option>
              ))}
            </select>
          </Field>
          <p style={{ color: "#55627f", fontSize: 13 }}>Subscriptions, prices and checkout come from the existing Fockis subscription system. Records are never deleted when access changes.</p>
          <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save({ mode: v.mode, trialDays: v.trialDays, freeActivities: v.freeActivities, expiredPolicy: v.expiredPolicy })}>
            Save policy
          </button>
        </Box>
      </div>
      {dialog}
    </>
  );
}

/* ---------------------------------------------------------------- features */

function FeaturesTab() {
  const { data, error, load } = useLoad(() => wsAdminApi.config());
  const [f, setF] = useState<Record<string, Lean> | null>(null);
  useEffect(() => setF(data ? data.features : null), [data]);
  const { save, dialog, banner } = useConfigSave(load);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!f || !data) return <div className="wsx-loading">Loading…</div>;
  return (
    <>
      {banner}
      <Box title="Features" extra={<button type="button" className="wsx-btn wsx-btn--primary wsx-btn--sm" onClick={() => void save({ features: Object.fromEntries(Object.entries(f).map(([k, x]) => [k, { enabled: x.enabled, visibility: x.visibility }])) })}>Save features</button>}>
        <div className="wsx-tablewrap">
          <table className="wsx-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>On</th>
                <th>When a user cannot use it</th>
                <th>Needs</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(f).map(([k, x]) => (
                <tr key={k}>
                  <td>
                    <b>{x.label}</b>
                  </td>
                  <td>
                    <input type="checkbox" aria-label={`${x.label} enabled`} checked={x.enabled} onChange={(e) => setF({ ...f, [k]: { ...x, enabled: e.target.checked } })} />
                  </td>
                  <td>
                    <select className="wsx-select" aria-label={`${x.label} visibility`} value={x.visibility} onChange={(e) => setF({ ...f, [k]: { ...x, visibility: e.target.value } })}>
                      {data.catalog.visibility.map((vv: string) => (
                        <option key={vv} value={vv}>
                          {lbl(vv)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{(x.depends as string[]).map((dk) => f[dk]?.label ?? dk).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>
      {dialog}
    </>
  );
}

/* ---------------------------------------------------------------- plans & limits */

function LimitsEditor({ value, catalog, onChange }: { value: Record<string, number | null>; catalog: Lean[]; onChange: (v: Record<string, number | null>) => void }) {
  return (
    <div className="wsx-grid wsx-grid--3">
      {catalog.map((l) => (
        <Field key={l.key} label={`${l.label}${l.period === "month" ? " / month" : ""}`}>
          <input
            className="wsx-input"
            type="number"
            min={0}
            placeholder="Unlimited"
            value={value[l.key] ?? ""}
            onChange={(e) => onChange({ ...value, [l.key]: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </Field>
      ))}
    </div>
  );
}

function PlansTab() {
  const plans = useLoad(() => wsAdminApi.plans());
  const cfg = useLoad(() => wsAdminApi.config());
  const [edit, setEdit] = useState<Lean | null>(null);
  const [limits, setLimits] = useState<{ defaultLimits: Lean; trialLimits: Lean; dailyEmailLimitPerUser: number } | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { save, dialog, banner } = useConfigSave(cfg.load);
  useEffect(() => {
    if (cfg.data) setLimits({ defaultLimits: cfg.data.defaultLimits, trialLimits: cfg.data.trialLimits, dailyEmailLimitPerUser: cfg.data.dailyEmailLimitPerUser });
  }, [cfg.data]);
  if (plans.error || cfg.error) return <div className="wsx-toast wsx-toast--error">{plans.error || cfg.error}</div>;
  if (!plans.data || !cfg.data || !limits) return <div className="wsx-loading">Loading…</div>;
  const features = Object.entries(cfg.data.features as Record<string, Lean>);
  return (
    <>
      {banner}
      {msg && <div className={`wsx-toast wsx-toast--${msg.tone}`} style={{ marginBottom: 10 }}>{msg.text}</div>}
      <Box title="Existing Fockis Plans">
        <p style={{ marginTop: 0, color: "#55627f" }}>Plans and prices come from the subscription plan configuration. Choose what each plan includes in the Personal Workspace.</p>
        <div className="wsx-tablewrap">
          <table className="wsx-table">
            <thead>
              <tr>
                <th>Plan</th>
                <th>Price</th>
                <th>Workspace features</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(plans.data as Lean[]).map((p) => (
                <tr key={p.plan}>
                  <td>
                    <b>{p.name}</b> {!p.active && <span className="wsx-badge wsx-badge--gray">inactive</span>}
                  </td>
                  <td>
                    {p.monthlyPrice} {p.currency}/mo
                  </td>
                  <td>{p.workspace.features.length ? `${p.workspace.features.length} of ${features.length}` : "None"}</td>
                  <td>
                    <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setEdit({ ...p, features: [...p.workspace.features], limits: { ...p.workspace.limits }, reason: "" })}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>
      <Box title="Default Limits" extra={<button type="button" className="wsx-btn wsx-btn--primary wsx-btn--sm" onClick={() => void save(limits)}>Save limits</button>}>
        <h3 style={{ margin: "0 0 6px" }}>Everyone (unless a plan or user sets other limits)</h3>
        <LimitsEditor value={limits.defaultLimits} catalog={cfg.data.catalog.limits} onChange={(x) => setLimits({ ...limits, defaultLimits: x })} />
        <h3 style={{ margin: "12px 0 6px" }}>During a trial</h3>
        <LimitsEditor value={limits.trialLimits} catalog={cfg.data.catalog.limits} onChange={(x) => setLimits({ ...limits, trialLimits: x })} />
        <Field label="Emails per user per day (abuse protection)">
          <input className="wsx-input" type="number" min={1} max={1000} value={limits.dailyEmailLimitPerUser} onChange={(e) => setLimits({ ...limits, dailyEmailLimitPerUser: Number(e.target.value) })} />
        </Field>
      </Box>
      {edit && (
        <Modal
          title={`${edit.name} — Personal Workspace`}
          onClose={() => setEdit(null)}
          foot={
            <>
              <button type="button" className="wsx-btn" onClick={() => setEdit(null)}>
                Close
              </button>
              <button
                type="button"
                className="wsx-btn wsx-btn--primary"
                disabled={edit.reason.trim().length < 3}
                onClick={async () => {
                  try {
                    await wsAdminApi.updatePlan(edit.plan, { features: edit.features, limits: edit.limits, reason: edit.reason });
                    setEdit(null);
                    setMsg({ tone: "ok", text: "Plan entitlements saved." });
                    plans.load();
                  } catch (e) {
                    setMsg({ tone: "error", text: errText(e) });
                  }
                }}
              >
                Save
              </button>
            </>
          }
        >
          <b>Included features</b>
          <div className="wsx-grid wsx-grid--2" style={{ margin: "6px 0 10px" }}>
            {features.map(([k, x]) => (
              <label key={k} className="wsx-check">
                <input type="checkbox" checked={edit.features.includes(k)} onChange={(e) => setEdit({ ...edit, features: e.target.checked ? [...edit.features, k] : edit.features.filter((y: string) => y !== k) })} />
                <span>{x.label}</span>
              </label>
            ))}
          </div>
          <b>Limits for this plan</b>
          <LimitsEditor value={edit.limits} catalog={cfg.data.catalog.limits} onChange={(x) => setEdit({ ...edit, limits: x })} />
          <Field label="Reason" required>
            <input className="wsx-input" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
          </Field>
        </Modal>
      )}
      {dialog}
    </>
  );
}

/* ---------------------------------------------------------------- users */

function UsersTab() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Lean[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<Lean | null>(null);
  const cfg = useLoad(() => wsAdminApi.config());
  const search = async () => {
    try {
      setRows((await wsAdminApi.users({ q })).items);
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <form
        className="wsx-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input className="wsx-input wsx-grow" aria-label="Search users" placeholder="Name, username, email or Fockis ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="wsx-btn">
          Search
        </button>
      </form>
      {error && <div className="wsx-toast wsx-toast--error">{error}</div>}
      {rows && (
        <div className="wsx-card">
          {!rows.length ? (
            <div className="wsx-empty">
              <strong>No users found</strong>
            </div>
          ) : (
            <table className="wsx-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Subscription</th>
                  <th>Workspace access</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <b>{u.name}</b>
                      <small style={{ display: "block", color: "#55627f" }}>
                        @{u.username} {u.fockisId ? `· ${u.fockisId}` : ""}
                      </small>
                    </td>
                    <td>{u.subscription ? `${u.subscription.plan} (${String(u.subscription.status).toLowerCase()})` : "—"}</td>
                    <td>
                      {u.access.status === "none" ? "Follows policy" : u.access.status}
                      {u.access.expiresAt && <small> until {fmtWhen(u.access.expiresAt)}</small>}
                    </td>
                    <td>
                      <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setSel(u)}>
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {sel && cfg.data && <UserDialog user={sel} cfg={cfg.data} onClose={() => setSel(null)} onSaved={() => { setSel(null); void search(); }} />}
    </>
  );
}

function UserDialog({ user, cfg, onClose, onSaved }: { user: Lean; cfg: Lean; onClose: () => void; onSaved: () => void }) {
  const a = user.access ?? {};
  const [v, setV] = useState({ status: a.status ?? "none", expiresAt: toLocal(a.expiresAt ?? null), allow: (a.allowFeatures ?? []) as string[], deny: (a.denyFeatures ?? []) as string[], exception: Boolean(a.subscriptionException), limits: (a.limits ?? {}) as Record<string, number | null>, reason: "" });
  const [usage, setUsage] = useState<Lean[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    wsAdminApi
      .user(user.id)
      .then((r) => setUsage(r.usage))
      .catch(() => setUsage([]));
  }, [user.id]);
  const features = Object.entries(cfg.features as Record<string, Lean>);
  return (
    <Modal
      title={`Workspace access — ${user.name}`}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="wsx-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="wsx-btn wsx-btn--primary"
            disabled={v.reason.trim().length < 3}
            onClick={async () => {
              try {
                await wsAdminApi.setUser(user.id, { status: v.status, expiresAt: v.expiresAt ? new Date(v.expiresAt).toISOString() : null, allowFeatures: v.allow, denyFeatures: v.deny, subscriptionException: v.exception, limits: v.limits, reason: v.reason });
                onSaved();
              } catch (e) {
                setErr(errText(e));
              }
            }}
          >
            Save
          </button>
        </>
      }
    >
      {err && <div className="wsx-toast wsx-toast--error">{err}</div>}
      <div className="wsx-grid wsx-grid--2">
        <Field label="Access">
          <select className="wsx-select" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
            <option value="none">Follow the global policy</option>
            <option value="granted">Granted (individual access)</option>
            <option value="suspended">Suspended (records kept)</option>
            <option value="revoked">Revoked (records kept)</option>
          </select>
        </Field>
        <Field label="Until (optional)">
          <input className="wsx-input" type="datetime-local" value={v.expiresAt} onChange={(e) => setV({ ...v, expiresAt: e.target.value })} />
        </Field>
      </div>
      <label className="wsx-check" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={v.exception} onChange={(e) => setV({ ...v, exception: e.target.checked })} />
        <span>Subscription exception (use workspace features without a subscription)</span>
      </label>
      <b style={{ display: "block", marginTop: 8 }}>Feature overrides</b>
      <table className="wsx-table">
        <tbody>
          {features.map(([k, x]) => (
            <tr key={k}>
              <td>{x.label}</td>
              <td>
                <select
                  className="wsx-select"
                  aria-label={`${x.label} override`}
                  value={v.allow.includes(k) ? "allow" : v.deny.includes(k) ? "deny" : ""}
                  onChange={(e) => {
                    const allow = v.allow.filter((y) => y !== k);
                    const deny = v.deny.filter((y) => y !== k);
                    if (e.target.value === "allow") allow.push(k);
                    if (e.target.value === "deny") deny.push(k);
                    setV({ ...v, allow, deny });
                  }}
                >
                  <option value="">Default</option>
                  <option value="allow">Allow</option>
                  <option value="deny">Deny</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <b style={{ display: "block", margin: "8px 0" }}>Individual limits</b>
      <LimitsEditor value={v.limits} catalog={cfg.catalog.limits} onChange={(x) => setV({ ...v, limits: x })} />
      <b style={{ display: "block", margin: "8px 0" }}>Usage</b>
      {usage === null ? <p>Loading…</p> : usage.length ? <p>{usage.map((u) => `${u.key.replace(/_/g, " ")}: ${u.count}${u.period !== "total" ? ` (${u.period})` : ""}`).join(" · ")}</p> : <p>No usage yet.</p>}
      <Field label="Reason" required>
        <input className="wsx-input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
      </Field>
    </Modal>
  );
}

/* ---------------------------------------------------------------- emails */

function EmailsTab() {
  const [status, setStatus] = useState("");
  const [d, setD] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [act, setAct] = useState<{ id: string; action: string } | null>(null);
  const cfg = useLoad(() => wsAdminApi.config());
  const { save, dialog, banner } = useConfigSave(cfg.load);
  const load = useCallback(() => {
    wsAdminApi
      .emails({ status: status || undefined })
      .then(setD)
      .catch((e) => setError(errText(e)));
  }, [status]);
  useEffect(load, [load]);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  return (
    <>
      {banner}
      <div className="wsx-stats">
        {["scheduled", "sent", "failed", "cancelled"].map((k) => (
          <Stat key={k} n={d.byStatus[k] ?? 0} label={k[0].toUpperCase() + k.slice(1)} />
        ))}
      </div>
      <div className="wsx-cols">
        <Box title="Delivery">
          <dl className="wsx-kv">
            <dt>Provider</dt>
            <dd>{d.provider.configured ? "Configured" : "Not configured"}</dd>
            <dt>Worker</dt>
            <dd>{d.provider.worker.running ? `Running · last run ${fmtWhen(d.provider.worker.lastRunAt)}` : "Not running on this instance"}</dd>
            <dt>Retried emails</dt>
            <dd>{d.retries}</dd>
            <dt>Sent (7 days)</dt>
            <dd>{d.volume.map((x: Lean) => `${x.day}: ${x.sent}`).join(" · ") || "—"}</dd>
          </dl>
          {cfg.data && (
            <div style={{ marginTop: 10 }}>
              {cfg.data.emailPaused ? (
                <button type="button" className="wsx-btn wsx-btn--primary" onClick={() => void save({ emailPaused: false })}>
                  Resume email delivery
                </button>
              ) : (
                <button type="button" className="wsx-btn wsx-btn--danger" onClick={() => void save({ emailPaused: true })}>
                  Pause all workspace emails
                </button>
              )}
            </div>
          )}
        </Box>
        <Box title="Potential Abuse (last 24 h)">
          {d.potentialAbuse.length ? (
            <ul className="wsx-list">
              {d.potentialAbuse.map((a: Lean) => (
                <li key={a.userId}>
                  <div className="wsx-list__main">
                    <b>User {a.userId}</b>
                    <small>
                      {a.last24h} emails · {a.failed} failed
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0 }}>Nothing unusual.</p>
          )}
        </Box>
      </div>
      <Box
        title="Recent Email Jobs"
        extra={
          <select className="wsx-select" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {["scheduled", "processing", "sent", "failed", "bounced", "cancelled", "skipped", "paused"].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        }
      >
        <p style={{ marginTop: 0, color: "#55627f", fontSize: 13 }}>Only metadata is shown: recipient domain, never addresses or content.</p>
        <div className="wsx-tablewrap">
          <table className="wsx-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Status</th>
                <th>Recipient domain</th>
                <th>Planned / sent</th>
                <th>Attempts</th>
                <th>Error</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.jobs.map((j: Lean) => (
                <tr key={j.id}>
                  <td style={{ textTransform: "capitalize" }}>{j.category.replace(/_/g, " ")}</td>
                  <td>{j.status}</td>
                  <td>{j.recipientDomain}</td>
                  <td>{fmtWhen(j.sentAt ?? j.sendAt)}</td>
                  <td>{j.attempts}</td>
                  <td>{j.error}</td>
                  <td className="wsx-actions">
                    {["scheduled", "paused"].includes(j.status) && (
                      <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setAct({ id: j.id, action: "cancel" })}>
                        Cancel
                      </button>
                    )}
                    {j.status === "failed" && (
                      <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setAct({ id: j.id, action: "retry" })}>
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>
      {act && (
        <Confirm
          title={act.action === "retry" ? "Retry email" : "Cancel email"}
          reason
          confirm={act.action === "retry" ? "Retry" : "Cancel email"}
          danger={act.action === "cancel"}
          onClose={() => setAct(null)}
          text={act.action === "retry" ? "The email is queued again. It is still checked for permission and relevance before sending." : "The email will not be sent. The user sees it as cancelled."}
          onYes={async (reason) => {
            try {
              await wsAdminApi.emailJob(act.id, act.action, reason);
              setAct(null);
              load();
            } catch (e) {
              setError(errText(e));
              setAct(null);
            }
          }}
        />
      )}
      {dialog}
    </>
  );
}

/* ---------------------------------------------------------------- reminders */

function RemindersTab() {
  const { data: d, error, load, setError } = useLoad(() => wsAdminApi.reminders());
  const cfg = useLoad(() => wsAdminApi.config());
  const { save, dialog, banner } = useConfigSave(cfg.load);
  const [act, setAct] = useState<{ id: string; action: string } | null>(null);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  return (
    <>
      {banner}
      <div className="wsx-stats">
        <Stat n={d.byStatus.active ?? 0} label="Active" />
        <Stat n={d.recurring} label="Recurring" />
        <Stat n={d.overdue} label="Overdue (not yet processed)" />
        <Stat n={d.byStatus.failed ?? 0} label="Failed" />
      </div>
      <Box
        title="Processing"
        extra={
          cfg.data &&
          (cfg.data.remindersPaused ? (
            <button type="button" className="wsx-btn wsx-btn--primary wsx-btn--sm" onClick={() => void save({ remindersPaused: false })}>
              Resume reminders
            </button>
          ) : (
            <button type="button" className="wsx-btn wsx-btn--danger wsx-btn--sm" onClick={() => void save({ remindersPaused: true })}>
              Pause all reminders
            </button>
          ))
        }
      >
        <p style={{ margin: 0 }}>
          Worker: {d.worker.running ? `running · last run ${fmtWhen(d.worker.lastRunAt)}` : "not running on this instance"}
          {d.worker.lastError ? ` · last error: ${d.worker.lastError}` : ""}
        </p>
      </Box>
      <Box title="Recent Reminder Jobs">
        <div className="wsx-tablewrap">
          <table className="wsx-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Due</th>
                <th>To</th>
                <th>Recurring</th>
                <th>Attempts</th>
                <th>Error</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.jobs.map((j: Lean) => (
                <tr key={j.id}>
                  <td>{j.status}</td>
                  <td>{fmtWhen(j.fireAt)}</td>
                  <td>{j.recipients}</td>
                  <td>{j.recurring ? "Yes" : "No"}</td>
                  <td>{j.attempts ?? 0}</td>
                  <td>{j.error}</td>
                  <td className="wsx-actions">
                    {["active", "paused"].includes(j.status) && (
                      <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setAct({ id: j.id, action: "cancel" })}>
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>
      {act && (
        <Confirm
          title="Cancel reminder"
          reason
          danger
          confirm="Cancel reminder"
          onClose={() => setAct(null)}
          text="The change is recorded in the audit log."
          onYes={async (reason) => {
            try {
              await wsAdminApi.reminderJob(act.id, act.action, reason);
              setAct(null);
              load();
            } catch (e) {
              setError(errText(e));
              setAct(null);
            }
          }}
        />
      )}
      {dialog}
    </>
  );
}

/* ---------------------------------------------------------------- templates */

function TemplatesTab() {
  const { data, error, load } = useLoad(() => wsAdminApi.templates());
  const [edit, setEdit] = useState<Lean | null>(null);
  const [preview, setPreview] = useState<Lean | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => {
    if (!edit) return setPreview(null);
    const t = window.setTimeout(() => {
      wsAdminApi
        .previewTemplate({ subject: edit.subject, body: edit.body })
        .then(setPreview)
        .catch(() => setPreview(null));
    }, 400);
    return () => window.clearTimeout(t);
  }, [edit]);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!data) return <div className="wsx-loading">Loading…</div>;
  return (
    <>
      {msg && <div className={`wsx-toast wsx-toast--${msg.tone}`} style={{ marginBottom: 10 }}>{msg.text}</div>}
      <Box title="System Templates">
        <p style={{ marginTop: 0, color: "#55627f" }}>Starting templates offered to every user. Changing one never changes templates users already saved.</p>
        <table className="wsx-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Language</th>
              <th>Version</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(data as Lean[]).map((t) => (
              <tr key={t.key}>
                <td>
                  <b>{t.name}</b> {!t.active && <span className="wsx-badge wsx-badge--gray">inactive</span>}
                  <small style={{ display: "block", color: "#55627f" }}>{t.subject}</small>
                </td>
                <td style={{ textTransform: "capitalize" }}>{t.category.replace(/_/g, " ")}</td>
                <td>{t.language}</td>
                <td>{t.version}</td>
                <td>
                  <button type="button" className="wsx-btn wsx-btn--sm" onClick={() => setEdit({ ...t, reason: "" })}>
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
      {edit && (
        <Modal
          title={`System template — ${edit.name}`}
          onClose={() => setEdit(null)}
          foot={
            <>
              <button type="button" className="wsx-btn" onClick={() => setEdit(null)}>
                Close
              </button>
              <button
                type="button"
                className="wsx-btn wsx-btn--primary"
                disabled={edit.reason.trim().length < 3}
                onClick={async () => {
                  try {
                    await wsAdminApi.saveTemplate(edit.key, { category: edit.category, name: edit.name, subject: edit.subject, body: edit.body, language: edit.language, active: edit.active, reason: edit.reason });
                    setEdit(null);
                    setMsg({ tone: "ok", text: "System template saved." });
                    load();
                  } catch (e) {
                    setMsg({ tone: "error", text: errText(e) });
                  }
                }}
              >
                Save
              </button>
            </>
          }
        >
          <Field label="Name">
            <input className="wsx-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Field>
          <Field label="Subject">
            <input className="wsx-input" value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
          </Field>
          <Field label="Message (HTML with {{fields}})">
            <textarea className="wsx-textarea" style={{ minHeight: 160, fontFamily: "monospace", fontSize: 13 }} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          </Field>
          <label className="wsx-check">
            <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />
            <span>Offered to users</span>
          </label>
          <Field label="Reason" required>
            <input className="wsx-input" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />
          </Field>
          {preview && (
            <div style={{ marginTop: 10 }}>
              <b>Preview with sample details</b>
              <EmailPreview subject={preview.subject} html={preview.html} banner="" note={preview.unknown?.length ? `Unknown fields: ${preview.unknown.join(", ")}` : undefined} />
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- lists */

const LISTS: [string, string][] = [
  ["meeting_reasons", "Meeting reasons"],
  ["meeting_outcomes", "Meeting outcomes"],
  ["actions", "Actions"],
  ["contact_categories", "Contact categories"],
  ["task_categories", "Task categories"],
  ["note_categories", "Note categories"],
  ["reminder_offsets", "Reminder times"],
];

function ListsTab() {
  const { data, error, load, setError } = useLoad(() => wsAdminApi.lists());
  const [which, setWhich] = useState("meeting_reasons");
  const [label, setLabel] = useState("");
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!data) return <div className="wsx-loading">Loading…</div>;
  const items: ListItem[] = data[which] ?? [];
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <div className="wsx-tabs">
        {LISTS.map(([k, v]) => (
          <button key={k} type="button" className={which === k ? "is-on" : ""} onClick={() => setWhich(k)}>
            {v}
          </button>
        ))}
      </div>
      <Box title="Default choices for everyone">
        <p style={{ marginTop: 0, color: "#55627f" }}>Users can add their own choices. Hiding a choice keeps it on existing records.</p>
        {which !== "reminder_offsets" && (
          <form
            className="wsx-toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              if (label.trim()) void run(() => wsAdminApi.saveListItem(which, { label: label.trim() })).then(() => setLabel(""));
            }}
          >
            <input className="wsx-input wsx-grow" aria-label="New choice" placeholder="New choice" value={label} onChange={(e) => setLabel(e.target.value)} />
            <button type="submit" className="wsx-btn">
              Add
            </button>
          </form>
        )}
        <ul className="wsx-list">
          {items.map((it, i) => (
            <li key={it.key}>
              <div className="wsx-list__main">
                <b style={{ opacity: it.active ? 1 : 0.5 }}>{it.label}</b>
                <small>{it.source === "admin" ? "Changed by an administrator" : "Standard"}</small>
              </div>
              <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" disabled={i === 0} aria-label="Move up" onClick={() => { const k = items.map((x) => x.key); [k[i - 1], k[i]] = [k[i], k[i - 1]]; void run(() => wsAdminApi.reorderList(which, k)); }}>
                ↑
              </button>
              <button type="button" className="wsx-btn wsx-btn--sm wsx-btn--ghost" disabled={i === items.length - 1} aria-label="Move down" onClick={() => { const k = items.map((x) => x.key); [k[i + 1], k[i]] = [k[i], k[i + 1]]; void run(() => wsAdminApi.reorderList(which, k)); }}>
                ↓
              </button>
              <label className="wsx-check">
                <input type="checkbox" checked={it.active} onChange={(e) => void run(() => wsAdminApi.saveListItem(which, { key: it.key, label: it.label, value: it.value, active: e.target.checked }))} />
                <span>Shown</span>
              </label>
            </li>
          ))}
        </ul>
      </Box>
    </>
  );
}

/* ---------------------------------------------------------------- audit */

function AuditTab() {
  const [page, setPage] = useState(1);
  const [d, setD] = useState<Lean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    wsAdminApi
      .audit({ page })
      .then(setD)
      .catch((e) => setError(errText(e)));
  }, [page]);
  if (error) return <div className="wsx-toast wsx-toast--error">{error}</div>;
  if (!d) return <div className="wsx-loading">Loading…</div>;
  return (
    <Box title="Audit Log">
      <p style={{ marginTop: 0, color: "#55627f" }}>Every administrative change, with who made it and why. Entries cannot be edited or deleted.</p>
      {!d.items.length ? (
        <p>No changes recorded yet.</p>
      ) : (
        <div className="wsx-tablewrap">
          <table className="wsx-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Administrator</th>
                <th>Action</th>
                <th>Target</th>
                <th>Reason</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((a: Lean) => (
                <tr key={a.id}>
                  <td>{fmtWhen(a.at)}</td>
                  <td>{a.admin}</td>
                  <td>{a.action}</td>
                  <td>{a.feature || (a.userId ? `User ${a.userId}` : "—")}</td>
                  <td>{a.reason || "—"}</td>
                  <td>
                    <details>
                      <summary>View</summary>
                      <pre style={{ whiteSpace: "pre-wrap", fontSize: 11, maxWidth: 420 }}>{JSON.stringify({ before: a.before, after: a.after }, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="wsx-pager">
        <button type="button" className="wsx-btn wsx-btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>Page {page}</span>
        <button type="button" className="wsx-btn wsx-btn--sm" disabled={!d.pages || page >= d.pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </Box>
  );
}
