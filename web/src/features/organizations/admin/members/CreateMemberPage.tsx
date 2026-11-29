/**
 * CreateMemberPage — /organizations/:organizationId/admin/members/tools
 * "Create Member Account" in the Member Management design.
 *
 *   Has a Fockis account  → find it by exact email, then create the
 *                           membership: display name, Fockis domain
 *                           (name.<organization domain>), role, phone,
 *                           start date. Member ID comes with the badge.
 *   No account yet        → share the registration link / QR code. They
 *                           create their own account and password; their
 *                           request appears under Membership Requests.
 *
 * Fockis never creates passwords or default credentials here. Duplicate
 * people, duplicate domains and administrator roles are refused by the server.
 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, CircleCheck, Globe, IdCard, Loader2, Search, UserPlus, UserRoundCheck, Users } from "lucide-react";

import {
  createMemberAccount,
  getMemberCreateOptions,
  lookupMemberAccount,
  type AccountLookup,
} from "../../api/membersApi";
import { MEMBER_ROLE_LABELS, MemberRole, MembershipStatus, type Member } from "../../types/organization.types";
import { useOrgAdmin } from "../../hooks/useOrgAdmin";
import AdminGate from "../../ui/AdminGate";
import { termsFor } from "../../ui/orgTerminology";
import { Alert, Avatar, Skeleton, errorMessage } from "../../ui/orgUi";
import InvitePanel from "./InvitePanel";
import "../../styles/OrganizationAdminScreens.scss";
import "../../styles/MemberManagement.scss";

const ASSIGNABLE = Object.values(MemberRole).filter((r) => r !== MemberRole.Administrator && r !== MemberRole.PastorDirector);

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "Marie-Ann Joseph" → "marie-ann" (letters, numbers, hyphens). */
function suggestPrefix(firstName: string, fallback: string): string {
  const base = (firstName || fallback)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base;
}

const STATUS_HINT: Record<string, { text: string; tab: string }> = {
  [MembershipStatus.Active]: { text: "is already an active member.", tab: "" },
  [MembershipStatus.Pending]: { text: "already asked to join — approve the request.", tab: "requests" },
  [MembershipStatus.Inactive]: { text: "has a suspended membership — reactivate it.", tab: "inactive" },
  [MembershipStatus.Archived]: { text: "has an archived membership — reactivate it (history and member ID are kept).", tab: "archived" },
};

export default function CreateMemberPage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const { hash } = useLocation();
  const state = useOrgAdmin(organizationId);
  const [mode, setMode] = useState<"account" | "invite">(hash === "#invite" ? "invite" : "account");

  const [baseDomain, setBaseDomain] = useState<string | null | undefined>(undefined);
  const [optionsError, setOptionsError] = useState("");

  const [email, setEmail] = useState("");
  const [looking, setLooking] = useState(false);
  const [account, setAccount] = useState<AccountLookup | null>(null);
  const [lookupError, setLookupError] = useState("");

  const [displayName, setDisplayName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [role, setRole] = useState<MemberRole>(MemberRole.Member);
  const [phone, setPhone] = useState("");
  const [startDate, setStartDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [created, setCreated] = useState<Member | null>(null);

  const p = (s = "") => `/organizations/${encodeURIComponent(organizationId)}${s}`;

  useEffect(() => {
    if (!state.allowed) return;
    const controller = new AbortController();
    getMemberCreateOptions(organizationId, controller.signal)
      .then((o) => !controller.signal.aborted && setBaseDomain(o.baseDomain ?? null))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setBaseDomain(null);
        setOptionsError(errorMessage(err, "The organization's settings could not be loaded."));
      });
    return () => controller.abort();
  }, [organizationId, state.allowed]);

  const domain = useMemo(() => (prefix && baseDomain ? `${prefix}.${baseDomain}` : ""), [prefix, baseDomain]);
  const prefixValid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(prefix);
  const canSave = Boolean(account?.found && !account.membership && prefixValid && baseDomain && !saving);

  async function find(e: FormEvent) {
    e.preventDefault();
    setLookupError("");
    setAccount(null);
    setSaveError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLookupError("Enter a valid email address.");
      return;
    }
    setLooking(true);
    try {
      const result = await lookupMemberAccount(organizationId, email.trim());
      setAccount(result);
      if (result.found) {
        setDisplayName(result.displayName ?? "");
        setPrefix(suggestPrefix(result.firstName ?? "", (result.displayName ?? "").split(" ")[0] ?? ""));
      }
    } catch (err) {
      setLookupError(errorMessage(err, "The account could not be looked up."));
    } finally {
      setLooking(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setSaveError("");
    try {
      const member = await createMemberAccount(organizationId, {
        email: email.trim(),
        domain,
        role,
        displayName,
        phone,
        startDate,
      });
      setCreated(member);
    } catch (err) {
      setSaveError(errorMessage(err, "The member could not be created."));
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setCreated(null);
    setAccount(null);
    setEmail("");
    setDisplayName("");
    setPrefix("");
    setRole(MemberRole.Member);
    setPhone("");
    setStartDate(today());
    setSaveError("");
  }

  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={p("/admin/members/tools")}>
      {() => {
        const t = termsFor(state.org?.organizationType);
        const can = state.can;
        const orgName = state.org?.name ?? "Organization";
        const person = t.person;

        return (
          <div className="fmm">
            <Link to={p("/admin/members")} className="fmm-back">
              <ArrowLeft aria-hidden="true" /> {person} Management
            </Link>

            <header className="fmm-head">
              <div>
                <span className="fmm-head__eyebrow">Organization Administration</span>
                <h1>Create {person} Account</h1>
                <p>Add someone who already has a Fockis account, or invite new people to register.</p>
              </div>
            </header>

            {!can("add_member") ? (
              <Alert>You don't have permission to add {t.people.toLowerCase()}. Ask the owner or an administrator.</Alert>
            ) : (
              <>
                <div className="fmm-tabs fmm-tabs--switch" role="tablist" aria-label="How to add">
                  <button type="button" role="tab" aria-selected={mode === "account"} className={mode === "account" ? "is-on" : ""} onClick={() => setMode("account")}>
                    <UserRoundCheck aria-hidden="true" /> Has a Fockis account
                  </button>
                  <button type="button" role="tab" aria-selected={mode === "invite"} className={mode === "invite" ? "is-on" : ""} onClick={() => setMode("invite")}>
                    <UserPlus aria-hidden="true" /> No account yet — invite
                  </button>
                </div>

                {mode === "invite" ? (
                  <section className="fmm-card fmm-card--pad">
                    <InvitePanel organizationId={organizationId} organizationName={orgName} />
                    <ol className="fmm-steps">
                      <li>Send the link or show the QR code (text, WhatsApp, email, print).</li>
                      <li>They create their own Fockis account and choose their own password.</li>
                      <li>
                        Their request appears under <Link to={p("/admin/members?tab=requests")}>Membership Requests</Link> for you to approve.
                      </li>
                    </ol>
                  </section>
                ) : created ? (
                  <section className="fmm-card fmm-card--pad fmm-done" role="status">
                    <CircleCheck className="fmm-done__icon" aria-hidden="true" />
                    <h2>{created.profile?.displayName ?? "The member"} was added</h2>
                    <dl className="fmm-ids fmm-ids--inline">
                      <div>
                        <dt>Fockis domain</dt>
                        <dd>
                          <code>{created.domain}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Member ID</dt>
                        <dd>{created.memberNumber ? <code>{created.memberNumber}</code> : <span className="fmm-muted">Issued with the member badge</span>}</dd>
                      </div>
                    </dl>
                    <p className="fmm-muted">They received a notification. Nothing about their personal account or password was changed.</p>
                    <div className="fmm-dialog__actions fmm-done__actions">
                      <Link to={p(`/members/${encodeURIComponent(created.id)}`)} className="fo-btn fo-btn--secondary">
                        View profile
                      </Link>
                      <button type="button" className="fo-btn fo-btn--secondary" onClick={reset}>
                        Add another
                      </button>
                      <Link to={p("/admin/members")} className="fo-btn fo-btn--primary">
                        <Users aria-hidden="true" /> Back to {t.people.toLowerCase()}
                      </Link>
                    </div>
                  </section>
                ) : (
                  <div className="fmm-create-grid">
                    <section className="fmm-card fmm-card--pad">
                      <h2 className="fmm-section-title">1. Find their Fockis account</h2>
                      <form className="fmm-find" onSubmit={(e) => void find(e)}>
                        <label className="fmm-field">
                          <span>Email address of their Fockis account</span>
                          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" required />
                        </label>
                        <button type="submit" className="fo-btn fo-btn--primary" disabled={looking}>
                          {looking ? <Loader2 className="fo-spin" aria-hidden="true" /> : <Search aria-hidden="true" />} Find account
                        </button>
                      </form>
                      {lookupError && (
                        <p className="fmm-error" role="alert">
                          {lookupError}
                        </p>
                      )}

                      {account && !account.found && (
                        <div className="fmm-note" role="status">
                          <strong>No Fockis account uses this email.</strong>
                          <p>Fockis doesn't create accounts or passwords for people. Invite them instead — they register and choose their own password.</p>
                          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => setMode("invite")}>
                            <UserPlus aria-hidden="true" /> Invite them
                          </button>
                        </div>
                      )}

                      {account?.found && (
                        <div className="fmm-found">
                          <Avatar name={account.displayName} url={account.avatarUrl} size="lg" />
                          <div>
                            <strong>{account.displayName}</strong>
                            <span className="fmm-muted">{email.trim().toLowerCase()}</span>
                          </div>
                          {account.membership && (
                            <div className="fmm-note fmm-note--warn">
                              <p>
                                {account.displayName} {STATUS_HINT[account.membership.status]?.text ?? "already has a membership."}
                              </p>
                              <Link className="fo-btn fo-btn--secondary fo-btn--sm" to={p(`/admin/members${STATUS_HINT[account.membership.status]?.tab ? `?tab=${STATUS_HINT[account.membership.status].tab}` : ""}`)}>
                                Open in {person} Management
                              </Link>
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    <section className={`fmm-card fmm-card--pad ${account?.found && !account.membership ? "" : "is-disabled"}`} aria-disabled={!(account?.found && !account.membership)}>
                      <h2 className="fmm-section-title">2. Membership details</h2>
                      {baseDomain === undefined ? (
                        <Skeleton height={180} />
                      ) : !baseDomain ? (
                        <div className="fmm-note fmm-note--warn">
                          <strong>Set up your organization's Fockis domain first.</strong>
                          <p>{optionsError || "Member domains are created under it (for example name.yourorganization.fockis.com)."}</p>
                          <Link to={p("/admin/domains")} className="fo-btn fo-btn--secondary fo-btn--sm">
                            <Globe aria-hidden="true" /> Fockis domains
                          </Link>
                        </div>
                      ) : (
                        <form className="fmm-form" onSubmit={(e) => void save(e)}>
                          <fieldset disabled={!(account?.found && !account.membership) || saving}>
                            <label className="fmm-field">
                              <span>Name shown in the organization</span>
                              <input value={displayName} maxLength={120} onChange={(e) => setDisplayName(e.target.value)} />
                            </label>
                            <label className="fmm-field">
                              <span>Fockis domain</span>
                              <span className="fmm-domain-input">
                                <input
                                  value={prefix}
                                  maxLength={63}
                                  onChange={(e) => setPrefix(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                                  aria-invalid={prefix ? !prefixValid : undefined}
                                  aria-describedby="fmm-domain-help"
                                />
                                <span>.{baseDomain}</span>
                              </span>
                              <small id="fmm-domain-help" className={prefix && !prefixValid ? "fmm-error" : "fmm-muted"}>
                                {prefix && !prefixValid ? "Use letters, numbers and hyphens (not at the start or end)." : domain ? `Will be ${domain}` : "Choose the first part of their address."}
                              </small>
                            </label>
                            <div className="fmm-form__row">
                              <label className="fmm-field">
                                <span>Role</span>
                                <select value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
                                  {ASSIGNABLE.map((r) => (
                                    <option key={r} value={r}>
                                      {MEMBER_ROLE_LABELS[r]}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="fmm-field">
                                <span>Membership start date</span>
                                <input type="date" value={startDate} max={today()} onChange={(e) => setStartDate(e.target.value)} />
                              </label>
                            </div>
                            <label className="fmm-field">
                              <span>Phone (optional, private)</span>
                              <input type="tel" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" />
                            </label>
                            <p className="fmm-muted fmm-form__notes">
                              <IdCard aria-hidden="true" /> The member ID is issued automatically with their member badge. Their profile photo comes from their
                              Fockis account. Administrator roles are given later from Manage Roles.
                            </p>
                          </fieldset>
                          {saveError && (
                            <p className="fmm-error" role="alert">
                              {saveError}
                            </p>
                          )}
                          <div className="fmm-dialog__actions">
                            <Link to={p("/admin/members")} className="fo-btn fo-btn--secondary">
                              Cancel
                            </Link>
                            <button type="submit" className="fmm-create" disabled={!canSave}>
                              {saving ? <Loader2 className="fo-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />} Create {person} Account
                            </button>
                          </div>
                        </form>
                      )}
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
        );
      }}
    </AdminGate>
  );
}
