/**
 * Admin Center → Portfolio Management. Uses the same records as the public
 * Portfolio pages; administrators can feature, moderate and configure public
 * discovery but never make a private portfolio or project public.
 */
import { useState } from "react";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useOutletContext, useSearchParams } from "react-router-dom";
import { BarChart3, Briefcase, ExternalLink, FileSearch, Flag, FolderKanban, Gauge, LayoutDashboard, Lock, Settings, Star, Tags } from "lucide-react";

import api from "../../../api/api";
import { errText } from "../../gifts-coins/gcApi";
import { Bars, ConfirmReason, Modal, Pager, State, Toggle, n, useLoad, when, type Lean } from "../gifts-coins/GcAdminParts";
import { DifficultyBadge, FIELD_ICONS, LEVELS, LEVEL_INFO } from "../../portfolio/discovery";
import "../gifts-coins/gca.scss";
import "../../portfolio/Portfolio.scss";

const A = "/admin/portfolio";
const get = async (u: string, params?: Lean) => (await api.get(`${A}${u}`, { params })).data;
const post = async (u: string, body: Lean = {}) => (await api.post(`${A}${u}`, body)).data;
const patch = async (u: string, body: Lean) => (await api.patch(`${A}${u}`, body)).data;

type Perms = { view: boolean; moderate: boolean; feature: boolean; settings: boolean };
const usePerms = () => useOutletContext<{ perms: Perms }>().perms;

const NAV: { to: string; label: string; icon: typeof Star; end?: boolean }[] = [
  { to: "", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "portfolios", label: "Published Portfolios", icon: Briefcase },
  { to: "projects", label: "Published Projects", icon: FolderKanban },
  { to: "featured", label: "Featured", icon: Star },
  { to: "reports", label: "Reported Content", icon: Flag },
  { to: "difficulty", label: "Difficulty Review", icon: Gauge },
  { to: "fields", label: "Professional Fields", icon: Tags },
  { to: "settings", label: "Homepage & Discovery", icon: Settings },
  { to: "analytics", label: "Analytics", icon: BarChart3 },
  { to: "audit", label: "Audit Logs", icon: FileSearch },
];

function Layout() {
  const me = useLoad<Perms>(() => get("/me"), []);
  if (me.loading || me.error) return <State loading={me.loading} error={me.error} onRetry={me.refetch} />;
  const perms = me.data ?? { view: false, moderate: false, feature: false, settings: false };
  if (!perms.view)
    return (
      <div className="gca">
        <div className="gca-state">
          <Lock size={24} aria-hidden="true" />
          <p>Portfolio Management needs the portfolio.view permission. Ask a Super Admin.</p>
        </div>
      </div>
    );
  return (
    <div className="gca">
      <header className="gca-banner">
        <Briefcase size={30} className="gca-gold" aria-hidden="true" />
        <div>
          <h1>Portfolio Management</h1>
          <p>Published portfolios and projects, featuring, reports, professional fields and the public Portfolio homepage.</p>
        </div>
      </header>
      <div className="gca-body">
        <nav className="gca-subnav" aria-label="Portfolio Management">
          {NAV.map((x) => (
            <NavLink key={x.to} to={x.to ? `${A}/${x.to}` : A} end={x.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
              <x.icon size={17} aria-hidden="true" /> {x.label}
            </NavLink>
          ))}
        </nav>
        <main className="gca-main">
          <Outlet context={{ perms }} />
        </main>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, link }: { label: string; value: string; sub?: string; link?: string }) {
  const body = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </>
  );
  return link ? (
    <Link to={link} className="gca-stat">
      {body}
    </Link>
  ) : (
    <div className="gca-stat">{body}</div>
  );
}

/* ================================================================ overview */

function Overview() {
  const q = useLoad<Lean>(() => get("/overview"), []);
  const d = q.data;
  return (
    <>
      <h2 className="gca-title">Overview</h2>
      <State loading={q.loading && !d} error={q.error} onRetry={q.refetch}>
        {d && (
          <>
            <div className="gca-toolbar">
              <span className={`gca-status${d.discoveryEnabled ? " is-on" : ""}`} role="status">
                {d.discoveryEnabled ? "Public discovery is on" : "Public discovery is off"}
                {d.requireProjectApproval && " · new projects are reviewed before listing"}
              </span>
            </div>
            <div className="gca-stats">
              <Stat label="Portfolios" value={n(d.portfolios.total)} sub={`${n(d.portfolios.published)} published`} />
              <Stat label="Public & discoverable" value={n(d.portfolios.discoverable)} sub={`${n(d.portfolios.public)} public`} link={`${A}/portfolios?state=discoverable`} />
              <Stat label="Projects" value={n(d.projects.total)} sub={`${n(d.projects.published)} published`} />
              <Stat label="Listed in discovery" value={n(d.projects.listed)} link={`${A}/projects?state=listed`} />
              <Stat label="Waiting for review" value={n(d.projects.pendingReview)} link={`${A}/projects?state=pending`} />
              <Stat label="Open reports" value={n(d.openReports)} link={`${A}/reports`} />
              <Stat label="Featured" value={`${n(d.projects.featured)} projects`} sub={`${n(d.portfolios.featured)} portfolios`} link={`${A}/featured`} />
              <Stat label="Suspended" value={`${n(d.projects.suspended)} projects`} sub={`${n(d.portfolios.suspended)} portfolios`} />
            </div>
            <div className="gca-grid2">
              <section className="gca-card">
                <h2>Listed projects by difficulty</h2>
                <ul className="gca-rows">
                  {LEVELS.map((l) => (
                    <li key={l}>
                      <DifficultyBadge level={l} />
                      <strong>{n(d.difficulty?.[l])}</strong>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="gca-card">
                <h2>Listed projects by field</h2>
                <ul className="gca-rows">
                  {Object.entries(d.fields ?? {}).length ? (
                    Object.entries(d.fields as Record<string, number>)
                      .sort((a, b) => b[1] - a[1])
                      .map(([k, v]) => (
                        <li key={k}>
                          <span className="gca-mono">{k}</span>
                          <strong>{n(v)}</strong>
                        </li>
                      ))
                  ) : (
                    <li className="gca-muted">No listed projects yet.</li>
                  )}
                </ul>
              </section>
            </div>
          </>
        )}
      </State>
    </>
  );
}

/* ================================================================ portfolios */

function PortfoliosPage({ featuredOnly = false }: { featuredOnly?: boolean }) {
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const state = featuredOnly ? "featured" : params.get("state") ?? "published";
  const page = Number(params.get("page")) || 1;
  const [search, setSearch] = useState(params.get("search") ?? "");
  const q = useLoad<Lean>(() => get("/portfolios", { state, page, search: params.get("search") || undefined }), [state, page, params.get("search")]);
  const [act, setAct] = useState<null | { kind: "suspend"; row: Lean }>(null);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      await q.refetch();
    } catch (e) {
      setError(errText(e));
    }
  };
  const rows: Lean[] = q.data?.items ?? [];
  return (
    <>
      <h2 className="gca-title">{featuredOnly ? "Featured Portfolios" : "Published Portfolios"}</h2>
      {!featuredOnly && (
        <div className="gca-toolbar">
          <select value={state} onChange={(e) => setParams({ state: e.target.value })} aria-label="Show">
            <option value="published">Published</option>
            <option value="discoverable">Public &amp; discoverable</option>
            <option value="featured">Featured</option>
            <option value="suspended">Suspended</option>
          </select>
          <form
            className="gca-search"
            onSubmit={(e) => {
              e.preventDefault();
              setParams({ state, ...(search.trim() ? { search: search.trim() } : {}) });
            }}
          >
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or address" aria-label="Search portfolios" />
          </form>
        </div>
      )}
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "No portfolios here."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Portfolio</th>
                <th>Status</th>
                <th className="gca-num">Projects</th>
                <th>Published</th>
                <th>
                  <span className="gca-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    <div className="gca-muted gca-small">fockis.com/portfolio/{r.username}</div>
                  </td>
                  <td>
                    <span className="gca-pill">{r.status === "published" ? r.visibility : "draft"}</span> {r.discoverable && <span className="gca-pill is-on">Discoverable</span>} {r.featured && <span className="gca-pill is-on">Featured</span>} {r.teen && <span className="gca-pill">Under 18</span>}
                    {r.suspended && <div className="gca-error gca-small">Suspended: {r.suspended.reason}</div>}
                  </td>
                  <td className="gca-num">{n(r.projects)}</td>
                  <td>{when(r.publishedAt)}</td>
                  <td className="gca-rowactions">
                    {r.status === "published" && r.visibility !== "private" && !r.suspended && (
                      <a href={`/portfolio/${r.username}`} target="_blank" rel="noopener noreferrer" className="gca-btn gca-btn--sm gca-btn--outline">
                        <ExternalLink size={14} aria-hidden="true" /> Open
                      </a>
                    )}
                    {perms.feature && (r.featured || r.discoverable) && (
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => void run(() => post(`/portfolios/${r.id}/feature`, { featured: !r.featured }))}>
                        {r.featured ? "Unfeature" : "Feature"}
                      </button>
                    )}
                    {perms.moderate &&
                      (r.suspended ? (
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => void run(() => post(`/portfolios/${r.id}/restore`))}>
                          Restore
                        </button>
                      ) : (
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--danger" onClick={() => setAct({ kind: "suspend", row: r })}>
                          Suspend
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={Math.max(1, Math.ceil(Number(q.data?.total ?? 0) / 25))} onPage={(p) => setParams({ state, page: String(p) })} />
      </State>
      {act && (
        <ConfirmReason
          title={`Suspend ${act.row.name}'s portfolio?`}
          text="The portfolio and its projects are hidden from visitors and discovery until restored. The owner is notified with your reason. Their own visibility settings are never changed."
          confirmLabel="Suspend"
          danger
          onClose={() => setAct(null)}
          onConfirm={async (reason) => {
            await post(`/portfolios/${act.row.id}/suspend`, { reason });
            setAct(null);
            await q.refetch();
          }}
        />
      )}
    </>
  );
}

/* ================================================================ projects */

function DifficultyFix({ row, onClose, onDone }: { row: Lean; onClose: () => void; onDone: () => void }) {
  const [level, setLevel] = useState(row.difficulty || "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={`Correct the difficulty of “${row.title}”`} onClose={onClose}>
      <p>The creator chose {row.difficulty ? LEVEL_INFO[row.difficulty as keyof typeof LEVEL_INFO]?.label : "no level"}. Change it only when it's clearly misleading. The owner is told what changed and why, and the change is recorded in the audit log.</p>
      <label className="gca-field">
        <span>New level</span>
        <select value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">Choose…</option>
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {LEVEL_INFO[l].label}
            </option>
          ))}
        </select>
      </label>
      <label className="gca-field">
        <span>Reason (the owner sees it)</span>
        <textarea value={reason} rows={3} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <p className="gca-error">{error}</p>}
      <div className="gca-actions">
        <button type="button" className="gca-btn gca-btn--outline" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="gca-btn gca-btn--primary"
          disabled={busy || !level || level === row.difficulty || reason.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await post(`/projects/${row.id}/difficulty`, { difficulty: level, reason });
              onDone();
            } catch (e) {
              setError(errText(e));
              setBusy(false);
            }
          }}
        >
          Change level
        </button>
      </div>
    </Modal>
  );
}

function ProjectsPage({ featuredOnly = false }: { featuredOnly?: boolean }) {
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const state = featuredOnly ? "featured" : params.get("state") ?? "";
  const difficulty = params.get("difficulty") ?? "";
  const page = Number(params.get("page")) || 1;
  const [search, setSearch] = useState(params.get("search") ?? "");
  const q = useLoad<Lean>(() => get("/projects", { state: state || undefined, difficulty: difficulty || undefined, page, search: params.get("search") || undefined }), [state, difficulty, page, params.get("search")]);
  const [suspend, setSuspend] = useState<Lean | null>(null);
  const [fix, setFix] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete("page");
    setParams(next);
  };
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      await q.refetch();
    } catch (e) {
      setError(errText(e));
    }
  };
  const rows: Lean[] = q.data?.items ?? [];
  return (
    <>
      <h2 className="gca-title">{featuredOnly ? "Featured Projects" : "Published Projects"}</h2>
      {!featuredOnly && (
        <div className="gca-toolbar">
          <select value={state} onChange={(e) => set("state", e.target.value)} aria-label="Show">
            <option value="">All published</option>
            <option value="listed">Listed in discovery</option>
            <option value="pending">Waiting for review</option>
            <option value="featured">Featured</option>
            <option value="suspended">Suspended</option>
          </select>
          <select value={difficulty} onChange={(e) => set("difficulty", e.target.value)} aria-label="Difficulty">
            <option value="">All levels</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {LEVEL_INFO[l].label}
              </option>
            ))}
            <option value="none">No level chosen</option>
          </select>
          <form
            className="gca-search"
            onSubmit={(e) => {
              e.preventDefault();
              set("search", search.trim());
            }}
          >
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Project title" aria-label="Search projects" />
          </form>
        </div>
      )}
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "No projects here."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Level</th>
                <th>Status</th>
                <th className="gca-num">Views</th>
                <th>
                  <span className="gca-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.title}</strong>
                    <div className="gca-muted gca-small">
                      {r.owner} · {r.fieldKey || "no field"} · {when(r.publishedAt)}
                    </div>
                  </td>
                  <td>{r.difficulty ? <DifficultyBadge level={r.difficulty} /> : <span className="gca-muted">None</span>}</td>
                  <td>
                    <span className="gca-pill">{r.visibility}</span> {r.listed && <span className="gca-pill is-on">Listed</span>} {r.pendingReview && <span className="gca-pill">Review</span>} {r.featured && <span className="gca-pill is-on">Featured</span>}
                    {r.suspended && <div className="gca-error gca-small">Suspended: {r.suspended.reason}</div>}
                  </td>
                  <td className="gca-num">{n(r.views)}</td>
                  <td className="gca-rowactions">
                    {r.listed && (
                      <a href={`/portfolio/${r.username}/projects/${r.slug}`} target="_blank" rel="noopener noreferrer" className="gca-btn gca-btn--sm gca-btn--outline">
                        <ExternalLink size={14} aria-hidden="true" /> Open
                      </a>
                    )}
                    {perms.moderate && r.pendingReview && (
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--primary" onClick={() => void run(() => post(`/projects/${r.id}/approve`))}>
                        Approve
                      </button>
                    )}
                    {perms.feature && (r.featured || r.listed) && (
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => void run(() => post(`/projects/${r.id}/feature`, { featured: !r.featured }))}>
                        {r.featured ? "Unfeature" : "Feature"}
                      </button>
                    )}
                    {perms.moderate && (
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => setFix(r)}>
                        Level…
                      </button>
                    )}
                    {perms.moderate &&
                      (r.suspended ? (
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => void run(() => post(`/projects/${r.id}/restore`))}>
                          Restore
                        </button>
                      ) : (
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--danger" onClick={() => setSuspend(r)}>
                          Suspend
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={Math.max(1, Math.ceil(Number(q.data?.total ?? 0) / 25))} onPage={(p) => set("page", String(p))} />
      </State>
      {suspend && (
        <ConfirmReason
          title={`Suspend “${suspend.title}”?`}
          text="The project is removed from the owner's public portfolio and from discovery until restored. The owner is notified with your reason."
          confirmLabel="Suspend"
          danger
          onClose={() => setSuspend(null)}
          onConfirm={async (reason) => {
            await post(`/projects/${suspend.id}/suspend`, { reason });
            setSuspend(null);
            await q.refetch();
          }}
        />
      )}
      {fix && (
        <DifficultyFix
          row={fix}
          onClose={() => setFix(null)}
          onDone={() => {
            setFix(null);
            void q.refetch();
          }}
        />
      )}
    </>
  );
}

function FeaturedPage() {
  return (
    <>
      <p className="gca-muted">Featured content appears first on the Portfolio homepage when its default sort is “Featured”, in the Featured filter and on field pages. Only public, discoverable content can be featured.</p>
      <ProjectsPage featuredOnly />
      <PortfoliosPage featuredOnly />
    </>
  );
}

/* ================================================================ reports */

const REASONS: Record<string, string> = {
  impersonation: "Impersonation",
  inappropriate: "Inappropriate content",
  copyright: "Copied work",
  private_information: "Private information",
  misleading_difficulty: "Misleading difficulty",
  spam: "Spam",
  other: "Other",
};

function ReportsPage({ difficultyOnly = false }: { difficultyOnly?: boolean }) {
  const perms = usePerms();
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(1);
  const q = useLoad<Lean>(() => get("/reports", { status, page, reason: difficultyOnly ? "misleading_difficulty" : undefined }), [status, page, difficultyOnly]);
  const [fix, setFix] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  const rows: Lean[] = q.data?.items ?? [];
  const resolve = async (id: string, s: string) => {
    const resolution = window.prompt(s === "reviewed" ? "What did you do? (recorded in the audit log)" : "Why dismiss it? (recorded in the audit log)") ?? "";
    setError("");
    try {
      await post(`/reports/${id}/resolve`, { status: s, resolution });
      await q.refetch();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <h2 className="gca-title">{difficultyOnly ? "Difficulty Review" : "Reported Content"}</h2>
      {difficultyOnly && <p className="gca-muted">Reports from visitors who think a project's level is misleading. Creators choose their own level; correct it only when it's clearly wrong (Published Projects → Level…, or below).</p>}
      <div className="gca-toolbar">
        <select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label="Status">
          <option value="open">Open</option>
          <option value="reviewed">Reviewed</option>
          <option value="dismissed">Dismissed</option>
        </select>
        {difficultyOnly && (
          <Link to={`${A}/projects?difficulty=none`} className="gca-btn gca-btn--outline gca-btn--sm">
            Projects without a level
          </Link>
        )}
      </div>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "No reports here."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Reported</th>
                <th>Reason</th>
                <th>Details</th>
                <th>Received</th>
                <th>
                  <span className="gca-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.project ? (
                      <>
                        <strong>{r.project.title}</strong> {r.project.difficulty && <DifficultyBadge level={r.project.difficulty} />}
                        <div className="gca-muted gca-small">Project in {r.portfolio?.username ?? "a deleted portfolio"}</div>
                      </>
                    ) : (
                      <strong>{r.portfolio ? `Portfolio ${r.portfolio.username}` : "Deleted portfolio"}</strong>
                    )}
                  </td>
                  <td>{REASONS[r.reason] ?? r.reason}</td>
                  <td className="gca-small">{r.details || <span className="gca-muted">—</span>}</td>
                  <td>{when(r.createdAt)}</td>
                  <td className="gca-rowactions">
                    {r.portfolio && (
                      <a href={r.project ? `/portfolio/${r.portfolio.username}/projects/${r.project.slug}` : `/portfolio/${r.portfolio.username}`} target="_blank" rel="noopener noreferrer" className="gca-btn gca-btn--sm gca-btn--outline">
                        <ExternalLink size={14} aria-hidden="true" /> Open
                      </a>
                    )}
                    {perms.moderate && r.project && r.reason === "misleading_difficulty" && (
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => setFix({ id: r.project.id, title: r.project.title, difficulty: r.project.difficulty })}>
                        Level…
                      </button>
                    )}
                    {perms.moderate && r.status === "open" && (
                      <>
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--primary" onClick={() => void resolve(r.id, "reviewed")}>
                          Mark reviewed
                        </button>
                        <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" onClick={() => void resolve(r.id, "dismissed")}>
                          Dismiss
                        </button>
                      </>
                    )}
                    {r.resolution && <div className="gca-muted gca-small">{r.resolution}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={Math.max(1, Math.ceil(Number(q.data?.total ?? 0) / 25))} onPage={setPage} />
      </State>
      {fix && (
        <DifficultyFix
          row={fix}
          onClose={() => setFix(null)}
          onDone={() => {
            setFix(null);
            void q.refetch();
          }}
        />
      )}
    </>
  );
}

/* ================================================================ fields */

function FieldsPage() {
  const perms = usePerms();
  const q = useLoad<Lean>(() => get("/fields"), []);
  const [error, setError] = useState("");
  const [add, setAdd] = useState({ key: "", name: "", icon: "grid" });
  const rows: Lean[] = q.data?.items ?? [];
  const icons: string[] = q.data?.icons ?? [];
  const upd = (key: string, body: Lean) => patch(`/fields/${encodeURIComponent(key)}`, body).then(q.setData, (e) => setError(errText(e)));
  return (
    <>
      <h2 className="gca-title">Professional Fields</h2>
      <p className="gca-muted">Fields shown on the Portfolio homepage and used by projects and portfolios. A field's identifier never changes; turn a field off instead of deleting it.</p>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Icon</th>
                <th>Name</th>
                <th>Identifier</th>
                <th className="gca-num">Order</th>
                <th className="gca-num">Projects</th>
                <th className="gca-num">Portfolios</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const Icon = FIELD_ICONS[f.icon];
                return (
                  <tr key={f.key}>
                    <td>
                      <span className="gca-giftcell">
                        {Icon && <Icon size={20} aria-hidden="true" />}
                        <select className="gca-input-sm" value={f.icon} disabled={!perms.settings} aria-label={`Icon of ${f.name}`} onChange={(e) => void upd(f.key, { icon: e.target.value })}>
                          {icons.map((i) => (
                            <option key={i} value={i}>
                              {i}
                            </option>
                          ))}
                        </select>
                      </span>
                    </td>
                    <td>
                      <input className="gca-input-sm" defaultValue={f.name} disabled={!perms.settings} maxLength={40} aria-label={`Name of ${f.key}`} onBlur={(e) => e.target.value.trim() !== f.name && void upd(f.key, { name: e.target.value })} />
                    </td>
                    <td className="gca-mono">{f.key}</td>
                    <td className="gca-num">
                      <input className="gca-input-num" type="number" min={0} max={999} defaultValue={f.order} disabled={!perms.settings} aria-label={`Order of ${f.name}`} onBlur={(e) => Number(e.target.value) !== f.order && void upd(f.key, { order: Number(e.target.value) })} />
                    </td>
                    <td className="gca-num">{n(f.projects)}</td>
                    <td className="gca-num">{n(f.portfolios)}</td>
                    <td>
                      <Toggle checked={f.active} disabled={!perms.settings} label={`${f.name} active`} onChange={(v) => void upd(f.key, { active: v })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {perms.settings && (
          <form
            className="gca-inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              post("/fields", add).then(
                (d) => {
                  q.setData(d);
                  setAdd({ key: "", name: "", icon: "grid" });
                },
                (err) => setError(errText(err)),
              );
            }}
          >
            <input className="gca-input-sm" placeholder="Name (e.g. Law)" value={add.name} maxLength={40} aria-label="New field name" onChange={(e) => setAdd({ ...add, name: e.target.value, key: add.key || "" })} />
            <input className="gca-input-sm" placeholder="identifier (e.g. law)" value={add.key} maxLength={40} aria-label="New field identifier" onChange={(e) => setAdd({ ...add, key: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
            <select className="gca-input-sm" value={add.icon} aria-label="New field icon" onChange={(e) => setAdd({ ...add, icon: e.target.value })}>
              {icons.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
            <button type="submit" className="gca-btn gca-btn--primary gca-btn--sm" disabled={add.name.trim().length < 2 || add.key.length < 2}>
              Add field
            </button>
          </form>
        )}
      </State>
    </>
  );
}

/* ================================================================ settings */

const SECTIONS: Record<string, string> = {
  fields: "Choose Your Professional Field",
  projects: "Explore Published Projects",
  portfolios: "Discover Public Portfolios",
  examples: "Featured Portfolio Examples",
  templates: "Available Templates",
};

function SettingsPage() {
  const perms = usePerms();
  const q = useLoad<Lean>(() => get("/settings"), []);
  const [d, setD] = useState<Lean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const s = d ?? q.data;
  const edit = (patchObj: Lean) => setD({ ...(s ?? {}), ...patchObj });
  const home = s?.home ?? { order: [], hidden: [] };
  const move = (k: string, dir: -1 | 1) => {
    const order = [...home.order];
    const i = order.indexOf(k);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    edit({ home: { ...home, order } });
  };
  const save = async () => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const r = await patch("/settings", { discoveryEnabled: s?.discoveryEnabled, home: s?.home, moderation: s?.moderation });
      q.setData(r);
      setD(null);
      setMsg("Saved. Public pages update within a minute.");
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const ro = !perms.settings;
  return (
    <>
      <h2 className="gca-title">Homepage &amp; Discovery</h2>
      {ro && <p className="gca-note">You can view these settings. Changing them needs portfolio.settings.manage.</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch}>
        {s && (
          <>
            <section className="gca-card">
              <h2>Homepage sections</h2>
              <p className="gca-muted gca-small">The hero always comes first. Real published content is shown above the Fockis examples by default.</p>
              <ul className="gca-rows">
                {home.order.map((k: string, i: number) => (
                  <li key={k}>
                    <span>
                      {i + 1}. {SECTIONS[k] ?? k}
                    </span>
                    <span className="gca-rowactions">
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" disabled={ro || i === 0} onClick={() => move(k, -1)} aria-label={`Move ${SECTIONS[k]} up`}>
                        ↑
                      </button>
                      <button type="button" className="gca-btn gca-btn--sm gca-btn--outline" disabled={ro || i === home.order.length - 1} onClick={() => move(k, 1)} aria-label={`Move ${SECTIONS[k]} down`}>
                        ↓
                      </button>
                      <Toggle checked={!home.hidden.includes(k)} disabled={ro} label={`Show ${SECTIONS[k]}`} onChange={(v) => edit({ home: { ...home, hidden: v ? home.hidden.filter((x: string) => x !== k) : [...home.hidden, k] } })} />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="gca-grid2">
                <label className="gca-field">
                  <span>Projects shown on the homepage</span>
                  <input type="number" min={3} max={24} value={home.projectsCount} disabled={ro} onChange={(e) => edit({ home: { ...home, projectsCount: Number(e.target.value) } })} />
                </label>
                <label className="gca-field">
                  <span>Portfolios shown on the homepage</span>
                  <input type="number" min={3} max={24} value={home.portfoliosCount} disabled={ro} onChange={(e) => edit({ home: { ...home, portfoliosCount: Number(e.target.value) } })} />
                </label>
                <label className="gca-field">
                  <span>Default sort</span>
                  <select value={home.defaultSort} disabled={ro} onChange={(e) => edit({ home: { ...home, defaultSort: e.target.value } })}>
                    <option value="recent">Most recent</option>
                    <option value="views">Most viewed</option>
                    <option value="featured">Featured first</option>
                  </select>
                </label>
              </div>
            </section>
            <section className="gca-card">
              <h2>Public discovery</h2>
              <ul className="gca-toggles">
                <li>
                  <Toggle checked={s.discoveryEnabled} disabled={ro} label="Public discovery" onChange={(v) => edit({ discoveryEnabled: v })} />
                  <div>
                    <strong>Public discovery</strong>
                    <span className="gca-muted gca-small">Off hides every project and portfolio from the homepage, Explore, field pages and search. Portfolio addresses keep working.</span>
                  </div>
                </li>
              </ul>
            </section>
            <section className="gca-card">
              <h2>Moderation</h2>
              <ul className="gca-toggles">
                <li>
                  <Toggle checked={s.moderation?.requireProjectApproval === true} disabled={ro} label="Review projects before listing" onChange={(v) => edit({ moderation: { ...(s.moderation ?? {}), requireProjectApproval: v } })} />
                  <div>
                    <strong>Review projects before they're listed</strong>
                    <span className="gca-muted gca-small">New public projects still appear on their owner's portfolio, but wait for approval (Published Projects → Waiting for review) before appearing in discovery. Projects already listed stay listed.</span>
                  </div>
                </li>
              </ul>
            </section>
            {error && <p className="gca-error">{error}</p>}
            {msg && <p className="gca-ok">{msg}</p>}
            {!ro && (
              <div className="gca-actions">
                <button type="button" className="gca-btn gca-btn--outline" disabled={!d || busy} onClick={() => setD(null)}>
                  Discard
                </button>
                <button type="button" className="gca-btn gca-btn--primary" disabled={!d || busy} onClick={() => void save()}>
                  Save settings
                </button>
              </div>
            )}
          </>
        )}
      </State>
    </>
  );
}

/* ================================================================ analytics & audit */

function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const q = useLoad<Lean>(() => get("/analytics", { days }), [days]);
  const d = q.data;
  return (
    <>
      <h2 className="gca-title">Analytics</h2>
      <div className="gca-toolbar">
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>
      <p className="gca-muted gca-small">Totals across all portfolios. The owner's own visits, known bots and repeated refreshes aren't counted.</p>
      <State loading={q.loading && !d} error={q.error} onRetry={q.refetch}>
        {d && (
          <>
            <div className="gca-stats gca-stats--sm">
              <Stat label="Portfolio views" value={n(d.totals.portfolioViews)} />
              <Stat label="Project views" value={n(d.totals.projectViews)} />
            </div>
            <section className="gca-card">
              <h2>Views per day</h2>
              <Bars rows={(d.days as Lean[]).map((r) => ({ key: r.day, value: r.portfolioViews + r.projectViews }))} label="Portfolio and project views per day" valueLabel="views" />
            </section>
            <section className="gca-card">
              <h2>Most viewed listed projects (all time)</h2>
              <ul className="gca-rows">
                {(d.topProjects as Lean[]).length ? (
                  (d.topProjects as Lean[]).map((r) => (
                    <li key={r.id}>
                      <a href={`/portfolio/${r.username}/projects/${r.slug}`} target="_blank" rel="noopener noreferrer">
                        {r.title}
                      </a>
                      <strong>{n(r.views)}</strong>
                    </li>
                  ))
                ) : (
                  <li className="gca-muted">No listed projects yet.</li>
                )}
              </ul>
            </section>
          </>
        )}
      </State>
    </>
  );
}

function AuditPage() {
  const [scope, setScope] = useState("admin");
  const [page, setPage] = useState(1);
  const q = useLoad<Lean>(() => get("/audit", { scope, page }), [scope, page]);
  const rows: Lean[] = q.data?.items ?? [];
  return (
    <>
      <h2 className="gca-title">Audit Logs</h2>
      <div className="gca-toolbar">
        <select value={scope} onChange={(e) => (setScope(e.target.value), setPage(1))} aria-label="Scope">
          <option value="admin">Administrator actions</option>
          <option value="all">All portfolio activity</option>
        </select>
      </div>
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "Nothing recorded yet."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>By</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.at)}</td>
                  <td className="gca-mono">{r.action}</td>
                  <td className="gca-mono gca-small">{r.userId}</td>
                  <td className="gca-mono gca-small">{r.targetId}</td>
                  <td className="gca-small">{r.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={rows.length === 50 ? page + 1 : page} onPage={setPage} />
      </State>
    </>
  );
}

export default function PortfolioAdminRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="portfolios" element={<PortfoliosPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="featured" element={<FeaturedPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="difficulty" element={<ReportsPage difficultyOnly />} />
        <Route path="fields" element={<FieldsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="*" element={<Navigate to={A} replace />} />
      </Route>
    </Routes>
  );
}
