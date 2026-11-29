/**
 * Invitations & Recognition settings (this organization only).
 */

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";

import { EXPECT_ICONS, QUICK_FIELD_LABEL, invitationsApi, METRIC_LABEL, type ExpectItem, type FieldMode, type InviteSettings, type Metric, type QuickField } from "../../invitations/invitationsApi";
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
      const { canEdit: _c, whatToExpectCustom, whatToExpect, ...rest } = d!;
      void _c;
      // Not customised: keep following the category defaults (null resets).
      const body = { ...rest, whatToExpect: whatToExpectCustom ? whatToExpect.map((x) => ({ ...x, title: x.title.trim(), description: x.description.trim() })).filter((x) => x.title) : null };
      const s = await invitationsApi.saveSettings(organizationId, body as unknown as Partial<InviteSettings>);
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

      <h2 className="fir-card__title">Invitation page</h2>
      <p className="fmm-muted">What guests see on the public invitation page. Items follow your organization type until you change them.</p>
      <ExpectEditor items={d.whatToExpect} custom={d.whatToExpectCustom} disabled={ro} onChange={(items) => setD({ ...d, whatToExpect: items, whatToExpectCustom: true })} onReset={() => setD({ ...d, whatToExpect: saved.whatToExpectCustom ? [] : saved.whatToExpect, whatToExpectCustom: false })} />
      <h3 className="fir-card__title fir-expect__sub">Quick registration fields</h3>
      <p className="fmm-muted">First and last name are always required. Events that need a ticket use their own registration.</p>
      <div className="fmm-form__row">
        {(Object.keys(QUICK_FIELD_LABEL) as QuickField[]).map((k) => (
          <label key={k} className="fmm-field">
            <span>{QUICK_FIELD_LABEL[k]}</span>
            <select value={d.quickFields[k]} disabled={ro} onChange={(e) => set("quickFields", { ...d.quickFields, [k]: e.target.value as FieldMode })}>
              <option value="optional">Optional</option>
              <option value="required">Required</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>
        ))}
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

const ICON_LABEL: Record<string, string> = {
  music: "Music",
  book: "Book",
  users: "People",
  coffee: "Coffee",
  baby: "Children",
  car: "Parking",
  map: "Map",
  cap: "Education",
  help: "Help",
  handshake: "Handshake",
  presentation: "Presentation",
  chat: "Conversation",
  monitor: "Screen",
  heart: "Heart",
  hands: "Helping hands",
  dumbbell: "Fitness",
  smile: "Smile",
  info: "Information",
  trophy: "Trophy",
};

/** Up to 12 items; hidden items stay saved but are not shown to guests (8 shown at most). */
function ExpectEditor({ items, custom, disabled, onChange, onReset }: { items: ExpectItem[]; custom: boolean; disabled: boolean; onChange: (items: ExpectItem[]) => void; onReset: () => void }) {
  const update = (i: number, patch: Partial<ExpectItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + dir, 0, x);
    onChange(next);
  };
  return (
    <div className="fir-expect">
      {!custom && <p className="fmm-muted">{items.length ? "Using the suggested items for your organization type." : "The suggested items for your organization type will appear after you save."}</p>}
      <ol>
        {items.map((x, i) => (
          <li key={i} className={x.visible ? "" : "is-hidden"}>
            <select aria-label="Icon" value={x.icon} disabled={disabled} onChange={(e) => update(i, { icon: e.target.value })}>
              {EXPECT_ICONS.map((ic) => (
                <option key={ic} value={ic}>
                  {ICON_LABEL[ic] ?? ic}
                </option>
              ))}
            </select>
            <input aria-label="Title" value={x.title} maxLength={60} placeholder="Title" disabled={disabled} onChange={(e) => update(i, { title: e.target.value })} />
            <input aria-label="Description" value={x.description} maxLength={200} placeholder="Short description (optional)" disabled={disabled} onChange={(e) => update(i, { description: e.target.value })} />
            <span className="fir-expect__tools">
              <button type="button" className="fir-expect__btn" disabled={disabled} aria-label={x.visible ? "Hide from guests" : "Show to guests"} title={x.visible ? "Shown" : "Hidden"} onClick={() => update(i, { visible: !x.visible })}>
                {x.visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
              </button>
              <button type="button" className="fir-expect__btn" disabled={disabled || i === 0} aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp aria-hidden="true" />
              </button>
              <button type="button" className="fir-expect__btn" disabled={disabled || i === items.length - 1} aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown aria-hidden="true" />
              </button>
              <button type="button" className="fir-expect__btn" disabled={disabled} aria-label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <div className="fir-expect__foot">
        <button type="button" className="fo-btn fo-btn--secondary" disabled={disabled || items.length >= 12} onClick={() => onChange([...items, { title: "", description: "", icon: "smile", visible: true }])}>
          <Plus aria-hidden="true" /> Add item
        </button>
        {custom && (
          <button type="button" className="fo-btn fo-btn--secondary" disabled={disabled} onClick={onReset}>
            <RotateCcw aria-hidden="true" /> Use suggested items
          </button>
        )}
      </div>
    </div>
  );
}
