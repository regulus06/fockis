/**
 * Official Fockis Services & Support — public pages: home (/support) with
 * search, the services list, "find your organization or business", and the
 * shell that gives every sub-page the same navigation and footer.
 */

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Building2, Loader2, Search, X } from "lucide-react";

import { errText, ssApi, type PageData, type SearchResult } from "../ssApi";
import { SsIcon } from "../ssIcons";
import SsPageView from "./SsPageView";

/* ------------------------------------------------------------ page data */

const PageCtx = createContext<{ data: PageData | null; error: string }>({ data: null, error: "" });

export function useSsPage(preview = false) {
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    ssApi
      .page(preview)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errText(e, "The page could not be loaded.")));
    return () => {
      alive = false;
    };
  }, [preview]);
  return { data, error };
}

function useSeo(data: PageData | null, title?: string, noindex = false) {
  useEffect(() => {
    if (!data) return;
    const seo = data.config.seo ?? {};
    document.title = title ? `${title} — Fockis Services & Support` : seo.title || "Fockis Services & Support";
    const meta = (name: string, content: string, attr = "name") => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, name);
        document.head.appendChild(el);
      }
      el.content = content;
    };
    meta("description", seo.description || "");
    meta("og:title", seo.ogTitle || seo.title || "", "property");
    meta("og:description", seo.ogDescription || seo.description || "", "property");
    if (seo.ogImage) meta("og:image", `${window.location.origin}${seo.ogImage}`, "property");
    meta("robots", noindex || data.preview || seo.index === false ? "noindex,nofollow" : "index,follow");
    if (seo.canonical && !title) {
      let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!link) {
        link = document.createElement("link");
        link.rel = "canonical";
        document.head.appendChild(link);
      }
      link.href = seo.canonical;
    }
  }, [data, title, noindex]);
}

function Loading() {
  return (
    <div className="ss-loading" role="status">
      <Loader2 className="ss-spin" aria-hidden="true" /> Loading…
    </div>
  );
}

/** Navigation + footer of the published page around a sub-page. */
export function SsShell({ title, children, noindex = false }: { title: string; children: React.ReactNode; noindex?: boolean }) {
  const { data, error } = useSsPage(false);
  useSeo(data, title, noindex);
  if (error) return <div className="ss-fatal">{error}</div>;
  if (!data) return <Loading />;
  return (
    <PageCtx.Provider value={{ data, error }}>
      <SsPageView config={data.config} services={data.services} faqs={data.faqs} canEdit={false} signedIn={data.signedIn}>
        <div className="ss-wrap ss-subpage">{children}</div>
      </SsPageView>
    </PageCtx.Provider>
  );
}
export const usePageCtx = () => useContext(PageCtx);

/* ----------------------------------------------------------------- home */

export function SsHomePage() {
  const [params, setParams] = useSearchParams();
  const preview = params.get("preview") === "1";
  const { data, error } = useSsPage(preview);
  useSeo(data);
  const q = params.get("q") ?? "";
  const setQ = useCallback((v: string) => setParams(v ? { q: v } : {}, { replace: false }), [setParams]);
  if (error) return <div className="ss-fatal">{error}</div>;
  if (!data) return <Loading />;
  return (
    <>
      {data.preview && (
        <div className="ss-previewbar" role="status">
          Draft preview — visitors still see the published page. <Link to="/admin/services-support/page-editor">Back to the editor</Link>
        </div>
      )}
      <SsPageView config={data.config} services={data.services} faqs={data.faqs} canEdit={data.canEdit} signedIn={data.signedIn} onSearch={setQ} />
      {q && <SearchPanel q={q} onClose={() => setQ("")} />}
    </>
  );
}

function SearchPanel({ q, onClose }: { q: string; onClose: () => void }) {
  const [cat, setCat] = useState("all");
  const [res, setRes] = useState<{ results: SearchResult[] } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    setRes(null);
    ssApi
      .search(q, cat)
      .then((r) => alive && setRes(r))
      .catch((e) => alive && setErr(errText(e, "Search failed.")));
    return () => {
      alive = false;
    };
  }, [q, cat]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="ss-results" role="dialog" aria-modal="true" aria-label={`Results for ${q}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ss-results__panel">
        <header>
          <Search aria-hidden="true" />
          <h2>
            Results for “{q}”
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="ss-chips" role="tablist" aria-label="Filter">
          {[
            ["all", "All"],
            ["services", "Services"],
            ["faqs", "FAQs"],
            ["articles", "Guides & articles"],
          ].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={cat === id} className={cat === id ? "is-on" : ""} onClick={() => setCat(id)}>
              {label}
            </button>
          ))}
        </div>
        {err && <p className="ss-error">{err}</p>}
        {!res && !err && <Loading />}
        {res && !res.results.length && (
          <div className="ss-empty">
            <p>Nothing matches “{q}”.</p>
            <p>
              <Link to="/support/submit-ticket">Submit a support ticket</Link> or <Link to="/support/contact">contact the Fockis team</Link>.
            </p>
          </div>
        )}
        {res && res.results.length > 0 && (
          <ul className="ss-results__list">
            {res.results.map((r) => (
              <li key={`${r.type}-${r.id}`}>
                <Link to={r.to}>
                  <span className={`ss-tag ss-tag--${r.type}`}>{r.type === "service" ? "Service" : r.type === "faq" ? "FAQ" : "Guide"}</span>
                  <b>{r.title}</b>
                  {r.snippet && <span>{r.snippet}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------- services list */

export function SsServicesPage() {
  return (
    <SsShell title="Our Professional Services">
      <ServicesList />
    </SsShell>
  );
}

function ServicesList() {
  const { data } = usePageCtx();
  if (!data) return null;
  const price = (p: PageData["services"][number]["pricing"]) =>
    p.mode === "free" ? "Free" : p.mode === "fixed" && p.amount !== null ? `${p.amount.toLocaleString(undefined, { style: "currency", currency: p.currency || "USD" })}` : p.mode === "consultation" ? "After a consultation" : "Custom quote";
  return (
    <>
      <h1 className="ss-h1">Our Professional Services</h1>
      <p className="ss-lead">Helping individuals, businesses and organizations grow on Fockis. Submitting a request is free — we will discuss the details with you.</p>
      <div className="ss-svclist">
        {data.services.map((s) => (
          <article key={s.id} className={`ss-svccard${s.available ? "" : " is-off"}`}>
            {s.imageUrl ? <img src={s.imageUrl} alt="" loading="lazy" /> : <SsIcon name={s.icon} size={34} className="ss-svccard__icon" />}
            <h2>{s.name}</h2>
            <p>{s.summary}</p>
            {s.description && <p className="ss-muted">{s.description}</p>}
            <p className="ss-svccard__price">{price(s.pricing)}</p>
            {s.available ? (
              <Link className="ss-btn ss-btn--primary" to={`/support/request-service?service=${s.id}`}>
                Request this service <ArrowRight aria-hidden="true" />
              </Link>
            ) : (
              <span className="ss-muted">Not available right now</span>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

/* -------------------------------------------- find organization / business */

export function SsFindOrganizationPage() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Awaited<ReturnType<typeof ssApi.entities>>["items"] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) {
      setItems(null);
      return;
    }
    const id = setTimeout(() => {
      ssApi
        .entities(q.trim())
        .then((r) => setItems(r.items))
        .catch((e) => setErr(errText(e, "Search failed.")));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <SsShell title="Find your organization or business">
      <div className="ss-narrow">
        <h1 className="ss-h1">Find your organization or business</h1>
        <p className="ss-lead">
          Membership, attendance, events, products and other internal matters are handled by each organization, church, business or school — not by Fockis Support. Find it below and contact it directly.
        </p>
        <label className="ss-field">
          <span>Name</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Église Méthodiste de Ouanaminthe" autoFocus />
        </label>
        {err && <p className="ss-error">{err}</p>}
        {items && !items.length && <p className="ss-muted">Nothing found. Check the spelling, or ask the organization for its Fockis page.</p>}
        {items && items.length > 0 && (
          <ul className="ss-entities">
            {items.map((e) => (
              <li key={`${e.type}-${e.id}`}>
                {e.logoUrl ? <img src={e.logoUrl} alt="" /> : <Building2 aria-hidden="true" />}
                <div>
                  <b>{e.name}</b>
                  <span>{e.kind}</span>
                </div>
                <Link to={e.to} className="ss-btn ss-btn--outline">
                  Open page
                </Link>
                {e.supportTo && (
                  <Link to={e.supportTo} className="ss-btn ss-btn--primary">
                    Contact {e.name.length > 24 ? "them" : e.name}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="ss-note">
          A technical problem with Fockis itself (a page that does not load, an error, your account)? <Link to="/support/submit-ticket">Submit a Fockis support ticket</Link>.
        </p>
      </div>
    </SsShell>
  );
}

/** /support/help-center → the existing Fockis Help Center. */
export function SsHelpCenterRedirect() {
  return <Navigate to="/help/articles" replace />;
}
