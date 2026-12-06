/**
 * DemoCenter.tsx — /organizations/demo/:slug
 *
 * A fictional demonstration website with the Demo Mode toolbar: category
 * selector, previous / next model, Public Website · Creation Form · Admin
 * Dashboard · Portal · Features, desktop / tablet / mobile preview, full
 * screen and presentation mode (arrow keys switch models), Reset Demo,
 * Create Organization and Request a Demonstration.
 *
 * The view, page and device live in the URL so every state can be shared.
 * Demo pages are not indexed by search engines.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutDashboard,
  ListChecks,
  Maximize,
  Minimize,
  Monitor,
  MonitorPlay,
  PenSquare,
  RotateCcw,
  Smartphone,
  Tablet,
  UserRound,
  Globe,
} from "lucide-react";

import FockisFMark from "../ui/FockisFMark";
import { useOrgFonts } from "../ui/orgUi";
import { DEMO_MODELS, modelBySlug } from "./showcaseData";
import DemoWebsite from "./DemoSites";
import { DemoAdmin, DemoCreate, DemoFeatures, DemoPortal } from "./DemoApps";
import { RealDemoAdmin, RealDemoCreate, RealDemoFeatures, RealDemoPortal, RealDemoWebsite } from "./DemoReal";
import { photoUrl, useShowcasePhotos } from "./ShowcaseParts";
import DemoRequestDialog from "./DemoRequestDialog";
import { useShowcaseSeo } from "./ShowcaseParts";
import { useShowcaseText, type ShowcaseKey } from "./showcaseText";
import "../ui/fockisOrgTheme.scss";
import "./showcase.scss";

const VIEWS: { id: string; key: ShowcaseKey; icon: typeof Globe }[] = [
  { id: "site", key: "publicSite", icon: Globe },
  { id: "create", key: "creationForm", icon: PenSquare },
  { id: "admin", key: "adminDashboard", icon: LayoutDashboard },
  { id: "portal", key: "portal", icon: UserRound },
  { id: "features", key: "availableFeatures", icon: ListChecks },
];
const DEVICES: { id: string; key: ShowcaseKey; icon: typeof Globe }[] = [
  { id: "desktop", key: "desktop", icon: Monitor },
  { id: "tablet", key: "tablet", icon: Tablet },
  { id: "mobile", key: "mobile", icon: Smartphone },
];

export default function DemoCenter(): React.JSX.Element {
  useOrgFonts("#ffffff");
  const { slug } = useParams();
  const m = modelBySlug(slug);
  const { tx, desc } = useShowcaseText();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.id === params.get("view")) ? (params.get("view") as string) : "site";
  const device = DEVICES.some((d) => d.id === params.get("device")) ? (params.get("device") as string) : "desktop";
  const photos = useShowcasePhotos();
  const page = m?.pages.includes(params.get("page") ?? "") ? (params.get("page") as string) : "Home";
  const present = params.get("present") === "1";
  const [hidden, setHidden] = useState(false);
  const [full, setFull] = useState(false);
  const [toast, setToast] = useState("");
  const [nonce, setNonce] = useState(0);
  const [asking, setAsking] = useState(false);
  const timer = useRef<number>();
  const top = useRef<HTMLDivElement>(null);

  useShowcaseSeo({
    title: m ? `${m.org.name} — Demo ${tx("showcase")} | Fockis Organizations` : tx("title"),
    description: m ? `${tx("demoMode")}: ${desc(m.slug)}` : tx("metaDescription"),
    path: `/organizations/demo/${slug ?? ""}`,
    index: false,
  });

  const set = useCallback(
    (patch: Record<string, string | null>) => {
      const n = new URLSearchParams(params);
      Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
      setParams(n, { replace: true });
    },
    [params, setParams],
  );

  const idx = DEMO_MODELS.findIndex((x) => x.slug === slug);
  const goModel = useCallback(
    (d: number) => {
      const next = DEMO_MODELS[(idx + d + DEMO_MODELS.length) % DEMO_MODELS.length];
      const n = new URLSearchParams(params);
      n.delete("page");
      navigate(`/organizations/demo/${next.slug}?${n.toString()}`);
    },
    [idx, navigate, params],
  );

  const simulate = useCallback(
    (what: string) => {
      setToast(`${what}: ${tx("simulated")}`);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(""), 3800);
    },
    [tx],
  );

  // Arrow keys switch models while presenting (not while typing in a form).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || asking) return;
      if (!present && !full) return;
      if (e.key === "ArrowRight") goModel(1);
      if (e.key === "ArrowLeft") goModel(-1);
      if (e.key === "Escape" && present) set({ present: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goModel, present, full, asking, set]);

  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  useEffect(() => {
    top.current?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [slug, view, page]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!m) return <Navigate to="/organizations/showcase" replace />;

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* not allowed in this browser */
    }
  };

  const reset = () => {
    setNonce((n) => n + 1);
    set({ page: null });
    setToast(tx("resetDone"));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(""), 2500);
  };

  const photo = photoUrl(photos, m.slug);
  const realPage = params.get("page") || "home";
  const goReal = (p: string) => set({ page: p === "home" ? null : p, view: null });
  const ctx = { m, page, go: (p: string) => set({ page: p === "Home" ? null : p, view: null }), simulate };
  const showBar = !hidden;

  return (
    <div className={`fkdz ${present ? "fkdz--present" : ""} fkdz--${device}`}>
      <div className="fkdz-top">
      {showBar && (
        <div className="fkdz-bar" role="toolbar" aria-label="Demo Mode">
          <div className="fkdz-bar__row">
            <Link to="/organizations/showcase" className="fkdz-brand" aria-label={tx("backShowcase")}>
              <FockisFMark size={22} />
              <span className="fkdz-hide-sm">
                <ArrowLeft aria-hidden="true" /> {tx("backShowcase")}
              </span>
            </Link>
            <div className="fkdz-model">
              <button type="button" className="fkdz-btn" aria-label={tx("previous")} onClick={() => goModel(-1)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <select
                value={m.slug}
                aria-label={tx("category")}
                onChange={(e) => {
                  const n = new URLSearchParams(params);
                  n.delete("page");
                  navigate(`/organizations/demo/${e.target.value}?${n.toString()}`);
                }}
              >
                {DEMO_MODELS.map((x, i) => (
                  <option key={x.slug} value={x.slug}>
                    {i + 1}. {x.org.name}
                  </option>
                ))}
              </select>
              <button type="button" className="fkdz-btn" aria-label={tx("next")} onClick={() => goModel(1)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
            <div className="fkdz-views" role="tablist" aria-label={tx("demoMode")}>
              {VIEWS.map((v) => (
                <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? "is-on" : ""} onClick={() => set({ view: v.id === "site" ? null : v.id })}>
                  <v.icon aria-hidden="true" /> <span>{v.key === "portal" ? m.portalName : tx(v.key)}</span>
                </button>
              ))}
            </div>
            <div className="fkdz-tools">
              {DEVICES.map((d) => (
                <button key={d.id} type="button" className={"fkdz-btn" + (device === d.id ? " is-on" : "")} aria-pressed={device === d.id} aria-label={tx(d.key)} title={tx(d.key)} onClick={() => set({ device: d.id === "desktop" ? null : d.id })}>
                  <d.icon aria-hidden="true" />
                </button>
              ))}
              <button type="button" className="fkdz-btn" aria-label={full ? tx("exitFullscreen") : tx("fullscreen")} title={full ? tx("exitFullscreen") : tx("fullscreen")} onClick={toggleFull}>
                {full ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
              </button>
              <button type="button" className={"fkdz-btn" + (present ? " is-on" : "")} aria-pressed={present} title={present ? tx("exitPresent") : tx("present")} aria-label={present ? tx("exitPresent") : tx("present")} onClick={() => set({ present: present ? null : "1" })}>
                <MonitorPlay aria-hidden="true" />
              </button>
              <button type="button" className="fkdz-btn" title={tx("resetDemo")} aria-label={tx("resetDemo")} onClick={reset}>
                <RotateCcw aria-hidden="true" />
              </button>
              <button type="button" className="fkdz-btn" title={tx("hideToolbar")} aria-label={tx("hideToolbar")} onClick={() => setHidden(true)}>
                <EyeOff aria-hidden="true" />
              </button>
              <Link to="/organizations/new" className="fksc-btn fksc-btn--gold fksc-btn--sm fkdz-hide-md">
                {tx("createOrg")}
              </Link>
              <button type="button" className="fksc-btn fksc-btn--light fksc-btn--sm fkdz-hide-md" onClick={() => setAsking(true)}>
                {tx("requestDemo")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="fkdz-ribbon" role="note">
        {tx("demoMode")} · {m.org.name}
        {!showBar && (
          <button type="button" className="fkdz-ribbon__show" onClick={() => setHidden(false)}>
            <Eye aria-hidden="true" /> {tx("showToolbar")}
          </button>
        )}
      </div>
      </div>

      <div className="fkdz-stage" ref={top}>
        <div className="fkdz-frame">
          <div key={`${m.slug}-${nonce}`} className="fkdz-content">
            {/* Faith keeps its church demonstration; the 12 other categories run the
                real category components (CategoryWebsite, CategoryFields,
                CategoryItemsManager, panels) with fictional data in memory. */}
            {m.slug === "church" ? (
              <>
                {view === "site" && <DemoWebsite ctx={ctx} openPortal={() => set({ view: "portal" })} />}
                {view === "create" && <DemoCreate m={m} />}
                {view === "admin" && <DemoAdmin m={m} simulate={simulate} />}
                {view === "portal" && <DemoPortal m={m} simulate={simulate} />}
                {view === "features" && <DemoFeatures m={m} />}
              </>
            ) : (
              <>
                {view === "site" && <RealDemoWebsite m={m} photo={photo} page={realPage} go={goReal} simulate={simulate} openPortal={() => set({ view: "portal" })} />}
                {view === "create" && <RealDemoCreate m={m} photo={photo} simulate={simulate} />}
                {view === "admin" && <RealDemoAdmin m={m} />}
                {view === "portal" && <RealDemoPortal m={m} openSite={() => set({ view: null })} />}
                {view === "features" && <RealDemoFeatures m={m} />}
              </>
            )}
          </div>
        </div>
      </div>

      {toast && (
        <div className="fkdz-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      {asking && <DemoRequestDialog category={m.category} onClose={() => setAsking(false)} />}
    </div>
  );
}
