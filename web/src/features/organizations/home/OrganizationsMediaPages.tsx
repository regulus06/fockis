/**
 * OrganizationsMediaPages.tsx
 *   /organizations/media            Community Media & Resources (filters, search, category, load more)
 *   /organizations/media/:mediaId   one media item: player / viewer, publisher, share, related
 *
 * Both read GET /church/org-home/media… — only public, published, processed
 * media whose organization distributed it to Fockis Organizations.
 */

import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Download, Search, Share2 } from "lucide-react";

import { getOrgHomeMedia, getOrgHomeMediaItem, type HomeMedia, type MediaDetail } from "../api/orgHomeApi";
import { PLATFORM_CATEGORIES, categoryInfo } from "../ui/orgTerminology";
import { OrgLogoBox, useOrgFonts } from "../ui/orgUi";
import { OrgPublicFooter, OrgPublicHeader } from "./OrgPublicChrome";
import { MediaCard, TypeBadge, assetUrl, mediaUrl, orgUrl, shareLink, useDate, useFlash } from "./MediaParts";
import ShareMediaDialog from "./ShareMediaDialog";
import { useOrgHomeText, type OrgHomeKey } from "./orgHomeText";
import "../ui/fockisOrgTheme.scss";
import "../styles/OrganizationsCommunityHome.scss";

const TABS: { id: string; key: OrgHomeKey }[] = [
  { id: "for_you", key: "forYou" },
  { id: "latest", key: "latest" },
  { id: "video", key: "videos" },
  { id: "photo", key: "photos" },
  { id: "audio", key: "audio" },
  { id: "document", key: "documents" },
];

export function OrganizationsMediaPage(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { tx, cat } = useOrgHomeText();
  const [params, setParams] = useSearchParams();
  const filter = TABS.some((t) => t.id === params.get("filter")) ? (params.get("filter") as string) : "latest";
  const category = PLATFORM_CATEGORIES.some((c) => c.id === params.get("category")) ? params.get("category") : null;
  const [q, setQ] = useState(params.get("q") ?? "");
  const [items, setItems] = useState<HomeMedia[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [nonce, setNonce] = useState(0);
  const sharing = params.get("share") === "1";

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    document.title = `${tx("communityMedia")} — Fockis Organizations`;
  }, [tx]);

  // First page whenever the filter, category or search changes (search is debounced).
  useEffect(() => {
    const c = new AbortController();
    const t = window.setTimeout(
      () => {
        setState("loading");
        getOrgHomeMedia({ filter, category, q: q.trim(), page: 1 }, c.signal)
          .then((r) => {
            if (c.signal.aborted) return;
            setItems(r.items);
            setPage(1);
            setHasMore(r.hasMore);
            setState("ready");
          })
          .catch(() => !c.signal.aborted && setState("error"));
      },
      q.trim() ? 300 : 0,
    );
    return () => {
      window.clearTimeout(t);
      c.abort();
    };
  }, [filter, category, q, nonce]);

  const more = async () => {
    try {
      const r = await getOrgHomeMedia({ filter, category, q: q.trim(), page: page + 1 });
      const seen = new Set(items.map((i) => i.id));
      setItems((x) => [...x, ...r.items.filter((i) => !seen.has(i.id))]);
      setPage((p) => p + 1);
      setHasMore(r.hasMore);
    } catch {
      setState("error");
    }
  };

  return (
    <div className="fo fxh">
      <OrgPublicHeader returnTo="/organizations/media" />
      <main className="fxh-main fxh-main--page">
        <div className="fxh-wrap">
          <section className="fxh-card" aria-labelledby="fxh-media-title">
            <header className="fxh-card__head">
              <div className="fxh-card__titles">
                <h1 id="fxh-media-title">{tx("communityMedia")}</h1>
                <p>{tx("communityMediaSub")}</p>
              </div>
              <div className="fxh-card__action">
                <button type="button" className="fxh-btn fxh-btn--primary fxh-btn--sm" onClick={() => set("share", "1")}>
                  + {tx("shareMedia")}
                </button>
              </div>
            </header>
            <div className="fxh-filters">
              <div className="fxh-tabs" role="tablist" aria-label={tx("communityMedia")}>
                {TABS.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={filter === t.id} className={filter === t.id ? "is-on" : ""} onClick={() => set("filter", t.id)}>
                    {tx(t.key)}
                  </button>
                ))}
              </div>
              <select className="fxh-select" value={category ?? ""} onChange={(e) => set("category", e.target.value || null)} aria-label={tx("categories")}>
                <option value="">{tx("allCategories")}</option>
                {PLATFORM_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {cat(c.id)}
                  </option>
                ))}
              </select>
              <label className="fxh-search fxh-search--sm">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    set("q", e.target.value.trim() || null);
                  }}
                  placeholder={tx("searchMedia")}
                  aria-label={tx("searchMedia")}
                  maxLength={80}
                />
              </label>
            </div>
            {state === "loading" ? (
              <div className="fxh-skels fxh-mgrid" aria-busy="true">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="fxh-skel" style={{ height: 220 }} />
                ))}
              </div>
            ) : state === "error" ? (
              <div className="fxh-state fxh-state--error" role="alert">
                <span>{tx("sectionError")}</span>
                <button type="button" className="fxh-btn fxh-btn--ghost fxh-btn--sm" onClick={() => setNonce((n) => n + 1)}>
                  {tx("retry")}
                </button>
              </div>
            ) : items.length === 0 ? (
              <p className="fxh-state">{tx("noMedia")}</p>
            ) : (
              <div className="fxh-mgrid">
                {items.map((m) => (
                  <MediaCard key={m.id} m={m} />
                ))}
              </div>
            )}
            {state === "ready" && hasMore && (
              <div className="fxh-center">
                <button type="button" className="fxh-btn fxh-btn--outline fxh-btn--sm" onClick={more}>
                  {tx("loadMore")}
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
      <OrgPublicFooter />
      {sharing && <ShareMediaDialog onClose={() => set("share", null)} />}
    </div>
  );
}

function Viewer({ m: raw }: { m: MediaDetail }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const m = { ...raw, fileUrl: assetUrl(raw.fileUrl) ?? "", thumbnailUrl: assetUrl(raw.thumbnailUrl) ?? "" };
  if (!m.fileUrl) return <div className="fxh-viewer fxh-viewer--empty">{tx("mediaGone")}</div>;
  if (m.mediaType === "video")
    return (
      <video className="fxh-viewer" src={m.fileUrl} poster={m.thumbnailUrl || undefined} controls preload="metadata" playsInline>
        <track kind="captions" />
      </video>
    );
  if (m.mediaType === "audio")
    return (
      <div className="fxh-viewer fxh-viewer--audio">
        {m.thumbnailUrl && <img src={m.thumbnailUrl} alt="" />}
        <audio src={m.fileUrl} controls preload="metadata" />
      </div>
    );
  if (m.mediaType === "photo") return <img className="fxh-viewer fxh-viewer--photo" src={m.fileUrl} alt={m.title} />;
  const pdf = /\.pdf($|\?)/i.test(m.fileUrl) || m.mimeType === "application/pdf";
  return (
    <div className="fxh-viewer fxh-viewer--doc">
      {pdf ? <iframe title={m.title} src={m.fileUrl} /> : m.thumbnailUrl ? <img src={m.thumbnailUrl} alt="" /> : null}
      <a className="fxh-btn fxh-btn--primary fxh-btn--sm" href={m.fileUrl} target="_blank" rel="noopener noreferrer">
        <Download aria-hidden="true" /> {tx("download")}
      </a>
    </div>
  );
}

export function OrganizationMediaDetailPage(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { mediaId = "" } = useParams();
  const { tx, cat } = useOrgHomeText();
  const fmt = useDate();
  const [m, setM] = useState<MediaDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "error">("loading");
  const [flash, setFlash] = useFlash();

  useEffect(() => {
    const c = new AbortController();
    setState("loading");
    getOrgHomeMediaItem(mediaId, c.signal)
      .then((r) => {
        if (c.signal.aborted) return;
        setM(r);
        setState("ready");
      })
      .catch((e: { status?: number }) => !c.signal.aborted && setState(e?.status === 404 ? "gone" : "error"));
    return () => c.abort();
  }, [mediaId]);

  useEffect(() => {
    if (m) document.title = `${m.title} — Fockis Organizations`;
  }, [m]);

  return (
    <div className="fo fxh">
      <OrgPublicHeader returnTo={mediaUrl(mediaId)} />
      <main className="fxh-main fxh-main--page">
        <div className="fxh-wrap">
          <Link to="/organizations/media" className="fxh-back">
            <ArrowLeft aria-hidden="true" /> {tx("communityMedia")}
          </Link>
          {state === "loading" ? (
            <div className="fxh-skel" style={{ height: 420 }} aria-busy="true" />
          ) : state !== "ready" || !m ? (
            <div className="fxh-card fxh-state" role="alert">
              {state === "gone" ? tx("mediaGone") : tx("sectionError")}
            </div>
          ) : (
            <div className="fxh-detail">
              <article className="fxh-card fxh-detail__main">
                <Viewer m={m} />
                <div className="fxh-detail__meta">
                  <TypeBadge type={m.mediaType} />
                  {m.publisher && <span className="fxh-tag">{cat(m.publisher.category)}</span>}
                  {m.category && <span className="fxh-tag fxh-tag--plain">{m.category.replace(/_/g, " ")}</span>}
                </div>
                <h1>{m.title}</h1>
                <p className="fxh-muted">
                  {tx("published")} {fmt(m.publishedAt)}
                  {m.speaker ? ` · ${m.speaker}` : ""}
                </p>
                {m.description && <p className="fxh-detail__desc">{m.description}</p>}
                <div className="fxh-detail__actions">
                  <button
                    type="button"
                    className="fxh-btn fxh-btn--outline fxh-btn--sm"
                    onClick={async () => (await shareLink(mediaUrl(m.id), m.title)) === "copied" && setFlash(tx("linkCopied"))}
                  >
                    <Share2 aria-hidden="true" /> {tx("share")}
                  </button>
                  <Link to="/support/submit-ticket" className="fxh-btn fxh-btn--ghost fxh-btn--sm">
                    {tx("reportContent")}
                  </Link>
                  {flash && (
                    <span className="fxh-flash" role="status">
                      {flash}
                    </span>
                  )}
                </div>
              </article>
              <aside className="fxh-detail__side">
                {m.publisher && (
                  <div className="fxh-card fxh-detail__pub">
                    <OrgLogoBox name={m.publisher.name} url={m.publisher.logoUrl || null} icon={categoryInfo(m.publisher.type).icon} className="fxh-org__logo" />
                    <strong>{m.publisher.name}</strong>
                    <Link to={orgUrl(m.publisher.id)} className="fxh-btn fxh-btn--primary fxh-btn--sm">
                      {tx("visitOrg")} <ArrowRight aria-hidden="true" />
                    </Link>
                  </div>
                )}
                {m.related.length > 0 && (
                  <div className="fxh-card">
                    <h2 className="fxh-detail__h2">{tx("related")}</h2>
                    <div className="fxh-detail__related">
                      {m.related.map((r) => (
                        <MediaCard key={r.id} m={r} compact />
                      ))}
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}
        </div>
      </main>
      <OrgPublicFooter />
    </div>
  );
}
