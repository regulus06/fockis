/**
 * CategoryAdminPages.tsx — administration screens of the category system.
 *
 *   /organizations/:id/admin/category/:kind   records of one kind (services,
 *                                             campaigns, matches, players…)
 *   /organizations/:id/admin/website          Website & tools: turn the
 *                                             category's tools on/off, edit the
 *                                             category details, preview link
 *
 * Both use the admin shell and gate (owners and administrators); the API
 * checks permissions again on every call.
 */

import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ExternalLink, Loader2 } from "lucide-react";

import { useOrgAdmin, ORG_UPDATED_EVENT } from "../hooks/useOrgAdmin";
import AdminGate from "../ui/AdminGate";
import { Alert, EmptyState, errorMessage } from "../ui/orgUi";
import { categoryInfo } from "../ui/orgTerminology";
import { updateOrganization } from "../api/organizationsApi";
import CategoryFields from "./CategoryFields";
import CategoryItemsManager from "./CategoryItemsManager";
import { apiAdapter, categoryDef, missingRequired, orgCategory, orgFeatures } from "./categoryConfig";
import "./categoryAdmin.scss";

export function CategoryItemsPage(): React.JSX.Element {
  const { organizationId = "", kind = "" } = useParams();
  const state = useOrgAdmin(organizationId);
  const adapter = useMemo(() => apiAdapter(organizationId), [organizationId]);
  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={`/organizations/${organizationId}/admin/category/${kind}`}>
      {() => {
        const category = orgCategory(state.org);
        const def = categoryDef(category).kinds.find((k) => k.kind === kind);
        if (!def)
          return (
            <div className="fo-card">
              <EmptyState title="This tool is not part of your category" text={`${categoryInfo(state.org?.organizationType).label} organizations don't use it.`} />
            </div>
          );
        if (!orgFeatures(state.org).includes(def.feature))
          return (
            <div className="fo-card">
              <EmptyState title={`${def.plural} is turned off`} text="Turn it on in Website & tools to add records.">
                <Link className="fo-btn fo-btn--primary" to={`/organizations/${encodeURIComponent(organizationId)}/admin/website`}>
                  Website & tools
                </Link>
              </EmptyState>
            </div>
          );
        return <CategoryItemsManager kind={def} adapter={adapter} />;
      }}
    </AdminGate>
  );
}

export function CategoryWebsiteSettingsPage(): React.JSX.Element {
  const { organizationId = "" } = useParams();
  const state = useOrgAdmin(organizationId);
  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={`/organizations/${organizationId}/admin/website`}>
      {() => <WebsiteSettings key={state.org?.id} state={state} organizationId={organizationId} />}
    </AdminGate>
  );
}

function WebsiteSettings({ state, organizationId }: { state: ReturnType<typeof useOrgAdmin>; organizationId: string }) {
  const org = state.org;
  const category = orgCategory(org);
  const def = categoryDef(category);
  const info = categoryInfo(org?.organizationType);
  const [features, setFeatures] = useState<string[]>(() => orgFeatures(org));
  const [profile, setProfile] = useState<Record<string, unknown>>(() => ({ ...(org?.profile ?? {}) }));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function save() {
    const missing = missingRequired(def.profile, profile);
    if (missing.length) return setMsg({ tone: "error", text: `Fill in: ${missing.map((f) => f.label).join(", ")}.` });
    setBusy(true);
    setMsg(null);
    try {
      await updateOrganization(organizationId, { features, profile, category });
      setMsg({ tone: "ok", text: "Saved. Your website and menu now use these tools." });
      window.dispatchEvent(new CustomEvent(ORG_UPDATED_EVENT, { detail: { organizationId } }));
    } catch (err) {
      setMsg({ tone: "error", text: errorMessage(err, "The changes could not be saved.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fkca">
      <div className="fo-pagehead">
        <div>
          <h1>Website & tools</h1>
          <p>
            {info.label} · {def.portal}. Only the tools made for your category are listed.
          </p>
        </div>
        <div className="fo-pagehead__actions">
          <Link className="fo-btn fo-btn--secondary" to={`/organizations/${encodeURIComponent(organizationId)}`} target="_blank">
            View website <ExternalLink aria-hidden="true" />
          </Link>
          <button type="button" className="fo-btn fo-btn--primary" onClick={save} disabled={busy}>
            {busy && <Loader2 className="fo-spin" aria-hidden="true" />} Save changes
          </button>
        </div>
      </div>
      {msg && <Alert tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</Alert>}

      <section className="fo-card fkca__card">
        <h2>Tools</h2>
        <div className="fkca__tools">
          {def.features.map((f) => {
            const on = features.includes(f.key);
            const kind = def.kinds.find((k) => k.feature === f.key);
            return (
              <div key={f.key} className={"fkca__tool" + (on ? " is-on" : "")}>
                <label>
                  <input type="checkbox" checked={on} onChange={() => setFeatures((list) => (on ? list.filter((k) => k !== f.key) : [...list, f.key]))} />
                  <span>
                    <strong>{f.label}</strong>
                    <small>{f.source === "kind" ? "Records you publish on your website" : "Fockis module"}</small>
                  </span>
                </label>
                {kind && on && (
                  <Link className="fkca__manage" to={`/organizations/${encodeURIComponent(organizationId)}/admin/category/${kind.kind}`}>
                    Manage
                  </Link>
                )}
              </div>
            );
          })}
        </div>
        <p className="fo-muted">Turning a tool off hides its records from your website and menu; nothing is deleted.</p>
      </section>

      <section className="fo-card fkca__card">
        <h2>About your {info.short.toLowerCase()}</h2>
        <CategoryFields fields={def.profile} values={profile} onChange={setProfile} idPrefix="fkca" />
      </section>
    </div>
  );
}
