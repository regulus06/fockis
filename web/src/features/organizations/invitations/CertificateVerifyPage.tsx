/**
 * CertificateVerifyPage — /certificates/verify/:token (public).
 * What a certificate's QR code opens: shows whether it is genuine.
 */

import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { BadgeCheck, CircleX, Loader2 } from "lucide-react";

import { invitationsApi, type Certificate } from "./invitationsApi";
import "../connect/connect.scss";
import "./invite.scss";

export default function CertificateVerifyPage(): React.JSX.Element {
  const { token = "" } = useParams<{ token: string }>();
  const [c, setC] = useState<Certificate | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    invitationsApi
      .verifyCertificate(token, ctrl.signal)
      .then((d) => !ctrl.signal.aborted && setC(d))
      .catch(() => !ctrl.signal.aborted && setError("No certificate matches this code."));
    return () => ctrl.abort();
  }, [token]);

  return (
    <main className="fiv">
      <article className="fiv-card">
        {!c && !error ? (
          <p className="fiv-card--center" aria-busy="true">
            <Loader2 className="fcn-spin" aria-hidden="true" /> Checking the certificate…
          </p>
        ) : error || !c ? (
          <>
            <CircleX className="fiv-verdict fiv-verdict--bad" aria-hidden="true" />
            <h1>Not verified</h1>
            <p>{error}</p>
          </>
        ) : (
          <>
            {c.valid ? <BadgeCheck className="fiv-verdict" aria-hidden="true" /> : <CircleX className="fiv-verdict fiv-verdict--bad" aria-hidden="true" />}
            <h1>{c.valid ? "Genuine certificate" : "This certificate was cancelled"}</h1>
            <dl className="fcx-dl">
              <dt>Awarded to</dt>
              <dd>{c.memberName}</dd>
              <dt>Distinction</dt>
              <dd>{c.title}</dd>
              {c.campaign && (
                <>
                  <dt>Campaign</dt>
                  <dd>{c.campaign}</dd>
                </>
              )}
              <dt>Organization</dt>
              <dd>{c.organization.name}</dd>
              <dt>Date</dt>
              <dd>{c.awardedAt ? new Date(c.awardedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "—"}</dd>
              <dt>Number</dt>
              <dd>
                <code>{c.certificateNumber}</code>
              </dd>
            </dl>
          </>
        )}
        <footer className="fcn-powered">
          Verified by <strong>Fockis</strong>
        </footer>
      </article>
    </main>
  );
}
