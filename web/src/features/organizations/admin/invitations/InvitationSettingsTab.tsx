/**
 * Invitations & Recognition settings (this organization only).
 */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { invitationsApi, METRIC_LABEL, type InviteSettings, type Metric } from "../../invitations/invitationsApi";
import { Alert, Skeleton, errorMessage } from "../../ui/orgUi";

function Toggle({ label, help, checked, disabled, onChange }: { label: string; help?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="fcx-toggle">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="fcx-toggle__track" aria-hidden="true" />
      <span>
        <strong>{label}</strong>
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}

export default function InvitationSettingsTab({ organizationId }: { organizationId: string }) {
  const [saved, setSaved] = useState<InviteSettings | null>(null);
  const [d, setD] = useState<InviteSettings | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    invitationsApi
      .settings(organizationId, c.signal)
      .then((s) => !c.signal.aborted && (setSaved(s), setD(s)))
      .catch((e) => !c.signal.aborted && setError(errorMessage(e, "Settings could not be loaded.")));
    return () => c.abort();
  }, [organizationId]);

  if (error && !d) return <Alert>{error}</Alert>;
  if (!d || !saved) return <Skeleton height={400} />;
  const ro = !saved.canEdit || busy;
  const set = <K extends keyof InviteSettings>(k: K, v: InviteSettings[K]) => setD({ ...d, [k]: v });

  async function save() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { canEdit: _c, ...body } = d!;
      void _c;
      const s = await invitationsApi.saveSettings(organizationId, body);
      setSaved(s);
      setD(s);
      setNotice("Settings saved.");
    } catch (e) {
      setError(errorMessage(e, "Settings could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="fmm-card fmm-card--pad fcx-settings fir-settings">
      {!saved.canEdit && <Alert tone="info">You can view these settings. Changing them needs the “Manage invitation settings” permission.</Alert>}
      <h2 className="fir-card__title">Features</h2>
      <div className="fcx-toggles">
        <Toggle label="Invitations & Recognition is on" help="When off, invitation links and QR codes stop working; history is kept." checked={d.enabled} disabled={ro} onChange={(v) => set("enabled", v)} />
        <Toggle label="Campaigns" checked={d.campaignsEnabled} disabled={ro} onChange={(v) => set("campaignsEnabled", v)} />
        <Toggle label="Members' personal invitation links" checked={d.memberLinksEnabled} disabled={ro} onChange={(v) => set("memberLinksEnabled", v)} />
        <Toggle label="QR codes" checked={d.qrEnabled} disabled={ro} onChange={(v) => set("qrEnabled", v)} />
        <Toggle label="Leaderboards" checked={d.leaderboardEnabled} disabled={ro} onChange={(v) => set("leaderboardEnabled", v)} />
        <Toggle label="Rewards & distinctions" checked={d.rewardsEnabled} disabled={ro} onChange={(v) => set("rewardsEnabled", v)} />
      </div>

      <h2 className="fir-card__title">Ranking &amp; attendance</h2>
      <div className="fmm-form__row">
        <label className="fmm-field">
          <span>Default ranking</span>
          <select value={d.defaultMetric} disabled={ro} onChange={(e) => set("defaultMetric", e.target.value as Metric)}>
            {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => (
              <option key={m} value={m}>
                {METRIC_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="fmm-field">
          <span>Personal invitations expire after (days, 0 = never)</span>
          <input type="number" min={0} max={365} value={d.invitationExpiryDays} disabled={ro} onChange={(e) => set("invitationExpiryDays", Number(e.target.value) || 0)} />
        </label>
      </div>
      <div className="fcx-toggles">
        <Toggle label="Staff can confirm attendance" help="Ticket check-ins always verify attendance. Opening a link never does." checked={d.acceptStaffConfirmation} disabled={ro} onChange={(v) => set("acceptStaffConfirmation", v)} />
      </div>

      <h2 className="fir-card__title">Privacy &amp; leaderboard</h2>
      <div className="fcx-toggles">
        <Toggle label="Members can see the leaderboard" help="Members can always hide their own name." checked={d.leaderboardVisibleToMembers} disabled={ro} onChange={(v) => set("leaderboardVisibleToMembers", v)} />
        <Toggle label="Anonymous leaderboard for members" help="Members see positions and scores, not names." checked={d.anonymousLeaderboard} disabled={ro} onChange={(v) => set("anonymousLeaderboard", v)} />
        <Toggle label="Public recognition" help="Members may choose to show their distinctions on their organization profile." checked={d.publicRecognition} disabled={ro} onChange={(v) => set("publicRecognition", v)} />
        <Toggle label="Members see their guests' first name and initial" help="Otherwise they see “Guest” and a short number. Contact details and answers are never shown to members." checked={d.showGuestNamesToInviters} disabled={ro} onChange={(v) => set("showGuestNamesToInviters", v)} />
      </div>
      <div className="fmm-form__row">
        <label className="fmm-field">
          <span>People shown on the members' leaderboard</span>
          <input type="number" min={3} max={100} value={d.leaderboardSize} disabled={ro} onChange={(e) => set("leaderboardSize", Number(e.target.value) || 10)} />
        </label>
        <label className="fmm-field">
          <span>Keep guest details for (years, 0 = keep)</span>
          <input type="number" min={0} max={50} value={d.retentionYears} disabled={ro} onChange={(e) => set("retentionYears", Number(e.target.value) || 0)} />
          <small className="fmm-muted">Older records keep their counts; guest names and contacts are removed.</small>
        </label>
      </div>

      <h2 className="fir-card__title">Notifications</h2>
      <div className="fcx-toggles">
        <Toggle label="Tell members when a guest they invited registers" checked={d.notifyInviterOnRegistration} disabled={ro} onChange={(v) => set("notifyInviterOnRegistration", v)} />
        <Toggle label="Tell members when their guest's attendance is verified" checked={d.notifyInviterOnAttendance} disabled={ro} onChange={(v) => set("notifyInviterOnAttendance", v)} />
        <Toggle label="Tell participants when a campaign is published" help="In-app only. Members can turn invitation notifications off for themselves." checked={d.notifyMembersOnPublish} disabled={ro} onChange={(v) => set("notifyMembersOnPublish", v)} />
        <Toggle label="Tell administrators a day before a campaign ends" checked={d.notifyAdminsCampaignEnding} disabled={ro} onChange={(v) => set("notifyAdminsCampaignEnding", v)} />
      </div>

      <h2 className="fir-card__title">Rewards &amp; certificates</h2>
      <div className="fcx-toggles">
        <Toggle label="Awards need a second approval" help="When on, awards from approved winners start as “pending review”." checked={d.requireRewardApproval} disabled={ro} onChange={(v) => set("requireRewardApproval", v)} />
      </div>
      <div className="fmm-form__row">
        <label className="fmm-field">
          <span>Default currency</span>
          <input value={d.currency} maxLength={3} disabled={ro} onChange={(e) => set("currency", e.target.value.toUpperCase())} />
        </label>
        <label className="fmm-field">
          <span>Certificate signature name</span>
          <input value={d.certificateSignatureName} maxLength={80} disabled={ro} onChange={(e) => set("certificateSignatureName", e.target.value)} />
        </label>
        <label className="fmm-field">
          <span>Signature title</span>
          <input value={d.certificateSignatureTitle} maxLength={80} disabled={ro} onChange={(e) => set("certificateSignatureTitle", e.target.value)} />
        </label>
        <label className="fmm-field">
          <span>Certificate color</span>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(d.certificateAccent) ? d.certificateAccent : "#b8901c"} disabled={ro} onChange={(e) => set("certificateAccent", e.target.value)} />
        </label>
      </div>

      {notice && <Alert tone="ok">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}
      {saved.canEdit && (
        <div className="fmm-dialog__actions">
          <button type="button" className="fo-btn fo-btn--secondary" disabled={busy} onClick={() => setD(saved)}>
            Undo changes
          </button>
          <button type="button" className="fo-btn fo-btn--primary" disabled={busy} onClick={() => void save()}>
            {busy && <Loader2 className="fcn-spin" aria-hidden="true" />} Save settings
          </button>
        </div>
      )}
    </section>
  );
}
