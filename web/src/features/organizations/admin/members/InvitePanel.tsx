/**
 * InvitePanel — "Invite people to join": the organization's membership
 * registration link (/organizations/:id/join) with copy, share, open and a
 * working QR code (view, download PNG / SVG).
 *
 * The link uses this site's address. When the page runs on a developer's
 * computer (localhost), the shared link and QR code point to the live Fockis
 * website instead, so a phone that scans it can actually open it.
 */

import { useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, Link2, QrCode, Share2, X } from "lucide-react";

import { qrMatrix, qrSvgPath } from "../../badges/qr";

const LIVE_SITE = String(import.meta.env.VITE_PUBLIC_SITE_URL || "https://www.fockis.com").replace(/\/+$/, "");

export function siteOrigin(): { origin: string; local: boolean } {
  if (typeof window === "undefined") return { origin: LIVE_SITE, local: false };
  const host = window.location.hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host.endsWith(".local");
  return { origin: local ? LIVE_SITE : window.location.origin, local };
}

export function joinLinkFor(organizationId: string): string {
  return `${siteOrigin().origin}/organizations/${encodeURIComponent(organizationId)}/join`;
}

export function svgMarkup(text: string, size: number): string {
  const m = qrMatrix(text);
  const dim = m.length + 8;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="#fff"/><path d="${qrSvgPath(m)}" fill="#0b1532"/></svg>`
  );
}

export function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadPng(text: string, fileName: string) {
  const svg = svgMarkup(text, 1024);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("QR image failed"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, 1024, 1024);
    download(fileName, canvas.toDataURL("image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function InvitePanel({ organizationId, organizationName }: { organizationId: string; organizationName: string }) {
  const link = joinLinkFor(organizationId);
  const { local } = siteOrigin();
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState("");
  const preview = useMemo(() => svgMarkup(link, 84), [link]);
  const large = useMemo(() => svgMarkup(link, 280), [link]);
  const fileBase = (organizationName || "organization").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "organization";

  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy didn't work in this browser. Select the link and copy it.");
    }
  }

  async function share() {
    setError("");
    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${organizationName}`, text: `Become a member of ${organizationName} on Fockis.`, url: link });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }
    await copy();
  }

  return (
    <section className="fmm-invite" aria-labelledby="fmm-invite-title">
      <span className="fmm-invite__icon" aria-hidden="true">
        <Link2 />
      </span>
      <div className="fmm-invite__main">
        <h2 id="fmm-invite-title">Invite People to Join</h2>
        <p>Share your organization's membership registration link.</p>
        <div className="fmm-invite__row">
          <label className="fmm-invite__link">
            <span className="fo-sr">Membership registration link</span>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="fmm-icon" onClick={() => void copy()} aria-label="Copy link">
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </button>
          </label>
          <div className="fmm-invite__actions">
            <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void copy()}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy Link"}
            </button>
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void share()}>
              <Share2 aria-hidden="true" /> Share
            </button>
            <a className="fo-btn fo-btn--secondary fo-btn--sm" href={link} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> Open
            </a>
            <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setQrOpen(true)}>
              <QrCode aria-hidden="true" /> QR Code
            </button>
          </div>
        </div>
        {local && <small className="fmm-muted">Running locally: the link and QR code point to the live Fockis website.</small>}
        {error && (
          <small className="fmm-error" role="alert">
            {error}
          </small>
        )}
      </div>
      <button type="button" className="fmm-invite__qr" onClick={() => setQrOpen(true)} aria-label="Show the QR code">
        <span dangerouslySetInnerHTML={{ __html: preview }} />
      </button>

      {qrOpen && (
        <div className="fmm-dialog" role="dialog" aria-modal="true" aria-labelledby="fmm-qr-title" onKeyDown={(e) => e.key === "Escape" && setQrOpen(false)}>
          <div className="fmm-dialog__box fmm-dialog__box--qr">
            <header>
              <h2 id="fmm-qr-title">Membership QR code</h2>
              <button type="button" className="fmm-icon" onClick={() => setQrOpen(false)} aria-label="Close" autoFocus>
                <X aria-hidden="true" />
              </button>
            </header>
            <div className="fmm-qr" dangerouslySetInnerHTML={{ __html: large }} />
            <p className="fmm-muted">Scanning opens the registration page for {organizationName}.</p>
            <code className="fmm-qr__url">{link}</code>
            <div className="fmm-dialog__actions">
              <button type="button" className="fo-btn fo-btn--primary" onClick={() => void downloadPng(link, `${fileBase}-join-qr.png`)}>
                <Download aria-hidden="true" /> Download PNG
              </button>
              <button
                type="button"
                className="fo-btn fo-btn--secondary"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([svgMarkup(link, 1024)], { type: "image/svg+xml" }));
                  download(`${fileBase}-join-qr.svg`, url);
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                <Download aria-hidden="true" /> Download SVG
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
