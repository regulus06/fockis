/**
 * MediaParts.tsx — media cards, share and "more options" used by the
 * Organizations homepage, the Media page and the media detail page.
 * Cards show thumbnails only (no video or audio is loaded or autoplayed).
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Headphones, Image as ImageIcon, MoreHorizontal, Play, Share2 } from "lucide-react";

import type { HomeMedia } from "../api/orgHomeApi";
import { mediaUrl as assetUrl } from "../api/dashboardApi";
import { OrgLogoBox } from "../ui/orgUi";
import { categoryInfo } from "../ui/orgTerminology";
import { useOrgHomeText, type OrgHomeKey } from "./orgHomeText";

export const mediaUrl = (id: string) => `/organizations/media/${encodeURIComponent(id)}`;
export { assetUrl };
export const orgUrl = (id: string) => `/organizations/${encodeURIComponent(id)}`;

const TYPE_KEY: Record<string, OrgHomeKey> = { video: "typeVideo", photo: "typePhoto", audio: "typeAudio", document: "typeDocument" };
export const TYPE_ICON = { video: Play, photo: ImageIcon, audio: Headphones, document: FileText } as const;

export function duration(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function useDate() {
  const { locale } = useOrgHomeText();
  return (iso: string | null, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat(locale, opts).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleDateString();
    }
  };
}

/** Native share sheet when the device has one, otherwise copy the link. Returns true when copied. */
export async function shareLink(path: string, title: string): Promise<"shared" | "copied" | "failed"> {
  const url = new URL(path, window.location.origin).toString();
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title, url });
      return "shared";
    }
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return "failed";
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/** Short "Link copied" message near the control that triggered it. */
export function useFlash(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState("");
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    msg,
    (m: string) => {
      setMsg(m);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMsg(""), 2200);
    },
  ];
}

export function TypeBadge({ type }: { type: string }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const k = TYPE_KEY[type];
  return <span className={`fxh-badge fxh-badge--${type}`}>{k ? tx(k) : type}</span>;
}

export function MediaThumb({ m, size = "md" }: { m: HomeMedia; size?: "md" | "lg" }): React.JSX.Element {
  const Icon = TYPE_ICON[m.mediaType as keyof typeof TYPE_ICON] ?? FileText;
  const d = duration(m.durationSeconds);
  return (
    <span className={`fxh-thumb fxh-thumb--${size}`}>
      {m.thumbnailUrl ? (
        <img src={assetUrl(m.thumbnailUrl) ?? ""} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="fxh-thumb__ph" aria-hidden="true">
          <Icon />
        </span>
      )}
      <TypeBadge type={m.mediaType} />
      {d && <span className="fxh-thumb__dur">{d}</span>}
      {m.mediaType === "video" && m.thumbnailUrl && (
        <span className="fxh-thumb__play" aria-hidden="true">
          <Play />
        </span>
      )}
    </span>
  );
}

function MoreMenu({ m, onCopied }: { m: HomeMedia; onCopied: () => void }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="fxh-more" ref={ref}>
      <button type="button" className="fxh-icon-btn" aria-label={tx("moreOptions")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal aria-hidden="true" />
      </button>
      {open && (
        <div className="fxh-more__menu" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              setOpen(false);
              try {
                await navigator.clipboard.writeText(new URL(mediaUrl(m.id), window.location.origin).toString());
                onCopied();
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {tx("copyLink")}
          </button>
          {m.publisher && (
            <Link role="menuitem" to={orgUrl(m.publisher.id)} onClick={() => setOpen(false)}>
              {tx("visitPublisher")}
            </Link>
          )}
          <Link role="menuitem" to={`/support/submit-ticket`} onClick={() => setOpen(false)}>
            {tx("reportContent")}
          </Link>
        </div>
      )}
    </div>
  );
}

/** A media card: thumbnail, type, duration, title, publisher, date and actions. */
export function MediaCard({ m, compact = false }: { m: HomeMedia; compact?: boolean }): React.JSX.Element {
  const { tx } = useOrgHomeText();
  const fmt = useDate();
  const [flash, setFlash] = useFlash();
  const cat = m.publisher ? categoryInfo(m.publisher.type) : null;
  return (
    <article className={"fxh-mcard" + (compact ? " fxh-mcard--compact" : "")}>
      <Link to={mediaUrl(m.id)} className="fxh-mcard__link" aria-label={m.title}>
        <MediaThumb m={m} />
      </Link>
      <div className="fxh-mcard__body">
        <Link to={mediaUrl(m.id)} className="fxh-mcard__title">
          {m.title}
        </Link>
        {m.publisher && (
          <Link to={orgUrl(m.publisher.id)} className="fxh-mcard__pub">
            {!compact && <OrgLogoBox name={m.publisher.name} url={m.publisher.logoUrl || null} icon={cat?.icon} className="fxh-mcard__logo" />}
            <span>{m.publisher.name}</span>
          </Link>
        )}
        {!compact && (
          <div className="fxh-mcard__foot">
            <span className="fxh-mcard__date">{fmt(m.publishedAt)}</span>
            <span className="fxh-mcard__actions">
              <button
                type="button"
                className="fxh-icon-btn"
                aria-label={tx("share")}
                onClick={async () => {
                  const r = await shareLink(mediaUrl(m.id), m.title);
                  if (r === "copied") setFlash(tx("linkCopied"));
                }}
              >
                <Share2 aria-hidden="true" />
              </button>
              <MoreMenu m={m} onCopied={() => setFlash(tx("linkCopied"))} />
            </span>
          </div>
        )}
        {flash && (
          <span className="fxh-flash" role="status">
            {flash}
          </span>
        )}
      </div>
    </article>
  );
}
