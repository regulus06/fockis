/**
 * Public Page Editor (official Fockis Services & Support page only), the
 * Service Catalog and FAQ Management. The page is a list of structured
 * sections: texts, images, colors, icons, links, order and visibility —
 * never HTML or scripts. Drafts never change the live page; publishing
 * creates a version that can be restored.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, History, Image as ImageIcon, Monitor, Plus, RotateCcw, Save, Smartphone, Tablet, Trash2, Upload } from "lucide-react";

import { Card, SmError, SmLoading, formatDateTime, useAdminQuery } from "../support/components/SmParts";
import SsPageView from "../../services-support/public/SsPageView";
import { errText, ssAdminApi, ssApi, type Cfg, type SsFaq, type SsService } from "../../services-support/ssApi";
import { SsIcon } from "../../services-support/ssIcons";
import { useSsAdmin } from "./SsAdmin";

const DEVICES = [
  { id: "desktop", label: "Desktop", w: 1440, icon: Monitor },
  { id: "laptop", label: "Laptop", w: 1280, icon: Monitor },
  { id: "tablet-l", label: "Tablet landscape", w: 1024, icon: Tablet },
  { id: "tablet-p", label: "Tablet portrait", w: 768, icon: Tablet },
  { id: "phone-l", label: "Phone landscape", w: 740, icon: Smartphone },
  { id: "phone-p", label: "Phone portrait", w: 390, icon: Smartphone },
];
const SECTION_LABEL: Record<string, string> = {
  hero: "Hero banner",
  primary_cards: "Primary action cards",
  secondary_cards: "Secondary assistance cards",
  org_banner: "Organization support banner",
  services_faq: "Professional services & FAQs",
  how_it_works: "How it works",
  cta: "Bottom call-to-action",
  text: "Text section",
};
const ESSENTIAL = new Set(["hero", "services_faq"]);
const NEW_SECTION: Record<string, Cfg> = {
  text: { type: "text", visible: true, heading: "New section", body: "Write the text here.", background: "#ffffff" },
  secondary_cards: { type: "secondary_cards", visible: true, cards: [{ id: "c1", title: "New card", text: "Describe it.", to: "/support", icon: "sparkles", visible: true }] },
  cta: { type: "cta", visible: true, heading: "Ready to get started?", text: "", primaryButton: "Request a Service", primaryTo: "/support/request-service", secondaryButton: "Submit a Ticket", secondaryTo: "/support/submit-ticket", imageUrl: "", gradientFrom: "#0a2a8f", gradientTo: "#1d5fe0" },
  how_it_works: { type: "how_it_works", visible: true, heading: "How it works", background: "#eef4ff", steps: [{ id: "s1", title: "Step", text: "", icon: "check-circle" }] },
};

function T({ label, value, onChange, area, max }: { label: string; value: string; onChange: (v: string) => void; area?: boolean; max?: number }) {
  return (
    <label className="fksm-field">
      <span>{label}</span>
      {area ? <textarea className="fksm-input" rows={3} maxLength={max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} /> : <input className="fksm-input" maxLength={max} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}
function C({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="fkss-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}
function IconPick({ icons, value, onChange }: { icons: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="fkss-icons" role="radiogroup" aria-label="Icon">
      {icons.map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} title={i} className={value === i ? "is-on" : ""} onClick={() => onChange(i)}>
          <SsIcon name={i} size={18} />
        </button>
      ))}
    </div>
  );
}
function Img({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="fkss-img">
      <span className="fksm-field">
        <span>{label}</span>
      </span>
      {value ? <img src={value} alt="" /> : <span className="fksm-muted">None</span>}
      <div className="fksm-row">
        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={busy} onClick={() => ref.current?.click()}>
          <Upload size={14} aria-hidden="true" /> {busy ? "Uploading…" : "Upload"}
        </button>
        {value && (
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => onChange("")}>
            Remove
          </button>
        )}
      </div>
      {err && <small className="fksm-notice fksm-notice--error">{err}</small>}
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          setErr("");
          try {
            onChange((await ssAdminApi.image(f)).url);
          } catch (x) {
            setErr(errText(x, "Upload failed (PNG, JPG, GIF or WebP up to 5 MB)."));
          } finally {
            setBusy(false);
            e.target.value = "";
          }
        }}
      />
    </div>
  );
}

/**
 * The preview renders inside a same-origin iframe of the chosen width, so the
 * page's own responsive rules (media queries) apply exactly as on a real
 * device. The app's stylesheets are copied in; React renders through a portal.
 */
function DeviceFrame({ width, scale, children }: { width: number; scale: number; children: React.ReactNode }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [h, setH] = useState(900);
  useEffect(() => {
    const f = ref.current;
    const doc = f?.contentDocument;
    const win = f?.contentWindow as (Window & typeof globalThis) | null;
    if (!f || !doc || !win) return;
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"></body></html>');
    doc.close();
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => doc.head.appendChild(n.cloneNode(true)));
    setBody(doc.body);
    const ro = new win.ResizeObserver(() => setH(Math.max(400, doc.documentElement.scrollHeight)));
    ro.observe(doc.body);
    return () => ro.disconnect();
  }, []);
  return (
    <div style={{ height: h * scale, overflow: "hidden" }}>
      <iframe ref={ref} title="Page preview" className="fkss-frame" style={{ width, height: h, border: 0, display: "block", transform: `scale(${scale})`, transformOrigin: "top left" }} />
      {body && createPortal(children, body)}
    </div>
  );
}

function CardsEditor({ cards, onChange, icons, primary }: { cards: Cfg[]; onChange: (c: Cfg[]) => void; icons: string[]; primary?: boolean }) {
  const up = (i: number, patch: Cfg) => onChange(cards.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, d: number) => {
    const n = [...cards];
    const [x] = n.splice(i, 1);
    n.splice(Math.max(0, Math.min(n.length, i + d)), 0, x);
    onChange(n);
  };
  return (
    <div className="fkss-cards">
      {cards.map((c, i) => (
        <fieldset key={c.id + i} className="fkss-cardedit">
          <legend>
            Card {i + 1}
            <span className="fksm-row">
              <button type="button" className="fksm-icon-btn" aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp size={14} />
              </button>
              <button type="button" className="fksm-icon-btn" aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown size={14} />
              </button>
              <button type="button" className="fksm-icon-btn" aria-label={c.visible === false ? "Show" : "Hide"} onClick={() => up(i, { visible: c.visible === false })}>
                {c.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button type="button" className="fksm-icon-btn" aria-label="Remove" onClick={() => onChange(cards.filter((_, j) => j !== i))}>
                <Trash2 size={14} />
              </button>
            </span>
          </legend>
          <T label="Title" value={c.title} onChange={(v) => up(i, { title: v })} max={90} />
          <T label="Text" value={c.text} onChange={(v) => up(i, { text: v })} area max={240} />
          {primary && <T label="Button" value={c.button} onChange={(v) => up(i, { button: v })} max={40} />}
          <T label="Destination (a Fockis page, e.g. /support/track)" value={c.to} onChange={(v) => up(i, { to: v })} max={300} />
          {primary && (
            <label className="fksm-field">
              <span>Background</span>
              <select className="fksm-select" value={c.tone} onChange={(e) => up(i, { tone: e.target.value })}>
                <option value="blue">Light blue</option>
                <option value="gold">Light gold</option>
              </select>
            </label>
          )}
          <IconPick icons={icons} value={c.icon} onChange={(v) => up(i, { icon: v })} />
        </fieldset>
      ))}
      <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => onChange([...cards, { id: `c${Date.now().toString(36)}`, title: "New card", text: "", button: "Open", to: "/support", icon: "sparkles", tone: "blue", visible: true }])}>
        <Plus size={14} aria-hidden="true" /> Add card
      </button>
    </div>
  );
}

export function SsPageEditorPage() {
  const page = useAdminQuery(() => ssAdminApi.page(), []);
  const pub = useAdminQuery(() => ssApi.page(false), []);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [sel, setSel] = useState("hero");
  const [panel, setPanel] = useState<string>("section");
  const [device, setDevice] = useState("desktop");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState<{ version: number; summary: string; by: string; at: string }[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(800);
  useEffect(() => {
    if (page.data && !cfg) setCfg(structuredClone(page.data.draft));
  }, [page.data, cfg]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [cfg]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const allFaqs: SsFaq[] = useMemo(() => (page.data?.faqs ?? []).map((f: Cfg) => ({ id: f.id, question: f.question, answer: f.answer, slug: "" })), [page.data]);
  if (page.loading && !page.data) return <SmLoading />;
  if (page.error) return <SmError message={page.error} onRetry={page.refetch} />;
  if (!cfg) return <SmLoading />;
  const d = page.data!;
  const icons: string[] = d.icons;
  const sections: Cfg[] = cfg.sections;
  const s = sections.find((x) => x.id === sel);
  const services: SsService[] = pub.data?.services ?? [];
  const sf = sections.find((x) => x.type === "services_faq");
  const faqsShown = sf?.faqIds?.length ? (sf.faqIds as string[]).map((id) => allFaqs.find((f) => f.id === id)).filter(Boolean) as SsFaq[] : allFaqs.slice(0, sf?.faqLimit ?? 5);

  const change = (next: Cfg) => {
    setCfg(next);
    setDirty(true);
  };
  const setSection = (patch: Cfg) => change({ ...cfg, sections: sections.map((x) => (x.id === sel ? { ...x, ...patch } : x)) });
  const setRoot = (key: string, patch: Cfg) => change({ ...cfg, [key]: { ...cfg[key], ...patch } });
  const moveSection = (id: string, dlt: number) => {
    const i = sections.findIndex((x) => x.id === id);
    const n = [...sections];
    const [x] = n.splice(i, 1);
    n.splice(Math.max(0, Math.min(n.length, i + dlt)), 0, x);
    change({ ...cfg, sections: n });
  };
  const run = async (f: () => Promise<Cfg | void>, ok: string) => {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const r = await f();
      if (r && (r as Cfg).draft) {
        page.setData(r);
        setCfg(structuredClone((r as Cfg).draft));
      }
      setDirty(false);
      setMsg(ok);
    } catch (e) {
      setErr(errText(e, "That did not work."));
    } finally {
      setBusy(false);
    }
  };

  const dev = DEVICES.find((x) => x.id === device)!;
  const scale = Math.min(1, boxW / dev.w);

  return (
    <div className="fkss-editor">
      <div className="fkss-editor__bar">
        <b>Public Page Editor</b>
        <span className="fksm-muted">
          Live version {d.version} · published {formatDateTime(d.publishedAt)}
          {d.hasDraft || dirty ? " · unpublished changes" : ""}
        </span>
        <span className="fksm-row">
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={busy || !dirty} onClick={() => void run(() => ssAdminApi.saveDraft(cfg), "Draft saved. The live page did not change.")}>
            <Save size={14} aria-hidden="true" /> Save Draft
          </button>
          <button
            type="button"
            className="fksm-btn fksm-btn--secondary fksm-btn--sm"
            disabled={busy}
            onClick={async () => {
              if (dirty) await ssAdminApi.saveDraft(cfg).catch(() => undefined);
              setDirty(false);
              window.open("/support?preview=1", "_blank", "noopener");
            }}
          >
            <Eye size={14} aria-hidden="true" /> Preview Draft
          </button>
          {d.canPublish && (
            <button
              type="button"
              className="fksm-btn fksm-btn--primary fksm-btn--sm"
              disabled={busy}
              onClick={() => {
                const summary = window.prompt("Short summary of the changes (kept in the version history):", "Updated the page");
                if (summary === null) return;
                void run(() => ssAdminApi.publish(cfg, summary), "Published. The live page changed — no redeployment needed.");
              }}
            >
              Publish Changes
            </button>
          )}
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" disabled={busy} onClick={() => window.confirm("Discard all unpublished changes?") && void run(() => ssAdminApi.discard(), "Draft discarded.")}>
            Discard Draft
          </button>
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void ssAdminApi.versions().then((r) => setVersions(r.items))}>
            <History size={14} aria-hidden="true" /> Versions
          </button>
          {d.canPublish && (
            <button type="button" className="fksm-btn fksm-btn--danger-ghost fksm-btn--sm" disabled={busy} onClick={() => window.confirm("Load the original design into the draft? Publish afterwards to make it live.") && void run(() => ssAdminApi.restore({ original: true }), "The original design is in the draft. Publish to make it live.")}>
              <RotateCcw size={14} aria-hidden="true" /> Reset to Original Design
            </button>
          )}
        </span>
      </div>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {msg && <p className="fksm-notice fksm-notice--ok">{msg}</p>}
      {versions && (
        <Card title="Version history" action={<button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setVersions(null)}>Close</button>}>
          <ul className="fkss-mini">
            {versions.map((v) => (
              <li key={v.version}>
                <b>v{v.version}</b> <span>{v.summary}</span>
                <span className="fksm-muted">
                  {v.by} · {formatDateTime(v.at)}
                </span>
                {d.canPublish && (
                  <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void run(() => ssAdminApi.restore({ version: v.version }), `Version ${v.version} is in the draft. Publish to make it live.`)}>
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="fkss-editor__grid">
        <aside className="fkss-editor__panel">
          <div className="fkss-tabs" role="tablist">
            {[
              ["section", "Sections"],
              ["nav", "Navigation"],
              ["appearance", "Appearance"],
              ["footer", "Footer & contact"],
              ["seo", "SEO"],
            ].map(([id, l]) => (
              <button key={id} type="button" role="tab" aria-selected={panel === id} className={panel === id ? "is-on" : ""} onClick={() => setPanel(id)}>
                {l}
              </button>
            ))}
          </div>

          {panel === "section" && (
            <>
              <ul className="fkss-seclist">
                {sections.map((x) => (
                  <li key={x.id} className={x.id === sel ? "is-on" : ""}>
                    <button type="button" className="fkss-seclist__name" onClick={() => setSel(x.id)}>
                      {SECTION_LABEL[x.type] ?? x.type}
                      {x.visible === false && <span className="fksm-muted"> (hidden)</span>}
                    </button>
                    <button type="button" className="fksm-icon-btn" aria-label="Move up" onClick={() => moveSection(x.id, -1)}>
                      <ArrowUp size={14} />
                    </button>
                    <button type="button" className="fksm-icon-btn" aria-label="Move down" onClick={() => moveSection(x.id, 1)}>
                      <ArrowDown size={14} />
                    </button>
                    <button type="button" className="fksm-icon-btn" aria-label={x.visible === false ? "Show" : "Hide"} onClick={() => change({ ...cfg, sections: sections.map((y) => (y.id === x.id ? { ...y, visible: y.visible === false } : y)) })}>
                      {x.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    {!ESSENTIAL.has(x.type) && (
                      <>
                        <button type="button" className="fksm-icon-btn" aria-label="Duplicate" onClick={() => change({ ...cfg, sections: [...sections, { ...structuredClone(x), id: `${x.type}-${Date.now().toString(36)}` }] })}>
                          <Copy size={14} />
                        </button>
                        <button type="button" className="fksm-icon-btn" aria-label="Remove" onClick={() => window.confirm("Remove this section?") && change({ ...cfg, sections: sections.filter((y) => y.id !== x.id) })}>
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <label className="fksm-field">
                <span>Add a section</span>
                <select
                  className="fksm-select"
                  value=""
                  onChange={(e) => {
                    const t = e.target.value;
                    if (!t) return;
                    const id = `${t}-${Date.now().toString(36)}`;
                    change({ ...cfg, sections: [...sections, { id, ...structuredClone(NEW_SECTION[t]) }] });
                    setSel(id);
                  }}
                >
                  <option value="">Choose…</option>
                  <option value="text">Text section</option>
                  <option value="secondary_cards">Cards</option>
                  <option value="how_it_works">Steps</option>
                  <option value="cta">Call-to-action banner</option>
                </select>
              </label>
              {s && (
                <div className="fkss-fields">
                  <h3 className="fkss-h3">{SECTION_LABEL[s.type]}</h3>
                  {s.type === "hero" && (
                    <>
                      <T label="Introductory heading" value={s.eyebrow} onChange={(v) => setSection({ eyebrow: v })} max={90} />
                      <T label="Main heading" value={s.heading} onChange={(v) => setSection({ heading: v })} max={90} />
                      <T label="Description" value={s.description} onChange={(v) => setSection({ description: v })} area max={240} />
                      <T label="Search placeholder" value={s.searchPlaceholder} onChange={(v) => setSection({ searchPlaceholder: v })} max={90} />
                      <T label="Search button" value={s.searchButton} onChange={(v) => setSection({ searchButton: v })} max={30} />
                      <Img label="Banner photograph" value={s.imageUrl} onChange={(v) => setSection({ imageUrl: v })} />
                      <T label="Photograph description (for screen readers)" value={s.imageAlt} onChange={(v) => setSection({ imageAlt: v })} max={120} />
                      <label className="fksm-field">
                        <span>Photograph position</span>
                        <select className="fksm-select" value={s.imagePosition} onChange={(e) => setSection({ imagePosition: e.target.value })}>
                          <option value="right">Right</option>
                          <option value="left">Left</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </label>
                      <Img label="Background image (optional)" value={s.backgroundUrl} onChange={(v) => setSection({ backgroundUrl: v })} />
                      <div className="fksm-row">
                        <C label="Gradient start" value={s.gradientFrom} onChange={(v) => setSection({ gradientFrom: v })} />
                        <C label="Gradient end" value={s.gradientTo} onChange={(v) => setSection({ gradientTo: v })} />
                      </div>
                      <label className="fksm-check">
                        <input type="checkbox" checked={s.curves} onChange={(e) => setSection({ curves: e.target.checked })} /> Gold decorative curves
                      </label>
                      <label className="fksm-field">
                        <span>Height: {s.height}px</span>
                        <input type="range" min={140} max={420} value={s.height} onChange={(e) => setSection({ height: Number(e.target.value) })} />
                      </label>
                    </>
                  )}
                  {(s.type === "primary_cards" || s.type === "secondary_cards") && <CardsEditor cards={s.cards} onChange={(c) => setSection({ cards: c })} icons={icons} primary={s.type === "primary_cards"} />}
                  {s.type === "org_banner" && (
                    <>
                      <T label="Heading" value={s.heading} onChange={(v) => setSection({ heading: v })} max={120} />
                      <T label="Description" value={s.text} onChange={(v) => setSection({ text: v })} area max={300} />
                      <T label="Button" value={s.button} onChange={(v) => setSection({ button: v })} max={50} />
                      <T label="Destination" value={s.to} onChange={(v) => setSection({ to: v })} max={300} />
                      <C label="Background" value={s.background} onChange={(v) => setSection({ background: v })} />
                      <IconPick icons={icons} value={s.icon} onChange={(v) => setSection({ icon: v })} />
                    </>
                  )}
                  {s.type === "services_faq" && (
                    <>
                      <T label="Services heading" value={s.servicesHeading} onChange={(v) => setSection({ servicesHeading: v })} max={80} />
                      <T label="Services description" value={s.servicesText} onChange={(v) => setSection({ servicesText: v })} max={200} />
                      <p className="fksm-muted">
                        The service cards come from the <Link to="/admin/services-support/services">Service Catalog</Link>.
                      </p>
                      <T label="FAQ heading" value={s.faqHeading} onChange={(v) => setSection({ faqHeading: v })} max={80} />
                      <p className="fksm-muted">
                        Choose and order the questions in <Link to="/admin/services-support/faqs">FAQ Management</Link>.
                      </p>
                    </>
                  )}
                  {s.type === "how_it_works" && (
                    <>
                      <T label="Heading" value={s.heading} onChange={(v) => setSection({ heading: v })} max={60} />
                      <C label="Background" value={s.background} onChange={(v) => setSection({ background: v })} />
                      {(s.steps as Cfg[]).map((st, i) => (
                        <fieldset key={st.id} className="fkss-cardedit">
                          <legend>
                            Step {i + 1}
                            <button type="button" className="fksm-icon-btn" aria-label="Remove step" onClick={() => setSection({ steps: s.steps.filter((_: Cfg, j: number) => j !== i) })}>
                              <Trash2 size={14} />
                            </button>
                          </legend>
                          <T label="Title" value={st.title} onChange={(v) => setSection({ steps: s.steps.map((x: Cfg, j: number) => (j === i ? { ...x, title: v } : x)) })} max={60} />
                          <T label="Text" value={st.text} onChange={(v) => setSection({ steps: s.steps.map((x: Cfg, j: number) => (j === i ? { ...x, text: v } : x)) })} max={160} />
                          <IconPick icons={icons} value={st.icon} onChange={(v) => setSection({ steps: s.steps.map((x: Cfg, j: number) => (j === i ? { ...x, icon: v } : x)) })} />
                        </fieldset>
                      ))}
                      {s.steps.length < 6 && (
                        <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setSection({ steps: [...s.steps, { id: `s${Date.now().toString(36)}`, title: "New step", text: "", icon: "check-circle" }] })}>
                          <Plus size={14} aria-hidden="true" /> Add step
                        </button>
                      )}
                    </>
                  )}
                  {s.type === "cta" && (
                    <>
                      <T label="Heading" value={s.heading} onChange={(v) => setSection({ heading: v })} max={80} />
                      <T label="Description" value={s.text} onChange={(v) => setSection({ text: v })} max={200} />
                      <T label="Gold button" value={s.primaryButton} onChange={(v) => setSection({ primaryButton: v })} max={40} />
                      <T label="Gold button destination" value={s.primaryTo} onChange={(v) => setSection({ primaryTo: v })} max={300} />
                      <T label="White button" value={s.secondaryButton} onChange={(v) => setSection({ secondaryButton: v })} max={40} />
                      <T label="White button destination" value={s.secondaryTo} onChange={(v) => setSection({ secondaryTo: v })} max={300} />
                      <Img label="Image" value={s.imageUrl} onChange={(v) => setSection({ imageUrl: v })} />
                      <div className="fksm-row">
                        <C label="Gradient start" value={s.gradientFrom} onChange={(v) => setSection({ gradientFrom: v })} />
                        <C label="Gradient end" value={s.gradientTo} onChange={(v) => setSection({ gradientTo: v })} />
                      </div>
                    </>
                  )}
                  {s.type === "text" && (
                    <>
                      <T label="Heading" value={s.heading} onChange={(v) => setSection({ heading: v })} max={120} />
                      <T label="Text (blank line = new paragraph)" value={s.body} onChange={(v) => setSection({ body: v })} area max={3000} />
                      <C label="Background" value={s.background} onChange={(v) => setSection({ background: v })} />
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {panel === "nav" && (
            <div className="fkss-fields">
              <Img label="Logo (empty = Fockis mark)" value={cfg.logoUrl} onChange={(v) => change({ ...cfg, logoUrl: v })} />
              <T label="Title next to the logo" value={cfg.nav.title} onChange={(v) => setRoot("nav", { title: v })} max={60} />
              <T label="Sign-in button" value={cfg.nav.signIn} onChange={(v) => setRoot("nav", { signIn: v })} max={30} />
              <T label="Toolbar label (App Admins only)" value={cfg.toolbar.label} onChange={(v) => setRoot("toolbar", { label: v })} max={40} />
              <T label="Toolbar text" value={cfg.toolbar.text} onChange={(v) => setRoot("toolbar", { text: v })} max={200} />
              <h3 className="fkss-h3">Menu</h3>
              {(cfg.nav.items as Cfg[]).map((it, i) => (
                <fieldset key={it.id} className="fkss-cardedit">
                  <legend>
                    {it.id === "services" ? "Services (drop-down)" : `Link ${i + 1}`}
                    <span className="fksm-row">
                      <button type="button" className="fksm-icon-btn" aria-label="Move up" onClick={() => { const n = [...cfg.nav.items]; const [x] = n.splice(i, 1); n.splice(Math.max(0, i - 1), 0, x); setRoot("nav", { items: n }); }}>
                        <ArrowUp size={14} />
                      </button>
                      <button type="button" className="fksm-icon-btn" aria-label={it.visible === false ? "Show" : "Hide"} onClick={() => setRoot("nav", { items: cfg.nav.items.map((x: Cfg, j: number) => (j === i ? { ...x, visible: x.visible === false } : x)) })}>
                        {it.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </span>
                  </legend>
                  <T label="Label" value={it.label} onChange={(v) => setRoot("nav", { items: cfg.nav.items.map((x: Cfg, j: number) => (j === i ? { ...x, label: v } : x)) })} max={40} />
                  <T label="Destination" value={it.to} onChange={(v) => setRoot("nav", { items: cfg.nav.items.map((x: Cfg, j: number) => (j === i ? { ...x, to: v } : x)) })} max={300} />
                </fieldset>
              ))}
            </div>
          )}

          {panel === "appearance" && (
            <div className="fkss-fields">
              <div className="fkss-colors">
                {[
                  ["primary", "Primary blue"],
                  ["primaryDark", "Dark blue"],
                  ["navy", "Navy"],
                  ["gold", "Gold accent"],
                  ["pageBg", "Page background"],
                  ["heading", "Headings"],
                  ["text", "Body text"],
                  ["cardBorder", "Card borders"],
                  ["blueSoft", "Light blue cards"],
                  ["goldSoft", "Light gold cards"],
                ].map(([k, l]) => (
                  <C key={k} label={l} value={cfg.appearance[k]} onChange={(v) => setRoot("appearance", { [k]: v })} />
                ))}
              </div>
              <label className="fksm-field">
                <span>Font</span>
                <select className="fksm-select" value={cfg.appearance.font} onChange={(e) => setRoot("appearance", { font: e.target.value })}>
                  {["Inter", "Poppins", "Montserrat", "Roboto", "Open Sans", "system-ui"].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fksm-field">
                <span>Corner radius: {cfg.appearance.radius}px</span>
                <input type="range" min={0} max={32} value={cfg.appearance.radius} onChange={(e) => setRoot("appearance", { radius: Number(e.target.value) })} />
              </label>
              <label className="fksm-field">
                <span>Content width: {cfg.appearance.maxWidth}px</span>
                <input type="range" min={960} max={1600} step={10} value={cfg.appearance.maxWidth} onChange={(e) => setRoot("appearance", { maxWidth: Number(e.target.value) })} />
              </label>
              <label className="fksm-field">
                <span>Section spacing: {cfg.appearance.spacing}px</span>
                <input type="range" min={8} max={64} value={cfg.appearance.spacing} onChange={(e) => setRoot("appearance", { spacing: Number(e.target.value) })} />
              </label>
            </div>
          )}

          {panel === "footer" && (
            <div className="fkss-fields">
              <T label="Company description" value={cfg.footer.text} onChange={(v) => setRoot("footer", { text: v })} max={200} />
              <T label="Copyright holder" value={cfg.footer.company} onChange={(v) => setRoot("footer", { company: v })} max={60} />
              <h3 className="fkss-h3">Footer links</h3>
              {(cfg.footer.links as Cfg[]).map((l, i) => (
                <div key={i} className="fksm-row">
                  <input className="fksm-input" aria-label="Label" value={l.label} onChange={(e) => setRoot("footer", { links: cfg.footer.links.map((x: Cfg, j: number) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <input className="fksm-input" aria-label="Destination" value={l.to} onChange={(e) => setRoot("footer", { links: cfg.footer.links.map((x: Cfg, j: number) => (j === i ? { ...x, to: e.target.value } : x)) })} />
                  <button type="button" className="fksm-icon-btn" aria-label="Remove" onClick={() => setRoot("footer", { links: cfg.footer.links.filter((_: Cfg, j: number) => j !== i) })}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setRoot("footer", { links: [...cfg.footer.links, { label: "New link", to: "/support" }] })}>
                <Plus size={14} aria-hidden="true" /> Add link
              </button>
              <h3 className="fkss-h3">Social links (https only)</h3>
              {(cfg.footer.social as Cfg[]).map((l, i) => (
                <div key={i} className="fksm-row">
                  <select className="fksm-select" value={l.platform} onChange={(e) => setRoot("footer", { social: cfg.footer.social.map((x: Cfg, j: number) => (j === i ? { ...x, platform: e.target.value } : x)) })}>
                    {["facebook", "youtube", "x", "instagram", "linkedin", "tiktok", "whatsapp"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <input className="fksm-input" placeholder="https://…" value={l.url} onChange={(e) => setRoot("footer", { social: cfg.footer.social.map((x: Cfg, j: number) => (j === i ? { ...x, url: e.target.value } : x)) })} />
                  <button type="button" className="fksm-icon-btn" aria-label="Remove" onClick={() => setRoot("footer", { social: cfg.footer.social.filter((_: Cfg, j: number) => j !== i) })}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setRoot("footer", { social: [...cfg.footer.social, { platform: "facebook", url: "" }] })}>
                <Plus size={14} aria-hidden="true" /> Add social link
              </button>
              <h3 className="fkss-h3">Official contact information (Contact page)</h3>
              <p className="fksm-muted">Only filled-in items are shown publicly.</p>
              {[
                ["supportEmail", "Support email"],
                ["servicesEmail", "Professional services email"],
                ["phone", "Telephone"],
                ["whatsapp", "WhatsApp"],
                ["hours", "Business hours"],
                ["address", "Office address"],
                ["languages", "Available languages"],
              ].map(([k, l]) => (
                <T key={k} label={l} value={cfg.contact[k]} onChange={(v) => setRoot("contact", { [k]: v })} max={300} />
              ))}
            </div>
          )}

          {panel === "seo" && (
            <div className="fkss-fields">
              <T label="Page title" value={cfg.seo.title} onChange={(v) => setRoot("seo", { title: v })} max={120} />
              <T label="Meta description" value={cfg.seo.description} onChange={(v) => setRoot("seo", { description: v })} area max={300} />
              <T label="Social sharing title" value={cfg.seo.ogTitle} onChange={(v) => setRoot("seo", { ogTitle: v })} max={120} />
              <T label="Social sharing description" value={cfg.seo.ogDescription} onChange={(v) => setRoot("seo", { ogDescription: v })} area max={300} />
              <Img label="Social sharing image" value={cfg.seo.ogImage} onChange={(v) => setRoot("seo", { ogImage: v })} />
              <T label="Canonical URL (https://…)" value={cfg.seo.canonical} onChange={(v) => setRoot("seo", { canonical: v })} max={300} />
              <label className="fksm-check">
                <input type="checkbox" checked={cfg.seo.index} onChange={(e) => setRoot("seo", { index: e.target.checked })} /> Allow search engines to index this page
              </label>
              <p className="fksm-muted">Request details, tracking pages, dashboards and draft previews are never indexed.</p>
            </div>
          )}
        </aside>

        <section className="fkss-editor__preview">
          <div className="fkss-devices" role="tablist" aria-label="Preview size">
            {DEVICES.map((x) => (
              <button key={x.id} type="button" role="tab" aria-selected={device === x.id} className={device === x.id ? "is-on" : ""} onClick={() => setDevice(x.id)} title={`${x.label} (${x.w}px)`}>
                <x.icon size={15} aria-hidden="true" className={x.id.endsWith("-l") && x.id !== "tablet-l" ? "fkss-rot" : ""} /> {x.label}
              </button>
            ))}
          </div>
          <div ref={box} className="fkss-frame-wrap">
            <DeviceFrame width={dev.w} scale={scale}>
              <SsPageView config={cfg} services={services} faqs={faqsShown} canEdit editor={{ selected: sel, onSelect: (id) => (setSel(id), setPanel("section")) }} />
            </DeviceFrame>
          </div>
          <p className="fksm-muted">
            <ImageIcon size={14} aria-hidden="true" /> Click a section in the preview to edit it.
          </p>
        </section>
      </div>
    </div>
  );
}

/* ============================================================ FAQs */

export function SsFaqsPage() {
  const { helpContent } = useSsAdmin();
  const page = useAdminQuery(() => ssAdminApi.page(), []);
  const [ids, setIds] = useState<string[] | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!page.data || ids) return;
    const sf = (page.data.draft.sections as Cfg[]).find((x) => x.type === "services_faq");
    setIds(sf?.faqIds ?? []);
  }, [page.data, ids]);
  if (page.loading && !page.data) return <SmLoading />;
  if (page.error) return <SmError message={page.error} onRetry={page.refetch} />;
  const all: Cfg[] = page.data!.faqs;
  const chosen = (ids ?? []).map((id) => all.find((f) => f.id === id)).filter(Boolean) as Cfg[];
  const rest = all.filter((f) => !(ids ?? []).includes(f.id));
  const move = (i: number, d: number) => {
    const n = [...(ids ?? [])];
    const [x] = n.splice(i, 1);
    n.splice(Math.max(0, Math.min(n.length, i + d)), 0, x);
    setIds(n);
  };
  async function save() {
    setErr("");
    try {
      const draft = structuredClone(page.data!.draft);
      draft.sections = draft.sections.map((x: Cfg) => (x.type === "services_faq" ? { ...x, faqIds: ids } : x));
      page.setData(await ssAdminApi.saveDraft(draft));
      setMsg("Saved to the page draft. Publish it in the Public Page Editor.");
    } catch (e) {
      setErr(errText(e, "Could not save."));
    }
  }
  return (
    <Card title="FAQ Management" action={<button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => void save()}>Save to draft</button>}>
      <p className="fksm-muted">
        FAQs are Help Center questions (one database, also searchable). Write, edit, translate, archive and publish them in the{" "}
        {helpContent ? <Link to="/admin/support/articles?kind=faq">Help Articles Manager</Link> : "Help Articles Manager (needs the Manage Help Articles permission)"}. Here you choose which published questions appear on the public page, and in which order. Only published questions are shown.
      </p>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {msg && <p className="fksm-notice fksm-notice--ok">{msg}</p>}
      <h3 className="fkss-h3">On the page ({chosen.length})</h3>
      <ul className="fkss-mini">
        {chosen.map((f, i) => (
          <li key={f.id}>
            <b>{i + 1}.</b> <span>{f.question}</span>
            {f.status !== "published" && <span className="fksm-pill fksm-pill--amber">{f.status} — hidden until published</span>}
            <span className="fksm-row">
              <button type="button" className="fksm-icon-btn" aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp size={14} />
              </button>
              <button type="button" className="fksm-icon-btn" aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown size={14} />
              </button>
              <button type="button" className="fksm-icon-btn" aria-label="Remove from the page" onClick={() => setIds((ids ?? []).filter((x) => x !== f.id))}>
                <EyeOff size={14} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <h3 className="fkss-h3">Other FAQs</h3>
      <ul className="fkss-mini">
        {rest.map((f) => (
          <li key={f.id}>
            <span>{f.question}</span> <span className="fksm-muted">{f.status}</span>
            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setIds([...(ids ?? []), f.id])}>
              Show on the page
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ======================================================= service catalog */

const PRICING: [string, string][] = [
  ["quote", "Custom quote"],
  ["consultation", "After a consultation"],
  ["fixed", "Fixed price"],
  ["free", "Free"],
];

export function SsCatalogPage() {
  const { perms } = useSsAdmin();
  const cat = useAdminQuery(() => ssAdminApi.catalog(), []);
  const [edit, setEdit] = useState<Cfg | null>(null);
  const [err, setErr] = useState("");
  if (cat.loading && !cat.data) return <SmLoading />;
  if (cat.error) return <SmError message={cat.error} onRetry={cat.refetch} />;
  const items = cat.data!.items;
  const can = perms.catalog;
  const move = async (i: number, d: number) => {
    const n = [...items];
    const [x] = n.splice(i, 1);
    n.splice(Math.max(0, Math.min(n.length, i + d)), 0, x);
    cat.setData(await ssAdminApi.reorderServices(n.map((s) => s.id)) as typeof cat.data);
  };
  async function save() {
    if (!edit) return;
    setErr("");
    try {
      cat.setData((await ssAdminApi.saveService(edit.id ?? null, edit)) as typeof cat.data);
      setEdit(null);
    } catch (e) {
      setErr(errText(e, "The service could not be saved."));
    }
  }
  return (
    <Card
      title="Service Catalog"
      action={can && <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setEdit({ name: "", icon: "sparkles", status: "draft", available: true, pricing: { mode: "quote", currency: "USD" }, customerTypes: [] })}>Add service</button>}
    >
      <p className="fksm-muted">Published, available services appear on the public page (in this order) and in the request form. Submitting a request never requires payment.</p>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {edit && (
        <div className="fkss-form fkss-catedit">
          <label className="fksm-field">
            <span>Name</span>
            <input className="fksm-input" maxLength={80} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </label>
          <label className="fksm-field">
            <span>Status</span>
            <select className="fksm-select" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
              <option value="published">Published</option>
              <option value="draft">Unpublished (draft)</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="fksm-field fkss-wide">
            <span>Short description</span>
            <input className="fksm-input" maxLength={240} value={edit.summary ?? ""} onChange={(e) => setEdit({ ...edit, summary: e.target.value })} />
          </label>
          <label className="fksm-field fkss-wide">
            <span>Details</span>
            <textarea className="fksm-input" rows={3} maxLength={4000} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
          </label>
          <label className="fksm-field">
            <span>Pricing</span>
            <select className="fksm-select" value={edit.pricing?.mode} onChange={(e) => setEdit({ ...edit, pricing: { ...edit.pricing, mode: e.target.value } })}>
              {PRICING.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {edit.pricing?.mode === "fixed" && (
            <label className="fksm-field">
              <span>Price ({edit.pricing.currency})</span>
              <input className="fksm-input" type="number" min={0} value={edit.pricing.amount ?? ""} onChange={(e) => setEdit({ ...edit, pricing: { ...edit.pricing, amount: e.target.value } })} />
            </label>
          )}
          <label className="fksm-field fkss-wide">
            <span>Information the customer should give</span>
            <input className="fksm-input" maxLength={2000} value={edit.requiredInfo ?? ""} onChange={(e) => setEdit({ ...edit, requiredInfo: e.target.value })} />
          </label>
          <label className="fksm-field fkss-wide">
            <span>Helpful documents</span>
            <input className="fksm-input" maxLength={1000} value={edit.documents ?? ""} onChange={(e) => setEdit({ ...edit, documents: e.target.value })} />
          </label>
          <div className="fkss-wide">
            <span className="fksm-field">
              <span>For (none = everyone)</span>
            </span>
            <div className="fkss-chips">
              {["individual", "business", "church", "organization", "school", "academy", "nonprofit", "seller", "employer", "other"].map((t) => (
                <label key={t} className={(edit.customerTypes ?? []).includes(t) ? "is-on" : ""}>
                  <input type="checkbox" checked={(edit.customerTypes ?? []).includes(t)} onChange={(e) => setEdit({ ...edit, customerTypes: e.target.checked ? [...(edit.customerTypes ?? []), t] : edit.customerTypes.filter((x: string) => x !== t) })} /> {t}
                </label>
              ))}
            </div>
          </div>
          <label className="fksm-check">
            <input type="checkbox" checked={edit.available !== false} onChange={(e) => setEdit({ ...edit, available: e.target.checked })} /> Available for new requests
          </label>
          <div className="fkss-wide">
            <IconPick icons={cat.data!.icons} value={edit.icon} onChange={(v) => setEdit({ ...edit, icon: v })} />
          </div>
          <div className="fkss-wide">
            <Img label="Image (optional, shown on the services page)" value={edit.imageUrl ?? ""} onChange={(v) => setEdit({ ...edit, imageUrl: v })} />
          </div>
          <div className="fksm-row fkss-wide">
            <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => void save()}>
              Save service
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => setEdit(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="fksm-table-wrap">
        <table className="fksm-table">
          <thead>
            <tr>
              <th>Service</th>
              <th>Status</th>
              <th>Pricing</th>
              <th>Requests</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((s, i) => (
              <tr key={s.id}>
                <td>
                  <span className="fksm-row">
                    <SsIcon name={s.icon} size={18} /> <b>{s.name}</b>
                  </span>
                  <div className="fksm-muted">{s.summary}</div>
                </td>
                <td>
                  {s.status}
                  {!s.available && " · unavailable"}
                </td>
                <td>{PRICING.find(([v]) => v === s.pricing?.mode)?.[1]}</td>
                <td>{s.requests}</td>
                <td>
                  {can && (
                    <span className="fksm-row">
                      <button type="button" className="fksm-icon-btn" aria-label="Move up" onClick={() => void move(i, -1)}>
                        <ArrowUp size={14} />
                      </button>
                      <button type="button" className="fksm-icon-btn" aria-label="Move down" onClick={() => void move(i, 1)}>
                        <ArrowDown size={14} />
                      </button>
                      <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setEdit(structuredClone(s))}>
                        Edit
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
