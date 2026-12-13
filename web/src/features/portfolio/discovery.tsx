/**
 * Fockis Portfolio discovery: the shared project card, difficulty badge,
 * portfolio card and the project browser used on the homepage, Explore,
 * field pages, public portfolios, profiles and Portfolio Studio.
 * Everything shown comes from the API (published, eligible content only).
 */
import { useCallback, useEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Book,
  Briefcase,
  Building2,
  Camera,
  Code2,
  Cpu,
  Eye,
  FlaskConical,
  Folder,
  Globe,
  GraduationCap,
  HardHat,
  HeartPulse,
  LayoutGrid,
  Leaf,
  Music,
  Network,
  Palette,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
  X,
  type LucideProps,
} from "lucide-react";

import { Initials } from "./PortfolioHeader";
import { CoverArt, useFileSrc, type ViewMode } from "./PortfolioView";
import { errorText, portfolioApi, publicFileUrl, type Catalog, type Lean, type Paged, type PortfolioCardData, type ProjectCardData } from "./portfolioApi";

/* ------------------------------------------------------------------ fields */

export const FIELD_ICONS: Record<string, ComponentType<LucideProps>> = {
  shield: ShieldCheck,
  code: Code2,
  network: Network,
  hardhat: HardHat,
  briefcase: Briefcase,
  heart: HeartPulse,
  graduation: GraduationCap,
  palette: Palette,
  chart: BarChart3,
  grid: LayoutGrid,
  book: Book,
  flask: FlaskConical,
  globe: Globe,
  cpu: Cpu,
  wrench: Wrench,
  camera: Camera,
  music: Music,
  scale: Scale,
  leaf: Leaf,
  building: Building2,
};
/** Gold outline icons, as in the reference. */
export const GOLD_ICONS = new Set(["hardhat", "heart", "palette"]);

let catalogCache: Promise<Catalog> | null = null;
export function useCatalog() {
  const [c, setC] = useState<Catalog | null>(null);
  useEffect(() => {
    if (!catalogCache) catalogCache = portfolioApi.catalog().catch((e) => {
      catalogCache = null;
      throw e;
    });
    let live = true;
    catalogCache.then(
      (x) => live && setC(x),
      () => live && setC({ fields: [], templates: [] }),
    );
    return () => {
      live = false;
    };
  }, []);
  return c;
}

/* ------------------------------------------------------------------ difficulty */

export type Level = "beginner" | "intermediate" | "advanced" | "expert";
export const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "expert"];
export const LEVEL_INFO: Record<Level, { label: string; short: string; long: string; examples: string[] }> = {
  beginner: {
    label: "Beginner",
    short: "Foundational knowledge and basic practical skills.",
    long: "Foundational projects demonstrating basic knowledge and practical skills.",
    examples: ["Basic VLAN configuration", "Simple website development", "Introductory research", "Basic network configuration"],
  },
  intermediate: {
    label: "Intermediate",
    short: "Applied knowledge and practical problem-solving.",
    long: "Projects demonstrating applied knowledge, practical problem-solving and more complex configurations.",
    examples: ["Inter-VLAN routing", "Firewall configuration", "Full-stack applications", "Applied research projects"],
  },
  advanced: {
    label: "Advanced",
    short: "Complex implementations and advanced technical skills.",
    long: "Complex projects demonstrating advanced technical knowledge, research or implementation skills.",
    examples: ["Advanced network security", "Security monitoring and threat detection", "Complex software architecture", "Advanced engineering projects"],
  },
  expert: {
    label: "Expert",
    short: "Highly complex, specialized or enterprise-level projects.",
    long: "Highly complex, specialized, enterprise-level or substantial professional and research projects.",
    examples: ["Enterprise security architecture", "Advanced SOC infrastructure", "Complex distributed systems", "Specialized research and engineering implementations"],
  },
};
export const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);

/** Four ascending bars; the creator's level fills 1–4 of them. */
export function DifficultyBars({ level, size = 16, className = "" }: { level: string; size?: number; className?: string }) {
  const n = isLevel(level) ? LEVELS.indexOf(level) + 1 : 0;
  return (
    <svg className={`pf-lvl ${className}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={1 + i * 3.75} y={12 - i * 3.2} width="2.6" height={3.6 + i * 3.2} rx="0.8" className={i < n ? "is-on" : "is-off"} />
      ))}
    </svg>
  );
}

/** The creator-selected level (never inferred). Nothing is shown when no level was chosen. */
export function DifficultyBadge({ level, className = "" }: { level: string; className?: string }) {
  if (!isLevel(level)) return null;
  return (
    <span className={`pf-diff ${className}`} title={`Difficulty chosen by the creator: ${LEVEL_INFO[level].label}`}>
      <DifficultyBars level={level} size={18} />
      {LEVEL_INFO[level].label}
    </span>
  );
}

/** All Projects + the four levels. */
export function DifficultyTabs({ value, onChange, counts }: { value: string; onChange: (v: string) => void; counts?: Record<string, number> }) {
  const opts = [{ key: "", label: "All Projects" }, ...LEVELS.map((l) => ({ key: l, label: LEVEL_INFO[l].label }))];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const key = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + opts.length) % opts.length;
    onChange(opts[j].key);
    refs.current[j]?.focus();
  };
  return (
    <div className="pf-dtabs" role="radiogroup" aria-label="Difficulty">
      {opts.map((o, i) => (
        <button
          key={o.key || "all"}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          tabIndex={value === o.key ? 0 : -1}
          className={value === o.key ? "is-on" : undefined}
          onClick={() => onChange(o.key)}
          onKeyDown={(e) => key(e, i)}
        >
          {o.key && <DifficultyBars level={o.key} size={18} />}
          {o.label}
          {counts && o.key && counts[o.key] ? <span className="pf-dtabs__n">{counts[o.key]}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ cards */

export function fmtCount(n = 0) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

function CreatorPhoto({ username, creator, mode, size = 30 }: { username: string; creator: ProjectCardData["creator"]; mode: ViewMode; size?: number }) {
  const src = useFileSrc(creator.photo, username, mode);
  const url = src || creator.accountPhoto;
  return url ? <img src={url} alt="" className="pf-avatar" style={{ width: size, height: size }} loading="lazy" /> : <Initials name={creator.name} size={size} />;
}

/** Converts a project from a portfolio's published copy into card data. */
export function cardFromEntry(p: Lean, username: string, profile: Lean, views?: number): ProjectCardData & { draft?: boolean; coverArt?: string; cover: Lean | null } {
  return {
    id: p.id,
    slug: p.slug,
    kind: p.kind,
    username,
    title: p.title ?? "",
    summary: p.summary || String(p.description ?? "").slice(0, 220),
    difficulty: isLevel(p.difficulty) ? p.difficulty : "",
    fieldKey: p.fieldKey ?? "",
    type: p.type ?? "",
    tools: p.tools ?? [],
    cover: p.cover ?? null,
    coverArt: p.coverArt,
    draft: p.draft,
    creator: { name: profile?.fullName ?? username, photo: profile?.photo ?? null, accountPhoto: profile?.accountPhoto ?? "" },
    publishedAt: p.publishedAt ?? null,
    views,
  };
}

/**
 * The one project card used everywhere (homepage, Explore, field pages, the
 * creator's portfolio, profiles, related projects and the Studio preview).
 * The difficulty badge always shows the creator's own level.
 */
export function ProjectCard({ card, mode = "public", to, preview = false, note }: { card: ProjectCardData & { draft?: boolean; coverArt?: string; cover: Lean | null }; mode?: ViewMode; to?: string; preview?: boolean; note?: ReactNode }) {
  const cover = useFileSrc(card.cover, card.username, mode);
  const href = to ?? `/portfolio/${card.username}/projects/${card.slug}`;
  const profileHref = mode === "example" ? undefined : `/portfolio/${card.username}`;
  const body = (
    <>
      <div className="pf-card__thumb">
        {cover ? <img src={cover} alt="" loading="lazy" /> : <CoverArt kind={card.coverArt} title={card.title} />}
        <DifficultyBadge level={card.difficulty} className="pf-card__badge" />
      </div>
      <div className="pf-card__body">
        <h3 className="pf-card__title">{card.title || "Untitled project"}</h3>
        {card.draft && <span className="pf-tag pf-tag--draft">Not public</span>}
        {note}
        {card.summary && <p className="pf-card__desc">{card.summary}</p>}
        {card.tools.length > 0 && (
          <ul className="pf-card__tools" aria-label="Technologies and tools">
            {card.tools.slice(0, 3).map((t) => (
              <li key={t}>{t}</li>
            ))}
            {card.tools.length > 3 && <li className="pf-card__more">+{card.tools.length - 3}</li>}
          </ul>
        )}
      </div>
    </>
  );
  return (
    <article className="pf-card">
      {preview ? <div className="pf-card__main">{body}</div> : (
        <Link to={href} className="pf-card__main" aria-label={`${card.title} by ${card.creator.name}`}>
          {body}
        </Link>
      )}
      <div className="pf-card__foot">
        {profileHref && !preview ? (
          <Link to={profileHref} className="pf-card__creator">
            <CreatorPhoto username={card.username} creator={card.creator} mode={mode} />
            <span>{card.creator.name}</span>
          </Link>
        ) : (
          <span className="pf-card__creator">
            <CreatorPhoto username={card.username} creator={card.creator} mode={mode} />
            <span>{card.creator.name}</span>
          </span>
        )}
        {typeof card.views === "number" && (
          <span className="pf-card__views" aria-label={`${card.views} views`}>
            <Eye size={17} aria-hidden="true" /> {fmtCount(card.views)}
          </span>
        )}
        {!preview && (
          <Link to={href} className="pf-card__go" aria-label={`Open ${card.title}`} tabIndex={-1}>
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="pf-card pf-card--loading" aria-hidden="true">
      <div className="pf-card__thumb" />
      <div className="pf-card__body">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function PortfolioPhoto({ c, size }: { c: PortfolioCardData; size: number }) {
  const src = c.photo?.id ? publicFileUrl(c.username, c.photo.id) : c.accountPhoto;
  return src ? <img src={src} alt="" className="pf-avatar" style={{ width: size, height: size }} loading="lazy" /> : <Initials name={c.fullName} size={size} />;
}

export function PortfolioCard({ c, fieldName }: { c: PortfolioCardData; fieldName?: string }) {
  return (
    <article className="pf-pfcard">
      <Link to={`/portfolio/${c.username}`} className="pf-pfcard__photo" tabIndex={-1} aria-hidden="true">
        <PortfolioPhoto c={c} size={64} />
      </Link>
      <div className="pf-pfcard__head">
        <h3>
          <Link to={`/portfolio/${c.username}`}>{c.fullName}</Link>
        </h3>
        {c.title && <span className="pf-pfcard__title">{c.title}</span>}
      </div>
      <Link to={`/portfolio/${c.username}`} className="pf-btn pf-btn--gold pf-btn--sm pf-pfcard__cta">
        View Portfolio
      </Link>
      <div className="pf-pfcard__body">
        {fieldName && <span className="pf-pfcard__meta pf-pfcard__field">{fieldName}</span>}
        {c.school && (
          <span className="pf-pfcard__meta">
            <Building2 size={15} aria-hidden="true" /> {c.school}
          </span>
        )}
        <span className="pf-pfcard__meta">
          <Folder size={15} aria-hidden="true" /> {c.projects === 1 ? "1 project" : `${c.projects} projects`}
        </span>
        {c.bio && <p className="pf-pfcard__bio">{c.bio}</p>}
        {c.skills.length > 0 && (
          <ul className="pf-card__tools" aria-label="Skills">
            {c.skills.slice(0, 3).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ live refresh */

/**
 * Keeps an open page current without reloading it: checks a tiny version stamp
 * every 45 seconds while the tab is visible, when the tab regains focus, and
 * immediately when another Fockis tab publishes. Calls `refresh` only on change.
 */
export function useDiscoveryRefresh(refresh: () => void) {
  const version = useRef<string | null>(null);
  const cb = useRef(refresh);
  cb.current = refresh;
  useEffect(() => {
    let stopped = false;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      portfolioApi.changes().then(
        (r) => {
          if (stopped) return;
          if (version.current !== null && r.version !== version.current) cb.current();
          version.current = r.version;
        },
        () => undefined,
      );
    };
    check();
    const t = window.setInterval(check, 45_000);
    const onStorage = (e: StorageEvent) => e.key === "pf-discovery-changed" && cb.current();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("storage", onStorage);
    return () => {
      stopped = true;
      window.clearInterval(t);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
}

/* ------------------------------------------------------------------ project browser */

export type ProjectQuery = {
  difficulty?: string;
  search?: string;
  field?: string;
  tool?: string;
  type?: string;
  creator?: string;
  audience?: string;
  since?: string;
  sort?: string;
  featured?: string;
  page?: number;
};

export const PROJECT_TYPES: Record<string, string> = {
  practical_lab: "Practical lab",
  academic: "Academic",
  personal: "Personal",
  professional: "Professional",
  research: "Research",
  capstone: "Capstone",
  internship: "Internship",
  team: "Team",
  other: "Other",
};

const FILTER_KEYS: (keyof ProjectQuery)[] = ["field", "tool", "type", "creator", "audience", "since", "sort", "featured"];

/** Advanced filters (field, level, tools, type, creator, student/professional, date, sort, featured). */
function FiltersPanel({ q, fixedField, catalog, onApply, onClose }: { q: ProjectQuery; fixedField?: string; catalog: Catalog | null; onApply: (q: ProjectQuery) => void; onClose: () => void }) {
  const [d, setD] = useState<ProjectQuery>(q);
  const [tools, setTools] = useState<{ name: string; count: number }[]>([]);
  useEffect(() => {
    portfolioApi.facets().then((f) => setTools(f.tools), () => undefined);
  }, []);
  const set = (k: keyof ProjectQuery) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("select, input")?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="pf-filters" role="dialog" aria-label="Filter projects" ref={box}>
      <div className="pf-filters__grid">
        {!fixedField && (
          <label>
            Professional field
            <select value={d.field ?? ""} onChange={set("field")}>
              <option value="">All fields</option>
              {(catalog?.fields ?? []).map((f) => (
                <option key={f.key} value={f.key}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Difficulty level
          <select value={d.difficulty ?? ""} onChange={set("difficulty")}>
            <option value="">All levels</option>
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {LEVEL_INFO[l].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Technology or tool
          <input list="pf-tools-list" value={d.tool ?? ""} onChange={set("tool")} placeholder="e.g. Wireshark" maxLength={40} />
          <datalist id="pf-tools-list">
            {tools.map((t) => (
              <option key={t.name} value={t.name} />
            ))}
          </datalist>
        </label>
        <label>
          Project type
          <select value={d.type ?? ""} onChange={set("type")}>
            <option value="">All types</option>
            {Object.entries(PROJECT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Creator (portfolio address)
          <input value={d.creator ?? ""} onChange={set("creator")} placeholder="e.g. elinceregulus" maxLength={30} />
        </label>
        <label>
          Creator
          <select value={d.audience ?? ""} onChange={set("audience")}>
            <option value="">Students and professionals</option>
            <option value="student">Students</option>
            <option value="professional">Professionals</option>
          </select>
        </label>
        <label>
          Published
          <select value={d.since ?? ""} onChange={set("since")}>
            <option value="">Any time</option>
            <option value="7">Past week</option>
            <option value="30">Past month</option>
            <option value="90">Past 3 months</option>
            <option value="365">Past year</option>
          </select>
        </label>
        <label>
          Sort by
          <select value={d.sort ?? ""} onChange={set("sort")}>
            <option value="">Most recent</option>
            <option value="views">Most viewed</option>
            <option value="featured">Featured first</option>
            <option value="oldest">Oldest</option>
          </select>
        </label>
        <label className="pf-check">
          <input type="checkbox" checked={d.featured === "1"} onChange={(e) => setD((x) => ({ ...x, featured: e.target.checked ? "1" : "" }))} />
          Featured projects only
        </label>
      </div>
      <div className="pf-filters__actions">
        <button type="button" className="pf-btn pf-btn--ghost" onClick={() => onApply({ search: q.search, difficulty: "" })}>
          Clear filters
        </button>
        <button type="button" className="pf-btn pf-btn--outline" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="pf-btn pf-btn--primary" onClick={() => onApply({ ...d, page: 1 })}>
          Apply
        </button>
      </div>
    </div>
  );
}

const clean = (q: ProjectQuery) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== "" && v !== undefined && v !== null));

/**
 * Tabs + search + filters + grid of real published projects. The homepage and
 * field pages keep the query in the page; Explore keeps it in the URL.
 */
export function ProjectBrowser({
  query,
  onQuery,
  fixedField,
  pageSize = 12,
  paged = true,
  viewAll,
  emptyAction,
  title,
  titleId,
}: {
  query: ProjectQuery;
  onQuery: (q: ProjectQuery) => void;
  fixedField?: string;
  pageSize?: number;
  paged?: boolean;
  viewAll?: string;
  emptyAction?: ReactNode;
  title?: ReactNode;
  titleId?: string;
}) {
  const catalog = useCatalog();
  const [res, setRes] = useState<Paged<ProjectCardData> | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState(false);
  const [text, setText] = useState(query.search ?? "");
  const [tick, setTick] = useState(0);
  const key = JSON.stringify({ ...clean(query), fixedField, pageSize });
  useEffect(() => setText(query.search ?? ""), [query.search]);
  useEffect(() => {
    const ctl = new AbortController();
    setError("");
    portfolioApi
      .projects({ ...clean(query), field: fixedField || query.field || undefined, limit: pageSize, page: query.page ?? 1 }, ctl.signal)
      .then(setRes, (e) => {
        if (ctl.signal.aborted) return;
        setError(errorText(e, "Projects couldn't be loaded."));
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  useDiscoveryRefresh(useCallback(() => setTick((n) => n + 1), []));
  // Search as you type (after a short pause).
  useEffect(() => {
    if ((query.search ?? "") === text.trim()) return;
    const t = window.setTimeout(() => onQuery({ ...query, search: text.trim(), page: 1 }), 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onQuery({ ...query, search: text.trim(), page: 1 });
  };
  const active = FILTER_KEYS.filter((k) => query[k] && !(k === "field" && fixedField)).length;
  const page = query.page ?? 1;
  const pages = res ? Math.max(1, Math.ceil(res.total / pageSize)) : 1;
  const fieldName = (k?: string) => catalog?.fields.find((f) => f.key === k)?.name ?? k;

  return (
    <div className="pf-browser">
      {title && (
        <div className="pf-section__head pf-browser__head">
          <h2 className="pf-browser__title" id={titleId}>
            {title}
          </h2>
          {viewAll && (
            <Link to={viewAll} className="pf-btn pf-btn--gold pf-browser__all">
              View All Projects <ArrowRight size={17} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
      <div className="pf-browser__bar">
        <DifficultyTabs value={query.difficulty ?? ""} onChange={(v) => onQuery({ ...query, difficulty: v, page: 1 })} />
        <form className="pf-browser__search" role="search" onSubmit={submit}>
          <Search size={19} aria-hidden="true" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search projects, tools, or creators..." aria-label="Search projects, tools, or creators" maxLength={100} />
          {text && (
            <button type="button" className="pf-browser__clear" aria-label="Clear search" onClick={() => setText("")}>
              <X size={16} />
            </button>
          )}
        </form>
        <div className="pf-browser__tools">
          <button type="button" className={`pf-iconbox${active ? " is-on" : ""}`} aria-label={active ? `Filters (${active} on)` : "Filters"} aria-expanded={filters} onClick={() => setFilters((v) => !v)}>
            <SlidersHorizontal size={20} aria-hidden="true" />
            {active > 0 && <span className="pf-iconbox__n">{active}</span>}
          </button>
          {viewAll && !title && (
            <Link to={viewAll} className="pf-btn pf-btn--gold pf-browser__all">
              View All Projects <ArrowRight size={17} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
      {filters && <FiltersPanel q={query} fixedField={fixedField} catalog={catalog} onClose={() => setFilters(false)} onApply={(q) => (setFilters(false), onQuery(q))} />}
      {active > 0 && (
        <div className="pf-browser__active">
          {FILTER_KEYS.filter((k) => query[k] && !(k === "field" && fixedField)).map((k) => (
            <button key={k} type="button" className="pf-chip is-on" onClick={() => onQuery({ ...query, [k]: "", page: 1 })} aria-label={`Remove filter ${k}`}>
              {k === "field" ? fieldName(query.field) : k === "type" ? PROJECT_TYPES[query.type ?? ""] ?? query.type : k === "since" ? `Past ${query.since} days` : k === "featured" ? "Featured" : k === "sort" ? (query.sort === "views" ? "Most viewed" : query.sort === "featured" ? "Featured first" : "Oldest") : k === "audience" ? (query.audience === "student" ? "Students" : "Professionals") : String(query[k])}
              <X size={14} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite" aria-busy={!res && !error}>
        {error && (
          <div className="pf-emptybox">
            <strong>{error}</strong>
            <button type="button" className="pf-btn pf-btn--outline" onClick={() => setTick((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {!res && !error && (
          <div className="pf-cardgrid">
            {Array.from({ length: Math.min(pageSize, 6) }, (_, i) => (
              <ProjectCardSkeleton key={i} />
            ))}
          </div>
        )}
        {res && !error && res.items.length === 0 && (
          <div className="pf-emptybox">
            {Object.keys(clean({ ...query, page: undefined })).length ? (
              <>
                <strong>No projects match these filters.</strong>
                <button type="button" className="pf-btn pf-btn--outline" onClick={() => onQuery({})}>
                  Clear search and filters
                </button>
              </>
            ) : (
              <>
                <strong>No public projects have been published yet. Be the first to showcase your work.</strong>
                {emptyAction}
              </>
            )}
          </div>
        )}
        {res && !error && res.items.length > 0 && (
          <>
            <div className="pf-cardgrid">
              {res.items.map((c) => (
                <ProjectCard key={c.id} card={c} />
              ))}
            </div>
            {paged && pages > 1 && (
              <nav className="pf-pager" aria-label="Pages">
                <button type="button" className="pf-btn pf-btn--outline" disabled={page <= 1} onClick={() => onQuery({ ...query, page: page - 1 })}>
                  Previous
                </button>
                <span>
                  Page {page} of {pages} · {res.total} projects
                </span>
                <button type="button" className="pf-btn pf-btn--outline" disabled={page >= pages} onClick={() => onQuery({ ...query, page: page + 1 })}>
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Public portfolios grid with loading, empty, error and retry. */
export function PortfolioList({ params, empty, paged = false, onPage }: { params: Lean; empty?: ReactNode; paged?: boolean; onPage?: (n: number) => void }) {
  const catalog = useCatalog();
  const [res, setRes] = useState<Paged<PortfolioCardData> | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    const ctl = new AbortController();
    setError("");
    portfolioApi.portfolios(params, ctl.signal).then(setRes, (e) => !ctl.signal.aborted && setError(errorText(e, "Portfolios couldn't be loaded.")));
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  useDiscoveryRefresh(useCallback(() => setTick((n) => n + 1), []));
  const name = (k: string) => catalog?.fields.find((f) => f.key === k)?.name ?? "";
  const size = Number(params.limit) || 24;
  const page = Number(params.page) || 1;
  const pages = res ? Math.max(1, Math.ceil(res.total / size)) : 1;
  return (
    <div aria-live="polite" aria-busy={!res && !error}>
      {error && (
        <div className="pf-emptybox">
          <strong>{error}</strong>
          <button type="button" className="pf-btn pf-btn--outline" onClick={() => setTick((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {!res && !error && (
        <div className="pf-pfgrid">
          {Array.from({ length: Math.min(size, 3) }, (_, i) => (
            <div key={i} className="pf-pfcard pf-pfcard--loading" aria-hidden="true" />
          ))}
        </div>
      )}
      {res && !error && !res.items.length && <div className="pf-emptybox">{empty ?? <strong>No public portfolios yet.</strong>}</div>}
      {res && !error && res.items.length > 0 && (
        <>
          <div className="pf-pfgrid">
            {res.items.map((c) => (
              <PortfolioCard key={c.username} c={c} fieldName={name(c.field)} />
            ))}
          </div>
          {paged && pages > 1 && onPage && (
            <nav className="pf-pager" aria-label="Pages">
              <button type="button" className="pf-btn pf-btn--outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                Previous
              </button>
              <span>
                Page {page} of {pages} · {res.total} portfolios
              </span>
              <button type="button" className="pf-btn pf-btn--outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

/** Professional field cards (icon over name) linking to the field's discovery page. */
export function FieldCards({ catalog, counts }: { catalog: Catalog | null; counts?: Record<string, number> }) {
  return (
    <div className="pf-fieldrow">
      {(catalog?.fields ?? []).map((f) => {
        const Icon = FIELD_ICONS[f.icon] ?? LayoutGrid;
        return (
          <Link key={f.key} className="pf-fieldcard" to={`/portfolio/fields/${encodeURIComponent(f.key)}`}>
            <Icon size={34} strokeWidth={1.5} className={GOLD_ICONS.has(f.icon) ? "is-gold" : undefined} aria-hidden="true" />
            <span>{f.name}</span>
            {counts && counts[f.key] ? <small>{counts[f.key] === 1 ? "1 project" : `${counts[f.key]} projects`}</small> : null}
          </Link>
        );
      })}
      {!catalog && Array.from({ length: 10 }, (_, i) => <span key={i} className="pf-fieldcard pf-fieldcard--loading" aria-hidden="true" />)}
    </div>
  );
}

/** Share a link (system share sheet, else copy). Returns true when copied. */
export async function shareLink(url: string, title: string): Promise<boolean> {
  try {
    if (navigator.share) {
      await navigator.share({ title, url });
      return false;
    }
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
