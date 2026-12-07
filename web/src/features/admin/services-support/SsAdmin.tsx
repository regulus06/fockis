/**
 * App Admin Center → Platform Services & Support Center (/admin/services-support).
 * Official Fockis (platform) support only — independent from organization
 * support. Every page shows only what the admin's platform permissions
 * allow; the API checks them again.
 */

import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import {
  BookOpenText,
  Briefcase,
  CalendarCheck2,
  CalendarClock,
  Presentation,
  CalendarDays,
  ClipboardList,
  Download,
  FileText,
  Headset,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  MonitorPlay,
  Mail,
  MessageSquareText,
  Paperclip,
  PenSquare,
  Send,
  UserPlus,
  Users,
} from "lucide-react";

import { Card, Pill, PriorityPill, SmEmpty, SmError, SmLoading, formatDateTime, timeAgo, useAdminQuery, type Tone } from "../support/components/SmParts";
import { KIND_LABEL, errText, ssAdminApi, ssAvailApi, type CaseRow } from "../../services-support/ssApi";
import { SsCaseAppointment } from "./SsAvailability";
import { SsCaseAccess, SsCaseTeam, SsDashboardTop } from "./SsTeam";
import { SsInsights } from "./SsInsights";
import "../support/styles/SupportMod.scss";
import "./ssAdmin.scss";

export const BASE = "/admin/services-support";
export type Perms = Record<string, boolean>;
interface Ctx {
  perms: Perms;
  helpContent: boolean;
  me: { id: string; superAdmin: boolean };
}
export const useSsAdmin = () => useOutletContext<Ctx>();

const NAV: { to: string; label: string; icon: typeof LayoutGrid; perm: string; end?: boolean }[] = [
  { to: BASE, label: "Overview", icon: LayoutGrid, perm: "view", end: true },
  { to: `${BASE}/cases`, label: "All Requests", icon: ClipboardList, perm: "view", end: true },
  { to: `${BASE}/cases?kind=service_request`, label: "Professional Service Requests", icon: Briefcase, perm: "view" },
  { to: `${BASE}/cases?kind=ticket`, label: "Fockis Support Tickets", icon: Headset, perm: "view" },
  { to: `${BASE}/cases?kind=consultation`, label: "Consultations", icon: CalendarClock, perm: "view" },
  { to: `${BASE}/cases?kind=consultation&demo=1`, label: "Demonstration Requests", icon: Presentation, perm: "view" },
  { to: `${BASE}/cases?kind=contact`, label: "Contact Inquiries", icon: Mail, perm: "view" },
  { to: `${BASE}/appointments`, label: "Appointments", icon: CalendarCheck2, perm: "view" },
  { to: `${BASE}/availability`, label: "Availability & Schedule", icon: CalendarDays, perm: "view" },
  { to: `${BASE}/follow-ups`, label: "Follow-ups", icon: CalendarClock, perm: "view" },
  { to: `${BASE}/requests/new`, label: "New Service Request", icon: PenSquare, perm: "create_request" },
  { to: `${BASE}/tickets/new`, label: "New Support Ticket", icon: PenSquare, perm: "create_ticket" },
  { to: `${BASE}/drafts`, label: "My Drafts", icon: FileText, perm: "view" },
  { to: `${BASE}/live`, label: "Live Operations Display", icon: MonitorPlay, perm: "view" },
  { to: `${BASE}/customers/new`, label: "Register Customer Information", icon: UserPlus, perm: "customers" },
  { to: `${BASE}/customers`, label: "Customer Records & Field Visits", icon: Users, perm: "view", end: true },
  { to: `${BASE}/services`, label: "Service Catalog", icon: Briefcase, perm: "view" },
  { to: `${BASE}/page-editor`, label: "Public Page Editor", icon: LayoutTemplate, perm: "page_edit" },
  { to: `${BASE}/faqs`, label: "FAQ Management", icon: MessageSquareText, perm: "page_edit" },
];

export function SsAdminLayout() {
  const me = useAdminQuery(() => ssAdminApi.me(), []);
  const [params] = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);
  if (me.loading && !me.data) return <SmLoading />;
  if (me.error) return <SmError message={me.error} onRetry={me.refetch} />;
  const perms = me.data!.permissions;
  if (!Object.values(perms).some(Boolean)) {
    return <SmEmpty icon={<Lock size={24} />} title="No access" text="The Platform Services & Support Center needs a services_support permission. Organization roles do not give access." />;
  }
  const kind = params.get("kind");
  return (
    <div className="fksm fkss">
      <header className="fksm-banner fksm-banner--compact">
        <Headset className="fksm-banner__icon" size={34} strokeWidth={2.2} aria-hidden="true" />
        <div className="fksm-banner__text">
          <h1>Fockis Support Admin Center</h1>
          <p>Service requests, support tickets, appointments, the service catalog and customer records — official Fockis support, separate from organization support.</p>
        </div>
        <Link to="/support" target="_blank" className="fksm-btn fksm-btn--secondary">
          View public page
        </Link>
      </header>
      <div className="fksm-body fkss-body">
        <button type="button" className="fkss-navtoggle" aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>
          <LayoutGrid size={17} aria-hidden="true" /> {navOpen ? "Hide menu" : "Services & Support menu"}
        </button>
        <nav className={`fksm-subnav${navOpen ? " is-open" : ""}`} aria-label="Services & Support" onClick={() => setNavOpen(false)}>
          {NAV.filter((n) => perms[n.perm]).map((n) => {
            const [path, qs] = n.to.split("?");
            const k = qs ? new URLSearchParams(qs).get("kind") : null;
            const isDemo = qs ? new URLSearchParams(qs).get("demo") === "1" : false;
            return (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive && (k ? kind === k && isDemo === (params.get("demo") === "1") : !kind || !n.to.includes("/cases")) ? "is-active" : "")}>
                <n.icon size={17} aria-hidden="true" /> {n.label}
                {path === "" && null}
              </NavLink>
            );
          })}
          {me.data!.helpContent && (
            <NavLink to="/admin/support/articles">
              <BookOpenText size={17} aria-hidden="true" /> Help Center Management
            </NavLink>
          )}
        </nav>
        <main className="fksm-main">
          <Outlet context={{ perms, helpContent: me.data!.helpContent, me: { id: me.data!.id, superAdmin: me.data!.superAdmin } }} />
        </main>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- helpers */

const STATUS_TONE: Record<string, Tone> = {
  draft: "gray",
  new: "blue",
  open: "blue",
  requested: "blue",
  under_review: "purple",
  assigned: "purple",
  contacted: "teal",
  in_progress: "teal",
  confirmed: "teal",
  rescheduled: "teal",
  awaiting_information: "amber",
  awaiting_customer: "amber",
  awaiting_approval: "amber",
  awaiting_technical: "purple",
  escalated: "red",
  reopened: "red",
  on_hold: "gray",
  quote_prepared: "purple",
  consultation_scheduled: "teal",
  completed: "green",
  resolved: "green",
  answered: "green",
  closed: "gray",
  cancelled: "gray",
  no_show: "gray",
};
export function SsStatus({ status, label }: { status: string; label: string }) {
  return <Pill tone={STATUS_TONE[status] ?? "gray"}>{label}</Pill>;
}

export function CasesTable({ rows, onOpen, select }: { rows: CaseRow[]; onOpen: (id: string) => void; select?: { ids: Set<string>; toggle: (id: string) => void } }) {
  return (
    <div className="fksm-table-wrap">
      <table className="fksm-table fksm-table--cards">
        <thead>
          <tr>
            {select && <th aria-label="Select" />}
            <th>Reference</th>
            <th>Customer</th>
            <th>Request</th>
            <th>Source</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Assigned</th>
            <th>Submitted</th>
            <th>Last activity</th>
            <th>Follow-up</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="is-clickable" onClick={() => onOpen(r.id)}>
              {select && (
                <td onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" aria-label={`Select ${r.reference}`} checked={select.ids.has(r.id)} onChange={() => select.toggle(r.id)} />
                </td>
              )}
              <td>
                <span className="fksm-subject">
                  <strong>
                    {r.staffUnread && <span className="fkss-dot" aria-label="New activity" />}
                    {r.reference}
                  </strong>
                  <span>{KIND_LABEL[r.kind]}</span>
                </span>
              </td>
              <td>
                <span className="fksm-subject">
                  <strong>{r.customer}</strong>
                  <span>{[r.organization, r.country].filter(Boolean).join(" · ") || r.email}</span>
                </span>
              </td>
              <td>
                <span className="fksm-subject">
                  <strong title={r.title}>{r.title}</strong>
                  <span>{r.what}</span>
                </span>
              </td>
              <td className="fksm-muted">{r.source.replace(/_/g, " ")}</td>
              <td>
                <PriorityPill priority={r.priority} />
              </td>
              <td>
                <SsStatus status={r.status} label={r.statusLabel} />
              </td>
              <td>{r.assignedName || <span className="fksm-muted">Unassigned</span>}</td>
              <td className="fksm-date">{formatDateTime(r.createdAt)}</td>
              <td className="fksm-date">{timeAgo(r.lastActivityAt)}</td>
              <td className="fksm-date">{r.kind === "consultation" && r.startsAt ? formatDateTime(r.startsAt) : r.followUpAt ? formatDateTime(r.followUpAt) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------ overview */

export function SsOverviewPage() {
  const navigate = useNavigate();
  const [range, setRange] = useState({ from: "", to: "" });
  const q = useAdminQuery(() => ssAdminApi.overview(range), [range.from, range.to]);
  if (q.loading && !q.data) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  const d = q.data!;
  const s = d.stats;
  const stats: [string, number | string, Tone, string][] = [
    ["Service requests", s.serviceRequests, "blue", `${BASE}/cases?kind=service_request`],
    ["New service requests", s.newServiceRequests, "blue", `${BASE}/cases?kind=service_request&status=new`],
    ["Open tickets", s.openTickets, "purple", `${BASE}/cases?kind=ticket&status=open`],
    ["Urgent tickets", s.urgentTickets, "red", `${BASE}/cases?kind=ticket&priority=urgent&status=open`],
    ["Unassigned", s.unassigned, "amber", `${BASE}/cases?assigned=none&status=open`],
    ["In progress", s.inProgress, "teal", `${BASE}/cases?status=in_progress`],
    ["Awaiting customer", s.awaitingCustomer, "amber", `${BASE}/cases?status=open`],
    ["Completed services", s.completedServices, "green", `${BASE}/cases?kind=service_request&status=completed`],
    ["Resolved tickets", s.resolvedTickets, "green", `${BASE}/cases?kind=ticket&status=resolved`],
    ["Today's appointments", s.todaysAppointments ?? 0, "blue", `${BASE}/appointments`],
    ["Upcoming appointments", s.upcomingAppointments ?? 0, "teal", `${BASE}/appointments`],
    ["Appointments to confirm", s.pendingAppointments ?? 0, "amber", `${BASE}/appointments`],
    ["Upcoming consultations", s.upcomingConsultations, "teal", `${BASE}/follow-ups`],
    ["Overdue follow-ups", s.overdueFollowUps, "red", `${BASE}/cases?followUp=overdue`],
    ["Avg. first response", s.avgFirstResponseHours === null ? "—" : `${s.avgFirstResponseHours} h`, "gray", `${BASE}/cases`],
    ["Avg. resolution", s.avgResolutionHours === null ? "—" : `${s.avgResolutionHours} h`, "gray", `${BASE}/cases`],
    ["Satisfaction", s.satisfaction === null ? "—" : `${s.satisfaction}/5 (${s.ratings})`, "green", `${BASE}/cases`],
  ];
  const block = (title: string, rows: CaseRow[], empty: string) => (
    <Card title={title}>
      {rows.length ? (
        <ul className="fkss-mini">
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => navigate(`${BASE}/cases/${r.id}`)}>
                <b>{r.reference}</b> <span>{r.title}</span>
                <SsStatus status={r.status} label={r.statusLabel} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fksm-muted">{empty}</p>
      )}
    </Card>
  );
  return (
    <>
      <SsDashboardTop stats={s} />
      <SsInsights insights={d.insights} />
      <h2 className="fkss-h2">Queues &amp; statistics</h2>
      <div className="fksm-filters">
        <label>
          From <input className="fksm-input" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </label>
        <label>
          To <input className="fksm-input" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </label>
        <span className="fksm-muted">
          Totals for {d.range.from} → {d.range.to}; queues show what is open now.
        </span>
      </div>
      <div className="fkss-stats">
        {stats.map(([l, v, tone, to]) => (
          <Link key={l} to={to} className={`fkss-stat fkss-stat--${tone}`}>
            <b>{v}</b>
            <span>{l}</span>
          </Link>
        ))}
      </div>
      <div className="fkss-two">
        {block("Priority queue", d.priorityQueue, "No urgent or high-priority request.")}
        {block("Unassigned", d.unassignedQueue, "Everything is assigned.")}
        {block("Recent service requests", d.recentRequests, "No service request yet.")}
        {block("Recent support tickets", d.recentTickets, "No ticket yet.")}
        {block("Consultations", d.appointments, "No consultation.")}
        {block("Recent customer messages", d.recentMessages, "No unread customer message.")}
      </div>
    </>
  );
}

/* --------------------------------------------------------------- lists */

export function SsCasesPage() {
  const { perms } = useSsAdmin();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = Object.fromEntries(params.entries());
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== "page") n.delete("page");
    setParams(n);
  };
  const list = useAdminQuery(() => ssAdminApi.cases(q), [params.toString()]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState({ assignedTo: "", status: "" });
  const [msg, setMsg] = useState("");
  const toggle = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  };
  async function applyBulk() {
    try {
      const r = await ssAdminApi.bulk({ ids: [...sel], ...(bulk.assignedTo ? { assignedTo: bulk.assignedTo === "none" ? null : bulk.assignedTo } : {}), ...(bulk.status ? { status: bulk.status } : {}) });
      setMsg(`${r.updated} updated${r.skipped ? `, ${r.skipped} skipped (status not available for that kind)` : ""}.`);
      setSel(new Set());
      void list.refetch();
    } catch (e) {
      setMsg(errText(e, "The bulk change failed."));
    }
  }
  const title = q.demo === "1" ? "Demonstration Requests" : q.kind ? `${KIND_LABEL[q.kind as keyof typeof KIND_LABEL]}s` : "All requests";
  const dc = list.data?.demoCounts;
  return (
    <Card
      title={title}
      action={
        <div className="fksm-row">
          {perms.export && (
            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void ssAdminApi.exportCases(q)}>
              <Download size={15} aria-hidden="true" /> Export CSV
            </button>
          )}
          {perms.manage && (
            <Link className="fksm-btn fksm-btn--primary fksm-btn--sm" to={`${BASE}/new/${q.kind === "ticket" ? "ticket" : "service_request"}`}>
              New
            </Link>
          )}
        </div>
      }
    >
      {q.demo === "1" && (
        <div className="fkss-democounts">
          <p className="fksm-muted">
            Sent from the Fockis Organizations Showcase (Request a Demonstration). Confirm a time, add a Fockis Meeting link, assign a presenter, record notes and schedule a follow-up from each request.
          </p>
          {dc && (
            <div className="fkss-democounts__grid">
              {(
                [
                  ["Total requests", dc.total, ""],
                  ["New (requested)", dc.requested, "requested"],
                  ["Confirmed", dc.confirmed, "confirmed"],
                  ["Upcoming", dc.upcoming, ""],
                  ["Completed", dc.completed, "completed"],
                  ["Cancelled / no-show", dc.cancelled, "cancelled"],
                  ["With follow-up", dc.followUp, ""],
                ] as [string, number, string][]
              ).map(([label, n, st]) => (
                <button key={label} type="button" className={"fkss-democount" + (st && q.status === st ? " is-on" : "")} onClick={() => (st ? set("status", q.status === st ? "" : st) : label === "With follow-up" ? set("followUp", q.followUp ? "" : "scheduled") : undefined)}>
                  <strong>{n}</strong>
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="fksm-filters">
        <input className="fksm-input fksm-search" placeholder="Reference, name, email, phone, organization…" defaultValue={q.q ?? ""} onKeyDown={(e) => e.key === "Enter" && set("q", (e.target as HTMLInputElement).value)} aria-label="Search" />
        <select className="fksm-select" value={q.kind ?? ""} onChange={(e) => set("kind", e.target.value)} aria-label="Type">
          <option value="">All types</option>
          {Object.entries(KIND_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select className="fksm-select" value={q.status ?? ""} onChange={(e) => set("status", e.target.value)} aria-label="Status">
          <option value="">Any status (no drafts)</option>
          <option value="open">Still open</option>
          <option value="final">Finished</option>
          <option value="draft">Drafts</option>
          <option value="new">New</option>
          <option value="in_progress">In progress</option>
          <option value="awaiting_customer">Awaiting customer</option>
          <option value="resolved">Resolved</option>
          <option value="completed">Completed</option>
        </select>
        <select className="fksm-select" value={q.priority ?? ""} onChange={(e) => set("priority", e.target.value)} aria-label="Priority">
          <option value="">Any priority</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="normal">Normal</option>
          <option value="low">Low</option>
        </select>
        <select className="fksm-select" value={q.assigned ?? ""} onChange={(e) => set("assigned", e.target.value)} aria-label="Assigned">
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
          {(list.data?.staff ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select className="fksm-select" value={q.source ?? ""} onChange={(e) => set("source", e.target.value)} aria-label="Source">
          <option value="">Any source</option>
          {["public_website", "fockis_app", "physical_visit", "telephone", "email", "whatsapp", "referral", "admin_registration", "other"].map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <input className="fksm-input" placeholder="Country" defaultValue={q.country ?? ""} onKeyDown={(e) => e.key === "Enter" && set("country", (e.target as HTMLInputElement).value)} aria-label="Country" />
        <select className="fksm-select" value={`${q.sort ?? "lastActivityAt"}:${q.dir ?? "desc"}`} onChange={(e) => {
          const [s, d] = e.target.value.split(":");
          const n = new URLSearchParams(params);
          n.set("sort", s);
          n.set("dir", d);
          setParams(n);
        }} aria-label="Sort">
          <option value="lastActivityAt:desc">Latest activity</option>
          <option value="createdAt:desc">Newest</option>
          <option value="createdAt:asc">Oldest</option>
          <option value="followUpAt:asc">Next follow-up</option>
          <option value="reference:asc">Reference</option>
        </select>
      </div>
      {perms.manage && sel.size > 0 && (
        <div className="fkss-bulk">
          <b>{sel.size} selected</b>
          <select className="fksm-select" value={bulk.assignedTo} onChange={(e) => setBulk({ ...bulk, assignedTo: e.target.value })} aria-label="Assign to">
            <option value="">Assign to…</option>
            <option value="none">Unassign</option>
            {(list.data?.staff ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select className="fksm-select" value={bulk.status} onChange={(e) => setBulk({ ...bulk, status: e.target.value })} aria-label="Status">
            <option value="">Status…</option>
            {["under_review", "in_progress", "on_hold", "completed", "closed", "resolved", "awaiting_technical", "escalated"].map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={!bulk.assignedTo && !bulk.status} onClick={() => void applyBulk()}>
            Apply
          </button>
        </div>
      )}
      {msg && <p className="fksm-notice fksm-notice--info">{msg}</p>}
      {list.loading && !list.data ? (
        <SmLoading />
      ) : list.error ? (
        <SmError message={list.error} onRetry={list.refetch} />
      ) : !list.data?.items.length ? (
        <SmEmpty icon={<ClipboardList size={24} />} title="Nothing here" text="No request matches these filters." />
      ) : (
        <>
          <CasesTable rows={list.data.items} onOpen={(id) => navigate(`${BASE}/cases/${id}`)} select={perms.manage ? { ids: sel, toggle } : undefined} />
          <div className="fksm-pager">
            <span className="fksm-muted">
              Page {list.data.page} · {list.data.total} total
            </span>
            <span>
              <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={list.data.page <= 1} onClick={() => set("page", String(list.data!.page - 1))}>
                Previous
              </button>{" "}
              <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={list.data.page * list.data.pageSize >= list.data.total} onClick={() => set("page", String(list.data!.page + 1))}>
                Next
              </button>
            </span>
          </div>
        </>
      )}
    </Card>
  );
}

export function SsFollowUpsPage() {
  const navigate = useNavigate();
  const follow = useAdminQuery(() => ssAdminApi.cases({ followUp: "scheduled", status: "open", sort: "followUpAt", dir: "asc", pageSize: 100 }), []);
  const consult = useAdminQuery(() => ssAdminApi.cases({ kind: "consultation", status: "open", pageSize: 100 }), []);
  const customers = useAdminQuery(() => ssAdminApi.customers({ followUp: "overdue" }), []);
  const now = Date.now();
  return (
    <>
      <Card title="Follow-ups" icon={<CalendarClock size={18} aria-hidden="true" />}>
        {follow.loading && !follow.data ? (
          <SmLoading />
        ) : !follow.data?.items.length ? (
          <p className="fksm-muted">No follow-up scheduled. Set one on a request.</p>
        ) : (
          <ul className="fkss-mini">
            {follow.data.items.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => navigate(`${BASE}/cases/${r.id}`)}>
                  <b className={r.followUpAt && new Date(r.followUpAt).getTime() < now ? "fkss-overdue" : ""}>{formatDateTime(r.followUpAt)}</b>
                  <span>
                    {r.reference} · {r.customer} · {r.title}
                  </span>
                  <span className="fksm-muted">{r.assignedName || "Unassigned"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Consultations" icon={<CalendarClock size={18} aria-hidden="true" />}>
        {!consult.data?.items.length ? (
          <p className="fksm-muted">No open consultation.</p>
        ) : (
          <ul className="fkss-mini">
            {[...consult.data.items]
              .sort((a, b) => String(a.startsAt ?? "9").localeCompare(String(b.startsAt ?? "9")))
              .map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => navigate(`${BASE}/cases/${r.id}`)}>
                    <b>{r.startsAt ? formatDateTime(r.startsAt) : "To confirm"}</b>
                    <span>
                      {r.reference} · {r.customer} · {r.title}
                    </span>
                    <SsStatus status={r.status} label={r.statusLabel} />
                  </button>
                </li>
              ))}
          </ul>
        )}
      </Card>
      <Card title="Customer records with an overdue follow-up" icon={<Users size={18} aria-hidden="true" />}>
        {!customers.data?.items.length ? (
          <p className="fksm-muted">None.</p>
        ) : (
          <ul className="fkss-mini">
            {customers.data.items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => navigate(`${BASE}/customers/${c.id}`)}>
                  <b className="fkss-overdue">{formatDateTime(c.followUpAt)}</b>
                  <span>
                    {c.name || c.organization} · {c.phone || c.email}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/* --------------------------------------------------------------- detail */

export function SsCasePage() {
  const { perms, me } = useSsAdmin();
  const { id = "" } = useParams<{ id: string }>();
  const q = useAdminQuery(() => ssAdminApi.get(id), [id]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [reply, setReply] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [st, setSt] = useState({ status: "", publicNote: "", privateReason: "" });
  const [consult, setConsult] = useState({ startsAt: "", durationMinutes: 30, meetingLink: "", location: "" });
  const [link, setLink] = useState("");
  const staff = useAdminQuery(() => ssAdminApi.cases({ pageSize: 10 }).then((r) => r.staff), []);
  // With online booking on, appointments go through Availability & Schedule only (one booking system).
  const booking = useAdminQuery(() => ssAvailApi.settings().then((x) => x.settings.enabled).catch(() => false), []);
  const c = q.data;
  useEffect(() => {
    if (!c) return;
    setSt({ status: c.status, publicNote: "", privateReason: "" });
    setConsult({ startsAt: c.consultation?.startsAt ? new Date(c.consultation.startsAt).toISOString().slice(0, 16) : "", durationMinutes: c.consultation?.durationMinutes ?? 30, meetingLink: c.consultation?.meetingLink ?? "", location: c.consultation?.location ?? "" });
  }, [c]);
  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    setErr("");
    try {
      const r = await f();
      if (r && typeof r === "object" && "reference" in (r as object)) q.setData(r as typeof c);
      else void q.refetch();
    } catch (e) {
      setErr(errText(e, "That did not work."));
    } finally {
      setBusy("");
    }
  };
  const openFile = async (key: string) => {
    const r = await ssAdminApi.file(id, key);
    window.open(r.url, "_blank", "noopener,noreferrer");
  };
  const facts = useMemo(() => {
    if (!c) return [];
    const e = c.entity ?? {};
    const t = c.ticket ?? {};
    return [
      ["Customer", `${c.contact?.firstName ?? ""} ${c.contact?.lastName ?? ""}`.trim()],
      ["Email", c.contact?.email],
      ["Phone", c.contact?.phone],
      ["WhatsApp", c.contact?.whatsapp],
      ["Language", c.contact?.language],
      ["Contact method", `${c.contact?.contactMethod ?? ""} ${c.contact?.contactTime ? `· ${c.contact.contactTime}` : ""}`],
      ["Customer type", e.customerType],
      ["Business / organization", e.name],
      ["Category", e.category],
      ["Representative", [e.representative, e.position].filter(Boolean).join(", ")],
      ["Fockis page", e.fockisPage],
      ["Website", e.website],
      ["Social", (e.social ?? []).join(" ")],
      ["Address", [e.street, e.city, e.region, e.postalCode, e.country].filter(Boolean).join(", ")],
      ["Services", (c.services ?? []).join(", ")],
      ["Expected completion", c.expectedDate],
      ["Budget", c.budget],
      ["Platform", t.platform],
      ["Issue category", t.category],
      ["Page", t.pageUrl],
      ["Started", t.startedOn],
      ["Customer urgency", c.kind === "ticket" ? c.customerUrgency : ""],
      ["Affected module", t.module?.replace(/_/g, " ")],
      ["Affected page", t.affectedPage],
      ["Frequency / impact", [t.frequency, t.impact && `impact ${t.impact}`].filter(Boolean).join(" · ").replace(/_/g, " ")],
      ["Device", [t.device, t.os, t.browser, t.appVersion].filter(Boolean).join(" · ").replace(/_/g, " ")],
      ["Internal platform problem", c.internal ? "Yes — no customer email" : ""],
      ["Expected delivery", c.details?.deliveryDate],
      ["Budget currency", c.budget ? c.currency : ""],
      ["Department", c.department?.replace(/_/g, " ")],
      ["Follow-up", c.followUp?.timeZone || c.followUp?.consultationRequired ? [c.followUp.method, c.followUp.timeZone, c.followUp.consultationRequired ? "consultation required" : ""].filter(Boolean).join(" · ") : ""],
      ["Affected entity (reference only)", c.affected ? `${c.affected.type} ${c.affected.id}` : ""],
      ["Source", c.source?.replace(/_/g, " ")],
      ["Visit", [c.visit?.date, c.visit?.location].filter(Boolean).join(" · ")],
      ["Submitted by staff", c.submittedBy],
      ["Fockis account", c.requester?.name],
      ["Customer record", c.customer ? c.customer.name : ""],
      ["Consent to contact", c.consent?.contact ? `Yes (${formatDateTime(c.consent.at)})` : "No"],
      [
        "Consent record",
        c.consent?.items?.length
          ? `${c.consent.items.filter((i: { accepted: boolean }) => i.accepted).length} of ${c.consent.items.length} statements accepted · wording version ${c.consent.version} · ${String(c.consent.method ?? "").replace(/_/g, " ")}`
          : "",
      ],
      ["Marketing consent", c.consent?.items?.length ? (c.consent.marketing ? "Yes (optional box checked)" : "No") : ""],
    ].filter(([, v]) => v);
  }, [c]);
  if (q.loading && !c) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!c) return null;
  return (
    <div className="fksm-detail">
      <Link to={`${BASE}/cases?kind=${c.kind}`} className="fksm-back">
        ← {KIND_LABEL[c.kind as keyof typeof KIND_LABEL]}s
      </Link>
      <div className="fksm-detail-head">
        <div>
          <h2>
            {c.reference} — {c.title}
          </h2>
          <div className="fksm-detail-head__meta">
            <SsStatus status={c.status} label={c.statusLabel} /> <PriorityPill priority={c.priority} /> <span className="fksm-muted">Submitted {formatDateTime(c.createdAt)}</span>
          </div>
        </div>
        {c.status === "draft" && perms.manage && (
          <button type="button" className="fksm-btn fksm-btn--primary" disabled={Boolean(busy)} onClick={() => void run("submit", () => ssAdminApi.submitDraft(id))}>
            <Send size={16} aria-hidden="true" /> Submit on behalf of the customer
          </button>
        )}
      </div>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      <div className="fkss-detail">
        <div className="fkss-detail__main">
          <Card title="Request">
            {c.description && <p className="fksm-prose">{c.description}</p>}
            {[
              ["Objectives", c.objectives],
              ["Existing problems", c.problems],
              ["Additional requirements", c.requirements],
              ["Steps to reproduce", c.ticket?.steps],
              ["Expected", c.ticket?.expected],
              ["Actual", c.ticket?.actual],
              ["Error message", c.ticket?.errorMessage],
              ["Custom service", c.customService],
              ["Requested features", c.details?.features],
              ["Design preferences", [c.details?.design, c.details?.colors && `Colors: ${c.details.colors}`].filter(Boolean).join(" · ")],
              ["Existing website / Fockis page", [c.details?.existingWebsite, c.details?.existingPage].filter(Boolean).join(" · ")],
              ["Additional instructions", c.details?.instructions],
              ["Technical observations (staff)", c.technical?.observations],
              ["Troubleshooting already performed (staff)", c.technical?.troubleshooting],
              ["Investigation requirements (staff)", c.technical?.investigation],
              ["Resolution", c.resolution],
            ]
              .filter(([, v]) => v)
              .map(([l, v]) => (
                <div key={l} className="fkss-block">
                  <b>{l}</b>
                  <p className="fksm-prose">{v}</p>
                </div>
              ))}
            {c.ticket?.diagnostics && (
              <p className="fksm-muted">
                Diagnostics: {Object.entries(c.ticket.diagnostics)
                  .filter(([, v]) => v)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(" · ")}
              </p>
            )}
            {c.attachments.length > 0 && (
              <ul className="fkss-files">
                {c.attachments.map((a: { key: string; name: string; visibleToCustomer: boolean }) => (
                  <li key={a.key}>
                    <button type="button" onClick={() => void openFile(a.key)}>
                      <Paperclip size={14} aria-hidden="true" /> {a.name}
                    </button>
                    {!a.visibleToCustomer && <Pill tone="gray">Staff only</Pill>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Conversation with the customer" icon={<MessageSquareText size={18} aria-hidden="true" />}>
            <div className="fksm-thread">
              {c.messages.length === 0 && <p className="fksm-muted">No message yet.</p>}
              {c.messages.map((m: { id: string; author: string; name: string; body: string; createdAt: string; attachments: { key: string; name: string }[] }) => (
                <div key={m.id} className={`fksm-msg fksm-msg--${m.author === "agent" ? "agent" : "user"}`}>
                  <div className="fksm-msg__bubble">
                    {m.body}
                    {m.attachments.length > 0 && (
                      <ul className="fkss-files">
                        {m.attachments.map((a) => (
                          <li key={a.key}>
                            <button type="button" onClick={() => void openFile(a.key)}>
                              <Paperclip size={14} aria-hidden="true" /> {a.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="fksm-msg__meta">
                    {m.name} · {formatDateTime(m.createdAt)}
                  </div>
                </div>
              ))}
            </div>
            {perms.reply && c.status !== "draft" && (
              <div className="fksm-composer">
                <textarea className="fksm-input" rows={3} placeholder="Reply to the customer (emailed and shown on their tracking page)" value={reply} onChange={(e) => setReply(e.target.value)} />
                <div className="fksm-composer__foot">
                  <label className="fksm-btn fksm-btn--secondary fksm-btn--sm">
                    <Paperclip size={14} aria-hidden="true" /> {files.length ? `${files.length} file(s)` : "Attach"}
                    <input type="file" multiple hidden onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 8))} />
                  </label>
                  <span className="fksm-row">
                    <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy) || !reply.trim()} onClick={() => void run("ask", async () => { const r = await ssAdminApi.reply(id, reply, files, true); setReply(""); setFiles([]); return r; })}>
                      Ask for information
                    </button>
                    <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={Boolean(busy) || (!reply.trim() && !files.length)} onClick={() => void run("reply", async () => { const r = await ssAdminApi.reply(id, reply, files, false); setReply(""); setFiles([]); return r; })}>
                      <Send size={14} aria-hidden="true" /> Send reply
                    </button>
                  </span>
                </div>
              </div>
            )}
          </Card>
          {c.notes !== null && (
            <Card title="Private internal notes" icon={<Lock size={18} aria-hidden="true" />}>
              <p className="fksm-muted">Never shown, emailed or notified to the customer.</p>
              <ul className="fksm-notes">
                {c.notes.map((n: { id: string; body: string; author: string; createdAt: string }) => (
                  <li key={n.id}>
                    <p>{n.body}</p>
                    <span className="fksm-muted">
                      {n.author} · {formatDateTime(n.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="fksm-composer">
                <textarea className="fksm-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a private note" />
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy) || note.trim().length < 2} onClick={() => void run("note", async () => { const r = await ssAdminApi.note(id, note); setNote(""); return r; })}>
                  Add note
                </button>
              </div>
            </Card>
          )}
          <Card title="History">
            <ol className="fksm-timeline">
              {c.history.map((h: { to: string; label: string; by: string; publicNote: string; privateReason?: string; at: string }, i: number) => (
                <li key={i}>
                  <b>{h.label}</b> <span className="fksm-muted">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ""}</span>
                  {h.publicNote && <p>Customer sees: {h.publicNote}</p>}
                  {h.privateReason && <p className="fksm-muted">Private: {h.privateReason}</p>}
                </li>
              ))}
            </ol>
            {c.emails.length > 0 && (
              <>
                <h3 className="fkss-h3">Emails</h3>
                <ul className="fkss-mini">
                  {c.emails.map((e: { template: string; to: string; status: string; attempts: number; error: string; createdAt: string }, i: number) => (
                    <li key={i}>
                      <span>
                        {e.template.replace(/_/g, " ")} → {e.to}
                      </span>
                      <Pill tone={e.status === "sent" ? "green" : e.status === "failed" ? "red" : "amber"}>{e.status}</Pill>
                      <span className="fksm-muted">
                        {formatDateTime(e.createdAt)} · {e.attempts} attempt(s){e.error ? ` · ${e.error}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
        <aside className="fkss-detail__side">
          <SsCaseTeam c={c} onChange={() => void q.refetch()} />
          <SsCaseAppointment c={c} onChange={() => void q.refetch()} />
          <SsCaseAccess c={c} me={me} />
          {perms.manage && c.status !== "draft" && (
            <Card title="Status">
              <div className="fksm-stack">
                <select className="fksm-select" value={st.status} onChange={(e) => setSt({ ...st, status: e.target.value })} aria-label="Status">
                  {c.statuses
                    .filter((s: { id: string }) => s.id !== "draft")
                    .map((s: { id: string; label: string }) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                </select>
                <textarea className="fksm-input" rows={2} placeholder="Explanation for the customer (optional)" value={st.publicNote} onChange={(e) => setSt({ ...st, publicNote: e.target.value })} />
                <textarea className="fksm-input" rows={2} placeholder="Private reason (staff only)" value={st.privateReason} onChange={(e) => setSt({ ...st, privateReason: e.target.value })} />
                <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" disabled={Boolean(busy) || st.status === c.status} onClick={() => void run("status", () => ssAdminApi.update(id, st))}>
                  Update status
                </button>
              </div>
            </Card>
          )}
          {perms.manage && (
            <div id="handling">
            <Card title="Handling">
              <div className="fksm-stack">
                <label className="fksm-field">
                  <span>Assigned representative</span>
                  <select className="fksm-select" value={c.assignedTo ?? ""} onChange={(e) => void run("assign", () => ssAdminApi.update(id, { assignedTo: e.target.value || null }))}>
                    <option value="">Unassigned</option>
                    {(staff.data ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="fksm-field">
                  <span>Priority (customer said: {c.customerUrgency})</span>
                  <select className="fksm-select" value={c.priority} onChange={(e) => void run("prio", () => ssAdminApi.update(id, { priority: e.target.value }))}>
                    {["low", "normal", "high", "urgent"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="fksm-field">
                  <span>Next follow-up</span>
                  <input className="fksm-input" type="datetime-local" defaultValue={c.followUpAt ? new Date(c.followUpAt).toISOString().slice(0, 16) : ""} onBlur={(e) => e.target.value !== (c.followUpAt ? new Date(c.followUpAt).toISOString().slice(0, 16) : "") && void run("fu", () => ssAdminApi.update(id, { followUpAt: e.target.value ? new Date(e.target.value).toISOString() : null }))} />
                </label>
                <label className="fksm-field">
                  <span>Link a related request (reference)</span>
                  <span className="fksm-row">
                    <input className="fksm-input" placeholder="FK-ST-000000" value={link} onChange={(e) => setLink(e.target.value.toUpperCase())} />
                    <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={!link} onClick={() => void run("link", async () => { const r = await ssAdminApi.update(id, { linkReference: link }); setLink(""); return r; })}>
                      Link
                    </button>
                  </span>
                </label>
                {c.linked.length > 0 && (
                  <ul className="fkss-mini">
                    {c.linked.map((l: { id: string; reference: string; title: string }) => (
                      <li key={l.id}>
                        <Link to={`${BASE}/cases/${l.id}`}>{l.reference}</Link> {l.title}
                      </li>
                    ))}
                  </ul>
                )}
                {(c.kind === "ticket" || c.kind === "service_request") && (
                  <label className="fksm-field">
                    <span>Resolution details</span>
                    <textarea className="fksm-input" rows={2} defaultValue={c.resolution} onBlur={(e) => e.target.value !== c.resolution && void run("res", () => ssAdminApi.update(id, { resolution: e.target.value }))} />
                  </label>
                )}
                <label className="fksm-btn fksm-btn--secondary fksm-btn--sm">
                  <Paperclip size={14} aria-hidden="true" /> Add staff-only files / photos
                  <input type="file" multiple hidden accept="image/*,application/pdf,video/mp4,video/webm,video/quicktime,text/plain" capture="environment" onChange={(e) => e.target.files?.length && void run("files", () => ssAdminApi.addFiles(id, Array.from(e.target.files!), false))} />
                </label>
              </div>
            </Card>
            </div>
          )}
          {c.kind === "consultation" && perms.manage && !c.appointment && booking.data === false && (
            <Card title="Appointment">
              <p className="fksm-muted">
                Preferred: {c.consultation?.preferredDate} {c.consultation?.preferredTime} {c.consultation?.timeZone} · {c.consultation?.method?.replace(/_/g, " ")}
              </p>
              <div className="fksm-stack">
                <input className="fksm-input" type="datetime-local" value={consult.startsAt} onChange={(e) => setConsult({ ...consult, startsAt: e.target.value })} aria-label="Appointment time" />
                <input className="fksm-input" type="number" min={15} max={240} value={consult.durationMinutes} onChange={(e) => setConsult({ ...consult, durationMinutes: Number(e.target.value) })} aria-label="Duration in minutes" />
                <input className="fksm-input" placeholder="Meeting link (https://… or a Fockis Meeting page)" value={consult.meetingLink} onChange={(e) => setConsult({ ...consult, meetingLink: e.target.value })} />
                <input className="fksm-input" placeholder="Location (in person)" value={consult.location} onChange={(e) => setConsult({ ...consult, location: e.target.value })} />
                <button
                  type="button"
                  className="fksm-btn fksm-btn--primary fksm-btn--sm"
                  disabled={Boolean(busy) || !consult.startsAt}
                  onClick={() => void run("consult", () => ssAdminApi.update(id, { consultation: { ...consult, startsAt: new Date(consult.startsAt).toISOString() } }))}
                >
                  Confirm / reschedule
                </button>
                <p className="fksm-muted">The assigned representative cannot be booked twice at the same time.</p>
              </div>
            </Card>
          )}
          {c.feedback && (
            <Card title="Customer feedback">
              <p>
                {c.feedback.rating}/5 {c.feedback.comment && `— ${c.feedback.comment}`}
              </p>
            </Card>
          )}
          <Card title="Customer">
            <dl className="fkss-facts">
              {facts.map(([l, v]) => (
                <div key={String(l)}>
                  <dt>{l}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
            </dl>
            {c.customer && (
              <Link className="fksm-link" to={`${BASE}/customers/${c.customer.id}`}>
                <FileText size={14} aria-hidden="true" /> Open customer record
              </Link>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
