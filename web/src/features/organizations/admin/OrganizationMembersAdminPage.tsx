/**
 * OrganizationMembersAdminPage.tsx
 * -----------------------------------------------------------------------------
 * /organizations/:organizationId/admin/members — Member Management.
 * Works for every organization type (uses the organization's own words for
 * its people: Members, Employees, Volunteers, Athletes…).
 *
 *   counts from the server (GET .../members/stats); clicking one filters
 *   invite link + QR code (registration page /organizations/:id/join)
 *   tabs: all members · membership requests · inactive (suspended) · archived
 *   search (name, email, Fockis domain, member ID), role, status, joined date
 *   (server-side, paginated) · CSV / PDF export · bulk actions
 *   per-member menu limited to what the administrator may do
 *
 * Archived memberships stay in the database with their history, member ID and
 * attendance, and can be reactivated (same record). Removing a membership only
 * removes it from this organization, never the person's Fockis account.
 * Creating member accounts stays on the existing tools page.
 * Every action is authorized again by the server and written to the
 * organization audit log.
 * -----------------------------------------------------------------------------
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Ban,
  CalendarCheck,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  Crown,
  Download,
  Ellipsis,
  FileText,
  History,
  IdCard,
  KeyRound,
  Loader2,
  Network,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
} from "lucide-react";

import {
  approveMembershipRequest,
  archiveMember,
  disableMember,
  enableMember,
  getMembershipStats,
  listMembersStrict,
  rejectMembershipRequest,
  removeMember,
  updateMemberRole,
  type MemberScope,
} from "../api/membersApi";
import { downloadMembersCsv } from "../api/dashboardApi";
import { addDepartmentMember, listDepartments } from "../api/departmentsApi";
import {
  MEMBER_ROLE_LABELS,
  MemberRole,
  MembershipStatus,
  type Department,
  type Member,
  type MembershipStats,
} from "../types/organization.types";
import { useOrgAdmin } from "../hooks/useOrgAdmin";
import AdminGate from "../ui/AdminGate";
import { termsFor } from "../ui/orgTerminology";
import { Alert, Avatar, EmptyState, Pagination, Skeleton, errorMessage, formatDate } from "../ui/orgUi";
import InvitePanel from "./members/InvitePanel";
import { ConfirmDialog, DepartmentDialog, MemberIdDialog, RoleDialog, type ConfirmSpec } from "./members/MemberDialogs";
import { printMembersPdf } from "./members/memberPdf";
import "../styles/OrganizationAdminScreens.scss";
import "../styles/MemberManagement.scss";

const PAGE_SIZE = 10;
const TABS: { id: MemberScope; label: (people: string) => string; icon: typeof Users; count: keyof MembershipStats }[] = [
  { id: "members", label: (people) => `All ${people}`, icon: Users, count: "total" },
  { id: "requests", label: () => "Membership Requests", icon: UserPlus, count: "pending" },
  { id: "inactive", label: (people) => `Inactive ${people}`, icon: Pause, count: "inactive" },
  { id: "archived", label: (people) => `Archived ${people}`, icon: Archive, count: "archived" },
];
const ADMIN_ROLES = new Set<string>([MemberRole.Administrator, MemberRole.PastorDirector]);

function statusPill(m: Member) {
  if (m.status === MembershipStatus.Archived && m.rejectedAt) return <span className="fmm-status fmm-status--rejected">Rejected</span>;
  const map: Record<string, [string, string]> = {
    active: ["active", "Active"],
    pending: ["pending", "Pending"],
    inactive: ["suspended", "Suspended"],
    archived: ["archived", "Archived"],
  };
  const [tone, label] = map[m.status] ?? ["archived", m.status];
  return <span className={`fmm-status fmm-status--${tone}`}>{label}</span>;
}

function rolePill(m: Member) {
  if (m.isOwner) return <span className="fmm-role fmm-role--owner">Owner</span>;
  const label = MEMBER_ROLE_LABELS[m.role as MemberRole] ?? String(m.role ?? "member").replace(/_/g, " ");
  return <span className={`fmm-role ${ADMIN_ROLES.has(m.role) ? "fmm-role--admin" : ""}`}>{label}</span>;
}

/* ---------------------------------------------------------------- row menu */

type Action =
  | "profile"
  | "edit"
  | "id"
  | "role"
  | "permissions"
  | "history"
  | "attendance"
  | "department"
  | "approve"
  | "reject"
  | "suspend"
  | "reactivate"
  | "archive"
  | "remove";

function RowMenu({
  member,
  can,
  busy,
  onAction,
  departmentWord,
  hasDepartments,
}: {
  member: Member;
  can: (p: string) => boolean;
  busy: boolean;
  onAction: (a: Action) => void;
  departmentWord: string;
  hasDepartments: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const s = member.status;
  const owner = Boolean(member.isOwner);
  const item = (a: Action, Icon: typeof Users, label: string, danger = false) => (
    <button
      key={a}
      type="button"
      role="menuitem"
      className={`fmm-menu__item ${danger ? "fmm-menu__item--danger" : ""}`}
      onClick={() => {
        setOpen(false);
        onAction(a);
      }}
    >
      <Icon aria-hidden="true" /> {label}
    </button>
  );

  const view = [
    item("profile", UserRound, "View Profile"),
    can("update_member") && item("edit", Pencil, "Edit Member"),
    item("id", IdCard, "View Member ID"),
    !owner && s !== MembershipStatus.Archived && (can("update_member") || can("manage_administrators")) && item("role", ShieldCheck, "Manage Roles"),
    !owner && s === MembershipStatus.Active && can("manage_administrators") && item("permissions", KeyRound, "Manage Permissions"),
    s === MembershipStatus.Active && hasDepartments && can("manage_departments") && item("department", Network, `Add to ${departmentWord}`),
    item("history", History, "Membership History"),
    item("attendance", ClipboardCheck, "Attendance History"),
  ].filter(Boolean);

  const status = [
    s === MembershipStatus.Pending && can("approve_member") && item("approve", CircleCheck, "Approve Request"),
    s === MembershipStatus.Pending && can("reject_member") && item("reject", CircleX, "Reject Request", true),
    !owner && s === MembershipStatus.Active && can("update_member") && item("suspend", Ban, "Suspend Membership"),
    !owner &&
      (s === MembershipStatus.Inactive || s === MembershipStatus.Archived) &&
      can("update_member") &&
      (!member.rejectedAt || can("approve_member")) &&
      item("reactivate", RotateCcw, "Reactivate Membership"),
    !owner && (s === MembershipStatus.Active || s === MembershipStatus.Inactive) && can("update_member") && item("archive", Archive, "Archive Membership"),
    !owner && s !== MembershipStatus.Pending && can("remove_member") && item("remove", Trash2, "Remove Membership", true),
  ].filter(Boolean);

  return (
    <div className="fmm-menu" ref={ref}>
      <button
        type="button"
        className="fmm-icon"
        aria-label={`Actions for ${member.profile?.displayName ?? "member"}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        {busy ? <Loader2 className="fo-spin" aria-hidden="true" /> : <Ellipsis aria-hidden="true" />}
      </button>
      {open && (
        <div className="fmm-menu__list" role="menu">
          {view}
          {status.length > 0 && <div className="fmm-menu__sep" role="separator" />}
          {status}
          {owner && <p className="fmm-menu__note">The owner's membership is protected.</p>}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- page */

export default function OrganizationMembersAdminPage(): React.JSX.Element {
  const { organizationId = "" } = useParams<{ organizationId: string }>();
  const state = useOrgAdmin(organizationId);
  const [params, setParams] = useSearchParams();

  const legacyStatus = params.get("status") ?? "";
  // Old links (?status=pending / archived) land on the matching tab.
  const tab: MemberScope =
    (params.get("tab") as MemberScope) && TABS.some((t) => t.id === params.get("tab"))
      ? (params.get("tab") as MemberScope)
      : legacyStatus === "pending"
        ? "requests"
        : legacyStatus === "archived"
          ? "archived"
          : legacyStatus === "inactive"
            ? "inactive"
            : "members";
  const status = tab === "members" && (legacyStatus === "active" || legacyStatus === "inactive") ? legacyStatus : "";
  const search = params.get("search") ?? "";
  const role = params.get("role") ?? "";
  const departmentId = params.get("department") ?? "";
  const joinedFrom = params.get("from") ?? "";
  const joinedTo = params.get("to") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const [query, setQuery] = useState(search);
  const [items, setItems] = useState<Member[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<MembershipStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [idFor, setIdFor] = useState<Member | null>(null);
  const [roleFor, setRoleFor] = useState<Member | null>(null);
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [deptFor, setDeptFor] = useState<Member | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!state.allowed) return;
    const controller = new AbortController();
    listDepartments(organizationId, { page: 1, pageSize: 100 }, controller.signal)
      .then((r) => !controller.signal.aborted && setDepartments(Array.isArray(r?.items) ? r.items : []))
      .catch(() => undefined);
    return () => controller.abort();
  }, [organizationId, state.allowed]);

  useEffect(() => setQuery(search), [search]);

  const update = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (!("page" in changes)) next.delete("page");
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  useEffect(() => {
    if (query === search) return;
    const timer = window.setTimeout(() => update({ search: query.trim() }), 350);
    return () => window.clearTimeout(timer);
  }, [query, search, update]);

  const listQuery = useMemo(
    () => ({
      scope: tab,
      status: (status || undefined) as MembershipStatus | undefined,
      search: search || undefined,
      role: (role || undefined) as MemberRole | undefined,
      departmentId: departmentId || undefined,
      joinedFrom: joinedFrom || undefined,
      joinedTo: joinedTo || undefined,
    }),
    [tab, status, search, role, departmentId, joinedFrom, joinedTo],
  );

  // Counts (cards and tabs).
  useEffect(() => {
    if (!state.allowed) return;
    const controller = new AbortController();
    setStatsError(null);
    getMembershipStats(organizationId, controller.signal)
      .then((s) => !controller.signal.aborted && setStats(s))
      .catch((err) => !controller.signal.aborted && setStatsError(errorMessage(err, "Counts could not be loaded.")));
    return () => controller.abort();
  }, [organizationId, state.allowed, tick]);

  // The current tab's page.
  useEffect(() => {
    if (!state.allowed) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listMembersStrict(organizationId, { ...listQuery, page, pageSize: PAGE_SIZE }, controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return;
        setItems(Array.isArray(r?.items) ? r.items : []);
        setTotal(Number(r?.total) || 0);
        setSelected(new Set());
      })
      .catch((err) => !controller.signal.aborted && setError(errorMessage(err, "Members could not be loaded.")))
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => controller.abort();
  }, [organizationId, state.allowed, listQuery, page, tick]);

  const p = (s = "") => `/organizations/${encodeURIComponent(organizationId)}${s}`;
  const refresh = () => setTick((x) => x + 1);

  /* ------------------------------------------------------------- actions */

  function nameOf(m: Member) {
    return m.profile?.displayName ?? "this member";
  }

  function act(m: Member, a: Action) {
    const name = nameOf(m);
    const done = (text: string) => {
      setNotice({ tone: "ok", text });
      refresh();
    };
    switch (a) {
      case "profile":
      case "edit":
        // The member profile page holds the profile, notes and editing tools.
        navigate(p(`/members/${encodeURIComponent(m.id)}`));
        return;
      case "history":
        navigate(p(`/members/${encodeURIComponent(m.id)}?tab=history`));
        return;
      case "attendance":
        navigate(p(`/members/${encodeURIComponent(m.id)}?tab=attendance`));
        return;
      case "permissions":
        navigate(p("/admin/settings#permissions"));
        return;
      case "department":
        setDeptFor(m);
        return;
      case "id":
        setIdFor(m);
        return;
      case "role":
        setRoleFor(m);
        return;
      case "approve":
        void (async () => {
          setBusyId(m.id);
          setNotice(null);
          try {
            await approveMembershipRequest(organizationId, m.id);
            done(`${name} was approved and notified.`);
          } catch (err) {
            setNotice({ tone: "error", text: errorMessage(err, "The request could not be approved.") });
          } finally {
            setBusyId(null);
          }
        })();
        return;
      case "reject":
        setConfirm({
          title: "Reject membership request",
          body: (
            <p>
              Reject <strong>{name}</strong>'s request? They are notified. The request is kept in the archive and can be reactivated later.
            </p>
          ),
          confirmLabel: "Reject request",
          tone: "danger",
          reason: "optional",
          run: async (reason) => {
            await rejectMembershipRequest(organizationId, m.id, reason);
            done(`${name}'s request was rejected.`);
          },
        });
        return;
      case "suspend":
        setConfirm({
          title: "Suspend membership",
          body: (
            <p>
              Suspend <strong>{name}</strong>? They lose access to member areas until reactivated. Their history and member ID are kept.
            </p>
          ),
          confirmLabel: "Suspend",
          tone: "danger",
          reason: "optional",
          run: async (reason) => {
            await disableMember(organizationId, m.id, reason);
            done(`${name}'s membership was suspended.`);
          },
        });
        return;
      case "reactivate":
        setConfirm({
          title: "Reactivate membership",
          body: (
            <p>
              Reactivate <strong>{name}</strong>? The same membership is restored with its member ID, history and attendance.
            </p>
          ),
          confirmLabel: "Reactivate",
          reason: "optional",
          run: async (reason) => {
            await enableMember(organizationId, m.id, reason);
            done(`${name}'s membership was reactivated.`);
          },
        });
        return;
      case "archive":
        setConfirm({
          title: "Archive membership",
          body: (
            <p>
              Archive <strong>{name}</strong>? They are removed from the member list and lose access. Their history, member ID and attendance are kept,
              and the membership can be reactivated from the Archived tab.
            </p>
          ),
          confirmLabel: "Archive",
          tone: "danger",
          reason: "required",
          run: async (reason) => {
            await archiveMember(organizationId, m.id, reason);
            done(`${name}'s membership was archived.`);
          },
        });
        return;
      case "remove":
        setConfirm({
          title: "Remove membership permanently",
          body: (
            <>
              <p>
                This deletes <strong>{name}</strong>'s membership in this organization and its history. It can't be undone.
              </p>
              <p>Their personal Fockis account and their memberships in other organizations are not affected.</p>
              <p className="fmm-muted">To keep the history, archive the membership instead.</p>
            </>
          ),
          confirmLabel: "Remove permanently",
          tone: "danger",
          typeToConfirm: "REMOVE",
          run: async () => {
            await removeMember(organizationId, m.id);
            done(`${name}'s membership was removed.`);
          },
        });
        return;
    }
  }

  /* ---------------------------------------------------------------- bulk */

  const selectedMembers = items.filter((m) => selected.has(m.id));

  function bulk(kind: "approve" | "reject" | "suspend" | "archive" | "reactivate") {
    const targets = selectedMembers.filter((m) => {
      if (m.isOwner) return false;
      if (kind === "approve" || kind === "reject") return m.status === MembershipStatus.Pending;
      if (kind === "suspend") return m.status === MembershipStatus.Active;
      if (kind === "archive") return m.status === MembershipStatus.Active || m.status === MembershipStatus.Inactive;
      return m.status === MembershipStatus.Inactive || m.status === MembershipStatus.Archived;
    });
    if (!targets.length) {
      setNotice({ tone: "error", text: "None of the selected people can be changed that way." });
      return;
    }
    const verb = { approve: "Approve", reject: "Reject", suspend: "Suspend", archive: "Archive", reactivate: "Reactivate" }[kind];
    setConfirm({
      title: `${verb} ${targets.length} ${targets.length === 1 ? "membership" : "memberships"}`,
      body: (
        <p>
          {verb} {targets.map(nameOf).slice(0, 5).join(", ")}
          {targets.length > 5 ? ` and ${targets.length - 5} more` : ""}?
          {selectedMembers.length > targets.length ? ` ${selectedMembers.length - targets.length} selected can't be changed this way and are skipped.` : ""}
        </p>
      ),
      confirmLabel: verb,
      tone: kind === "approve" || kind === "reactivate" ? "primary" : "danger",
      reason: kind === "archive" ? "required" : kind === "approve" ? undefined : "optional",
      run: async (reason) => {
        const results = await Promise.allSettled(
          targets.map((m) =>
            kind === "approve"
              ? approveMembershipRequest(organizationId, m.id)
              : kind === "reject"
                ? rejectMembershipRequest(organizationId, m.id, reason)
                : kind === "suspend"
                  ? disableMember(organizationId, m.id, reason)
                  : kind === "archive"
                    ? archiveMember(organizationId, m.id, reason)
                    : enableMember(organizationId, m.id, reason),
          ),
        );
        const ok = results.filter((r) => r.status === "fulfilled").length;
        const failed = results.length - ok;
        const firstError = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
        setNotice({
          tone: failed ? "error" : "ok",
          text: `${ok} updated${failed ? `, ${failed} not changed (${errorMessage(firstError?.reason, "not allowed")})` : ""}.`,
        });
        refresh();
      },
    });
  }

  /* -------------------------------------------------------------- export */

  async function exportCsv(onlySelected: boolean) {
    setExporting(true);
    setExportOpen(false);
    setNotice(null);
    try {
      await downloadMembersCsv(organizationId, {
        scope: tab,
        status: status || undefined,
        role: role || undefined,
        departmentId: departmentId || undefined,
        search: search || undefined,
        joinedFrom: joinedFrom || undefined,
        joinedTo: joinedTo || undefined,
        ids: onlySelected ? [...selected] : undefined,
      });
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err, "The export failed.") });
    } finally {
      setExporting(false);
    }
  }

  async function exportPdf(onlySelected: boolean, orgName: string, title: string) {
    setExporting(true);
    setExportOpen(false);
    setNotice(null);
    try {
      let rows: Member[] = onlySelected ? selectedMembers : [];
      if (!onlySelected) {
        // Every page of the current filter (up to 1,000 people).
        for (let n = 1; n <= 10; n++) {
          const r = await listMembersStrict(organizationId, { ...listQuery, page: n, pageSize: 100 });
          rows = rows.concat(r.items ?? []);
          if (!r.hasMore) break;
        }
      }
      if (!rows.length) throw new Error("There is nobody to export.");
      if (!printMembersPdf(orgName, title, rows)) throw new Error("Allow pop-ups for this site to create the PDF.");
    } catch (err) {
      setNotice({ tone: "error", text: errorMessage(err, "The PDF could not be created.") });
    } finally {
      setExporting(false);
    }
  }

  /* -------------------------------------------------------------- render */

  return (
    <AdminGate state={state} organizationId={organizationId} returnTo={p("/admin/members")}>
      {() => {
        const t = termsFor(state.org?.organizationType);
        const can = state.can;
        const people = t.people;
        const orgName = state.org?.name ?? "Organization";
        const filtered = Boolean(search || role || status || departmentId || joinedFrom || joinedTo);
        const allChecked = items.length > 0 && items.every((m) => selected.has(m.id));
        const tabInfo = TABS.find((x) => x.id === tab)!;
        const cards: { key: keyof MembershipStats; label: string; icon: typeof Users; tone: string; go: Record<string, string> }[] = [
          { key: "total", label: `Total ${people}`, icon: Users, tone: "blue", go: { tab: "", status: "" } },
          { key: "active", label: `Active ${people}`, icon: UserCheck, tone: "green", go: { tab: "", status: "active" } },
          { key: "pending", label: "Pending Requests", icon: Clock, tone: "gold", go: { tab: "requests", status: "" } },
          { key: "inactive", label: `Inactive ${people}`, icon: Pause, tone: "slate", go: { tab: "inactive", status: "" } },
          { key: "archived", label: `Archived ${people}`, icon: Archive, tone: "violet", go: { tab: "archived", status: "" } },
        ];
        const activeCard = tab === "members" ? (status === "active" ? "active" : status ? "" : "total") : tabInfo.count;

        return (
          <div className="fmm">
            <header className="fmm-head">
              <div>
                <span className="fmm-head__eyebrow">Organization Administration</span>
                <h1>{t.person === "Member" ? "Member Management" : `${t.person} Management`}</h1>
                <p>Manage {people.toLowerCase()}, membership requests, roles, permissions, and membership status.</p>
              </div>
              {can("add_member") && (
                <Link to={p("/admin/members/tools#add")} className="fmm-create">
                  <Plus aria-hidden="true" /> Create {t.person} Account
                </Link>
              )}
            </header>

            {/* ----------------------------------------------------- counts */}
            <div className="fmm-stats" role="list">
              {cards.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="listitem"
                  className={`fmm-stat fmm-stat--${c.tone} ${activeCard === c.key ? "is-on" : ""}`}
                  onClick={() => update(c.go)}
                  aria-label={`${c.label}: ${stats ? stats[c.key] : "loading"}. Show them.`}
                >
                  <span className="fmm-stat__icon" aria-hidden="true">
                    <c.icon />
                  </span>
                  <span>
                    <strong>{stats ? stats[c.key].toLocaleString() : <Skeleton height={24} width={36} />}</strong>
                    <small>{c.label}</small>
                  </span>
                </button>
              ))}
            </div>
            {statsError && <Alert>{statsError}</Alert>}

            <InvitePanel organizationId={organizationId} organizationName={orgName} />

            {notice && <Alert tone={notice.tone === "ok" ? "ok" : "error"}>{notice.text}</Alert>}

            <section className="fmm-card">
              {/* --------------------------------------------------- tabs */}
              <div className="fmm-tabs" role="tablist" aria-label={`${people} lists`}>
                {TABS.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === x.id}
                    className={tab === x.id ? "is-on" : ""}
                    onClick={() => update({ tab: x.id === "members" ? "" : x.id, status: "" })}
                  >
                    <x.icon aria-hidden="true" /> {x.label(people)} <span className="fmm-tabs__count">({stats ? stats[x.count].toLocaleString() : "…"})</span>
                  </button>
                ))}
              </div>

              {/* ------------------------------------------------ toolbar */}
              <div className="fmm-toolbar">
                <label className="fmm-search">
                  <span className="fo-sr">Search</span>
                  <Search aria-hidden="true" />
                  <input type="search" placeholder="Search name, email, Fockis domain or member ID…" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <select value={role} onChange={(e) => update({ role: e.target.value })} aria-label="Filter by role">
                  <option value="">All Roles</option>
                  {Object.values(MemberRole).map((r) => (
                    <option key={r} value={r}>
                      {MEMBER_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                {departments.length > 0 && (
                  <select value={departmentId} onChange={(e) => update({ department: e.target.value })} aria-label={`Filter by ${t.department.toLowerCase()}`}>
                    <option value="">All {t.departments}</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}
                {tab === "members" && (
                  <select value={status} onChange={(e) => update({ status: e.target.value })} aria-label="Filter by status">
                    <option value="">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Suspended</option>
                  </select>
                )}
                <label className="fmm-date">
                  <span>Joined from</span>
                  <input type="date" value={joinedFrom} max={joinedTo || undefined} onChange={(e) => update({ from: e.target.value })} />
                </label>
                <label className="fmm-date">
                  <span>to</span>
                  <input type="date" value={joinedTo} min={joinedFrom || undefined} onChange={(e) => update({ to: e.target.value })} />
                </label>
                {can("view_members") && (
                  <div className="fmm-export">
                    <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" aria-haspopup="menu" aria-expanded={exportOpen} onClick={() => setExportOpen((v) => !v)} disabled={exporting}>
                      {exporting ? <Loader2 className="fo-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} Export
                    </button>
                    {exportOpen && (
                      <div className="fmm-menu__list fmm-menu__list--right" role="menu">
                        <button type="button" role="menuitem" className="fmm-menu__item" onClick={() => void exportCsv(false)}>
                          <Download aria-hidden="true" /> CSV — this list
                        </button>
                        <button type="button" role="menuitem" className="fmm-menu__item" onClick={() => void exportPdf(false, orgName, tabInfo.label(people))}>
                          <FileText aria-hidden="true" /> PDF — this list
                        </button>
                        {selected.size > 0 && (
                          <>
                            <button type="button" role="menuitem" className="fmm-menu__item" onClick={() => void exportCsv(true)}>
                              <Download aria-hidden="true" /> CSV — {selected.size} selected
                            </button>
                            <button type="button" role="menuitem" className="fmm-menu__item" onClick={() => void exportPdf(true, orgName, tabInfo.label(people))}>
                              <FileText aria-hidden="true" /> PDF — {selected.size} selected
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <button type="button" className="fmm-icon fmm-icon--bordered" onClick={refresh} aria-label="Refresh" title="Refresh">
                  <RefreshCw className={loading ? "fo-spin" : ""} aria-hidden="true" />
                </button>
              </div>

              {/* --------------------------------------------------- bulk */}
              {selected.size > 0 && (
                <div className="fmm-bulk" role="region" aria-label="Bulk actions">
                  <span>{selected.size} selected</span>
                  {tab === "requests" ? (
                    <>
                      {can("approve_member") && (
                        <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => bulk("approve")}>
                          <CircleCheck aria-hidden="true" /> Approve
                        </button>
                      )}
                      {can("reject_member") && (
                        <button type="button" className="fo-btn fo-btn--danger fo-btn--sm" onClick={() => bulk("reject")}>
                          <CircleX aria-hidden="true" /> Reject
                        </button>
                      )}
                    </>
                  ) : (
                    can("update_member") && (
                      <>
                        {tab === "members" && (
                          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => bulk("suspend")}>
                            <Ban aria-hidden="true" /> Suspend
                          </button>
                        )}
                        {tab !== "archived" && (
                          <button type="button" className="fo-btn fo-btn--secondary fo-btn--sm" onClick={() => bulk("archive")}>
                            <Archive aria-hidden="true" /> Archive
                          </button>
                        )}
                        {tab !== "members" && (
                          <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" onClick={() => bulk("reactivate")}>
                            <ArchiveRestore aria-hidden="true" /> Reactivate
                          </button>
                        )}
                      </>
                    )
                  )}
                  <button type="button" className="fo-btn fo-btn--ghost fo-btn--sm" onClick={() => setSelected(new Set())}>
                    Clear
                  </button>
                </div>
              )}

              {error && (
                <Alert>
                  {error}{" "}
                  <button type="button" className="fo-btn fo-btn--ghost fo-btn--sm" onClick={refresh}>
                    Try again
                  </button>
                </Alert>
              )}

              {/* ------------------------------------------- requests tab */}
              {tab === "requests" ? (
                <ul className="fmm-requests" aria-busy={loading}>
                  {loading && items.length === 0
                    ? Array.from({ length: 3 }).map((_, i) => (
                        <li key={i}>
                          <Skeleton height={72} />
                        </li>
                      ))
                    : items.map((m) => {
                        const email = m.privateProfile?.email ?? m.profile?.email ?? null;
                        const phone = m.joinRequest?.phone || m.privateProfile?.phone || m.profile?.phone || null;
                        const when = m.joinRequest?.submittedAt ?? m.requestedAt ?? m.createdAt;
                        const open = openRequest === m.id;
                        return (
                          <li key={m.id} className="fmm-request">
                            <input
                              type="checkbox"
                              className="fmm-check"
                              aria-label={`Select ${nameOf(m)}`}
                              checked={selected.has(m.id)}
                              onChange={(e) =>
                                setSelected((s) => {
                                  const next = new Set(s);
                                  if (e.target.checked) next.add(m.id);
                                  else next.delete(m.id);
                                  return next;
                                })
                              }
                            />
                            <Avatar name={m.profile?.displayName} url={m.profile?.avatarUrl} />
                            <div className="fmm-request__main">
                              <strong>{m.profile?.displayName ?? "Applicant"}</strong>
                              <span className="fmm-muted">
                                {[email, phone].filter(Boolean).join(" · ") || "Contact details hidden"} · Applied {formatDate(when)}
                              </span>
                              {open && (
                                <div className="fmm-request__details">
                                  <p>{m.joinRequest?.message ? `“${m.joinRequest.message}”` : <span className="fmm-muted">No message.</span>}</p>
                                  {m.joinRequest?.source && <small className="fmm-muted">Applied via: {m.joinRequest.source.replace(/_/g, " ")}</small>}
                                </div>
                              )}
                            </div>
                            {statusPill(m)}
                            <div className="fmm-request__actions">
                              <button type="button" className="fo-btn fo-btn--ghost fo-btn--sm" aria-expanded={open} onClick={() => setOpenRequest(open ? null : m.id)}>
                                {open ? "Hide details" : "View Details"}
                              </button>
                              {can("approve_member") && (
                                <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" disabled={busyId === m.id} onClick={() => act(m, "approve")}>
                                  <CircleCheck aria-hidden="true" /> Approve
                                </button>
                              )}
                              {can("reject_member") && (
                                <button type="button" className="fo-btn fo-btn--danger fo-btn--sm" disabled={busyId === m.id} onClick={() => act(m, "reject")}>
                                  <CircleX aria-hidden="true" /> Reject
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                </ul>
              ) : (
                /* ------------------------------------ members table */
                <div className="fmm-tablewrap">
                  <table className="fmm-table">
                    <thead>
                      <tr>
                        <th className="fmm-table__check">
                          <input
                            type="checkbox"
                            className="fmm-check"
                            aria-label="Select all on this page"
                            checked={allChecked}
                            onChange={(e) => setSelected(e.target.checked ? new Set(items.filter((m) => !m.isOwner).map((m) => m.id)) : new Set())}
                          />
                        </th>
                        <th>{t.person}</th>
                        <th>Member ID</th>
                        <th>Fockis Domain</th>
                        <th>Role</th>
                        <th>Status</th>
                        <th>{tab === "archived" ? "Archived" : tab === "inactive" ? "Suspended" : "Joined"}</th>
                        <th className="fmm-table__actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody aria-busy={loading}>
                      {loading && items.length === 0
                        ? Array.from({ length: 5 }).map((_, i) => (
                            <tr key={i}>
                              <td colSpan={8}>
                                <Skeleton height={38} />
                              </td>
                            </tr>
                          ))
                        : items.map((m) => {
                            const email = m.privateProfile?.email ?? m.profile?.email ?? null;
                            const changed = tab === "archived" || tab === "inactive";
                            const date = changed ? (m.statusChangedAt ?? m.rejectedAt ?? null) : (m.joinedAt ?? m.createdAt);
                            return (
                              <tr key={m.id} className={selected.has(m.id) ? "is-selected" : ""}>
                                <td>
                                  <input
                                    type="checkbox"
                                    className="fmm-check"
                                    aria-label={`Select ${nameOf(m)}`}
                                    disabled={m.isOwner}
                                    checked={selected.has(m.id)}
                                    onChange={(e) =>
                                      setSelected((s) => {
                                        const next = new Set(s);
                                        if (e.target.checked) next.add(m.id);
                                        else next.delete(m.id);
                                        return next;
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <Link to={p(`/members/${encodeURIComponent(m.id)}`)} className="fmm-person">
                                    <Avatar name={m.profile?.displayName} url={m.profile?.avatarUrl} />
                                    <span>
                                      <span className="fmm-person__name">
                                        {m.profile?.displayName ?? t.person}
                                        {m.isOwner && (
                                          <span className="fmm-owner">
                                            <Crown aria-hidden="true" /> Owner
                                          </span>
                                        )}
                                      </span>
                                      {email && <span className="fmm-person__sub">{email}</span>}
                                    </span>
                                  </Link>
                                </td>
                                <td>{m.memberNumber ? <code className="fmm-id">{m.memberNumber}</code> : <span className="fmm-muted">—</span>}</td>
                                <td className="fmm-domain">{m.domain || <span className="fmm-muted">—</span>}</td>
                                <td>{rolePill(m)}</td>
                                <td>{statusPill(m)}</td>
                                <td>
                                  {date ? formatDate(date) : <span className="fmm-muted">—</span>}
                                  {changed && (m.statusChangedByName || m.statusReason) && (
                                    <span className="fmm-person__sub" title={m.statusReason || undefined}>
                                      {m.statusChangedByName ? `by ${m.statusChangedByName}` : ""}
                                      {m.statusReason ? `${m.statusChangedByName ? " · " : ""}${m.statusReason}` : ""}
                                    </span>
                                  )}
                                </td>
                                <td className="fmm-table__actions">
                                  <span className="fmm-rowactions">
                                    {tab === "archived" && !m.isOwner && can("update_member") && (!m.rejectedAt || can("approve_member")) && (
                                      <button type="button" className="fo-btn fo-btn--primary fo-btn--sm" disabled={busyId === m.id} onClick={() => act(m, "reactivate")}>
                                        <ArchiveRestore aria-hidden="true" /> Reactivate
                                      </button>
                                    )}
                                    <RowMenu
                                      member={m}
                                      can={can}
                                      busy={busyId === m.id}
                                      onAction={(a) => act(m, a)}
                                      departmentWord={t.department}
                                      hasDepartments={departments.length > 0}
                                    />
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                    </tbody>
                  </table>
                </div>
              )}

              {!loading && items.length === 0 && !error && (
                <EmptyState
                  icon={tab === "requests" ? UserPlus : tab === "archived" ? Archive : tab === "inactive" ? Pause : Users}
                  title={
                    filtered
                      ? "Nobody matches these filters"
                      : tab === "requests"
                        ? "No membership requests right now"
                        : tab === "archived"
                          ? "Nothing in the archive"
                          : tab === "inactive"
                            ? `No suspended ${people.toLowerCase()}`
                            : `No ${people.toLowerCase()} yet`
                  }
                  text={filtered ? "Try a different search or clear the filters." : tab === "members" ? "Share the join link above or create member accounts." : undefined}
                >
                  {filtered && (
                    <button type="button" className="fo-btn fo-btn--secondary" onClick={() => update({ search: "", role: "", status: "", department: "", from: "", to: "" })}>
                      Clear filters
                    </button>
                  )}
                </EmptyState>
              )}

              <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={(n) => update({ page: String(n) })} noun={people.toLowerCase()} />
            </section>

            <p className="fmm-footnote">
              <CalendarCheck aria-hidden="true" /> Every change is checked by the server and recorded in the organization audit log (Settings &amp; Roles → Audit).
            </p>

            {confirm && <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />}
            {idFor && <MemberIdDialog member={idFor} onClose={() => setIdFor(null)} />}
            {deptFor && (
              <DepartmentDialog
                member={deptFor}
                departments={departments}
                departmentWord={t.department}
                onClose={() => setDeptFor(null)}
                onSave={async (id) => {
                  await addDepartmentMember(organizationId, id, deptFor.id);
                  setNotice({ tone: "ok", text: `${nameOf(deptFor)} was added to ${departments.find((d) => d.id === id)?.name ?? `the ${t.department.toLowerCase()}`}.` });
                  refresh();
                }}
              />
            )}
            {roleFor && (
              <RoleDialog
                member={roleFor}
                canManageAdmins={can("manage_administrators")}
                onClose={() => setRoleFor(null)}
                onSave={async (r) => {
                  await updateMemberRole(organizationId, roleFor.id, r);
                  setNotice({ tone: "ok", text: `${nameOf(roleFor)}'s role was updated.` });
                  refresh();
                }}
              />
            )}
          </div>
        );
      }}
    </AdminGate>
  );
}
