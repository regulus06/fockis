/**
 * VisitorRegistrationPage — /organizations/:organizationId/connect
 *
 * The public, no-login visitor form. Query parameters (checked again by the
 * server): ?branch=<branchId>&service=<service>&source=qr|kiosk|page.
 * Kiosk mode (source=kiosk) hides navigation and resets after each visitor.
 */

import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import type { ConnectForm, ConnectSource } from "./connectApi";
import VisitorRegistrationPanel from "./VisitorRegistrationPanel";
import "./connect.scss";

const SOURCES: ConnectSource[] = ["page", "link", "qr", "kiosk"];

export default function VisitorRegistrationPage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const [params] = useSearchParams();
  const rawSource = params.get("source") as ConnectSource | null;
  const source: ConnectSource = rawSource && SOURCES.includes(rawSource) ? rawSource : "link";
  const kiosk = source === "kiosk";
  const [form, setForm] = useState<ConnectForm | null>(null);

  useEffect(() => {
    if (form) document.title = `${form.title} · ${form.organization.name}`;
  }, [form]);

  const banner = form?.organization.bannerUrl;

  return (
    <main className={"fcn-page" + (kiosk ? " fcn-page--kiosk" : "")}>
      <div className="fcn-page__banner" style={banner ? { backgroundImage: `url("${banner.replace(/"/g, "%22")}")` } : undefined} aria-hidden="true" />
      <div className="fcn-page__wrap">
        {!kiosk && (
          <Link to={`/organizations/${encodeURIComponent(organizationId)}`} className="fcn-back">
            <ArrowLeft aria-hidden="true" /> {form?.organization.name ?? "Organization page"}
          </Link>
        )}
        <VisitorRegistrationPanel
          organizationId={organizationId}
          source={source}
          branch={params.get("branch") ?? undefined}
          service={params.get("service") ?? undefined}
          occurrence={params.get("occurrence") ?? undefined}
          onLoaded={setForm}
        />
      </div>
    </main>
  );
}
