/**
 * SmartCheckinPage — /organizations/:organizationId/admin/smart-check-in[/:tab]
 *
 * Smart Check-in inside the admin shell: overview, sessions (open / close),
 * attendance schedules, screens, customization studio, live attendance,
 * member attendance, visitors, manual attendance, corrections, reports,
 * settings and permissions. Each tab shows only what the person may do;
 * the server enforces every rule again.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ClipboardEdit,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  KeyRound,
  LayoutGrid,
  Loader2,
  Lock,
  MessageSquareWarning,
  Monitor,
  Palette,
  PlayCircle,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  StopCircle,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import { useOrgAdmin } from "../../hooks/useOrgAdmin";
import AdminGate from "../../ui/AdminGate";
import { Alert, errorMessage } from "../../ui/orgUi";
import { checkinApi, type CheckinSettings, type Correction, type Flagged, type LiveData, type MemberRow, type Overview, type Report, type Session, type SessionStats } from "../../checkin/checkinApi";
import { fmtDate, fmtTime } from "../../checkin/checkinText";
import { Switch } from "../schedules/scheduleAdminParts";
import { CustomizeTab, DisplaysTab, useScheduleOptions } from "./DisplayStudio";
import { listGroups } from "../../api/groupsApi";
import "../../styles/OrganizationAdminScreens.scss";
import "../schedules/schedulesAdmin.scss";
import "../../checkin/checkinAdmin.scss";

export const CHECKIN_TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "sessions", label: "Active Sessions", icon: PlayCircle },
  { id: "schedules", label: "Attendance Schedules", icon: CalendarClock },
  { id: "displays", label: "Display Management", icon: Monitor },
  { id: "customize", label: "Display Customization", icon: Palette },
  { id: "live", label: "Live Attendance", icon: Activity },
  { id: "members", label: "Member Attendance", icon: Users },
  { id: "visitors", label: "Visitor Check-ins", icon: UserPlus },
  { id: "manual", label: "Manual Attendance", icon: ClipboardEdit },
  { id: "corrections", label: "Attendance Corrections", icon: MessageSquareWarning },
  { id: "reports", label: "Attendance Reports", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "permissions", label: "Permissions", icon: KeyRound },
] as const;
export type CheckinTab = (typeof CHECKIN_TABS)[number]["id"];
export type Perms = Record<string, boolean>;

const STATE_LABEL: Record<string, string> = { upcoming: "Upcoming", open: "Open", closing_soon: "Closing soon", closed: "Closed", cancelled: "Cancelled" };
export const MEMBER_STATUS: Record<string, string> = { present: "Present", late: "Late", absent: "Absent", excused: "Excused", not_yet: "Not yet checked in", pending_review: "To review" };

export function StatePill({ state }: { state: string }) {
  return <span className={`fck-state fck-state--${state}`}>{STATE_LABEL[state] ?? state}</span>;
}

export default function SmartCheckinPage(): React.JSX.Element {
  const { organizationId = "", tab: tabParam } = useParams<{ organizationId: string; tab?: string }>();
  const state = useOrgAdmin(organizationId);
  const tab: CheckinTab = (CHECKIN_TABS.map((t) => t.id) as string[]).includes(tabParam ?? "") ? (tabParam as CheckinTab) : "overview";
  const root = `/organizations/${encodeURIComponent(organizationId)}/admin/smart-check-in`;
  const [perms, setPerms] = useState<Perms | null>(null);
  const [err, setErr] = useState("");
  const allowed = state.allowed === true && state.can("view_checkin");

  useEffect(() => {
    if (!allowed) return;
    const c = new AbortController();
    checkinApi
      .permissions(organizationId, c.signal)
      .then((p) => !c.signal.aborted && setPerms(p))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Smart Check-in could not be loaded.")));
    return () => c.abort();
  }, [allowed, organizationId]);

  const href = (id: CheckinTab) => (id === "overview" ? root : `${root}/${id}`);
  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={root}>
      {() => {
        if (!state.can("view_checkin")) return <Alert>You don't have permission to open Smart Check-in. The owner can grant “View Smart Check-in” in Settings &amp; Roles.</Alert>;
        if (err) return <Alert>{err}</Alert>;
        if (!perms) return <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>;
        const props = { organizationId, perms, root };
        return (
          <div className="fsa fck">
            <header className="fsa-hero">
              <div className="fsa-hero__icon" aria-hidden="true">
                <QrCode />
              </div>
              <div className="fsa-hero__text">
                <h1>Smart Check-in</h1>
                <p>One reusable screen link, one shared QR code, member and visitor check-in, and live attendance.</p>
              </div>
              <div className="fsa-hero__actions">
                {perms.manage_checkin_displays && (
                  <Link to={`${root}/displays?new=1`} className="fsa-btn fsa-btn--gold fsa-btn--lg">
                    <Monitor aria-hidden="true" /> New Screen
                  </Link>
                )}
              </div>
            </header>
            <nav className="fsa-tabs" aria-label="Smart Check-in sections">
              {CHECKIN_TABS.map((t) => (
                <NavLink key={t.id} to={href(t.id)} end={t.id === "overview"} className={() => "fsa-tab" + (tab === t.id ? " is-on" : "")} aria-current={tab === t.id ? "page" : undefined}>
                  <t.icon aria-hidden="true" /> {t.label}
                </NavLink>
              ))}
            </nav>
            {tab === "overview" && <OverviewTab {...props} />}
            {tab === "sessions" && <SessionsTab {...props} />}
            {tab === "schedules" && <SchedulesTab {...props} />}
            {tab === "displays" && <DisplaysTab {...props} />}
            {tab === "customize" && <CustomizeTab {...props} />}
            {tab === "live" && <LiveTab {...props} />}
            {tab === "members" && <MembersTab {...props} />}
            {tab === "visitors" && <VisitorsTab {...props} />}
            {tab === "manual" && <ManualTab {...props} />}
            {tab === "corrections" && <CorrectionsTab {...props} />}
            {tab === "reports" && <ReportsTab {...props} />}
            {tab === "settings" && <SettingsTab {...props} />}
            {tab === "permissions" && <PermissionsTab {...props} />}
          </div>
        );
      }}
    </AdminGate>
  );
}

export interface TabProps {
  organizationId: string;
  perms: Perms;
  root: string;
}

/* ================================================================= helpers */

function Loading() {
  return (
    <p className="fsa-loading">
      <Loader2 className="fsa-spin" aria-hidden="true" /> Loading…
    </p>
  );
}

function Stats({ s, showExpected = true }: { s: SessionStats; showExpected?: boolean }) {
  const items: [string, number | string, string][] = [
    ...(showExpected ? ([["Expected", s.expected, ""]] as [string, number, string][]) : []),
    ["Present", s.present, "green"],
    ["On time", s.onTime, ""],
    ["Late", s.late, "gold"],
    ["Not yet", s.notYet, ""],
    ["Absent", s.absent, "red"],
    ["Excused", s.excused, ""],
    ["To review", s.pendingReview, "gold"],
    ["Visitors", s.visitors, "blue"],
    ["First-time", s.firstTimeVisitors, "blue"],
    ["Returning", s.returningVisitors, ""],
    ["Total", s.total, "navy"],
    ["Attendance", s.rate === null ? "—" : `${s.rate}%`, "navy"],
  ];
  return (
    <div className="fck-stats">
      {items.map(([l, v, tone]) => (
        <div key={l} className={`fck-stat${tone ? ` fck-stat--${tone}` : ""}`}>
          <b>{v}</b>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

/** Sessions to choose from (today first; `?session=` keeps the choice). */
function useSessionPicker(organizationId: string) {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<(Session & { stats: SessionStats })[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const c = new AbortController();
    const today = new Date();
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const from = new Date(today.getTime() - 14 * 86400000);
    const to = new Date(today.getTime() + 2 * 86400000);
    checkinApi
      .sessions(organizationId, { from: ymd(from), to: ymd(to) }, c.signal)
      .then((x) => !c.signal.aborted && setItems(x.items.filter((s) => s.state !== "upcoming" || s.today).reverse()))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Sessions could not be loaded.")));
    return () => c.abort();
  }, [organizationId]);
  const fromUrl = params.get("session");
  const open = items?.find((s) => s.state === "open" || s.state === "closing_soon");
  const selected = fromUrl && items?.some((s) => s.id === fromUrl) ? fromUrl : (open?.id ?? items?.[0]?.id ?? "");
  const select = (id: string) => {
    const n = new URLSearchParams(params);
    n.set("session", id);
    setParams(n, { replace: true });
  };
  const picker = items ? (
    items.length ? (
      <label className="fsa-field fck-picker">
        <span>Session</span>
        <select value={selected} onChange={(e) => select(e.target.value)}>
          {items.map((s) => (
            <option key={s.id} value={s.id}>
              {s.date} · {s.name} · {fmtTime(s.startsAt, s.timeZone)} — {STATE_LABEL[s.state]}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <p className="fsa-muted">No session in the last two weeks. Sessions come from Services &amp; Schedules.</p>
    )
  ) : err ? (
    <Alert>{err}</Alert>
  ) : (
    <Loading />
  );
  return { selected, picker, items };
}

/* ================================================================ overview */

function OverviewTab({ organizationId, root }: TabProps) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    const load = () =>
      checkinApi
        .overview(organizationId)
        .then((x) => alive && setOv(x))
        .catch((e) => alive && setErr(errorMessage(e, "The overview could not be loaded.")));
    void load();
    const id = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [organizationId]);
  if (err) return <Alert>{err}</Alert>;
  if (!ov) return <Loading />;
  return (
    <>
      {!ov.enabled && <Alert>Smart Check-in is turned off in Settings. Screens show “turned off” and no QR code.</Alert>}
      <div className="fsa-stats">
        {(
          [
            ["Present today", ov.totals.present, "green", CheckCircle2, "Confirmed member check-ins"],
            ["Late today", ov.totals.late, "gold", Clock, "Services that track lateness"],
            ["Visitors today", ov.totals.visitors, "blue", UserPlus, `${ov.totals.firstTime} first-time`],
            ["Screens online", `${ov.displays.online} / ${ov.displays.total}`, "purple", Monitor, `${ov.displays.disabled} turned off`],
          ] as const
        ).map(([l, v, tone, Icon, sub]) => (
          <div key={l} className={`fsa-stat fsa-stat--${tone}`}>
            <span className="fsa-stat__icon" aria-hidden="true">
              <Icon />
            </span>
            <div>
              <b>{v}</b>
              <strong>{l}</strong>
              <small>{sub}</small>
            </div>
          </div>
        ))}
      </div>
      {(ov.pendingCorrections > 0 || ov.flagged > 0) && (
        <p className="fck-notice">
          <MessageSquareWarning aria-hidden="true" /> {ov.pendingCorrections} correction request(s) and {ov.flagged} check-in(s) to review.{" "}
          <Link to={`${root}/corrections`}>Review now</Link>
        </p>
      )}
      <section className="fsa-card">
        <header className="fsa-card__head">
          <h2>
            <PlayCircle aria-hidden="true" /> Today's sessions
          </h2>
          <Link to={`${root}/sessions`} className="fsa-more">
            All sessions
          </Link>
        </header>
        {ov.sessions.length === 0 ? (
          <p className="fsa-muted">No session today. Sessions come from the services in Services &amp; Schedules with attendance turned on.</p>
        ) : (
          <div className="fck-sessions">
            {ov.sessions.map((s) => (
              <article key={s.id} className="fck-session">
                <header>
                  <div>
                    <b>{s.name}</b>
                    <span className="fsa-muted">
                      {fmtTime(s.startsAt, s.timeZone)} – {fmtTime(s.endsAt, s.timeZone)} · check-in {fmtTime(s.opensAt, s.timeZone)}–{fmtTime(s.closesAt, s.timeZone)}
                    </span>
                  </div>
                  <StatePill state={s.state} />
                </header>
                <Stats s={s.stats} />
                <Link to={`${root}/live?session=${s.id}`} className="fsa-btn fsa-btn--ghost fsa-btn--sm">
                  <Activity aria-hidden="true" /> Live attendance
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>
      {ov.upcoming.length > 0 && (
        <section className="fsa-card">
          <header className="fsa-card__head">
            <h2>
              <CalendarClock aria-hidden="true" /> Coming up
            </h2>
          </header>
          <ul className="fck-list">
            {ov.upcoming.map((s) => (
              <li key={s.id}>
                <div>
                  <b>{s.name}</b>
                  <span className="fsa-muted">
                    {fmtDate(s.startsAt, s.timeZone, { dateFormat: "short", language: "en" })} · {fmtTime(s.startsAt, s.timeZone)}
                  </span>
                </div>
                <StatePill state={s.state} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/* ================================================================ sessions */

function SessionsTab({ organizationId, perms, root }: TabProps) {
  const [range, setRange] = useState(() => {
    const d = new Date();
    const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { from: ymd(d), to: ymd(new Date(d.getTime() + 6 * 86400000)) };
  });
  const [items, setItems] = useState<(Session & { stats: SessionStats })[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    checkinApi
      .sessions(organizationId, range, c.signal)
      .then((x) => !c.signal.aborted && setItems(x.items))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Sessions could not be loaded.")));
    return () => c.abort();
  }, [organizationId, range, tick]);

  async function control(s: Session, action: "open" | "close" | "auto") {
    setErr("");
    setMsg("");
    try {
      await checkinApi.control(organizationId, s.id, action);
      setMsg(action === "open" ? `Attendance opened for ${s.name}. Screens update now.` : action === "close" ? `Attendance closed for ${s.name}.` : `${s.name} follows its schedule again.`);
      setTick((x) => x + 1);
    } catch (e) {
      setErr(errorMessage(e, "That did not work."));
    }
  }

  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <PlayCircle aria-hidden="true" /> Sessions
        </h2>
        <div className="fsa-filters">
          <label>
            From <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </label>
          <label>
            To <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </label>
        </div>
      </header>
      <p className="fsa-muted">Attendance opens and closes on the schedule of each service. Open or close it by hand when needed; screens follow immediately.</p>
      {err && <Alert>{err}</Alert>}
      {msg && <p className="fsa-ok">{msg}</p>}
      {!items ? (
        <Loading />
      ) : !items.length ? (
        <p className="fsa-muted">No session in this period.</p>
      ) : (
        <div className="fsa-tablewrap">
          <table className="fsa-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Session</th>
                <th>Check-in window</th>
                <th>Status</th>
                <th>Present</th>
                <th>Visitors</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td>{s.date}</td>
                  <td>
                    <b>{s.name}</b>
                    <div className="fsa-muted">
                      {fmtTime(s.startsAt, s.timeZone)} – {fmtTime(s.endsAt, s.timeZone)}
                      {s.lateTracking ? ` · late after ${s.graceMinutes} min` : ""}
                    </div>
                  </td>
                  <td>
                    {fmtTime(s.opensAt, s.timeZone)} – {fmtTime(s.closesAt, s.timeZone)}
                    {s.override && <div className="fsa-muted">manually {s.override === "open" ? "opened" : "closed"}</div>}
                  </td>
                  <td>
                    <StatePill state={s.state} />
                  </td>
                  <td>
                    {s.stats.present}
                    {s.stats.expected ? ` / ${s.stats.expected}` : ""}
                  </td>
                  <td>{s.stats.visitors}</td>
                  <td>
                    <div className="fsa-inline">
                      {perms.control_checkin_displays && s.state !== "cancelled" && (
                        <>
                          {s.state !== "open" && s.state !== "closing_soon" && new Date(s.closesAt).getTime() > Date.now() && (
                            <button type="button" className="fsa-btn fsa-btn--primary fsa-btn--sm" onClick={() => void control(s, "open")}>
                              <PlayCircle aria-hidden="true" /> Open
                            </button>
                          )}
                          {(s.state === "open" || s.state === "closing_soon") && (
                            <button type="button" className="fsa-btn fsa-btn--danger fsa-btn--sm" onClick={() => void control(s, "close")}>
                              <StopCircle aria-hidden="true" /> Close
                            </button>
                          )}
                          {s.override && (
                            <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void control(s, "auto")}>
                              Automatic
                            </button>
                          )}
                        </>
                      )}
                      <Link to={`${root}/live?session=${s.id}`} className="fsa-btn fsa-btn--ghost fsa-btn--sm">
                        Live
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ================================================================ schedules */

function SchedulesTab({ organizationId }: TabProps) {
  const [items, setItems] = useState<(Session & { stats: SessionStats })[] | null>(null);
  useEffect(() => {
    const c = new AbortController();
    const d = new Date();
    const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    checkinApi
      .sessions(organizationId, { from: ymd(d), to: ymd(new Date(d.getTime() + 27 * 86400000)) }, c.signal)
      .then((x) => !c.signal.aborted && setItems(x.items))
      .catch(() => !c.signal.aborted && setItems([]));
    return () => c.abort();
  }, [organizationId]);
  const services = useMemo(() => {
    const m = new Map<string, { s: Session; count: number }>();
    for (const s of items ?? []) {
      const cur = m.get(s.serviceId);
      if (cur) cur.count++;
      else m.set(s.serviceId, { s, count: 1 });
    }
    return [...m.values()];
  }, [items]);
  const sch = `/organizations/${encodeURIComponent(organizationId)}/admin/schedules`;
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <CalendarClock aria-hidden="true" /> Attendance schedules
        </h2>
        <Link to={`${sch}/create`} className="fsa-btn fsa-btn--gold fsa-btn--sm">
          Create a service
        </Link>
      </header>
      <p className="fsa-muted">
        Check-in sessions are the occurrences of your services (no second schedule to keep in step). Edit a service to change when attendance opens and closes, the grace period, lateness tracking, who is expected and whether visitors can register.
      </p>
      {!items ? (
        <Loading />
      ) : !services.length ? (
        <p className="fsa-muted">No service with attendance in the next four weeks.</p>
      ) : (
        <div className="fsa-tablewrap">
          <table className="fsa-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Next session</th>
                <th>Opens / closes</th>
                <th>Lateness</th>
                <th>Expected</th>
                <th>Check-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {services.map(({ s, count }) => {
                const before = Math.round((new Date(s.startsAt).getTime() - new Date(s.opensAt).getTime()) / 60000);
                const after = Math.round((new Date(s.closesAt).getTime() - new Date(s.endsAt).getTime()) / 60000);
                return (
                  <tr key={s.serviceId}>
                    <td>
                      <b>{s.name}</b>
                      <div className="fsa-muted">{count} session(s) in 4 weeks</div>
                    </td>
                    <td>
                      {s.date} · {fmtTime(s.startsAt, s.timeZone)}
                    </td>
                    <td>
                      {before} min before · {after} min after the end
                    </td>
                    <td>{s.lateTracking ? `After ${s.graceMinutes} min grace` : "Not tracked"}</td>
                    <td>{s.eligible === "all" ? "All members" : s.eligible === "branch" ? "Location members" : s.eligible === "department" ? "Ministry / department" : "Group members"}</td>
                    <td>
                      {[s.members && "Members", s.visitors && "Visitors", s.qr && "QR"].filter(Boolean).join(" · ")}
                    </td>
                    <td>
                      <Link to={`${sch}/services/${s.serviceId}/edit`} className="fsa-btn fsa-btn--ghost fsa-btn--sm">
                        Edit
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ==================================================================== live */

function LiveTab({ organizationId, perms }: TabProps) {
  const { selected, picker } = useSessionPicker(organizationId);
  const [data, setData] = useState<LiveData | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    setData(null);
    const load = () =>
      checkinApi
        .live(organizationId, selected)
        .then((x) => alive && (setData(x), setErr("")))
        .catch((e) => alive && setErr(errorMessage(e, "Live attendance could not be loaded.")));
    void load();
    const id = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [organizationId, selected]);
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <Activity aria-hidden="true" /> Live attendance
        </h2>
        {data && (
          <div className="fsa-inline">
            <StatePill state={data.session.state} />
            <span className="fsa-muted">
              <Monitor aria-hidden="true" className="fck-ico" /> {data.activeDisplays} screen(s) connected · updates every 10 s
            </span>
          </div>
        )}
      </header>
      {picker}
      {err && <Alert>{err}</Alert>}
      {selected && !data && !err && <Loading />}
      {data && (
        <>
          <Stats s={data.stats} />
          <div className="fsa-inline">
            {data.visitorKioskPath && (
              <Link to={data.visitorKioskPath} target="_blank" className="fsa-btn fsa-btn--ghost fsa-btn--sm">
                <UserPlus aria-hidden="true" /> Register a visitor (staff)
              </Link>
            )}
          </div>
          <h3 className="fck-h3">Activity</h3>
          {!perms.view_attendance ? (
            <p className="fsa-muted">Names are visible to people allowed to view attendance.</p>
          ) : data.activity.length === 0 ? (
            <p className="fsa-muted">Nobody has checked in yet.</p>
          ) : (
            <ul className="fck-feed">
              {data.activity.map((a, i) => (
                <li key={i} className={`fck-feed__${a.kind}`}>
                  <span className="fck-feed__time">{fmtTime(a.at, data.timeZone)}</span>
                  <b>{a.name}</b>
                  <span>
                    {a.kind === "member"
                      ? `checked in${a.lateMinutes ? ` · ${a.lateMinutes} min late` : ""}${a.method && a.method !== "qr" ? ` · ${a.method.replace("_", " ")}` : ""}`
                      : a.kind === "review"
                        ? `checked in — to review (${a.flagReason})`
                        : a.kind === "first_visitor"
                          ? "first-time visitor"
                          : a.kind === "visitor"
                            ? "visitor"
                            : a.kind}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/* ================================================================= members */

function MembersTab({ organizationId, perms }: TabProps) {
  const { selected, picker } = useSessionPicker(organizationId);
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [err, setErr] = useState("");
  const [history, setHistory] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!selected) return;
    const c = new AbortController();
    setRows(null);
    checkinApi
      .members(organizationId, selected, { status }, c.signal)
      .then((x) => !c.signal.aborted && setRows(x.items))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Members could not be loaded.")));
    return () => c.abort();
  }, [organizationId, selected, status]);
  if (!perms.view_attendance) return <Alert>You need “View attendance” to see member attendance.</Alert>;
  const shown = (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <Users aria-hidden="true" /> Member attendance
        </h2>
      </header>
      {picker}
      <div className="fsa-filters">
        <label className="fck-search">
          <Search aria-hidden="true" />
          <input placeholder="Search a member" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">All statuses</option>
          {Object.entries(MEMBER_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {err && <Alert>{err}</Alert>}
      {selected && !rows && !err && <Loading />}
      {rows && (
        <div className="fsa-tablewrap">
          <table className="fsa-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Status</th>
                <th>Arrival</th>
                <th>How</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.membershipId}>
                  <td>
                    {r.name}
                    {!r.expected && <div className="fsa-muted">not in the expected list</div>}
                  </td>
                  <td>
                    <span className={`fck-status fck-status--${r.status}`}>{MEMBER_STATUS[r.status]}</span>
                    {r.lateMinutes > 0 && <small className="fsa-muted"> {r.lateMinutes} min</small>}
                  </td>
                  <td>{r.arrivalLocal || "—"}</td>
                  <td className="fsa-muted">{r.method?.replace("_", " ") ?? "—"}</td>
                  <td className="fsa-muted">{r.flagReason || r.note || ""}</td>
                  <td>
                    <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setHistory({ id: r.membershipId, name: r.name })}>
                      History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="fsa-muted">Nobody matches.</p>}
        </div>
      )}
      {history && <MemberHistory organizationId={organizationId} member={history} onClose={() => setHistory(null)} />}
    </section>
  );
}

function MemberHistory({ organizationId, member, onClose }: { organizationId: string; member: { id: string; name: string }; onClose: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof checkinApi.memberHistory>> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const c = new AbortController();
    checkinApi
      .memberHistory(organizationId, member.id, {}, c.signal)
      .then((x) => !c.signal.aborted && setData(x))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "History could not be loaded.")));
    return () => c.abort();
  }, [organizationId, member.id]);
  return (
    <div className="fsa-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fsa-modal__panel fsa-modal__panel--wide fck-modal" role="dialog" aria-modal="true" aria-label={`${member.name} — attendance history`}>
        <header className="fsa-card__head">
          <h2>{member.name} — last 90 days</h2>
          <button type="button" className="fsa-iconbtn" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        {err && <Alert>{err}</Alert>}
        {!data && !err && <Loading />}
        {data && (
          <>
            <p className="fsa-muted">
              {data.totals.present} present (of which {data.totals.late} late) · {data.totals.excused} excused · {data.totals.absent} absent · {data.totals.sessions} sessions
            </p>
            <div className="fsa-tablewrap">
              <table className="fsa-table">
                <tbody>
                  {data.items.map((i) => (
                    <tr key={i.occurrenceId}>
                      <td>{i.date}</td>
                      <td>{i.name}</td>
                      <td>
                        <span className={`fck-status fck-status--${i.status}`}>{MEMBER_STATUS[i.status] ?? i.status}</span>
                      </td>
                      <td>
                        {i.arrivalLocal}
                        {i.lateMinutes ? ` (+${i.lateMinutes} min)` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ================================================================ visitors */

function VisitorsTab({ organizationId, perms }: TabProps) {
  const { selected, picker } = useSessionPicker(organizationId);
  const [data, setData] = useState<Awaited<ReturnType<typeof checkinApi.visitors>> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!selected) return;
    const c = new AbortController();
    setData(null);
    checkinApi
      .visitors(organizationId, selected, c.signal)
      .then((x) => !c.signal.aborted && setData(x))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Visitors could not be loaded.")));
    return () => c.abort();
  }, [organizationId, selected]);
  if (!perms.view_attendance) return <Alert>You need “View attendance” to see visitor check-ins.</Alert>;
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <UserPlus aria-hidden="true" /> Visitor check-ins
        </h2>
        {data && (
          <Link to={data.kioskPath} target="_blank" className="fsa-btn fsa-btn--ghost fsa-btn--sm">
            Register a visitor <ExternalLink aria-hidden="true" />
          </Link>
        )}
      </header>
      <p className="fsa-muted">Visitors register with your existing visitor form; their details and prayer requests stay in Visitors &amp; Connections with its own permissions.</p>
      {picker}
      {err && <Alert>{err}</Alert>}
      {selected && !data && !err && <Loading />}
      {data &&
        (data.items.length === 0 ? (
          <p className="fsa-muted">No visitor registered for this session.</p>
        ) : (
          <div className="fsa-tablewrap">
            <table className="fsa-table">
              <thead>
                <tr>
                  <th>Visitor</th>
                  <th>Time</th>
                  <th>Visit</th>
                  <th>Guests</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.visitId}>
                    <td>
                      <Link to={`/organizations/${encodeURIComponent(organizationId)}/admin/connect`}>{v.name}</Link>
                    </td>
                    <td>{fmtTime(v.at, data.session.timeZone)}</td>
                    <td>{v.firstTime ? <span className="fck-status fck-status--first">First time</span> : "Returning"}</td>
                    <td>{v.guests}</td>
                    <td className="fsa-muted">{v.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}

/* ================================================================== manual */

function ManualTab({ organizationId, perms }: TabProps) {
  const { selected, picker, items } = useSessionPicker(organizationId);
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState<{ membershipId: string; name: string }[]>([]);
  const [status, setStatus] = useState("present");
  const [arrival, setArrival] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const session = items?.find((s) => s.id === selected);

  useEffect(() => {
    if (!selected) return;
    const c = new AbortController();
    checkinApi
      .members(organizationId, selected, {}, c.signal)
      .then((x) => !c.signal.aborted && setRows(x.items))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Members could not be loaded.")));
    return () => c.abort();
  }, [organizationId, selected, tick]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setExtra([]);
      return;
    }
    const c = new AbortController();
    const id = setTimeout(() => {
      checkinApi
        .searchMembers(organizationId, q.trim(), c.signal)
        .then((x) => !c.signal.aborted && setExtra(x.items))
        .catch(() => undefined);
    }, 300);
    return () => {
      clearTimeout(id);
      c.abort();
    };
  }, [organizationId, q]);

  if (!perms.manage_attendance) return <Alert>You need “Manage attendance” to record attendance by hand.</Alert>;
  const listed = (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  const outside = extra.filter((e) => !(rows ?? []).some((r) => r.membershipId === e.membershipId));
  const toggle = (id: string) => {
    const n = new Set(pick);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setPick(n);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await checkinApi.manual(organizationId, selected, { memberIds: [...pick], status, arrivalTime: arrival || undefined, note: note || undefined, reason });
      setMsg(`${r.changed} member(s) updated. The change is in the audit log.`);
      setPick(new Set());
      setReason("");
      setNote("");
      setTick((x) => x + 1);
    } catch (x) {
      setErr(errorMessage(x, "Attendance could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <ClipboardEdit aria-hidden="true" /> Manual attendance
        </h2>
      </header>
      <p className="fsa-muted">Mark members present, late, absent or excused, correct an arrival time, or clear a record. A reason is required and every change is audited.</p>
      {picker}
      {err && <Alert>{err}</Alert>}
      {msg && <p className="fsa-ok">{msg}</p>}
      {selected && (
        <form className="fck-manual" onSubmit={save}>
          <div className="fck-manual__list">
            <label className="fck-search">
              <Search aria-hidden="true" />
              <input placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            {!rows ? (
              <Loading />
            ) : (
              <ul>
                {[...listed, ...outside.map((o) => ({ membershipId: o.membershipId, name: o.name, status: "not_yet" as const, arrivalLocal: "", expected: false }))].map((r) => (
                  <li key={r.membershipId}>
                    <label>
                      <input type="checkbox" checked={pick.has(r.membershipId)} onChange={() => toggle(r.membershipId)} />
                      <span>{r.name}</span>
                      <span className={`fck-status fck-status--${r.status}`}>{MEMBER_STATUS[r.status]}</span>
                      {r.arrivalLocal && <small className="fsa-muted">{r.arrivalLocal}</small>}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="fck-manual__form">
            <div className="fsa-seg" role="radiogroup" aria-label="Mark as">
              {(["present", "late", "absent", "excused", "clear"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={status === s} className={status === s ? "is-on" : ""} onClick={() => setStatus(s)}>
                  {s === "clear" ? "Clear" : MEMBER_STATUS[s]}
                </button>
              ))}
            </div>
            {(status === "present" || status === "late") && (
              <label className="fsa-field">
                <span>Arrival time {session ? `(${session.timeZone})` : ""} {status === "late" ? "— required" : "— optional"}</span>
                <input type="time" value={arrival} onChange={(e) => setArrival(e.target.value)} required={status === "late"} />
              </label>
            )}
            <label className="fsa-field">
              <span>Reason (required, kept in the audit log)</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={300} placeholder="e.g. Signed the paper sheet" />
            </label>
            <label className="fsa-field">
              <span>Note (optional, visible to staff)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </label>
            <button type="submit" className="fsa-btn fsa-btn--primary" disabled={busy || !pick.size || reason.trim().length < 3}>
              {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />} Save for {pick.size} member(s)
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/* ============================================================= corrections */

function CorrectionsTab({ organizationId, perms }: TabProps) {
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState<{ items: Correction[]; flagged: Flagged[] } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!perms.manage_attendance_corrections) return;
    const c = new AbortController();
    checkinApi
      .corrections(organizationId, status, c.signal)
      .then((x) => !c.signal.aborted && setData(x))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "Requests could not be loaded.")));
    return () => c.abort();
  }, [organizationId, status, tick, perms.manage_attendance_corrections]);
  if (!perms.manage_attendance_corrections) return <Alert>You need “Manage attendance corrections” to review requests.</Alert>;
  async function act(f: () => Promise<unknown>) {
    setErr("");
    try {
      await f();
      setTick((x) => x + 1);
    } catch (e) {
      setErr(errorMessage(e, "That did not work."));
    }
  }
  return (
    <>
      {err && <Alert>{err}</Alert>}
      <section className="fsa-card">
        <header className="fsa-card__head">
          <h2>
            <Lock aria-hidden="true" /> Check-ins to review
          </h2>
        </header>
        <p className="fsa-muted">Held by your verification policy (approval required, outside the area, several members from one phone…). They do not count until confirmed.</p>
        {!data ? (
          <Loading />
        ) : data.flagged.length === 0 ? (
          <p className="fsa-muted">Nothing to review.</p>
        ) : (
          <ul className="fck-list">
            {data.flagged.map((f) => (
              <li key={f.entryId}>
                <div>
                  <b>{f.member}</b>
                  <span className="fsa-muted">
                    {f.session} · {f.arrivalLocal} · {f.reason}
                  </span>
                </div>
                <div className="fsa-inline">
                  <button type="button" className="fsa-btn fsa-btn--primary fsa-btn--sm" onClick={() => void act(() => checkinApi.reviewFlagged(organizationId, f.entryId, "approve"))}>
                    Confirm
                  </button>
                  <button type="button" className="fsa-btn fsa-btn--danger fsa-btn--sm" onClick={() => void act(() => checkinApi.reviewFlagged(organizationId, f.entryId, "reject"))}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="fsa-card">
        <header className="fsa-card__head">
          <h2>
            <MessageSquareWarning aria-hidden="true" /> Correction requests
          </h2>
          <div className="fsa-seg" role="tablist">
            {["pending", "approved", "rejected", "cancelled"].map((s) => (
              <button key={s} type="button" role="tab" aria-selected={status === s} className={status === s ? "is-on" : ""} onClick={() => setStatus(s)}>
                {s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </header>
        {!data ? (
          <Loading />
        ) : data.items.length === 0 ? (
          <p className="fsa-muted">No {status} request.</p>
        ) : (
          <ul className="fck-list">
            {data.items.map((r) => (
              <li key={r.id}>
                <div>
                  <b>
                    {r.member} → {r.requested}
                    {r.arrivalTime ? ` at ${r.arrivalTime}` : ""}
                  </b>
                  <span className="fsa-muted">
                    {r.session} · “{r.note}”{r.reviewNote ? ` · reply: ${r.reviewNote}` : ""}
                  </span>
                </div>
                {r.status === "pending" ? (
                  <div className="fsa-inline">
                    <input className="fck-note" placeholder="Reply (optional)" value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                    <button type="button" className="fsa-btn fsa-btn--primary fsa-btn--sm" onClick={() => void act(() => checkinApi.reviewCorrection(organizationId, r.id, "approve", notes[r.id] ?? ""))}>
                      Approve
                    </button>
                    <button type="button" className="fsa-btn fsa-btn--danger fsa-btn--sm" onClick={() => void act(() => checkinApi.reviewCorrection(organizationId, r.id, "reject", notes[r.id] ?? ""))}>
                      Reject
                    </button>
                  </div>
                ) : (
                  <span className={`fck-status fck-status--${r.status}`}>{r.status}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/* ================================================================= reports */

function ReportsTab({ organizationId, perms }: TabProps) {
  const [q, setQ] = useState(() => {
    const d = new Date();
    const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { from: ymd(new Date(d.getTime() - 29 * 86400000)), to: ymd(d), period: "", service: "", branch: "", department: "", group: "" };
  });
  const { options, services } = useScheduleOptions(organizationId);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const c = new AbortController();
    listGroups(organizationId, { pageSize: 100 }, c.signal)
      .then((r) => !c.signal.aborted && setGroups(r.items.map((g) => ({ id: g.id, name: g.name }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId]);
  const filters = { from: q.from, to: q.to, period: q.period || undefined, service: q.service || undefined, branch: q.branch || undefined, department: q.department || undefined, group: q.group || undefined };
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (!perms.view_attendance) return;
    const c = new AbortController();
    setData(null);
    checkinApi
      .reports(organizationId, filters, c.signal)
      .then((x) => !c.signal.aborted && setData(x))
      .catch((e) => !c.signal.aborted && setErr(errorMessage(e, "The report could not be loaded.")));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, q, perms.view_attendance]);
  if (!perms.view_attendance) return <Alert>You need “View attendance” to see reports.</Alert>;
  const max = Math.max(1, ...(data?.trend ?? []).map((b) => b.present + b.visitors));
  const exp = async (kind: string, format: string) => {
    setBusy(kind + format);
    setErr("");
    try {
      await checkinApi.exportReport(organizationId, { ...filters, period: data?.period, kind, format });
    } catch (e) {
      setErr(errorMessage(e, "The export failed."));
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="fsa-card fck-report">
      <header className="fsa-card__head">
        <h2>
          <BarChart3 aria-hidden="true" /> Attendance reports
        </h2>
        <div className="fsa-filters">
          <label>
            From <input type="date" value={q.from} onChange={(e) => setQ({ ...q, from: e.target.value })} />
          </label>
          <label>
            To <input type="date" value={q.to} onChange={(e) => setQ({ ...q, to: e.target.value })} />
          </label>
          <select value={q.period} onChange={(e) => setQ({ ...q, period: e.target.value })} aria-label="Group by">
            <option value="">Automatic</option>
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
            <option value="year">Annual</option>
          </select>
          <select value={q.service} onChange={(e) => setQ({ ...q, service: e.target.value })} aria-label="Service">
            <option value="">All services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {options && options.branches.length > 1 && (
            <select value={q.branch} onChange={(e) => setQ({ ...q, branch: e.target.value })} aria-label="Location">
              <option value="">All locations</option>
              {options.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          {options && options.departments.length > 0 && (
            <select value={q.department} onChange={(e) => setQ({ ...q, department: e.target.value })} aria-label="Ministry">
              <option value="">All ministries</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          {groups.length > 0 && (
            <select value={q.group} onChange={(e) => setQ({ ...q, group: e.target.value })} aria-label="Group">
              <option value="">All groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      {err && <Alert>{err}</Alert>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="fck-stats">
            {(
              [
                ["Sessions", data.totals.sessions],
                ["Present", data.totals.present],
                ["Late", data.totals.late],
                ["Excused", data.totals.excused],
                ["Absent", data.totals.absent],
                ["Visitors", data.totals.visitors],
                ["First-time", data.totals.firstTimeVisitors],
                ["Average / session", data.totals.average],
                ["Attendance rate", data.totals.rate === null ? "—" : `${data.totals.rate}%`],
              ] as const
            ).map(([l, v]) => (
              <div key={l} className="fck-stat">
                <b>{v}</b>
                <span>{l}</span>
              </div>
            ))}
          </div>
          {perms.export_attendance_reports && (
            <div className="fsa-inline fck-noprint">
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={Boolean(busy)} onClick={() => void exp("sessions", "csv")}>
                <Download aria-hidden="true" /> Sessions CSV
              </button>
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={Boolean(busy)} onClick={() => void exp("sessions", "pdf")}>
                <Download aria-hidden="true" /> Sessions PDF
              </button>
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={Boolean(busy)} onClick={() => void exp("trend", "csv")}>
                <Download aria-hidden="true" /> Trend CSV
              </button>
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" disabled={Boolean(busy)} onClick={() => void exp("late", "csv")}>
                <Download aria-hidden="true" /> Late arrivals CSV
              </button>
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => window.print()}>
                <Printer aria-hidden="true" /> Print
              </button>
            </div>
          )}
          <h3 className="fck-h3">Trend ({data.period === "day" ? "daily" : data.period === "week" ? "weekly" : data.period === "month" ? "monthly" : "annual"})</h3>
          {data.trend.length === 0 ? (
            <p className="fsa-muted">No session in this period.</p>
          ) : (
            <div className="fck-bars" role="img" aria-label="Members present and visitors per period">
              {data.trend.map((b) => (
                <div key={b.key} className="fck-bars__col" title={`${b.key}: ${b.present} present, ${b.visitors} visitors`}>
                  <div className="fck-bars__stack" style={{ height: `${((b.present + b.visitors) / max) * 100}%` }}>
                    <span className="fck-bars__v" style={{ flexGrow: b.visitors }} />
                    <span className="fck-bars__m" style={{ flexGrow: b.present }} />
                  </div>
                  <small>{b.key.length > 7 ? b.key.slice(5) : b.key}</small>
                </div>
              ))}
            </div>
          )}
          <p className="fsa-muted fck-legend">
            <span className="fck-bars__m" /> Members present <span className="fck-bars__v" /> Visitors
          </p>
          <div className="fsa-two">
            <div>
              <h3 className="fck-h3">Sessions</h3>
              <div className="fsa-tablewrap">
                <table className="fsa-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Session</th>
                      <th>Present</th>
                      <th>Late</th>
                      <th>Visitors</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions
                      .slice()
                      .reverse()
                      .map((s) => (
                        <tr key={s.id}>
                          <td>{s.date}</td>
                          <td>
                            {s.name}
                            {s.status === "cancelled" && <span className="fsa-muted"> (cancelled)</span>}
                          </td>
                          <td>{s.stats.present}</td>
                          <td>{s.stats.late}</td>
                          <td>{s.stats.visitors}</td>
                          <td>{s.stats.rate === null ? "—" : `${s.stats.rate}%`}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h3 className="fck-h3">Late arrivals</h3>
              {data.lateMembers.length === 0 ? (
                <p className="fsa-muted">No late arrival (or lateness is not tracked).</p>
              ) : (
                <table className="fsa-table">
                  <tbody>
                    {data.lateMembers.map((m) => (
                      <tr key={m.membershipId}>
                        <td>{m.name}</td>
                        <td>{m.times}×</td>
                        <td>avg {m.averageMinutes} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          <p className="fsa-muted">“Expected” and “absent” use today's member list (who belongs to the location, ministry or group now).</p>
        </>
      )}
    </section>
  );
}

/* ================================================================ settings */

function SettingsTab({ organizationId, perms }: TabProps) {
  const [s, setS] = useState<CheckinSettings | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    checkinApi
      .settings(organizationId)
      .then(setS)
      .catch((e) => setErr(errorMessage(e, "Settings could not be loaded.")));
  }, [organizationId]);
  useEffect(load, [load]);
  if (err && !s) return <Alert>{err}</Alert>;
  if (!s) return <Loading />;
  const can = perms.manage_checkin_settings;
  const set = (patch: Partial<CheckinSettings>) => setS({ ...s, ...patch });
  async function save() {
    if (!s) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const { defaultDisplay: _d, ...rest } = s;
      void _d;
      setS(await checkinApi.saveSettings(organizationId, rest));
      setMsg("Settings saved. Screens update now.");
    } catch (e) {
      setErr(errorMessage(e, "Settings could not be saved."));
    } finally {
      setBusy(false);
    }
  }
  const num = (k: keyof CheckinSettings, label: string, min: number, max: number, help: string) => (
    <label className="fsa-field">
      <span>{label}</span>
      <input type="number" min={min} max={max} value={Number(s[k])} disabled={!can} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<CheckinSettings>)} />
      <small className="fsa-muted">{help}</small>
    </label>
  );
  const notify: [keyof CheckinSettings["notify"], string][] = [
    ["memberConfirmation", "Tell members their presence was recorded"],
    ["attendanceOpen", "Tell expected members when attendance opens"],
    ["attendanceClosing", "Remind members who have not checked in when attendance closes soon"],
    ["lateToStaff", "Tell staff about late arrivals"],
    ["corrections", "Correction requests and decisions"],
    ["suspicious", "Check-ins that need review"],
    ["displayOffline", "A screen disconnected"],
  ];
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <Settings aria-hidden="true" /> Smart Check-in settings
        </h2>
        {can && (
          <button type="button" className="fsa-btn fsa-btn--primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />} Save
          </button>
        )}
      </header>
      {!can && <p className="fsa-muted">Read-only: “Manage Smart Check-in settings” is needed to change these.</p>}
      {err && <Alert>{err}</Alert>}
      {msg && <p className="fsa-ok">{msg}</p>}
      <div className="fck-settings">
        <div className="fck-row">
          <Switch on={s.enabled} disabled={!can} onChange={(v) => set({ enabled: v })} label="Smart Check-in on" />
          <span>Smart Check-in is on (screens show QR codes while attendance is open)</span>
        </div>
        <h3 className="fck-h3">QR code security</h3>
        <div className="fsa-grid fck-grid3">
          {num("qrRotationSeconds", "QR code changes every (seconds)", 15, 600, "A photo of an old code stops working after two changes.")}
          {num("passMinutes", "Time to finish a check-in after scanning (minutes)", 2, 60, "Never beyond the closing time.")}
          {num("closingSoonMinutes", "“Closing soon” (minutes before closing)", 1, 120, "Screens turn amber.")}
        </div>
        <h3 className="fck-h3">Member identification</h3>
        <div className="fck-row">
          <Switch on={s.emailVerification} disabled={!can} onChange={(v) => set({ emailVerification: v })} label="Email code" />
          <span>Members who are not signed in can confirm their identity with a code sent to their account email</span>
        </div>
        <div className="fck-row">
          <Switch on={s.selfService} disabled={!can} onChange={(v) => set({ selfService: v })} label="Self-service" />
          <span>Members can submit their presence from My Attendance while attendance is open</span>
        </div>
        {num("trustedDeviceDays", "A trusted device stays trusted for (days)", 1, 730, "Members can remove their devices in My Attendance.")}
        <h3 className="fck-h3">Verification policy</h3>
        <div className="fsa-seg" role="radiogroup" aria-label="Verification policy">
          {(
            [
              ["standard", "Standard"],
              ["trusted_device", "Signed in or trusted device"],
              ["approval", "Approval required"],
              ["location", "Location (with consent)"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={s.verification === k} disabled={!can} className={s.verification === k ? "is-on" : ""} onClick={() => set({ verification: k })}>
              {l}
            </button>
          ))}
        </div>
        <p className="fsa-muted">
          {s.verification === "standard"
            ? "Check-ins are recorded at once; unusual ones (one phone for several members, many from one connection) are held for review."
            : s.verification === "trusted_device"
              ? "Check-ins with only an emailed code are held for review; signed-in members and trusted devices are recorded at once."
              : s.verification === "approval"
                ? "Every QR check-in is held until an administrator confirms it."
                : "Members may share their location for the check-in (never required). Without it, or outside the area, the check-in is held for review."}
        </p>
        {s.verification === "location" && (
          <div className="fsa-grid fck-grid3">
            <label className="fsa-field">
              <span>Latitude</span>
              <input type="number" step="0.000001" value={s.location.lat ?? ""} disabled={!can} onChange={(e) => set({ location: { ...s.location, lat: e.target.value === "" ? null : Number(e.target.value) } })} />
            </label>
            <label className="fsa-field">
              <span>Longitude</span>
              <input type="number" step="0.000001" value={s.location.lng ?? ""} disabled={!can} onChange={(e) => set({ location: { ...s.location, lng: e.target.value === "" ? null : Number(e.target.value) } })} />
            </label>
            <label className="fsa-field">
              <span>Radius (meters)</span>
              <input type="number" min={25} max={5000} value={s.location.radiusMeters} disabled={!can} onChange={(e) => set({ location: { ...s.location, radiusMeters: Number(e.target.value) } })} />
            </label>
          </div>
        )}
        <h3 className="fck-h3">Notifications</h3>
        {notify.map(([k, l]) => (
          <div key={k} className="fck-row">
            <Switch on={s.notify[k]} disabled={!can} onChange={(v) => set({ notify: { ...s.notify, [k]: v } })} label={l} />
            <span>{l}</span>
          </div>
        ))}
        <p className="fsa-muted">
          <RefreshCw aria-hidden="true" className="fck-ico" /> Screen colors, texts and QR size are set per screen in Display Customization.
        </p>
      </div>
    </section>
  );
}

/* ============================================================= permissions */

function PermissionsTab({ organizationId, perms }: TabProps) {
  const list: [string, string, string][] = [
    ["view_checkin", "View Smart Check-in", "Open this section: sessions, live numbers, screens."],
    ["manage_checkin_displays", "Manage check-in screens", "Create screens, copy / regenerate / disable / revoke their links."],
    ["control_checkin_displays", "Control check-in screens", "Change QR size, mode, colors and texts remotely; open or close attendance."],
    ["view_attendance", "View attendance", "See names in live attendance, member and visitor lists, reports."],
    ["manage_attendance", "Manage attendance", "Record attendance by hand."],
    ["manage_attendance_corrections", "Manage attendance corrections", "Approve or reject correction requests and held check-ins."],
    ["export_attendance_reports", "Export attendance reports", "Download CSV and PDF reports."],
    ["manage_checkin_settings", "Manage Smart Check-in settings", "QR rotation, verification policy, notifications."],
  ];
  return (
    <section className="fsa-card">
      <header className="fsa-card__head">
        <h2>
          <KeyRound aria-hidden="true" /> Permissions
        </h2>
        <Link to={`/organizations/${encodeURIComponent(organizationId)}/admin/settings`} className="fsa-btn fsa-btn--ghost fsa-btn--sm">
          Settings &amp; Roles <ExternalLink aria-hidden="true" />
        </Link>
      </header>
      <p className="fsa-muted">Smart Check-in uses your organization's roles. Grant these permissions to administrators in Settings &amp; Roles. Screens themselves have no permission at all.</p>
      <ul className="fck-list">
        {list.map(([id, l, d]) => (
          <li key={id}>
            <div>
              <b>{l}</b>
              <span className="fsa-muted">{d}</span>
            </div>
            <span className={`fck-status fck-status--${perms[id] ? "present" : "not_yet"}`}>{perms[id] ? "You have it" : "Not granted"}</span>
          </li>
        ))}
      </ul>
      <p className="fsa-muted">
        <ClipboardList aria-hidden="true" className="fck-ico" /> Every change made here (screens, manual attendance, corrections, settings, exports) is recorded in the audit log.
      </p>
    </section>
  );
}
