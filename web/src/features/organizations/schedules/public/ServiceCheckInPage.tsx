/**
 * ServiceCheckInPage — /organizations/:organizationId/services/check-in/:occurrenceId
 * What the QR code at the door opens. A signed-in member checks in (the
 * existing attendance records, once per person); a guest is sent to
 * "I'm Visiting". The server decides whether check-in is open.
 */

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2, Loader2, LogIn, MapPin, QrCode, Video } from "lucide-react";

import { getAuthToken } from "../../api/organizationApi";
import { schedulesApi } from "../schedulesApi";
import "./publicSchedule.scss";

export default function ServiceCheckInPage(): React.JSX.Element {
  const { organizationId = "", occurrenceId = "" } = useParams<{ organizationId: string; occurrenceId: string }>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ service: string; already: boolean; late: boolean } | null>(null);
  const [error, setError] = useState("");
  const signedIn = Boolean(getAuthToken());
  const org = `/organizations/${encodeURIComponent(organizationId)}`;
  const here = `${org}/services/check-in/${encodeURIComponent(occurrenceId)}`;

  async function checkIn(type: "in_person" | "online") {
    setBusy(true);
    setError("");
    try {
      const r = await schedulesApi.checkIn(organizationId, occurrenceId, type);
      setDone({ service: r.service, already: r.already, late: r.late });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fss-page">
      <div className="fss-page__inner fss-checkin">
        <div className="fss-checkin__card">
          {done ? (
            <>
              <CheckCircle2 className="fss-checkin__ok" aria-hidden="true" />
              <h1>{done.already ? "You were already checked in" : "You're checked in"}</h1>
              <p>{done.service}</p>
              {done.late && <p className="fss-muted">Arrival recorded after the start time.</p>}
              <Link to={org} className="fss-btn fss-btn--ghost">
                Back to the organization
              </Link>
            </>
          ) : (
            <>
              <QrCode className="fss-checkin__icon" aria-hidden="true" />
              <h1>Check in</h1>
              {error && (
                <p className="fss-msg fss-msg--error" role="alert">
                  {error}
                </p>
              )}
              {signedIn ? (
                <div className="fss-checkin__actions">
                  <button type="button" className="fss-btn fss-btn--primary" disabled={busy} onClick={() => void checkIn("in_person")}>
                    {busy ? <Loader2 className="fss-spin" aria-hidden="true" /> : <MapPin aria-hidden="true" />} I’m here
                  </button>
                  <button type="button" className="fss-btn fss-btn--ghost" disabled={busy} onClick={() => void checkIn("online")}>
                    <Video aria-hidden="true" /> I’m attending online
                  </button>
                </div>
              ) : (
                <div className="fss-checkin__actions">
                  <Link to={`/login?returnTo=${encodeURIComponent(here)}`} className="fss-btn fss-btn--primary">
                    <LogIn aria-hidden="true" /> Members: sign in
                  </Link>
                  <Link to={`${org}/connect?occurrence=${encodeURIComponent(occurrenceId)}&source=qr`} className="fss-btn fss-btn--ghost">
                    <MapPin aria-hidden="true" /> I’m visiting
                  </Link>
                </div>
              )}
              <p className="fss-muted">Members check in with their account. Guests are welcome to tell us they’re visiting — no account needed.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
