/**
 * ShareMediaDialog.tsx — "Share Media". Media is published through the
 * existing organization media library (upload, visibility, distribution,
 * processing). This dialog sends the person to the library of an
 * organization they belong to; the library itself checks that they may
 * manage media. Personal (non-organization) publishing is not built yet and
 * the dialog says so instead of pretending.
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";

import { getAuthToken, getMyChurchOrganizations, type MyChurchOrganization } from "../api/organizationApi";
import { categoryInfo } from "../ui/orgTerminology";
import { OrgLogoBox } from "../ui/orgUi";
import { useOrgHomeText } from "./orgHomeText";

export default function ShareMediaDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const signedIn = Boolean(getAuthToken());
  const [orgs, setOrgs] = useState<MyChurchOrganization[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  useEffect(() => {
    if (!signedIn) return;
    const c = new AbortController();
    getMyChurchOrganizations(c.signal)
      .then((r) => !c.signal.aborted && setOrgs((r.items ?? r.organizations ?? []).filter((o) => o?.id)))
      .catch(() => !c.signal.aborted && setFailed(true));
    return () => c.abort();
  }, [signedIn]);

  return (
    <div className="foh-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="foh-modal__box" role="dialog" aria-modal="true" aria-labelledby="foh-share-title" tabIndex={-1} ref={box}>
        <header>
          <h2 id="foh-share-title">{tx("shareTitle")}</h2>
          <button type="button" className="foh-icon-btn" aria-label={tx("close")} onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </header>
        {!signedIn ? (
          <>
            <p>{tx("signInToShare")}</p>
            <Link className="foh-btn foh-btn--primary" to={`/login?returnTo=${encodeURIComponent("/organizations/media?share=1")}`}>
              {tx("signIn")}
            </Link>
          </>
        ) : failed ? (
          <p className="foh-muted">{tx("sectionError")}</p>
        ) : orgs === null ? (
          <div className="foh-skel" style={{ height: 120 }} aria-busy="true" />
        ) : orgs.length === 0 ? (
          <>
            <p>{tx("shareNone")}</p>
            <Link className="foh-btn foh-btn--gold" to="/organizations/new">
              {tx("createOrg")}
            </Link>
          </>
        ) : (
          <>
            <p>{tx("shareIntro")}</p>
            <ul className="foh-modal__orgs">
              {orgs.map((o) => (
                <li key={o.id}>
                  <OrgLogoBox name={o.name} url={o.logoUrl ?? null} icon={categoryInfo(o.organizationType).icon} className="foh-modal__logo" />
                  <span>{o.name}</span>
                  <Link className="foh-btn foh-btn--primary foh-btn--sm" to={`/organizations/${encodeURIComponent(o.id)}/admin/media`}>
                    {tx("openLibrary")}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="foh-muted foh-modal__note">{tx("sharePersonalSoon")}</p>
      </div>
    </div>
  );
}
