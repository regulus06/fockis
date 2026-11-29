/** What the guest sees after accepting or registering (no account needed). */

import { Link } from "react-router-dom";
import { CalendarDays, CalendarPlus, CircleCheckBig, Clock, ExternalLink, MapPin, Radio, UserPlus } from "lucide-react";

import type { PublicInvitePage, RespondResult } from "../invitationsApi";
import { canAddToCalendar, downloadIcs, formatDay, formatTimeRange, googleCalendarUrl, type CalendarItem } from "./inviteCalendar";
import type { T } from "./inviteI18n";

export default function InviteConfirmation({ page, result, t, locale }: { page: PublicInvitePage; result: RespondResult; t: T; locale: string }): React.JSX.Element {
  const org = page.organization;
  const d = result.destination;
  const title = d.title || t("visitUs", { org: org.name });
  const registered = result.status === "registered";
  const where = [d.location, d.address].filter(Boolean).join(", ");
  const cal: CalendarItem = { title: `${title} — ${org.name}`, start: d.startDate, end: d.endDate, location: d.online ? t("online") : where, details: `${t("reference")}: ${result.reference}`, reference: result.reference };
  const google = googleCalendarUrl(cal);
  const directions = !d.online && (d.address || page.contact.address) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.address || page.contact.address)}` : null;
  const hours = page.destination.hours ?? [];

  return (
    <section className="fiv-done" aria-labelledby="fiv-done-title">
      <div className="fiv-done__badge" aria-hidden="true">
        <CircleCheckBig />
      </div>
      {org.logoUrl && <img className="fiv-done__logo" src={org.logoUrl} alt="" />}
      <span className={`fiv-chip ${registered ? "fiv-chip--blue" : "fiv-chip--green"}`}>{registered ? t("statusRegistered") : t("statusAccepted")}</span>
      <h1 id="fiv-done-title">{result.alreadyResponded ? t("already") : registered ? t("thankRegistered") : t("thankAccepted")}</h1>
      {result.firstName && <p className="fiv-done__hello">{t("hello", { name: result.firstName })}</p>}

      <dl className="fiv-done__facts">
        <div>
          <dt className="fiv-sr">{t("joinUs")}</dt>
          <dd>
            <strong>{title}</strong>
            <span>{org.name}</span>
          </dd>
        </div>
        {d.startDate ? (
          <>
            <div>
              <dt>
                <CalendarDays aria-hidden="true" />
              </dt>
              <dd>{formatDay(d.startDate, d.timeZone, locale)}</dd>
            </div>
            <div>
              <dt>
                <Clock aria-hidden="true" />
              </dt>
              <dd>{formatTimeRange(d.startDate, d.endDate, d.timeZone, locale)}</dd>
            </div>
          </>
        ) : (
          hours.length > 0 && (
            <div>
              <dt>
                <Clock aria-hidden="true" />
              </dt>
              <dd>{hours.slice(0, 4).join(" · ")}</dd>
            </div>
          )
        )}
        {d.online ? (
          <div>
            <dt>
              <Radio aria-hidden="true" />
            </dt>
            <dd>{t("online")}</dd>
          </div>
        ) : (
          where && (
            <div>
              <dt>
                <MapPin aria-hidden="true" />
              </dt>
              <dd>{where}</dd>
            </div>
          )
        )}
        <div>
          <dt>{t("reference")}</dt>
          <dd>
            <code>{result.reference}</code>
          </dd>
        </div>
      </dl>

      <div className="fiv-done__actions">
        {canAddToCalendar(cal) && (
          <>
            <button type="button" className="fiv-btn fiv-btn--primary" onClick={() => downloadIcs(cal)}>
              <CalendarPlus aria-hidden="true" /> {t("addCalendar")}
            </button>
            {google && (
              <a className="fiv-btn fiv-btn--ghost" href={google} target="_blank" rel="noopener noreferrer">
                {t("googleCalendar")} <ExternalLink aria-hidden="true" />
              </a>
            )}
          </>
        )}
        {directions && (
          <a className="fiv-btn fiv-btn--ghost" href={directions} target="_blank" rel="noopener noreferrer">
            <MapPin aria-hidden="true" /> {t("directions")}
          </a>
        )}
        <Link className="fiv-btn fiv-btn--ghost" to={org.path}>
          {t("backToOrg")}
        </Link>
        {page.actions.membership && (
          <Link className="fiv-btn fiv-btn--ghost" to={page.actions.membershipPath}>
            <UserPlus aria-hidden="true" /> {t("requestMembership")}
          </Link>
        )}
      </div>
      <p className="fiv-done__note">{t("notVisit")}</p>
    </section>
  );
}
