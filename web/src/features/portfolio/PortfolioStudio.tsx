import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  Check,
  Copy,
  Download,
  Eye,
  FlaskConical,
  FolderKanban,
  GraduationCap,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  UserRound,
  FileText,
} from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader, { Initials } from "./PortfolioHeader";
import PortfolioView from "./PortfolioView";
import { DifficultyBadge } from "./discovery";
import { TemplateThumb } from "./PortfolioExplore";
import { useUsernameCheck } from "./PortfolioWizard";
import { bytes, errorCode, errorText, KIND_LABEL, portfolioApi, type Item, type ItemKind, type Lean, type MeResponse, type PFile, type PublicView, type Visibility } from "./portfolioApi";
import { Area, Confirm, FileUploader, LABEL, ScanTag, Select, StudioContext, Text, Toggle, useStudio } from "./studioShared";
import "./Portfolio.scss";

/* ================================================================ layout */

const NAV: { to: string; label: string; icon: typeof LayoutDashboard }[] = [
  { to: "", label: "Overview", icon: LayoutDashboard },
  { to: "projects", label: "Projects", icon: FolderKanban },
  { to: "labs", label: "Labs", icon: FlaskConical },
  { to: "certificates", label: "Certificates", icon: Award },
  { to: "education", label: "Education", icon: GraduationCap },
  { to: "experience", label: "Experience", icon: Briefcase },
  { to: "internships", label: "Internships", icon: Briefcase },
  { to: "skills", label: "Skills", icon: Sparkles },
  { to: "research", label: "Research", icon: BookOpen },
  { to: "resume", label: "Résumé", icon: FileText },
  { to: "media", label: "Media Library", icon: ImageIcon },
  { to: "customize", label: "Customize", icon: Palette },
  { to: "analytics", label: "Analytics", icon: BarChart3 },
  { to: "settings", label: "Settings", icon: Settings },
  { to: "preview", label: "Preview", icon: Eye },
];

/** /portfolio/studio — owner only; the API checks ownership on every call. */
export function StudioLayout() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setMe(await portfolioApi.me());
    } catch (e) {
      setError(errorText(e, "Portfolio Studio couldn't be loaded."));
    }
  }, []);
  useEffect(() => {
    if (getToken()) void refresh();
  }, [refresh]);

  if (!getToken()) return <Navigate to="/login?returnTo=%2Fportfolio%2Fstudio" replace />;
  if (error)
    return (
      <div className="pf-page">
        <PortfolioHeader />
        <p className="pf-error pf-main">{error}</p>
      </div>
    );
  if (!me) return <p className="pf-loading">Loading…</p>;
  if (!me.portfolio) return <Navigate to="/portfolio/create" replace />;
  const p = me.portfolio;

  return (
    <StudioContext.Provider value={{ me, p, setMe, refresh }}>
      <div className="pf-page">
        <PortfolioHeader hasPortfolio />
        <div className="pf-studio">
          <aside className="pf-studio__nav" aria-label="Portfolio Studio">
            <div className="pf-studio__who">
              <Initials name={p.profile.fullName} size={40} />
              <div>
                <strong>{p.profile.fullName}</strong>
                <span className="pf-muted">fockis.com/portfolio/{p.username}</span>
              </div>
            </div>
            <nav>
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to ? `/portfolio/studio/${n.to}` : "/portfolio/studio"} end={!n.to} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
                  <n.icon size={18} aria-hidden="true" /> {n.label}
                </NavLink>
              ))}
              <Link to="/messages">
                <MessageSquare size={18} aria-hidden="true" /> Messages
              </Link>
            </nav>
          </aside>
          <main className="pf-studio__main">
            <div className="pf-studio__status">
              <StatusChip />
              {p.hasUnpublishedChanges && p.status === "published" && <span className="pf-tag pf-tag--draft">Unpublished changes</span>}
              <span className="pf-grow" />
              <Link to={`/portfolio/${p.username}`} className="pf-btn pf-btn--outline pf-btn--sm">
                <Eye size={15} aria-hidden="true" /> View portfolio
              </Link>
              <button type="button" className="pf-btn pf-btn--primary pf-btn--sm" onClick={() => setPublishing(true)} disabled={Boolean(p.suspended)}>
                {p.status === "published" ? (p.hasUnpublishedChanges ? "Publish changes" : "Publish settings") : "Publish"}
              </button>
            </div>
            {p.suspended && <p className="pf-error">This portfolio is suspended and can't be published. Contact Fockis Support.</p>}
            <Outlet />
          </main>
        </div>
      </div>
      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}
    </StudioContext.Provider>
  );
}

function StatusChip() {
  const { p } = useStudio();
  const label = p.status !== "published" ? "Private draft" : p.visibility === "private" ? "Published · Private" : p.visibility === "unlisted" ? "Published · Unlisted" : "Published · Public";
  return <span className={`pf-status pf-status--${p.status === "published" && p.visibility !== "private" ? "live" : "draft"}`}>{label}</span>;
}

/** Publish / visibility with explicit confirmation. */
export function PublishDialog({ onClose }: { onClose: () => void }) {
  const { p, setMe } = useStudio();
  const [vis, setVis] = useState<Visibility>(p.visibility === "private" ? "public" : p.visibility);
  // First publish: public discovery is on by default (the owner sees and can change it here).
  const [disc, setDisc] = useState(p.status === "published" ? p.discoverable : !p.teen);
  const [index, setIndex] = useState(p.searchIndexing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      if (vis === "private") setMe(await portfolioApi.visibility({ visibility: "private" }));
      else setMe(await portfolioApi.publish({ confirm: true, visibility: vis, discoverable: vis === "public" && disc, searchIndexing: vis === "public" && index }));
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Confirm title={p.status === "published" ? "Publish your latest changes" : "Publish your portfolio"} confirmLabel={vis === "private" ? "Make private" : "Publish"} busy={busy} onClose={onClose} onConfirm={() => void go()}>
      <p>Visitors see the version you publish now. Later edits stay private until you publish again. Projects appear only if you published them.</p>
      <div className="pf-radio-list" role="radiogroup" aria-label="Visibility">
        <label>
          <input type="radio" name="pf-v" checked={vis === "public"} onChange={() => setVis("public")} />
          <span>
            <strong>Public</strong> — anyone with the address can view it.
          </span>
        </label>
        <label>
          <input type="radio" name="pf-v" checked={vis === "unlisted"} onChange={() => setVis("unlisted")} />
          <span>
            <strong>Unlisted</strong> — only people with the link. Not the same as private.
          </span>
        </label>
        {p.status === "published" && (
          <label>
            <input type="radio" name="pf-v" checked={vis === "private"} onChange={() => setVis("private")} />
            <span>
              <strong>Private</strong> — hide it from everyone now. Your content is kept.
            </span>
          </label>
        )}
      </div>
      {vis === "public" && (
        <>
          <Toggle
            label="Show in public discovery"
            checked={disc && !p.teen}
            disabled={p.teen}
            onChange={setDisc}
            hint={p.teen ? "Not available for members under 18." : "Your portfolio and its public projects appear on the Fockis Portfolio homepage, Explore, field pages and search."}
          />
          <Toggle label="Allow search engines" checked={index && !p.teen} disabled={p.teen} onChange={setIndex} hint={p.teen ? "Not available for members under 18." : "Google and others may show your portfolio in results."} />
        </>
      )}
      {error && <p className="pf-error">{error}</p>}
    </Confirm>
  );
}

/* ================================================================ overview */

export function StudioOverview() {
  const { p, refresh } = useStudio();
  const location = useLocation();
  const navigate = useNavigate();
  const [recent, setRecent] = useState<Item[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState<ItemKind | null>(null);
  const load = useCallback(() => {
    Promise.all([portfolioApi.items("project"), portfolioApi.items("lab")]).then(
      ([a, b]) => setRecent([...a, ...b].sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt))).slice(0, 4)),
      () => setRecent([]),
    );
  }, []);
  useEffect(load, [load]);
  const created = (location.state as { created?: boolean } | null)?.created;
  const used = p.storage.limit ? Math.min(100, Math.round((p.storage.used / p.storage.limit) * 100)) : 0;
  const url = `${window.location.origin}/portfolio/${p.username}`;

  return (
    <div className="pf-studio__page">
      <h1 className="pf-studio__title">Overview</h1>
      {created && <p className="pf-okbox">Your portfolio was created. It's private until you publish it.</p>}
      <div className="pf-statusbox">
        <div>
          <strong>{p.status === "published" ? (p.visibility === "private" ? "Published, but set to private" : `Published (${p.visibility})`) : "Private draft"}</strong>
          <span className="pf-muted">
            {p.publishedAt ? `Last published ${new Date(p.publishedAt).toLocaleString()}` : "Not published yet."} {p.lastSavedAt && `Last saved ${new Date(p.lastSavedAt).toLocaleString()}.`}
          </span>
        </div>
        <div className="pf-actions">
          <button
            type="button"
            className="pf-btn pf-btn--outline pf-btn--sm"
            onClick={() =>
              void navigator.clipboard?.writeText(url).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      </div>

      <div className="pf-tiles">
        <Tile n={p.stats.projects} label="Projects" />
        <Tile n={p.stats.labs} label="Labs" />
        <Tile n={p.stats.certificates} label="Certificates" />
        <Tile n={p.stats.skills} label="Skills" />
        <Tile n={p.stats.published} label="Published" />
        <Tile n={p.stats.drafts} label="Drafts" />
        <Tile n={p.stats.views} label="Portfolio views" />
      </div>
      <div className="pf-storage">
        <span>
          Storage: {bytes(p.storage.used)} of {bytes(p.storage.limit)}
        </span>
        <progress max={100} value={used} aria-label="Storage used" />
      </div>

      <section className="pf-panel">
        <div className="pf-panel__head">
          <h2>Recent projects and labs</h2>
          <Link to="/portfolio/studio/projects" className="pf-link">
            All projects
          </Link>
        </div>
        {!recent ? (
          <p className="pf-loading">Loading…</p>
        ) : !recent.length ? (
          <div className="pf-emptybox">
            <strong>No projects yet.</strong>
            <span className="pf-muted">Document your first project or lab — it stays private until you publish it.</span>
          </div>
        ) : (
          <ul className="pf-itemrows">
            {recent.map((it) => (
              <ItemRow key={it.id} it={it} onChanged={() => (load(), void refresh())} />
            ))}
          </ul>
        )}
      </section>

      <section className="pf-panel">
        <h2>Quick actions</h2>
        <div className="pf-quick">
          <button type="button" onClick={() => setCreating("project")}>
            <FolderKanban size={22} aria-hidden="true" /> New project
          </button>
          <button type="button" onClick={() => setCreating("lab")}>
            <FlaskConical size={22} aria-hidden="true" /> New lab
          </button>
          <button type="button" onClick={() => navigate("/portfolio/studio/certificates")}>
            <Award size={22} aria-hidden="true" /> Add certificate
          </button>
          <button type="button" onClick={() => navigate("/portfolio/studio/customize")}>
            <Palette size={22} aria-hidden="true" /> Customize
          </button>
          <button type="button" onClick={() => navigate("/portfolio/studio/preview")}>
            <Eye size={22} aria-hidden="true" /> Preview
          </button>
          <button type="button" onClick={() => navigate("/services/portfolio-career-development")}>
            <UserRound size={22} aria-hidden="true" /> Get assistance
          </button>
        </div>
      </section>
      {creating && <NewProjectDialog kind={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

function Tile({ n, label }: { n: number; label: string }) {
  return (
    <div className="pf-tile">
      <strong>{n}</strong>
      <span>{label}</span>
    </div>
  );
}

function NewProjectDialog({ kind, onClose }: { kind: ItemKind; onClose: () => void }) {
  const navigate = useNavigate();
  const { refresh } = useStudio();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    if (title.trim().length < 2) return setError("Give it a title.");
    setBusy(true);
    try {
      const it = await portfolioApi.createItem(kind, { data: { title } });
      void refresh();
      navigate(`/portfolio/studio/item/${it.id}`);
    } catch (e) {
      setError(errorCode(e) === "LIMIT" ? errorText(e) : errorText(e));
      setBusy(false);
    }
  };
  return (
    <Confirm title={kind === "lab" ? "New lab" : "New project"} confirmLabel="Create" busy={busy} onClose={onClose} onConfirm={() => void go()}>
      <Text label="Title" value={title} max={140} onChange={setTitle} placeholder={kind === "lab" ? "e.g. VLAN Configuration Lab" : "e.g. Home Network Monitoring"} />
      <p className="pf-muted">It's saved as a private draft.</p>
      {error && <p className="pf-error">{error}</p>}
    </Confirm>
  );
}

/** One project row with a more-actions menu. */
function ItemRow({ it, onChanged, grid }: { it: Item; onChanged: () => void; grid?: boolean }) {
  const navigate = useNavigate();
  const { p } = useStudio();
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<null | "delete" | "publish">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      setConfirm(null);
      onChanged();
    } catch (e) {
      if (errorCode(e) === "CONFIRM_REQUIRED") setConfirm("publish");
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const Tag = grid ? "div" : "li";
  return (
    <Tag className={grid ? "pf-itemcard" : "pf-itemrow"}>
      <button type="button" className="pf-itemrow__main" onClick={() => navigate(`/portfolio/studio/item/${it.id}`)}>
        <span className="pf-itemrow__icon" aria-hidden="true">
          {it.kind === "lab" ? <FlaskConical size={20} /> : <FolderKanban size={20} />}
        </span>
        <span className="pf-itemrow__text">
          <strong>{it.data.title}</strong>
          <span className="pf-muted">
            {KIND_LABEL[it.kind]} · {LABEL.status[it.status]} · updated {new Date(it.updatedAt).toLocaleDateString()}
          </span>
          {it.data.summary && grid && <span className="pf-itemrow__sum">{it.data.summary}</span>}
        </span>
      </button>
      <span className="pf-itemrow__tags">
        <DifficultyBadge level={it.data.difficulty} />
        {it.published && it.visibility !== "private" ? <span className="pf-tag pf-tag--ok">{it.visibility === "unlisted" ? "Published · Unlisted" : "Published"}</span> : <span className="pf-tag pf-tag--draft">{it.visibility === "private" ? "Hidden" : "Not published"}</span>}
        {it.listed && <span className="pf-tag">In discovery</span>}
      </span>
      <div className="pf-more" ref={box}>
        <button type="button" className="pf-icon-btn" aria-label={`More actions for ${it.data.title}`} aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <MoreHorizontal size={18} />
        </button>
        {menu && (
          <div className="pf-more__menu" role="menu">
            <button type="button" role="menuitem" onClick={() => navigate(`/portfolio/studio/item/${it.id}`)}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            <button type="button" role="menuitem" onClick={() => (setMenu(false), void act(() => portfolioApi.duplicate(it.id)))}>
              <Copy size={15} aria-hidden="true" /> Duplicate
            </button>
            {it.published ? (
              <button type="button" role="menuitem" onClick={() => (setMenu(false), void act(() => portfolioApi.unpublishItem(it.id)))}>
                <Eye size={15} aria-hidden="true" /> Unpublish
              </button>
            ) : (
              <button type="button" role="menuitem" disabled={it.status === "archived"} onClick={() => (setMenu(false), void act(() => portfolioApi.publishItem(it.id, false)))}>
                <Eye size={15} aria-hidden="true" /> Publish
              </button>
            )}
            <Link role="menuitem" to={`/portfolio/${p.username}/projects/${it.slug}`}>
              <Monitor size={15} aria-hidden="true" /> View page
            </Link>
            <button type="button" role="menuitem" className="is-danger" onClick={() => (setMenu(false), setConfirm("delete"))}>
              <Trash2 size={15} aria-hidden="true" /> Delete
            </button>
          </div>
        )}
      </div>
      {error && <span className="pf-error">{error}</span>}
      {busy && <Loader2 size={16} className="pf-spin" aria-label="Working" />}
      {confirm === "delete" && (
        <Confirm title="Delete this item?" confirmLabel="Delete" danger busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void act(() => portfolioApi.deleteItem(it.id))}>
          <p>“{it.data.title}” will be removed. Its files stay in your Media Library. This can't be undone.</p>
        </Confirm>
      )}
      {confirm === "publish" && (
        <Confirm title="Publish this project?" confirmLabel="Publish" busy={busy} onClose={() => setConfirm(null)} onConfirm={() => void act(() => portfolioApi.publishItem(it.id, true))}>
          <p>It will be visible on your portfolio right away.</p>
        </Confirm>
      )}
    </Tag>
  );
}

/* ================================================================ projects / labs */

function ProjectsSection({ kind }: { kind: "project" | "lab" }) {
  const { refresh } = useStudio();
  const [rows, setRows] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("order");
  const [grid, setGrid] = useState(false);
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => {
    portfolioApi.items(kind).then(setRows, (e) => setError(errorText(e)));
  }, [kind]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = (rows ?? []).filter((r) => (!status || (status === "published" ? r.published : r.status === status)) && (!s || `${r.data.title} ${r.data.summary} ${(r.data.tools ?? []).join(" ")}`.toLowerCase().includes(s)));
    if (sort === "title") out.sort((a, b) => String(a.data.title).localeCompare(String(b.data.title)));
    if (sort === "updated") out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return out;
  }, [rows, q, status, sort]);
  const move = async (id: string, dir: -1 | 1) => {
    if (!rows) return;
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      setRows(await portfolioApi.reorder(kind, ids));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="pf-studio__page">
      <div className="pf-panel__head">
        <h1 className="pf-studio__title">{kind === "lab" ? "Labs" : "Projects"}</h1>
        <button type="button" className="pf-btn pf-btn--primary" onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden="true" /> New {kind === "lab" ? "lab" : "project"}
        </button>
      </div>
      <div className="pf-toolbar">
        <label className="pf-search pf-search--sm">
          <Search size={16} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search" />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter">
          <option value="">All</option>
          <option value="published">Published</option>
          {Object.entries(LABEL.status).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="order">Your order</option>
          <option value="updated">Recently updated</option>
          <option value="title">Title</option>
        </select>
        <div className="pf-seg" role="radiogroup" aria-label="Layout">
          <button type="button" role="radio" aria-checked={!grid} aria-label="List" className={!grid ? "is-on" : undefined} onClick={() => setGrid(false)}>
            <List size={16} />
          </button>
          <button type="button" role="radio" aria-checked={grid} aria-label="Grid" className={grid ? "is-on" : undefined} onClick={() => setGrid(true)}>
            <LayoutGrid size={16} />
          </button>
        </div>
      </div>
      {error && <p className="pf-error">{error}</p>}
      {!rows && !error && <p className="pf-loading">Loading…</p>}
      {rows && !rows.length && (
        <div className="pf-emptybox">
          <strong>No {kind === "lab" ? "labs" : "projects"} yet.</strong>
          <span className="pf-muted">Start one — it stays private until you publish it.</span>
        </div>
      )}
      {rows && rows.length > 0 && !list.length && <p className="pf-muted">Nothing matches.</p>}
      {grid ? (
        <div className="pf-itemgrid">
          {list.map((it) => (
            <ItemRow key={it.id} it={it} grid onChanged={() => (load(), void refresh())} />
          ))}
        </div>
      ) : (
        <ul className="pf-itemrows">
          {list.map((it) => (
            <div key={it.id} className="pf-itemrows__wrap">
              <ItemRow it={it} onChanged={() => (load(), void refresh())} />
              {sort === "order" && !q && !status && (
                <span className="pf-order">
                  <button type="button" className="pf-icon-btn" aria-label="Move up" onClick={() => void move(it.id, -1)}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="pf-icon-btn" aria-label="Move down" onClick={() => void move(it.id, 1)}>
                    <ArrowDown size={15} />
                  </button>
                </span>
              )}
            </div>
          ))}
        </ul>
      )}
      {creating && <NewProjectDialog kind={kind} onClose={() => setCreating(false)} />}
    </div>
  );
}

/* ================================================================ simple entries */

type FieldDef = { k: string; label: string; type?: "text" | "month" | "area" | "select" | "bool" | "url" | "file"; options?: Record<string, string>; max?: number; required?: boolean };

const SCHEMAS: Record<string, { kind: ItemKind; title: string; single: string; fields: FieldDef[]; head: (d: Lean) => string; sub: (d: Lean) => string; filter?: (d: Lean) => boolean; defaults?: Lean }> = {
  certificates: {
    kind: "certificate",
    title: "Certificates",
    single: "certificate",
    head: (d) => d.title,
    sub: (d) => [d.issuer, d.issueDate].filter(Boolean).join(" · "),
    fields: [
      { k: "title", label: "Title", required: true, max: 140 },
      { k: "issuer", label: "Issuer", max: 120 },
      { k: "issueDate", label: "Issue date", type: "month" },
      { k: "expirationDate", label: "Expiration date", type: "month" },
      { k: "credentialId", label: "Credential ID", max: 80 },
      { k: "verificationUrl", label: "Issuer verification link", type: "url" },
      { k: "skills", label: "Skills (comma separated)", max: 600 },
      { k: "description", label: "Description", type: "area", max: 2000 },
      { k: "fileId", label: "Certificate file", type: "file" },
    ],
  },
  education: {
    kind: "education",
    title: "Education",
    single: "education",
    head: (d) => d.school,
    sub: (d) => [d.degree, d.program].filter(Boolean).join(", "),
    fields: [
      { k: "school", label: "School or university", required: true, max: 140 },
      { k: "degree", label: "Degree", max: 120 },
      { k: "program", label: "Program", max: 120 },
      { k: "fieldOfStudy", label: "Field of study", max: 120 },
      { k: "level", label: "Level", type: "select", options: LABEL.eduLevel },
      { k: "status", label: "Status", type: "select", options: LABEL.eduStatus },
      { k: "startDate", label: "Start", type: "month" },
      { k: "expectedGraduation", label: "Expected graduation", type: "month" },
      { k: "graduationDate", label: "Graduated", type: "month" },
      { k: "description", label: "Description", type: "area", max: 4000 },
      { k: "achievements", label: "Achievements", type: "area", max: 4000 },
    ],
  },
  experience: {
    kind: "experience",
    title: "Experience",
    single: "experience",
    head: (d) => `${d.position} · ${d.organization}`,
    sub: (d) => [LABEL.expType[d.type], d.startDate, d.current ? "Present" : d.endDate].filter(Boolean).join(" · "),
    filter: (d) => d.type !== "internship",
    defaults: { type: "employment" },
    fields: [
      { k: "position", label: "Position", required: true, max: 140 },
      { k: "organization", label: "Organization", required: true, max: 140 },
      { k: "type", label: "Type", type: "select", options: LABEL.expType },
      { k: "location", label: "Location", max: 120 },
      { k: "startDate", label: "Start", type: "month" },
      { k: "endDate", label: "End", type: "month" },
      { k: "current", label: "I currently work here", type: "bool" },
      { k: "description", label: "Description", type: "area", max: 4000 },
      { k: "responsibilities", label: "Responsibilities", type: "area", max: 6000 },
      { k: "achievements", label: "Achievements", type: "area", max: 4000 },
      { k: "skills", label: "Skills (comma separated)", max: 800 },
    ],
  },
  research: {
    kind: "research",
    title: "Research",
    single: "research entry",
    head: (d) => d.title,
    sub: (d) => [d.venue, d.date].filter(Boolean).join(" · "),
    fields: [
      { k: "title", label: "Title", required: true, max: 200 },
      { k: "type", label: "Type (paper, poster, thesis…)", max: 60 },
      { k: "venue", label: "Published in", max: 140 },
      { k: "date", label: "Date", type: "month" },
      { k: "authors", label: "Authors", max: 400 },
      { k: "url", label: "Link", type: "url" },
      { k: "abstract", label: "Abstract", type: "area", max: 6000 },
    ],
  },
};
SCHEMAS.internships = { ...SCHEMAS.experience, title: "Internships", single: "internship", filter: (d) => d.type === "internship", defaults: { type: "internship" } };

function EntryForm({ schema, initial, onClose, onSaved }: { schema: (typeof SCHEMAS)[string]; initial: Item | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Lean>(() => {
    const base: Lean = { ...(schema.defaults ?? {}), ...(initial?.data ?? {}) };
    for (const f of schema.fields) if (Array.isArray(base[f.k])) base[f.k] = base[f.k].join(", ");
    return base;
  });
  const [visible, setVisible] = useState(initial ? initial.visibility === "public" : true);
  const [files, setFiles] = useState<PFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hasFile = schema.fields.some((f) => f.type === "file");
  useEffect(() => {
    if (hasFile) portfolioApi.files({ category: "certificate" }).then(setFiles, () => setFiles([]));
  }, [hasFile]);
  const set = (k: string) => (v: unknown) => setD((x) => ({ ...x, [k]: v }));
  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    const missing = schema.fields.find((f) => f.required && String(d[f.k] ?? "").trim().length < 2);
    if (missing) return setError(`Enter the ${missing.label.toLowerCase()}.`);
    setBusy(true);
    setError("");
    try {
      const body = { data: d, visibility: visible ? "public" : "private" };
      if (initial) await portfolioApi.updateItem(initial.id, body);
      else await portfolioApi.createItem(schema.kind, body);
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div className="pf-modal" role="dialog" aria-modal="true" aria-labelledby="pf-entry-t" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="pf-modal__box pf-modal__box--wide" onSubmit={(e) => void save(e)}>
        <h2 id="pf-entry-t">
          {initial ? "Edit" : "Add"} {schema.single}
        </h2>
        <div className="pf-form2">
          {schema.fields.map((f) =>
            f.type === "area" ? (
              <div key={f.k} className="pf-span2">
                <Area label={f.label} value={d[f.k]} max={f.max} rows={3} onChange={set(f.k)} />
              </div>
            ) : f.type === "select" ? (
              <Select key={f.k} label={f.label} value={d[f.k] ?? ""} options={f.options ?? {}} onChange={set(f.k)} blank={f.k === "level" ? "—" : undefined} />
            ) : f.type === "bool" ? (
              <div key={f.k} className="pf-span2">
                <Toggle label={f.label} checked={d[f.k] === true} onChange={set(f.k)} />
              </div>
            ) : f.type === "file" ? (
              <div key={f.k} className="pf-span2">
                <label className="pf-field-row">
                  <span>{f.label}</span>
                  <select value={d[f.k] ?? ""} onChange={(e) => set(f.k)(e.target.value)}>
                    <option value="">None</option>
                    {files.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
                <FileUploader
                  meta={{ category: "certificate", visibility: "public" }}
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  label="Upload certificate"
                  multiple={false}
                  onUploaded={(x) => {
                    setFiles((fs) => [x, ...fs]);
                    set(f.k)(x.id);
                  }}
                />
                <small className="pf-muted">Certificates you upload are shown as “Added by owner”, never as verified. PDFs stay visible only to you until Fockis's security check is available.</small>
              </div>
            ) : (
              <Text key={f.k} label={`${f.label}${f.required ? " *" : ""}`} type={f.type === "month" ? "month" : f.type === "url" ? "url" : "text"} value={f.type === "month" ? String(d[f.k] ?? "").slice(0, 7) : d[f.k]} max={f.max ?? 500} onChange={set(f.k)} />
            ),
          )}
        </div>
        <Toggle label="Show on my portfolio" checked={visible} onChange={setVisible} />
        {error && <p className="pf-error">{error}</p>}
        <div className="pf-actions">
          <button type="button" className="pf-btn pf-btn--outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="pf-btn pf-btn--primary" disabled={busy}>
            {busy && <Loader2 size={16} className="pf-spin" aria-hidden="true" />} Save
          </button>
        </div>
      </form>
    </div>
  );
}

function EntriesSection({ section }: { section: string }) {
  const schema = SCHEMAS[section];
  const { refresh } = useStudio();
  const [rows, setRows] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Item | null | "new">(null);
  const [del, setDel] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    portfolioApi.items(schema.kind).then(setRows, (e) => setError(errorText(e)));
  }, [schema.kind]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  const list = (rows ?? []).filter((r) => !schema.filter || schema.filter(r.data));
  const move = async (id: string, dir: -1 | 1) => {
    if (!rows) return;
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(id);
    // Move within the visible (filtered) order by swapping with the nearest visible neighbour.
    const visible = list.map((r) => r.id);
    const vi = visible.indexOf(id);
    const other = visible[vi + dir];
    if (!other) return;
    const j = ids.indexOf(other);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      setRows(await portfolioApi.reorder(schema.kind, ids));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="pf-studio__page">
      <div className="pf-panel__head">
        <h1 className="pf-studio__title">{schema.title}</h1>
        <button type="button" className="pf-btn pf-btn--primary" onClick={() => setEdit("new")}>
          <Plus size={16} aria-hidden="true" /> Add {schema.single}
        </button>
      </div>
      {error && <p className="pf-error">{error}</p>}
      {!rows && !error && <p className="pf-loading">Loading…</p>}
      {rows && !list.length && (
        <div className="pf-emptybox">
          <strong>Nothing added yet.</strong>
        </div>
      )}
      <ul className="pf-entryrows">
        {list.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{schema.head(r.data)}</strong>
              <span className="pf-muted">{schema.sub(r.data)}</span>
            </div>
            {r.visibility === "private" && <span className="pf-tag pf-tag--draft">Hidden</span>}
            <span className="pf-order">
              <button type="button" className="pf-icon-btn" aria-label="Move up" onClick={() => void move(r.id, -1)}>
                <ArrowUp size={15} />
              </button>
              <button type="button" className="pf-icon-btn" aria-label="Move down" onClick={() => void move(r.id, 1)}>
                <ArrowDown size={15} />
              </button>
              <button type="button" className="pf-icon-btn" aria-label={`Edit ${schema.head(r.data)}`} onClick={() => setEdit(r)}>
                <Pencil size={15} />
              </button>
              <button type="button" className="pf-icon-btn" aria-label={`Delete ${schema.head(r.data)}`} onClick={() => setDel(r)}>
                <Trash2 size={15} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {edit && (
        <EntryForm
          schema={schema}
          initial={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
            void refresh();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete this entry?"
          confirmLabel="Delete"
          danger
          busy={busy}
          onClose={() => setDel(null)}
          onConfirm={() => {
            setBusy(true);
            portfolioApi
              .deleteItem(del.id)
              .then(
                () => {
                  setDel(null);
                  load();
                  void refresh();
                },
                (e) => setError(errorText(e)),
              )
              .finally(() => setBusy(false));
          }}
        >
          <p>“{schema.head(del.data)}” will be removed. This can't be undone.</p>
        </Confirm>
      )}
    </div>
  );
}

function SkillsSection() {
  const { refresh } = useStudio();
  const [rows, setRows] = useState<Item[] | null>(null);
  const [name, setName] = useState("");
  const [group, setGroup] = useState("technical");
  const [level, setLevel] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => portfolioApi.items("skill").then(setRows, (e) => setError(errorText(e))), []);
  useEffect(() => {
    void load();
  }, [load]);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError("");
    try {
      await portfolioApi.createItem("skill", { data: { name, group, level } });
      setName("");
      void load();
      void refresh();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const groups = new Map<string, Item[]>();
  for (const r of rows ?? []) groups.set(r.data.group, [...(groups.get(r.data.group) ?? []), r]);
  return (
    <div className="pf-studio__page">
      <h1 className="pf-studio__title">Skills</h1>
      <form className="pf-skilladd" onSubmit={(e) => void add(e)}>
        <Text label="Skill" value={name} max={60} onChange={setName} placeholder="e.g. OSPF" />
        <Select label="Group" value={group} options={LABEL.skillGroup} onChange={setGroup} />
        <Select label="Level" value={level} options={LABEL.difficulty} onChange={setLevel} blank="—" />
        <button type="submit" className="pf-btn pf-btn--primary" disabled={!name.trim()}>
          <Plus size={16} aria-hidden="true" /> Add
        </button>
      </form>
      {error && <p className="pf-error">{error}</p>}
      {!rows && <p className="pf-loading">Loading…</p>}
      {rows && !rows.length && <p className="pf-muted">No skills yet.</p>}
      {[...groups.entries()].map(([g, list]) => (
        <section key={g} className="pf-panel">
          <h2>{LABEL.skillGroup[g] ?? g}</h2>
          <div className="pf-chips">
            {list.map((s) => (
              <span key={s.id} className="pf-chip pf-chip--static">
                {s.data.name}
                {s.data.level && <small className="pf-muted"> · {LABEL.difficulty[s.data.level]}</small>}
                <button
                  type="button"
                  className="pf-chip__x"
                  aria-label={`Remove ${s.data.name}`}
                  onClick={() =>
                    portfolioApi.deleteItem(s.id).then(
                      () => (void load(), void refresh()),
                      (e) => setError(errorText(e)),
                    )
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ================================================================ résumé / media */

function ResumeSection() {
  const { p, setMe } = useStudio();
  const [mode, setMode] = useState(p.resume.mode);
  const [fileId, setFileId] = useState(p.resume.fileId ?? "");
  const [vis, setVis] = useState(p.resume.visibility);
  const [files, setFiles] = useState<PFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    portfolioApi.files({ category: "resume" }).then(setFiles, () => setFiles([]));
  }, []);
  const save = async () => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      setMe(await portfolioApi.update({ resume: { mode, fileId: mode === "file" ? fileId : null, visibility: vis } }));
      setMsg("Saved. Publish your portfolio to update the public page.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pf-studio__page">
      <h1 className="pf-studio__title">Résumé</h1>
      <section className="pf-panel">
        <div className="pf-radio-list" role="radiogroup" aria-label="Résumé">
          <label>
            <input type="radio" name="pf-r" checked={mode === "none"} onChange={() => setMode("none")} />
            <span>
              <strong>No résumé</strong>
            </span>
          </label>
          <label>
            <input type="radio" name="pf-r" checked={mode === "generated"} onChange={() => setMode("generated")} />
            <span>
              <strong>Generated from my portfolio</strong> — a printable page built from your published experience, education, projects, certificates and skills.
            </span>
          </label>
          <label>
            <input type="radio" name="pf-r" checked={mode === "file"} onChange={() => setMode("file")} />
            <span>
              <strong>Upload a file</strong> — visitors can open it once Fockis's security check is available (images are shown right away).
            </span>
          </label>
        </div>
        {mode === "file" && (
          <>
            <label className="pf-field-row">
              <span>Résumé file</span>
              <select value={fileId} onChange={(e) => setFileId(e.target.value)}>
                <option value="">Choose…</option>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <FileUploader
              meta={{ category: "resume", visibility: "public" }}
              accept=".pdf,.docx,.png,.jpg,.jpeg,.webp"
              label="Upload résumé"
              multiple={false}
              onUploaded={(f) => {
                setFiles((fs) => [f, ...fs]);
                setFileId(f.id);
              }}
            />
          </>
        )}
        {mode !== "none" && <Toggle label="Show on my public portfolio" checked={vis === "public"} onChange={(v) => setVis(v ? "public" : "private")} />}
        {error && <p className="pf-error">{error}</p>}
        {msg && <p className="pf-ok">{msg}</p>}
        <div className="pf-actions pf-actions--start">
          <button type="button" className="pf-btn pf-btn--primary" onClick={() => void save()} disabled={busy || (mode === "file" && !fileId)}>
            {busy && <Loader2 size={16} className="pf-spin" aria-hidden="true" />} Save
          </button>
        </div>
      </section>
    </div>
  );
}

function MediaSection() {
  const { p, refresh } = useStudio();
  const [files, setFiles] = useState<PFile[] | null>(null);
  const [cat, setCat] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => portfolioApi.files(cat ? { category: cat } : {}).then(setFiles, (e) => setError(errorText(e))), [cat]);
  useEffect(() => {
    void load();
  }, [load]);
  const upd = async (f: PFile, patch: Lean) => {
    try {
      const nf = await portfolioApi.updateFile(f.id, patch);
      setFiles((fs) => (fs ?? []).map((x) => (x.id === f.id ? nf : x)));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const del = async (f: PFile) => {
    if (!window.confirm(`Delete ${f.name}? It will be removed from every project. This can't be undone.`)) return;
    try {
      await portfolioApi.deleteFile(f.id);
      void load();
      void refresh();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const open = async (f: PFile) => {
    try {
      window.open((await portfolioApi.fileUrl(f.id)).url, "_blank", "noopener");
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="pf-studio__page">
      <div className="pf-panel__head">
        <h1 className="pf-studio__title">Media Library</h1>
        <FileUploader meta={{ visibility: "public", category: cat || "documentation" }} onUploaded={() => (void load(), void refresh())} />
      </div>
      <p className="pf-muted">
        {bytes(p.storage.used)} of {bytes(p.storage.limit)} used. Images are re-encoded by Fockis (location and camera details are removed) and can be shown publicly. Other files stay visible only to you until Fockis's security check is available.
      </p>
      <div className="pf-toolbar">
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {Object.entries(LABEL.fileCategory).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="pf-error">{error}</p>}
      {!files && <p className="pf-loading">Loading…</p>}
      {files && !files.length && <p className="pf-muted">No files.</p>}
      <div className="pf-tablewrap">
        <table className="pf-table pf-table--files">
          {files && files.length > 0 && (
            <thead>
              <tr>
                <th>File</th>
                <th>Category</th>
                <th>Status</th>
                <th>Public</th>
                <th>Download</th>
                <th>
                  <span className="pf-sr">Actions</span>
                </th>
              </tr>
            </thead>
          )}
          <tbody>
            {(files ?? []).map((f) => (
              <tr key={f.id}>
                <td>
                  <button type="button" className="pf-link" onClick={() => void open(f)}>
                    {f.name}
                  </button>
                  <small className="pf-muted"> {bytes(f.size)}</small>
                </td>
                <td>
                  <select value={f.category} onChange={(e) => void upd(f, { category: e.target.value })} aria-label={`Category for ${f.name}`}>
                    {Object.entries(LABEL.fileCategory).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <ScanTag f={f} />
                </td>
                <td>
                  <input type="checkbox" checked={f.visibility === "public"} onChange={(e) => void upd(f, { visibility: e.target.checked ? "public" : "private" })} aria-label={`Public: ${f.name}`} />
                </td>
                <td>
                  <input type="checkbox" checked={f.allowDownload} onChange={(e) => void upd(f, { allowDownload: e.target.checked })} aria-label={`Allow download: ${f.name}`} />
                </td>
                <td>
                  <button type="button" className="pf-icon-btn" aria-label={`Delete ${f.name}`} onClick={() => void del(f)}>
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ================================================================ customize */

function PreviewFrame({ reloadKey }: { reloadKey: number }) {
  const { p } = useStudio();
  const [size, setSize] = useState<"desktop" | "tablet" | "phone">("desktop");
  const [view, setView] = useState<PublicView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    portfolioApi.preview().then(
      (r) => setView(r.view),
      (e) => setError(errorText(e)),
    );
  }, [reloadKey]);
  return (
    <div className="pf-previewbox">
      <div className="pf-seg" role="radiogroup" aria-label="Preview size">
        {(
          [
            ["desktop", Monitor, "Desktop"],
            ["tablet", Tablet, "Tablet"],
            ["phone", Smartphone, "Phone"],
          ] as const
        ).map(([k, Icon, label]) => (
          <button key={k} type="button" role="radio" aria-checked={size === k} className={size === k ? "is-on" : undefined} onClick={() => setSize(k)}>
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <p className="pf-muted">Preview includes drafts (marked “Not public”). Visitors only see what you publish.</p>
      {error && <p className="pf-error">{error}</p>}
      <div className={`pf-frame pf-frame--${size}`}>{view ? <PortfolioView view={view} username={p.username} mode="preview" owner basePath={`/portfolio/${p.username}`} /> : !error && <p className="pf-loading">Loading…</p>}</div>
    </div>
  );
}

function CustomizeSection() {
  const { p, setMe } = useStudio();
  const [profile, setProfile] = useState<Lean>(() => ({ ...p.profile, links: p.profile.links ?? [] }));
  const [cz, setCz] = useState(p.customize);
  const [contact, setContact] = useState(p.contact);
  const [templateKey, setTemplateKey] = useState(p.templateKey);
  const [username, setUsername] = useState(p.username);
  const [templates, setTemplates] = useState<Lean[]>([]);
  const [projects, setProjects] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const check = useUsernameCheck(username === p.username ? "" : username);
  useEffect(() => {
    portfolioApi.catalog().then((c) => setTemplates(c.templates), () => setTemplates([]));
    Promise.all([portfolioApi.items("project"), portfolioApi.items("lab")]).then(([a, b]) => setProjects([...a, ...b]), () => setProjects([]));
  }, []);
  const set = (k: string) => (v: unknown) => setProfile((x) => ({ ...x, [k]: v }));
  const order = cz.sectionOrder;
  const hidden = new Set(cz.hiddenSections);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setCz({ ...cz, sectionOrder: next });
  };
  const save = async () => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const body: Lean = { profile, customize: cz, contact, templateKey };
      if (username !== p.username) body.username = username;
      setMe(await portfolioApi.update(body));
      setMsg(p.status === "published" ? "Saved. Publish to update what visitors see." : "Saved.");
      setReload((n) => n + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const photo = async (f: PFile) => {
    try {
      setMe(await portfolioApi.update({ photoFileId: f.id }));
      setReload((n) => n + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="pf-studio__page">
      <div className="pf-panel__head">
        <h1 className="pf-studio__title">Customize</h1>
        <button type="button" className="pf-btn pf-btn--primary" onClick={() => void save()} disabled={busy || (username !== p.username && check.available !== true)}>
          {busy && <Loader2 size={16} className="pf-spin" aria-hidden="true" />} Save changes
        </button>
      </div>
      {error && <p className="pf-error">{error}</p>}
      {msg && <p className="pf-ok">{msg}</p>}
      <div className="pf-customize">
        <div>
          <section className="pf-panel">
            <h2>Profile</h2>
            <div className="pf-form2">
              <Text label="Full name" value={profile.fullName} max={100} onChange={set("fullName")} />
              <Text label="Professional title" value={profile.title} max={120} onChange={set("title")} />
              <Text label="School" value={profile.school} max={140} onChange={set("school")} />
              <Text label="Program" value={profile.program} max={120} onChange={set("program")} />
              <Text label="Expected graduation" type="month" value={String(profile.expectedGraduation ?? "").slice(0, 7)} onChange={set("expectedGraduation")} />
              <Text label="Country" value={profile.country} max={60} onChange={set("country")} />
              <Text label="City" value={profile.city} max={80} onChange={set("city")} />
            </div>
            <Area label="Short bio" value={profile.bio} max={1200} rows={3} onChange={set("bio")} />
            <Area label="About me" value={profile.about} max={6000} rows={5} onChange={set("about")} />
            <h3>Photo</h3>
            <div className="pf-actions pf-actions--start">
              <FileUploader meta={{ category: "profile_photo", visibility: "public" }} accept=".png,.jpg,.jpeg,.webp" label="Upload photo" multiple={false} onUploaded={(f) => void photo(f)} />
              {p.photoFileId && (
                <button type="button" className="pf-btn pf-btn--outline" onClick={() => portfolioApi.update({ photoFileId: null }).then((m) => (setMe(m), setReload((n) => n + 1)), (e) => setError(errorText(e)))}>
                  Remove photo
                </button>
              )}
            </div>
            <h3>Professional links</h3>
            {(profile.links as Lean[]).map((l, i) => (
              <div key={i} className="pf-linkrow">
                <input aria-label="Link label" placeholder="LinkedIn" value={l.label} maxLength={60} onChange={(e) => set("links")(profile.links.map((x: Lean, j: number) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input aria-label="Link address" placeholder="https://" value={l.url} maxLength={500} onChange={(e) => set("links")(profile.links.map((x: Lean, j: number) => (j === i ? { ...x, url: e.target.value } : x)))} />
                <button type="button" className="pf-icon-btn" aria-label="Remove link" onClick={() => set("links")(profile.links.filter((_: Lean, j: number) => j !== i))}>
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            <button type="button" className="pf-btn pf-btn--outline pf-btn--sm" disabled={profile.links.length >= 10} onClick={() => set("links")([...profile.links, { label: "", url: "" }])}>
              <Plus size={15} aria-hidden="true" /> Add link
            </button>
          </section>

          <section className="pf-panel">
            <h2>Address</h2>
            <label className="pf-field-row">
              <span>Portfolio address</span>
              <span className="pf-addr">
                <span>fockis.com/portfolio/</span>
                <input value={username} maxLength={30} spellCheck={false} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
              </span>
              {username !== p.username && <span className={check.available ? "pf-ok" : "pf-muted"}>{check.checking ? "Checking…" : check.available ? "Available — the old address will stop working." : (check.reason ?? "")}</span>}
            </label>
          </section>

          <section className="pf-panel">
            <h2>Template and style</h2>
            <div className="pf-tplgrid pf-tplgrid--sm" role="radiogroup" aria-label="Template">
              {templates.map((t) => (
                <button key={t.key} type="button" role="radio" aria-checked={templateKey === t.key} className={`pf-tplcard${templateKey === t.key ? " is-on" : ""}`} onClick={() => setTemplateKey(t.key)}>
                  <TemplateThumb accent={t.accent} />
                  <strong>{t.name}</strong>
                </button>
              ))}
            </div>
            <div className="pf-form2">
              <Select label="Accent colour" value={cz.accent} options={{ navy: "Navy", slate: "Slate", forest: "Forest", burgundy: "Burgundy" }} onChange={(v) => setCz({ ...cz, accent: v })} />
              <Select label="Font" value={cz.font} options={{ modern: "Modern", classic: "Classic" }} onChange={(v) => setCz({ ...cz, font: v })} />
            </div>
            <Toggle label="Show stats row" checked={cz.showStats} onChange={(v) => setCz({ ...cz, showStats: v })} />
            <Text label="Footer text" value={cz.footerText} max={200} onChange={(v) => setCz({ ...cz, footerText: v })} />
          </section>

          <section className="pf-panel">
            <h2>Sections</h2>
            <ul className="pf-sections">
              {order.map((s, i) => (
                <li key={s}>
                  <span>{LABEL.section[s] ?? s}</span>
                  <Toggle label="Show" checked={!hidden.has(s)} onChange={(v) => setCz({ ...cz, hiddenSections: v ? cz.hiddenSections.filter((x) => x !== s) : [...cz.hiddenSections, s] })} />
                  <button type="button" className="pf-icon-btn" aria-label={`Move ${LABEL.section[s]} up`} onClick={() => move(i, -1)} disabled={i === 0}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="pf-icon-btn" aria-label={`Move ${LABEL.section[s]} down`} onClick={() => move(i, 1)} disabled={i === order.length - 1}>
                    <ArrowDown size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="pf-panel">
            <h2>Featured projects</h2>
            <p className="pf-muted">Choose up to 6. Only published projects appear to visitors.</p>
            <div className="pf-chips">
              {projects.map((it) => {
                const on = cz.featuredProjectIds.includes(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    className={`pf-chip${on ? " is-on" : ""}`}
                    aria-pressed={on}
                    disabled={!on && cz.featuredProjectIds.length >= 6}
                    onClick={() => setCz({ ...cz, featuredProjectIds: on ? cz.featuredProjectIds.filter((x) => x !== it.id) : [...cz.featuredProjectIds, it.id] })}
                  >
                    {it.data.title}
                  </button>
                );
              })}
              {!projects.length && <span className="pf-muted">No projects yet.</span>}
            </div>
          </section>

          <section className="pf-panel">
            <h2>Contact</h2>
            <Toggle
              label="Show Contact Me"
              checked={contact.enabled && !p.teen}
              disabled={p.teen}
              onChange={(v) => setContact({ ...contact, enabled: v })}
              hint={p.teen ? "Not available for members under 18." : "Visitors message you through Fockis Messages, following your messaging privacy settings. Your email and phone are never shown."}
            />
          </section>
        </div>
        <PreviewFrame reloadKey={reload} />
      </div>
    </div>
  );
}

/* ================================================================ analytics */

function AnalyticsSection() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Lean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setData(null);
    portfolioApi.analytics(days).then(setData, (e) => setError(errorText(e)));
  }, [days]);
  const max = Math.max(1, ...((data?.days ?? []) as Lean[]).map((d) => d.portfolioViews + d.projectViews));
  return (
    <div className="pf-studio__page">
      <div className="pf-panel__head">
        <h1 className="pf-studio__title">Analytics</h1>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>
      <p className="pf-muted">Counts visits by other people. Your own visits and known bots aren't counted.</p>
      {error && <p className="pf-error">{error}</p>}
      {!data && !error && <p className="pf-loading">Loading…</p>}
      {data && (
        <>
          <div className="pf-tiles">
            <Tile n={data.totals.portfolioViews} label="Portfolio views" />
            <Tile n={data.totals.projectViews} label="Project views" />
            <Tile n={data.totals.resumeViews} label="Résumé views" />
            <Tile n={data.totals.downloads} label="Downloads" />
            <Tile n={data.totals.contactClicks} label="Contact clicks" />
          </div>
          <section className="pf-panel">
            <h2>Daily views</h2>
            {!data.days.length ? (
              <p className="pf-muted">No visits in this period yet.</p>
            ) : (
              <div className="pf-bars" role="img" aria-label="Daily portfolio and project views">
                {(data.days as Lean[]).map((d) => (
                  <div key={d.day} className="pf-bars__col" title={`${d.day}: ${d.portfolioViews} portfolio, ${d.projectViews} project views`}>
                    <span style={{ height: `${((d.portfolioViews + d.projectViews) / max) * 100}%` }} />
                    <small>{d.day.slice(5)}</small>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="pf-panel">
            <h2>Projects</h2>
            {!(data.projects ?? []).length ? (
              <p className="pf-muted">No projects yet.</p>
            ) : (
              <ul className="pf-entryrows">
                {(data.projects as Lean[]).map((r) => (
                  <li key={r.id}>
                    <span>
                      <Link to={`/portfolio/studio/item/${r.id}`}>{r.title || "Untitled"}</Link>{" "}
                      <small className="pf-muted">{!r.published ? "Draft" : r.listed ? "In public discovery" : r.visibility === "unlisted" ? "Unlisted" : r.visibility === "private" ? "Private" : "On your portfolio"}</small>
                    </span>
                    <strong>{r.views === 1 ? "1 view" : `${r.views} views`}</strong>
                  </li>
                ))}
              </ul>
            )}
            <p className="pf-muted">All-time views of each project page (one per visitor every 6 hours).</p>
          </section>
          <section className="pf-panel">
            <h2>Where visitors came from</h2>
            {!data.referrers.length ? (
              <p className="pf-muted">No referrers recorded.</p>
            ) : (
              <ul className="pf-entryrows">
                {(data.referrers as Lean[]).map((r) => (
                  <li key={r.source}>
                    <span>{r.source === "direct" ? "Direct or unknown" : r.source}</span>
                    <strong>{r.count}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ================================================================ settings */

function SettingsSection() {
  const { p, setMe } = useStudio();
  const navigate = useNavigate();
  const [publishing, setPublishing] = useState(false);
  const [confirm, setConfirm] = useState<null | "unpublish" | "delete">(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const exportData = async () => {
    try {
      const data = await portfolioApi.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `fockis-portfolio-${p.username}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="pf-studio__page">
      <h1 className="pf-studio__title">Settings</h1>
      {error && <p className="pf-error">{error}</p>}
      <section className="pf-panel">
        <h2>Visibility</h2>
        <p>
          Status: <StatusChip />
        </p>
        <ul className="pf-plain">
          <li>
            Public discovery (homepage, Explore, fields): <strong>{p.discoverable ? "On" : "Off"}</strong>
          </li>
          <li>
            Search engines: <strong>{p.searchIndexing ? "Allowed" : "Not allowed"}</strong>
          </li>
          {p.teen && <li className="pf-muted">Because you're under 18, Explore listing, search engines and Contact Me are always off.</li>}
        </ul>
        <div className="pf-actions pf-actions--start">
          <button type="button" className="pf-btn pf-btn--primary" onClick={() => setPublishing(true)} disabled={Boolean(p.suspended)}>
            {p.status === "published" ? "Change visibility" : "Publish"}
          </button>
          {p.status === "published" && (
            <button type="button" className="pf-btn pf-btn--outline" onClick={() => setConfirm("unpublish")}>
              Unpublish
            </button>
          )}
        </div>
      </section>
      <section className="pf-panel">
        <h2>Fockis profile</h2>
        <Toggle
          label="Show my portfolio on my Fockis profile"
          checked={p.showOnProfile !== false}
          disabled={busy}
          onChange={(v) => {
            setBusy(true);
            portfolioApi.update({ showOnProfile: v }).then(setMe, (e) => setError(errorText(e))).finally(() => setBusy(false));
          }}
          hint="Adds a Portfolio section with your public projects to your profile. Only a published, public portfolio is shown; private and unlisted projects never are."
        />
      </section>
      <section className="pf-panel">
        <h2>Your data</h2>
        <p className="pf-muted">Download everything in your portfolio (text and file details) as a JSON file.</p>
        <button type="button" className="pf-btn pf-btn--outline" onClick={() => void exportData()}>
          <Download size={16} aria-hidden="true" /> Export portfolio
        </button>
      </section>
      <section className="pf-panel pf-panel--danger">
        <h2>Delete portfolio</h2>
        <p className="pf-muted">Removes your portfolio, all entries and uploaded files. Your Fockis account isn't affected. This can't be undone.</p>
        <button type="button" className="pf-btn pf-btn--danger" onClick={() => setConfirm("delete")}>
          <Trash2 size={16} aria-hidden="true" /> Delete portfolio
        </button>
      </section>
      {publishing && <PublishDialog onClose={() => setPublishing(false)} />}
      {confirm === "unpublish" && (
        <Confirm
          title="Unpublish your portfolio?"
          confirmLabel="Unpublish"
          busy={busy}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setBusy(true);
            portfolioApi
              .unpublish()
              .then(
                (m) => (setMe(m), setConfirm(null)),
                (e) => setError(errorText(e)),
              )
              .finally(() => setBusy(false));
          }}
        >
          <p>Visitors won't be able to see it. Your content is kept and you can publish again any time.</p>
        </Confirm>
      )}
      {confirm === "delete" && (
        <Confirm
          title="Delete your portfolio permanently?"
          confirmLabel="Delete permanently"
          danger
          busy={busy}
          disabled={typed !== p.username}
          onClose={() => (setConfirm(null), setTyped(""))}
          onConfirm={() => {
            setBusy(true);
            portfolioApi.remove(typed).then(
              () => navigate("/portfolio", { replace: true }),
              (e) => (setError(errorText(e)), setBusy(false), setConfirm(null)),
            );
          }}
        >
          <p>Type your portfolio address to confirm:</p>
          <Text label={p.username} value={typed} max={30} onChange={setTyped} />
        </Confirm>
      )}
    </div>
  );
}

function PreviewSection() {
  return (
    <div className="pf-studio__page">
      <h1 className="pf-studio__title">Preview</h1>
      <PreviewFrame reloadKey={0} />
    </div>
  );
}

/** /portfolio/studio/:section */
export function StudioSection() {
  const { section = "" } = useParams();
  const content: Record<string, ReactNode> = {
    projects: <ProjectsSection kind="project" />,
    labs: <ProjectsSection kind="lab" />,
    certificates: <EntriesSection section="certificates" />,
    education: <EntriesSection section="education" />,
    experience: <EntriesSection section="experience" />,
    internships: <EntriesSection section="internships" />,
    research: <EntriesSection section="research" />,
    skills: <SkillsSection />,
    resume: <ResumeSection />,
    media: <MediaSection />,
    customize: <CustomizeSection />,
    analytics: <AnalyticsSection />,
    settings: <SettingsSection />,
    preview: <PreviewSection />,
  };
  // key: reset state when switching between sections that share a component.
  return content[section] ? <div key={section}>{content[section]}</div> : <Navigate to="/portfolio/studio" replace />;
}
