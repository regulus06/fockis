/**
 * ConnectAdminPage — /organizations/:organizationId/admin/connect
 *
 * Fockis Connect for staff: visitor counts, the registrations list with
 * filters, each visitor's profile and visit history, the share link and QR
 * codes (per location and service, or kiosk), and the on/off settings.
 *
 * The server decides what each person may see: contact details and private
 * answers (prayer requests…) only come back for people who can view private
 * member information; settings can only be saved with manage_settings.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  CalendarDays,
  CalendarRange,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  Lock,
  QrCode,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";

import {
  connectApi,
  connectPath,
  type ConnectSettings,
  type ConnectSource,
  type ConnectSummary,
  type ConnectVisit,
  type ConnectVisitPage,
  type ConnectVisitorDetail,
} from "../connect/connectApi";
import { useOrgAdmin } from "../hooks/useOrgAdmin";
import AdminGate from "../ui/AdminGate";
import { Alert, BarChart, EmptyState, Pagination, Skeleton, errorMessage, formatDate, formatDateTime } from "../ui/orgUi";
import { download, downloadPng, siteOrigin, svgMarkup } from "./members/InvitePanel";
import "../styles/OrganizationAdminScreens.scss";
import "../styles/MemberManagement.scss";
import "../connect/connect.scss";

type Tab = "registrations" | "share" | "settings";
const SOURCE_LABEL: Record<string, string> = { page: "Website", link: "Link", qr: "QR code", kiosk: "Kiosk", admin: "Staff" };
const PAGE_SIZE = 20;

function visitorName(v: ConnectVisit): string {
  return v.visitor ? `${v.visitor.firstName} ${v.visitor.lastName}`.trim() : "Removed visitor";
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "connect";
}

export default function ConnectAdminPage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const state = useOrgAdmin(organizationId);
  const [params, setParams] = useSearchParams();
  const tab = (["registrations", "share", "settings"].includes(params.get("tab") ?? "") ? params.get("tab") : "registrations") as Tab;
  const p = (s: string) => `/organizations/${encodeURIComponent(organizationId)}${s}`;

  const [summary, setSummary] = useState<ConnectSummary | null>(null);
  const [summaryError, setSummaryError] = useState("");
  const [settings, setSettings] = useState<ConnectSettings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const allowed = state.allowed === true && state.can("view_members");

  useEffect(() => {
    if (!allowed) return;
    const c = new AbortController();
    connectApi
      .summary(organizationId, undefined, c.signal)
      .then((s) => !c.signal.aborted && setSummary(s))
      .catch((e) => !c.signal.aborted && setSummaryError(errorMessage(e, "Visitor counts could not be loaded.")));
    connectApi
      .settings(organizationId, c.signal)
      .then((s) => !c.signal.aborted && setSettings(s))
      .catch((e) => !c.signal.aborted && setSettingsError(errorMessage(e, "Connect settings could not be loaded.")));
    return () => c.abort();
  }, [allowed, organizationId, refresh]);

  function go(next: Tab) {
    const q = new URLSearchParams(params);
    if (next === "registrations") q.delete("tab");
    else q.set("tab", next);
    setParams(q, { replace: true });
  }

  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={p("/admin/connect")}>
      {() => {
        if (!state.can("view_members")) {
          return <Alert>You don't have permission to see visitors. Ask the owner or an administrator.</Alert>;
        }
        const orgName = state.org?.name ?? "Organization";
        const cards = [
          { key: "today", label: "Today", icon: CalendarDays, tone: "green" },
          { key: "thisMonth", label: "This month", icon: CalendarRange, tone: "violet" },
          { key: "thisYear", label: "This year", icon: Sparkles, tone: "gold" },
          { key: "allTime", label: "All registrations", icon: UserPlus, tone: "slate" },
        ] as const;

        return (
          <div className="fmm fcx">
            <header className="fmm-head">
              <div>
                <span className="fmm-head__eyebrow">Fockis Connect</span>
                <h1>Visitors &amp; Connections</h1>
                <p>People who filled in the visitor form — on your page, by link, QR code or kiosk. No Fockis account needed.</p>
              </div>
              {settings && (
                <span className={"fcx-state" + (settings.enabled ? " is-on" : "")}>
                  {settings.enabled ? "Form is open" : "Form is turned off"}
                </span>
              )}
            </header>

            <div className="fmm-stats" role="list">
              {cards.map((c) => (
                <div key={c.key} role="listitem" className={`fmm-stat fmm-stat--${c.tone}`}>
                  <span className="fmm-stat__icon" aria-hidden="true">
                    <c.icon />
                  </span>
                  <span>
                    <strong>{summary ? summary.totals[c.key].visits.toLocaleString() : <Skeleton height={24} width={36} />}</strong>
                    <small>
                      {c.label}
                      {summary && summary.totals[c.key].firstTime > 0 && ` · ${summary.totals[c.key].firstTime.toLocaleString()} first-time`}
                    </small>
                  </span>
                </div>
              ))}
              <div role="listitem" className="fmm-stat">
                <span className="fmm-stat__icon" aria-hidden="true">
                  <Users />
                </span>
                <span>
                  <strong>{summary ? summary.visitors.toLocaleString() : <Skeleton height={24} width={36} />}</strong>
                  <small>Different visitors</small>
                </span>
              </div>
            </div>
            {summaryError && <Alert>{summaryError}</Alert>}

            <section className="fmm-card">
              <div className="fmm-tabs" role="tablist" aria-label="Connect sections">
                <button type="button" role="tab" aria-selected={tab === "registrations"} className={tab === "registrations" ? "is-on" : ""} onClick={() => go("registrations")}>
                  <Users aria-hidden="true" /> Registrations
                </button>
                <button type="button" role="tab" aria-selected={tab === "share"} className={tab === "share" ? "is-on" : ""} onClick={() => go("share")}>
                  <QrCode aria-hidden="true" /> Link &amp; QR codes
                </button>
                <button type="button" role="tab" aria-selected={tab === "settings"} className={tab === "settings" ? "is-on" : ""} onClick={() => go("settings")}>
                  <Settings aria-hidden="true" /> Settings
                </button>
              </div>

              {tab === "registrations" && <Registrations organizationId={organizationId} branches={settings?.branches ?? []} summary={summary} />}
              {tab === "share" &&
                (settingsError ? (
                  <div className="fmm-card--pad"><Alert>{settingsError}</Alert></div>
                ) : !settings ? (
                  <div className="fmm-card--pad"><Skeleton height={220} /></div>
                ) : (
                  <SharePanel organizationId={organizationId} orgName={orgName} settings={settings} />
                ))}
              {tab === "settings" &&
                (settingsError ? (
                  <div className="fmm-card--pad"><Alert>{settingsError}</Alert></div>
                ) : !settings ? (
                  <div className="fmm-card--pad"><Skeleton height={320} /></div>
                ) : (
                  <SettingsPanel
                    organizationId={organizationId}
                    settings={settings}
                    onSaved={(s) => {
                      setSettings(s);
                      setRefresh((n) => n + 1);
                    }}
                  />
                ))}
            </section>
          </div>
        );
      }}
    </AdminGate>
  );
}

/* ------------------------------------------------------------ registrations */

function Registrations({ organizationId, branches, summary }: { organizationId: string; branches: ConnectSettings["branches"]; summary: ConnectSummary | null }) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [branchId, setBranchId] = useState("");
  const [source, setSource] = useState("");
  const [firstTime, setFirstTime] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ConnectVisitPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<ConnectVisit | null>(null);
  const [visitorId, setVisitorId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(id);
  }, [search]);
  useEffect(() => setPage(1), [debounced, from, to, branchId, source, firstTime]);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError("");
    connectApi
      .visits(organizationId, { page, pageSize: PAGE_SIZE, search: debounced || undefined, from: from || undefined, to: to || undefined, branchId: branchId || undefined, source: source || undefined, firstTime: firstTime || undefined }, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Registrations could not be loaded.")))
      .finally(() => !c.signal.aborted && setLoading(false));
    return () => c.abort();
  }, [organizationId, page, debounced, from, to, branchId, source, firstTime]);

  const bars = useMemo(() => {
    if (!summary) return [];
    return Array.from({ length: 12 }, (_, i) => {
      const key = `${summary.year}-${String(i + 1).padStart(2, "0")}`;
      const label = new Date(Number(summary.year), i, 1).toLocaleString(undefined, { month: "short" });
      return { x: label, y: summary.months.find((m) => m.month === key)?.visits ?? 0 };
    });
  }, [summary]);
  const filtered = Boolean(debounced || from || to || branchId || source || firstTime);

  return (
    <>
      {summary && summary.totals.allTime.visits > 0 && (
        <div className="fcx-chart">
          <h3>Registrations by month, {summary.year}</h3>
          <BarChart bars={bars} label={`Visitor registrations per month in ${summary.year}`} />
        </div>
      )}
      <div className="fmm-toolbar">
        <label className="fmm-search">
          <span className="fo-sr">Search</span>
          <Search aria-hidden="true" />
          <input type="search" placeholder="Search name or confirmation number…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {branches.length > 1 && (
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Filter by location">
            <option value="">All locations</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source">
          <option value="">All sources</option>
          {(["page", "link", "qr", "kiosk"] as ConnectSource[]).map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABEL[s]}
            </option>
          ))}
        </select>
        <select value={firstTime} onChange={(e) => setFirstTime(e.target.value)} aria-label="Filter by first visit">
          <option value="">First-time and returning</option>
          <option value="yes">First-time only</option>
          <option value="no">Returning only</option>
        </select>
        <label className="fmm-date">
          <span>Visit from</span>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="fmm-date">
          <span>to</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>

      {error && <div className="fmm-card--pad"><Alert>{error}</Alert></div>}
      {data && !data.canSeePrivate && (
        <p className="fcx-note">
          <Lock aria-hidden="true" /> Contact details and private answers are hidden. They need the “view private member information” permission.
        </p>
      )}

      {!loading && data && data.items.length === 0 ? (
        <EmptyState icon={UserPlus} title={filtered ? "No registrations match" : "No visitor registrations yet"} text={filtered ? "Try other filters." : "Share the visitor link or QR code from the Link & QR codes tab."} />
      ) : (
        <div className="fmm-tablewrap">
          <table className="fmm-table">
            <thead>
              <tr>
                <th>Visitor</th>
                <th>Visit date</th>
                <th>Location / service</th>
                <th>Visit</th>
                <th>Source</th>
                <th>Submitted</th>
                <th className="fmm-table__actions">Details</th>
              </tr>
            </thead>
            <tbody aria-busy={loading}>
              {loading && !data
                ? Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={7}>
                        <Skeleton height={38} />
                      </td>
                    </tr>
                  ))
                : data?.items.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <button type="button" className="fcx-link" onClick={() => v.visitorId && setVisitorId(v.visitorId)} disabled={!v.visitor}>
                          <span className="fmm-person__name">{visitorName(v)}</span>
                          <span className="fmm-person__sub">{v.visitor?.email ?? v.visitor?.phone ?? v.reference}</span>
                        </button>
                      </td>
                      <td>{formatDate(`${v.visitDate}T12:00:00`)}</td>
                      <td>
                        {v.branchName || "—"}
                        {v.service && <span className="fmm-person__sub">{v.service}</span>}
                      </td>
                      <td>
                        {v.firstTime === true ? <span className="fmm-status fmm-status--active">First time</span> : v.firstTime === false ? <span className="fmm-status fmm-status--archived">Returning</span> : "—"}
                        {v.visitor && v.visitor.visitCount > 1 && <span className="fmm-person__sub">{v.visitor.visitCount} registrations</span>}
                      </td>
                      <td>{SOURCE_LABEL[v.source] ?? v.source}</td>
                      <td>{formatDateTime(v.submittedAt)}</td>
                      <td className="fmm-table__actions">
                        <button type="button" className="fmm-icon fmm-icon--bordered" onClick={() => setOpen(v)} aria-label={`Open registration ${v.reference}`}>
                          <Eye aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} noun="registrations" />}

      {open && <VisitDialog visit={open} canSeePrivate={Boolean(data?.canSeePrivate)} onClose={() => setOpen(null)} onVisitor={(id) => { setOpen(null); setVisitorId(id); }} />}
      {visitorId && <VisitorDialog organizationId={organizationId} visitorId={visitorId} onClose={() => setVisitorId(null)} onVisit={(v) => { setVisitorId(null); setOpen(v); }} />}
    </>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fmm-dialog" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="fmm-dialog__box fcx-dialog">
        <header>
          <h2>{title}</h2>
          <button type="button" className="fmm-icon" onClick={onClose} aria-label="Close" autoFocus>
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="fmm-dialog__body">{children}</div>
      </div>
    </div>
  );
}

function VisitDialog({ visit, canSeePrivate, onClose, onVisitor }: { visit: ConnectVisit; canSeePrivate: boolean; onClose: () => void; onVisitor: (id: string) => void }) {
  return (
    <Dialog title={`Registration ${visit.reference}`} onClose={onClose}>
      <dl className="fcx-dl">
        <dt>Visitor</dt>
        <dd>
          {visit.visitor ? (
            <button type="button" className="fcx-link" onClick={() => onVisitor(visit.visitorId)}>
              {visitorName(visit)}
            </button>
          ) : (
            visitorName(visit)
          )}
        </dd>
        {visit.visitor?.email && (<><dt>Email</dt><dd>{visit.visitor.email}</dd></>)}
        {visit.visitor?.phone && (<><dt>Phone</dt><dd>{visit.visitor.phone}</dd></>)}
        <dt>Visit date</dt>
        <dd>{formatDate(`${visit.visitDate}T12:00:00`)}</dd>
        {visit.branchName && (<><dt>Location</dt><dd>{visit.branchName}</dd></>)}
        {visit.service && (<><dt>Service</dt><dd>{visit.service}</dd></>)}
        <dt>Source</dt>
        <dd>{SOURCE_LABEL[visit.source] ?? visit.source}</dd>
        <dt>Submitted</dt>
        <dd>{formatDateTime(visit.submittedAt)}</dd>
        <dt>May contact</dt>
        <dd>{visit.contactConsent ? "Yes — agreed to be contacted" : "No"}</dd>
        {visit.guests > 0 && (<><dt>Guests</dt><dd>{visit.guests}</dd></>)}
        {visit.responses.map((r) => (
          <FragmentRow key={r.id} label={r.label} value={r.value} />
        ))}
      </dl>
      {canSeePrivate && visit.privateResponses && visit.privateResponses.length > 0 && (
        <div className="fcx-private">
          <h3>
            <Lock aria-hidden="true" /> Private answers
          </h3>
          <dl className="fcx-dl">
            {visit.privateResponses.map((r) => (
              <FragmentRow key={r.id} label={r.label} value={r.value} />
            ))}
          </dl>
        </div>
      )}
      <p className="fmm-muted">Form version {visit.formVersion}</p>
    </Dialog>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="fcx-pre">{value}</dd>
    </>
  );
}

function VisitorDialog({ organizationId, visitorId, onClose, onVisit }: { organizationId: string; visitorId: string; onClose: () => void; onVisit: (v: ConnectVisit) => void }) {
  const [data, setData] = useState<ConnectVisitorDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    connectApi
      .visitor(organizationId, visitorId, c.signal)
      .then((d) => !c.signal.aborted && setData(d))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "This visitor could not be loaded.")));
    return () => c.abort();
  }, [organizationId, visitorId]);

  return (
    <Dialog title={data ? `${data.firstName} ${data.lastName}`.trim() : "Visitor"} onClose={onClose}>
      {error ? (
        <Alert>{error}</Alert>
      ) : !data ? (
        <Skeleton height={200} />
      ) : (
        <>
          <dl className="fcx-dl">
            {data.email && (<><dt>Email</dt><dd>{data.email}</dd></>)}
            {data.phone && (<><dt>Phone</dt><dd>{data.phone}</dd></>)}
            {(data.city || data.country) && (<><dt>Lives in</dt><dd>{[data.city, data.country].filter(Boolean).join(", ")}</dd></>)}
            <dt>Registrations</dt>
            <dd>{data.visitCount}</dd>
            <dt>First</dt>
            <dd>{formatDate(data.firstVisitAt)}</dd>
            <dt>Latest</dt>
            <dd>{formatDate(data.lastVisitAt)}</dd>
            <dt>May contact</dt>
            <dd>{data.contactConsent ? `Yes, since ${formatDate(data.contactConsentAt)}` : "No"}</dd>
            <dt>Fockis account</dt>
            <dd>{data.hasAccount ? "Linked" : "None"}</dd>
          </dl>
          {!data.canSeePrivate && (
            <p className="fcx-note">
              <Lock aria-hidden="true" /> Contact details are hidden for your role.
            </p>
          )}
          <h3 className="fcx-sub">Visit history</h3>
          <ul className="fcx-history">
            {data.visits.map((v) => (
              <li key={v.id}>
                <button type="button" className="fcx-link" onClick={() => onVisit(v)}>
                  <strong>{formatDate(`${v.visitDate}T12:00:00`)}</strong>
                  <span>
                    {[v.branchName, v.service, SOURCE_LABEL[v.source]].filter(Boolean).join(" · ")} — {v.reference}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}

/* ---------------------------------------------------------------- share/QR */

function SharePanel({ organizationId, orgName, settings }: { organizationId: string; orgName: string; settings: ConnectSettings }) {
  const [branch, setBranch] = useState(settings.branches.length === 1 ? settings.branches[0].id : "");
  const [service, setService] = useState("");
  const [kind, setKind] = useState<ConnectSource>("qr");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const { origin, local } = siteOrigin();
  const services = useMemo(() => {
    const b = settings.branches.find((x) => x.id === branch);
    return b ? b.services : Array.from(new Set(settings.branches.flatMap((x) => x.services)));
  }, [branch, settings.branches]);
  useEffect(() => {
    if (service && !services.includes(service)) setService("");
  }, [services, service]);

  const link = origin + connectPath(organizationId, { branch: branch || undefined, service: service || undefined, source: kind });
  const large = useMemo(() => svgMarkup(link, 240), [link]);
  const branchName = settings.branches.find((b) => b.id === branch)?.name ?? "";
  const fileBase = slug([orgName, branchName, service, kind === "kiosk" ? "kiosk" : "visitor"].filter(Boolean).join(" "));

  const copy = useCallback(async () => {
    setError("");
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy didn't work in this browser. Select the link and copy it.");
    }
  }, [link]);

  return (
    <div className="fcx-share fmm-card--pad">
      {!settings.enabled && <Alert tone="warn">The visitor form is turned off. These links show a “closed” message until you turn it on in Settings.</Alert>}
      <div className="fcx-share__grid">
        <div className="fcx-share__opts">
          <label className="fmm-field">
            <span>What is it for?</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as ConnectSource)}>
              <option value="qr">Printed QR code (bulletin, poster, table card)</option>
              <option value="link">Link to share (message, email, social)</option>
              <option value="kiosk">Kiosk / welcome tablet (resets after each visitor)</option>
            </select>
          </label>
          {settings.branches.length > 0 && (
            <label className="fmm-field">
              <span>Location</span>
              <select value={branch} onChange={(e) => setBranch(e.target.value)}>
                {settings.branches.length > 1 && <option value="">Visitor chooses</option>}
                {settings.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {services.length > 0 && (
            <label className="fmm-field">
              <span>Service</span>
              <select value={service} onChange={(e) => setService(e.target.value)}>
                <option value="">Visitor chooses</option>
                {services.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="fmm-invite__link">
            <span className="fo-sr">Visitor form link</span>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="fmm-icon" onClick={() => void copy()} aria-label="Copy link">
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </button>
          </label>
          <div className="fmm-invite__actions">
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void copy()}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy link"}
            </button>
            <a className="fo-btn fo-btn--secondary fo-btn--sm" href={link} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> Open
            </a>
          </div>
          {local && <small className="fmm-muted">Running locally: the link and QR code point to the live Fockis website.</small>}
          {error && <small className="fmm-error" role="alert">{error}</small>}
        </div>
        <div className="fcx-share__qr">
          <div className="fmm-qr" dangerouslySetInnerHTML={{ __html: large }} />
          <small className="fmm-muted">
            {[branchName || (settings.branches.length > 1 ? "Any location" : ""), service || ""].filter(Boolean).join(" · ") || "Visitor form"}
          </small>
          <div className="fmm-invite__actions">
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void downloadPng(link, `${fileBase}-qr.png`).catch(() => setError("The PNG could not be created in this browser. Try SVG."))}>
              <Download aria-hidden="true" /> PNG
            </button>
            <button
              type="button"
              className="fo-btn fo-btn--secondary fo-btn--sm"
              onClick={() => {
                const url = URL.createObjectURL(new Blob([svgMarkup(link, 1024)], { type: "image/svg+xml" }));
                download(`${fileBase}-qr.svg`, url);
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              <Download aria-hidden="true" /> SVG
            </button>
          </div>
        </div>
      </div>
      <p className="fmm-muted">The location and service in a link are checked by the server; a visitor can still change them on the form.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- settings */

function SettingsPanel({ organizationId, settings, onSaved }: { organizationId: string; settings: ConnectSettings; onSaved: (s: ConnectSettings) => void }) {
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useEffect(() => setDraft(settings), [settings]);
  const ro = !settings.canEdit || saving;
  const set = <K extends keyof ConnectSettings>(k: K, v: ConnectSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const colorOk = !draft.buttonColor || /^#[0-9a-f]{6}$/i.test(draft.buttonColor);

  async function save() {
    if (!colorOk) {
      setNotice({ tone: "error", text: "Button color must look like #2563EB." });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const next = await connectApi.saveSettings(organizationId, {
        enabled: draft.enabled,
        showButton: draft.showButton,
        buttonLabel: draft.buttonLabel,
        buttonColor: draft.buttonColor,
        buttonPosition: draft.buttonPosition,
        membershipEnabled: draft.membershipEnabled,
        title: draft.title,
        welcomeMessage: draft.welcomeMessage,
        confirmationMessage: draft.confirmationMessage,
      });
      onSaved(next);
      setNotice({ tone: "ok", text: "Settings saved." });
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e, "Settings could not be saved.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fcx-settings fmm-card--pad">
      {!settings.canEdit && <Alert tone="info">You can view these settings. Changing them needs the “manage settings” permission.</Alert>}
      <div className="fcx-toggles">
        <Toggle label="Visitor form is open" help="When off, the form, links and QR codes show a closed message." checked={draft.enabled} disabled={ro} onChange={(v) => set("enabled", v)} />
        <Toggle label="Show the visitor button on our public page" checked={draft.showButton} disabled={ro} onChange={(v) => set("showButton", v)} />
        <Toggle label="Offer membership after registering" help="Shows a link to the membership request form. It never creates a membership application by itself." checked={draft.membershipEnabled} disabled={ro} onChange={(v) => set("membershipEnabled", v)} />
      </div>
      <div className="fmm-form__row">
        <label className="fmm-field">
          <span>Button label</span>
          <input value={draft.buttonLabel} maxLength={40} placeholder={settings.defaults.buttonLabel} disabled={ro} onChange={(e) => set("buttonLabel", e.target.value)} />
        </label>
        <label className="fmm-field">
          <span>Button color</span>
          <span className="fcx-color">
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(draft.buttonColor) ? draft.buttonColor : "#2563eb"} disabled={ro} onChange={(e) => set("buttonColor", e.target.value)} aria-label="Pick a color" />
            <input value={draft.buttonColor} placeholder="Organization default" maxLength={7} disabled={ro} onChange={(e) => set("buttonColor", e.target.value)} aria-invalid={!colorOk} />
          </span>
        </label>
        <label className="fmm-field">
          <span>Button position</span>
          <select value={draft.buttonPosition} disabled={ro} onChange={(e) => set("buttonPosition", e.target.value as "hero" | "floating")}>
            <option value="hero">With the page's main buttons</option>
            <option value="floating">Floating in the corner</option>
          </select>
        </label>
      </div>
      <label className="fmm-field">
        <span>Form title</span>
        <input value={draft.title} maxLength={80} placeholder={settings.defaults.title} disabled={ro} onChange={(e) => set("title", e.target.value)} />
      </label>
      <label className="fmm-field">
        <span>Welcome message</span>
        <textarea rows={3} value={draft.welcomeMessage} maxLength={400} placeholder={settings.defaults.welcome} disabled={ro} onChange={(e) => set("welcomeMessage", e.target.value)} />
      </label>
      <label className="fmm-field">
        <span>Confirmation message</span>
        <textarea rows={3} value={draft.confirmationMessage} maxLength={400} placeholder={settings.defaults.confirmation} disabled={ro} onChange={(e) => set("confirmationMessage", e.target.value)} />
      </label>
      <small className="fmm-muted">Leave a field empty to use the default shown in grey. Form version {settings.formVersion}.</small>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {settings.canEdit && (
        <div className="fmm-dialog__actions">
          <button type="button" className="fo-btn fo-btn--secondary" disabled={saving} onClick={() => setDraft(settings)}>
            Undo changes
          </button>
          <button type="button" className="fo-btn fo-btn--primary" disabled={saving} onClick={() => void save()}>
            {saving && <Loader2 className="fcn-spin" aria-hidden="true" />} Save settings
          </button>
        </div>
      )}
    </div>
  );
}

function Toggle({ label, help, checked, disabled, onChange }: { label: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="fcx-toggle">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="fcx-toggle__track" aria-hidden="true" />
      <span>
        <strong>{label}</strong>
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
