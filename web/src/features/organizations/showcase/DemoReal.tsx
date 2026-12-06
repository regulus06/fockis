/**
 * DemoReal.tsx — the Showcase demonstrations of the 12 non-faith categories,
 * built from the REAL category components with fictional data:
 *
 *   website   CategoryWebsite          (same component as real organizations)
 *   create    CategoryFields + tools + CategoryWebsite preview (the wizard's
 *             category steps, same configuration)
 *   admin     CategoryDashboardPanel + CategoryItemsManager (memory adapter)
 *   portal    CategoryPortalPanel
 *   features  the category's tools from category-config
 *
 * Nothing is sent to the API: records live in memory (memoryAdapter), forms
 * show a "simulated" confirmation, and Reset restores the sample content.
 */

import { useMemo, useState } from "react";
import { Boxes, Check, Globe, LayoutDashboard, Settings2 } from "lucide-react";

import CategoryWebsite, { type SiteActions } from "../categories/CategoryWebsite";
import CategoryFields from "../categories/CategoryFields";
import CategoryItemsManager from "../categories/CategoryItemsManager";
import { CategoryDashboardPanel, CategoryPortalPanel } from "../categories/CategoryPanels";
import { activeKinds, categoryDef, defaultFeatures, memoryAdapter, missingRequired, type OrgItem } from "../categories/categoryConfig";
import { SAMPLES, sampleSite } from "../categories/demoContent";
import { typesForCategory, type PlatformCategory } from "../ui/orgTerminology";
import { SHARED_FEATURES, type DemoModel } from "./showcaseData";
import { useShowcaseText } from "./showcaseText";

/** The demo organization: Showcase name/tagline, sample records, photo. */
function demoData(m: DemoModel, photo: string | null, features?: string[], profile?: Record<string, unknown>, items?: OrgItem[]) {
  const d = sampleSite(m.category, { heroImage: photo, features, profile });
  d.org = { ...d.org, name: m.org.name, initials: m.org.initials, tagline: m.org.tagline, city: m.org.city };
  if (items) d.items = items;
  return d;
}

export function RealDemoWebsite({ m, photo, page, go, simulate, openPortal }: { m: DemoModel; photo: string | null; page: string; go: (p: string) => void; simulate: (what: string) => void; openPortal: () => void }): React.JSX.Element {
  const data = useMemo(() => demoData(m, photo), [m, photo]);
  const actions: SiteActions = useMemo(
    () => ({
      portalName: m.portalName,
      sendRequest: async (r) => {
        simulate(r.subject);
        return null;
      },
      give: () => simulate("Donation"),
      openEvent: (e) => simulate(e.title),
      openMedia: (x) => simulate(x.title),
      openPortal,
    }),
    [m, simulate, openPortal],
  );
  return <CategoryWebsite data={data} actions={actions} page={page} go={go} />;
}

/* ------------------------------------------------------------- create */

export function RealDemoCreate({ m, photo, simulate }: { m: DemoModel; photo: string | null; simulate: (what: string) => void }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const def = categoryDef(m.category);
  const types = typesForCategory(m.category as PlatformCategory);
  const [type, setType] = useState("");
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<Record<string, unknown>>({});
  const [features, setFeatures] = useState<string[]>(() => defaultFeatures(m.category));
  const [page, setPage] = useState("home");
  const missing = missingRequired(def.profile, profile);
  return (
    <div className="fo fkdx-panel fkdr-create">
      <div className="fkdr-steps">
        <section className="fkdx-card">
          <h3>1. {tx("category")}</h3>
          <label className="fkcf__field">
            <span className="fkcf__label">Organization name *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={m.org.name} maxLength={120} />
          </label>
          <label className="fkcf__field">
            <span className="fkcf__label">Organization type *</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">—</option>
              {types.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        </section>
        <section className="fkdx-card">
          <h3>2. About your organization</h3>
          <CategoryFields fields={def.profile} values={profile} onChange={setProfile} idPrefix="fkdr" />
        </section>
        <section className="fkdx-card">
          <h3>3. Tools</h3>
          <div className="fkdr-tools">
            {def.features.map((f) => {
              const on = features.includes(f.key);
              return (
                <label key={f.key} className={on ? "is-on" : ""}>
                  <input type="checkbox" checked={on} onChange={() => setFeatures((l) => (on ? l.filter((k) => k !== f.key) : [...l, f.key]))} /> {f.label}
                </label>
              );
            })}
          </div>
          <button
            type="button"
            className="fksc-btn fksc-btn--primary"
            onClick={() => simulate(!name.trim() || !type || missing.length ? `Missing: ${[!name.trim() && "name", !type && "type", ...missing.map((f) => f.label)].filter(Boolean).join(", ")}` : `Create ${name.trim()}`)}
          >
            Create organization (demo)
          </button>
        </section>
      </div>
      <section className="fkdr-preview">
        <div className="fkdr-preview__head">
          <strong>Website preview</strong>
          <small>Same template the real organization receives</small>
        </div>
        <div className="fkds-host fkdr-preview__frame">
          <CategoryWebsite
            data={demoData(m, photo, features, profile)}
            actions={{ portalName: m.portalName, sendRequest: async () => null, openEvent: () => undefined, openMedia: () => undefined, openPortal: () => undefined }}
            page={page}
            go={setPage}
          />
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------- admin */

export function RealDemoAdmin({ m }: { m: DemoModel }): React.JSX.Element {
  const def = categoryDef(m.category);
  const [features, setFeatures] = useState<string[]>(() => defaultFeatures(m.category));
  const [profile, setProfile] = useState<Record<string, unknown>>(() => ({ ...(SAMPLES[m.category]?.profile ?? {}) }));
  const [rows, setRows] = useState<OrgItem[]>(() => SAMPLES[m.category]?.items ?? []);
  const adapter = useMemo(() => {
    const a = memoryAdapter(rows);
    // keep the counts / portal in step with what the visitor edits
    const sync = async <T,>(p: Promise<T>) => {
      const r = await p;
      setRows(await Promise.all(def.kinds.map((k) => a.list(k.kind))).then((l) => l.flat()));
      return r;
    };
    return { list: a.list, create: (i: Parameters<typeof a.create>[0]) => sync(a.create(i)), update: (id: string, i: Parameters<typeof a.update>[1]) => sync(a.update(id, i)), remove: (id: string) => sync(a.remove(id)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.category]);
  const [view, setView] = useState("dashboard");
  const kinds = activeKinds(m.category, features);
  const counts = useMemo(() => {
    const c: Record<string, { total: number; published: number }> = {};
    for (const r of rows) {
      c[r.kind] ??= { total: 0, published: 0 };
      c[r.kind].total++;
      if (r.status === "published") c[r.kind].published++;
    }
    return c;
  }, [rows]);
  const kind = kinds.find((k) => k.kind === view);
  return (
    <div className="fo fkdx-admin">
      <aside className="fkdx-admin__nav" aria-label="Administration">
        <div className="fkdx-admin__org">
          <span className="fkds-logo" style={{ background: m.color }}>
            {m.org.initials}
          </span>
          <b>{m.org.name}</b>
        </div>
        <button type="button" className={view === "dashboard" ? "is-on" : ""} onClick={() => setView("dashboard")}>
          <LayoutDashboard aria-hidden="true" /> Dashboard
        </button>
        {kinds.map((k) => (
          <button key={k.kind} type="button" className={view === k.kind ? "is-on" : ""} onClick={() => setView(k.kind)}>
            <Boxes aria-hidden="true" /> {k.plural}
          </button>
        ))}
        <button type="button" className={view === "website" ? "is-on" : ""} onClick={() => setView("website")}>
          <Settings2 aria-hidden="true" /> Website & tools
        </button>
      </aside>
      <div className="fkdx-admin__main">
        {view === "dashboard" && (
          <>
            <div className="fo-pagehead">
              <div>
                <h1>Organization Dashboard</h1>
                <p>{def.portal} · fictional sample data</p>
              </div>
            </div>
            <CategoryDashboardPanel organizationId={`demo-${m.category}`} category={m.category} features={features} counts={counts} linkTo={setView} />
          </>
        )}
        {kind && <CategoryItemsManager key={kind.kind} kind={kind} adapter={adapter} />}
        {view === "website" && (
          <div className="fkca">
            <div className="fo-pagehead">
              <div>
                <h1>Website & tools</h1>
                <p>Only the tools made for this category are listed.</p>
              </div>
            </div>
            <section className="fo-card fkca__card">
              <h2>Tools</h2>
              <div className="fkca__tools">
                {def.features.map((f) => {
                  const on = features.includes(f.key);
                  return (
                    <div key={f.key} className={"fkca__tool" + (on ? " is-on" : "")}>
                      <label>
                        <input type="checkbox" checked={on} onChange={() => setFeatures((l) => (on ? l.filter((k) => k !== f.key) : [...l, f.key]))} />
                        <span>
                          <strong>{f.label}</strong>
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="fo-card fkca__card">
              <h2>About the organization</h2>
              <CategoryFields fields={def.profile} values={profile} onChange={setProfile} idPrefix="fkdra" />
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- portal */

export function RealDemoPortal({ m, openSite }: { m: DemoModel; openSite: () => void }): React.JSX.Element {
  const items = SAMPLES[m.category]?.items ?? [];
  const requests = useMemo(
    () => [
      { id: "r1", subject: `${m.portalName}: welcome request`, status: "resolved", createdAt: new Date(Date.now() - 6 * 864e5).toISOString() },
      { id: "r2", subject: "Registration", status: "in_progress", createdAt: new Date(Date.now() - 864e5).toISOString() },
    ],
    [m],
  );
  return (
    <div className="fo fkdx-panel fkdx-portal" style={{ ["--a" as string]: m.color, ["--b" as string]: m.colorDark }}>
      <header className="fkdx-portal__head">
        <span className="fkds-logo">{m.org.initials}</span>
        <div>
          <small>{m.portalName}</small>
          <h2>{m.portal.greeting}</h2>
        </div>
      </header>
      <CategoryPortalPanel organizationId={`demo-${m.category}`} category={m.category} features={defaultFeatures(m.category)} items={items} requests={requests} onOpenSite={openSite} />
    </div>
  );
}

/* ----------------------------------------------------------- features */

export function RealDemoFeatures({ m }: { m: DemoModel }): React.JSX.Element {
  const { tx } = useShowcaseText();
  const def = categoryDef(m.category);
  return (
    <div className="fkdx-panel fkdx-features">
      <div className="fkdx-card">
        <h3>{tx("available")}</h3>
        <ul className="fkdx-checks">
          {def.features.map((f) => (
            <li key={f.key}>
              <Check aria-hidden="true" /> {f.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="fkdx-card">
        <h3>
          <Globe aria-hidden="true" /> Website pages
        </h3>
        <ul className="fkdx-checks">
          {def.kinds.map((k) => (
            <li key={k.kind}>
              <Check aria-hidden="true" /> {k.plural}
            </li>
          ))}
        </ul>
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
