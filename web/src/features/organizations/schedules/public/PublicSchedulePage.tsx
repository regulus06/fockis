/**
 * PublicSchedulePage — /organizations/:organizationId/schedule (no sign-in).
 * Weekly schedule, monthly calendar, upcoming services, opening hours,
 * special hours, location and in-person / online filters. Only published
 * information is returned by the server.
 */

import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, List, Loader2 } from "lucide-react";

import { DAY_SHORT, PARTICIPATION_LABEL, addDays, range, useRefreshing, weekdayOf, ymdLabel } from "../scheduleFormat";
import { iconFor } from "../serviceIcons";
import { schedulesApi, type PublicOccurrence } from "../schedulesApi";
import {
  PublicNextOpening,
  PublicOrganizationOpeningHours,
  PublicOrganizationOpeningStatus,
  PublicServiceSchedule,
  PublicServiceStatus,
  PublicTemporaryClosureNotice,
  PublicTodayAtAGlance,
  PublicUpcomingServices,
  ScheduleContextProvider,
  usePublicSchedule,
} from "./PublicScheduleParts";
import "./publicSchedule.scss";

export default function PublicSchedulePage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const [params, setParams] = useSearchParams();
  const branch = params.get("branch") || "";
  const state = usePublicSchedule(organizationId, branch);
  const { data, loading, error } = state;
  const [view, setView] = useState<"week" | "month" | "agenda">("week");
  const [how, setHow] = useState<"" | "in_person" | "online">("");
  const org = `/organizations/${encodeURIComponent(organizationId)}`;

  if (!data) {
    return (
      <div className="fss-page">
        <div className="fss-page__inner">
          {loading ? (
            <p className="fss-loading">
              <Loader2 className="fss-spin" aria-hidden="true" /> Loading the schedule…
            </p>
          ) : (
            <p className="fss-empty">{error ? "The schedule could not be loaded." : "No schedule."}</p>
          )}
        </div>
      </div>
    );
  }
  if (!data.enabled) {
    return (
      <div className="fss-page">
        <div className="fss-page__inner">
          <Link to={org} className="fss-back">
            <ArrowLeft aria-hidden="true" /> Back
          </Link>
          <p className="fss-empty">This organization does not publish a schedule.</p>
        </div>
      </div>
    );
  }
  const setBranch = (b: string) => {
    const q = new URLSearchParams(params);
    if (b) q.set("branch", b);
    else q.delete("branch");
    setParams(q, { replace: true });
  };

  return (
    <ScheduleContextProvider state={state} organizationId={organizationId}>
      <div className="fss-page">
        <div className="fss-page__inner">
          <Link to={org} className="fss-back">
            <ArrowLeft aria-hidden="true" /> Back to the organization
          </Link>
          <header className="fss-page__head">
            <h1>
              <CalendarDays aria-hidden="true" /> {data.wording.sectionTitle}
            </h1>
            <PublicOrganizationOpeningStatus />
          </header>

          <div className="fss-filters">
            {data.branches.length > 1 && (
              <label>
                <span>Location</span>
                <select value={branch || data.branch?.id || ""} onChange={(e) => setBranch(e.target.value)}>
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {b.primary ? " (main)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span>Attend</span>
              <select value={how} onChange={(e) => setHow(e.target.value as typeof how)}>
                <option value="">In person &amp; online</option>
                <option value="in_person">In person</option>
                <option value="online">Online</option>
              </select>
            </label>
            {data.settings.publicCalendar && (
              <div className="fss-seg" role="tablist" aria-label="View">
                {(["week", "month", "agenda"] as const).map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "is-on" : ""} onClick={() => setView(v)}>
                    {v === "week" ? "Weekly" : v === "month" ? "Monthly" : "Agenda"}
                  </button>
                ))}
              </div>
            )}
          </div>

          <PublicTemporaryClosureNotice />

          <div className="fss-page__grid">
            <main>
              <PublicTodayAtAGlance />
              {view === "week" && (
                <section className="fss-block">
                  <h2>Weekly schedule</h2>
                  <PublicServiceSchedule />
                </section>
              )}
              {view !== "week" && <CalendarView organizationId={organizationId} branch={branch || data.branch?.id || ""} how={how} mode={view} weekStart={data.settings.weekStart} format={data.settings.timeFormat} />}
              <section className="fss-block">
                <h2>Upcoming</h2>
                <PublicUpcomingServices count={10} />
              </section>
            </main>
            <aside>
              <PublicOrganizationOpeningHours />
              <PublicNextOpening />
              {data.otherHours.map((h) => (
                <div key={`${h.kind}-${h.branchId}`} className="fss-hours fss-hours--other">
                  <h3>{h.label || h.kind.replace(/_/g, " ")}</h3>
                  <dl>
                    {h.days
                      .filter((d) => d.mode !== "closed")
                      .map((d) => (
                        <div key={d.day}>
                          <dt>{DAY_SHORT[d.day]}</dt>
                          <dd>{d.mode === "24h" ? "24 hours" : d.periods.map((p) => range(p.open, p.close, data.settings.timeFormat)).join(", ") || (d.mode === "appointment" ? "By appointment" : "")}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              ))}
              {data.branch?.address && (
                <p className="fss-address">
                  <strong>{data.branch.name}</strong>
                  <span>{data.branch.address}</span>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.branch.address)}`} target="_blank" rel="noopener noreferrer">
                    Get directions
                  </a>
                </p>
              )}
            </aside>
          </div>
        </div>
      </div>
    </ScheduleContextProvider>
  );
}

function monthStart(ymd: string) {
  return `${ymd.slice(0, 7)}-01`;
}

function CalendarView({ organizationId, branch, how, mode, weekStart, format }: { organizationId: string; branch: string; how: string; mode: "month" | "agenda"; weekStart: 0 | 1; format: "12" | "24" }) {
  const [anchor, setAnchor] = useState(() => monthStart(new Date().toISOString().slice(0, 10)));
  const from = mode === "month" ? anchor : new Date().toISOString().slice(0, 10);
  const to = mode === "month" ? addDays(monthStart(addDays(anchor, 32)), -1) : addDays(from, 60);
  const { data, loading } = useRefreshing((s) => schedulesApi.publicCalendar(organizationId, { from, to, branch: branch || undefined, participation: how || undefined }, s), [organizationId, from, to, branch, how], 120000);
  const now = useMemo(() => (data ? new Date(data.serverTime).getTime() : Date.now()), [data]);
  const byDay = useMemo(() => {
    const m = new Map<string, PublicOccurrence[]>();
    for (const o of data?.items ?? []) m.set(o.date, [...(m.get(o.date) ?? []), o]);
    return m;
  }, [data]);
  const svcPath = `/organizations/${encodeURIComponent(organizationId)}/services/`;

  if (mode === "agenda") {
    return (
      <section className="fss-block">
        <h2>
          <List aria-hidden="true" /> Agenda — next 60 days
        </h2>
        {loading && !data ? <p className="fss-empty">Loading…</p> : null}
        {[...byDay.entries()].map(([day, list]) => (
          <div key={day} className="fss-agenda__day">
            <h3>{ymdLabel(day, { weekday: "long", month: "long", day: "numeric" })}</h3>
            <ul className="fss-agenda">
              {list.map((o) => (
                <li key={o.id}>
                  <span>{range(o.localStart, o.localEnd, format)}</span>
                  <Link to={`${svcPath}${o.serviceId}?date=${o.date}`}>{o.name}</Link>
                  <small>{o.participation === "online" ? "Online" : o.location || PARTICIPATION_LABEL[o.participation]}</small>
                  <PublicServiceStatus occ={o} now={now} format={format} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        {data && !data.items.length && <p className="fss-empty">Nothing scheduled.</p>}
      </section>
    );
  }

  const first = anchor;
  const lead = (weekdayOf(first) - weekStart + 7) % 7;
  const daysInMonth = Number(addDays(monthStart(addDays(anchor, 32)), -1).slice(8, 10));
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const heads = weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  return (
    <section className="fss-block">
      <div className="fss-month__head">
        <button type="button" className="fss-icon" aria-label="Previous month" onClick={() => setAnchor(monthStart(addDays(anchor, -1)))}>
          <ChevronLeft aria-hidden="true" />
        </button>
        <h2>{ymdLabel(anchor, { month: "long", year: "numeric" })}</h2>
        <button type="button" className="fss-icon" aria-label="Next month" onClick={() => setAnchor(monthStart(addDays(anchor, 32)))}>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <div className="fss-month" role="grid">
        {heads.map((d) => (
          <div key={d} className="fss-month__dow" role="columnheader">
            {DAY_SHORT[d]}
          </div>
        ))}
        {cells.map((day, i) => (
          <div key={i} className={`fss-month__cell${day ? "" : " is-empty"}`} role="gridcell">
            {day && <span className="fss-month__num">{Number(day.slice(8, 10))}</span>}
            {day &&
              (byDay.get(day) ?? []).slice(0, 3).map((o) => {
                const Icon = iconFor(o.icon);
                return (
                  <Link key={o.id} to={`${svcPath}${o.serviceId}?date=${o.date}`} className={`fss-month__item fss-month__item--${o.state}`} title={`${o.name} · ${range(o.localStart, o.localEnd, format)}`}>
                    <Icon aria-hidden="true" />
                    <span>
                      {o.localStart} {o.name}
                    </span>
                  </Link>
                );
              })}
            {day && (byDay.get(day)?.length ?? 0) > 3 && <small>+{(byDay.get(day)?.length ?? 0) - 3} more</small>}
          </div>
        ))}
      </div>
    </section>
  );
}
