/**
 * Support Admin Center dashboard — charts, quick actions, service management
 * and system status. Every number comes from the overview API (stored
 * records); nothing is estimated or invented.
 */

import { Link } from "react-router-dom";
import { Activity, Briefcase, CalendarCheck2, Headset, Layers, MonitorPlay, PenSquare, Plus, UserPlus } from "lucide-react";

import { Card, useAdminQuery } from "../support/components/SmParts";
import { ssAdminApi, type Cfg } from "../../services-support/ssApi";
import { SsIcon } from "../../services-support/ssIcons";
import { BASE, useSsAdmin } from "./SsAdmin";

const PALETTE = ["#1450c8", "#16a34a", "#f5b70f", "#7c3aed", "#0ea5e9", "#ef4444", "#94a3b8", "#f97316"];

function RequestsChart({ series }: { series: { date: string; count: number }[] }) {
  const W = 640;
  const H = 190;
  const P = { l: 30, r: 10, t: 10, b: 24 };
  const max = Math.max(4, ...series.map((s) => s.count));
  const step = series.length > 1 ? (W - P.l - P.r) / (series.length - 1) : 0;
  const x = (i: number) => P.l + i * step;
  const y = (v: number) => P.t + (H - P.t - P.b) * (1 - v / max);
  const line = series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s.count).toFixed(1)}`).join(" ");
  const area = series.length ? `${line} L${x(series.length - 1)},${H - P.b} L${x(0)},${H - P.b} Z` : "";
  const ticks = [0, Math.round(max / 2), max];
  const labelEvery = Math.max(1, Math.ceil(series.length / 6));
  const total = series.reduce((a, s) => a + s.count, 0);
  return (
    <figure className="fkss-chart" aria-label={`Requests per day: ${total} in total`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-hidden="true" preserveAspectRatio="none">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#e3e9f5" />
            <text x={P.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6b7690">
              {t}
            </text>
          </g>
        ))}
        {area && <path d={area} fill="rgba(20,80,200,0.12)" />}
        {line && <path d={line} fill="none" stroke="#1450c8" strokeWidth="2.5" strokeLinejoin="round" />}
        {series.map((s, i) =>
          i % labelEvery === 0 || i === series.length - 1 ? (
            <text key={s.date} x={x(i)} y={H - 6} textAnchor={i === series.length - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fill="#6b7690">
              {new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </text>
          ) : null,
        )}
      </svg>
      <figcaption className="fksm-muted">
        {total} request{total === 1 ? "" : "s"} in this period
      </figcaption>
    </figure>
  );
}

function CategoryDonut({ rows, total }: { rows: { label: string; count: number }[]; total: number }) {
  if (!total) return <p className="fksm-muted">No requests in this period.</p>;
  const R = 46;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const top = rows.slice(0, 7);
  const rest = rows.slice(7).reduce((a, r) => a + r.count, 0);
  const parts = rest ? [...top, { label: "Other", count: rest }] : top;
  return (
    <div className="fkss-donut">
      <svg viewBox="0 0 120 120" role="img" aria-label={`${total} requests by category`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="#eef2f8" strokeWidth="16" />
        {parts.map((p, i) => {
          const len = (p.count / total) * C;
          const el = (
            <circle key={p.label} cx="60" cy="60" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="16" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />
          );
          offset += len;
          return el;
        })}
        <text x="60" y="58" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0b1f4d">
          {total}
        </text>
        <text x="60" y="74" textAnchor="middle" fontSize="10" fill="#6b7690">
          Requests
        </text>
      </svg>
      <ul>
        {parts.map((p, i) => (
          <li key={p.label}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden="true" />
            <span>{p.label}</span>
            <b>{Math.round((p.count / total) * 100)}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SYS_LABEL: Record<string, string> = { operational: "Operational", degraded: "Degraded", down: "Failing", paused: "Paused", off: "Off" };

export function SsInsights({ insights }: { insights: Cfg | undefined }) {
  const { perms } = useSsAdmin();
  const catalog = useAdminQuery(() => ssAdminApi.catalog(), []);
  if (!insights) return null;
  const actions: { to: string; label: string; icon: typeof Plus; show: boolean }[] = [
    { to: `${BASE}/requests/new`, label: "Create Service Request", icon: Plus, show: Boolean(perms.create_request) },
    { to: `${BASE}/tickets/new`, label: "Create Support Ticket", icon: PenSquare, show: Boolean(perms.create_ticket) },
    { to: `${BASE}/appointments`, label: "Schedule Appointment", icon: CalendarCheck2, show: Boolean(perms.view) },
    { to: `${BASE}/services`, label: "Add / Manage Service", icon: Layers, show: Boolean(perms.view) },
    { to: `${BASE}/customers/new`, label: "Register Customer", icon: UserPlus, show: Boolean(perms.customers) },
    { to: `${BASE}/live`, label: "Live Operations Display", icon: MonitorPlay, show: Boolean(perms.view) },
  ];
  const cats = (catalog.data?.categories ?? []).filter((c) => c.active);
  return (
    <div className="fkss-insights">
      <div className="fkss-insights__row">
        <Card title="Requests Overview">
          <RequestsChart series={insights.series ?? []} />
        </Card>
        <Card title="Requests by Service Category">
          <CategoryDonut rows={insights.byCategory ?? []} total={insights.total ?? 0} />
        </Card>
        <Card title="Quick Actions">
          <div className="fkss-qa">
            {actions
              .filter((a) => a.show)
              .map((a, i) => (
                <Link key={a.to} to={a.to} className={i === 0 ? "is-primary" : ""}>
                  <a.icon size={17} aria-hidden="true" /> {a.label}
                </Link>
              ))}
          </div>
        </Card>
      </div>
      <div className="fkss-insights__row fkss-insights__row--2">
        <Card title="Service Management" action={<Link to={`${BASE}/services`}>Manage catalog</Link>}>
          {cats.length ? (
            <div className="fkss-svctiles">
              {cats.map((c) => (
                <Link key={c.id} to={`${BASE}/services`}>
                  <SsIcon name={c.icon} size={26} />
                  <b>{c.name}</b>
                  <small>
                    {c.services} service{c.services === 1 ? "" : "s"}
                  </small>
                </Link>
              ))}
            </div>
          ) : (
            <p className="fksm-muted">{catalog.loading ? "Loading…" : "No category yet."}</p>
          )}
        </Card>
        <Card title="System Status">
          <ul className="fkss-sys">
            {(insights.system ?? []).map((s: Cfg) => (
              <li key={s.key}>
                {s.key === "requests" ? <Briefcase size={17} aria-hidden="true" /> : s.key === "email" ? <Headset size={17} aria-hidden="true" /> : <Activity size={17} aria-hidden="true" />}
                <span>
                  <b>{s.label}</b>
                  <small>{s.detail}</small>
                </span>
                <em className={`fkss-sys__state fkss-sys__state--${s.state}`}>{SYS_LABEL[s.state] ?? s.state}</em>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
