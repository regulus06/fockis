import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Download, Loader2, Pencil, Plus, Search } from "lucide-react";

import { adminGcApi, errText } from "../../gifts-coins/gcApi";
import { ConfirmReason, Modal, Pager, State, Toggle, download, n, usd, useLoad, when, type Lean } from "./GcAdminParts";
import { usePerms } from "./GcAdminPages";

const FEATURES: [string, string][] = [
  ["home", "Home (Feed)"],
  ["waves", "Waves"],
  ["live", "Live"],
  ["music", "Music"],
  ["news", "News & Media"],
  ["profile", "Profiles"],
  ["messages", "Messages"],
  ["academy", "Academy"],
  ["events", "Events"],
  ["portfolio", "Portfolio"],
  ["groups", "Groups"],
];

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
const dateIn = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");

/* ================================================================ catalog */

function GiftForm({ initial, categories, onClose, onSaved }: { initial: Lean | null; categories: Lean[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Lean>(() =>
    initial
      ? { ...initial, countriesText: (initial.countries ?? []).join(", "), startsAt: dateIn(initial.startsAt), endsAt: dateIn(initial.endsAt) }
      : { name: "", key: "", description: "", emoji: "🎁", coinPrice: "", categoryKey: categories[0]?.key ?? "", features: [], countriesText: "", startsAt: "", endsAt: "", order: 0, status: "inactive" },
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { name: f.name, key: f.key, description: f.description, emoji: f.emoji, coinPrice: Number(f.coinPrice), categoryKey: f.categoryKey, features: f.features, countries: list(f.countriesText ?? ""), startsAt: f.startsAt || null, endsAt: f.endsAt || null, order: Number(f.order) || 0, status: f.status, reason: f.reason };
    try {
      let id = initial?.id;
      if (id) await adminGcApi.updateGift(id, body);
      else id = (await adminGcApi.createGift(body)).id;
      if (file && id) await adminGcApi.uploadGiftImage(id, file);
      onSaved();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };
  const priceChanged = initial && Number(f.coinPrice) !== initial.coinPrice;
  return (
    <Modal title={initial ? `Edit ${initial.name}` : "New gift"} onClose={onClose} wide>
      <form onSubmit={(e) => void save(e)}>
        <div className="gca-form2">
          <label className="gca-field">
            <span>Gift name</span>
            <input value={f.name} maxLength={40} required onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Unique identifier</span>
            <input value={f.key ?? ""} maxLength={50} required pattern="[a-z0-9-]+" placeholder="e.g. rose" onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase() })} />
          </label>
          <label className="gca-field">
            <span>Coin cost</span>
            <input type="number" min={1} max={1000000} required value={f.coinPrice} onChange={(e) => setF({ ...f, coinPrice: e.target.value })} />
            {priceChanged && <small className="gca-muted">Past gifts keep the price they were sent at.</small>}
          </label>
          <label className="gca-field">
            <span>Category</span>
            <select value={f.categoryKey ?? ""} onChange={(e) => setF({ ...f, categoryKey: e.target.value })}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="gca-field gca-span2">
            <span>Description</span>
            <input value={f.description ?? ""} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Emoji (shown when there's no image)</span>
            <input value={f.emoji ?? ""} maxLength={8} onChange={(e) => setF({ ...f, emoji: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Illustration (PNG, JPG or WebP, up to 2 MB)</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {initial?.image && !file && <img src={initial.image} alt="" className="gca-thumb" />}
          </label>
          <fieldset className="gca-field gca-span2">
            <legend>Supported features (none selected = every feature where gifting is on)</legend>
            <div className="gca-checks">
              {FEATURES.map(([k, label]) => (
                <label key={k}>
                  <input type="checkbox" checked={(f.features ?? []).includes(k)} onChange={(e) => setF({ ...f, features: e.target.checked ? [...(f.features ?? []), k] : (f.features ?? []).filter((x: string) => x !== k) })} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="gca-field">
            <span>Countries (empty = everywhere)</span>
            <input value={f.countriesText ?? ""} placeholder="US, HT, CA" onChange={(e) => setF({ ...f, countriesText: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Status</span>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="gca-field">
            <span>Available from</span>
            <input type="date" value={f.startsAt ?? ""} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Available until</span>
            <input type="date" value={f.endsAt ?? ""} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
          </label>
        </div>
        {error && <p className="gca-error">{error}</p>}
        <div className="gca-actions">
          <button type="button" className="gca-btn gca-btn--outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="gca-btn gca-btn--primary" disabled={busy}>
            {busy && <Loader2 size={16} className="gca-spin" aria-hidden="true" />} Save gift
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CatalogPage() {
  const perms = usePerms();
  const [status, setStatus] = useState("");
  const q = useLoad(() => adminGcApi.gifts({ status: status || undefined }), [status]);
  const cats = useLoad(() => adminGcApi.categories(), []);
  const [edit, setEdit] = useState<Lean | null | "new">(null);
  const [error, setError] = useState("");
  const rows = (q.data as Lean[]) ?? [];
  const move = async (i: number, d: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await adminGcApi.reorderGifts(ids);
      void q.refetch();
    } catch (e) {
      setError(errText(e));
    }
  };
  return (
    <>
      <div className="gca-toolbar">
        <h2 className="gca-title">Gift Catalog</h2>
        <span className="gca-grow" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Active and inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
        </select>
        {perms.catalog && (
          <button type="button" className="gca-btn gca-btn--primary" onClick={() => setEdit("new")}>
            <Plus size={16} aria-hidden="true" /> New gift
          </button>
        )}
      </div>
      <p className="gca-muted gca-small">Gifts used in past transactions can be archived but never deleted; transactions keep the original name and price.</p>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "No gifts here."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Gift</th>
                <th className="gca-num">Coins</th>
                <th>Category</th>
                <th>Features</th>
                <th>Availability</th>
                <th>Status</th>
                <th className="gca-num">Times sent</th>
                <th>
                  <span className="gca-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g, i) => (
                <tr key={g.id}>
                  <td>
                    <span className="gca-giftcell">
                      {g.image ? <img src={g.image} alt="" className="gca-thumb" /> : <span className="gca-emoji">{g.emoji || "🎁"}</span>}
                      <span>
                        <strong>{g.name}</strong>
                        <span className="gca-muted gca-small gca-mono">{g.key ?? "—"}</span>
                      </span>
                    </span>
                  </td>
                  <td className="gca-num">{n(g.coinPrice)}</td>
                  <td>{g.categoryKey}</td>
                  <td className="gca-small">{g.features.length ? g.features.join(", ") : "All"}</td>
                  <td className="gca-small">
                    {g.startsAt || g.endsAt ? `${g.startsAt ? when(g.startsAt) : "now"} → ${g.endsAt ? when(g.endsAt) : "open"}` : "Always"}
                    {g.countries.length > 0 && <div className="gca-muted">{g.countries.join(", ")}</div>}
                  </td>
                  <td>
                    <span className={`gca-pill${g.status === "active" ? " is-on" : ""}`}>{g.status}</span>
                  </td>
                  <td className="gca-num">{n(g.timesSent)}</td>
                  <td className="gca-rowactions">
                    {perms.catalog && (
                      <>
                        <button type="button" className="gca-icon-btn" aria-label={`Move ${g.name} up`} disabled={i === 0} onClick={() => void move(i, -1)}>
                          <ArrowUp size={15} />
                        </button>
                        <button type="button" className="gca-icon-btn" aria-label={`Move ${g.name} down`} disabled={i === rows.length - 1} onClick={() => void move(i, 1)}>
                          <ArrowDown size={15} />
                        </button>
                        <button type="button" className="gca-icon-btn" aria-label={`Edit ${g.name}`} onClick={() => setEdit(g)}>
                          <Pencil size={15} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>
      {edit && (
        <GiftForm
          initial={edit === "new" ? null : edit}
          categories={(cats.data as Lean[]) ?? []}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            void q.refetch();
          }}
        />
      )}
    </>
  );
}

/* ================================================================ categories */

export function CategoriesPage() {
  const perms = usePerms();
  const q = useLoad(() => adminGcApi.categories(), []);
  const [form, setForm] = useState({ key: "", name: "", description: "", icon: "gift" });
  const [error, setError] = useState("");
  const rows = (q.data as Lean[]) ?? [];
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      q.setData(await adminGcApi.createCategory({ ...form, order: rows.length }));
      setForm({ key: "", name: "", description: "", icon: "gift" });
    } catch (err) {
      setError(errText(err));
    }
  };
  return (
    <>
      <h2 className="gca-title">Gift Categories</h2>
      <p className="gca-muted gca-small">Only active categories are shown to people.</p>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Identifier</th>
                <th>Description</th>
                <th className="gca-num">Order</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.key}>
                  <td>
                    <input className="gca-input-sm" defaultValue={c.name} disabled={!perms.catalog} aria-label={`Name of ${c.key}`} onBlur={(e) => e.target.value !== c.name && void adminGcApi.updateCategory(c.key, { name: e.target.value }).then(q.setData, (err) => setError(errText(err)))} />
                  </td>
                  <td className="gca-mono">{c.key}</td>
                  <td>
                    <input className="gca-input-sm" defaultValue={c.description} disabled={!perms.catalog} aria-label={`Description of ${c.key}`} onBlur={(e) => e.target.value !== c.description && void adminGcApi.updateCategory(c.key, { description: e.target.value }).then(q.setData, (err) => setError(errText(err)))} />
                  </td>
                  <td className="gca-num">
                    <input className="gca-input-sm gca-input-num" type="number" defaultValue={c.order} disabled={!perms.catalog} aria-label={`Order of ${c.key}`} onBlur={(e) => Number(e.target.value) !== c.order && void adminGcApi.updateCategory(c.key, { order: Number(e.target.value) }).then(q.setData, (err) => setError(errText(err)))} />
                  </td>
                  <td>
                    <Toggle checked={c.active} disabled={!perms.catalog} label={`${c.name} active`} onChange={(v) => void adminGcApi.updateCategory(c.key, { active: v }).then(q.setData, (err) => setError(errText(err)))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>
      {perms.catalog && (
        <form className="gca-card gca-inline-form" onSubmit={(e) => void create(e)}>
          <h2>New category</h2>
          <input placeholder="Name" value={form.name} required maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Name" />
          <input placeholder="identifier" value={form.key} required pattern="[a-z0-9-]{2,40}" onChange={(e) => setForm({ ...form, key: e.target.value.toLowerCase() })} aria-label="Identifier" />
          <input placeholder="Description" value={form.description} maxLength={200} onChange={(e) => setForm({ ...form, description: e.target.value })} aria-label="Description" />
          <button type="submit" className="gca-btn gca-btn--primary">
            <Plus size={16} aria-hidden="true" /> Add
          </button>
        </form>
      )}
    </>
  );
}

/* ================================================================ packages */

function PackageForm({ initial, onClose, onSaved }: { initial: Lean | null; onClose: () => void; onSaved: (rows: Lean[]) => void }) {
  const [f, setF] = useState<Lean>(() =>
    initial
      ? { ...initial, price: (initial.priceCents / 100).toFixed(2), countriesText: (initial.countries ?? []).join(", "), startsAt: dateIn(initial.startsAt), endsAt: dateIn(initial.endsAt) }
      : { key: "", name: "", coins: "", bonus: 0, price: "", currency: "usd", platforms: ["web"], countriesText: "", appleProductId: "", googleProductId: "", startsAt: "", endsAt: "", order: 0, popular: false, status: "inactive" },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      key: f.key,
      name: f.name,
      coins: Number(f.coins),
      bonus: Number(f.bonus) || 0,
      priceCents: Math.round(Number(f.price) * 100),
      currency: f.currency,
      platforms: f.platforms,
      countries: list(f.countriesText ?? ""),
      appleProductId: f.appleProductId,
      googleProductId: f.googleProductId,
      startsAt: f.startsAt || null,
      endsAt: f.endsAt || null,
      order: Number(f.order) || 0,
      popular: f.popular === true,
      status: f.status,
    };
    try {
      onSaved(initial ? await adminGcApi.updatePackage(initial.id, body) : await adminGcApi.createPackage(body));
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={initial ? `Edit ${initial.name}` : "New coin package"} onClose={onClose} wide>
      <form onSubmit={(e) => void save(e)}>
        <div className="gca-form2">
          <label className="gca-field">
            <span>Package name</span>
            <input value={f.name} required maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Identifier</span>
            <input value={f.key} required pattern="[a-z0-9-]+" disabled={Boolean(initial)} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase() })} />
          </label>
          <label className="gca-field">
            <span>Base coins</span>
            <input type="number" min={1} required value={f.coins} onChange={(e) => setF({ ...f, coins: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Bonus coins</span>
            <input type="number" min={0} value={f.bonus} onChange={(e) => setF({ ...f, bonus: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Price</span>
            <input type="number" min={0.5} step={0.01} required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
            {initial && <small className="gca-muted">Past purchases keep the price that was paid.</small>}
          </label>
          <label className="gca-field">
            <span>Currency</span>
            <input value={f.currency} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.toLowerCase() })} />
          </label>
          <fieldset className="gca-field gca-span2">
            <legend>Platforms</legend>
            <div className="gca-checks">
              {(
                [
                  ["web", "Web (Stripe)"],
                  ["ios", "iOS app (App Store)"],
                  ["android", "Android app (Google Play)"],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  <input type="checkbox" checked={(f.platforms ?? []).includes(k)} onChange={(e) => setF({ ...f, platforms: e.target.checked ? [...(f.platforms ?? []), k] : (f.platforms ?? []).filter((x: string) => x !== k) })} />
                  {label}
                </label>
              ))}
            </div>
            <small className="gca-muted">In-app purchases aren't connected yet; app packages are saved but not sold until store billing is added.</small>
          </fieldset>
          <label className="gca-field">
            <span>App Store product ID</span>
            <input value={f.appleProductId ?? ""} onChange={(e) => setF({ ...f, appleProductId: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Google Play product ID</span>
            <input value={f.googleProductId ?? ""} onChange={(e) => setF({ ...f, googleProductId: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Countries (empty = everywhere)</span>
            <input value={f.countriesText ?? ""} onChange={(e) => setF({ ...f, countriesText: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Status</span>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="gca-field">
            <span>Available from</span>
            <input type="date" value={f.startsAt ?? ""} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
          </label>
          <label className="gca-field">
            <span>Available until</span>
            <input type="date" value={f.endsAt ?? ""} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
          </label>
          <label className="gca-checkline">
            <input type="checkbox" checked={f.popular === true} onChange={(e) => setF({ ...f, popular: e.target.checked })} /> Mark as popular
          </label>
        </div>
        {error && <p className="gca-error">{error}</p>}
        <div className="gca-actions">
          <button type="button" className="gca-btn gca-btn--outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="gca-btn gca-btn--primary" disabled={busy}>
            Save package
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PackagesPage() {
  const perms = usePerms();
  const q = useLoad(() => adminGcApi.packages(), []);
  const [edit, setEdit] = useState<Lean | null | "new">(null);
  const rows = (q.data as Lean[]) ?? [];
  return (
    <>
      <div className="gca-toolbar">
        <h2 className="gca-title">Coin Packages</h2>
        <span className="gca-grow" />
        {perms.packages && (
          <button type="button" className="gca-btn gca-btn--primary" onClick={() => setEdit("new")}>
            <Plus size={16} aria-hidden="true" /> New package
          </button>
        )}
      </div>
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "No packages yet."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Package</th>
                <th className="gca-num">Coins</th>
                <th className="gca-num">Bonus</th>
                <th className="gca-num">Price</th>
                <th>Platforms</th>
                <th>Status</th>
                <th>
                  <span className="gca-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong> {p.popular && <span className="gca-pill">Popular</span>}
                    <div className="gca-muted gca-small gca-mono">{p.key}</div>
                  </td>
                  <td className="gca-num">{n(p.coins)}</td>
                  <td className="gca-num">{n(p.bonus)}</td>
                  <td className="gca-num">{usd(p.priceCents, String(p.currency ?? "usd").toUpperCase())}</td>
                  <td className="gca-small">{(p.platforms ?? []).join(", ")}</td>
                  <td>
                    <span className={`gca-pill${p.status === "active" ? " is-on" : ""}`}>{p.status}</span>
                  </td>
                  <td>
                    {perms.packages && (
                      <button type="button" className="gca-icon-btn" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}>
                        <Pencil size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>
      {edit && (
        <PackageForm
          initial={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={(r) => {
            q.setData(r);
            setEdit(null);
          }}
        />
      )}
    </>
  );
}

/* ================================================================ users & wallets */

export function UsersPage() {
  const perms = usePerms();
  const { id } = useParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Lean[] | null>(null);
  const [error, setError] = useState("");
  const detail = useLoad(() => (id ? adminGcApi.user(id) : Promise.resolve(null)), [id]);
  const [restrict, setRestrict] = useState<Lean | null>(null);
  const search = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      setResults(await adminGcApi.users(query));
    } catch (err) {
      setError(errText(err));
    }
  };
  const d = detail.data as Lean | null;
  return (
    <>
      <h2 className="gca-title">Users &amp; Wallets</h2>
      <form className="gca-search" role="search" onSubmit={(e) => void search(e)}>
        <Search size={16} aria-hidden="true" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Username, email or account ID" aria-label="Find an account" minLength={2} />
        <button type="submit" className="gca-btn gca-btn--primary gca-btn--sm">
          Search
        </button>
      </form>
      {error && <p className="gca-error">{error}</p>}
      {results && (
        <ul className="gca-rows gca-card">
          {results.map((u) => (
            <li key={u.id}>
              <Link to={`/admin/gifts-coins/users/${u.id}`}>
                {u.name} <span className="gca-muted">@{u.username}</span>
              </Link>
              <span className="gca-muted">{n(u.coins)} coins</span>
            </li>
          ))}
          {!results.length && <li className="gca-muted">No accounts found.</li>}
        </ul>
      )}
      {id && (
        <State loading={detail.loading && !d} error={detail.error} onRetry={detail.refetch}>
          {d && (
            <section className="gca-card">
              <div className="gca-toolbar">
                <h2>
                  {d.user.name} <span className="gca-muted">@{d.user.username}</span>
                </h2>
                <span className="gca-grow" />
                <button type="button" className="gca-btn gca-btn--outline gca-btn--sm" onClick={() => navigate(`/admin/gifts-coins/transactions?user=${d.user.id}`)} disabled={!perms.transactions}>
                  Transactions
                </button>
              </div>
              <div className="gca-stats gca-stats--sm">
                <div className="gca-stat">
                  <span>Coin balance</span>
                  <strong>{n(d.wallet.coins)}</strong>
                </div>
                <div className="gca-stat">
                  <span>Purchased / spent</span>
                  <strong>
                    {n(d.wallet.totalPurchased)} / {n(d.wallet.totalSpent)}
                  </strong>
                </div>
                <div className="gca-stat">
                  <span>Gifts sent / received</span>
                  <strong>
                    {n(d.gifts.sent)} / {n(d.gifts.received)}
                  </strong>
                </div>
                <div className="gca-stat">
                  <span>Earnings available / pending</span>
                  <strong>
                    {usd(d.earnings.availableCents)} / {usd(d.earnings.pendingCents)}
                  </strong>
                </div>
              </div>
              <dl className="gca-dl">
                <dt>Account</dt>
                <dd>
                  {d.user.active ? "Active" : "Inactive"} · age group {d.user.ageGroup} · {d.user.country || "country unknown"}
                </dd>
                <dt>Their own settings</dt>
                <dd>
                  Sending {d.preferences.sending ? "on" : "off"}, receiving {d.preferences.receiving ? "on" : "off"}, audience {d.preferences.audience}. <span className="gca-muted">Staff can't change these.</span>
                </dd>
                <dt>Payouts</dt>
                <dd>{d.earnings.payoutsEnabled ? "Stripe payouts enabled" : "No verified payout account"}</dd>
                <dt>Restrictions</dt>
                <dd>{d.restriction ? [d.restriction.sendBlocked && "sending restricted", d.restriction.receiveBlocked && "receiving restricted", d.restriction.monetizationSuspended && "monetization suspended", d.restriction.earningsHold && "earnings on hold"].filter(Boolean).join(", ") || "None" : "None"}</dd>
              </dl>
              {perms.restrict && (
                <div className="gca-restrict">
                  {(
                    [
                      ["sendBlocked", "Restrict sending gifts"],
                      ["receiveBlocked", "Restrict receiving gifts"],
                      ["monetizationSuspended", "Suspend monetization"],
                      ["earningsHold", "Hold earnings (pause payouts)"],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="gca-checkline">
                      <Toggle checked={Boolean(d.restriction?.[k])} label={label} onChange={(v) => setRestrict({ [k]: v, label })} />
                      {label}
                    </label>
                  ))}
                </div>
              )}
              <p className="gca-muted gca-small">Balances can't be edited here. Corrections are made as audited compensating entries (next release).</p>
            </section>
          )}
        </State>
      )}
      {restrict && id && (
        <ConfirmReason
          title={restrict.label}
          text="This takes effect immediately and is recorded in the audit log. Existing balances and earnings are kept."
          confirmLabel="Apply"
          onClose={() => setRestrict(null)}
          onConfirm={async (reason) => {
            const { label: _l, ...flags } = restrict;
            detail.setData(await adminGcApi.restrict(id, { ...flags, reason }));
          }}
        />
      )}
    </>
  );
}

/* ================================================================ transactions */

export function TransactionsPage() {
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const kind = params.get("kind") === "coins" ? "coins" : "gifts";
  const q = Object.fromEntries(params.entries());
  const data = useLoad(() => (kind === "coins" ? adminGcApi.coinTransactions(q) : adminGcApi.giftTransactions(q)), [params.toString()]);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next);
  };
  const d = data.data as Lean | null;
  return (
    <>
      <div className="gca-toolbar">
        <h2 className="gca-title">Transactions</h2>
        <span className="gca-grow" />
        {perms.export && (
          <button
            type="button"
            className="gca-btn gca-btn--outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                download(await adminGcApi.exportCsv(kind, q), `fockis-${kind}-transactions.csv`);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download size={16} aria-hidden="true" /> Export CSV
          </button>
        )}
      </div>
      <div className="gca-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={kind === "gifts"} className={kind === "gifts" ? "is-on" : ""} onClick={() => setParams({ kind: "gifts" })}>
          Gift transactions
        </button>
        <button type="button" role="tab" aria-selected={kind === "coins"} className={kind === "coins" ? "is-on" : ""} onClick={() => setParams({ kind: "coins" })}>
          Coin transactions
        </button>
      </div>
      <div className="gca-filters">
        <input aria-label="Account" placeholder="Username or account ID" defaultValue={q.user ?? ""} onBlur={(e) => set("user", e.target.value.trim())} />
        <input type="date" aria-label="From" value={q.from ?? ""} onChange={(e) => set("from", e.target.value)} />
        <input type="date" aria-label="To" value={q.to ?? ""} onChange={(e) => set("to", e.target.value)} />
        {kind === "gifts" ? (
          <>
            <select aria-label="Feature" value={q.feature ?? ""} onChange={(e) => set("feature", e.target.value)}>
              <option value="">All features</option>
              {FEATURES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <select aria-label="Status" value={q.status ?? ""} onChange={(e) => set("status", e.target.value)}>
              <option value="">Any status</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
            </select>
            <input aria-label="Reference" placeholder="GFT-…" defaultValue={q.reference ?? ""} onBlur={(e) => set("reference", e.target.value.trim())} />
          </>
        ) : (
          <select aria-label="Type" value={q.type ?? ""} onChange={(e) => set("type", e.target.value)}>
            <option value="">All types</option>
            <option value="PURCHASE">Purchases</option>
            <option value="GIFT_SENT">Gift spending</option>
            <option value="REFUND">Refund adjustments</option>
            <option value="BONUS">Promotional credits</option>
            <option value="GIFT_RECEIVED">Legacy gift credits</option>
          </select>
        )}
      </div>
      <State loading={data.loading && !d} error={data.error} onRetry={data.refetch} empty={d && !d.items.length ? "No transactions match." : false}>
        {d && (
          <div className="gca-tablewrap">
            {kind === "gifts" ? (
              <table className="gca-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Date</th>
                    <th>Sender</th>
                    <th>Recipient</th>
                    <th>Gift</th>
                    <th className="gca-num">Coins</th>
                    <th>Feature / content</th>
                    <th className="gca-num">Creator</th>
                    <th className="gca-num">Fockis</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((g: Lean) => (
                    <tr key={g.id}>
                      <td className="gca-mono">{g.reference}</td>
                      <td className="gca-small">{when(g.createdAt)}</td>
                      <td>@{g.sender.username || g.sender.name}</td>
                      <td>@{g.recipient.username || g.recipient.name}</td>
                      <td>
                        {g.emoji} {g.quantity > 1 ? `${g.quantity} × ` : ""}
                        {g.giftName}
                      </td>
                      <td className="gca-num">{n(g.coins)}</td>
                      <td className="gca-small">
                        {g.feature ?? "—"}
                        <div className="gca-muted gca-mono">{g.content}</div>
                      </td>
                      <td className="gca-num">{usd(g.creatorCents)}</td>
                      <td className="gca-num">{usd(g.platformCents)}</td>
                      <td>{g.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="gca-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Date</th>
                    <th>Account</th>
                    <th>Type</th>
                    <th className="gca-num">Coins</th>
                    <th className="gca-num">Price</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((c: Lean) => (
                    <tr key={c.id}>
                      <td className="gca-mono">{c.reference || "—"}</td>
                      <td className="gca-small">{when(c.createdAt)}</td>
                      <td>@{c.user.username || c.user.name}</td>
                      <td>{c.type}</td>
                      <td className="gca-num">{n(c.amount)}</td>
                      <td className="gca-num">{usd(c.priceCents)}</td>
                      <td className="gca-small">{c.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </State>
      {d && <Pager page={d.page} pages={d.pages} onPage={(p) => set("page", String(p))} />}
    </>
  );
}

/* ================================================================ reconciliation */

export function ReconciliationPage() {
  const [page, setPage] = useState(1);
  const q = useLoad(() => adminGcApi.reconciliation(page), [page]);
  const d = q.data as Lean | null;
  return (
    <>
      <h2 className="gca-title">Reconciliation</h2>
      <p className="gca-note">Read-only. This report changes nothing. Corrections need approval and are made as new compensating entries, never by editing records.</p>
      <State loading={q.loading && !d} error={q.error} onRetry={q.refetch}>
        {d && (
          <>
            <section className="gca-card">
              <h2>Wallets that don't match their ledger ({d.wallets.length})</h2>
              {d.wallets.length ? (
                <table className="gca-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="gca-num">Balance</th>
                      <th className="gca-num">Ledger total</th>
                      <th className="gca-num">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.wallets.map((w: Lean, i: number) => (
                      <tr key={i}>
                        <td>@{w.user.username ?? w.user.id}</td>
                        <td className="gca-num">{n(w.coins)}</td>
                        <td className="gca-num">{n(w.ledger)}</td>
                        <td className="gca-num">{n(w.difference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="gca-muted">None in this page of wallets.</p>
              )}
            </section>
            <section className="gca-card">
              <h2>Payments credited more than once ({d.duplicatePurchases.length})</h2>
              {d.duplicatePurchases.length ? (
                <table className="gca-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Account</th>
                      <th className="gca-num">Credits</th>
                      <th className="gca-num">Coins credited</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.duplicatePurchases.map((p: Lean) => (
                      <tr key={p.reference}>
                        <td className="gca-mono">{p.reference}</td>
                        <td>@{p.user.username ?? p.user.id}</td>
                        <td className="gca-num">{p.credits}</td>
                        <td className="gca-num">{n(p.coins)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="gca-muted">None found.</p>
              )}
            </section>
            <section className="gca-card">
              <h2>Creator earnings that don't match gifts and withdrawals ({d.creators.length})</h2>
              <p className="gca-muted gca-small">Expected = gifts received (older gifts at 100 coins = $1) − withdrawals. Positive difference = more withdrawable than expected.</p>
              {d.creators.length ? (
                <table className="gca-table">
                  <thead>
                    <tr>
                      <th>Creator</th>
                      <th className="gca-num">Available</th>
                      <th className="gca-num">Pending</th>
                      <th className="gca-num">Withdrawn</th>
                      <th className="gca-num">Expected balance</th>
                      <th className="gca-num">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.creators.map((c: Lean) => (
                      <tr key={c.userId}>
                        <td>@{c.user.username ?? c.userId}</td>
                        <td className="gca-num">{usd(c.availableCents)}</td>
                        <td className="gca-num">{usd(c.pendingCents)}</td>
                        <td className="gca-num">{usd(c.withdrawnCents)}</td>
                        <td className="gca-num">{usd(c.expectedCents)}</td>
                        <td className="gca-num">
                          <strong>{usd(c.differenceCents)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="gca-muted">None in this page of creators.</p>
              )}
            </section>
            <Pager page={page} pages={page + (d.wallets.length || d.creators.length || d.scanned.creators === 200 ? 1 : 0)} onPage={setPage} />
          </>
        )}
      </State>
    </>
  );
}

/* ================================================================ risk */

export function RiskPage() {
  const [status, setStatus] = useState("open");
  const q = useLoad(() => adminGcApi.risk({ status: status || undefined }), [status]);
  const [error, setError] = useState("");
  const rows = (q.data as Lean[]) ?? [];
  return (
    <>
      <div className="gca-toolbar">
        <h2 className="gca-title">Fraud &amp; Risk</h2>
        <span className="gca-grow" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="open">Open</option>
          <option value="reviewing">Reviewing</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
          <option value="">All</option>
        </select>
      </div>
      <p className="gca-muted gca-small">Chargebacks and refunds reported by Stripe, and gifts that couldn't complete, are flagged here. Open chargebacks pause new gifts from that account until reviewed.</p>
      {error && <p className="gca-error">{error}</p>}
      <State loading={q.loading && !q.data} error={q.error} onRetry={q.refetch} empty={!rows.length && "Nothing flagged."}>
        <div className="gca-tablewrap">
          <table className="gca-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Category</th>
                <th>Account</th>
                <th>Transaction</th>
                <th>Created</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.reference}>
                  <td className="gca-mono">{r.reference}</td>
                  <td>{r.category.replace(/_/g, " ")}</td>
                  <td>{r.userId ? <Link to={`/admin/gifts-coins/users/${r.userId}`}>Open account</Link> : "—"}</td>
                  <td className="gca-mono">{r.transactionRef || "—"}</td>
                  <td className="gca-small">{when(r.createdAt)}</td>
                  <td>
                    <select
                      value={r.status}
                      aria-label={`Status of ${r.reference}`}
                      onChange={(e) => {
                        const resolution = e.target.value === "resolved" || e.target.value === "dismissed" ? window.prompt("Resolution (recorded in the audit log):") ?? "" : "";
                        void adminGcApi.resolveRisk(r.reference, { status: e.target.value, resolution }).then(q.refetch, (err) => setError(errText(err)));
                      }}
                    >
                      <option value="open" disabled>
                        Open
                      </option>
                      <option value="reviewing">Reviewing</option>
                      <option value="resolved">Resolved</option>
                      <option value="dismissed">Dismissed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>
    </>
  );
}

/* ================================================================ audit */

export function AuditPage() {
  const [page, setPage] = useState(1);
  const q = useLoad(() => adminGcApi.audit({ page }), [page]);
  const d = q.data as Lean | null;
  const show = (v: unknown) => (v === null || v === undefined ? "—" : JSON.stringify(v));
  return (
    <>
      <h2 className="gca-title">Audit Logs</h2>
      <p className="gca-muted gca-small">Every change to gifting settings, features, catalog, prices, commissions, restrictions and exports. Records can't be edited or deleted.</p>
      <State loading={q.loading && !d} error={q.error} onRetry={q.refetch} empty={d && !d.items.length ? "No changes recorded yet." : false}>
        {d && (
          <div className="gca-tablewrap">
            <table className="gca-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Administrator</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Before</th>
                  <th>After</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((r: Lean) => (
                  <tr key={r.id}>
                    <td className="gca-small">{when(r.createdAt)}</td>
                    <td>{r.actor.name ?? r.actor.id}</td>
                    <td className="gca-mono">{r.action}</td>
                    <td className="gca-mono">{r.target}</td>
                    <td className="gca-code">{show(r.before)}</td>
                    <td className="gca-code">{show(r.after)}</td>
                    <td className="gca-small">{r.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </State>
      {d && <Pager page={d.page} pages={d.pages} onPage={setPage} />}
    </>
  );
}

