import { Link } from "react-router-dom";
import { CircleCheck, Info, Monitor, Play } from "lucide-react";

import type { RemoteInfo } from "./remoteApi";
import type { RT } from "./remoteI18n";

/**
 * Help & Support → Fockis Remote Assist. No download button is shown until a
 * signed release exists; actions follow the person's real eligibility.
 */
export default function RemoteAssistCard({ info, t, signedIn, placement = "side" }: { info: RemoteInfo | null; t: RT; signedIn: boolean; placement?: "side" | "inline" }) {
  const titleId = `ra-title-${placement}`;
  const elig = info?.eligibility;
  const pending = info?.counts.pendingRequests ?? 0;
  const release = info?.appReleased ? info.releases : [];
  return (
    <section className={`fk-ra-card fk-ra-card--${placement}`} aria-labelledby={titleId}>
      <div className="fk-ra-card__head">
        <span className="fk-ra-card__icon" aria-hidden="true">
          <Monitor size={30} strokeWidth={1.8} />
        </span>
        <h2 id={titleId}>{t("raTitle")}</h2>
        <span className="fk-ra-card__badge">{t("raSecure")}</span>
      </div>
      <p className="fk-ra-card__desc">{t("raDesc")}</p>
      <ul className="fk-ra-card__list">
        {(["raItem1", "raItem2", "raItem3", "raItem4", "raItem5"] as const).map((k) => (
          <li key={k}>
            <CircleCheck size={18} aria-hidden="true" /> {t(k)}
          </li>
        ))}
      </ul>

      {!signedIn ? (
        <>
          <p className="fk-ra-card__note">{t("raSignIn")}</p>
          <Link to="/login?returnTo=%2Fhelp%2Fremote-assist" className="fk-ra-btn fk-ra-btn--primary">
            <Play size={16} aria-hidden="true" /> {t("signIn")}
          </Link>
        </>
      ) : elig && !elig.eligible ? (
        <>
          <p className="fk-ra-card__note" role="note">
            <Info size={16} aria-hidden="true" /> {elig.reason === "date_of_birth_needed" ? t("raDob") : t("raAdults")}
          </p>
          {elig.reason === "date_of_birth_needed" && (
            <Link to="/settings/age-assurance" className="fk-ra-btn fk-ra-btn--outline">
              {t("raAddDob")}
            </Link>
          )}
        </>
      ) : (
        <Link to="/help/remote-assist" className="fk-ra-btn fk-ra-btn--primary">
          <Play size={16} aria-hidden="true" /> {t("raRequest")}
        </Link>
      )}

      {signedIn && (
        <div className="fk-ra-card__links">
          <Link to="/help/devices">{t("raDevices")}</Link>
          <Link to="/help/access-requests">
            {t("raAccess")}
            {pending > 0 && <span className="fk-ra-pill">{t("raPending", { n: pending })}</span>}
          </Link>
        </div>
      )}

      {release.length > 0 ? (
        <ul className="fk-ra-card__downloads">
          {release.map((r) => (
            <li key={r.os + r.version}>
              <a href={r.url} className="fk-ra-btn fk-ra-btn--outline" rel="noopener">
                {r.os} · v{r.version}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fk-ra-card__soon">{t("raAppSoon")}</p>
      )}
    </section>
  );
}
