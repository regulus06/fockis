/**
 * Display Management and the Display Customization Studio of Smart Check-in.
 *
 * Screens: reusable links (open, copy, preview, regenerate, disable,
 * revoke), what each screen follows (a service, a location, a pinned
 * session), and remote control — every change reaches the connected screen
 * at once. The studio edits a screen's look with live previews on several
 * device sizes and a scanning-distance calculator.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Ban,
  Calculator,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Laptop,
  Loader2,
  Minus,
  Monitor,
  Pencil,
  PlayCircle,
  Plus,
  Projector,
  Power,
  RefreshCw,
  RotateCcw,
  Smartphone,
  StopCircle,
  Tablet,
  Trash2,
  Tv,
  Upload,
  X,
} from "lucide-react";

import { schedulesApi, type Options, type ServiceSummary } from "../../schedules/schedulesApi";
import { Alert, errorMessage } from "../../ui/orgUi";
import { MODE_QR, checkinApi, type Display, type DisplayMode, type DisplaySettings, type ScreenStateData } from "../../checkin/checkinApi";
import { LANGS, fmtTime } from "../../checkin/checkinText";
import DisplayCanvas, { useNow, type CanvasProps } from "../../checkin/display/DisplayCanvas";
import { Switch } from "../schedules/scheduleAdminParts";
import { StatePill, type TabProps } from "./SmartCheckinPage";

const MODES: { id: DisplayMode; label: string; help: string }[] = [
  { id: "standard", label: "Standard", help: "QR 40% · all details and background" },
  { id: "long_distance", label: "Long-Distance", help: "QR 70% · background hidden · bigger text" },
  { id: "maximum", label: "Maximum", help: "QR up to 90% · only what is needed" },
];
const PRESETS: [string, number][] = [
  ["Small", 30],
  ["Medium", 40],
  ["Large", 55],
  ["Extra Large", 70],
  ["Maximum", 90],
];

const absolute = (path: string) => `${window.location.origin}${path}`;
const tokenOf = (path: string | null) => (path ? (path.split("/").pop() ?? "") : "");

export function useScheduleOptions(organizationId: string) {
  const [options, setOptions] = useState<Options | null>(null);
  const [services, setServices] = useState<ServiceSummary[]>([]);
  useEffect(() => {
    const c = new AbortController();
    schedulesApi.options(organizationId, c.signal).then((o) => !c.signal.aborted && setOptions(o)).catch(() => undefined);
    schedulesApi.services(organizationId, {}, c.signal).then((x) => !c.signal.aborted && setServices(x.items)).catch(() => undefined);
    return () => c.abort();
  }, [organizationId]);
  return { options, services };
}

/** The real state of a screen (as the screen sees it), refreshed every 15 s. */
function useScreen(organizationId: string, path: string | null, tick = 0) {
  const [data, setData] = useState<ScreenStateData | null>(null);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const token = tokenOf(path);
    if (!token) {
      setData(null);
      return;
    }
    let alive = true;
    const load = () =>
      checkinApi
        .screen(token, organizationId)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setOffset(new Date(d.serverTime).getTime() - Date.now());
        })
        .catch(() => undefined);
    void load();
    const id = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [organizationId, path, tick]);
  return { data, offset };
}

/* ===================================================== display management */

export function DisplaysTab({ organizationId, perms }: TabProps) {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Display[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState<Display | "new" | null>(params.get("new") ? "new" : null);
  const [preview, setPreview] = useState<Display | null>(null);
  const [control, setControl] = useState<string | null>(null);
  const { options, services } = useScheduleOptions(organizationId);
  const reload = useCallback(() => setTick((x) => x + 1), []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      checkinApi
        .displays(organizationId)
        .then((x) => alive && setItems(x.items))
        .catch((e) => alive && setErr(errorMessage(e, "Screens could not be loaded.")));
    void load();
    const id = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [organizationId, tick]);

  async function act(d: Display, action: "refresh" | "regenerate" | "disable" | "enable" | "revoke") {
    if (action === "regenerate" && !window.confirm(`Create a new link for “${d.name}”? The current link stops working at once; open the new link on the screen.`)) return;
    if (action === "revoke" && !window.confirm(`Revoke “${d.name}”? Its link stops working permanently.`)) return;
    setErr("");
    setMsg("");
    try {
      await checkinApi.displayAction(organizationId, d.id, action);
      setMsg(action === "refresh" ? "The screen was asked to refresh." : action === "regenerate" ? "A new link was created. Copy it to the screen." : action === "revoke" ? "The screen was revoked." : action === "disable" ? "The screen is turned off." : "The screen is on.");
      reload();
    } catch (e) {
      setErr(errorMessage(e, "That did not work."));
    }
  }

  async function copy(d: Display) {
    if (!d.path) return;
    try {
      await navigator.clipboard.writeText(absolute(d.path));
      setMsg(`Link of “${d.name}” copied.`);
    } catch {
      window.prompt("Copy the screen link:", absolute(d.path));
    }
  }

  const svcName = (id: string | null) => services.find((s) => s.id === id)?.name ?? "";
  const branchName = (id: string | null) => options?.branches.find((b) => b.id === id)?.name ?? "";

  return (
    <>
      {err && <Alert>{err}</Alert>}
      {msg && <p className="fsa-ok">{msg}</p>}
      <section className="fsa-card">
        <header className="fsa-card__head">
          <h2>
            <Monitor aria-hidden="true" /> Screens
          </h2>
          {perms.manage_checkin_displays && (
            <button
              type="button"
              className="fsa-btn fsa-btn--gold fsa-btn--sm"
              onClick={() => {
                setEditing("new");
                setParams({}, { replace: true });
              }}
            >
              <Plus aria-hidden="true" /> New screen
            </button>
          )}
        </header>
        <p className="fsa-muted">Each screen has one reusable link: open it once on the TV, computer or tablet. It follows the sessions automatically — no new link per service. The link gives no access to anything else.</p>
        {!items ? (
          <p className="fsa-loading">
            <Loader2 className="fsa-spin" aria-hidden="true" /> Loading…
          </p>
        ) : items.length === 0 ? (
          <p className="fsa-muted">No screen yet.</p>
        ) : (
          <div className="fck-displays">
            {items.map((d) => (
              <article key={d.id} className={`fck-display${d.status !== "active" ? " is-off" : ""}`}>
                <header>
                  <div>
                    <b>{d.name}</b>
                    <span className="fsa-muted">
                      {[d.location, branchName(d.branchId), d.serviceId ? `follows ${svcName(d.serviceId) || "a service"}` : "follows all sessions in scope", d.occurrenceId ? "pinned session" : ""].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  <span className={`fck-online${d.online ? " is-on" : ""}`}>{d.status === "disabled" ? "Turned off" : d.online ? "Connected" : d.lastSeenAt ? `Last seen ${new Date(d.lastSeenAt).toLocaleString()}` : "Never opened"}</span>
                </header>
                <div className="fck-display__meta">
                  <span>{MODES.find((m) => m.id === d.settings.mode)?.label} · QR {d.settings.qrSize}%</span>
                  {d.device && <span className="fsa-muted">{d.device.slice(0, 60)}</span>}
                </div>
                <div className="fsa-inline">
                  {d.path && (
                    <>
                      <a href={d.path} target="_blank" rel="noreferrer" className="fsa-btn fsa-btn--primary fsa-btn--sm">
                        <ExternalLink aria-hidden="true" /> Open
                      </a>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void copy(d)}>
                        <Copy aria-hidden="true" /> Copy link
                      </button>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setPreview(d)}>
                        <Eye aria-hidden="true" /> Preview
                      </button>
                    </>
                  )}
                  {perms.control_checkin_displays && d.status === "active" && (
                    <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setControl(control === d.id ? null : d.id)}>
                      Remote control
                    </button>
                  )}
                  {perms.manage_checkin_displays && (
                    <>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => setEditing(d)}>
                        <Pencil aria-hidden="true" /> Edit
                      </button>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void act(d, "regenerate")}>
                        <RefreshCw aria-hidden="true" /> New link
                      </button>
                      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => void act(d, d.status === "active" ? "disable" : "enable")}>
                        <Power aria-hidden="true" /> {d.status === "active" ? "Turn off" : "Turn on"}
                      </button>
                      <button type="button" className="fsa-btn fsa-btn--danger fsa-btn--sm" onClick={() => void act(d, "revoke")}>
                        <Trash2 aria-hidden="true" /> Revoke
                      </button>
                    </>
                  )}
                </div>
                {control === d.id && <RemoteControl organizationId={organizationId} display={d} onChanged={reload} onError={setErr} />}
              </article>
            ))}
          </div>
        )}
      </section>
      {editing && <DisplayForm organizationId={organizationId} display={editing === "new" ? null : editing} options={options} services={services} onClose={() => setEditing(null)} onSaved={(m) => (setMsg(m), setEditing(null), reload())} />}
      {preview && <PreviewModal organizationId={organizationId} display={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

function DisplayForm({ organizationId, display, options, services, onClose, onSaved }: { organizationId: string; display: Display | null; options: Options | null; services: ServiceSummary[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [f, setF] = useState({ name: display?.name ?? "", location: display?.location ?? "", branchId: display?.branchId ?? "", departmentId: display?.departmentId ?? "", serviceId: display?.serviceId ?? "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const body = { name: f.name, location: f.location, branchId: f.branchId || null, departmentId: f.departmentId || null, serviceId: f.serviceId || null };
      if (display) await checkinApi.updateDisplay(organizationId, display.id, body);
      else await checkinApi.createDisplay(organizationId, body);
      onSaved(display ? "Screen updated." : "Screen created. Open its link on the TV or copy it.");
    } catch (x) {
      setErr(errorMessage(x, "The screen could not be saved."));
    } finally {
      setBusy(false);
    }
  }
  const svcs = services.filter((s) => !f.branchId || s.branchId === f.branchId || !s.branchId);
  return (
    <div className="fsa-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="fsa-modal__panel" role="dialog" aria-modal="true" aria-label={display ? "Edit screen" : "New screen"} onSubmit={save}>
        <header className="fsa-card__head">
          <h2>{display ? "Edit screen" : "New screen"}</h2>
          <button type="button" className="fsa-iconbtn" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        {err && <Alert>{err}</Alert>}
        <label className="fsa-field">
          <span>Name</span>
          <input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Main entrance TV" />
        </label>
        <label className="fsa-field">
          <span>Where it is (optional)</span>
          <input maxLength={120} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Lobby, left of the door" />
        </label>
        {options && options.branches.length > 0 && (
          <label className="fsa-field">
            <span>Location</span>
            <select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value, serviceId: "" })}>
              {options.scopeAll && <option value="">All locations</option>}
              {options.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="fsa-field">
          <span>Sessions shown</span>
          <select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })}>
            <option value="">Every session with check-in (of this location)</option>
            {svcs.map((s) => (
              <option key={s.id} value={s.id}>
                Only “{s.name}” ({s.recurrenceText})
              </option>
            ))}
          </select>
          <small className="fsa-muted">The screen opens and closes by itself with each session and shows the next one in between.</small>
        </label>
        {options && options.departments.length > 0 && !f.serviceId && (
          <label className="fsa-field">
            <span>Ministry / department (optional)</span>
            <select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>
              <option value="">Any</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="fsa-inline">
          <button type="submit" className="fsa-btn fsa-btn--primary" disabled={busy}>
            {busy ? <Loader2 className="fsa-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />} Save
          </button>
          <button type="button" className="fsa-btn fsa-btn--ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function RemoteControl({ organizationId, display, onChanged, onError }: { organizationId: string; display: Display; onChanged: () => void; onError: (m: string) => void }) {
  const [tick, setTick] = useState(0);
  const { data } = useScreen(organizationId, display.path, tick);
  const [s, setS] = useState(display.settings);
  const [sessions, setSessions] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => setS(display.settings), [display.settings]);
  useEffect(() => {
    const c = new AbortController();
    const d = new Date();
    const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    checkinApi
      .sessions(organizationId, { from: ymd(d), to: ymd(new Date(d.getTime() + 13 * 86400000)), service: display.serviceId ?? undefined, branch: display.branchId ?? undefined }, c.signal)
      .then((x) => !c.signal.aborted && setSessions(x.items.filter((i) => i.state !== "closed" && i.state !== "cancelled").map((i) => ({ id: i.id, label: `${i.date} · ${i.name} · ${fmtTime(i.startsAt, i.timeZone)}` }))))
      .catch(() => undefined);
    return () => c.abort();
  }, [organizationId, display.serviceId, display.branchId]);

  async function patch(p: Partial<DisplaySettings>) {
    onError("");
    try {
      const r = await checkinApi.updateDisplay(organizationId, display.id, { settings: p });
      setS(r.settings);
      onChanged();
    } catch (e) {
      onError(errorMessage(e, "The screen could not be updated."));
    }
  }
  async function pin(occurrenceId: string) {
    onError("");
    try {
      await checkinApi.updateDisplay(organizationId, display.id, { occurrenceId: occurrenceId || null });
      onChanged();
      setTick((x) => x + 1);
    } catch (e) {
      onError(errorMessage(e, "The session could not be changed."));
    }
  }
  async function session(action: "open" | "close") {
    if (!data?.session) return;
    onError("");
    try {
      await checkinApi.control(organizationId, data.session.id, action);
      setTick((x) => x + 1);
    } catch (e) {
      onError(errorMessage(e, "Attendance could not be changed."));
    }
  }

  return (
    <div className="fck-remote">
      <div className="fck-remote__now">
        {data ? (
          <>
            <StatePill state={data.state === "no_session" || data.state === "disabled" ? "closed" : data.state} />
            <span>{data.session ? `${data.session.name} · ${data.session.date}` : "No session right now"}</span>
            {data.session && (data.state === "open" || data.state === "closing_soon") && (
              <button type="button" className="fsa-btn fsa-btn--danger fsa-btn--sm" onClick={() => void session("close")}>
                <StopCircle aria-hidden="true" /> Close attendance
              </button>
            )}
            {data.session && (data.state === "upcoming" || data.state === "closed") && new Date(data.session.closesAt).getTime() > Date.now() && (
              <button type="button" className="fsa-btn fsa-btn--primary fsa-btn--sm" onClick={() => void session("open")}>
                <PlayCircle aria-hidden="true" /> Open attendance
              </button>
            )}
          </>
        ) : (
          <span className="fsa-muted">Loading the screen state…</span>
        )}
      </div>
      <div className="fck-remote__grid">
        <div>
          <span className="fck-label">QR size</span>
          <div className="fsa-inline">
            <button type="button" className="fsa-iconbtn" aria-label="Smaller" onClick={() => void patch({ qrSize: Math.max(25, s.qrSize - 5) })}>
              <Minus aria-hidden="true" />
            </button>
            <b>{s.qrSize}%</b>
            <button type="button" className="fsa-iconbtn" aria-label="Larger" onClick={() => void patch({ qrSize: Math.min(90, s.qrSize + 5) })}>
              <Plus aria-hidden="true" />
            </button>
          </div>
        </div>
        <div>
          <span className="fck-label">Mode</span>
          <div className="fsa-seg">
            {MODES.map((m) => (
              <button key={m.id} type="button" className={s.mode === m.id ? "is-on" : ""} onClick={() => void patch({ mode: m.id })}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="fck-label">QR position</span>
          <div className="fsa-seg">
            {(["left", "center", "right"] as const).map((p) => (
              <button key={p} type="button" className={s.qrPosition === p ? "is-on" : ""} onClick={() => void patch({ qrPosition: p })}>
                {p[0].toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="fck-row">
          <Switch on={s.showBackground} onChange={(v) => void patch({ showBackground: v })} label="Cover image" />
          <span>Cover image</span>
        </div>
        <div className="fck-row">
          <span className="fck-label">Colors</span>
          <input type="color" aria-label="Main color" value={s.primaryColor} onChange={(e) => setS({ ...s, primaryColor: e.target.value })} onBlur={() => void patch({ primaryColor: s.primaryColor })} />
          <input type="color" aria-label="Accent color" value={s.secondaryColor} onChange={(e) => setS({ ...s, secondaryColor: e.target.value })} onBlur={() => void patch({ secondaryColor: s.secondaryColor })} />
          <input type="color" aria-label="Background color" value={s.backgroundColor} onChange={(e) => setS({ ...s, backgroundColor: e.target.value })} onBlur={() => void patch({ backgroundColor: s.backgroundColor })} />
        </div>
        <label className="fsa-field">
          <span>Session shown</span>
          <select value={display.occurrenceId ?? ""} onChange={(e) => void pin(e.target.value)}>
            <option value="">Automatic (follows the schedule)</option>
            {sessions.map((x) => (
              <option key={x.id} value={x.id}>
                Pin: {x.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button
            type="button"
            className="fsa-btn fsa-btn--ghost fsa-btn--sm"
            onClick={() =>
              void checkinApi
                .displayAction(organizationId, display.id, "refresh")
                .then(() => onChanged())
                .catch((e) => onError(errorMessage(e, "The screen could not be refreshed.")))
            }
          >
            <RefreshCw aria-hidden="true" /> Refresh screen
          </button>
        </div>
      </div>
    </div>
  );
}

function PreviewModal({ organizationId, display, onClose }: { organizationId: string; display: Display; onClose: () => void }) {
  const { data, offset } = useScreen(organizationId, display.path);
  const now = useNow(offset);
  return (
    <div className="fsa-modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fsa-modal__panel fsa-modal__panel--wide fck-modal" role="dialog" aria-modal="true" aria-label={`Preview of ${display.name}`}>
        <header className="fsa-card__head">
          <h2>{display.name} — what the screen shows now</h2>
          <button type="button" className="fsa-iconbtn" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="fck-frame fck-frame--tv">
          {data ? <DisplayCanvas data={data} settings={data.settings} now={now} qrUrl={data.qr ? absolute(data.qr.path) : null} /> : <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>}
        </div>
        <p className="fsa-muted">This preview is live: while attendance is open its QR code is the real one.</p>
      </div>
    </div>
  );
}

/* ========================================================= customization */

const DEVICES = [
  { id: "tv", label: "Smart TV", icon: Tv, cls: "tv" },
  { id: "desktop", label: "Desktop", icon: Monitor, cls: "desktop" },
  { id: "laptop", label: "Laptop", icon: Laptop, cls: "laptop" },
  { id: "tablet", label: "Tablet", icon: Tablet, cls: "tablet" },
  { id: "tablet-p", label: "Tablet portrait", icon: Tablet, cls: "tablet-p" },
  { id: "phone", label: "Phone", icon: Smartphone, cls: "phone" },
  { id: "phone-l", label: "Phone landscape", icon: Smartphone, cls: "phone-l" },
  { id: "projector", label: "Projector", icon: Projector, cls: "projector" },
] as const;

export function CustomizeTab({ organizationId, perms }: TabProps) {
  const [items, setItems] = useState<Display[] | null>(null);
  const [defaults, setDefaults] = useState<DisplaySettings | null>(null);
  const [target, setTarget] = useState("");
  const [draft, setDraft] = useState<DisplaySettings | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [device, setDevice] = useState<(typeof DEVICES)[number]["id"]>("tv");
  const [layout, setLayout] = useState<"live" | "open">("open");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const x = await checkinApi.displays(organizationId);
      setItems(x.items);
      setDefaults(x.defaults);
      return x;
    } catch (e) {
      setErr(errorMessage(e, "Screens could not be loaded."));
      return null;
    }
  }, [organizationId]);
  useEffect(() => {
    void load().then((x) => {
      if (!x) return;
      const first = x.items.find((d) => d.status !== "revoked");
      setTarget(first?.id ?? "");
      setDraft(first?.settings ?? x.defaults);
    });
  }, [load]);

  const current = items?.find((d) => d.id === target) ?? null;
  const { data, offset } = useScreen(organizationId, current?.path ?? null);
  const now = useNow(offset);

  if (!perms.control_checkin_displays) return <Alert>You need “Control check-in screens” to customize screens.</Alert>;
  if (err && !items) return <Alert>{err}</Alert>;
  if (!items || !draft || !defaults) return <p className="fsa-loading"><Loader2 className="fsa-spin" aria-hidden="true" /> Loading…</p>;

  const set = (p: Partial<DisplaySettings>) => setDraft({ ...draft, ...p });
  const setMode = (mode: DisplayMode) => setDraft({ ...draft, mode, qrSize: MODE_QR[mode], showBackground: mode === "standard" });
  const preset = PRESETS.find(([, v]) => v === draft.qrSize)?.[0] ?? "Custom";
  const canvasData: CanvasProps["data"] = data
    ? layout === "open" && data.session
      ? { ...data, state: "open", qr: null }
      : data
    : { organization: { id: organizationId, name: "", logoUrl: null, coverUrl: null, location: "" }, state: "no_session", session: null, next: [], qr: null };
  const placeholder = layout === "open" && Boolean(data?.session);
  const realQr = layout === "live" && data?.qr ? absolute(data.qr.path) : null;
  const lowContrast = contrastRatio(draft.textColor, draft.backgroundColor) < 4.5;

  async function run(f: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await f();
      setMsg(ok);
      await load();
    } catch (e) {
      setErr(errorMessage(e, "The settings could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setBusy(true);
    setErr("");
    try {
      const r = await checkinApi.upload(organizationId, file);
      set({ backgroundUrl: r.fileUrl, showBackground: true });
    } catch (e) {
      setErr(errorMessage(e, "The image could not be uploaded."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fck-studio">
      <section className="fsa-card fck-studio__controls">
        <header className="fsa-card__head">
          <h2>Display Customization Studio</h2>
        </header>
        {err && <Alert>{err}</Alert>}
        {msg && <p className="fsa-ok">{msg}</p>}
        {items.length === 0 ? (
          <p className="fsa-muted">Create a screen in Display Management first. You can still edit the default look for new screens below.</p>
        ) : (
          <label className="fsa-field">
            <span>Screen</span>
            <select
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setDraft(items.find((d) => d.id === e.target.value)?.settings ?? defaults);
              }}
            >
              {items.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.status !== "active" ? " (off)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="fck-fs">
          <legend>Display mode</legend>
          <div className="fck-modes">
            {MODES.map((m) => (
              <button key={m.id} type="button" className={`fck-mode${draft.mode === m.id ? " is-on" : ""}`} onClick={() => setMode(m.id)}>
                <b>{m.label}</b>
                <small>{m.help}</small>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="fck-fs">
          <legend>QR code</legend>
          <div className="fsa-seg fck-wrap">
            {PRESETS.map(([l, v]) => (
              <button key={l} type="button" className={preset === l ? "is-on" : ""} onClick={() => set({ qrSize: v })}>
                {l}
              </button>
            ))}
            <button type="button" className={preset === "Custom" ? "is-on" : ""} onClick={() => set({ qrSize: Math.min(90, draft.qrSize + 1) })}>
              Custom
            </button>
          </div>
          <div className="fck-slider">
            <input type="range" min={25} max={90} value={draft.qrSize} onChange={(e) => set({ qrSize: Number(e.target.value) })} aria-label="QR size (% of screen height)" />
            <input type="number" min={25} max={90} value={draft.qrSize} onChange={(e) => set({ qrSize: Math.max(25, Math.min(90, Number(e.target.value) || 25)) })} aria-label="QR size in percent" />
            <span>% of the screen height</span>
          </div>
          <div className="fsa-grid fck-grid3">
            <label className="fsa-field">
              <span>Position</span>
              <select value={draft.qrPosition} onChange={(e) => set({ qrPosition: e.target.value as DisplaySettings["qrPosition"] })}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="fsa-field">
              <span>Quiet zone (modules)</span>
              <input type="number" min={4} max={12} value={draft.qrPadding} onChange={(e) => set({ qrPadding: Number(e.target.value) })} />
            </label>
            <div className="fck-row">
              <Switch on={draft.qrLogo} onChange={(v) => set({ qrLogo: v })} label="Logo in the QR code" />
              <span>Logo in the code</span>
            </div>
          </div>
          <p className="fsa-muted">Always black on white with a quiet zone of at least 4 modules. After adding a logo, test scanning from the farthest seat.</p>
        </fieldset>

        <DistanceCalculator qrSize={draft.qrSize} onApply={(mode, qrSize) => setDraft({ ...draft, mode, qrSize, showBackground: mode === "standard" })} />

        <fieldset className="fck-fs">
          <legend>Text</legend>
          <div className="fsa-grid fck-grid3">
            {(
              [
                ["nameSize", "Organization name", 50, 200],
                ["titleSize", "Titles", 50, 200],
                ["textSize", "Other text", 50, 200],
                ["scale", "Overall scale", 50, 150],
              ] as const
            ).map(([k, l, min, max]) => (
              <label key={k} className="fsa-field">
                <span>
                  {l}: {draft[k]}%
                </span>
                <input type="range" min={min} max={max} value={draft[k]} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<DisplaySettings>)} />
              </label>
            ))}
          </div>
          <label className="fsa-field">
            <span>Welcome line (optional)</span>
            <input maxLength={120} value={draft.welcome} onChange={(e) => set({ welcome: e.target.value })} placeholder="Welcome to Sunday worship" />
          </label>
          <label className="fsa-field">
            <span>Instructions (optional)</span>
            <input maxLength={200} value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder="Use your phone camera to scan the QR code." />
          </label>
          <label className="fsa-field">
            <span>Footer (optional)</span>
            <input maxLength={120} value={draft.footer} onChange={(e) => set({ footer: e.target.value })} placeholder="Powered by Fockis Attendance" />
          </label>
          <div className="fsa-grid fck-grid3">
            <label className="fsa-field">
              <span>Language</span>
              <select value={draft.language} onChange={(e) => set({ language: e.target.value as DisplaySettings["language"] })}>
                {LANGS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="fsa-field">
              <span>Date format</span>
              <select value={draft.dateFormat} onChange={(e) => set({ dateFormat: e.target.value as DisplaySettings["dateFormat"] })}>
                <option value="long">Sunday, December 6, 2026</option>
                <option value="short">Sun, Dec 6</option>
                <option value="numeric">12/06/2026</option>
              </select>
            </label>
            <label className="fsa-field">
              <span>Time format</span>
              <select value={draft.timeFormat} onChange={(e) => set({ timeFormat: e.target.value as DisplaySettings["timeFormat"] })}>
                <option value="12">12-hour (9:00 AM)</option>
                <option value="24">24-hour (09:00)</option>
              </select>
            </label>
          </div>
          <div className="fck-row">
            <Switch on={draft.showLocation} onChange={(v) => set({ showLocation: v })} label="Show location" />
            <span>Show the location under the organization name</span>
          </div>
        </fieldset>

        <fieldset className="fck-fs">
          <legend>Colors &amp; background</legend>
          <div className="fck-colors">
            {(
              [
                ["primaryColor", "Main"],
                ["secondaryColor", "Accent"],
                ["backgroundColor", "Background"],
                ["textColor", "Text"],
              ] as const
            ).map(([k, l]) => (
              <label key={k}>
                <input type="color" value={draft[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<DisplaySettings>)} />
                <span>{l}</span>
              </label>
            ))}
          </div>
          {lowContrast && <p className="fsa-alert">The text and background colors are hard to read from a distance (contrast below 4.5:1).</p>}
          <div className="fck-row">
            <Switch on={draft.showBackground} onChange={(v) => set({ showBackground: v })} label="Cover image" />
            <span>Cover image (Standard mode only)</span>
          </div>
          <div className="fck-row">
            <Switch on={draft.gradient} onChange={(v) => set({ gradient: v })} label="Color gradient" />
            <span>Color gradient over the image</span>
          </div>
          <label className="fsa-field">
            <span>Image visibility: {draft.backgroundOpacity}%</span>
            <input type="range" min={0} max={100} value={draft.backgroundOpacity} onChange={(e) => set({ backgroundOpacity: Number(e.target.value) })} />
          </label>
          <div className="fsa-inline">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload aria-hidden="true" /> Upload a background
            </button>
            {draft.backgroundUrl && (
              <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => set({ backgroundUrl: "" })}>
                <ImageIcon aria-hidden="true" /> Use the organization cover
              </button>
            )}
            <select value={draft.imagePosition} onChange={(e) => set({ imagePosition: e.target.value as DisplaySettings["imagePosition"] })} aria-label="Image position">
              {["center", "top", "bottom", "left", "right"].map((p) => (
                <option key={p} value={p}>
                  Image: {p}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        <div className="fck-actions">
          {current && (
            <button type="button" className="fsa-btn fsa-btn--primary" disabled={busy} onClick={() => void run(() => checkinApi.updateDisplay(organizationId, current.id, { settings: draft }), `Applied to “${current.name}”. The screen updated.`)}>
              <CheckCircle2 aria-hidden="true" /> Save Changes &amp; Apply to Display
            </button>
          )}
          {items.length > 1 && (
            <button
              type="button"
              className="fsa-btn fsa-btn--ghost"
              disabled={busy || !selected.size}
              onClick={() => void run(() => checkinApi.applySettings(organizationId, [...selected], draft), `Applied to ${selected.size} screen(s).`)}
            >
              Apply to All Selected Displays ({selected.size})
            </button>
          )}
          {perms.manage_checkin_settings && (
            <button type="button" className="fsa-btn fsa-btn--ghost" disabled={busy} onClick={() => void run(() => checkinApi.saveSettings(organizationId, { defaultDisplay: draft }), "Saved as the default look of new screens.")}>
              Save as default
            </button>
          )}
          <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setFull(true)}>
            <Eye aria-hidden="true" /> Preview Full Screen
          </button>
          <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setDraft(defaults)}>
            <RotateCcw aria-hidden="true" /> Reset to Default
          </button>
          <button type="button" className="fsa-btn fsa-btn--ghost" onClick={() => setDraft(current?.settings ?? defaults)}>
            <Ban aria-hidden="true" /> Cancel
          </button>
        </div>
        {items.length > 1 && (
          <fieldset className="fck-fs">
            <legend>Screens for “Apply to All Selected Displays”</legend>
            {items.map((d) => (
              <label key={d.id} className="fck-row">
                <input
                  type="checkbox"
                  checked={selected.has(d.id)}
                  onChange={() => {
                    const n = new Set(selected);
                    if (n.has(d.id)) n.delete(d.id);
                    else n.add(d.id);
                    setSelected(n);
                  }}
                />
                <span>{d.name}</span>
              </label>
            ))}
          </fieldset>
        )}
      </section>

      <section className="fsa-card fck-studio__preview">
        <header className="fsa-card__head">
          <h2>Live preview</h2>
          <div className="fsa-seg">
            <button type="button" className={layout === "open" ? "is-on" : ""} onClick={() => setLayout("open")}>
              Open layout
            </button>
            <button type="button" className={layout === "live" ? "is-on" : ""} onClick={() => setLayout("live")}>
              Current state
            </button>
          </div>
        </header>
        <div className="fsa-devices fck-devices" role="tablist" aria-label="Device">
          {DEVICES.map((d) => (
            <button key={d.id} type="button" role="tab" aria-selected={device === d.id} className={device === d.id ? "is-on" : ""} onClick={() => setDevice(d.id)} title={d.label}>
              <d.icon aria-hidden="true" className={d.id.endsWith("-l") ? "fck-rot" : undefined} />
              <span>{d.label}</span>
            </button>
          ))}
        </div>
        <div className={`fck-frame fck-frame--${DEVICES.find((d) => d.id === device)!.cls}`}>
          <DisplayCanvas data={canvasData} settings={draft} now={now} qrUrl={realQr} placeholderQr={placeholder} />
        </div>
        <p className="fsa-muted">
          {layout === "open"
            ? data?.session
              ? `Layout while attendance is open, with the real session “${data.session.name}”. The QR area is a placeholder: the real code is shown only on the screen.`
              : "There is no session for this screen right now, so only the waiting layout can be shown."
            : "Exactly what the screen shows now, with your unsaved changes."}
        </p>
      </section>

      {full && (
        <div className="fck-fullpreview" role="dialog" aria-modal="true" aria-label="Full screen preview">
          <DisplayCanvas data={canvasData} settings={draft} now={now} qrUrl={realQr} placeholderQr={placeholder} />
          <button type="button" className="fck-fullpreview__close" onClick={() => setFull(false)}>
            <X aria-hidden="true" /> Close preview
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------- distance calculator */

const SIZES: [number, string][] = [
  [24, "24″ monitor"],
  [32, "32″ television"],
  [43, "43″ television"],
  [55, "55″ television"],
  [65, "65″ television"],
  [75, "75″ television"],
  [85, "85″ television"],
  [100, "100″ presentation screen"],
  [120, "120″ projector"],
];
const ASPECTS: [string, number, number][] = [
  ["16:9", 16, 9],
  ["16:10", 16, 10],
  ["4:3", 4, 3],
  ["21:9", 21, 9],
];

export function DistanceCalculator({ qrSize, onApply }: { qrSize: number; onApply: (mode: DisplayMode, qrSize: number) => void }) {
  const [inches, setInches] = useState(55);
  const [custom, setCustom] = useState("");
  const [aspect, setAspect] = useState("16:9");
  const [ratio, setRatio] = useState(10);
  const [unit, setUnit] = useState<"ft" | "m">("ft");
  const [distance, setDistance] = useState(30);
  const [, aw, ah] = ASPECTS.find((a) => a[0] === aspect) ?? ASPECTS[0];
  const r = useMemo(() => scanning(custom ? Number(custom) : inches, qrSize, unit === "ft" ? distance * 0.3048 : distance, aw, ah, ratio), [inches, custom, qrSize, distance, unit, aw, ah, ratio]);
  const fmt = (m: number) => (unit === "ft" ? `${(m / 0.3048).toFixed(1)} ft` : `${m.toFixed(1)} m`);
  const len = (m: number) => (unit === "ft" ? `${(m / 0.0254).toFixed(1)} in` : `${(m * 100).toFixed(0)} cm`);
  const modeName = (m: DisplayMode) => (m === "standard" ? "Standard" : m === "long_distance" ? "Long-Distance" : "Maximum QR");
  return (
    <fieldset className="fck-fs fck-calc">
      <legend>
        <Calculator aria-hidden="true" className="fck-ico" /> Scanning distance calculator
      </legend>
      <div className="fsa-grid fck-grid3">
        <label className="fsa-field">
          <span>Screen type and size</span>
          <select value={custom ? "custom" : String(inches)} onChange={(e) => (e.target.value === "custom" ? setCustom(String(inches)) : (setCustom(""), setInches(Number(e.target.value))))}>
            {SIZES.map(([sz, l]) => (
              <option key={sz} value={sz}>
                {l}
              </option>
            ))}
            <option value="custom">Custom screen size…</option>
          </select>
          {custom !== "" && <input type="number" min={7} max={400} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom diagonal in inches" />}
        </label>
        <label className="fsa-field">
          <span>Aspect ratio</span>
          <select value={aspect} onChange={(e) => setAspect(e.target.value)}>
            {ASPECTS.map(([a]) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="fsa-field">
          <span>Farthest audience distance</span>
          <input type="number" min={1} max={unit === "ft" ? 500 : 150} value={distance} onChange={(e) => setDistance(Number(e.target.value) || 1)} />
        </label>
        <label className="fsa-field">
          <span>Unit</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as "ft" | "m")}>
            <option value="ft">Feet</option>
            <option value="m">Meters</option>
          </select>
        </label>
        <label className="fsa-field">
          <span>Distance : QR width rule</span>
          <input type="number" min={5} max={20} value={ratio} onChange={(e) => setRatio(Math.max(5, Math.min(20, Number(e.target.value) || 10)))} />
          <small className="fsa-muted">10 = the usual 10:1 starting estimate</small>
        </label>
        <div className="fsa-field">
          <span>Current QR size</span>
          <b>{qrSize}% of the screen height</b>
        </div>
      </div>
      <ul className="fck-calc__out">
        <li>
          Estimated QR width now: <b>{len(r.qrSide)}</b> → scannable to about <b>{fmt(r.maxDistance)}</b>
        </li>
        <li>
          Recommended QR width for {fmt(r.target)}: <b>{len(r.neededSide)}</b>
        </li>
        <li>
          Recommended size: <b>{r.applyPct}%</b> · suggested mode: <b>{modeName(r.mode)}</b>
        </li>
      </ul>
      <p className={r.feasible ? "fsa-muted" : "fsa-alert"}>{r.advice}</p>
      <button type="button" className="fsa-btn fsa-btn--ghost fsa-btn--sm" onClick={() => onApply(r.mode, r.applyPct)}>
        Apply Recommended Settings ({modeName(r.mode)}, {r.applyPct}%)
      </button>
      <small className="fsa-muted">These are estimates: camera quality, lighting, screen resolution, glare and viewing angle all change real scanning distance. Test from the farthest seat with a few phones.</small>
    </fieldset>
  );
}

/** QR side = qrSize% of the screen height; distance ≈ ratio × QR side (10:1 by default). */
export function scanning(inches: number, qrSize: number, targetMeters: number, aw = 16, ah = 9, ratio = 10) {
  const heightM = Math.max(1, inches) * (ah / Math.sqrt(aw * aw + ah * ah)) * 0.0254;
  const qrSide = (heightM * qrSize) / 100;
  const maxDistance = qrSide * ratio;
  const neededSide = targetMeters / ratio;
  const neededPct = Math.ceil((neededSide / heightM) * 100);
  const feasible = neededPct <= 90;
  const applyPct = Math.max(25, Math.min(90, neededPct));
  const mode: DisplayMode = applyPct <= 45 ? "standard" : applyPct <= 75 ? "long_distance" : "maximum";
  const advice = feasible
    ? neededPct <= qrSize
      ? "The current size is enough for this distance."
      : `Increase the QR code to ${applyPct}%.`
    : `Even at 90% this screen is too small for that distance. Use a larger screen (about ${Math.ceil((inches * neededPct) / 90)}″), move the screen closer to the audience, or add a second check-in screen.`;
  return { qrSide, maxDistance, target: targetMeters, neededSide, neededPct, feasible, applyPct, mode, advice };
}

function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
