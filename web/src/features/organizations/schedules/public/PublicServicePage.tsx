/**
 * PublicServicePage — /organizations/:organizationId/services/:serviceId[?date=YYYY-MM-DD]
 * One published service: details, current status, next dates and only the
 * actions that service supports (register, plan a visit, I'm visiting,
 * invite, add to calendar, directions, watch live, join online, share).
 */

import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarPlus, Check, Clock, Copy, Loader2, Mail, MapPin, Phone, PlayCircle, Share2, UserPlus, Users, Video } from "lucide-react";

import { ChurchApiError, getAuthToken } from "../../api/organizationApi";
import { downloadIcs, googleCalendarUrl } from "../../invitations/public/inviteCalendar";
import { PARTICIPATION_LABEL, dateIn, range, serviceLine, useRefreshing, useServerClock, ymdLabel } from "../scheduleFormat";
import { iconFor } from "../serviceIcons";
import { schedulesApi } from "../schedulesApi";
import { PublicServiceStatus } from "./PublicScheduleParts";
import "./publicSchedule.scss";

export default function PublicServicePage(): React.JSX.Element {
  const { organizationId = "", serviceId = "" } = useParams<{ organizationId: string; serviceId: string }>();
  const [params] = useSearchParams();
  const date = params.get("date") || undefined;
  const { data, error, loading, refresh } = useRefreshing((s) => schedulesApi.publicService(organizationId, serviceId, { date }, s), [organizationId, serviceId, date], 60000);
  const now = useServerClock(data?.serverTime);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const org = `/organizations/${encodeURIComponent(organizationId)}`;

  if (!data) {
    return (
      <div className="fss-page">
        <div className="fss-page__inner">
          {loading ? (
            <p className="fss-loading">
              <Loader2 className="fss-spin" aria-hidden="true" /> Loading…
            </p>
          ) : (
            <>
              <Link to={org} className="fss-back">
                <ArrowLeft aria-hidden="true" /> Back
              </Link>
              <p className="fss-empty">{error instanceof ChurchApiError && error.status === 404 ? "This service is not available." : "The service could not be loaded."}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const s = data.service;
  const o = data.occurrence;
  const a = data.actions;
  const Icon = iconFor(s.icon);
  const signedIn = Boolean(getAuthToken());
  const cal = o
    ? { title: `${s.name} — ${data.organization.name}`, start: o.startsAt, end: o.endsAt, location: s.participation === "online" ? "Online" : [s.location, s.address].filter(Boolean).join(", "), details: s.shortDescription || s.description.slice(0, 300), reference: o.id }
    : null;

  async function register(cancel = false) {
    if (!o) return;
    setBusy(true);
    setMsg(null);
    try {
      await schedulesApi.register(organizationId, o.id, cancel);
      setMsg({ tone: "ok", text: cancel ? "Your registration was cancelled." : "You are registered. See you there!" });
      refresh();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: s.name, text: `${s.name} — ${data!.organization.name}`, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* cancelled */
    }
  }

  return (
    <div className="fss-page">
      <div className="fss-page__inner fss-detail">
        <Link to={org} className="fss-back">
          <ArrowLeft aria-hidden="true" /> {data.organization.name}
        </Link>
        <article className="fss-detail__card">
          {s.coverUrl ? <img className="fss-detail__cover" src={s.coverUrl} alt="" /> : <div className="fss-detail__cover fss-detail__cover--plain"><Icon aria-hidden="true" /></div>}
          <div className="fss-detail__body">
            <span className="fss-detail__type">{s.type}</span>
            <h1>{s.name}</h1>
            {o && <PublicServiceStatus occ={o} now={now} />}
            {o && <p className="fss-detail__line">{serviceLine(o, now)}</p>}
            {o?.publicNote && <p className="fss-detail__note">{o.publicNote}</p>}

            <ul className="fss-detail__facts">
              {o && (
                <li>
                  <Clock aria-hidden="true" />
                  <span>
                    <strong>{dateIn(o.startsAt, o.timeZone, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</strong>
                    <span>
                      {range(o.localStart, o.localEnd)}
                      {s.participation !== "in_person" && ` (${o.timeZone.replace(/_/g, " ")})`}
                    </span>
                  </span>
                </li>
              )}
              <li>
                <Clock aria-hidden="true" />
                <span>
                  <strong>{s.recurrence}</strong>
                  <span>{range(s.startTime, s.endTime)}</span>
                </span>
              </li>
              <li>
                {s.participation === "online" ? <Video aria-hidden="true" /> : <MapPin aria-hidden="true" />}
                <span>
                  <strong>{PARTICIPATION_LABEL[s.participation]}</strong>
                  {s.location && <span>{s.location}</span>}
                  {s.address && <span>{s.address}</span>}
                  {s.branch && s.branch !== s.location && <span>{s.branch}</span>}
                </span>
              </li>
              {s.registration.mode !== "none" && (
                <li>
                  <Users aria-hidden="true" />
                  <span>
                    <strong>{s.registration.mode === "required" ? "Registration required" : "Registration optional"}</strong>
                    {s.registration.remaining !== null && <span>{s.registration.remaining > 0 ? `${s.registration.remaining} places left` : "Full"}</span>}
                    {!s.registration.open && <span>Registration is not open right now.</span>}
                  </span>
                </li>
              )}
              {(s.contact.email || s.contact.phone) && (
                <li>
                  <Mail aria-hidden="true" />
                  <span>
                    {s.contact.email && <a href={`mailto:${s.contact.email}`}>{s.contact.email}</a>}
                    {s.contact.phone && (
                      <a href={`tel:${s.contact.phone.replace(/[^\d+]/g, "")}`}>
                        <Phone aria-hidden="true" className="fss-inline" /> {s.contact.phone}
                      </a>
                    )}
                  </span>
                </li>
              )}
            </ul>

            {msg && (
              <p className={`fss-msg fss-msg--${msg.tone}`} role={msg.tone === "error" ? "alert" : "status"}>
                {msg.text}
              </p>
            )}

            <div className="fss-detail__actions">
              {a.watchLive && (
                <Link to={a.watchLive} className="fss-btn fss-btn--live">
                  <PlayCircle aria-hidden="true" /> Watch Live
                </Link>
              )}
              {a.joinOnline && (a.joinOnline.startsWith("http") ? (
                <a href={a.joinOnline} className="fss-btn fss-btn--primary" target="_blank" rel="noopener noreferrer">
                  <Video aria-hidden="true" /> Join Online
                </a>
              ) : (
                <Link to={a.joinOnline} className="fss-btn fss-btn--primary">
                  <Video aria-hidden="true" /> Join Online
                </Link>
              ))}
              {a.registerMember && !a.registered && (
                <button type="button" className="fss-btn fss-btn--primary" disabled={busy} onClick={() => void register()}>
                  <Check aria-hidden="true" /> Register
                </button>
              )}
              {a.registered && (
                <button type="button" className="fss-btn fss-btn--ghost" disabled={busy} onClick={() => void register(true)}>
                  <Check aria-hidden="true" /> Registered · Cancel
                </button>
              )}
              {a.registerGuest && (
                <Link to={a.registerGuest} className="fss-btn fss-btn--primary">
                  <Check aria-hidden="true" /> Register
                </Link>
              )}
              {!signedIn && s.registration.members && s.registration.open && !a.registerGuest && (
                <Link to={`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`} className="fss-btn fss-btn--ghost">
                  Sign in to register
                </Link>
              )}
              {a.imVisiting && (
                <Link to={a.imVisiting} className="fss-btn fss-btn--accent">
                  <MapPin aria-hidden="true" /> I’m Visiting
                </Link>
              )}
              {a.planVisit && (
                <Link to={a.planVisit} className="fss-btn fss-btn--ghost">
                  <MapPin aria-hidden="true" /> Plan a Visit
                </Link>
              )}
              {a.invite && (
                <Link to={a.invite} className="fss-btn fss-btn--ghost">
                  <UserPlus aria-hidden="true" /> Invite Someone
                </Link>
              )}
              {a.calendar && cal && (
                <>
                  <button type="button" className="fss-btn fss-btn--ghost" onClick={() => downloadIcs(cal)}>
                    <CalendarPlus aria-hidden="true" /> Add to Calendar
                  </button>
                  {googleCalendarUrl(cal) && (
                    <a className="fss-btn fss-btn--ghost" href={googleCalendarUrl(cal)!} target="_blank" rel="noopener noreferrer">
                      Google Calendar
                    </a>
                  )}
                </>
              )}
              {a.directions && (
                <a href={a.directions} className="fss-btn fss-btn--ghost" target="_blank" rel="noopener noreferrer">
                  <MapPin aria-hidden="true" /> Get Directions
                </a>
              )}
              <button type="button" className="fss-btn fss-btn--ghost" onClick={() => void share()}>
                {copied ? <Copy aria-hidden="true" /> : <Share2 aria-hidden="true" />} {copied ? "Link copied" : "Share"}
              </button>
            </div>

            {s.description && <div className="fss-detail__desc">{s.description}</div>}
            {o?.recordingUrl && (
              <p>
                <a href={o.recordingUrl} target="_blank" rel="noopener noreferrer">
                  Watch the recording
                </a>
              </p>
            )}
          </div>
        </article>

        {data.upcoming.length > 1 && (
          <section className="fss-block">
            <h2>Next dates</h2>
            <ul className="fss-agenda">
              {data.upcoming.map((u) => (
                <li key={u.id} className={u.id === o?.id ? "is-current" : ""}>
                  <span>{ymdLabel(u.date, { weekday: "short", month: "short", day: "numeric" })}</span>
                  <Link to={`?date=${u.date}`}>{range(u.localStart, u.localEnd)}</Link>
                  <small>{u.publicNote}</small>
                  <PublicServiceStatus occ={u} now={now} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
