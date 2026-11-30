/**
 * ServicesSchedulesPage — /organizations/:organizationId/admin/schedules[/:tab]
 *
 * Services & Schedules inside the existing admin shell: branded header,
 * tabs in step with the sidebar sub-menu, and each section. Every number
 * comes from the server.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  Eye,
  History,
  LayoutGrid,
  List,
  Loader2,
  Megaphone,
  Monitor,
  Plus,
  Repeat,
  Settings,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";

import { useOrgAdmin } from "../../hooks/useOrgAdmin";
import { DAY_NAMES, DAY_SHORT, addDays, dayText, range, weekdayOf, ymdLabel } from "../../schedules/scheduleFormat";
import { iconFor } from "../../schedules/serviceIcons";
import { schedulesApi, type History as HistoryData, type Occurrence, type Options, type Overview, type ServiceSummary } from "../../schedules/schedulesApi";
import { PublicScheduleProvider, HeroScheduleCard, PublicTodayAtAGlance } from "../../schedules/public/PublicScheduleParts";
import AdminGate from "../../ui/AdminGate";
import { Alert, errorMessage } from "../../ui/orgUi";
import { OpeningHoursTab, ScheduleSettingsTab } from "./HoursAndSettings";
import ServiceWizard from "./ServiceWizard";
import { ActionsMenu, HowPill, OccurrenceDialog, PubPill, StatePill, Switch, AttendancePanel } from "./scheduleAdminParts";
import "../../styles/OrganizationAdminScreens.scss";
import "./schedulesAdmin.scss";

export const SCHEDULE_TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "create", label: "Create Service", icon: CalendarPlus },
  { id: "services", label: "Manage Services", icon: List },
  { id: "hours", label: "Opening Hours", icon: Clock },
  { id: "weekly", label: "Weekly Schedule", icon: CalendarDays },
  { id: "calendar", label: "Service Calendar", icon: CalendarRange },
  { id: "attendance", label: "Attendance", icon: ClipboardCheck },
  { id: "history", label: "Service History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
] as const;
type Tab = (typeof SCHEDULE_TABS)[number]["id"];

export default function ServicesSchedulesPage(): React.JSX.Element {
  const { organizationId = "", tab: tabParam, serviceId } = useParams<{ organizationId: string; tab?: string; serviceId?: string }>();
  const state = useOrgAdmin(organizationId);
  const navigate = useNavigate();
  const editing = Boolean(serviceId);
  const tab: Tab = editing ? "create" : (SCHEDULE_TABS.map((t) => t.id) as string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "overview";
  const root = `/organizations/${encodeURIComponent(organizationId)}/admin/schedules`;
  const [options, setOptions] = useState<Options | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const allowed = state.allowed === true && state.can("view_schedules");

  useEffect(() => {
    if (!allowed) return;
    const c = new AbortController();
    schedulesApi
      .options(organizationId, c.signal)
      .then((o) => !c.signal.aborted && setOptions(o))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Services & Schedules could not be loaded.")));
    return () => c.abort();
  }, [allowed, organizationId, tick]);

  const href = (id: Tab) => (id === "overview" ? root : `${root}/${id}`);
  const publicPath = `/organizations/${encodeURIComponent(organizationId)}/schedule`;

  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={root}>
      {() => {
        if (!state.can("view_schedules")) {
          return <Alert>You don't have permission to see Services &amp; Schedules. The owner can grant “View schedules” in Settings &amp; Roles.</Alert>;
        }
        if (err) return <Alert>{err}</Alert>;
        if (!options) return <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>;
        const banner = options.organization.bannerUrl;
        return (
          <div className="fsa">
            <header className={`fsa-hero${banner ? " fsa-hero--photo" : ""}`} style={banner ? { ["--fsa-banner" as string]: `url("${banner.replace(/"/g, "%22")}")` } : undefined}>
              <div className="fsa-hero__icon" aria-hidden="true">
                <CalendarDays />
              </div>
              <div className="fsa-hero__text">
                <h1>{options.wording.category === "faith" ? "Services & Schedules" : `${options.wording.plural} & Schedules`}</h1>
                <p>Create, manage and publish your regular {options.wording.plural.toLowerCase()} and schedules on your public page.</p>
              </div>
              <div className="fsa-hero__actions">
                <Link to={publicPath} target="_blank" className="fsa-btn fsa-btn--outline-light">
                  <ExternalLink aria-hidden="true" /> View on Public Page
                </Link>
                {options.can.create && (
                  <Link to={`${root}/create`} className="fsa-btn fsa-btn--gold fsa-btn--lg">
                    <Plus aria-hidden="true" /> Create {options.wording.singular}
                  </Link>
                )}
              </div>
            </header>

            <nav className="fsa-tabs" aria-label="Services & Schedules sections">
              {SCHEDULE_TABS.filter((t) => t.id !== "services").map((t) => (
                <NavLink key={t.id} to={href(t.id)} end={t.id === "overview"} className={() => "fsa-tab" + (tab === t.id ? " is-on" : "")} aria-current={tab === t.id ? "page" : undefined}>
                  <t.icon aria-hidden="true" /> {t.id === "create" ? `Create ${options.wording.singular}` : t.label}
                </NavLink>
              ))}
            </nav>

            {tab === "overview" && <OverviewTab organizationId={organizationId} options={options} root={root} />}
            {tab === "create" &&
              (options.can.create || (editing && options.can.edit) ? (
                <ServiceWizard key={serviceId ?? "new"} organizationId={organizationId} options={options} serviceId={serviceId} onDone={(id) => navigate(id ? `${root}/services?saved=${id}` : `${root}/services`)} />
              ) : (
                <Alert>You don't have permission to create services.</Alert>
              ))}
            {tab === "services" && <ManageServicesTab organizationId={organizationId} options={options} root={root} />}
            {tab === "hours" && <OpeningHoursTab organizationId={organizationId} options={options} />}
            {tab === "weekly" && <WeeklyTab organizationId={organizationId} options={options} root={root} />}
            {tab === "calendar" && <CalendarTab organizationId={organizationId} options={options} />}
            {tab === "attendance" && <AttendanceTab organizationId={organizationId} options={options} />}
            {tab === "history" && <HistoryTab organizationId={organizationId} options={options} />}
            {tab === "settings" && <ScheduleSettingsTab organizationId={organizationId} options={options} onSaved={() => setTick((x) => x + 1)} />}
          </div>
        );
      }}
    </AdminGate>
  );
}

/* ================================================================ overview */

function Stat({ icon: Icon, tone, value, label, sub }: { icon: typeof Users; tone: string; value: string | number; label: string; sub: string }) {
  return (
    <div className={`fsa-stat fsa-stat--${tone}`}>
      <span className="fsa-stat__icon" aria-hidden="true">
        <Icon />
      </span>
      <div>
        <b>{value}</b>
        <strong>{label}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
}

function OverviewTab({ organizationId, options, root }: { organizationId: string; options: Options; root: string }) {
  const [params, setParams] = useSearchParams();
  const q = { branch: params.get("branch") || undefined, department: params.get("department") || undefined, year: params.get("year") || undefined, from: params.get("from") || undefined, to: params.get("to") || undefined, service: params.get("service") || undefined };
  const [ov, setOv] = useState<Overview | null>(null);
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [upcoming, setUpcoming] = useState<Occurrence[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [msg, setMsg] = useState("");
  const refresh = useCallback(() => setTick((x) => x + 1), []);

  useEffect(() => {
    const c = new AbortController();
    schedulesApi.overview(organizationId, q, c.signal).then((x) => !c.signal.aborted && setOv(x)).catch((e) => !c.signal.aborted && setMsg(errorMessage(e, "Statistics could not be loaded.")));
    schedulesApi.services(organizationId, { branch: q.branch, department: q.department }, c.signal).then((x) => !c.signal.aborted && setServices(x.items)).catch(() => undefined);
    schedulesApi
      .occurrences(organizationId, { from: options.today, to: addDays(options.today, 30), branch: q.branch, department: q.department, publication: "published" }, c.signal)
      .then((x) => !c.signal.aborted && setUpcoming(x.items.filter((o) => new Date(o.endsAt).getTime() > Date.now()).slice(0, 8)))
      .catch(() => undefined);
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, params.toString(), tick]);

  const setFilter = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };

  async function toggle(s: ServiceSummary, on: boolean) {
    setMsg("");
    try {
      await schedulesApi.action(organizationId, s.id, on ? "publish" : "unpublish");
      refresh();
    } catch (e) {
      setMsg(errorMessage(e, "Could not change the publication."));
    }
  }

  const st = ov?.stats;
  const fmt = options.settings.timeFormat;
  const active = services.filter((s) => s.status !== "archived");
  const years = Array.from({ length: 6 }, (_, i) => String(Number(options.today.slice(0, 4)) - i));

  return (
    <>
      <div className="fsa-filters">
        {options.branches.length > 1 && (
          <select aria-label="Location" value={q.branch ?? ""} onChange={(e) => setFilter("branch", e.target.value)}>
            <option value="">All locations</option>
            {options.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {options.departments.length > 0 && (
          <select aria-label="Department or ministry" value={q.department ?? ""} onChange={(e) => setFilter("department", e.target.value)}>
            <option value="">All departments &amp; ministries</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Service" value={q.service ?? ""} onChange={(e) => setFilter("service", e.target.value)}>
          <option value="">All {options.wording.plural.toLowerCase()}</option>
          {active.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select aria-label="Year" value={q.year ?? ""} onChange={(e) => setFilter("year", e.target.value)}>
          <option value="">This year</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <input type="date" aria-label="From" value={q.from ?? ""} onChange={(e) => setFilter("from", e.target.value)} />
        <input type="date" aria-label="To" value={q.to ?? ""} onChange={(e) => setFilter("to", e.target.value)} />
      </div>
      {msg && <p className="fsa-alert">{msg}</p>}

      <div className="fsa-stats">
        <Stat icon={CalendarDays} tone="blue" value={st?.activeServices ?? "–"} label={`Active ${options.wording.plural}`} sub="Published on public page" />
        <Stat icon={CalendarClock} tone="green" value={st?.upcomingOccurrences ?? "–"} label="Upcoming Occurrences" sub="Next 30 days" />
        <Stat icon={Users} tone="purple" value={st?.upcomingRegistrations ?? "–"} label="Registrations" sub={`For upcoming ${options.wording.plural.toLowerCase()}`} />
        <Stat icon={TrendingUp} tone="gold" value={st ? (st.averageAttendance ?? "–") : "–"} label="Average Attendance" sub={st?.averageOver ? `Last ${st.averageOver} with attendance` : "No attendance recorded yet"} />
      </div>
      {st && (
        <div className="fsa-ministats">
          <span>Published <b>{st.published}</b></span>
          <span>Drafts <b>{st.drafts}</b></span>
          <span>Scheduled <b>{st.scheduled}</b></span>
          <span>Paused <b>{st.paused}</b></span>
          <span>Private <b>{st.private}</b></span>
          <span>Cancelled occurrences <b>{st.cancelledOccurrences}</b></span>
          <span>Completed <b>{st.completedOccurrences}</b></span>
          <span>Visitors <b>{st.totalVisitors}</b></span>
          <span>Online <b>{st.onlineParticipation}</b></span>
          <span>Invited guests <b>{st.invitedGuests}</b></span>
          <small>
            {ymdLabel(ov!.period.from, { month: "short", day: "numeric", year: "numeric" })} – {ymdLabel(ov!.period.to, { month: "short", day: "numeric", year: "numeric" })}
          </small>
        </div>
      )}

      <div className="fsa-main">
        <div className="fsa-col">
          <section className="fsa-card">
            <header className="fsa-card__head">
              <h2>
                <CalendarDays aria-hidden="true" /> {options.wording.singular} Schedule <small>(Published)</small>
              </h2>
              <Link to={`${root}/services`} className="fsa-more">
                Manage {options.wording.plural} <ArrowRight aria-hidden="true" />
              </Link>
            </header>
            <p className="fsa-muted">Your regular {options.wording.plural.toLowerCase()} and meeting times shown on the public page.</p>
            {active.length === 0 ? (
              <div className="fsa-empty">
                <p>No {options.wording.plural.toLowerCase()} yet.</p>
                {options.can.create && (
                  <Link to={`${root}/create`} className="fsa-btn fsa-btn--gold">
                    <Plus aria-hidden="true" /> Create {options.wording.singular}
                  </Link>
                )}
              </div>
            ) : (
              <ul className="fsa-svclist">
                {active.slice(0, 8).map((s) => {
                  const Icon = iconFor(s.icon);
                  return (
                    <li key={s.id}>
                      <span className="fsa-svclist__icon" aria-hidden="true">
                        <Icon />
                      </span>
                      <span className="fsa-svclist__name">
                        <strong>{s.name}</strong>
                        <small>{s.typeLabel || options.types.find((t) => t.key === s.type)?.label || ""}</small>
                      </span>
                      <span className="fsa-svclist__when">
                        <CalendarDays aria-hidden="true" />
                        <span>
                          {s.recurrenceText}
                          <small>{range(s.schedule.startTime, s.schedule.endTime, fmt)}</small>
                        </span>
                      </span>
                      <HowPill how={s.participation} />
                      {options.can.publish ? (
                        <Switch on={s.status === "published"} label={`Published: ${s.name}`} disabled={s.status === "archived"} onChange={(v) => void toggle(s, v)} />
                      ) : (
                        <PubPill status={s.status} />
                      )}
                      <ServiceMenu organizationId={organizationId} s={s} options={options} root={root} onChanged={refresh} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="fsa-card">
            <header className="fsa-card__head">
              <h2>
                <CalendarClock aria-hidden="true" /> Upcoming {options.wording.plural}
              </h2>
              <Link to={`${root}/calendar`} className="fsa-more">
                View Calendar <ArrowRight aria-hidden="true" />
              </Link>
            </header>
            <p className="fsa-muted">The next scheduled occurrences.</p>
            <div className="fsa-tablewrap">
              <table className="fsa-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>{options.wording.singular}</th>
                    <th>Time</th>
                    <th>Location / Mode</th>
                    <th>Registrations</th>
                    <th>Invited</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {upcoming.map((o) => (
                    <tr key={o.id}>
                      <td>{ymdLabel(o.localDate)}</td>
                      <td>
                        <button type="button" className="fsa-link" onClick={() => setOpen(o.id)}>
                          {o.name}
                        </button>
                      </td>
                      <td>{range(o.localStart, o.localEnd, fmt)}</td>
                      <td>{o.participation === "online" ? "Online" : o.participation === "hybrid" ? `Hybrid${o.locationName ? ` · ${o.locationName}` : ""}` : o.locationName || "In person"}</td>
                      <td>{o.counts.registrations}</td>
                      <td>{o.counts.invitedGuests}</td>
                      <td>
                        <StatePill o={o} />
                      </td>
                      <td>
                        <button type="button" className="fsa-btn fsa-btn--sm fsa-btn--ghost" onClick={() => setOpen(o.id)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!upcoming.length && (
                    <tr>
                      <td colSpan={8} className="fsa-muted">
                        No published occurrences in the next 30 days.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div className="fsa-col fsa-col--side">
          <section className="fsa-card fsa-preview-card">
            <header className="fsa-preview-card__head">
              <span aria-hidden="true">
                <CalendarDays />
              </span>
              <div>
                <h2>Public Page Preview</h2>
                <p>How your schedule appears to visitors.</p>
              </div>
              <Link to={`/organizations/${encodeURIComponent(organizationId)}`} target="_blank" aria-label="Open the public page" className="fsa-iconbtn fsa-iconbtn--light">
                <ExternalLink aria-hidden="true" />
              </Link>
            </header>
            <div className="fsa-devices" role="tablist" aria-label="Preview size">
              {(
                [
                  ["desktop", Monitor],
                  ["tablet", Tablet],
                  ["mobile", Smartphone],
                ] as const
              ).map(([d, I]) => (
                <button key={d} type="button" role="tab" aria-selected={device === d} className={device === d ? "is-on" : ""} onClick={() => setDevice(d)} aria-label={d}>
                  <I aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className={`fsa-frame fsa-frame--${device}`}>
              {/* Uses the public endpoint: drafts and private services never appear here. */}
              <PublicScheduleProvider key={tick} organizationId={organizationId}>
                <HeroScheduleCard fallback={<p className="fsa-muted">Nothing is published yet.</p>} />
                {device !== "mobile" && <PublicTodayAtAGlance />}
              </PublicScheduleProvider>
            </div>
          </section>

          <section className="fsa-card">
            <header className="fsa-card__head">
              <h2>
                <Zap aria-hidden="true" /> Quick Actions
              </h2>
            </header>
            <div className="fsa-quick">
              {options.can.create && (
                <Link to={`${root}/create`}>
                  <CalendarPlus aria-hidden="true" /> Create {options.wording.singular}
                </Link>
              )}
              {options.can.recurring && (
                <Link to={`${root}/weekly`}>
                  <Repeat aria-hidden="true" /> Manage Recurring
                </Link>
              )}
              {options.can.hours && (
                <Link to={`${root}/hours`}>
                  <Clock aria-hidden="true" /> Opening Hours
                </Link>
              )}
              {options.can.publish && (
                <Link to={`${root}/services?status=draft`}>
                  <Megaphone aria-hidden="true" /> Publish Schedule
                </Link>
              )}
              {options.can.closures && (
                <Link to={`${root}/hours#closures`}>
                  <Clock aria-hidden="true" /> Temporary Closure
                </Link>
              )}
              <Link to={`/organizations/${encodeURIComponent(organizationId)}/schedule`} target="_blank">
                <Eye aria-hidden="true" /> Preview Public Page
              </Link>
              <Link to={`${root}/calendar`}>
                <CalendarRange aria-hidden="true" /> View Calendar
              </Link>
              {options.can.attendance && (
                <Link to={`${root}/attendance`}>
                  <ClipboardCheck aria-hidden="true" /> Record Attendance
                </Link>
              )}
            </div>
          </section>
        </div>
      </div>
      {open && <OccurrenceDialog organizationId={organizationId} occurrenceId={open} options={options} onClose={() => setOpen(null)} onChanged={refresh} />}
    </>
  );
}

function ServiceMenu({ organizationId, s, options, root, onChanged }: { organizationId: string; s: ServiceSummary; options: Options; root: string; onChanged: () => void }) {
  const [err, setErr] = useState("");
  const act = async (a: "publish" | "unpublish" | "pause" | "resume" | "archive" | "restore") => {
    if (a === "archive" && !window.confirm(`Archive “${s.name}”? It disappears from public pages; its history is kept.`)) return;
    try {
      await schedulesApi.action(organizationId, s.id, a);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e, "Could not do that."));
    }
  };
  const dup = async () => {
    try {
      await schedulesApi.duplicate(organizationId, s.id);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e, "Could not duplicate."));
    }
  };
  const pub = `/organizations/${encodeURIComponent(organizationId)}/services/${encodeURIComponent(s.id)}`;
  return (
    <>
      <ActionsMenu
        label={`Actions for ${s.name}`}
        items={[
          { label: "View details", to: `${root}/services?open=${s.id}` },
          options.can.edit && s.status !== "archived" && { label: "Edit service", to: `${root}/services/${s.id}/edit` },
          options.can.create && { label: "Duplicate service", onClick: () => void dup() },
          options.can.recurring && s.status !== "archived" && { label: "Manage recurring schedule", to: `${root}/services/${s.id}/edit` },
          { label: "Manage registrations", to: `${root}/calendar?service=${s.id}` },
          { label: "View attendance", to: `${root}/attendance?service=${s.id}` },
          s.status === "published" && { label: "Preview public appearance", to: pub },
          options.can.publish && s.status !== "published" && s.status !== "archived" && { label: "Publish", onClick: () => void act("publish") },
          options.can.publish && ["published", "scheduled", "paused"].includes(s.status) && { label: "Unpublish", onClick: () => void act("unpublish") },
          options.can.publish && s.status === "published" && { label: "Pause", onClick: () => void act("pause") },
          options.can.publish && s.status === "paused" && { label: "Resume", onClick: () => void act("resume") },
          options.can.edit && s.status !== "archived" && { label: "Archive", onClick: () => void act("archive"), danger: true },
          options.can.edit && s.status === "archived" && { label: "Restore", onClick: () => void act("restore") },
        ]}
      />
      {err && <span className="fsa-alert fsa-alert--inline">{err}</span>}
    </>
  );
}

/* ========================================================= manage services */

function ManageServicesTab({ organizationId, options, root }: { organizationId: string; options: Options; root: string }) {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") || "";
  const [qText, setQText] = useState("");
  const [items, setItems] = useState<ServiceSummary[] | null>(null);
  const [tick, setTick] = useState(0);
  const saved = params.get("saved");
  useEffect(() => {
    const c = new AbortController();
    schedulesApi
      .services(organizationId, { status: status || undefined, q: qText || undefined, branch: params.get("branch") || undefined }, c.signal)
      .then((x) => !c.signal.aborted && setItems(x.items))
      .catch(() => !c.signal.aborted && setItems([]));
    return () => c.abort();
  }, [organizationId, status, qText, params, tick]);
  const fmt = options.settings.timeFormat;
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <List aria-hidden="true" /> Manage {options.wording.plural}
        </h2>
        {options.can.create && (
          <Link to={`${root}/create`} className="fsa-btn fsa-btn--gold">
            <Plus aria-hidden="true" /> Create {options.wording.singular}
          </Link>
        )}
      </header>
      {saved && <p className="fsa-ok">Saved. Public pages show published changes right away.</p>}
      <div className="fsa-filters">
        <input type="search" placeholder="Search…" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Search services" />
        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            const n = new URLSearchParams(params);
            if (e.target.value) n.set("status", e.target.value);
            else n.delete("status");
            n.delete("saved");
            setParams(n, { replace: true });
          }}
        >
          <option value="">All (not archived)</option>
          <option value="published">Published</option>
          <option value="draft">Drafts</option>
          <option value="scheduled">Scheduled</option>
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      {!items ? (
        <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>
      ) : (
        <div className="fsa-tablewrap">
          <table className="fsa-table">
            <thead>
              <tr>
                <th>{options.wording.singular}</th>
                <th>Recurrence</th>
                <th>Time</th>
                <th>Participation</th>
                <th>Location</th>
                <th>Visibility</th>
                <th>Status</th>
                <th>Next</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {items.map((s) => {
                const Icon = iconFor(s.icon);
                return (
                  <tr key={s.id} className={saved === s.id || params.get("open") === s.id ? "is-highlight" : ""}>
                    <td>
                      <span className="fsa-cell-name">
                        <Icon aria-hidden="true" /> <strong>{s.name}</strong>
                      </span>
                    </td>
                    <td>{s.recurrenceText}</td>
                    <td>{range(s.schedule.startTime, s.schedule.endTime, fmt)}</td>
                    <td>
                      <HowPill how={s.participation} />
                    </td>
                    <td>{s.branchName || "Organization"}</td>
                    <td>{s.visibility === "members" ? "Members" : s.visibility === "private" ? "Private" : "Public"}</td>
                    <td>
                      <PubPill status={s.status} />
                      {s.status === "scheduled" && s.publishAt && <small className="fsa-muted"> {new Date(s.publishAt).toLocaleString()}</small>}
                    </td>
                    <td>{s.next ? ymdLabel(s.next.startsAt.slice(0, 10), { month: "short", day: "numeric" }) : "—"}</td>
                    <td>
                      <ServiceMenu organizationId={organizationId} s={s} options={options} root={root} onChanged={() => setTick((x) => x + 1)} />
                    </td>
                  </tr>
                );
              })}
              {!items.length && (
                <tr>
                  <td colSpan={9} className="fsa-muted">
                    Nothing here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ================================================================ weekly */

function WeeklyTab({ organizationId, options, root }: { organizationId: string; options: Options; root: string }) {
  const [date, setDate] = useState(options.today);
  const [branch, setBranch] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof schedulesApi.week>> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    schedulesApi.week(organizationId, { date, branch: branch || undefined }, c.signal).then((x) => !c.signal.aborted && setData(x)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId, date, branch, tick]);
  const fmt = options.settings.timeFormat;
  const hours = data?.hours.find((h) => (h.branchId ?? "") === branch && h.kind === options.settings.primaryHoursKind && !h.seasonFrom) ?? data?.hours.find((h) => h.kind === options.settings.primaryHoursKind && !h.seasonFrom);
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <CalendarDays aria-hidden="true" /> Weekly Schedule
        </h2>
        <div className="fsa-inline">
          {options.branches.length > 1 && (
            <select aria-label="Location" value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">All locations</option>
              {options.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="fsa-iconbtn" aria-label="Previous week" onClick={() => setDate(addDays(date, -7))}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setDate(options.today)}>
            This week
          </button>
          <button type="button" className="fsa-iconbtn" aria-label="Next week" onClick={() => setDate(addDays(date, 7))}>
            <ChevronRight aria-hidden="true" />
          </button>
          {options.can.create && (
            <Link to={`${root}/create`} className="fsa-btn fsa-btn--gold fsa-btn--sm">
              <Plus aria-hidden="true" /> Add
            </Link>
          )}
        </div>
      </header>
      {data && (
        <>
          <p className="fsa-muted">
            {ymdLabel(data.start, { month: "long", day: "numeric" })} – {ymdLabel(data.end, { month: "long", day: "numeric", year: "numeric" })} · {data.timeZone}. Click an occurrence to change this date only; edit the service to change the whole series.
          </p>
          <div className="fsa-week">
            {Array.from({ length: 7 }, (_, i) => addDays(data.start, i)).map((day) => {
              const list = data.items.filter((o) => o.localDate === day);
              const dh = hours?.days.find((d) => d.day === weekdayOf(day));
              const ex = data.exceptions.find((e) => e.startsAt.slice(0, 10) <= day && e.endsAt.slice(0, 10) >= day);
              return (
                <div key={day} className={`fsa-week__day${day === data.today ? " is-today" : ""}`}>
                  <header>
                    <strong>{DAY_NAMES[weekdayOf(day)]}</strong>
                    <span>{ymdLabel(day, { month: "short", day: "numeric" })}</span>
                  </header>
                  <p className="fsa-week__hours">
                    <Clock aria-hidden="true" /> {ex ? (ex.closed ? `Closed · ${ex.title}` : `Special · ${ex.title}`) : hours ? dayText(dh, fmt) : "Hours not set"}
                  </p>
                  {list.map((o) => {
                    const Icon = iconFor(o.icon);
                    return (
                      <button key={o.id} type="button" className={`fsa-week__occ fsa-week__occ--${o.state} fsa-week__occ--pub-${o.publication}`} onClick={() => setOpen(o.id)}>
                        <span>
                          <Icon aria-hidden="true" /> {o.name}
                        </span>
                        <small>{range(o.localStart, o.localEnd, fmt)}</small>
                        <small>
                          {o.participation === "online" ? "Online" : o.locationName || "In person"}
                          {o.publication !== "published" ? ` · ${o.publication}` : ""}
                        </small>
                        {(o.state === "cancelled" || o.state === "rescheduled" || o.overridden) && <StatePill o={o} />}
                      </button>
                    );
                  })}
                  {!list.length && <p className="fsa-muted">—</p>}
                </div>
              );
            })}
          </div>
        </>
      )}
      {open && <OccurrenceDialog organizationId={organizationId} occurrenceId={open} options={options} onClose={() => setOpen(null)} onChanged={() => setTick((x) => x + 1)} />}
    </section>
  );
}

/* ============================================================== calendar */

type CalView = "day" | "week" | "month" | "agenda" | "year";

function CalendarTab({ organizationId, options }: { organizationId: string; options: Options }) {
  const [params] = useSearchParams();
  const [view, setView] = useState<CalView>("month");
  const [anchor, setAnchor] = useState(options.today);
  const [f, setF] = useState({ type: "", branch: "", department: "", participation: "", publication: "", status: "", service: params.get("service") || "" });
  const [items, setItems] = useState<Occurrence[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const weekStart = options.settings.weekStart;
  const rangeOf = useMemo(() => {
    if (view === "day") return [anchor, anchor];
    if (view === "week") {
      const s = addDays(anchor, -((weekdayOf(anchor) - weekStart + 7) % 7));
      return [s, addDays(s, 6)];
    }
    if (view === "month") {
      const s = `${anchor.slice(0, 7)}-01`;
      return [s, addDays(`${addDays(s, 32).slice(0, 7)}-01`, -1)];
    }
    if (view === "year") return [`${anchor.slice(0, 4)}-01-01`, `${anchor.slice(0, 4)}-12-31`];
    return [anchor, addDays(anchor, 45)];
  }, [view, anchor, weekStart]);
  useEffect(() => {
    const c = new AbortController();
    setItems(null);
    schedulesApi
      .occurrences(organizationId, { from: rangeOf[0], to: rangeOf[1], ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }, c.signal)
      .then((x) => !c.signal.aborted && setItems(x.items))
      .catch(() => !c.signal.aborted && setItems([]));
    return () => c.abort();
  }, [organizationId, rangeOf, f, tick]);
  const step = (dir: 1 | -1) => {
    if (view === "day") setAnchor(addDays(anchor, dir));
    else if (view === "week") setAnchor(addDays(anchor, 7 * dir));
    else if (view === "month") setAnchor(dir > 0 ? `${addDays(`${anchor.slice(0, 7)}-01`, 32).slice(0, 7)}-01` : `${addDays(`${anchor.slice(0, 7)}-01`, -1).slice(0, 7)}-01`);
    else if (view === "year") setAnchor(`${Number(anchor.slice(0, 4)) + dir}-01-01`);
    else setAnchor(addDays(anchor, 45 * dir));
  };
  const fmt = options.settings.timeFormat;
  const byDay = new Map<string, Occurrence[]>();
  for (const o of items ?? []) byDay.set(o.localDate, [...(byDay.get(o.localDate) ?? []), o]);
  const title =
    view === "year" ? anchor.slice(0, 4) : view === "month" ? ymdLabel(`${anchor.slice(0, 7)}-01`, { month: "long", year: "numeric" }) : `${ymdLabel(rangeOf[0], { month: "short", day: "numeric" })}${rangeOf[0] !== rangeOf[1] ? ` – ${ymdLabel(rangeOf[1], { month: "short", day: "numeric", year: "numeric" })}` : ""}`;

  const Item = ({ o }: { o: Occurrence }) => (
    <button type="button" className={`fsa-cal__item fsa-cal__item--${o.state}`} onClick={() => setOpen(o.id)} title={`${o.name} · ${range(o.localStart, o.localEnd, fmt)}`}>
      <b>{o.localStart}</b> {o.name}
    </button>
  );

  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <CalendarRange aria-hidden="true" /> Service Calendar
        </h2>
        <div className="fsa-seg" role="tablist">
          {(["day", "week", "month", "agenda", "year"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "is-on" : ""} onClick={() => setView(v)}>
              {v === "year" ? "Annual" : v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </header>
      <div className="fsa-filters">
        <select aria-label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="">All types</option>
          {options.types.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        {options.branches.length > 1 && (
          <select aria-label="Location" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}>
            <option value="">All locations</option>
            {options.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {options.departments.length > 0 && (
          <select aria-label="Department" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
            <option value="">All departments &amp; ministries</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Participation" value={f.participation} onChange={(e) => setF({ ...f, participation: e.target.value })}>
          <option value="">In person, online &amp; hybrid</option>
          <option value="in_person">In person</option>
          <option value="online">Online</option>
          <option value="hybrid">Hybrid</option>
        </select>
        <select aria-label="Publication" value={f.publication} onChange={(e) => setF({ ...f, publication: e.target.value })}>
          <option value="">Any publication</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="paused">Paused</option>
        </select>
        <select aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">Any status</option>
          <option value="upcoming">Upcoming</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="rescheduled">Rescheduled</option>
          <option value="postponed">Postponed</option>
        </select>
      </div>
      <div className="fsa-cal__nav">
        <button type="button" className="fsa-iconbtn" aria-label="Previous" onClick={() => step(-1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <h3>{title}</h3>
        <button type="button" className="fsa-iconbtn" aria-label="Next" onClick={() => step(1)}>
          <ChevronRight aria-hidden="true" />
        </button>
        <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setAnchor(options.today)}>
          Today
        </button>
      </div>
      {!items ? (
        <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>
      ) : view === "month" ? (
        <div className="fsa-month">
          {(weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]).map((d) => (
            <div key={d} className="fsa-month__dow">
              {DAY_SHORT[d]}
            </div>
          ))}
          {(() => {
            const first = rangeOf[0];
            const lead = (weekdayOf(first) - weekStart + 7) % 7;
            const n = Number(rangeOf[1].slice(8, 10));
            const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => addDays(first, i))];
            while (cells.length % 7) cells.push(null);
            return cells.map((day, i) => (
              <div key={i} className={`fsa-month__cell${!day ? " is-empty" : ""}${day === options.today ? " is-today" : ""}`}>
                {day && <span className="fsa-month__num">{Number(day.slice(8, 10))}</span>}
                {day && (byDay.get(day) ?? []).map((o) => <Item key={o.id} o={o} />)}
              </div>
            ));
          })()}
        </div>
      ) : view === "year" ? (
        <div className="fsa-year">
          {Array.from({ length: 12 }, (_, m) => {
            const mm = String(m + 1).padStart(2, "0");
            const list = (items ?? []).filter((o) => o.localDate.slice(5, 7) === mm);
            return (
              <button key={mm} type="button" className="fsa-year__month" onClick={() => { setAnchor(`${anchor.slice(0, 4)}-${mm}-01`); setView("month"); }}>
                <strong>{ymdLabel(`${anchor.slice(0, 4)}-${mm}-01`, { month: "long" })}</strong>
                <span>{list.filter((o) => o.status !== "cancelled").length} occurrences</span>
                <small>{list.filter((o) => o.status === "cancelled").length} cancelled · {list.reduce((a, o) => a + o.counts.attendance, 0)} attendance</small>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="fsa-agenda">
          {[...byDay.entries()].map(([day, list]) => (
            <div key={day}>
              <h4>{ymdLabel(day, { weekday: "long", month: "long", day: "numeric" })}</h4>
              <ul>
                {list.map((o) => (
                  <li key={o.id}>
                    <span>{range(o.localStart, o.localEnd, fmt)}</span>
                    <button type="button" className="fsa-link" onClick={() => setOpen(o.id)}>
                      {o.name}
                    </button>
                    <HowPill how={o.participation} />
                    <span className="fsa-muted">
                      {o.counts.registrations} reg. · {o.counts.attendance} present · {o.counts.invitedGuests} invited
                    </span>
                    <StatePill o={o} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!byDay.size && <p className="fsa-muted">Nothing in this period.</p>}
        </div>
      )}
      {open && <OccurrenceDialog organizationId={organizationId} occurrenceId={open} options={options} onClose={() => setOpen(null)} onChanged={() => setTick((x) => x + 1)} />}
    </section>
  );
}

/* ============================================================ attendance */

function AttendanceTab({ organizationId, options }: { organizationId: string; options: Options }) {
  const [params] = useSearchParams();
  const [items, setItems] = useState<Occurrence[] | null>(null);
  const [sel, setSel] = useState<string>("");
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof schedulesApi.occurrence>> | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    schedulesApi
      .occurrences(organizationId, { from: addDays(options.today, -14), to: addDays(options.today, 1), service: params.get("service") || undefined }, c.signal)
      .then((x) => {
        if (c.signal.aborted) return;
        const list = x.items.filter((o) => new Date(o.startsAt).getTime() <= Date.now() + 24 * 3600_000).reverse();
        setItems(list);
        setSel((cur) => cur || list.find((o) => o.state === "in_progress" || o.state === "ending_soon")?.id || list[0]?.id || "");
      })
      .catch(() => !c.signal.aborted && setItems([]));
    return () => c.abort();
  }, [organizationId, options.today, params]);
  useEffect(() => {
    if (!sel) return;
    const c = new AbortController();
    schedulesApi.occurrence(organizationId, sel, c.signal).then((x) => !c.signal.aborted && setDetail(x)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId, sel, tick]);
  const fmt = options.settings.timeFormat;
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <ClipboardCheck aria-hidden="true" /> Attendance
        </h2>
        <Link to={`/organizations/${encodeURIComponent(organizationId)}/attendance`} className="fsa-more">
          All attendance records <ArrowRight aria-hidden="true" />
        </Link>
      </header>
      <p className="fsa-muted">Every occurrence has its own attendance, stored in the existing attendance records. A person is counted once per occurrence.</p>
      {!items ? (
        <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>
      ) : !items.length ? (
        <p className="fsa-muted">No occurrence today or in the last two weeks.</p>
      ) : (
        <>
          <label className="fsa-field">
            <span>Occurrence</span>
            <select value={sel} onChange={(e) => setSel(e.target.value)}>
              {items.map((o) => (
                <option key={o.id} value={o.id}>
                  {ymdLabel(o.localDate, { weekday: "short", month: "short", day: "numeric" })} · {o.name} · {range(o.localStart, o.localEnd, fmt)}
                  {o.status === "cancelled" ? " (cancelled)" : ""}
                </option>
              ))}
            </select>
          </label>
          {detail && (
            <>
              <div className="fsa-occ__stats">
                <div><b>{detail.occurrence.counts.registrations}</b><span>Registered</span></div>
                <div><b>{detail.occurrence.counts.membersPresent}</b><span>Members present</span></div>
                <div><b>{detail.occurrence.counts.visitorsPresent}</b><span>Visitors present</span></div>
                <div><b>{detail.occurrence.counts.invitedPresent}</b><span>Invited guests present</span></div>
                <div><b>{detail.occurrence.counts.late}</b><span>Late arrivals</span></div>
                <div><b>{detail.occurrence.counts.onlineMembers}</b><span>Online</span></div>
              </div>
              <AttendancePanel organizationId={organizationId} detail={detail} options={options} onChanged={() => setTick((x) => x + 1)} />
            </>
          )}
        </>
      )}
    </section>
  );
}

/* =============================================================== history */

function HistoryTab({ organizationId, options }: { organizationId: string; options: Options }) {
  const [f, setF] = useState({ year: options.today.slice(0, 4), month: "", from: "", to: "", type: "", branch: "", department: "", participation: "", service: "" });
  const [data, setData] = useState<HistoryData | null>(null);
  const [err, setErr] = useState("");
  const [exporting, setExporting] = useState("");
  const q = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    schedulesApi.history(organizationId, q, c.signal).then((x) => !c.signal.aborted && setData(x)).catch((e) => !c.signal.aborted && setErr(errorMessage(e, "History could not be loaded.")));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, JSON.stringify(f)]);
  if (!options.can.history) return <Alert>You don't have permission to see the service history.</Alert>;
  async function exp(format: "csv" | "xlsx" | "pdf") {
    setExporting(format);
    try {
      await schedulesApi.exportHistory(organizationId, { ...q, format });
    } catch (e) {
      setErr(errorMessage(e, "Export failed."));
    } finally {
      setExporting("");
    }
  }
  const years = Array.from({ length: 10 }, (_, i) => String(Number(options.today.slice(0, 4)) - i));
  const t = data?.totals;
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <History aria-hidden="true" /> Service History
        </h2>
        {options.can.export && (
          <div className="fsa-inline">
            {(["csv", "xlsx", "pdf"] as const).map((x) => (
              <button key={x} type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={Boolean(exporting)} onClick={() => void exp(x)}>
                {exporting === x ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} {x === "xlsx" ? "Excel" : x.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </header>
      {err && <p className="fsa-alert">{err}</p>}
      <div className="fsa-filters">
        <select aria-label="Year" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value, from: "", to: "" })}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select aria-label="Month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value, from: "", to: "" })}>
          <option value="">Whole year</option>
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
            <option key={m} value={m}>
              {ymdLabel(`2026-${m}-01`, { month: "long" })}
            </option>
          ))}
        </select>
        <input type="date" aria-label="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <input type="date" aria-label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <select aria-label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="">All types</option>
          {options.types.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
        {options.branches.length > 1 && (
          <select aria-label="Location" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}>
            <option value="">All locations</option>
            {options.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {options.departments.length > 0 && (
          <select aria-label="Department / ministry" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
            <option value="">All departments &amp; ministries</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Participation" value={f.participation} onChange={(e) => setF({ ...f, participation: e.target.value })}>
          <option value="">Any participation</option>
          <option value="in_person">In person</option>
          <option value="online">Online</option>
          <option value="hybrid">Hybrid</option>
        </select>
      </div>
      {!data ? (
        <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>
      ) : (
        <>
          <div className="fsa-ministats">
            <span>Completed <b>{t!.completed}</b></span>
            <span>Cancelled <b>{t!.cancelled}</b></span>
            <span>Rescheduled <b>{t!.rescheduled}</b></span>
            <span>Total attendance <b>{t!.attendance}</b></span>
            <span>Members <b>{t!.members}</b></span>
            <span>Visitors <b>{t!.visitors}</b></span>
            <span>Invited guests <b>{t!.invited}</b></span>
            <span>Online <b>{t!.online}</b></span>
            <span>Registrations <b>{t!.registrations}</b></span>
            <span>Average <b>{t!.average}</b></span>
          </div>
          {data.years.length > 1 && (
            <div className="fsa-years">
              <h3>
                <BarChart3 aria-hidden="true" /> Year by year
              </h3>
              <ul>
                {data.years.map((y) => {
                  const max = Math.max(...data.years.map((x) => x.occurrences), 1);
                  return (
                    <li key={y.year}>
                      <span>{y.year}</span>
                      <span className="fsa-bar">
                        <span style={{ width: `${(y.occurrences / max) * 100}%` }} />
                      </span>
                      <span>
                        {y.occurrences} occurrences · {y.cancelled} cancelled
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="fsa-tablewrap">
            <table className="fsa-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>{options.wording.singular}</th>
                  <th>Time</th>
                  <th>Status</th>
                  <th>Registrations</th>
                  <th>Members</th>
                  <th>Online</th>
                  <th>Visitors</th>
                  <th>Invited</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td>{ymdLabel(r.date)}</td>
                    <td>{r.name}</td>
                    <td>{r.time}</td>
                    <td>
                      <span className={`fsa-pill fsa-pill--s-${r.status}`}>{r.status}</span>
                    </td>
                    <td>{r.registrations}</td>
                    <td>{r.membersPresent}</td>
                    <td>{r.onlineMembers}</td>
                    <td>{r.visitorsPresent}</td>
                    <td>{r.invitedPresent}</td>
                    <td>
                      <b>{r.attendance}</b>
                    </td>
                  </tr>
                ))}
                {!data.items.length && (
                  <tr>
                    <td colSpan={10} className="fsa-muted">
                      No completed, cancelled or rescheduled occurrences in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="fsa-muted">History is kept across years. Editing a service never rewrites completed occurrences, and a new year never resets earlier years.</p>
        </>
      )}
    </section>
  );
}
