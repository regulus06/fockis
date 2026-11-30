/**
 * Platform Services & Support — the team side: real-time refresh, the
 * dashboard (hero, primary actions, live incoming requests, support team),
 * request collaboration (acknowledge, claim, collaborators, alerts,
 * escalation), the affected-account summary, delegated specialist access
 * and the read-only Live Operations Display for TVs and monitors.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BellRing,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Eye,
  Hand,
  Headset,
  Maximize2,
  MonitorPlay,
  Radio,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";

import { adminSocketConnected, onAdminSignal } from "../notifications/adminNotificationFeed";
import { ReauthDialog } from "../security/components/SecurityControls";
import { needsReauth, reauthHeaders } from "../security/securityAdminApi";
import { Card, formatDateTime, timeAgo } from "../support/components/SmParts";
import { errText, ssDeskApi, type Cfg, type Grant, type LiveItem, type StaffMember } from "../../services-support/ssApi";
import { BASE, useSsAdmin } from "./SsAdmin";

/* ============================================================ real time */

/**
 * Calls `refresh` when the support queue changes (authenticated admin
 * socket), and every `fallbackMs` while the socket is down.
 */
export function useSsLive(refresh: () => void, fallbackMs = 20000) {
  const ref = useRef(refresh);
  ref.current = refresh;
  useEffect(() => {
    let t: number | null = null;
    const stop = onAdminSignal((s) => {
      if (s.category !== "services_support" && !(s.kind === "notification")) return;
      if (t) window.clearTimeout(t);
      t = window.setTimeout(() => ref.current(), 300);
    });
    const poll = window.setInterval(() => {
      if (!adminSocketConnected()) ref.current();
    }, fallbackMs);
    return () => {
      stop();
      window.clearInterval(poll);
      if (t) window.clearTimeout(t);
    };
  }, [fallbackMs]);
}

/** Minutes:seconds since a time, updated every second. */
function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}
const waited = (from: string, now: number) => {
  const s = Math.max(0, Math.floor((now - new Date(from).getTime()) / 1000));
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};

function Avatar({ name, photo, online }: { name: string; photo?: string | null; online?: boolean }) {
  return (
    <span className="fkss-av">
      {photo ? <img src={photo} alt="" /> : <span>{name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}</span>}
      {online !== undefined && <i className={online ? "is-on" : ""} aria-label={online ? "Online" : "Offline"} />}
    </span>
  );
}

const PRIORITY_CLASS: Record<string, string> = { urgent: "red", high: "amber", normal: "blue", low: "gray" };

/* ============================================================ dashboard */

/** The top of the Platform Services & Support dashboard (matches the reference design). */
export function SsDashboardTop({ stats }: { stats: Cfg | null }) {
  const { perms } = useSsAdmin();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [live, setLive] = useState<{ items: LiveItem[]; waiting: number; team?: StaffMember[] } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    ssDeskApi
      .live()
      .then((r) => (setLive(r), setErr("")))
      .catch((e) => setErr(errText(e, "The live queue could not be loaded.")));
  }, []);
  useEffect(load, [load]);
  useSsLive(load);
  const now = useNow(30000);
  const s = stats ?? {};
  const t = s.trends ?? {};
  const trend = (v: number | null | undefined) => (v === null || v === undefined ? null : <small className={v >= 0 ? "is-up" : "is-down"}>{`${v >= 0 ? "↑" : "↓"} ${v >= 0 ? "+" : ""}${v}%`}</small>);
  const tiles: [string, number | undefined, number | null | undefined, React.ReactNode, string][] = [
    ["Service Requests", s.serviceRequests, t.serviceRequests, <Briefcase key="b" />, `${BASE}/cases?kind=service_request`],
    ["Support Tickets", s.ticketsInRange, t.tickets, <Headset key="h" />, `${BASE}/cases?kind=ticket`],
    ["Registered Customers", s.registeredCustomers, t.customers, <Users key="u" />, `${BASE}/customers`],
    ["Completed Services", s.completedServices, t.completedServices, <CheckCircle2 key="c" />, `${BASE}/cases?kind=service_request&status=completed`],
    ["Upcoming Follow-ups", s.upcomingFollowUps, null, <CalendarClock key="f" />, `${BASE}/follow-ups`],
  ];
  const online = (live?.team ?? []).filter((m) => m.online).length;
  return (
    <div className="fkss-dash">
      <section className="fkss-hero">
        <svg className="fkss-hero__curves" viewBox="0 0 1536 190" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 150 C 260 110, 420 210, 640 190 L 0 190 Z" fill="#f5b70f" />
          <path d="M1536 40 C 1380 150, 1200 170, 1060 190 L 1536 190 Z" fill="#f5b70f" />
        </svg>
        <div className="fkss-hero__text">
          <p className="fkss-hero__eyebrow">
            <ShieldCheck size={22} aria-hidden="true" /> PLATFORM SERVICES &amp; SUPPORT CENTER
          </p>
          <h1>Manage, support and serve.</h1>
          <p>Handle service requests, support tickets, customers and platform support with your team.</p>
          <form
            className="fkss-hero__search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) navigate(`${BASE}/cases?q=${encodeURIComponent(q.trim())}`);
            }}
          >
            <Search size={18} aria-hidden="true" />
            <input aria-label="Search requests, tickets and customers" placeholder="Search requests, tickets, customers, references…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="submit">Search</button>
          </form>
        </div>
        <img className="fkss-hero__img" src="/support-assets/support-agent.svg" alt="" />
      </section>

      <div className="fkss-primary">
        <div className="fkss-pcard fkss-pcard--blue">
          <span className="fkss-pcard__icon" aria-hidden="true">
            <Briefcase size={34} />
          </span>
          <div>
            <h2>Request Professional Services</h2>
            <p>Create, configure or improve a website, organization page, online store and more.</p>
            {perms.create_request ? (
              <Link className="fkss-pcard__btn" to={`${BASE}/requests/new`}>
                New Service Request <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <span className="fksm-muted">Needs the Create Service Requests permission.</span>
            )}
          </div>
        </div>
        <div className="fkss-pcard fkss-pcard--gold">
          <span className="fkss-pcard__icon" aria-hidden="true">
            <Headset size={34} />
          </span>
          <div>
            <h2>Submit a Fockis Support Ticket</h2>
            <p>Report a technical problem with the Fockis platform, an account or a page.</p>
            {perms.create_ticket ? (
              <Link className="fkss-pcard__btn" to={`${BASE}/tickets/new`}>
                New Support Ticket <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <span className="fksm-muted">Needs the Create Support Tickets permission.</span>
            )}
          </div>
        </div>
      </div>

      <div className="fkss-quick">
        {(
          [
            [perms.customers, `${BASE}/customers/new`, <UserPlus key="1" />, "Register Customer", "Add a new customer or organization."],
            [perms.view, `${BASE}/cases?kind=ticket&status=open`, <Eye key="2" />, "Inspect an Account", "Open a ticket's affected account to investigate."],
            [perms.assign, `${BASE}/cases?assigned=none&status=open`, <Users key="3" />, "Assign to Specialist", "Delegate a request or ticket to a team member."],
            [perms.manage, `${BASE}/new/consultation`, <CalendarClock key="4" />, "Schedule a Consultation", "Book a time to discuss a request or need."],
          ] as [boolean, string, React.ReactNode, string, string][]
        )
          .filter(([ok]) => ok)
          .map(([, to, ic, title, text]) => (
            <Link key={title} to={to} className="fkss-qcard">
              <span className="fkss-qcard__icon" aria-hidden="true">
                {ic}
              </span>
              <span>
                <b>{title}</b>
                <small>{text}</small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ))}
      </div>

      <div className="fkss-tiles">
        {tiles.map(([l, v, tr, ic, to]) => (
          <Link key={l} to={to} className="fkss-tile">
            <span className="fkss-tile__icon" aria-hidden="true">
              {ic}
            </span>
            <span>
              <small>{l}</small>
              <b>{v ?? "—"}</b>
              {trend(tr)}
            </span>
          </Link>
        ))}
      </div>

      <div className="fkss-livegrid">
        <section className="fksm-card fkss-livebox">
          <header className="fkss-livebox__head">
            <h2>
              <Radio size={20} aria-hidden="true" className="fkss-pulse" /> Live Incoming Requests <span className="fksm-muted">(Real-time)</span>
            </h2>
            {live && live.waiting > 0 && <span className="fkss-badge fkss-badge--gold">{live.waiting} awaiting acknowledgment</span>}
            <Link to={`${BASE}/live`} className="fksm-link">
              <MonitorPlay size={15} aria-hidden="true" /> Operations display
            </Link>
          </header>
          {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
          {live && (
            <div className="fksm-table-wrap">
              <table className="fksm-table fkss-livetable">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Reference</th>
                    <th>Type</th>
                    <th>Subject / Request</th>
                    <th>Status</th>
                    <th>Assigned To</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {live.items.slice(0, 8).map((r) => (
                    <tr key={r.id} className={r.acknowledged ? "" : "is-new"} onClick={() => navigate(`${BASE}/cases/${r.id}`)}>
                      <td>{timeAgo(r.submittedAt)}</td>
                      <td>
                        <Link to={`${BASE}/cases/${r.id}`} className="fksm-link">
                          {r.reference}
                        </Link>
                      </td>
                      <td>{r.type}</td>
                      <td>{r.subject}</td>
                      <td>
                        <span className={`fkss-chip fkss-chip--${r.priority === "urgent" ? "red" : r.priority === "high" ? "amber" : r.status === "in_progress" ? "blue" : "blue"}`}>{r.priority === "urgent" || r.priority === "high" ? r.priority[0].toUpperCase() + r.priority.slice(1) : r.statusLabel}</span>
                      </td>
                      <td>{r.assignedName || "—"}</td>
                      <td>
                        <ChevronRight size={16} aria-hidden="true" />
                      </td>
                    </tr>
                  ))}
                  {!live.items.length && (
                    <tr>
                      <td colSpan={7} className="fksm-muted">
                        No incoming request right now.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <small className="fksm-muted">Updated {new Date(now).toLocaleTimeString()} · new requests appear without refreshing.</small>
        </section>
        <section className="fksm-card fkss-teambox">
          <header className="fkss-livebox__head">
            <h2>
              <Users size={20} aria-hidden="true" /> Support Team <span className="fksm-muted">({online} online)</span>
            </h2>
          </header>
          <ul className="fkss-team">
            {(live?.team ?? []).slice(0, 8).map((m) => (
              <li key={m.id}>
                <Avatar name={m.name} photo={m.photo} online={m.online} />
                <span>
                  <b>{m.name}</b>
                  <small>{m.superAdmin ? "Super Admin" : "Support team"}</small>
                </span>
                <span className="fkss-team__n">{m.active} Active</span>
              </li>
            ))}
            {live && !(live.team ?? []).length && <li className="fksm-muted">No support team member yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

/* ======================================================= case: teamwork */

export function SsCaseTeam({ c, onChange }: { c: Cfg; onChange: () => void }) {
  const { perms } = useSsAdmin();
  const [team, setTeam] = useState<Cfg | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [who, setWho] = useState("");
  const [text, setText] = useState("");
  const load = useCallback(() => {
    ssDeskApi.team(c.id).then(setTeam).catch(() => undefined);
  }, [c.id]);
  useEffect(load, [load]);
  useEffect(() => {
    ssDeskApi
      .live()
      .then((r) => setStaff(r.team ?? []))
      .catch(() => undefined);
  }, []);
  useSsLive(() => (load(), onChange()), 30000);
  const run = async (key: string, f: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setErr("");
    setMsg("");
    try {
      await f();
      setMsg(ok);
      load();
      onChange();
    } catch (e) {
      setErr(errText(e, "That did not work."));
    } finally {
      setBusy("");
    }
  };
  if (c.status === "draft" || !team) return null;
  return (
    <Card title="Team">
      <div className="fksm-stack">
        <p className="fkss-ackline">
          {team.acknowledged ? (
            <>
              <CheckCircle2 size={16} aria-hidden="true" /> Acknowledged by <b>{team.acknowledged.by}</b> {timeAgo(team.acknowledged.at)}
            </>
          ) : (
            <>
              <BellRing size={16} aria-hidden="true" /> <b>Awaiting acknowledgment</b>
              {c.submittedAt && <span className="fksm-muted"> · waiting {timeAgo(c.submittedAt)}</span>}
              {team.escalation?.level > 0 && <span className="fkss-chip fkss-chip--red">Escalation step {team.escalation.level}{team.escalation.overdue ? " · overdue" : ""}</span>}
            </>
          )}
        </p>
        <div className="fksm-row fkss-wrap">
          {!team.acknowledged && (
            <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={Boolean(busy)} onClick={() => void run("ack", () => ssDeskApi.ack(c.id), "Acknowledged. Reminders stopped.")}>
              <ClipboardCheck size={15} aria-hidden="true" /> Acknowledge
            </button>
          )}
          {!c.assignedTo && !["completed", "cancelled", "closed", "resolved"].includes(c.status) && (
            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy)} onClick={() => void run("claim", () => ssDeskApi.claim(c.id), "You claimed this request.")}>
              <Hand size={15} aria-hidden="true" /> Claim
            </button>
          )}
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy)} onClick={() => void run("assist", () => ssDeskApi.notifyTeam(c.id, { assistance: true, message: text || undefined }), "Assistance requested from the team.")}>
            Request assistance
          </button>
          {perms.escalate && !["completed", "cancelled", "closed", "resolved"].includes(c.status) && (
            <button
              type="button"
              className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm"
              disabled={Boolean(busy)}
              onClick={() => {
                const reason = window.prompt("Why is this request escalated to the Super Admins?");
                if (reason) void run("esc", () => ssDeskApi.escalate(c.id, reason), "Escalated. Super Admins were notified.");
              }}
            >
              <ShieldAlert size={15} aria-hidden="true" /> Escalate
            </button>
          )}
        </div>
        <label className="fksm-field">
          <span>Notify a person or the team</span>
          <div className="fksm-row">
            <select className="fksm-select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Recipient">
              <option value="">Whole support team</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.online ? " · online" : ""}
                </option>
              ))}
            </select>
          </div>
          <input className="fksm-input" maxLength={300} placeholder="Short message (no customer details)" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy)} onClick={() => void run("notify", () => ssDeskApi.notifyTeam(c.id, { userId: who || undefined, message: text || undefined }), who ? "Notified." : "Team notified.")}>
          Send alert
        </button>
        {(perms.assign || perms.manage) && (
          <label className="fksm-field">
            <span>Collaborators</span>
            <div className="fkss-chips">
              {(team.collaborators ?? []).map((x: Cfg) => (
                <span key={x.id} className="fkss-chipbox">
                  {x.name}
                </span>
              ))}
              {!(team.collaborators ?? []).length && <span className="fksm-muted">None yet.</span>}
            </div>
            <select
              className="fksm-select"
              value=""
              onChange={(e) => e.target.value && void run("collab", () => ssDeskApi.collaborator(c.id, e.target.value), "Collaborator added and notified.")}
              aria-label="Add a collaborator"
            >
              <option value="">Add a collaborator…</option>
              {staff
                .filter((s) => !(team.collaborators ?? []).some((x: Cfg) => x.id === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.active} active
                  </option>
                ))}
            </select>
          </label>
        )}
        <p className="fksm-muted">
          Viewed by {(team.viewers ?? []).map((v: Cfg) => v.name).join(", ") || "—"}. Viewing is not acknowledging.
          {team.department && ` Department: ${team.department}.`}
          {team.specialistRequested && " Specialist assistance requested."}
        </p>
        {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
        {msg && <p className="fksm-notice fksm-notice--ok">{msg}</p>}
      </div>
    </Card>
  );
}

/* ============================================ case: account & specialist access */

const minutes = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

export function SsCaseAccess({ c, me }: { c: Cfg; me: { id: string; superAdmin: boolean } }) {
  const { perms } = useSsAdmin();
  const [summary, setSummary] = useState<Cfg | null>(null);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [opts, setOpts] = useState<Cfg | null>(null);
  const [form, setForm] = useState<Cfg | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [reauth, setReauth] = useState<null | (() => void)>(null);
  const now = useNow(30000);
  const loadGrants = useCallback(() => {
    ssDeskApi.grants(c.id).then(setGrants).catch(() => setGrants([]));
  }, [c.id]);
  useEffect(loadGrants, [loadGrants, now]);
  useEffect(() => {
    if (perms.access_grant) {
      ssDeskApi
        .options()
        .then((o) => (setOpts(o.access), setStaff(o.staff)))
        .catch(() => undefined);
    }
  }, [perms.access_grant]);
  useEffect(() => {
    if (window.location.hash === "#account" || window.location.hash === "#access") document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, []);
  const mine = (grants ?? []).some((g) => g.specialist.id === me.id && g.status === "active");
  const canInspect = Boolean(c.affectedAccount?.refId) && (perms.account_inspect || mine);
  const withReauth = async (f: () => Promise<Grant[]>, ok: string) => {
    setErr("");
    setMsg("");
    try {
      setGrants(await f());
      setMsg(ok);
      setForm(null);
    } catch (e) {
      if (needsReauth(e)) return setReauth(() => () => void withReauth(f, ok));
      setErr(errText(e, "That did not work."));
    }
  };
  if (c.kind !== "ticket" || c.status === "draft") return null;
  const a = c.affectedAccount;
  const sensitive = form && (form.duration === "custom" || Number(form.duration) > (opts?.approvalMinutes ?? 480) || form.mode === "module_admin");
  return (
    <>
      <div id="account">
        <Card title="Affected account">
          {a ? (
            <div className="fksm-stack">
              <p>
                <b>{a.name || (a.type === "platform" ? "Entire Fockis platform" : "—")}</b> <span className="fksm-muted">{[a.type, a.ref, a.resource].filter(Boolean).join(" · ")}</span>
              </p>
              {canInspect && !summary && (
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void ssDeskApi.account(c.id).then(setSummary).catch((e) => setErr(errText(e, "The account could not be inspected.")))}>
                  <Eye size={15} aria-hidden="true" /> Inspect affected account
                </button>
              )}
              {summary && (
                <div className="fkss-acct">
                  <span className="fkss-acct__head">
                    <Avatar name={summary.name} photo={summary.photo} />
                    <span>
                      <b>{summary.name}</b>
                      <small>
                        {summary.type} · {summary.ref} · <span className={`fkss-chip fkss-chip--${summary.status === "active" ? "green" : "red"}`}>{summary.status}</span>
                      </small>
                    </span>
                  </span>
                  <dl className="fkss-facts">
                    {(summary.facts as [string, string][]).map(([l, v]) => (
                      <div key={l}>
                        <dt>{l}</dt>
                        <dd>{v || "—"}</dd>
                      </div>
                    ))}
                    {summary.module && (
                      <div>
                        <dt>Affected module</dt>
                        <dd>{summary.module}</dd>
                      </div>
                    )}
                    {summary.resource && (
                      <div>
                        <dt>Affected resource</dt>
                        <dd>{summary.resource}</dd>
                      </div>
                    )}
                  </dl>
                  <p className="fksm-muted">Identification and status only. This look was recorded in the security audit log.</p>
                </div>
              )}
              {!canInspect && a.refId && <p className="fksm-muted">Inspecting the account needs the inspect permission or an active access grant for this ticket.</p>}
            </div>
          ) : (
            <p className="fksm-muted">No account is linked to this ticket.</p>
          )}
        </Card>
      </div>
      <div id="access">
        <Card
          title="Specialist access"
          action={
            perms.access_grant &&
            !form &&
            !["resolved", "closed"].includes(c.status) && (
              <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setForm({ mode: "view_only", permissions: ["view_page"], duration: 60, specialistId: "", reason: "", instructions: "", resource: "" })}>
                Grant access
              </button>
            )
          }
        >
          {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
          {msg && <p className="fksm-notice fksm-notice--ok">{msg}</p>}
          {form && opts && (
            <div className="fkss-wz-access">
              <p className="fksm-notice fksm-notice--info">Problem-specific, temporary and recorded. Never full Super Admin rights. You confirm your password and two-factor code.</p>
              <label className="fksm-field">
                <span>Specialist</span>
                <select className="fksm-select" value={form.specialistId} onChange={(e) => setForm({ ...form, specialistId: e.target.value })}>
                  <option value="">Choose…</option>
                  {staff
                    .filter((s) => s.id !== me.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.active} active{s.online ? " · online" : ""}
                      </option>
                    ))}
                </select>
              </label>
              <label className="fksm-field">
                <span>Reason for access</span>
                <textarea className="fksm-input" rows={2} maxLength={1000} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </label>
              <label className="fksm-field">
                <span>Assignment instructions</span>
                <textarea className="fksm-input" rows={2} maxLength={2000} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              </label>
              <label className="fksm-field">
                <span>Affected page or resource</span>
                <input className="fksm-input" maxLength={300} value={form.resource} placeholder={a?.resource || c.ticket?.affectedPage || ""} onChange={(e) => setForm({ ...form, resource: e.target.value })} />
              </label>
              <label className="fksm-field">
                <span>Access mode</span>
                <select className="fksm-select" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value, permissions: e.target.value === "view_only" ? form.permissions.filter((p: string) => opts.viewOnly.includes(p)) : form.permissions })}>
                  {opts.modes.map((m: Cfg) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="fkss-wz-perms">
                <legend>Granted permissions</legend>
                {opts.permissions.map((p: Cfg) => {
                  const off = form.mode === "view_only" && !opts.viewOnly.includes(p.id);
                  return (
                    <label key={p.id} className={`fksm-check${off ? " is-disabled" : ""}`}>
                      <input type="checkbox" disabled={off} checked={!off && form.permissions.includes(p.id)} onChange={(e) => setForm({ ...form, permissions: e.target.checked ? [...form.permissions, p.id] : form.permissions.filter((x: string) => x !== p.id) })} /> {p.label}
                    </label>
                  );
                })}
              </fieldset>
              <label className="fksm-field">
                <span>Access duration</span>
                <select className="fksm-select" value={String(form.duration)} onChange={(e) => setForm({ ...form, duration: e.target.value === "custom" ? "custom" : Number(e.target.value) })}>
                  {opts.durations.map((m: number) => (
                    <option key={m} value={m}>
                      {minutes(m)}
                    </option>
                  ))}
                  <option value="custom">Custom approved duration</option>
                </select>
              </label>
              {form.duration === "custom" && (
                <label className="fksm-field">
                  <span>Minutes (15 – {opts.maxMinutes})</span>
                  <input className="fksm-input" type="number" min={15} max={opts.maxMinutes} value={form.customMinutes ?? ""} onChange={(e) => setForm({ ...form, customMinutes: e.target.value })} />
                </label>
              )}
              {sensitive && (
                <label className="fksm-field">
                  <span>Justification (a second Super Admin must approve)</span>
                  <textarea className="fksm-input" rows={2} maxLength={1000} value={form.justification ?? ""} onChange={(e) => setForm({ ...form, justification: e.target.value })} />
                </label>
              )}
              <div className="fksm-row">
                <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void withReauth(() => ssDeskApi.grant(c.id, form, reauthHeaders()), sensitive ? "Requested. A second Super Admin must approve it." : "Access granted. The specialist was notified.")}>
                  {sensitive ? "Request approval" : "Grant access"}
                </button>
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setForm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {grants && grants.length > 0 ? (
            <ul className="fkss-grants">
              {grants.map((g) => (
                <li key={g.id} className={`is-${g.status}`}>
                  <span>
                    <b>{g.specialist.name}</b> · {g.modeLabel} · {minutes(g.minutes)}
                    <small>
                      {g.permissions.map((p) => p.label).join(", ")}
                      {g.target?.name ? ` · ${g.target.name}` : ""}
                    </small>
                    <small>
                      {g.status === "active" && g.expiresAt ? `Active until ${formatDateTime(g.expiresAt)}` : g.status === "pending_approval" ? "Waiting for a second Super Admin" : `${g.status[0].toUpperCase()}${g.status.slice(1)}${g.revokedBy ? ` by ${g.revokedBy}` : ""}`} · granted by {g.grantedBy}
                      {g.approvedBy ? `, approved by ${g.approvedBy}` : ""}
                    </small>
                    <small className="fksm-muted">Reason: {g.reason}</small>
                    {g.instructions && <small className="fksm-muted">Instructions: {g.instructions}</small>}
                  </span>
                  <span className="fksm-row">
                    {g.status === "pending_approval" && me.superAdmin && perms.access_grant && (
                      <>
                        <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void withReauth(() => ssDeskApi.decide(g.id, true, reauthHeaders()), "Approved.")}>
                          Approve
                        </button>
                        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void withReauth(() => ssDeskApi.decide(g.id, false, reauthHeaders(), "Declined"), "Declined.")}>
                          Decline
                        </button>
                      </>
                    )}
                    {(g.status === "active" || g.status === "pending_approval") && (perms.access_revoke || perms.access_grant) && (
                      <button
                        type="button"
                        className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm"
                        onClick={() => {
                          const reason = window.prompt("Reason for revoking (recorded):", "Problem resolved");
                          if (reason !== null) void withReauth(() => ssDeskApi.revoke(g.id, reason), "Access revoked immediately.");
                        }}
                      >
                        Revoke now
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fksm-muted">{perms.access_grant ? "No specialist access for this ticket." : "No specialist access visible to you. Support representatives can request privileged assistance; only Super Admins grant access."}</p>
          )}
        </Card>
      </div>
      {reauth && (
        <ReauthDialog
          reason="Confirm your password and two-factor code for privileged access changes."
          onCancel={() => setReauth(null)}
          onDone={() => {
            const fn = reauth;
            setReauth(null);
            fn();
          }}
        />
      )}
    </>
  );
}

/* =================================================== live operations display */

/**
 * Read-only screen for TVs and monitors in the support office: references,
 * types, sanitized subjects, priorities, waiting time, acknowledgment and
 * assignment status. No customer data, contacts, files or access controls.
 */
export function SsLiveDisplayPage() {
  const [data, setData] = useState<{ items: LiveItem[]; waiting: number } | null>(null);
  const [err, setErr] = useState("");
  const [sound, setSound] = useState(false);
  const [toast, setToast] = useState<LiveItem | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const now = useNow(1000);
  const beep = useCallback(() => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.62);
      window.setTimeout(() => void ctx.close(), 800);
    } catch {
      /* sound is optional */
    }
  }, []);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const load = useCallback(() => {
    ssDeskApi
      .live(true)
      .then((r) => {
        setErr("");
        setData(r);
        const ids = new Set(r.items.map((x) => x.id));
        if (seen.current) {
          const fresh = r.items.find((x) => !seen.current!.has(x.id));
          if (fresh) {
            setToast(fresh);
            if (soundRef.current) beep();
            window.setTimeout(() => setToast((t) => (t?.id === fresh.id ? null : t)), 12000);
          }
        }
        seen.current = ids;
      })
      .catch((e) => setErr(errText(e, "The display could not be updated.")));
  }, [beep]);
  useEffect(load, [load]);
  useSsLive(load, 15000);
  return (
    <div className="fkss-tv" ref={box}>
      <header className="fkss-tv__head">
        <span className="fkss-tv__brand">
          <Radio size={22} aria-hidden="true" className="fkss-pulse" /> Live Operations — Platform Services &amp; Support
        </span>
        <span className="fkss-tv__clock">{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span className="fkss-tv__waiting">{data ? `${data.waiting} awaiting acknowledgment` : ""}</span>
        <button type="button" className="fkss-tv__btn" onClick={() => setSound(!sound)} aria-pressed={sound}>
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />} Sound {sound ? "on" : "off"}
        </button>
        <button type="button" className="fkss-tv__btn" onClick={() => void box.current?.requestFullscreen?.().catch(() => undefined)}>
          <Maximize2 size={18} /> Full screen
        </button>
      </header>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {toast && (
        <div className={`fkss-tv__toast fkss-tv__toast--${PRIORITY_CLASS[toast.priority] ?? "blue"}`} role="status" aria-live="assertive">
          <b>{toast.kind === "ticket" ? "NEW SUPPORT TICKET" : toast.kind === "service_request" ? "NEW SERVICE REQUEST" : "NEW REQUEST"}</b>
          <span className="fkss-tv__ref">{toast.reference}</span>
          <span>{toast.subject}</span>
          <span>
            {toast.priority === "urgent" ? "Urgent — " : ""}
            {toast.acknowledged ? "Acknowledged" : "Awaiting Acknowledgment"}
          </span>
        </div>
      )}
      <ul className="fkss-tv__list">
        {(data?.items ?? []).map((r) => (
          <li key={r.id} className={`fkss-tv__item fkss-tv__item--${PRIORITY_CLASS[r.priority] ?? "blue"}${r.acknowledged ? "" : " is-waiting"}`}>
            <span className="fkss-tv__ref">{r.reference}</span>
            <span className="fkss-tv__type">{r.kind === "ticket" ? "Support ticket" : r.kind === "service_request" ? "Service request" : r.type}</span>
            <span className="fkss-tv__subj">{r.subject}</span>
            <span className="fkss-tv__prio">{r.priority}</span>
            <span className="fkss-tv__time">
              {new Date(r.submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · waiting {waited(r.submittedAt, now)}
            </span>
            <span className="fkss-tv__state">
              {r.acknowledged ? "Acknowledged" : "Awaiting acknowledgment"}
              {r.overdue ? " · OVERDUE" : ""} · {r.assigned ? "Assigned" : "Unassigned"}
            </span>
          </li>
        ))}
        {data && !data.items.length && <li className="fkss-tv__empty">No open incoming request.</li>}
      </ul>
      <footer className="fkss-tv__foot">Read-only display. Customer details, contacts, files and account access are never shown here.</footer>
    </div>
  );
}
