/**
 * Shared pieces of the Invitations & Recognition admin screens.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

import { qrMatrix, qrSvgPath } from "../../badges/qr";
import type { CampaignStatus, Certificate, Chart, Options, Stage } from "../../invitations/invitationsApi";
import { STAGE_LABEL } from "../../invitations/invitationsApi";

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  cancelled: "Cancelled",
  archived: "Archived",
};

export function StatusPill({ status }: { status: CampaignStatus }) {
  return <span className={`fir-pill fir-pill--${status}`}>{CAMPAIGN_STATUS_LABEL[status]}</span>;
}

export function StagePill({ stage }: { stage: Stage }) {
  return <span className={`fir-stage fir-stage--${stage}`}>{STAGE_LABEL[stage] ?? stage}</span>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fmm-dialog" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className={"fmm-dialog__box fir-dialog" + (wide ? " fir-dialog--wide" : "")}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="fmm-icon" onClick={onClose} aria-label="Close" autoFocus>
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="fmm-dialog__body">{children}</div>
      </div>
    </div>
  );
}

export function fmtDate(v?: string | null, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, opts);
}

export function Change({ value, label }: { value: number | null; label?: string }) {
  if (value === null) return <small className="fir-change fir-change--none">No earlier data to compare</small>;
  const up = value > 0;
  const flat = value === 0;
  return (
    <small className={"fir-change" + (flat ? "" : up ? " is-up" : " is-down")}>
      {flat ? "No change" : `${up ? "↑ +" : "↓ "}${value}%`}
      {label ? ` vs ${label}` : ""}
    </small>
  );
}

/* --------------------------------------------------------------- filters */

export interface Filters {
  year: string;
  from: string;
  to: string;
  branchId: string;
  departmentId: string;
  eventId: string;
  service: string;
  campaignId: string;
}

export const FILTER_KEYS: (keyof Filters)[] = ["year", "from", "to", "branchId", "departmentId", "eventId", "service", "campaignId"];

export function filtersFrom(params: URLSearchParams): Filters {
  const f = {} as Filters;
  for (const k of FILTER_KEYS) f[k] = params.get(k) ?? "";
  return f;
}

export function toQuery(f: Filters): Record<string, string | undefined> {
  const q: Record<string, string | undefined> = {};
  for (const k of FILTER_KEYS) if (f[k]) q[k] = f[k];
  if (q.from || q.to) delete q.year;
  return q;
}

export function FilterBar({ filters, options, onChange, campaigns }: { filters: Filters; options: Options | null; onChange: (patch: Partial<Filters>) => void; campaigns: { id: string; name: string }[] }) {
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => String(thisYear - i));
  const services = useMemo(() => {
    const b = options?.branches.find((x) => x.id === filters.branchId);
    return b ? b.services : Array.from(new Set((options?.branches ?? []).flatMap((x) => x.services)));
  }, [options, filters.branchId]);
  const custom = Boolean(filters.from || filters.to);
  return (
    <div className="fir-filters" role="group" aria-label="Filters">
      <select value={custom ? "custom" : filters.year || String(thisYear)} onChange={(e) => (e.target.value === "custom" ? onChange({ from: `${thisYear}-01-01`, to: new Date().toISOString().slice(0, 10), year: "" }) : onChange({ year: e.target.value, from: "", to: "" }))} aria-label="Year">
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
        <option value="custom">Custom dates…</option>
      </select>
      {custom && (
        <>
          <label className="fmm-date">
            <span>From</span>
            <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => onChange({ from: e.target.value })} />
          </label>
          <label className="fmm-date">
            <span>to</span>
            <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => onChange({ to: e.target.value })} />
          </label>
        </>
      )}
      {options && options.branches.length > 1 && (
        <select value={filters.branchId} onChange={(e) => onChange({ branchId: e.target.value, service: "" })} aria-label="Location">
          <option value="">All locations</option>
          {options.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      )}
      {options && options.departments.length > 0 && (
        <select value={filters.departmentId} onChange={(e) => onChange({ departmentId: e.target.value })} aria-label="Department or ministry">
          <option value="">All departments</option>
          {options.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      )}
      {options && options.events.length > 0 && (
        <select value={filters.eventId} onChange={(e) => onChange({ eventId: e.target.value })} aria-label="Event">
          <option value="">All events</option>
          {options.events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.title}
            </option>
          ))}
        </select>
      )}
      {services.length > 0 && (
        <select value={filters.service} onChange={(e) => onChange({ service: e.target.value })} aria-label="Service">
          <option value="">All services</option>
          {services.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      )}
      {campaigns.length > 0 && (
        <select value={filters.campaignId} onChange={(e) => onChange({ campaignId: e.target.value })} aria-label="Campaign">
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- chart */

const SERIES: { key: keyof Chart["series"]; label: string; color: string }[] = [
  { key: "invitationsSent", label: "Invitations sent", color: "#2563eb" },
  { key: "accepted", label: "Accepted", color: "#16a34a" },
  { key: "registrations", label: "Registrations", color: "#7c3aed" },
  { key: "guestsAttended", label: "Verified attendance", color: "#d4a017" },
  { key: "membershipRequests", label: "Membership requests", color: "#ea580c" },
  { key: "becameMembers", label: "Approved memberships", color: "#0f766e" },
];

function bucketLabel(b: string, unit: Chart["unit"]): string {
  if (unit === "year") return b;
  if (unit === "month") return new Date(`${b}-01T12:00:00Z`).toLocaleDateString(undefined, { month: "short" });
  return new Date(`${b}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Bars for one measure, a line for another (both chosen by the viewer). */
export function ActivityChart({ chart }: { chart: Chart }) {
  const [bar, setBar] = useState<keyof Chart["series"]>("accepted");
  const [line, setLine] = useState<keyof Chart["series"]>("guestsAttended");
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(280, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const h = 220;
  const pad = { l: 34, r: 10, t: 12, b: 26 };
  const n = chart.buckets.length || 1;
  const bars = chart.series[bar];
  const pts = chart.series[line];
  const max = Math.max(1, ...bars, ...pts);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / nice) * nice;
  const iw = width - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const x = (i: number) => pad.l + (iw / n) * (i + 0.5);
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const bw = Math.max(4, Math.min(34, (iw / n) * 0.6));
  const ticks = [0, top / 4, top / 2, (3 * top) / 4, top];
  const every = Math.ceil(n / Math.max(1, Math.floor(iw / 48)));
  const total = (k: keyof Chart["series"]) => chart.series[k].reduce((a, b) => a + b, 0);
  return (
    <div className="fir-chart">
      <div className="fir-chart__pick">
        <label>
          <span className="fir-swatch" style={{ background: SERIES.find((s) => s.key === bar)?.color }} /> Bars
          <select value={bar} onChange={(e) => setBar(e.target.value as keyof Chart["series"])}>
            {SERIES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} ({total(s.key)})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="fir-swatch fir-swatch--line" style={{ background: SERIES.find((s) => s.key === line)?.color }} /> Line
          <select value={line} onChange={(e) => setLine(e.target.value as keyof Chart["series"])}>
            {SERIES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} ({total(s.key)})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div ref={ref} className="fir-chart__plot">
        <svg width={width} height={h} role="img" aria-label={`${SERIES.find((s) => s.key === bar)?.label} and ${SERIES.find((s) => s.key === line)?.label} by ${chart.unit}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="#e8edf5" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#64748b">
                {Math.round(t)}
              </text>
            </g>
          ))}
          {bars.map((v, i) => (
            <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))} rx={3} fill={SERIES.find((s) => s.key === bar)?.color}>
              <title>{`${bucketLabel(chart.buckets[i], chart.unit)}: ${v}`}</title>
            </rect>
          ))}
          <polyline fill="none" stroke={SERIES.find((s) => s.key === line)?.color} strokeWidth={2.5} points={pts.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
          {pts.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r={3.5} fill="#fff" stroke={SERIES.find((s) => s.key === line)?.color} strokeWidth={2}>
              <title>{`${bucketLabel(chart.buckets[i], chart.unit)}: ${v}`}</title>
            </circle>
          ))}
          {chart.buckets.map((b, i) =>
            i % every === 0 ? (
              <text key={b} x={x(i)} y={h - 8} textAnchor="middle" fontSize="10" fill="#64748b">
                {bucketLabel(b, chart.unit)}
              </text>
            ) : null,
          )}
        </svg>
      </div>
      <table className="fo-sr">
        <caption>Invitation activity</caption>
        <thead>
          <tr>
            <th>Period</th>
            {SERIES.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.buckets.map((b, i) => (
            <tr key={b}>
              <td>{b}</td>
              {SERIES.map((s) => (
                <td key={s.key}>{chart.series[s.key][i]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ----------------------------------------------------------- certificate */

function esc(s: string): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/** Print (or save as PDF) a distinction certificate with its verification QR code. */
export function printCertificate(c: Certificate): boolean {
  const accent = /^#[0-9a-f]{6}$/i.test(c.accent) ? c.accent : "#b8901c";
  const m = qrMatrix(c.verifyUrl);
  const dim = m.length + 8;
  const qr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="110" height="110" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${qrSvgPath(m)}" fill="#0b1532"/></svg>`;
  const w = window.open("", "_blank", "width=1100,height=800");
  if (!w) return false;
  const logo = c.organization.logoUrl ? `<img class="logo" src="${esc(new URL(c.organization.logoUrl, window.location.origin).href)}" alt="">` : "";
  const date = c.awardedAt ? new Date(c.awardedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Certificate ${esc(c.certificateNumber)}</title>
<style>
 @page { size: A4 landscape; margin: 10mm; }
 body { margin: 0; font-family: Georgia, 'Times New Roman', serif; color: #0b1532; }
 .c { border: 10px double ${accent}; padding: 34px 48px; min-height: 160mm; position: relative; text-align: center; box-sizing: border-box; }
 .logo { width: 72px; height: 72px; object-fit: contain; }
 .org { font: 700 15px system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; margin-top: 6px; }
 h1 { font-size: 40px; margin: 22px 0 4px; color: ${accent}; letter-spacing: .04em; }
 .sub { font: 14px system-ui, sans-serif; color: #475569; }
 .name { font-size: 36px; margin: 18px 0 8px; border-bottom: 1px solid #cbd5e1; display: inline-block; padding: 0 30px 6px; }
 .title { font-size: 24px; margin: 8px 0; }
 .desc { font: 14px system-ui, sans-serif; color: #334155; }
 .foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; font: 12px system-ui, sans-serif; color: #334155; text-align: left; }
 .sig { border-top: 1px solid #0b1532; padding-top: 6px; min-width: 220px; }
 .qr { text-align: center; } .qr small { display: block; }
</style></head><body><div class="c">
${logo}<div class="org">${esc(c.organization.name)}</div>
<h1>Certificate of Distinction</h1>
<div class="sub">This certifies that</div>
<div class="name">${esc(c.memberName)}</div>
<div class="title">${esc(c.title)}</div>
${c.campaign ? `<div class="desc">${esc(c.campaign)}</div>` : ""}
${c.description ? `<div class="desc">${esc(c.description)}</div>` : ""}
<div class="foot">
 <div>${c.signatureName ? `<div class="sig">${esc(c.signatureName)}${c.signatureTitle ? `<br>${esc(c.signatureTitle)}` : ""}</div>` : ""}<p>Awarded ${esc(date)}</p></div>
 <div class="qr">${qr}<small>No. ${esc(c.certificateNumber)}</small><small>Scan to verify</small></div>
</div></div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
  return true;
}

export function tierOf(position: number): "gold" | "silver" | "bronze" | "" {
  return position === 1 ? "gold" : position === 2 ? "silver" : position === 3 ? "bronze" : "";
}
