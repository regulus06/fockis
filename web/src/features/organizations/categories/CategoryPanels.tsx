/**
 * CategoryPanels.tsx — category-specific panels inside the shared Fockis
 * screens (non-faith organizations):
 *
 *   CategoryDashboardPanel   admin dashboard: one card per enabled record kind
 *                            (total / published, link to manage), Website & tools
 *   CategoryPortalPanel      member / customer portal: the records members can
 *                            see (incl. members-only), next match, campaigns,
 *                            and "My requests" (appointments, registrations,
 *                            applications sent through the website)
 *
 * Both accept their data as props (Showcase demonstrations) or load it from
 * the API when given only the organization.
 */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Boxes, Globe, Inbox, Settings2 } from "lucide-react";

import { activeKinds, categoryDef, categoryItemsApi, showValue, type KindDef, type OrgItem } from "./categoryConfig";
import { requestsApi } from "../requests/requestsApi";
import "./categoryAdmin.scss";

type Counts = Record<string, { total: number; published: number }>;

export function CategoryDashboardPanel({
  organizationId,
  category,
  features,
  counts: given,
  linkTo,
}: {
  organizationId: string;
  category: string;
  features: string[];
  counts?: Counts;
  /** Demo: called instead of navigating. */
  linkTo?: (kind: string) => void;
}): React.JSX.Element | null {
  const [counts, setCounts] = useState<Counts | null>(given ?? null);
  useEffect(() => {
    if (given) return setCounts(given);
    const c = new AbortController();
    categoryItemsApi
      .counts(organizationId, c.signal)
      .then((r) => !c.signal.aborted && setCounts(r))
      .catch(() => !c.signal.aborted && setCounts({}));
    return () => c.abort();
  }, [organizationId, given]);
  const kinds = activeKinds(category, features);
  if (category === "faith") return null;
  const p = (s: string) => `/organizations/${encodeURIComponent(organizationId)}/admin${s}`;
  const card = (k: KindDef) => {
    const n = counts?.[k.kind];
    const body = (
      <>
        <span className="fkcp-stat__icon" aria-hidden="true">
          <Boxes />
        </span>
        <strong>{counts ? (n?.total ?? 0) : "…"}</strong>
        <span>{k.plural}</span>
        <small>{counts ? `${n?.published ?? 0} published` : ""}</small>
      </>
    );
    return linkTo ? (
      <button key={k.kind} type="button" className="fkcp-stat" onClick={() => linkTo(k.kind)}>
        {body}
      </button>
    ) : (
      <Link key={k.kind} to={p(`/category/${k.kind}`)} className="fkcp-stat">
        {body}
      </Link>
    );
  };
  return (
    <section className="fkcp" aria-labelledby="fkcp-h">
      <div className="fkcp__head">
        <h2 id="fkcp-h">Your {categoryDef(category).id === "social" ? "community" : "category"} tools</h2>
        {!linkTo && (
          <span className="fkcp__links">
            <Link to={p("/requests")}>
              <Inbox aria-hidden="true" /> Requests
            </Link>
            <Link to={p("/website")}>
              <Settings2 aria-hidden="true" /> Website & tools
            </Link>
          </span>
        )}
      </div>
      {kinds.length ? <div className="fkcp__grid">{kinds.map(card)}</div> : <p className="fkcp__empty">No record tools are turned on. Choose them in Website & tools.</p>}
    </section>
  );
}

interface PortalRequest {
  id: string;
  subject: string;
  status: string;
  createdAt: string;
}

const STATUS: Record<string, string> = { new: "Received", in_progress: "In progress", waiting: "Waiting for you", resolved: "Done", archived: "Closed" };

export function CategoryPortalPanel({
  organizationId,
  category,
  features,
  items: givenItems,
  requests: givenRequests,
  onOpenSite,
}: {
  organizationId: string;
  category: string;
  features: string[];
  items?: OrgItem[];
  requests?: PortalRequest[];
  onOpenSite?: () => void;
}): React.JSX.Element | null {
  const [items, setItems] = useState<OrgItem[] | null>(givenItems ?? null);
  const [requests, setRequests] = useState<PortalRequest[] | null>(givenRequests ?? null);
  useEffect(() => {
    if (givenItems) return setItems(givenItems);
    const c = new AbortController();
    categoryItemsApi
      .list(organizationId, undefined, c.signal)
      .then((r) => !c.signal.aborted && setItems(r.items))
      .catch(() => !c.signal.aborted && setItems([]));
    return () => c.abort();
  }, [organizationId, givenItems]);
  useEffect(() => {
    if (givenRequests) return setRequests(givenRequests);
    const c = new AbortController();
    requestsApi
      .mine(organizationId, c.signal)
      .then((r) => !c.signal.aborted && setRequests(r.map((x) => ({ id: x.id, subject: x.subject, status: x.status, createdAt: x.createdAt }))))
      .catch(() => !c.signal.aborted && setRequests([]));
    return () => c.abort();
  }, [organizationId, givenRequests]);

  if (category === "faith") return null;
  const def = categoryDef(category);
  const kinds = activeKinds(category, features).filter((k) => !["impact", "partner", "page"].includes(k.kind));
  const of = (k: string) => (items ?? []).filter((i) => i.kind === k && i.status === "published");
  const shown = kinds.filter((k) => of(k.kind).length).slice(0, 3);

  const matches = of("match").filter((m) => new Date(String(m.fields.startsAt)).getTime() >= Date.now() && m.fields.status !== "Final");
  matches.sort((a, b) => new Date(String(a.fields.startsAt)).getTime() - new Date(String(b.fields.startsAt)).getTime());
  const next = matches[0];

  return (
    <section className="fkcp fkcp--portal" aria-labelledby="fkcp-p">
      <div className="fkcp__head">
        <h2 id="fkcp-p">{def.portal}</h2>
        {onOpenSite ? (
          <button type="button" className="fkcp__site" onClick={onOpenSite}>
            <Globe aria-hidden="true" /> Website
          </button>
        ) : (
          <Link className="fkcp__site" to={`/organizations/${encodeURIComponent(organizationId)}`}>
            <Globe aria-hidden="true" /> Website
          </Link>
        )}
      </div>

      {next && (
        <div className="fkcp__next">
          <small>Next match</small>
          <strong>vs. {next.title}</strong>
          <span>{[showValue({ key: "s", label: "", type: "datetime" }, next.fields.startsAt), String(next.fields.venue ?? "")].filter(Boolean).join(" · ")}</span>
        </div>
      )}

      <div className="fkcp__cols">
        {shown.map((k) => (
          <div key={k.kind} className="fkcp__list">
            <h3>{k.plural}</h3>
            <ul>
              {of(k.kind)
                .slice(0, 4)
                .map((i) => {
                  const goal = Number(i.fields.goal);
                  const raised = Number(i.fields.raised ?? 0);
                  const meta = k.fields
                    .filter((f) => f.type !== "textarea" && f.type !== "url" && i.fields[f.key] !== undefined && i.fields[f.key] !== "")
                    .slice(0, 2)
                    .map((f) => showValue(f, i.fields[f.key]))
                    .join(" · ");
                  return (
                    <li key={i.id}>
                      <strong>
                        {i.title}
                        {i.visibility === "members" && <em> · members</em>}
                      </strong>
                      {k.kind === "campaign" && goal > 0 ? (
                        <span className="fkcp__bar" role="img" aria-label={`${Math.round((raised / goal) * 100)}% of goal`}>
                          <span style={{ width: `${Math.min(100, (raised / goal) * 100)}%` }} />
                        </span>
                      ) : (
                        meta && <small>{meta}</small>
                      )}
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
        <div className="fkcp__list">
          <h3>My requests</h3>
          {requests === null ? (
            <p className="fkcp__empty">Loading…</p>
          ) : requests.length === 0 ? (
            <p className="fkcp__empty">Appointments, registrations and applications you send from the website appear here.</p>
          ) : (
            <ul>
              {requests.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <strong>{r.subject}</strong>
                  <small>
                    {STATUS[r.status] ?? r.status} · {new Date(r.createdAt).toLocaleDateString()}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {!shown.length && !next && (
        <p className="fkcp__empty">
          Nothing published yet. <ArrowRight aria-hidden="true" /> {def.portal} shows your organization's {kinds.map((k) => k.plural.toLowerCase()).slice(0, 3).join(", ") || "updates"} once they are added.
        </p>
      )}
    </section>
  );
}
