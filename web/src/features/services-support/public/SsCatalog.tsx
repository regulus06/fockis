/**
 * Public service catalog (/services, /services/:slug, /services/request).
 * Everything comes from the administrator-managed catalog: only published,
 * temporarily unavailable or "coming soon" services are listed, and the
 * buttons shown are the ones the administrator turned on for each service.
 */

import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, Clock, Globe2, Loader2, MapPin, Monitor, Search, ShieldCheck, Sparkles, X } from "lucide-react";

import { publicLink } from "../../../config/publicUrl";
import { errText, ssApi, type CatalogCard, type CatalogData, type ServiceDetail } from "../ssApi";
import { SsIcon } from "../ssIcons";
import { SsShell } from "./SsPublicPages";

/* --------------------------------------------------------------- helpers */

export function priceText(p: CatalogCard["pricing"]): string {
  if (p.amount !== null && (p.mode === "fixed" || p.mode === "hourly" || p.mode === "per_session")) {
    let money = `${p.amount} ${p.currency}`;
    try {
      money = new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency }).format(p.amount);
    } catch {
      /* unknown currency: plain number */
    }
    return p.mode === "hourly" ? `${money} / hour` : p.mode === "per_session" ? `${money} / session` : money;
  }
  return p.label;
}

function setMeta(name: string, content: string, attr = "name") {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.content = content;
}
function setCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = href;
}

function Loading() {
  return (
    <div className="ss-spin" role="status">
      <Loader2 aria-hidden="true" /> Loading…
    </div>
  );
}

/* ---------------------------------------------------------------- card */

export function ServiceCardView({ s }: { s: CatalogCard }) {
  return (
    <Link to={`/services/${s.slug}`} className={`svc-card${s.requestable ? "" : " is-off"}`}>
      {s.imageUrl ? <img className="svc-card__img" src={s.imageUrl} alt="" loading="lazy" /> : null}
      <span className="svc-card__icon" aria-hidden="true">
        <SsIcon name={s.icon} size={26} />
      </span>
      <span className="svc-card__body">
        <strong>{s.name}</strong>
        {s.category && <small className="svc-card__cat">{s.category.name}</small>}
        {s.summary && <span className="svc-card__text">{s.summary}</span>}
        <span className="svc-card__meta">
          <span className="svc-tag">{priceText(s.pricing)}</span>
          {!s.requestable && <span className="svc-tag svc-tag--gray">{s.stateLabel}</span>}
          {s.duration && (
            <span className="svc-tag svc-tag--plain">
              <Clock aria-hidden="true" /> {s.duration}
            </span>
          )}
        </span>
      </span>
      <ArrowRight className="svc-card__go" aria-hidden="true" />
    </Link>
  );
}

/* ------------------------------------------------------------- catalog */

const PRICE_FILTERS = [
  ["", "Any price"],
  ["free", "Free"],
  ["priced", "Listed price"],
  ["quote", "Quote or consultation"],
] as const;

/** The searchable, filterable catalog (used by /services and /support/services). */
export function ServiceCatalog() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const delivery = params.get("delivery") ?? "";
  const country = params.get("country") ?? "";
  const price = params.get("price") ?? "";
  const availability = params.get("availability") ?? "";
  const [term, setTerm] = useState(q);
  const [data, setData] = useState<CatalogData | null>(null);
  const [err, setErr] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = useMemo(() => Object.fromEntries(Object.entries({ q, category, delivery, country, price, availability }).filter(([, v]) => v)), [q, category, delivery, country, price, availability]);

  useEffect(() => {
    let alive = true;
    setErr("");
    ssApi
      .catalog(query)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setErr(errText(e, "The services could not be loaded.")));
    return () => {
      alive = false;
    };
  }, [query]);

  const update = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const filtered = Object.keys(query).length > 0;

  return (
    <div className="svc">
      <form
        className="svc-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          update("q", term.trim());
        }}
      >
        <Search aria-hidden="true" />
        <input aria-label="Search services" placeholder="Search services…" value={term} onChange={(e) => setTerm(e.target.value)} />
        {term && (
          <button type="button" className="svc-search__clear" aria-label="Clear search" onClick={() => (setTerm(""), update("q", ""))}>
            <X aria-hidden="true" />
          </button>
        )}
        <button type="submit" className="ss-btn ss-btn--primary">
          Search
        </button>
      </form>

      {data && data.categories.length > 0 && (
        <div className="svc-cats" role="group" aria-label="Categories">
          <button type="button" className={!category ? "is-on" : ""} onClick={() => update("category", "")}>
            All services
          </button>
          {data.categories.map((c) => (
            <button key={c.id} type="button" className={category === c.slug ? "is-on" : ""} onClick={() => update("category", c.slug)}>
              <SsIcon name={c.icon} size={16} /> {c.name} <small>{c.count}</small>
            </button>
          ))}
          {data.uncategorized > 0 && (
            <button type="button" className={category === "other" ? "is-on" : ""} onClick={() => update("category", "other")}>
              More services <small>{data.uncategorized}</small>
            </button>
          )}
        </div>
      )}

      <button type="button" className="svc-filtertoggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
        Filters {filtered ? "•" : ""}
      </button>
      <div className={`svc-filters${filtersOpen ? " is-open" : ""}`}>
        {data && data.filters.delivery.length > 0 && (
          <label>
            Delivery
            <select value={delivery} onChange={(e) => update("delivery", e.target.value)}>
              <option value="">Any</option>
              {data.filters.delivery.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {data && data.filters.countries.length > 0 && (
          <label>
            Country
            <select value={country} onChange={(e) => update("country", e.target.value)}>
              <option value="">Any</option>
              {data.filters.countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Price
          <select value={price} onChange={(e) => update("price", e.target.value)}>
            {PRICE_FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="svc-filters__check">
          <input type="checkbox" checked={availability === "available"} onChange={(e) => update("availability", e.target.checked ? "available" : "")} /> Available now only
        </label>
        {filtered && (
          <button type="button" className="ss-btn ss-btn--link" onClick={() => (setTerm(""), setParams({}, { replace: true }))}>
            Clear filters
          </button>
        )}
      </div>

      {err && <p className="ss-error">{err}</p>}
      {!data && !err && <Loading />}

      {data && !filtered && data.featured.length > 0 && (
        <section className="svc-section" aria-labelledby="svc-featured">
          <h2 id="svc-featured">
            <Sparkles aria-hidden="true" /> Featured services
          </h2>
          <div className="svc-grid">
            {data.featured.map((s) => (
              <ServiceCardView key={s.id} s={s} />
            ))}
          </div>
        </section>
      )}

      {data && (
        <section className="svc-section" aria-labelledby="svc-all">
          <h2 id="svc-all">{filtered ? `${data.items.length} service${data.items.length === 1 ? "" : "s"} found` : "All services"}</h2>
          {data.items.length ? (
            <div className="svc-grid">
              {data.items.map((s) => (
                <ServiceCardView key={s.id} s={s} />
              ))}
            </div>
          ) : (
            <div className="ss-empty">
              <p>{data.total ? "No service matches these filters." : "Our services will be listed here soon."}</p>
            </div>
          )}
        </section>
      )}

      <CustomServiceBanner />
    </div>
  );
}

export function CustomServiceBanner() {
  return (
    <section className="svc-custom" aria-labelledby="svc-custom-h">
      <ShieldCheck className="svc-custom__icon" aria-hidden="true" />
      <div>
        <h2 id="svc-custom-h">Need a Custom Service?</h2>
        <p>Can't find the service you need? Describe it and our team will contact you.</p>
      </div>
      <Link to="/services/request?custom=1" className="ss-btn ss-btn--white">
        Request a Custom Service
      </Link>
    </section>
  );
}

/** /services */
export function SsCatalogPage() {
  useEffect(() => {
    setCanonical(publicLink("/services"));
    setMeta("description", "Professional technology, support, website, training and consultation services from Fockis for individuals, businesses and organizations.");
  }, []);
  return (
    <SsShell title="Our Services">
      <h1 className="svc-h1">Explore Our Services</h1>
      <p className="ss-lead">Professional assistance for individuals, businesses and organizations.</p>
      <ServiceCatalog />
    </SsShell>
  );
}

/** /services/request → the existing request form (service or custom). */
export function SsServiceRequestRedirect() {
  const [params] = useSearchParams();
  const next = new URLSearchParams();
  if (params.get("service")) next.set("service", params.get("service")!);
  if (params.get("custom") === "1") next.set("custom", "1");
  return <Navigate to={`/support/request-service${next.toString() ? `?${next}` : ""}`} replace />;
}

/* -------------------------------------------------------- service page */

/** /services/:slug */
export function SsServicePage() {
  const { slug = "" } = useParams();
  const [s, setS] = useState<ServiceDetail | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    setS(null);
    setErr("");
    ssApi
      .service(slug)
      .then((d) => alive && setS(d))
      .catch((e) => alive && setErr(errText(e, "This service is not available.")));
    return () => {
      alive = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!s) return;
    document.title = s.seo.title;
    setMeta("description", s.seo.description);
    setMeta("og:title", s.seo.title, "property");
    setMeta("og:description", s.seo.description, "property");
    setCanonical(publicLink(`/services/${s.slug}`));
    const ld = document.createElement("script");
    ld.type = "application/ld+json";
    ld.dataset.svc = "1";
    ld.text = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Service",
      name: s.name,
      description: s.seo.description,
      provider: { "@type": "Organization", name: "Fockis LLC", url: publicLink("/") },
      url: publicLink(`/services/${s.slug}`),
      ...(s.category ? { category: s.category.name } : {}),
      ...(s.countries.length ? { areaServed: s.countries } : {}),
      ...(s.pricing.amount !== null ? { offers: { "@type": "Offer", price: s.pricing.amount, priceCurrency: s.pricing.currency } } : {}),
    });
    document.head.querySelectorAll('script[data-svc="1"]').forEach((x) => x.remove());
    document.head.appendChild(ld);
    return () => ld.remove();
  }, [s]);

  return (
    <SsShell title={s?.name ?? "Service"} noindex={Boolean(err)}>
      {err && (
        <div className="ss-empty">
          <p>{err}</p>
          <p>
            <Link to="/services">See all services</Link>
          </p>
        </div>
      )}
      {!s && !err && <Loading />}
      {s && <ServiceDetailView s={s} />}
    </SsShell>
  );
}

function List({ items, icon }: { items: string[]; icon: "check" | "x" }) {
  return (
    <ul className={`svc-list svc-list--${icon}`}>
      {items.map((x) => (
        <li key={x}>
          {icon === "check" ? <Check aria-hidden="true" /> : <X aria-hidden="true" />} {x}
        </li>
      ))}
    </ul>
  );
}

function ServiceDetailView({ s }: { s: ServiceDetail }) {
  const req = `/services/request?service=${encodeURIComponent(s.id)}`;
  return (
    <article className="svc-detail">
      <nav className="svc-crumbs" aria-label="Breadcrumb">
        <Link to="/services">Services</Link>
        {s.category && (
          <>
            {" / "}
            <Link to={`/services?category=${s.category.slug}`}>{s.category.name}</Link>
          </>
        )}
      </nav>
      <header className="svc-head">
        {s.imageUrl ? (
          <img className="svc-head__cover" src={s.imageUrl} alt="" />
        ) : (
          <span className="svc-head__icon" aria-hidden="true">
            <SsIcon name={s.icon} size={44} />
          </span>
        )}
        <div className="svc-head__text">
          <h1>{s.name}</h1>
          {s.summary && <p className="ss-lead">{s.summary}</p>}
          <div className="svc-card__meta">
            <span className="svc-tag">{priceText(s.pricing)}</span>
            {!s.requestable && <span className="svc-tag svc-tag--gray">{s.stateLabel}</span>}
            {s.duration && (
              <span className="svc-tag svc-tag--plain">
                <Clock aria-hidden="true" /> {s.duration}
              </span>
            )}
          </div>
          {s.pricing.note && <p className="ss-muted">{s.pricing.note}</p>}
          <div className="svc-actions">
            {s.actions.includes("request") && (
              <Link to={req} className="ss-btn ss-btn--primary">
                Request Service
              </Link>
            )}
            {s.actions.includes("book") && (
              <Link to={`/support/consultations?service=${encodeURIComponent(s.id)}`} className="ss-btn ss-btn--outline">
                Book Appointment
              </Link>
            )}
            {s.actions.includes("quote") && (
              <Link to={`${req}&kind=quote`} className="ss-btn ss-btn--outline">
                Request Quote
              </Link>
            )}
            {s.actions.includes("contact") && (
              <Link to="/support/contact" className="ss-btn ss-btn--outline">
                Contact Support
              </Link>
            )}
          </div>
        </div>
      </header>

      <div className="svc-body">
        <div className="svc-main">
          {s.description && (
            <section>
              <h2>About this service</h2>
              {s.description.split(/\n{2,}/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </section>
          )}
          {s.included.length > 0 && (
            <section>
              <h2>What is included</h2>
              <List items={s.included} icon="check" />
            </section>
          )}
          {s.excluded.length > 0 && (
            <section>
              <h2>What is not included</h2>
              <List items={s.excluded} icon="x" />
            </section>
          )}
          {(s.requirements || s.documents) && (
            <section>
              <h2>Requirements</h2>
              {s.requirements && <p>{s.requirements}</p>}
              {s.documents && <p className="ss-muted">Helpful documents: {s.documents}</p>}
            </section>
          )}
          {s.agreement && (
            <section>
              <h2>Customer agreement</h2>
              <p className="svc-agreement">{s.agreement}</p>
            </section>
          )}
          {s.faqs.length > 0 && (
            <section>
              <h2>Frequently asked questions</h2>
              {s.faqs.map((f) => (
                <details key={f.question} className="svc-faq">
                  <summary>{f.question}</summary>
                  <p>{f.answer}</p>
                </details>
              ))}
            </section>
          )}
        </div>
        <aside className="svc-aside" aria-label="Service details">
          <dl>
            {s.deliveryLabels.length > 0 && (
              <>
                <dt>
                  <Monitor aria-hidden="true" /> Delivery
                </dt>
                <dd>{s.deliveryLabels.join(", ")}</dd>
              </>
            )}
            {s.deviceLabels.length > 0 && (
              <>
                <dt>Supported devices</dt>
                <dd>{s.deviceLabels.join(", ")}</dd>
              </>
            )}
            <dt>
              <MapPin aria-hidden="true" /> Countries served
            </dt>
            <dd>{s.countries.length ? s.countries.join(", ") : "All countries we serve"}</dd>
            {s.languages.length > 0 && (
              <>
                <dt>
                  <Globe2 aria-hidden="true" /> Languages
                </dt>
                <dd>{s.languages.map((l) => ({ en: "English", fr: "Français", ht: "Kreyòl", es: "Español" })[l] ?? l).join(", ")}</dd>
              </>
            )}
            {s.availability && (
              <>
                <dt>Appointments</dt>
                <dd>{s.availability.label}</dd>
              </>
            )}
          </dl>
        </aside>
      </div>

      {s.related.length > 0 && (
        <section className="svc-section" aria-labelledby="svc-related">
          <h2 id="svc-related">Related services</h2>
          <div className="svc-grid">
            {s.related.map((r) => (
              <ServiceCardView key={r.id} s={r} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
