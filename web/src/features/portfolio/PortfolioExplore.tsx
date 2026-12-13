import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, LayoutGrid, Search } from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader from "./PortfolioHeader";
import { PortfolioFooter, usePortfolioOwner } from "./PortfolioHome";
import { ACCENT } from "./PortfolioView";
import { FIELD_ICONS, FieldCards, GOLD_ICONS, PortfolioList, ProjectBrowser, ProjectCard, useCatalog, type ProjectQuery } from "./discovery";
import { errorText, portfolioApi, type ProjectCardData } from "./portfolioApi";
import "./Portfolio.scss";

/** Small drawn preview of a template layout (no screenshots of real people). */
export function TemplateThumb({ accent = "navy" }: { accent?: string }) {
  const a = ACCENT[accent] ?? ACCENT.navy;
  return (
    <svg className="pf-tplthumb" viewBox="0 0 160 100" aria-hidden="true" focusable="false">
      <rect width="160" height="100" rx="6" fill="#fff" stroke="#d9dde3" />
      <rect x="0" y="0" width="160" height="12" rx="6" fill={a} />
      <circle cx="26" cy="32" r="12" fill="#e5e7eb" />
      <rect x="44" y="24" width="60" height="6" rx="3" fill={a} />
      <rect x="44" y="34" width="40" height="4" rx="2" fill="#c59b42" />
      <rect x="12" y="52" width="136" height="2" fill="#e5e7eb" />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x={12 + i * 47} y="60" width="42" height="24" rx="3" fill="#eef1f5" />
          <rect x={12 + i * 47} y="88" width="30" height="3" rx="1.5" fill="#9ca3af" />
        </g>
      ))}
    </svg>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const has = usePortfolioOwner();
  return (
    <div className="pf-page">
      <PortfolioHeader hasPortfolio={has} />
      <main className="pf-main">{children}</main>
      <PortfolioFooter />
    </div>
  );
}

const Q_KEYS = ["difficulty", "search", "field", "tool", "type", "creator", "audience", "since", "sort", "featured", "page"] as const;

function queryFrom(params: URLSearchParams): ProjectQuery {
  const q: ProjectQuery = {};
  for (const k of Q_KEYS) {
    const v = params.get(k);
    if (v) (q as Record<string, string | number>)[k] = k === "page" ? Number(v) || 1 : v;
  }
  return q;
}

/** /portfolio/explore — Projects and Portfolios tabs; every filter is in the address so results can be shared. */
export function PortfolioExplorePage() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "portfolios" ? "portfolios" : "projects";
  const setTab = (t: string) => setParams(t === "portfolios" ? { tab: t } : {});
  const onQuery = (q: ProjectQuery) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== "" && v !== undefined && v !== null && !(k === "page" && Number(v) <= 1)) next.set(k, String(v));
    setParams(next);
  };
  // Portfolios tab
  const [text, setText] = useState(params.get("search") ?? "");
  useEffect(() => setText(params.get("search") ?? ""), [params]);
  const pset = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete("page");
    next.set("tab", "portfolios");
    setParams(next);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    pset("search", text.trim());
  };

  return (
    <Shell>
      <section className="pf-section">
        <h1 className="pf-h1">Explore</h1>
        <p className="pf-muted">Published public projects and portfolios from Fockis users. Projects and portfolios of people under 18 are never listed.</p>
        <div className="pf-maintabs" role="tablist" aria-label="Explore">
          <button type="button" role="tab" aria-selected={tab === "projects"} className={tab === "projects" ? "is-on" : undefined} onClick={() => setTab("projects")}>
            Projects
          </button>
          <button type="button" role="tab" aria-selected={tab === "portfolios"} className={tab === "portfolios" ? "is-on" : undefined} onClick={() => setTab("portfolios")}>
            Portfolios
          </button>
        </div>
        {tab === "projects" ? (
          <ProjectBrowser query={queryFrom(params)} onQuery={onQuery} pageSize={12} />
        ) : (
          <>
            <form className="pf-search" role="search" onSubmit={submit}>
              <Search size={18} aria-hidden="true" />
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name, title or skill" aria-label="Search portfolios" maxLength={100} />
              <button type="submit" className="pf-btn pf-btn--primary">
                Search
              </button>
            </form>
            <div className="pf-filterline">
              <label>
                Field
                <select value={params.get("field") ?? ""} onChange={(e) => pset("field", e.target.value)}>
                  <option value="">All fields</option>
                  {(catalog?.fields ?? []).map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Creator
                <select value={params.get("audience") ?? ""} onChange={(e) => pset("audience", e.target.value)}>
                  <option value="">Students and professionals</option>
                  <option value="student">Students</option>
                  <option value="professional">Professionals</option>
                </select>
              </label>
              <label>
                School or university
                <input defaultValue={params.get("school") ?? ""} key={params.get("school") ?? ""} onBlur={(e) => e.target.value.trim() !== (params.get("school") ?? "") && pset("school", e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), pset("school", (e.target as HTMLInputElement).value.trim()))} placeholder="Any" maxLength={100} />
              </label>
              <label>
                Sort by
                <select value={params.get("sort") ?? ""} onChange={(e) => pset("sort", e.target.value)}>
                  <option value="">Most recent</option>
                  <option value="featured">Featured first</option>
                  <option value="name">Name</option>
                </select>
              </label>
            </div>
            <PortfolioList
              params={{ search: params.get("search") || undefined, field: params.get("field") || undefined, audience: params.get("audience") || undefined, school: params.get("school") || undefined, sort: params.get("sort") || undefined, page: Number(params.get("page")) || 1, limit: 24 }}
              paged
              onPage={(n) => pset("page", n > 1 ? String(n) : "")}
              empty={
                <>
                  <strong>No portfolios found.</strong>
                  <span className="pf-muted">{params.get("search") || params.get("field") ? "Try another search or field." : "No one has listed their portfolio yet."}</span>
                  {getToken() && (
                    <Link to="/portfolio/studio" className="pf-btn pf-btn--outline">
                      Open Portfolio Studio
                    </Link>
                  )}
                </>
              }
            />
          </>
        )}
      </section>
    </Shell>
  );
}

/** /portfolio/fields — every professional field with real counts. */
export function PortfolioFieldsPage() {
  const catalog = useCatalog();
  const [counts, setCounts] = useState<Record<string, number>>();
  useEffect(() => {
    portfolioApi.facets().then((f) => setCounts(f.fields), () => undefined);
  }, []);
  return (
    <Shell>
      <section className="pf-section">
        <h1 className="pf-h1">Professional Fields</h1>
        <p className="pf-muted">Open a field to see its published projects and public portfolios.</p>
        <FieldCards catalog={catalog} counts={counts} />
      </section>
    </Shell>
  );
}

/** /portfolio/fields/:key — one reusable page for every field (featured, recent, portfolios, filters). */
export function PortfolioFieldPage() {
  const { key = "" } = useParams();
  const navigate = useNavigate();
  const catalog = useCatalog();
  const field = catalog?.fields.find((f) => f.key === key);
  const [query, setQuery] = useState<ProjectQuery>({});
  const [featured, setFeatured] = useState<ProjectCardData[] | null>(null);
  const [error, setError] = useState("");
  const loadFeatured = useCallback(() => {
    portfolioApi.projects({ field: key, featured: "1", sort: "featured", limit: 3 }).then((r) => setFeatured(r.items), (e) => setError(errorText(e)));
  }, [key]);
  useEffect(() => {
    setQuery({});
    setFeatured(null);
    loadFeatured();
  }, [key, loadFeatured]);
  if (catalog && !field)
    return (
      <Shell>
        <section className="pf-section pf-emptybox">
          <strong>This field isn't available.</strong>
          <Link to="/portfolio/fields" className="pf-btn pf-btn--outline">
            See all fields
          </Link>
        </section>
      </Shell>
    );
  const Icon = (field && FIELD_ICONS[field.icon]) || LayoutGrid;
  const name = field?.name ?? "";
  return (
    <Shell>
      <section className="pf-section">
        <button type="button" className="pf-link pf-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/portfolio"))}>
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <div className="pf-fieldhead">
          <span className="pf-fieldhead__icon">
            <Icon size={34} strokeWidth={1.5} className={field && GOLD_ICONS.has(field.icon) ? "is-gold" : undefined} aria-hidden="true" />
          </span>
          <div>
            <h1 className="pf-h1">{name || "\u00a0"}</h1>
            <p className="pf-muted">Published projects and public portfolios in {name || "this field"}.</p>
          </div>
        </div>
      </section>
      {error && <p className="pf-error">{error}</p>}
      {featured && featured.length > 0 && (
        <section className="pf-section" aria-labelledby="pf-ff-title">
          <h2 id="pf-ff-title">Featured {name} Projects</h2>
          <div className="pf-cardgrid">
            {featured.map((c) => (
              <ProjectCard key={c.id} card={c} />
            ))}
          </div>
        </section>
      )}
      <section className="pf-section" aria-labelledby="pf-fr-title">
        <ProjectBrowser title={`Recently Published ${name} Projects`} titleId="pf-fr-title" query={query} onQuery={setQuery} fixedField={key} pageSize={9} />
      </section>
      <section className="pf-section" aria-labelledby="pf-fp-title">
        <div className="pf-section__head">
          <h2 id="pf-fp-title">Public {name} Portfolios</h2>
          <Link to={`/portfolio/explore?tab=portfolios&field=${encodeURIComponent(key)}`} className="pf-arrowlink">
            View All Portfolios
          </Link>
        </div>
        <PortfolioList params={{ field: key, limit: 6 }} empty={<strong>No public {name} portfolios yet.</strong>} />
      </section>
    </Shell>
  );
}

/** /portfolio/saved — projects the signed-in visitor saved. */
export function SavedProjectsPage() {
  const [items, setItems] = useState<ProjectCardData[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!getToken()) return;
    portfolioApi.saved().then((r) => setItems(r.items), (e) => setError(errorText(e, "Saved projects couldn't be loaded.")));
  }, []);
  if (!getToken())
    return (
      <Shell>
        <section className="pf-section pf-emptybox">
          <strong>Sign in to see your saved projects.</strong>
          <Link className="pf-btn pf-btn--primary" to="/login?returnTo=%2Fportfolio%2Fsaved">
            Sign in
          </Link>
        </section>
      </Shell>
    );
  return (
    <Shell>
      <section className="pf-section">
        <h1 className="pf-h1">Saved Projects</h1>
        {error && <p className="pf-error">{error}</p>}
        {!items && !error && <p className="pf-loading">Loading…</p>}
        {items && !items.length && (
          <div className="pf-emptybox">
            <strong>You haven't saved any projects yet.</strong>
            <Link to="/portfolio/explore" className="pf-btn pf-btn--outline">
              Explore projects
            </Link>
          </div>
        )}
        {items && items.length > 0 && (
          <div className="pf-cardgrid">
            {items.map((c) => (
              <ProjectCard key={c.id} card={c} />
            ))}
          </div>
        )}
      </section>
    </Shell>
  );
}

/** /portfolio/templates?field= */
export function PortfolioTemplatesPage() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const field = params.get("field") ?? "";
  const list = (catalog?.templates ?? []).filter((t) => !field || t.field === field || t.field === "general");
  const fieldName = catalog?.fields.find((f) => f.key === field)?.name;
  const start = getToken() ? "/portfolio/create" : "/login?returnTo=%2Fportfolio%2Fcreate";
  return (
    <Shell>
      <section className="pf-section">
        <h1 className="pf-h1">Portfolio Templates{fieldName ? ` for ${fieldName}` : ""}</h1>
        <p className="pf-muted">Every template works on desktop, tablet and phone. You can switch templates any time without losing content.</p>
        <div className="pf-chips" role="radiogroup" aria-label="Field">
          <button type="button" role="radio" aria-checked={!field} className={`pf-chip${!field ? " is-on" : ""}`} onClick={() => setParams({})}>
            All
          </button>
          {(catalog?.fields ?? []).map((f) => (
            <button key={f.key} type="button" role="radio" aria-checked={field === f.key} className={`pf-chip${field === f.key ? " is-on" : ""}`} onClick={() => setParams({ field: f.key })}>
              {f.name}
            </button>
          ))}
        </div>
        {!catalog && <p className="pf-loading">Loading…</p>}
        <div className="pf-tplgrid">
          {list.map((t) => (
            <article key={t.key} id={t.key} className="pf-tplcard">
              <TemplateThumb accent={t.accent} />
              <strong>{t.name}</strong>
              <span className="pf-muted">{t.description}</span>
              <span className="pf-chips">
                {t.isDefault && <span className="pf-tag">Default</span>}
                {t.premium ? <span className="pf-tag pf-tag--draft">Premium</span> : <span className="pf-tag">Free</span>}
              </span>
              <Link to={start} className="pf-btn pf-btn--outline pf-btn--sm">
                Use this template
              </Link>
            </article>
          ))}
        </div>
        {catalog && !list.length && <p className="pf-muted">No templates for this field yet.</p>}
      </section>
    </Shell>
  );
}
