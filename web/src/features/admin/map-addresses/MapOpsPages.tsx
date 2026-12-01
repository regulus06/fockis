import { useState } from "react";
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, CheckCircle2, Clock3, Globe2, History, MapPinned, ShieldCheck, ToggleLeft, TriangleAlert, XCircle } from "lucide-react";

import { useAdminNotificationStore } from "../store/adminNotificationStore";
import { Card, Pager, Pill, SmEmpty, SmError, SmLoading, formatDateTime, timeAgo, useAdminQuery, type Tone } from "../support/components/SmParts";
import { adminError } from "../support/supportAdminApi";
import AddressReviewMap from "./AddressReviewMap";
import MapDeliveryRoutes from "./MapDeliveryPages";
import { mapOpsAdminApi, type AdminReportDetail, type ReportStatus, type Stage } from "./mapOpsAdminApi";
import "../support/styles/SupportMod.scss";
import "./AddressVerification.scss";

/* ============================================================================
   ADMIN · MAPS
   /admin/map                  overview (real counts only)
   /admin/map/reports(/:id)    road & map reports — review, verify, resolve
   /admin/map/availability     which features work where (Super Admin edits)
   /admin/map/delivery/*       Fockis Delivery: orders, zones, couriers (MapDeliveryPages)
============================================================================ */

const STAGE_TONE: Record<Stage, Tone> = { disabled: "gray", internal: "purple", beta: "amber", public: "green", suspended: "red" };
const REPORT_TONE: Record<ReportStatus, Tone> = { reported: "amber", under_review: "purple", verified: "red", resolved: "green", expired: "gray", rejected: "gray" };
const REPORT_TABS: Array<[string, string]> = [
  ["open", "Waiting"],
  ["verified", "Verified"],
  ["resolved", "Resolved"],
  ["expired", "Expired"],
  ["rejected", "Not confirmed"],
];
const HISTORY: Record<string, string> = {
  reported: "Reported",
  start_review: "Put under review",
  verify: "Verified",
  reject: "Not confirmed",
  resolve: "Resolved",
  extend: "Extended",
  expired: "Expired",
  resolved: "Closed by the community",
};
const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString());

/* ---------------------------------------------------------------- overview */

function OverviewPage() {
  const q = useAdminQuery(() => mapOpsAdminApi.overview(), []);
  if (q.loading && !q.data) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  const d = q.data!;
  const s = d.stats;
  const tiles: Array<[string, string, Tone, string | null]> = [
    ["Smart Addresses", n(s.addresses), "blue", d.can.addresses ? "/admin/map/addresses" : null],
    ["Verified addresses", n(s.addressesVerified), "green", d.can.addresses ? "/admin/map/addresses?status=verified" : null],
    ["Addresses to verify", n(s.addressesPending), "amber", d.can.addresses ? "/admin/map/addresses" : null],
    ["Community places on the map", n(s.placesApproved), "blue", d.can.addresses ? "/admin/map/places?status=approved" : null],
    ["Place submissions waiting", n(s.placesPending), "amber", d.can.addresses ? "/admin/map/places" : null],
    ["Road reports waiting", n(s.reports.open), "amber", d.can.reports ? "/admin/map/reports" : null],
    ["Verified road reports (active)", n(s.reports.verified), "red", d.can.reports ? "/admin/map/reports?status=verified" : null],
    ["Saved routes", n(s.savedRoutes), "teal", null],
  ];
  const dl = d.delivery;
  if (d.can.delivery && dl)
    tiles.push(
      ["Open deliveries", n(dl.active), "amber", "/admin/map/delivery"],
      ["Delivered", n(dl.delivered), "green", "/admin/map/delivery?status=delivered"],
      ["Active delivery zones", n(dl.zonesActive), "blue", "/admin/map/delivery/zones"],
      ["Approved couriers", `${n(dl.couriersApproved)} · ${n(dl.couriersOnline)} online`, "teal", "/admin/map/delivery/couriers?status=approved"],
      ["Courier applications waiting", n(dl.applicationsPending), "amber", "/admin/map/delivery/couriers"],
    );
  return (
    <div className="fksm-stack">
      <Card title="Maps overview" icon={<MapPinned size={20} />}>
        <p className="fksm-muted fkav-intro">Counts come from the database right now. A dash means that record type isn't available on this server.</p>
        <div className="fkmo-stats">
          {tiles.map(([label, value, tone, to]) =>
            to ? (
              <Link key={label} to={to} className={`fkmo-stat fkmo-stat--${tone}`}>
                <b>{value}</b>
                <span>{label}</span>
              </Link>
            ) : (
              <div key={label} className={`fkmo-stat fkmo-stat--${tone}`}>
                <b>{value}</b>
                <span>{label}</span>
              </div>
            ),
          )}
        </div>
        <p className="fksm-muted fkmo-note">Not tracked yet (shown nowhere as zero): {d.notTracked.join(", ")}.</p>
      </Card>
      <Card
        title="Feature availability — Haiti"
        icon={<Globe2 size={20} />}
        action={
          d.can.availability ? (
            <Link to="/admin/map/availability" className="fksm-btn fksm-btn--secondary fksm-btn--sm">
              {d.can.manageAvailability ? "Manage" : "View details"}
            </Link>
          ) : null
        }
      >
        <ul className="fkmo-features">
          {d.haiti.map((f) => (
            <li key={f.feature}>
              <span>{f.label}</span>
              <Pill tone={STAGE_TONE[f.stage]}>{f.stageLabel}</Pill>
              <small className="fksm-muted">{f.source === "default" ? "default" : f.source === "country" ? "set for Haiti" : f.source.replace(":", ": ")}</small>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- reports */

function ReportsQueue() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "open";
  const page = Number(params.get("page")) || 1;
  const list = useAdminQuery(() => mapOpsAdminApi.reports({ status, page }), [status, page]);
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (!v) next.delete(k);
    else next.set(k, v);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const c = list.data?.counts;
  const count = (k: string) => (c ? (k === "open" ? c.open : (c as Record<string, number>)[k]) : undefined);
  return (
    <Card title="Road & map reports" icon={<TriangleAlert size={20} />}>
      <p className="fksm-muted fkav-intro">
        Blocked and flooded roads, accidents, missing roads and wrong street names sent by people. On the map, unchecked reports show as “Community reported”; verify the ones
        you can confirm, resolve them when the problem is gone. Road conditions expire automatically. Reporters are never shown publicly.
      </p>
      <div className="fksm-tabs" role="tablist" aria-label="Status">
        {REPORT_TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? "is-active" : ""} onClick={() => set("status", k === "open" ? null : k)}>
            {label}
            {count(k) !== undefined && <span className={`fkav-count${k === "open" && count(k) ? " is-hot" : ""}`}>{count(k)!.toLocaleString()}</span>}
          </button>
        ))}
      </div>
      {list.loading && !list.data ? (
        <SmLoading />
      ) : list.error ? (
        <SmError message={list.error} onRetry={list.refetch} />
      ) : !list.data?.items.length ? (
        <SmEmpty icon={<TriangleAlert size={24} />} title="No reports here" text={status === "open" ? "New reports appear here as soon as someone sends one." : undefined} />
      ) : (
        <>
          <div className="fksm-table-wrap">
            <table className="fksm-table fksm-table--cards">
              <thead>
                <tr>
                  <th>Problem</th>
                  <th>Location</th>
                  <th>Confirmed</th>
                  <th>Reported</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((r) => (
                  <tr key={r.id} className="is-clickable" onClick={() => navigate(`/admin/map/reports/${r.id}`)}>
                    <td>
                      <span className="fksm-subject">
                        <strong>{r.label}</strong>
                        <span>{r.roadName || r.description.slice(0, 80)}</span>
                      </span>
                    </td>
                    <td>{[r.commune, r.department, r.countryCode].filter(Boolean).join(", ") || `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`}</td>
                    <td>
                      {r.confirmations} · <span className="fksm-muted">{r.gone} gone</span>
                    </td>
                    <td className="fksm-date">{timeAgo(r.reportedAt)}</td>
                    <td>
                      <Pill tone={REPORT_TONE[r.status]}>{r.statusLabel}</Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={list.data.page} hasMore={list.data.page * list.data.pageSize < list.data.total} total={list.data.total} onPage={(p) => set("page", String(p))} />
        </>
      )}
    </Card>
  );
}

function ReportDetailPage() {
  const { id = "" } = useParams();
  const q = useAdminQuery(() => mapOpsAdminApi.report(id), [id]);
  const canModerate = useAdminQuery(() => mapOpsAdminApi.reports({ status: "open", page: 1 }).then((r) => r.canModerate).catch(() => false), []);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [note, setNote] = useState("");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState("");
  const [r, setR] = useState<AdminReportDetail | null>(null);
  const d = r ?? q.data;
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  const active = ["reported", "under_review", "verified"].includes(d.status);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      const next = await mapOpsAdminApi.review(d.id, { action, note: note.trim() || undefined, ...extra });
      setR(next);
      setNote("");
      toast("success", action === "verify" ? "Verified — shown on the map as verified." : action === "reject" ? "Marked as not confirmed — the reporter was told." : action === "resolve" ? "Resolved — removed from the map." : "Saved.");
    } catch (e) {
      toast("error", adminError(e, "That didn't work."));
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="fksm fkav">
      <Link to="/admin/map/reports" className="fksm-link">
        <ArrowLeft size={16} /> All reports
      </Link>
      <div className="fkav-detail">
        <div className="fksm-stack">
          <Card title={d.label} icon={<TriangleAlert size={20} />} action={<Pill tone={REPORT_TONE[d.status]}>{d.statusLabel}</Pill>}>
            <AddressReviewMap
              address={{
                label: d.label,
                latitude: d.lat,
                longitude: d.lon,
                nearby: d.nearby.map((x) => ({ latitude: x.lat, longitude: x.lon, status: x.status === "verified" ? "rejected" : "pending", distanceM: 0, label: `${x.label} (${x.statusLabel})` })),
              }}
            />
            <dl className="fkav-facts fkmo-facts">
              <dt>Where</dt>
              <dd>{[d.roadName, d.commune, d.department, d.countryCode].filter(Boolean).join(", ") || "—"}</dd>
              <dt>Coordinates</dt>
              <dd>
                {d.lat.toFixed(6)}, {d.lon.toFixed(6)}
                {d.accuracyM ? ` (GPS ±${d.accuracyM} m)` : " (pin)"}
              </dd>
              <dt>Details</dt>
              <dd>{d.description || "—"}</dd>
              <dt>Reported</dt>
              <dd>{formatDateTime(d.reportedAt)}</dd>
              <dt>Shown until</dt>
              <dd>{d.expiresAt ? formatDateTime(d.expiresAt) : "Until resolved"}</dd>
              <dt>Community</dt>
              <dd>
                {d.confirmations} confirmed it · {d.gone} said it's gone
              </dd>
              <dt>Reporter (staff only)</dt>
              <dd>{d.reporter}</dd>
            </dl>
          </Card>
          <Card title="History" icon={<History size={18} />}>
            <ul className="fkmo-history">
              {d.history.map((h, i) => (
                <li key={i}>
                  <b>{HISTORY[h.action] ?? h.action}</b> <span className="fksm-muted">{formatDateTime(h.at)}</span>
                  {h.by && <span className="fksm-muted"> · {h.by}</span>}
                  {h.note && <p>{h.note}</p>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <Card title="Decision" icon={<ShieldCheck size={18} />}>
          {!canModerate.data ? (
            <p className="fksm-muted">You can view reports but not moderate them (needs “Moderate Road &amp; Map Reports”).</p>
          ) : !active ? (
            <p className="fksm-muted">This report is closed ({d.statusLabel}). People can send a new report if the problem comes back.</p>
          ) : (
            <div className="fksm-stack">
              <label className="fksm-field">
                <span>Note {d.status !== "verified" ? "(required to mark as not confirmed; sent to the reporter)" : "(optional)"}</span>
                <textarea className="fksm-input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              {d.status === "reported" && (
                <button type="button" className="fksm-btn fksm-btn--secondary" disabled={Boolean(busy)} onClick={() => void act("start_review")}>
                  <Clock3 size={16} /> Put under review
                </button>
              )}
              {d.status !== "verified" && (
                <button type="button" className="fksm-btn fksm-btn--primary" disabled={Boolean(busy)} onClick={() => void act("verify")}>
                  <BadgeCheck size={16} /> Verify
                </button>
              )}
              <button type="button" className="fksm-btn fksm-btn--success" disabled={Boolean(busy)} onClick={() => void act("resolve")}>
                <CheckCircle2 size={16} /> Resolved — remove from the map
              </button>
              <button type="button" className="fksm-btn fksm-btn--danger-ghost" disabled={Boolean(busy) || note.trim().length < 3} onClick={() => void act("reject")}>
                <XCircle size={16} /> Not confirmed
              </button>
              <div className="fksm-row">
                <select className="fksm-select" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Extend by">
                  {[6, 24, 72, 168, 720].map((h) => (
                    <option key={h} value={h}>
                      {h < 24 ? `${h} hours` : `${h / 24} day${h === 24 ? "" : "s"}`}
                    </option>
                  ))}
                </select>
                <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={Boolean(busy)} onClick={() => void act("extend", { hours })}>
                  Extend
                </button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- availability */

function AvailabilityPage() {
  const q = useAdminQuery(() => mapOpsAdminApi.availability(), []);
  const toast = useAdminNotificationStore((s) => s.pushToast);
  const [form, setForm] = useState({ countryCode: "HT", regionKind: "", regionName: "", feature: "map", stage: "public" as Stage, message: "" });
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<typeof q.data>(null);
  const d = data ?? q.data;
  if (q.loading && !d) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  const feat = d.features.find((f) => f.feature === form.feature);
  const allowed = d.stages.filter((s) => feat?.implemented || s.stage === "disabled" || s.stage === "internal");
  const save = async () => {
    setBusy(true);
    try {
      setData(await mapOpsAdminApi.setAvailability({ ...form, regionKind: form.regionName ? form.regionKind : "", countryCode: form.countryCode.toUpperCase() }));
      toast("success", "Availability saved.");
    } catch (e) {
      toast("error", adminError(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    if (!window.confirm("Remove this setting? The wider area's setting (or the default) applies again.")) return;
    try {
      setData(await mapOpsAdminApi.clearAvailability(id));
      toast("success", "Setting removed.");
    } catch (e) {
      toast("error", adminError(e, "Couldn't remove it."));
    }
  };
  return (
    <div className="fksm-stack">
      <Card title="Feature availability" icon={<ToggleLeft size={20} />}>
        <p className="fksm-muted fkav-intro">
          Turn each Maps feature on or off by country, department or commune. The most specific setting wins (commune, then department, then country). Internal testing is visible to
          Maps staff only. Features that aren't built yet can only be disabled or in internal testing.
        </p>
        <div className="fksm-table-wrap">
          <table className="fksm-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Built</th>
                <th>Default</th>
              </tr>
            </thead>
            <tbody>
              {d.features.map((f) => (
                <tr key={f.feature}>
                  <td>{f.label}</td>
                  <td>{f.implemented ? <Pill tone="green">Yes</Pill> : <Pill tone="gray">Not yet</Pill>}</td>
                  <td>
                    <Pill tone={STAGE_TONE[f.defaultStage]}>{d.stages.find((s) => s.stage === f.defaultStage)?.label}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Settings" icon={<Globe2 size={20} />}>
        {!d.settings.length ? (
          <p className="fksm-muted">No settings yet — every feature uses its default.</p>
        ) : (
          <div className="fksm-table-wrap">
            <table className="fksm-table">
              <thead>
                <tr>
                  <th>Where</th>
                  <th>Feature</th>
                  <th>Stage</th>
                  <th>Public message</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.settings.map((x) => (
                  <tr key={x.id}>
                    <td>
                      {x.countryCode}
                      {x.region ? ` · ${x.region.replace(":", ": ")}` : ""}
                    </td>
                    <td>{d.features.find((f) => f.feature === x.feature)?.label ?? x.feature}</td>
                    <td>
                      <Pill tone={STAGE_TONE[x.stage]}>{d.stages.find((s) => s.stage === x.stage)?.label}</Pill>
                    </td>
                    <td>{x.message || <span className="fksm-muted">—</span>}</td>
                    <td>
                      {d.canManage && (
                        <button type="button" className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm" onClick={() => void remove(x.id)}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {d.canManage ? (
        <Card title="Change availability" icon={<ToggleLeft size={20} />}>
          <div className="fkmo-form">
            <label className="fksm-field">
              <span>Country code</span>
              <input className="fksm-input" maxLength={2} value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} />
            </label>
            <label className="fksm-field">
              <span>Area</span>
              <select className="fksm-select" value={form.regionKind} onChange={(e) => setForm({ ...form, regionKind: e.target.value, regionName: "" })}>
                <option value="">Whole country</option>
                <option value="department">A department</option>
                <option value="commune">A commune</option>
              </select>
            </label>
            {form.regionKind === "department" && form.countryCode === "HT" && (
              <label className="fksm-field">
                <span>Department</span>
                <select className="fksm-select" value={form.regionName} onChange={(e) => setForm({ ...form, regionName: e.target.value })}>
                  <option value="">Choose…</option>
                  {d.haitiDepartments.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            )}
            {(form.regionKind === "commune" || (form.regionKind === "department" && form.countryCode !== "HT")) && (
              <label className="fksm-field">
                <span>{form.regionKind === "commune" ? "Commune (as the map names it, e.g. Ouanaminthe)" : "Department"}</span>
                <input className="fksm-input" maxLength={100} value={form.regionName} onChange={(e) => setForm({ ...form, regionName: e.target.value })} />
              </label>
            )}
            <label className="fksm-field">
              <span>Feature</span>
              <select className="fksm-select" value={form.feature} onChange={(e) => setForm({ ...form, feature: e.target.value, stage: d.features.find((f) => f.feature === e.target.value)?.implemented ? form.stage : "disabled" })}>
                {d.features.map((f) => (
                  <option key={f.feature} value={f.feature}>
                    {f.label}
                    {f.implemented ? "" : " (not built yet)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="fksm-field">
              <span>Stage</span>
              <select className="fksm-select" value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value as Stage })}>
                {allowed.map((s) => (
                  <option key={s.stage} value={s.stage}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="fksm-field fkmo-wide">
              <span>Public message (optional — shown to people, e.g. maintenance notice)</span>
              <input className="fksm-input" maxLength={300} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
            </label>
          </div>
          <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy || form.countryCode.length !== 2 || (Boolean(form.regionKind) && !form.regionName.trim())} onClick={() => void save()}>
            Save
          </button>
        </Card>
      ) : (
        <p className="fksm-muted">Only the Super Admin can change availability.</p>
      )}
    </div>
  );
}

export default function MapOpsRoutes() {
  return (
    <div className="fksm fkav fkmo">
      <Routes>
        <Route index element={<OverviewPage />} />
        <Route path="reports" element={<ReportsQueue />} />
        <Route path="reports/:id" element={<ReportDetailPage />} />
        <Route path="availability" element={<AvailabilityPage />} />
        <Route path="delivery/*" element={<MapDeliveryRoutes />} />
      </Routes>
    </div>
  );
}
