/**
 * DemoApps.tsx — the creation form, administration dashboard, portal and
 * features views of a demo model. Local state only: nothing is sent to the
 * Fockis API, and "Reset Demo" restores the sample data.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CalendarDays, Check, CheckCircle2, Clock, LayoutGrid, Plus, Settings, Sparkles, Trash2 } from "lucide-react";

import { CHART_LABELS, SHARED_FEATURES, type DemoModel } from "./showcaseData";
import { Art } from "./ShowcaseParts";
import { useShowcaseText } from "./showcaseText";

/* ============================================================================
   Creation form
============================================================================ */

const PALETTES = [
  ["#0965cb", "#071d49"],
  ["#0f766e", "#0b2e2b"],
  ["#be185d", "#3f0a24"],
  ["#c2410c", "#3b1606"],
  ["#4f46e5", "#0b0a2e"],
  ["#15803d", "#052e16"],
];

export function DemoCreate({ m }: { m: DemoModel }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const steps = [...m.create.map((s) => s.title), tx("colors"), tx("previewConfig")];
  const [i, setI] = useState(0);
  const [vals, setVals] = useState<Record<string, string | string[]>>({});
  const [palette, setPalette] = useState(0);
  const [features, setFeatures] = useState<string[]>(SHARED_FEATURES.slice(0, 6));
  const [done, setDone] = useState(false);
  const preview: DemoModel = { ...m, color: PALETTES[palette][0], colorDark: PALETTES[palette][1], org: { ...m.org, name: String(vals.name || m.org.name) } };
  const set = (k: string, v: string | string[]) => setVals((x) => ({ ...x, [k]: v }));

  if (done)
    return (
      <div className="fkdx-panel fkdx-done">
        <CheckCircle2 aria-hidden="true" />
        <h2>{tx("created")}</h2>
        <p>{tx("createdText")}</p>
        <ul>
          <li>
            <b>{preview.org.name}</b> · {String(vals.type ?? vals.ntype ?? vals.btype ?? m.types[0])}
          </li>
          <li>{features.length} features on</li>
        </ul>
        <div className="fkdx-row">
          <Link to="/organizations/new" className="fksc-btn fksc-btn--gold">
            {tx("createReal")}
          </Link>
          <button type="button" className="fksc-btn fksc-btn--ghost" onClick={() => (setDone(false), setI(0))}>
            {tx("restart")}
          </button>
        </div>
      </div>
    );

  const step = m.create[i];
  return (
    <div className="fkdx-panel">
      <ol className="fkdx-steps" aria-label={tx("creationForm")}>
        {steps.map((s, n) => (
          <li key={s} className={n === i ? "is-on" : n < i ? "is-done" : ""}>
            <button type="button" onClick={() => setI(n)}>
              <b>{n < i ? <Check aria-hidden="true" /> : n + 1}</b>
              <span>{s}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="fkdx-create">
        <div className="fkdx-form">
          {step ? (
            <>
              <h2>{step.title}</h2>
              <div className="fkdx-grid">
                {step.fields.map((f) => (
                  <label key={f.key} className={f.type === "textarea" || f.type === "multi" ? "fkdx-wide" : ""}>
                    <span>{f.label}</span>
                    {f.type === "select" ? (
                      <select value={String(vals[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)}>
                        <option value="">—</option>
                        {f.options?.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : f.type === "multi" ? (
                      <span className="fkdx-chips">
                        {f.options?.map((o) => {
                          const cur = (vals[f.key] as string[]) ?? [];
                          const on = cur.includes(o);
                          return (
                            <button key={o} type="button" aria-pressed={on} className={on ? "is-on" : ""} onClick={() => set(f.key, on ? cur.filter((x) => x !== o) : [...cur, o])}>
                              {on && <Check aria-hidden="true" />} {o}
                            </button>
                          );
                        })}
                      </span>
                    ) : f.type === "textarea" ? (
                      <textarea rows={3} placeholder={f.placeholder} value={String(vals[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} />
                    ) : (
                      <input type={f.type} placeholder={f.placeholder} value={String(vals[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} />
                    )}
                  </label>
                ))}
              </div>
            </>
          ) : i === m.create.length ? (
            <>
              <h2>{tx("colors")}</h2>
              <div className="fkdx-palettes">
                {PALETTES.map(([a, b], n) => (
                  <button key={a} type="button" aria-pressed={palette === n} className={palette === n ? "is-on" : ""} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} onClick={() => setPalette(n)} aria-label={`Palette ${n + 1}`} />
                ))}
              </div>
              <h3>{tx("sampleFeatures")}</h3>
              <div className="fkdx-chips">
                {[...SHARED_FEATURES, ...m.features.planned.map((p) => `${p} (planned)`)].map((f) => {
                  const on = features.includes(f);
                  return (
                    <button key={f} type="button" aria-pressed={on} className={on ? "is-on" : ""} onClick={() => setFeatures(on ? features.filter((x) => x !== f) : [...features, f])}>
                      {on && <Check aria-hidden="true" />} {f}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <h2>{tx("previewConfig")}</h2>
              <dl className="fkdx-summary">
                {Object.entries(vals).map(([k, v]) => (
                  <div key={k}>
                    <dt>{m.create.flatMap((s) => s.fields).find((f) => f.key === k)?.label ?? k}</dt>
                    <dd>{Array.isArray(v) ? v.join(", ") : v || "—"}</dd>
                  </div>
                ))}
                <div>
                  <dt>Features</dt>
                  <dd>{features.join(", ")}</dd>
                </div>
              </dl>
            </>
          )}
          <div className="fkdx-row">
            <button type="button" className="fksc-btn fksc-btn--ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
              {tx("back")}
            </button>
            {i < steps.length - 1 ? (
              <button type="button" className="fksc-btn fksc-btn--primary" onClick={() => setI(i + 1)}>
                {tx("continue")}
              </button>
            ) : (
              <button type="button" className="fksc-btn fksc-btn--gold" onClick={() => setDone(true)}>
                {tx("finish")}
              </button>
            )}
          </div>
          <p className="fkdx-note">{tx("simulated")}</p>
        </div>
        <aside className="fkdx-preview" aria-label={tx("previewConfig")} style={{ ["--a" as string]: preview.color, ["--b" as string]: preview.colorDark }}>
          <div className="fkdx-preview__bar">
            <span className="fkds-logo">{preview.org.initials}</span>
            <b>{preview.org.name}</b>
          </div>
          <Art m={preview} seed={2} className="fkdx-preview__hero" />
          <div className="fkdx-preview__pages">
            {m.pages.slice(0, 6).map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ============================================================================
   Administration dashboard
============================================================================ */

export function DemoAdmin({ m, simulate }: { m: DemoModel; simulate: (what: string) => void }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const [mod, setMod] = useState(m.admin.modules[0]);
  const [rows, setRows] = useState(m.admin.table.rows);
  const [notes, setNotes] = useState(m.admin.notifications);
  const max = Math.max(...m.admin.chart.values);
  const addRow = () => setRows((r) => [[...m.admin.table.rows[r.length % m.admin.table.rows.length].map((c, i) => (i === 0 ? `${c} (copy)` : c))], ...r]);
  return (
    <div className="fkdx-admin">
      <aside className="fkdx-admin__nav" aria-label={tx("adminDashboard")}>
        <div className="fkdx-admin__org">
          <span className="fkds-logo" style={{ background: m.color }}>{m.org.initials}</span>
          <b>{m.org.name}</b>
        </div>
        {m.admin.modules.map((x) => (
          <button key={x} type="button" className={x === mod ? "is-on" : ""} onClick={() => setMod(x)}>
            <LayoutGrid aria-hidden="true" /> {x}
          </button>
        ))}
        <button type="button" className={mod === "__settings" ? "is-on" : ""} onClick={() => setMod("__settings")}>
          <Settings aria-hidden="true" /> {tx("settings")}
        </button>
      </aside>
      <div className="fkdx-admin__main">
        <header className="fkdx-admin__head">
          <h2>{mod === "__settings" ? tx("settings") : mod}</h2>
          <div className="fkdx-row">
            {m.admin.quick.slice(0, 2).map((q) => (
              <button key={q} type="button" className="fksc-btn fksc-btn--primary fksc-btn--sm" onClick={() => simulate(q)}>
                <Plus aria-hidden="true" /> {q}
              </button>
            ))}
          </div>
        </header>
        {mod === "__settings" ? (
          <div className="fkdx-card fkdx-settings">
            {["Public website visible", "Accept membership applications", "Email notifications", "Online giving / payments (demo: off)"].map((s, n) => (
              <label key={s}>
                <input type="checkbox" defaultChecked={n < 3} onChange={() => simulate(`Setting: ${s}`)} /> {s}
              </label>
            ))}
          </div>
        ) : (
          <>
            {mod === m.admin.modules[0] && (
              <div className="fkdx-stats">
                {m.admin.stats.map((s) => (
                  <div key={s.label} className="fkdx-card">
                    <small>{s.label}</small>
                    <strong>{s.value}</strong>
                    <span>{s.delta}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="fkdx-admin__grid">
              <div className="fkdx-card">
                <h3>{m.admin.chart.label}</h3>
                <div className="fkdx-chart" role="img" aria-label={`${m.admin.chart.label}: ${m.admin.chart.values.join(", ")}`}>
                  {m.admin.chart.values.map((v, n) => (
                    <div key={n}>
                      <span style={{ height: `${Math.round((v / max) * 100)}%`, background: m.color }} />
                      <small>{CHART_LABELS[n]}</small>
                    </div>
                  ))}
                </div>
              </div>
              <div className="fkdx-card">
                <h3>
                  <Bell aria-hidden="true" /> {tx("notifications")}
                </h3>
                <ul className="fkdx-list">
                  {notes.map((n) => (
                    <li key={n}>
                      <span>{n}</span>
                      <button type="button" className="fksc-iconbtn" aria-label="Dismiss" onClick={() => setNotes(notes.filter((x) => x !== n))}>
                        <Check aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="fkdx-card fkdx-wide">
                <header className="fkdx-row fkdx-row--between">
                  <h3>{m.admin.table.title}</h3>
                  <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" onClick={addRow}>
                    <Plus aria-hidden="true" /> {tx("addRow")}
                  </button>
                </header>
                <div className="fkds-table">
                  <table>
                    <thead>
                      <tr>
                        {m.admin.table.columns.map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, n) => (
                        <tr key={n}>
                          {r.map((c, j) => (
                            <td key={j}>{c}</td>
                          ))}
                          <td>
                            <button type="button" className="fksc-iconbtn" aria-label="Remove" onClick={() => setRows(rows.filter((_, k) => k !== n))}>
                              <Trash2 aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="fkdx-card">
                <h3>
                  <CalendarDays aria-hidden="true" /> {tx("calendar")}
                </h3>
                <ul className="fkdx-list">
                  {m.admin.calendar.map((c) => (
                    <li key={c.title}>
                      <Clock aria-hidden="true" />
                      <span>
                        <b>{c.when}</b> {c.title}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="fkdx-card">
                <h3>
                  <Sparkles aria-hidden="true" /> {tx("quickActions")}
                </h3>
                <div className="fkdx-quick">
                  {m.admin.quick.map((q) => (
                    <button key={q} type="button" onClick={() => simulate(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
        <p className="fkdx-note">{tx("fictional")}</p>
      </div>
    </div>
  );
}

/* ============================================================================
   Portal
============================================================================ */

export function DemoPortal({ m, simulate }: { m: DemoModel; simulate: (what: string) => void }): React.JSX.Element {
  const { tx } = useShowcaseText();
  return (
    <div className="fkdx-panel fkdx-portal" style={{ ["--a" as string]: m.color, ["--b" as string]: m.colorDark }}>
      <header className="fkdx-portal__head">
        <span className="fkds-logo">{m.org.initials}</span>
        <div>
          <small>{m.portalName}</small>
          <h2>{m.portal.greeting}</h2>
        </div>
      </header>
      <div className="fkdx-portal__grid">
        {m.portal.cards.map((c) => (
          <div key={c.title} className="fkdx-card">
            <h3>{c.title}</h3>
            <ul className="fkdx-list">
              {c.items.map((x) => (
                <li key={x}>
                  <span>{x}</span>
                  <button type="button" className="fksc-btn fksc-btn--ghost fksc-btn--sm" onClick={() => simulate(x)}>
                    Open
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="fkdx-note">{tx("fictional")}</p>
    </div>
  );
}

/* ============================================================================
   Features
============================================================================ */

export function DemoFeatures({ m }: { m: DemoModel }): React.JSX.Element {
  const { tx } = useShowcaseText();
  return (
    <div className="fkdx-panel fkdx-features">
      <div className="fkdx-card">
        <h3>{tx("available")}</h3>
        <ul className="fkdx-checks">
          {m.features.available.map((f) => (
            <li key={f}>
              <Check aria-hidden="true" /> {f}
            </li>
          ))}
        </ul>
      </div>
      <div className="fkdx-card">
        <h3>{tx("planned")}</h3>
        {m.features.planned.length ? (
          <ul className="fkdx-checks fkdx-checks--planned">
            {m.features.planned.map((f) => (
              <li key={f}>
                <Clock aria-hidden="true" /> {f}
              </li>
            ))}
          </ul>
        ) : (
          <p className="fkdx-note">—</p>
        )}
      </div>
      <div className="fkdx-card fkdx-wide">
        <h3>{tx("shared")}</h3>
        <ul className="fkdx-checks fkdx-checks--cols">
          {SHARED_FEATURES.map((f) => (
            <li key={f}>
              <Check aria-hidden="true" /> {f}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
