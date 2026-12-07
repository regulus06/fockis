import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LoaderCircle, Users } from "lucide-react";

import LanguageSelector from "../../i18n/components/LanguageSelector";
import { getToken } from "../../utils/auth";
import { familyApi } from "./familyApi";
import { familyError, Notice, setFamilyMe, useFamilyText } from "./familyShared";
import "./Family.scss";

/**
 * /family/join?token=… — the link in a family invitation email. Shows only
 * the inviter's first name until the teen signs in; accepting happens from
 * the teen's own account (the server checks it is the invited account).
 */
export default function FamilyJoinPage() {
  const { t } = useFamilyText();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [info, setInfo] = useState<{ valid: boolean; guardianFirstName?: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const signedIn = Boolean(getToken());
  const back = `/family/join?token=${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!token) return setInfo({ valid: false });
    familyApi.preview(token).then(setInfo, () => setInfo({ valid: false }));
  }, [token]);

  const respond = async (accept: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      setFamilyMe(await familyApi.respond({ token, accept, confirm: accept ? confirm : undefined }));
      setMsg({ kind: "ok", text: accept ? t("jn_done") : t("jn_declined") });
      if (accept) window.setTimeout(() => navigate("/settings/family"), 900);
    } catch (e) {
      setMsg({ kind: "error", text: familyError(t, e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fk-fam-join">
      <div className="fk-fam-join__lang">
        <LanguageSelector />
      </div>
      <main className="fk-fam-join__card">
        <span className="fk-fam-hero__icon" aria-hidden="true">
          <Users size={32} />
        </span>
        <h1>{t("jn_title")}</h1>
        {!info ? (
          <p className="fk-fam-muted" role="status">
            <LoaderCircle size={16} className="fk-fam-spin" aria-hidden="true" /> {t("loading")}
          </p>
        ) : !info.valid ? (
          <p>{t("jn_invalid")}</p>
        ) : (
          <>
            <p className="fk-fam-join__lead">{t("jn_from", { name: info.guardianFirstName || "—" })}</p>
            <p className="fk-fam-muted">{t("jn_what")}</p>
            {signedIn ? (
              <>
                <label className="fk-fam-check">
                  <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                  <span>{t("tv_acceptConfirm", { name: info.guardianFirstName || "—" })}</span>
                </label>
                {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
                <div className="fk-fam-actions">
                  <button type="button" className="fk-fam-btn fk-fam-btn--ghost" disabled={busy} onClick={() => void respond(false)}>
                    {t("decline")}
                  </button>
                  <button type="button" className="fk-fam-btn" disabled={busy || !confirm} onClick={() => void respond(true)}>
                    {t("accept")}
                  </button>
                </div>
              </>
            ) : (
              <div className="fk-fam-actions fk-fam-actions--stack">
                <Link className="fk-fam-btn" to={`/login?returnTo=${encodeURIComponent(back)}`}>
                  {t("jn_signIn")}
                </Link>
                <Link className="fk-fam-btn fk-fam-btn--ghost" to={`/register?returnTo=${encodeURIComponent(back)}`}>
                  {t("jn_create")}
                </Link>
              </div>
            )}
          </>
        )}
        <Link className="fk-fam-link" to="/family">
          {t("pf_heroTitle")}
        </Link>
      </main>
    </div>
  );
}
