import { useEffect, useRef, useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, Compass, Crosshair, Landmark, Loader2, MapPin, ThumbsDown, ThumbsUp, TriangleAlert, X } from "lucide-react";

import { categoryGlyph, refreshPublicPlaces, selectPublicPlace } from "../MapCanvas";
import { plusCode } from "../geo";
import { categoryLabel, mapsApi, REPORT_CATEGORIES, type ReportCategory, type RoadReport } from "../mapsApi";
import { getMap, useMaps } from "../mapsStore";
import { startGps } from "../navigation";

/* ============================================================================
   EXPLORE · PLACES & LANDMARKS · REPORT A PROBLEM
   Reports are shown as "Community reported" until a Fockis reviewer
   verifies them; the people who send them are never shown.
============================================================================ */

const st = () => useMaps.getState();
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** Loads which features work in the chosen country (and hides the others). */
export async function loadFeatures(cc: string) {
  try {
    const r = await mapsApi.availability(cc);
    st().set({ features: r.features });
  } catch {
    // Older API without availability: keep what was already live, keep unbuilt features hidden.
    st().set({ features: null });
  }
}

/** Is a feature usable here? Unknown (older API) = only the features that were already live. */
export function featureOn(features: ReturnType<typeof st>["features"], key: string, liveBefore: boolean) {
  if (!features) return liveBefore;
  return Boolean(features[key]?.available);
}

/* ---------------------------------------------------------------- explore */

export function ExplorePanel({ categories, onPick }: { categories: Array<{ key: string; label: string }>; onPick: (key: string) => void }) {
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Explore">
      <header className="fkm-card__head">
        <Compass size={22} className="fkm-accent" />
        <h2>Explore nearby</h2>
        <button type="button" className="fkm-icon" onClick={() => st().set({ view: "map" })} aria-label="Close">
          <X size={20} />
        </button>
      </header>
      <p className="fkm-muted">Places from the map data around the middle of the map. Zoom in for more.</p>
      <div className="fkm-explore">
        {categories.map((c) => (
          <button key={c.key} type="button" onClick={() => onPick(c.key)}>
            {c.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Approved community places and landmarks in view (real records only). */
export function LandmarksPanel() {
  const places = useMaps((s) => s.publicPlaces);
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Places and landmarks">
      <header className="fkm-card__head">
        <Landmark size={22} className="fkm-accent" />
        <h2>Places &amp; landmarks</h2>
        <button type="button" className="fkm-icon" onClick={() => st().set({ view: "map" })} aria-label="Close">
          <X size={20} />
        </button>
      </header>
      {!places.length ? (
        <p className="fkm-muted">No places added by the community are in view. Zoom in on a town, or add a place that's missing.</p>
      ) : (
        <ul className="fkm-list">
          {places.slice(0, 60).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="fkm-list__item"
                onClick={() => {
                  selectPublicPlace(p);
                  st().set({ view: "map" });
                  getMap()?.flyTo({ center: [p.longitude, p.latitude], zoom: 18 });
                }}
              >
                <span className="fkm-list__glyph" aria-hidden="true">
                  {categoryGlyph(p.category)}
                </span>
                <span>
                  <strong>{p.name}</strong>
                  <small>{[categoryLabel(p.category), p.neighborhood || p.commune].filter(Boolean).join(" · ")}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- reports */

/** Opens the report form with the pin at a spot, my GPS position, or the middle of the map. */
export function startReport(at?: { lat: number; lon: number }) {
  const map = getMap();
  const s = st();
  if (s.features && s.features.road_reports && !s.features.road_reports.available) {
    s.toast(s.features.road_reports.message || "Reporting problems isn't available in this area yet.", "info");
    return;
  }
  const point = at ?? (s.me ? { lat: s.me.lat, lon: s.me.lon } : map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : null);
  if (!point) return s.toast("Move the map to the problem first.", "info");
  s.set({
    view: "map",
    selected: null,
    selectedReport: null,
    poi: null,
    mobileSheet: "half",
    editor: { purpose: "report", lat: point.lat, lon: point.lon, captureMethod: !at && s.me ? "gps" : "pin", accuracyM: !at && s.me ? Math.round(s.me.accuracy) : 0 },
  });
  map?.flyTo({ center: [point.lon, point.lat], zoom: Math.max(16, map.getZoom()) });
}

const DURATIONS: Array<[string, number | null]> = [
  ["I don't know", null],
  ["A few hours", 6],
  ["About a day", 24],
  ["A few days", 72],
  ["About a week", 168],
  ["About a month", 720],
];

export function ReportEditor() {
  const editor = useMaps((s) => s.editor)!;
  const country = useMaps((s) => s.country);
  const [category, setCategory] = useState<ReportCategory | "">("");
  const [description, setDescription] = useState("");
  const [roadName, setRoadName] = useState("");
  const [hours, setHours] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const condition = REPORT_CATEGORIES.find(([c]) => c === category)?.[2] ?? false;

  const useGps = async () => {
    setLocating(true);
    const ok = await startGps();
    setLocating(false);
    const me = st().me;
    if (!ok || !me) return setError(st().geoError || "Your location isn't available. Put the pin on the map instead.");
    st().set({ editor: { ...editor, lat: me.lat, lon: me.lon, captureMethod: "gps", accuracyM: Math.round(me.accuracy) }, following: false });
    getMap()?.flyTo({ center: [me.lon, me.lat], zoom: 17 });
  };

  const send = async () => {
    setError("");
    if (!category) return setError("Choose what kind of problem it is.");
    if (category === "other" && description.trim().length < 10) return setError("Describe the problem in a sentence.");
    setSaving(true);
    try {
      const r = await mapsApi.addRoadReport({
        category,
        lat: Number(editor.lat.toFixed(6)),
        lon: Number(editor.lon.toFixed(6)),
        accuracyM: editor.captureMethod === "gps" ? editor.accuracyM : undefined,
        description: description.trim(),
        roadName: roadName.trim(),
        expectedHours: condition ? hours : null,
        countryCode: country,
      });
      st().set({ editor: null, selectedReport: r.report });
      st().toast(r.merged ? "Someone already reported this here — we added your confirmation. Thank you!" : "Thank you! Your report is on the map as “Community reported” until it's checked.", "success");
      refreshPublicPlaces();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the report.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="fkm-card fkm-editor" aria-label="Report a problem">
      <header className="fkm-card__head">
        <TriangleAlert size={22} className="fkm-accent fkm-accent--warn" />
        <h2>Report a problem</h2>
        <button type="button" className="fkm-icon" onClick={() => st().set({ editor: null })} aria-label="Cancel">
          <X size={20} />
        </button>
      </header>
      <div className="fkm-editor__scroll">
        <div className="fkm-step">
          <b>1</b>
          <div>
            <strong>Put the pin where the problem is</strong>
            <p className="fkm-muted">Tap the map or drag the pin.</p>
            <div className="fkm-pinbox">
              <span>
                <small>Plus Code</small>
                <strong>{plusCode(editor.lat, editor.lon)}</strong>
              </span>
              <span>
                <small>Coordinates</small>
                <strong>
                  {editor.lat.toFixed(5)}, {editor.lon.toFixed(5)}
                </strong>
              </span>
            </div>
            <div className="fkm-row">
              <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" onClick={() => void useGps()} disabled={locating}>
                {locating ? <Loader2 size={16} className="fkm-spin" /> : <Crosshair size={16} />} I'm here now
              </button>
              {editor.captureMethod === "gps" && editor.accuracyM ? <span className="fkm-muted fkm-small">GPS accuracy ±{editor.accuracyM} m</span> : null}
            </div>
          </div>
        </div>
        <div className="fkm-step">
          <b>2</b>
          <div>
            <strong>What's the problem?</strong>
            <div className="fkm-reportcats" role="radiogroup" aria-label="Problem">
              {REPORT_CATEGORIES.map(([c, label, cond]) => (
                <button key={c} type="button" role="radio" aria-checked={category === c} className={`${category === c ? "is-on" : ""} ${cond ? "is-condition" : ""}`} onClick={() => setCategory(c)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="fkm-step">
          <b>3</b>
          <div className="fkm-fields">
            <label className="fkm-field fkm-field--wide">
              Road or street <span className="fkm-optional">optional</span>
              <input value={roadName} onChange={(e) => setRoadName(e.target.value)} maxLength={120} placeholder="Route Nationale 6" />
            </label>
            {condition && (
              <label className="fkm-field fkm-field--wide">
                How long will it last?
                <select value={hours === null ? "" : String(hours)} onChange={(e) => setHours(e.target.value ? Number(e.target.value) : null)}>
                  {DURATIONS.map(([t, h]) => (
                    <option key={t} value={h === null ? "" : h}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="fkm-field fkm-field--wide">
              Details {category === "other" ? "" : <span className="fkm-optional">optional</span>}
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} rows={3} placeholder="Water covers the road after the bridge; motorcycles can't pass." />
              <small className="fkm-muted">{description.length}/600 · Don't include names or phone numbers.</small>
            </label>
          </div>
        </div>
      </div>
      <p className="fkm-editor__review">
        <BadgeCheck size={16} aria-hidden="true" /> Your name is never shown with the report. It appears as “Community reported” until Fockis checks it.
      </p>
      {error && (
        <p className="fkm-error" role="alert">
          <AlertTriangle size={16} /> {error}
        </p>
      )}
      <button type="button" className="fkm-btn fkm-btn--primary fkm-btn--block" onClick={() => void send()} disabled={saving}>
        {saving ? <Loader2 size={18} className="fkm-spin" /> : <TriangleAlert size={18} />} Send report
      </button>
    </section>
  );
}

export function ReportDetail({ report }: { report: RoadReport }) {
  const [busy, setBusy] = useState("");
  const [r, setR] = useState(report);
  useEffect(() => setR(report), [report]);
  const vote = async (v: "confirm" | "gone") => {
    setBusy(v);
    try {
      const next = await mapsApi.voteRoadReport(r.id, v);
      setR(next);
      st().toast(v === "confirm" ? "Thanks — you confirmed it's still there." : "Thanks — we noted it's no longer there.", "success");
      refreshPublicPlaces();
    } catch (e) {
      st().toast(e instanceof Error ? e.message : "That didn't work.", "error");
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="fkm-card fkm-reportcard" aria-label={r.label}>
      <header className="fkm-card__head">
        <TriangleAlert size={22} className={`fkm-accent ${r.verified ? "fkm-accent--bad" : "fkm-accent--warn"}`} />
        <h2>{r.label}</h2>
        <button type="button" className="fkm-icon" onClick={() => st().set({ selectedReport: null })} aria-label="Close">
          <X size={20} />
        </button>
      </header>
      <p>
        <span className={`fkm-vbadge ${r.verified ? "is-verified" : "is-pending"}`}>{r.statusLabel}</span>
        {r.roadName && <span className="fkm-muted"> · {r.roadName}</span>}
      </p>
      {!r.verified && <p className="fkm-muted fkm-small">Reported by the community and not checked yet. Conditions may be different — drive carefully.</p>}
      {r.description && <p>{r.description}</p>}
      <dl className="fkm-rfacts">
        <div>
          <dt>Reported</dt>
          <dd>{when(r.reportedAt)}</dd>
        </div>
        {r.expiresAt && (
          <div>
            <dt>Shown until</dt>
            <dd>{when(r.expiresAt)}</dd>
          </div>
        )}
        <div>
          <dt>Confirmed by</dt>
          <dd>
            {r.confirmations} {r.confirmations === 1 ? "person" : "people"}
          </dd>
        </div>
      </dl>
      {r.mine ? (
        <p className="fkm-muted fkm-small">
          <MapPin size={14} /> You sent this report.{r.reviewNote ? ` Reviewer's note: ${r.reviewNote}` : ""}
        </p>
      ) : (
        <div className="fkm-row">
          <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" disabled={Boolean(busy) || r.confirmedByMe} onClick={() => void vote("confirm")}>
            {busy === "confirm" ? <Loader2 size={16} className="fkm-spin" /> : <ThumbsUp size={16} />} {r.confirmedByMe ? "You confirmed" : "Still there"}
          </button>
          <button type="button" className="fkm-btn fkm-btn--outline fkm-btn--sm" disabled={Boolean(busy)} onClick={() => void vote("gone")}>
            {busy === "gone" ? <Loader2 size={16} className="fkm-spin" /> : <ThumbsDown size={16} />} No longer there
          </button>
        </div>
      )}
    </section>
  );
}

/** My reports and their status, plus "Report a problem". */
export function ReportsPanel() {
  const [items, setItems] = useState<RoadReport[] | null>(null);
  const [error, setError] = useState("");
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    mapsApi
      .myRoadReports()
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your reports."));
  }, []);
  return (
    <section className="fkm-card fkm-listpanel" aria-label="Report a problem">
      <header className="fkm-card__head">
        <TriangleAlert size={22} className="fkm-accent fkm-accent--warn" />
        <h2>Report a problem</h2>
        <button type="button" className="fkm-icon" onClick={() => st().set({ view: "map" })} aria-label="Close">
          <X size={20} />
        </button>
      </header>
      <p className="fkm-muted">Blocked or flooded roads, accidents, a missing road or a wrong street name. Reports help everyone; your name is never shown.</p>
      <button type="button" className="fkm-btn fkm-btn--primary fkm-btn--block" onClick={() => startReport()}>
        <TriangleAlert size={18} /> Report a problem here
      </button>
      <h3 className="fkm-h3">My reports</h3>
      {error && <p className="fkm-error">{error}</p>}
      {!items && !error && <Loader2 size={20} className="fkm-spin" />}
      {items && !items.length && <p className="fkm-muted">You haven't reported anything yet.</p>}
      {items && items.length > 0 && (
        <ul className="fkm-list">
          {items.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="fkm-list__item"
                onClick={() => {
                  st().set({ selectedReport: r, view: "map" });
                  getMap()?.flyTo({ center: [r.lon, r.lat], zoom: 16 });
                }}
              >
                <span className="fkm-list__glyph" aria-hidden="true">
                  {r.status === "verified" ? <CheckCircle2 size={18} /> : <TriangleAlert size={18} />}
                </span>
                <span>
                  <strong>{r.label}</strong>
                  <small>
                    {r.statusLabel} · {when(r.reportedAt)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
