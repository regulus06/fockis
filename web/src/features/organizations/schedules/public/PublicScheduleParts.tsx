/**
 * Shared public schedule components. Every public page template uses these
 * (no template keeps its own copy of the schedule): they read the published
 * data from the server, adapt their colors to the template (CSS variables)
 * and count down with a server-synchronized clock.
 *
 *   PublicOrganizationOpeningStatus · PublicOrganizationOpeningHours
 *   PublicServiceSchedule · PublicUpcomingServices · PublicServiceStatus
 *   PublicNextOpening · PublicNextService · PublicTemporaryClosureNotice
 *   PublicTodayAtAGlance · ScheduleSection (all of them, per the page settings)
 */

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CalendarDays, Clock, MapPin, PlayCircle, Radio, Video } from "lucide-react";

import { DAY_NAMES, DAY_SHORT, PARTICIPATION_LABEL, SERVICE_LABEL, clock, dateIn, dayText, openingLine, range, serviceLine, useRefreshing, useServerClock, weekdayOf, ymdLabel } from "../scheduleFormat";
import { iconFor } from "../serviceIcons";
import { schedulesApi, type PublicOccurrence, type PublicSchedule } from "../schedulesApi";
import "./publicSchedule.scss";

/* ------------------------------------------------------------- context */

interface Ctx {
  data: PublicSchedule | null;
  now: number;
  organizationId: string;
  refresh: () => void;
}
const ScheduleCtx = createContext<Ctx | null>(null);

/** One request for the whole page; every component below reads from it. Refreshes every minute. */
export function usePublicSchedule(organizationId: string, branch?: string | null) {
  const { data, error, loading, refresh } = useRefreshing((s) => schedulesApi.publicSchedule(organizationId, { branch: branch || undefined }, s), [organizationId, branch], 60000);
  const now = useServerClock(data?.serverTime);
  return { data, error, loading, refresh, now };
}

export function PublicScheduleProvider({ organizationId, branch, children }: { organizationId: string; branch?: string | null; children: ReactNode }) {
  const s = usePublicSchedule(organizationId, branch);
  return <ScheduleContextProvider state={s} organizationId={organizationId}>{children}</ScheduleContextProvider>;
}

/** Provide data already loaded with usePublicSchedule (one request per page). */
export function ScheduleContextProvider({ state, organizationId, children }: { state: ReturnType<typeof usePublicSchedule>; organizationId: string; children: ReactNode }) {
  const value = useMemo(() => ({ data: state.data, now: state.now, organizationId, refresh: state.refresh }), [state.data, state.now, organizationId, state.refresh]);
  return <ScheduleCtx.Provider value={value}>{children}</ScheduleCtx.Provider>;
}

function useCtx(): Ctx | null {
  return useContext(ScheduleCtx);
}

/* ------------------------------------------------------------- pieces */

const TONE: Record<string, string> = {
  open: "ok",
  open_24h: "ok",
  closed: "closed",
  opening_soon: "soon",
  closing_soon: "closing",
  appointment: "info",
  temporarily_closed: "muted",
  unavailable: "neutral",
};

/** "Open Now · Closes at 5:00 PM" — for headers, hero, contact, locations, invitation pages. */
export function PublicOrganizationOpeningStatus({ compact, showLocation = true, className = "" }: { compact?: boolean; showLocation?: boolean; className?: string }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.opening || d.opening.state === "hidden") return null;
  const line = openingLine(d.opening, d.timeZone, c!.now, d.settings.timeFormat, d.settings.countdowns);
  return (
    <span className={`fss-status fss-status--${TONE[line.state] ?? "neutral"}${compact ? " fss-status--compact" : ""} ${className}`} role="status" aria-live="polite">
      <span className="fss-status__dot" aria-hidden="true" />
      <strong>{line.label}</strong>
      {line.detail && <span className="fss-status__detail">· {line.detail}</span>}
      {showLocation && d.branch && d.branches.length > 1 && <span className="fss-status__where">({d.branch.name}{d.branch.primary ? ", main location" : ""})</span>}
    </span>
  );
}

/** Next opening time (when closed). */
export function PublicNextOpening() {
  const c = useCtx();
  const o = c?.data?.opening;
  if (!o?.opensAt || ["open", "open_24h", "closing_soon", "hidden"].includes(o.state)) return null;
  return (
    <p className="fss-next">
      <Clock aria-hidden="true" /> Next opening: <strong>{dateIn(o.opensAt, c!.data!.timeZone, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: c!.data!.settings.timeFormat === "12" })}</strong>
    </p>
  );
}

export function PublicTemporaryClosureNotice() {
  const c = useCtx();
  const notices = c?.data?.opening?.notices ?? [];
  if (!notices.length) return null;
  const tz = c!.data!.timeZone;
  return (
    <div className="fss-notices">
      {notices.map((n) => (
        <div key={n.id} className={`fss-notice${n.closed ? " fss-notice--closed" : ""}`} role="note">
          <AlertTriangle aria-hidden="true" />
          <div>
            <strong>{n.title}</strong>
            <span>
              {n.closed ? (n.active ? "Temporarily closed" : "Closed") : "Special hours"} · {dateIn(n.startsAt, tz, { month: "short", day: "numeric" })}
              {dateIn(n.startsAt, tz, { month: "short", day: "numeric" }) !== dateIn(new Date(new Date(n.endsAt).getTime() - 1).toISOString(), tz, { month: "short", day: "numeric" }) && ` – ${dateIn(new Date(new Date(n.endsAt).getTime() - 1).toISOString(), tz, { month: "short", day: "numeric" })}`}
              {!n.closed && n.periods.length > 0 && ` · ${n.periods.map((p) => range(p.open, p.close, c!.data!.settings.timeFormat)).join(", ")}`}
            </span>
            {n.note && <p>{n.note}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Weekly opening hours with today highlighted. */
export function PublicOrganizationOpeningHours({ title }: { title?: string }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.opening || !d.opening.week.length) return null;
  const fmt = d.settings.timeFormat;
  const todayDow = weekdayOf(d.today);
  const order = d.settings.weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  return (
    <div className="fss-hours">
      <h3>
        <Clock aria-hidden="true" /> {title || d.opening.label || d.wording.hoursTitle}
      </h3>
      <dl>
        {order.map((dow) => (
          <div key={dow} className={dow === todayDow ? "is-today" : ""}>
            <dt>{DAY_NAMES[dow]}</dt>
            <dd>{dayText(d.opening!.week.find((x) => x.day === dow), fmt)}</dd>
          </div>
        ))}
      </dl>
      {d.timeZone && <small className="fss-tz">Times shown in {d.timeZone.replace(/_/g, " ")}</small>}
    </div>
  );
}

/** Status chip of one occurrence ("In Progress · Ends at 11:30 AM"). */
export function PublicServiceStatus({ occ, now, format = "12", countdowns = true }: { occ: PublicOccurrence; now: number; format?: "12" | "24"; countdowns?: boolean }) {
  const label = occ.liveNow ? "Live Now" : SERVICE_LABEL[occ.state];
  return (
    <span className={`fss-chip fss-chip--${occ.liveNow ? "live" : occ.state}`} title={serviceLine(occ, now, format, countdowns)}>
      {occ.liveNow && <span className="fss-status__dot" aria-hidden="true" />}
      {label}
    </span>
  );
}

function OnlineActions({ occ }: { occ: PublicOccurrence }) {
  return (
    <>
      {occ.watchPath && (
        <Link to={occ.watchPath} className="fss-btn fss-btn--live">
          <PlayCircle aria-hidden="true" /> Watch Live
        </Link>
      )}
      {occ.joinUrl && (
        <a href={occ.joinUrl} className="fss-btn fss-btn--ghost" target="_blank" rel="noopener noreferrer">
          <Video aria-hidden="true" /> Join Online
        </a>
      )}
      {!occ.joinUrl && occ.joinPath && (
        <Link to={occ.joinPath} className="fss-btn fss-btn--ghost">
          <Video aria-hidden="true" /> Join Online
        </Link>
      )}
    </>
  );
}

/** Weekly service schedule (day · name · time · how · status). */
export function PublicServiceSchedule({ limit, compact, showStatus = true }: { limit?: number; compact?: boolean; showStatus?: boolean }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.settings.publicSchedule) return null;
  const fmt = d.settings.timeFormat;
  const order = d.settings.weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const featured = new Set(d.settings.section.featuredServiceIds);
  const services = featured.size ? d.services.filter((s) => featured.has(s.id)) : d.services;
  const rows = order.flatMap((dow) => services.filter((s) => s.days.includes(dow)).map((s) => ({ dow, s }))).slice(0, limit ?? 50);
  if (!rows.length) return <p className="fss-empty">No services are published yet.</p>;
  return (
    <ul className={`fss-schedule${compact ? " fss-schedule--compact" : ""}`}>
      {rows.map(({ dow, s }) => {
        const Icon = iconFor(s.icon);
        const nextToday = s.next && s.next.weekday === dow ? s.next : null;
        return (
          <li key={`${dow}-${s.id}`}>
            <span className="fss-schedule__day">{compact ? DAY_SHORT[dow] : DAY_NAMES[dow]}</span>
            <Link to={`${d.paths.service}${s.id}`} className="fss-schedule__name">
              <Icon aria-hidden="true" />
              <span>
                <strong>{s.name}</strong>
                {!compact && <small>{[s.location, s.branch].filter(Boolean).join(" · ") || s.recurrence}</small>}
              </span>
            </Link>
            <span className="fss-schedule__time">{range(s.startTime, s.endTime, fmt)}</span>
            {!compact && <span className="fss-schedule__how">{PARTICIPATION_LABEL[s.participation]}</span>}
            {showStatus && nextToday && <PublicServiceStatus occ={nextToday} now={c!.now} format={fmt} countdowns={d.settings.countdowns} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Next occurrences with dates and status. */
export function PublicUpcomingServices({ count }: { count?: number }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.settings.publicSchedule) return null;
  const items = d.upcoming.slice(0, count ?? d.settings.section.upcomingCount);
  if (!items.length) return <p className="fss-empty">No upcoming services.</p>;
  const fmt = d.settings.timeFormat;
  return (
    <ul className="fss-upcoming">
      {items.map((o) => {
        const Icon = iconFor(o.icon);
        return (
          <li key={o.id} className={o.state === "cancelled" ? "is-cancelled" : ""}>
            <span className="fss-upcoming__date">
              <b>{ymdLabel(o.date, { day: "numeric" })}</b>
              <small>{ymdLabel(o.date, { month: "short" })}</small>
            </span>
            <span className="fss-upcoming__main">
              <Link to={`${d.paths.service}${o.serviceId}?date=${o.date}`}>
                <Icon aria-hidden="true" /> {o.name}
              </Link>
              <small>
                {DAY_NAMES[o.weekday]} · {range(o.localStart, o.localEnd, fmt)} · {o.participation === "online" ? "Online" : o.location || PARTICIPATION_LABEL[o.participation]}
              </small>
              <small className="fss-upcoming__line">{serviceLine(o, c!.now, fmt, d.settings.countdowns)}</small>
              {o.publicNote && <small className="fss-upcoming__note">{o.publicNote}</small>}
            </span>
            <span className="fss-upcoming__side">
              <PublicServiceStatus occ={o} now={c!.now} format={fmt} countdowns={d.settings.countdowns} />
              <OnlineActions occ={o} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The next service ("Next service tomorrow at 6:00 PM"). */
export function PublicNextService() {
  const c = useCtx();
  const o = c?.data?.nextService;
  if (!o) return null;
  return (
    <p className="fss-next">
      <CalendarDays aria-hidden="true" /> Next: <Link to={`${c!.data!.paths.service}${o.serviceId}?date=${o.date}`}>{o.name}</Link> — {serviceLine(o, c!.now, c!.data!.settings.timeFormat, c!.data!.settings.countdowns)}
    </p>
  );
}

/** Today at a Glance. */
export function PublicTodayAtAGlance() {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled) return null;
  const fmt = d.settings.timeFormat;
  const todayHours = d.opening && d.opening.state !== "hidden" ? d.opening.today : null;
  return (
    <div className="fss-today">
      <div className="fss-today__head">
        <span className="fss-today__date">
          <CalendarDays aria-hidden="true" /> {ymdLabel(d.today, { weekday: "long", month: "long", day: "numeric" })}
        </span>
        <PublicOrganizationOpeningStatus compact />
      </div>
      {todayHours && (
        <p className="fss-today__hours">
          <Clock aria-hidden="true" />
          {todayHours.mode === "closure"
            ? "Closed today"
            : todayHours.mode === "24h"
              ? "Open 24 hours today"
              : todayHours.mode === "appointment"
                ? "By appointment today"
                : todayHours.periods.length
                  ? `Today: ${todayHours.periods.map((p) => range(p.open, p.close, fmt)).join(" and ")}`
                  : d.opening?.state === "unavailable"
                    ? "Hours not available"
                    : "Closed today"}
        </p>
      )}
      {d.settings.publicSchedule &&
        (d.todayItems.length ? (
          <ul className="fss-today__list">
            {d.todayItems.map((o) => (
              <li key={o.id}>
                <span>
                  <strong>{o.name}</strong>
                  <small>
                    {range(o.localStart, o.localEnd, fmt)} · {o.participation === "online" ? "Online" : o.location || PARTICIPATION_LABEL[o.participation]}
                    {o.participation !== "in_person" && ` · ${o.timeZone.replace(/_/g, " ")}`}
                  </small>
                  <small className="fss-today__line">{serviceLine(o, c!.now, fmt, d.settings.countdowns)}</small>
                </span>
                <span className="fss-upcoming__side">
                  <PublicServiceStatus occ={o} now={c!.now} format={fmt} countdowns={d.settings.countdowns} />
                  <OnlineActions occ={o} />
                </span>
              </li>
            ))}
            {d.todayItems.every((o) => o.state === "completed" || o.state === "cancelled") && (
              <li className="fss-today__after">
                <PublicNextService />
              </li>
            )}
          </ul>
        ) : (
          <div className="fss-today__none">
            <p>No services scheduled for today.</p>
            <PublicNextService />
          </div>
        ))}
    </div>
  );
}

/**
 * The homepage schedule section, laid out per the organization's page
 * settings (Customize: show/hide, title, layout, featured services, count).
 */
export function ScheduleSection({ id = "schedule-section" }: { id?: string }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled) return null;
  const sec = d.settings.section;
  if (!sec.show) return null;
  const hasAnything = d.services.length > 0 || (d.opening && d.opening.week.length > 0) || (d.opening?.notices.length ?? 0) > 0;
  if (!hasAnything) return null;
  const style = { ...(sec.accent ? { ["--fss-primary" as string]: sec.accent } : {}), ...(sec.backgroundUrl ? { backgroundImage: `linear-gradient(rgba(255,255,255,.92), rgba(255,255,255,.92)), url("${sec.backgroundUrl.replace(/"/g, "%22")}")` } : {}) } as React.CSSProperties;
  const compact = sec.layout === "compact" || sec.layout === "sidebar";
  return (
    <section className={`fss-section fss-section--${sec.layout}`} id={id} aria-labelledby={`${id}-title`} style={style}>
      <header className="fss-section__head">
        <h2 id={`${id}-title`}>
          <CalendarDays aria-hidden="true" /> {sec.title || d.wording.sectionTitle}
        </h2>
        {sec.showStatus && <PublicOrganizationOpeningStatus />}
      </header>
      <PublicTemporaryClosureNotice />
      {sec.layout === "today" ? (
        <PublicTodayAtAGlance />
      ) : (
        <div className={`fss-section__grid${sec.showHours && d.opening?.week.length ? "" : " fss-section__grid--single"}`}>
          <div>
            {sec.showToday && !compact && d.todayItems.length > 0 && <PublicTodayAtAGlance />}
            {sec.layout === "cards" ? <ServiceCards /> : <PublicServiceSchedule compact={compact} />}
            {!compact && (
              <>
                <h3 className="fss-subhead">Upcoming</h3>
                <PublicUpcomingServices />
              </>
            )}
          </div>
          {sec.showHours && d.opening && d.opening.week.length > 0 && (
            <aside>
              <PublicOrganizationOpeningHours />
              <PublicNextOpening />
            </aside>
          )}
        </div>
      )}
      <div className="fss-section__foot">
        <Link to={d.paths.schedule} className="fss-btn fss-btn--primary">
          View Full Schedule <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function ServiceCards() {
  const c = useCtx();
  const d = c!.data!;
  const featured = new Set(d.settings.section.featuredServiceIds);
  const list = featured.size ? d.services.filter((s) => featured.has(s.id)) : d.services;
  return (
    <ul className="fss-cards">
      {list.map((s) => {
        const Icon = iconFor(s.icon);
        return (
          <li key={s.id}>
            <Link to={`${d.paths.service}${s.id}`}>
              <Icon aria-hidden="true" />
              <strong>{s.name}</strong>
              <span>{s.recurrence}</span>
              <span>{range(s.startTime, s.endTime, d.settings.timeFormat)}</span>
              <span className="fss-cards__how">
                {s.participation === "online" ? <Radio aria-hidden="true" /> : <MapPin aria-hidden="true" />} {PARTICIPATION_LABEL[s.participation]}
              </span>
              {s.next && <PublicServiceStatus occ={s.next} now={c!.now} format={d.settings.timeFormat} countdowns={d.settings.countdowns} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Compact hero card: the next few services (replaces free-text service times when services are published). */
export function HeroScheduleCard({ title, fallback, wrapperClassName }: { title?: string; fallback?: ReactNode; wrapperClassName?: string }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.settings.publicSchedule || !d.services.length) return <>{fallback ?? null}</>;
  const fmt = d.settings.timeFormat;
  const order = d.settings.weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const rows = order.flatMap((dow) => d.services.filter((s) => s.days.includes(dow)).map((s) => ({ dow, s }))).slice(0, 6);
  const card = (
    <div className="fss-herocard">
      <h2>
        <CalendarDays aria-hidden="true" /> {title || d.wording.sectionTitle}
      </h2>
      <PublicOrganizationOpeningStatus compact showLocation={false} />
      <ul>
        {rows.map(({ dow, s }) => (
          <li key={`${dow}-${s.id}`}>
            <span className="fss-herocard__day">{DAY_NAMES[dow]}</span>
            <Link to={`${d.paths.service}${s.id}`}>{s.name}</Link>
            <span>{range(s.startTime, s.endTime, fmt)}</span>
            {s.next && s.next.weekday === dow && ["in_progress", "ending_soon", "starting_soon", "cancelled"].includes(s.next.state) && (
              <PublicServiceStatus occ={s.next} now={c!.now} format={fmt} countdowns={d.settings.countdowns} />
            )}
          </li>
        ))}
      </ul>
      <Link to={d.paths.schedule} className="fss-btn fss-btn--accent fss-btn--block">
        View Full Service Calendar
      </Link>
    </div>
  );
  return wrapperClassName ? (
    <aside className={wrapperClassName} id="schedule" aria-label={title || d.wording.sectionTitle}>
      {card}
    </aside>
  ) : (
    card
  );
}

/**
 * Hero "Our Service Schedule" card of the church homepage: the next
 * scheduled service (computed by the server in the church's time zone),
 * its day, date, times and where it happens. Shows a friendly line — never
 * invented data — when nothing is scheduled.
 */
export function HeroNextServiceCard({ title, fallback, className = "" }: { title?: string; fallback?: ReactNode; className?: string }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.settings.publicSchedule) return <>{fallback ?? null}</>;
  const fmt = d.settings.timeFormat;
  const o = d.inProgress[0] ?? d.nextService;
  const Icon = o ? iconFor(o.icon) : CalendarDays;
  return (
    <aside className={`fss-nextcard ${className}`} id="schedule" aria-labelledby="fss-nextcard-title">
      <h2 id="fss-nextcard-title">
        <CalendarDays aria-hidden="true" /> {title || d.wording.sectionTitle}
      </h2>
      {o ? (
        <>
          <span className="fss-nextcard__label">{d.inProgress[0] ? "Happening Now" : "Next Service"}</span>
          <Link to={`${d.paths.service}${o.serviceId}?date=${o.date}`} className="fss-nextcard__when">
            <Icon aria-hidden="true" />
            <span>
              <strong>{o.name}</strong>
              <span>
                {DAY_NAMES[o.weekday]}, {ymdLabel(o.date, { month: "short", day: "numeric" })}
              </span>
              <span>{range(o.localStart, o.localEnd, fmt)}</span>
              <small>{o.participation === "online" ? "Online service" : o.participation === "hybrid" ? `${o.location || "In person"} · also online` : o.location || ""}</small>
            </span>
          </Link>
        </>
      ) : (
        <p className="fss-nextcard__none">No upcoming service is scheduled right now. Please check back soon.</p>
      )}
      <Link to={d.paths.schedule} className="fss-btn fss-btn--primary fss-btn--block">
        View Full Service Calendar <ArrowRight aria-hidden="true" />
      </Link>
    </aside>
  );
}

/**
 * "Our Service Schedule" homepage card: navy header, the opening status, the
 * published weekly services (featured ones when chosen), and the calendar
 * button. Follows the page settings (show/hide, title, featured services).
 */
export function HomeScheduleCard({ id = "services-schedule", limit = 6 }: { id?: string; limit?: number }) {
  const c = useCtx();
  const d = c?.data;
  if (!d?.enabled || !d.settings.publicSchedule) return null;
  const sec = d.settings.section;
  if (!sec.show) return null;
  const fmt = d.settings.timeFormat;
  const order = d.settings.weekStart === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const featured = new Set(sec.featuredServiceIds);
  const services = featured.size ? d.services.filter((s) => featured.has(s.id)) : d.services;
  const rows = order.flatMap((dow) => services.filter((s) => s.days.includes(dow)).map((s) => ({ dow, s })));
  if (!rows.length && !(d.opening && d.opening.week.length)) return null;
  return (
    <section className="fss-homecard" id={id} aria-labelledby={`${id}-title`}>
      <header className="fss-homecard__head">
        <h2 id={`${id}-title`}>
          <CalendarDays aria-hidden="true" /> {sec.title || d.wording.sectionTitle}
        </h2>
      </header>
      <div className="fss-homecard__body">
        {sec.showStatus !== false && <PublicOrganizationOpeningStatus className="fss-homecard__status" />}
        <PublicTemporaryClosureNotice />
        {rows.length ? (
          <ul className="fss-homecard__list">
            {rows.slice(0, limit).map(({ dow, s }) => {
              const nextToday = s.next && s.next.weekday === dow ? s.next : null;
              return (
                <li key={`${dow}-${s.id}`}>
                  <span className="fss-homecard__day">{DAY_NAMES[dow]}</span>
                  <Link to={`${d.paths.service}${s.id}`} className="fss-homecard__name">
                    <strong>{s.name}</strong>
                    {(s.location || s.participation !== "in_person") && <small>{[s.location, s.participation !== "in_person" ? PARTICIPATION_LABEL[s.participation] : ""].filter(Boolean).join(" · ")}</small>}
                  </Link>
                  <span className="fss-homecard__time">{range(s.startTime, s.endTime, fmt)}</span>
                  {nextToday && ["in_progress", "ending_soon", "starting_soon", "cancelled"].includes(nextToday.state) && <PublicServiceStatus occ={nextToday} now={c!.now} format={fmt} countdowns={d.settings.countdowns} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="fss-empty">No services are published yet.</p>
        )}
        {rows.length > limit && <p className="fss-homecard__more">+ {rows.length - limit} more in the full calendar</p>}
        <Link to={d.paths.schedule} className="fss-btn fss-btn--accent fss-btn--block fss-homecard__btn">
          View Full Service Calendar <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export { clock };
