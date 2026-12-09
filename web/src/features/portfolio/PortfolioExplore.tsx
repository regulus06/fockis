import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MapPin, Search } from "lucide-react";

import { getToken } from "../../utils/auth";
import PortfolioHeader, { Initials } from "./PortfolioHeader";
import { PortfolioFooter, usePortfolioOwner } from "./PortfolioHome";
import { ACCENT } from "./PortfolioView";
import { errorText, portfolioApi, publicFileUrl, type Lean } from "./portfolioApi";
import "./Portfolio.scss";

type Catalog = Awaited<ReturnType<typeof portfolioApi.catalog>>;

function useCatalog() {
  const [c, setC] = useState<Catalog | null>(null);
  useEffect(() => {
    portfolioApi.catalog().then(setC, () => setC({ fields: [], templates: [] }));
  }, []);
  return c;
}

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

function CardPhoto({ c }: { c: Lean }) {
  const src = c.photo?.id ? publicFileUrl(c.username, c.photo.id) : c.accountPhoto;
  return src ? <img src={src} alt="" className="pf-avatar pf-avatar--lg" loading="lazy" /> : <Initials name={c.fullName} size={56} />;
}

/** /portfolio/explore — only portfolios whose owners chose to be listed (never teens). */
export function PortfolioExplorePage() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("search") ?? "");
  const [res, setRes] = useState<{ items: Lean[]; total: number; page: number } | null>(null);
  const [error, setError] = useState("");
  const field = params.get("field") ?? "";
  const page = Number(params.get("page") ?? 1) || 1;

  useEffect(() => {
    setRes(null);
    setError("");
    portfolioApi.explore({ search: params.get("search") ?? undefined, field: field || undefined, skill: params.get("skill") ?? undefined, page }).then(setRes, (e) => setError(errorText(e, "Portfolios couldn't be loaded.")));
  }, [params, field, page]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(params);
    if (q.trim()) next.set("search", q.trim());
    else next.delete("search");
    next.delete("page");
    setParams(next);
  };
  const setField = (f: string) => {
    const next = new URLSearchParams(params);
    if (f) next.set("field", f);
    else next.delete("field");
    next.delete("page");
    setParams(next);
  };

  return (
    <Shell>
      <section className="pf-section">
        <h1 className="pf-h1">Explore Portfolios</h1>
        <p className="pf-muted">Portfolios whose owners chose to be listed. Portfolios of people under 18 are never listed.</p>
        <form className="pf-search" role="search" onSubmit={submit}>
          <Search size={18} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, title or skill" aria-label="Search portfolios" maxLength={100} />
          <button type="submit" className="pf-btn pf-btn--primary">
            Search
          </button>
        </form>
        <div className="pf-chips" role="radiogroup" aria-label="Field">
          <button type="button" role="radio" aria-checked={!field} className={`pf-chip${!field ? " is-on" : ""}`} onClick={() => setField("")}>
            All fields
          </button>
          {(catalog?.fields ?? []).map((f) => (
            <button key={f.key} type="button" role="radio" aria-checked={field === f.key} className={`pf-chip${field === f.key ? " is-on" : ""}`} onClick={() => setField(f.key)}>
              {f.name}
            </button>
          ))}
        </div>
        {error && <p className="pf-error">{error}</p>}
        {!res && !error && <p className="pf-loading">Loading…</p>}
        {res && !res.items.length && (
          <div className="pf-emptybox">
            <strong>No portfolios found.</strong>
            <span className="pf-muted">{params.toString() ? "Try another search or field." : "No one has listed their portfolio yet."}</span>
            {getToken() && (
              <Link to="/portfolio/create" className="pf-btn pf-btn--outline">
                Create yours
              </Link>
            )}
          </div>
        )}
        {res && res.items.length > 0 && (
          <>
            <p className="pf-muted">{res.total === 1 ? "1 portfolio" : `${res.total} portfolios`}</p>
            <div className="pf-grid3">
              {res.items.map((c) => (
                <Link key={c.username} to={`/portfolio/${c.username}`} className="pf-excard">
                  <CardPhoto c={c} />
                  <strong>{c.fullName}</strong>
                  {c.title && <span className="pf-gold">{c.title}</span>}
                  {c.location && (
                    <span className="pf-muted">
                      <MapPin size={14} aria-hidden="true" /> {c.location}
                    </span>
                  )}
                  {c.skills?.length > 0 && (
                    <span className="pf-chips">
                      {c.skills.map((s: string) => (
                        <span key={s} className="pf-tag">
                          {s}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="pf-excard__meta">{c.projects === 1 ? "1 project" : `${c.projects} projects`}</span>
                </Link>
              ))}
            </div>
            {res.total > 24 && (
              <div className="pf-pager">
                <button type="button" className="pf-btn pf-btn--outline" disabled={page <= 1} onClick={() => setParams(new URLSearchParams({ ...Object.fromEntries(params), page: String(page - 1) }))}>
                  Previous
                </button>
                <span>
                  Page {page} of {Math.ceil(res.total / 24)}
                </span>
                <button type="button" className="pf-btn pf-btn--outline" disabled={page * 24 >= res.total} onClick={() => setParams(new URLSearchParams({ ...Object.fromEntries(params), page: String(page + 1) }))}>
                  Next
                </button>
              </div>
            )}
          </>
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
