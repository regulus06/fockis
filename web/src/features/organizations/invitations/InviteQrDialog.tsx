/**
 * InviteQrDialog — one invitation link: copy, share, open, QR code (PNG, SVG)
 * and a branded printable card (print or save as PDF from the browser).
 * The QR code encodes the real /invite/:token address.
 */

import { useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, Printer, Share2, X } from "lucide-react";

import { download, downloadPng, siteOrigin, svgMarkup } from "../admin/members/InvitePanel";
import type { InviteLink } from "./invitationsApi";

export function inviteUrl(link: InviteLink): string {
  // Running locally: share the live address so a phone can open it.
  return `${siteOrigin().origin}${link.path}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/** Printable card in a new window: organization branding, campaign, QR and code. */
export function printInviteCard(link: InviteLink, organization: { name: string; logoUrl?: string | null }, heading?: string) {
  const url = inviteUrl(link);
  const qr = svgMarkup(url, 520);
  const w = window.open("", "_blank", "width=720,height=900");
  if (!w) return false;
  const logo = organization.logoUrl ? `<img class="logo" src="${esc(new URL(organization.logoUrl, window.location.origin).href)}" alt="">` : "";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(organization.name)} — invitation</title>
<style>
  @page { size: A5; margin: 12mm; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0b1532; margin: 0; }
  .card { border: 2px solid #0b1532; border-radius: 18px; padding: 28px; text-align: center; max-width: 520px; margin: 0 auto; }
  .logo { width: 64px; height: 64px; object-fit: contain; border-radius: 12px; }
  h1 { font-size: 24px; margin: 10px 0 4px; }
  h2 { font-size: 17px; margin: 0 0 16px; color: #b8901c; font-weight: 700; }
  .qr svg { width: 260px; height: 260px; }
  .code { font: 700 20px ui-monospace, Menlo, monospace; letter-spacing: .18em; margin: 10px 0 2px; }
  p { margin: 6px 0; font-size: 13px; color: #334155; }
  .url { font-size: 11px; color: #64748b; word-break: break-all; }
  .bar { height: 6px; border-radius: 6px; background: linear-gradient(90deg,#0b1532,#2563eb 60%,#d4af37); margin-bottom: 18px; }
</style></head><body>
<div class="card"><div class="bar"></div>${logo}
<h1>${esc(organization.name)}</h1>
${heading ? `<h2>${esc(heading)}</h2>` : ""}
<div class="qr">${qr}</div>
<p>Scan to accept the invitation — no account needed.</p>
<div class="code">${esc(link.code)}</div>
<p>Invitation code</p>
<p class="url">${esc(url)}</p>
</div>
<script>window.onload=function(){setTimeout(function(){window.print()},250)}</script>
</body></html>`);
  w.document.close();
  return true;
}

export default function InviteQrDialog({
  link,
  organization,
  title,
  onClose,
}: {
  link: InviteLink;
  organization: { name: string; logoUrl?: string | null };
  title: string;
  onClose: () => void;
}) {
  const url = inviteUrl(link);
  const [copied, setCopied] = useState<"" | "link" | "code">("");
  const [error, setError] = useState("");
  const large = useMemo(() => svgMarkup(url, 260), [url]);
  const fileBase = `${organization.name} ${link.campaign?.name ?? ""} ${link.member?.name ?? ""} invite`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "invite";
  const heading = link.campaign?.name ?? (link.member ? `Invited by ${link.member.name.split(" ")[0]}` : undefined);

  async function copy(text: string, what: "link" | "code") {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Copy didn't work in this browser. Select the text and copy it.");
    }
  }

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${organization.name} invitation`, text: heading ? `${heading} — ${organization.name}` : `Join us at ${organization.name}`, url });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }
    await copy(url, "link");
  }

  return (
    <div className="fmm-dialog" role="dialog" aria-modal="true" aria-labelledby="fir-qr-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="fmm-dialog__box fmm-dialog__box--qr">
        <header>
          <h2 id="fir-qr-title">{title}</h2>
          <button type="button" className="fmm-icon" onClick={onClose} aria-label="Close" autoFocus>
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="fmm-qr" dangerouslySetInnerHTML={{ __html: large }} />
        <p className="fir-code">
          Code <strong>{link.code}</strong>
          <button type="button" className="fmm-icon" onClick={() => void copy(link.code, "code")} aria-label="Copy the code">
            {copied === "code" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </button>
        </p>
        <label className="fmm-invite__link">
          <span className="fo-sr">Invitation link</span>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="fmm-icon" onClick={() => void copy(url, "link")} aria-label="Copy link">
            {copied === "link" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </button>
        </label>
        {siteOrigin().local && <small className="fmm-muted">Running locally: the link and QR code point to the live Fockis website.</small>}
        {error && (
          <small className="fmm-error" role="alert">
            {error}
          </small>
        )}
        <div className="fmm-dialog__actions fir-wrap">
          <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => void share()}>
            <Share2 aria-hidden="true" /> Share
          </button>
          <a className="fo-btn fo-btn--secondary fo-btn--sm" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden="true" /> Open
          </a>
          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => void downloadPng(url, `${fileBase}.png`).catch(() => setError("The PNG could not be created in this browser. Try SVG."))}>
            <Download aria-hidden="true" /> PNG
          </button>
          <button
            type="button"
            className="fo-btn fo-btn--secondary fo-btn--sm"
            onClick={() => {
              const href = URL.createObjectURL(new Blob([svgMarkup(url, 1024)], { type: "image/svg+xml" }));
              download(`${fileBase}.svg`, href);
              window.setTimeout(() => URL.revokeObjectURL(href), 1000);
            }}
          >
            <Download aria-hidden="true" /> SVG
          </button>
          <button
            type="button"
            className="fo-btn fo-btn--secondary fo-btn--sm"
            onClick={() => {
              if (!printInviteCard(link, organization, heading)) setError("Allow pop-ups to print the card (or save it as PDF).");
            }}
          >
            <Printer aria-hidden="true" /> Print / PDF
          </button>
        </div>
        <p className="fmm-muted">Opening the link is counted separately and never counts as an invitation or attendance.</p>
      </div>
    </div>
  );
}
