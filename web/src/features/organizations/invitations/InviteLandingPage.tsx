/**
 * InviteLandingPage — /invite/:token (public, no account needed).
 *
 * Shows who invited the guest (first name only), the campaign, and a clear
 * notice that registering will be attributed to that member. Opening this page
 * is counted as a link open only — never as an invitation or attendance.
 * The invitation is remembered in this tab so the registration that follows
 * (visitor form, event, membership request) keeps the attribution.
 */

import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarDays, ExternalLink, Loader2, ShieldCheck, UserPlus } from "lucide-react";

import { invitationsApi, rememberInvite, type PublicInvite } from "./invitationsApi";
import "../connect/connect.scss";
import "./invite.scss";

export default function InviteLandingPage(): React.JSX.Element {
  const { token = "" } = useParams<{ token: string }>();
  const [params] = useSearchParams();
  const r = params.get("r") ?? undefined;
  const [data, setData] = useState<PublicInvite | null>(null);
  const [error, setError] = useState("");
  const [declined, setDeclined] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .resolve(token, r, c.signal)
      .then((d) => {
        if (c.signal.aborted) return;
        setData(d);
        setDeclined(d.declined);
        rememberInvite(d.organization.id, token, r);
        void invitationsApi.open(token, r).catch(() => undefined);
        document.title = `${d.inviter ? `${d.inviter} invited you` : "You're invited"} · ${d.organization.name}`;
      })
      .catch((e) => !c.signal.aborted && setError(e instanceof Error && e.message ? e.message : "This invitation could not be opened."));
    return () => c.abort();
  }, [token, r]);

  async function decline() {
    if (!r) return;
    setBusy(true);
    try {
      await invitationsApi.decline(token, r);
      setDeclined(true);
    } catch {
      /* leave as is */
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <main className="fiv">
        <div className="fiv-card">
          <h1>Invitation unavailable</h1>
          <p>{error}</p>
          <Link to="/organizations" className="fcn-btn fcn-btn--ghost">
            Discover organizations
          </Link>
        </div>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="fiv">
        <div className="fiv-card fiv-card--center" aria-busy="true">
          <Loader2 className="fcn-spin" aria-hidden="true" /> Opening your invitation…
        </div>
      </main>
    );
  }

  const dest = data.destination;
  let host = "";
  if (dest.external) {
    try {
      host = new URL(dest.path).host;
    } catch {
      host = "";
    }
  }

  return (
    <main className="fiv">
      <article className="fiv-card">
        {data.campaign?.coverUrl && <img className="fiv-cover" src={data.campaign.coverUrl} alt="" />}
        <header className="fiv-org">
          {data.organization.logoUrl ? <img src={data.organization.logoUrl} alt="" /> : <span aria-hidden="true">{data.organization.name.charAt(0)}</span>}
          <strong>{data.organization.name}</strong>
        </header>
        <h1>
          {data.guestFirstName ? `${data.guestFirstName}, ` : ""}
          {data.inviter ? `${data.inviter} invited you` : "You're invited"}
        </h1>
        {data.personalNote && (
          <blockquote className="fiv-note">
            “{data.personalNote}”{data.inviter && <cite>— {data.inviter}</cite>}
          </blockquote>
        )}
        {data.event && (
          <div className="fiv-event">
            <strong>{data.event.title}</strong>
            {data.event.cancelled ? (
              <span className="fiv-warn">This event was cancelled.</span>
            ) : (
              <span>
                <CalendarDays aria-hidden="true" />{" "}
                {data.event.startDate ? new Date(data.event.startDate).toLocaleString(undefined, { weekday: "short", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: data.event.timeZone ?? undefined }) : ""}
                {data.event.location ? ` · ${data.event.location}` : ""}
              </span>
            )}
          </div>
        )}
        {!data.event && data.service && (
          <p className="fiv-meta">
            <CalendarDays aria-hidden="true" /> {data.service}
          </p>
        )}
        {data.campaign ? (
          <>
            <h2>{data.campaign.name}</h2>
            {data.campaign.description && <p>{data.campaign.description}</p>}
            {data.campaign.endAt && (
              <p className="fiv-meta">
                <CalendarDays aria-hidden="true" /> Until {new Date(data.campaign.endAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
              </p>
            )}
          </>
        ) : (
          <p>Join us at {data.organization.name}. You don't need a Fockis account.</p>
        )}

        {declined ? (
          <p className="fiv-declined" role="status">
            You declined this invitation. Nothing else will happen — thank you for letting us know.
          </p>
        ) : (
          <div className="fiv-actions">
            {dest.external ? (
              <a href={dest.path} className="fcn-btn fcn-btn--primary" rel="noopener noreferrer">
                {dest.label} {host && <small>({host})</small>} <ExternalLink aria-hidden="true" />
              </a>
            ) : (
              <Link to={dest.path} className="fcn-btn fcn-btn--primary">
                <UserPlus aria-hidden="true" /> {dest.label} <ArrowRight aria-hidden="true" />
              </Link>
            )}
            {data.canDecline && (
              <button type="button" className="fcn-btn fcn-btn--ghost" disabled={busy} onClick={() => void decline()}>
                No, thank you
              </button>
            )}
          </div>
        )}

        <p className="fcn-privacy">
          <ShieldCheck aria-hidden="true" /> {data.notice}
        </p>
        <p className="fiv-code">
          Invitation code <strong>{data.code}</strong>
        </p>
        <footer className="fcn-powered">
          Powered by <strong>Fockis</strong>
        </footer>
      </article>
    </main>
  );
}
