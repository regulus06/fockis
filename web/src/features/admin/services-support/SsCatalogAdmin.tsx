/**
 * Support Admin Center → Service Catalog: categories and services that
 * appear on the public catalog (/services) and on Help & Support. Every
 * change is validated and audited on the server; customers only ever see
 * published, "temporarily unavailable" or "coming soon" services.
 */

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, ExternalLink, Plus, Search } from "lucide-react";

import { Card, SmError, SmLoading, useAdminQuery } from "../support/components/SmParts";
import { errText, ssAdminApi, type AdminCatalog, type Cfg } from "../../services-support/ssApi";
import { SsIcon } from "../../services-support/ssIcons";
import { useSsAdmin } from "./SsAdmin";
import { IconPick, Img } from "./SsPageEditor";

const BLANK: Cfg = {
  name: "",
  icon: "sparkles",
  status: "draft",
  available: true,
  categoryId: null,
  featured: false,
  popular: false,
  summary: "",
  description: "",
  pricing: { mode: "quote", amount: null, currency: "USD", note: "" },
  customerTypes: [],
  included: [],
  excluded: [],
  requiredInfo: "",
  documents: "",
  duration: "",
  deliveryMethods: [],
  devices: [],
  countries: [],
  languages: [],
  agreement: "",
  faqs: [],
  actions: ["request"],
  seo: { title: "", description: "" },
  imageUrl: "",
};
const PRICED = new Set(["fixed", "hourly", "per_session"]);
const LANGS: [string, string][] = [
  ["en", "English"],
  ["fr", "Français"],
  ["ht", "Kreyòl"],
  ["es", "Español"],
];
const STATE_TONE: Record<string, string> = { published: "green", draft: "gray", unavailable: "amber", coming_soon: "blue", archived: "gray" };

const lines = (v: string[] | undefined) => (v ?? []).join("\n");
const toLines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

function Chips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="fkss-chips">
      {options.map((o) => (
        <label key={o.value} className={value.includes(o.value) ? "is-on" : ""}>
          <input type="checkbox" checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((x) => x !== o.value))} /> {o.label}
        </label>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ categories */

function Categories({ cat, setData, can }: { cat: AdminCatalog; setData: (d: AdminCatalog) => void; can: boolean }) {
  const [edit, setEdit] = useState<Cfg | null>(null);
  const [err, setErr] = useState("");
  const list = cat.categories;
  async function save() {
    if (!edit) return;
    setErr("");
    try {
      setData(await ssAdminApi.saveCategory(edit.id ?? null, edit));
      setEdit(null);
    } catch (e) {
      setErr(errText(e, "The category could not be saved."));
    }
  }
  async function move(i: number, d: number) {
    const ids = list.map((c) => c.id);
    const [x] = ids.splice(i, 1);
    ids.splice(Math.max(0, Math.min(ids.length, i + d)), 0, x);
    try {
      setData(await ssAdminApi.reorderCategories(ids));
    } catch (e) {
      setErr(errText(e, "The order could not be saved."));
    }
  }
  return (
    <Card
      title="Categories"
      action={
        can && (
          <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setEdit({ name: "", description: "", icon: "grid", active: true })}>
            <Plus size={15} aria-hidden="true" /> Add category
          </button>
        )
      }
    >
      <p className="fksm-muted">A category is shown to customers only when it is active and holds at least one visible service.</p>
      {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
      {edit && (
        <div className="fkss-form fkss-catedit">
          <label className="fksm-field">
            <span>Name</span>
            <input className="fksm-input" maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </label>
          <label className="fksm-check">
            <input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active (visible to customers)
          </label>
          <label className="fksm-field fkss-wide">
            <span>Short description</span>
            <input className="fksm-input" maxLength={200} value={edit.description ?? ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
          </label>
          <div className="fkss-wide">
            <IconPick icons={cat.icons} value={edit.icon} onChange={(v) => setEdit({ ...edit, icon: v })} />
          </div>
          <div className="fksm-row fkss-wide">
            <button type="button" className="fksm-btn fksm-btn--primary" onClick={() => void save()}>
              Save category
            </button>
            <button type="button" className="fksm-btn fksm-btn--secondary" onClick={() => setEdit(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {list.length ? (
        <ul className="fkss-catlist">
          {list.map((c, i) => (
            <li key={c.id} className={c.active ? "" : "is-off"}>
              <SsIcon name={c.icon} size={20} />
              <span className="fkss-catlist__text">
                <b>{c.name}</b>
                <small>
                  {c.services} service{c.services === 1 ? "" : "s"}
                  {c.active ? "" : " · hidden"}
                </small>
              </span>
              {can && (
                <span className="fksm-row">
                  <button type="button" className="fksm-icon-btn" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => void move(i, -1)}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="fksm-icon-btn" aria-label={`Move ${c.name} down`} disabled={i === list.length - 1} onClick={() => void move(i, 1)}>
                    <ArrowDown size={14} />
                  </button>
                  <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setEdit({ ...c })}>
                    Edit
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="fksm-muted">No category yet.</p>
      )}
    </Card>
  );
}

/* --------------------------------------------------------------- service */

function ServiceForm({ cat, value, onCancel, onSaved }: { cat: AdminCatalog; value: Cfg; onCancel: () => void; onSaved: (d: AdminCatalog) => void }) {
  const [s, setS] = useState<Cfg>((): Cfg => ({ ...BLANK, ...structuredClone(value), pricing: { ...BLANK.pricing, ...(value.pricing ?? {}) }, seo: { ...BLANK.seo, ...(value.seo ?? {}) } }));
  const [txt, setTxt] = useState<{ included: string; excluded: string; countries: string }>({ included: lines(value.included), excluded: lines(value.excluded), countries: ((value.countries ?? []) as string[]).join(", ") });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setS((x: Cfg) => ({ ...x, [k]: v }));
  const o = cat.options;

  async function save() {
    setErr("");
    if (PRICED.has(s.pricing.mode) && (s.pricing.amount === "" || s.pricing.amount === null || s.pricing.amount === undefined)) {
      setErr("Enter the price, or choose another pricing model.");
      return;
    }
    setBusy(true);
    try {
      const body = {
        ...s,
        included: toLines(txt.included),
        excluded: toLines(txt.excluded),
        countries: txt.countries.split(",").map((x) => x.trim()).filter(Boolean),
        pricing: { ...s.pricing, amount: PRICED.has(s.pricing.mode) ? Number(s.pricing.amount) : null },
      };
      onSaved(await ssAdminApi.saveService(s.id ?? null, body));
    } catch (e) {
      setErr(errText(e, "The service could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fkss-form fkss-catedit fkss-svcform">
      <h3 className="fkss-wide">{s.id ? `Edit “${value.name}”` : "New service"}</h3>
      {err && <p className="fksm-notice fksm-notice--error fkss-wide">{err}</p>}
      <label className="fksm-field">
        <span>Name</span>
        <input className="fksm-input" maxLength={80} value={s.name} onChange={(e) => set("name", e.target.value)} />
      </label>
      <label className="fksm-field">
        <span>Category</span>
        <select className="fksm-select" value={s.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value || null)}>
          <option value="">No category (More services)</option>
          {cat.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="fksm-field">
        <span>Publication status</span>
        <select className="fksm-select" value={s.status} onChange={(e) => set("status", e.target.value)}>
          {o.states.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <div className="fksm-field">
        <span>Highlight</span>
        <label className="fksm-check">
          <input type="checkbox" checked={Boolean(s.featured)} onChange={(e) => set("featured", e.target.checked)} /> Featured
        </label>
        <label className="fksm-check">
          <input type="checkbox" checked={Boolean(s.popular)} onChange={(e) => set("popular", e.target.checked)} /> Popular
        </label>
        <label className="fksm-check">
          <input type="checkbox" checked={s.available !== false} onChange={(e) => set("available", e.target.checked)} /> Accepting new requests
        </label>
      </div>
      <label className="fksm-field fkss-wide">
        <span>Short description</span>
        <input className="fksm-input" maxLength={240} value={s.summary ?? ""} onChange={(e) => set("summary", e.target.value)} />
      </label>
      <label className="fksm-field fkss-wide">
        <span>Full description</span>
        <textarea className="fksm-input" rows={5} maxLength={4000} value={s.description ?? ""} onChange={(e) => set("description", e.target.value)} />
      </label>
      <label className="fksm-field">
        <span>What is included (one per line)</span>
        <textarea className="fksm-input" rows={4} value={txt.included} onChange={(e) => setTxt({ ...txt, included: e.target.value })} />
      </label>
      <label className="fksm-field">
        <span>What is not included (one per line)</span>
        <textarea className="fksm-input" rows={4} value={txt.excluded} onChange={(e) => setTxt({ ...txt, excluded: e.target.value })} />
      </label>
      <label className="fksm-field">
        <span>Requirements / information the customer should give</span>
        <textarea className="fksm-input" rows={3} maxLength={2000} value={s.requiredInfo ?? ""} onChange={(e) => set("requiredInfo", e.target.value)} />
      </label>
      <label className="fksm-field">
        <span>Helpful documents</span>
        <textarea className="fksm-input" rows={3} maxLength={1000} value={s.documents ?? ""} onChange={(e) => set("documents", e.target.value)} />
      </label>

      <fieldset className="fkss-wide fkss-fs">
        <legend>Pricing</legend>
        <div className="fkss-row3">
          <label className="fksm-field">
            <span>Pricing model</span>
            <select className="fksm-select" value={s.pricing.mode} onChange={(e) => set("pricing", { ...s.pricing, mode: e.target.value })}>
              {o.pricing.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          {PRICED.has(s.pricing.mode) && (
            <label className="fksm-field">
              <span>Price</span>
              <input className="fksm-input" type="number" min={0} step="0.01" value={s.pricing.amount ?? ""} onChange={(e) => set("pricing", { ...s.pricing, amount: e.target.value })} />
            </label>
          )}
          <label className="fksm-field">
            <span>Currency</span>
            <input className="fksm-input" maxLength={3} value={s.pricing.currency ?? "USD"} onChange={(e) => set("pricing", { ...s.pricing, currency: e.target.value.toUpperCase() })} />
          </label>
        </div>
        <label className="fksm-field">
          <span>Pricing note (optional)</span>
          <input className="fksm-input" maxLength={200} value={s.pricing.note ?? ""} onChange={(e) => set("pricing", { ...s.pricing, note: e.target.value })} />
        </label>
        <p className="fksm-muted">Prices are shown to customers. Online payment is not connected to services yet — requests never charge the customer.</p>
      </fieldset>

      <fieldset className="fkss-wide fkss-fs">
        <legend>Delivery</legend>
        <label className="fksm-field">
          <span>Estimated duration</span>
          <input className="fksm-input" maxLength={80} placeholder="e.g. 1–2 hours" value={s.duration ?? ""} onChange={(e) => set("duration", e.target.value)} />
        </label>
        <span className="fksm-field">
          <span>Delivery methods</span>
        </span>
        <Chips options={o.delivery} value={s.deliveryMethods ?? []} onChange={(v) => set("deliveryMethods", v)} />
        <span className="fksm-field">
          <span>Supported devices</span>
        </span>
        <Chips options={o.devices} value={s.devices ?? []} onChange={(v) => set("devices", v)} />
        <label className="fksm-field">
          <span>Countries served (comma-separated, empty = everywhere you serve)</span>
          <input className="fksm-input" value={txt.countries} onChange={(e) => setTxt({ ...txt, countries: e.target.value })} />
        </label>
        <span className="fksm-field">
          <span>Languages</span>
        </span>
        <Chips options={LANGS.map(([value, label]) => ({ value, label }))} value={s.languages ?? []} onChange={(v) => set("languages", v)} />
      </fieldset>

      <fieldset className="fkss-wide fkss-fs">
        <legend>Customer buttons</legend>
        <Chips options={o.actions} value={s.actions ?? []} onChange={(v) => set("actions", v)} />
        <p className="fksm-muted">“Book Appointment” appears only while online booking is open. Buttons that start a request are hidden when the service is not published or not accepting requests.</p>
      </fieldset>

      <label className="fksm-field fkss-wide">
        <span>Customer agreement / terms (optional)</span>
        <textarea className="fksm-input" rows={3} maxLength={4000} value={s.agreement ?? ""} onChange={(e) => set("agreement", e.target.value)} />
      </label>

      <fieldset className="fkss-wide fkss-fs">
        <legend>Frequently asked questions</legend>
        {(s.faqs ?? []).map((f: Cfg, i: number) => (
          <div key={i} className="fkss-faqrow">
            <input className="fksm-input" placeholder="Question" maxLength={200} value={f.question} onChange={(e) => set("faqs", s.faqs.map((x: Cfg, j: number) => (j === i ? { ...x, question: e.target.value } : x)))} />
            <textarea className="fksm-input" placeholder="Answer" rows={2} maxLength={1500} value={f.answer} onChange={(e) => set("faqs", s.faqs.map((x: Cfg, j: number) => (j === i ? { ...x, answer: e.target.value } : x)))} />
            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => set("faqs", s.faqs.filter((_: Cfg, j: number) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        {(s.faqs ?? []).length < 12 && (
          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => set("faqs", [...(s.faqs ?? []), { question: "", answer: "" }])}>
            <Plus size={14} aria-hidden="true" /> Add question
          </button>
        )}
      </fieldset>

      <fieldset className="fkss-wide fkss-fs">
        <legend>Search engines</legend>
        <label className="fksm-field">
          <span>Page title ({(s.seo.title ?? "").length}/70)</span>
          <input className="fksm-input" maxLength={70} placeholder={`${s.name || "Service"} — Fockis Services`} value={s.seo.title} onChange={(e) => set("seo", { ...s.seo, title: e.target.value })} />
        </label>
        <label className="fksm-field">
          <span>Description ({(s.seo.description ?? "").length}/170)</span>
          <input className="fksm-input" maxLength={170} placeholder={s.summary} value={s.seo.description} onChange={(e) => set("seo", { ...s.seo, description: e.target.value })} />
        </label>
      </fieldset>

      <div className="fkss-wide">
        <IconPick icons={cat.icons} value={s.icon} onChange={(v) => set("icon", v)} />
      </div>
      <div className="fkss-wide">
        <Img label="Cover image (optional)" value={s.imageUrl ?? ""} onChange={(v) => set("imageUrl", v)} />
      </div>
      <div className="fksm-row fkss-wide">
        <button type="button" className="fksm-btn fksm-btn--primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save service"}
        </button>
        <button type="button" className="fksm-btn fksm-btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export function SsCatalogPage() {
  const { perms } = useSsAdmin();
  const q = useAdminQuery(() => ssAdminApi.catalog(), []);
  const [edit, setEdit] = useState<Cfg | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState({ q: "", category: "", status: "" });
  const can = Boolean(perms.catalog);
  const data = q.data;
  const items = useMemo(() => {
    if (!data) return [];
    const term = filter.q.trim().toLowerCase();
    return data.items.filter(
      (s) =>
        (!term || String(s.name).toLowerCase().includes(term)) &&
        (!filter.category || (filter.category === "none" ? !s.categoryId : s.categoryId === filter.category)) &&
        (!filter.status || s.status === filter.status),
    );
  }, [data, filter]);
  if (q.loading && !data) return <SmLoading />;
  if (q.error) return <SmError message={q.error} onRetry={q.refetch} />;
  const d = data!;
  const catName = new Map(d.categories.map((c) => [c.id, c.name]));
  const stateLabel = new Map(d.options.states.map((x) => [x.value, x.label]));
  const priceLabel = new Map(d.options.pricing.map((x) => [x.value, x.label]));
  const setData = (x: AdminCatalog) => q.setData(x as typeof q.data);

  async function quick(s: Cfg, patch: Cfg) {
    setErr("");
    try {
      setData(await ssAdminApi.saveService(s.id, { ...s, ...patch }));
    } catch (e) {
      setErr(errText(e, "The service could not be updated."));
    }
  }
  async function duplicate(s: Cfg) {
    setErr("");
    try {
      setData(await ssAdminApi.duplicateService(s.id));
    } catch (e) {
      setErr(errText(e, "The service could not be duplicated."));
    }
  }

  const counts = d.items.reduce<Record<string, number>>((a, s) => ((a[s.status] = (a[s.status] ?? 0) + 1), a), {});

  return (
    <div className="fkss-catalog">
      <Categories cat={d} setData={setData} can={can} />
      <Card
        title="Services"
        action={
          can &&
          !edit && (
            <button type="button" className="fksm-btn fksm-btn--primary fksm-btn--sm" onClick={() => setEdit({ ...BLANK, categoryId: filter.category && filter.category !== "none" ? filter.category : null })}>
              <Plus size={15} aria-hidden="true" /> Add service
            </button>
          )
        }
      >
        <p className="fksm-muted">
          {d.options.states.map((x) => `${counts[x.value] ?? 0} ${x.label.toLowerCase()}`).join(" · ")}. Requests keep the service name and price the customer saw, even if you change the service later.
        </p>
        {err && <p className="fksm-notice fksm-notice--error">{err}</p>}
        {edit && (
          <ServiceForm
            cat={d}
            value={edit}
            onCancel={() => setEdit(null)}
            onSaved={(x) => {
              setData(x);
              setEdit(null);
            }}
          />
        )}
        <div className="fksm-filters">
          <label className="fkss-searchbox">
            <Search size={16} aria-hidden="true" />
            <input className="fksm-input" placeholder="Search services" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
          </label>
          <select className="fksm-select" aria-label="Category" value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })}>
            <option value="">All categories</option>
            {d.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">No category</option>
          </select>
          <select className="fksm-select" aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
            <option value="">All statuses</option>
            {d.options.states.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <div className="fksm-table-wrap">
          <table className="fksm-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Category</th>
                <th>Status</th>
                <th>Pricing</th>
                <th>Requests</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className="fksm-row">
                      <SsIcon name={s.icon} size={18} /> <b>{s.name}</b>
                      {s.featured && <span className="fkss-flag">Featured</span>}
                      {s.popular && <span className="fkss-flag">Popular</span>}
                    </span>
                    {s.summary && <div className="fksm-muted">{s.summary}</div>}
                  </td>
                  <td>{s.categoryId ? catName.get(s.categoryId) ?? "—" : "—"}</td>
                  <td>
                    <span className={`fkss-state fkss-state--${STATE_TONE[s.status] ?? "gray"}`}>{stateLabel.get(s.status) ?? s.status}</span>
                    {s.status === "published" && !s.available && <div className="fksm-muted">Not accepting requests</div>}
                  </td>
                  <td>
                    {priceLabel.get(s.pricing?.mode) ?? s.pricing?.mode}
                    {PRICED.has(s.pricing?.mode) && s.pricing?.amount !== null ? ` · ${s.pricing.amount} ${s.pricing.currency}` : ""}
                  </td>
                  <td>{s.requests}</td>
                  <td>
                    <span className="fksm-row fkss-rowacts">
                      {["published", "unavailable", "coming_soon"].includes(s.status) && (
                        <a className="fksm-icon-btn" href={`/services/${s.slug}`} target="_blank" rel="noreferrer" aria-label={`Open ${s.name} on the public catalog`}>
                          <ExternalLink size={14} />
                        </a>
                      )}
                      {can && (
                        <>
                          {s.status !== "published" ? (
                            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void quick(s, { status: "published" })}>
                              Publish
                            </button>
                          ) : (
                            <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => void quick(s, { status: "draft" })}>
                              Unpublish
                            </button>
                          )}
                          <button type="button" className="fksm-btn fksm-btn--secondary fksm-btn--sm" onClick={() => setEdit(structuredClone(s))}>
                            Edit
                          </button>
                          <button type="button" className="fksm-icon-btn" aria-label={`Duplicate ${s.name}`} onClick={() => void duplicate(s)}>
                            <Copy size={14} />
                          </button>
                        </>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={6} className="fksm-muted">
                    No service matches these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
