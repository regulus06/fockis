import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";

import api from "../../api/api";
import { reauthHeaders } from "../admin/security/securityAdminApi";
import { API_BASE_URL } from "../../pages/Login/loginApi";
import { familyError, Notice, useFamilyText, useReauthRunner } from "./familyShared";

type Linked = { provider: "apple" | "google" | "microsoft"; linked: boolean; linkedAt: string | null };
const NAME: Record<string, string> = { apple: "Apple", google: "Google", microsoft: "Microsoft" };

/**
 * Settings → Connected sign-in methods. Shown only when at least one
 * provider is set up on the server (no buttons that can't work).
 */
export default function SocialSignInCard({ idPrefix }: { idPrefix: string }) {
  const { t, date } = useFamilyText();
  const { run, dialog } = useReauthRunner(t);
  const [items, setItems] = useState<Linked[] | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    api.get("/auth/social/linked").then((r) => setItems(r.data.providers ?? []), () => setItems([]));
    const q = new URLSearchParams(window.location.search);
    const result = q.get("social");
    const name = NAME[q.get("provider") ?? ""] ?? "";
    if (result === "linked") setMsg({ kind: "ok", text: t("so_linked", { provider: name }) });
    if (result === "link_taken") setMsg({ kind: "error", text: t("so_linkTaken", { provider: name }) });
  }, [t]);

  if (!items || !items.length) return null;

  const connect = async (p: string) => {
    setMsg(null);
    try {
      await run(async () => {
        const r = await api.post(`/auth/social/${p}/link-ticket`, {}, { headers: reauthHeaders() });
        window.location.assign(`${API_BASE_URL}/auth/social/${p}/start?link=${encodeURIComponent(r.data.ticket)}`);
      });
    } catch (e) {
      const text = familyError(t, e);
      if (text) setMsg({ kind: "error", text });
    }
  };
  const disconnect = async (p: string) => {
    setMsg(null);
    try {
      await run(async () => {
        const r = await api.delete(`/auth/social/${p}`, { headers: reauthHeaders() });
        setItems(r.data.providers ?? []);
      });
    } catch (e) {
      const text = familyError(t, e);
      if (text) setMsg({ kind: "error", text });
    }
  };

  return (
    <section className="fk-account-settings__card" aria-labelledby={`${idPrefix}-social-title`} id="sign-in-methods">
      <div className="fk-account-settings__card-heading">
        <span className="fk-account-settings__icon fk-account-settings__icon--blue" aria-hidden="true">
          <KeyRound size={22} />
        </span>
        <div>
          <h2 id={`${idPrefix}-social-title`}>{t("so_settingsTitle")}</h2>
          <p>{t("so_settingsText")}</p>
        </div>
      </div>
      <ul className="fk-fam-list">
        {items.map((i) => (
          <li key={i.provider}>
            <div>
              <strong>{NAME[i.provider]}</strong>
              {i.linked && <span className="fk-fam-ok">{t("so_connected")} · {date(i.linkedAt)}</span>}
            </div>
            {i.linked ? (
              <button type="button" className="fk-fam-btn fk-fam-btn--ghost" onClick={() => void disconnect(i.provider)}>
                {t("so_disconnect")}
              </button>
            ) : (
              <button type="button" className="fk-fam-btn" onClick={() => void connect(i.provider)}>
                {t("so_connect")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {dialog}
    </section>
  );
}
