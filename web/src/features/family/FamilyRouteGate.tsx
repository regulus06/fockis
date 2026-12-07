import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";

import { getToken } from "../../utils/auth";
import { familyApi, type FeatureKey } from "./familyApi";
import { familyError, featureLabel, loadFamilyMe, Notice, useFamilyText } from "./familyShared";
import "./Family.scss";

/** Same paths as the server's FEATURE_WEB_PATHS ("=" means exact). */
const WEB_PATHS: Record<FeatureKey, string[]> = {
  feed: ["=/", "/feed"],
  waves: ["/waves"],
  live: ["/live", "/my-live"],
  meetings: ["/meetings"],
  messages: ["/messages"],
  groups: ["/groups"],
  events: ["/events"],
  marketplace: ["/shop", "/orders", "/realestate", "/travel"],
  news: ["/news"],
  organizations: ["/organizations", "/church"],
  academy: ["/academy"],
  careers: ["/careers", "/employer"],
  website_studio: ["/website-studio"],
  payments: ["/wallet", "/payments", "/checkout"],
  subscriptions: ["/subscriptions"],
};

export function featureForWebPath(pathname: string): FeatureKey | null {
  for (const key of Object.keys(WEB_PATHS) as FeatureKey[]) {
    if (WEB_PATHS[key].some((p) => (p.startsWith("=") ? pathname === p.slice(1) : pathname === p || pathname.startsWith(`${p}/`)))) return key;
  }
  return null;
}

/**
 * Shows a clear "limited by your family settings" screen when a supervised
 * teen opens a restricted page. The server refuses the same features on
 * every API call; this only makes the reason visible.
 */
export default function FamilyRouteGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const feature = featureForWebPath(pathname);
  const [state, setState] = useState<{ feature: FeatureKey; access: string } | null>(null);

  useEffect(() => {
    let live = true;
    setState(null);
    if (!feature || !getToken()) return;
    loadFamilyMe()
      .then((me) => {
        if (!live || me?.role !== "teen" || !me.teen) return;
        const access = me.teen.access[feature];
        if (access === "restricted" || access === "requires_approval") setState({ feature, access });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [feature]);

  if (!state) return <>{children}</>;
  return <Restricted feature={state.feature} access={state.access} />;
}

function Restricted({ feature, access }: { feature: FeatureKey; access: string }) {
  const { t } = useFamilyText();
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const name = featureLabel(t, feature);
  const ask = async () => {
    try {
      await familyApi.createRequest({ type: access === "requires_approval" ? "feature_access" : "restriction_review", feature });
      setMsg({ kind: "ok", text: t("rs_asked") });
    } catch (e) {
      setMsg({ kind: "error", text: familyError(t, e) });
    }
  };
  return (
    <main className="fk-fam-blocked">
      <div className="fk-fam-blocked__card" role="alert">
        <span className="fk-fam-hero__icon" style={{ background: "#edf4ff", color: "#0057ff" }} aria-hidden="true">
          <Lock size={30} />
        </span>
        <h1>{t("rs_title")}</h1>
        <p>{access === "requires_approval" ? t("rs_textApproval", { feature: name }) : t("rs_textRestricted", { feature: name })}</p>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <div className="fk-fam-actions">
          <Link className="fk-fam-btn fk-fam-btn--ghost" to="/settings/family">
            {t("rs_settings")}
          </Link>
          {!msg || msg.kind === "error" ? (
            <button type="button" className="fk-fam-btn" onClick={() => void ask()}>
              {t("rs_ask")}
            </button>
          ) : null}
        </div>
        <p className="fk-fam-muted">{t("rs_safety")}</p>
        <p>
          <Link className="fk-fam-link" to="/help">
            {t("pf_rHelp")}
          </Link>{" "}
          ·{" "}
          <Link className="fk-fam-link" to="/settings/policy/safety">
            {t("pf_rReport")}
          </Link>
        </p>
      </div>
    </main>
  );
}
