/**
 * PDF export of a member list: opens a print-ready page and the browser's
 * "Save as PDF". It only contains what the server already returned to this
 * administrator (private details appear only for people allowed to see them).
 */

import { MEMBER_ROLE_LABELS, type Member, type MemberRole } from "../../types/organization.types";

const STATUS: Record<string, string> = { active: "Active", pending: "Pending", inactive: "Suspended", archived: "Archived" };

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function day(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function printMembersPdf(organizationName: string, title: string, members: Member[]): boolean {
  const win = window.open("", "_blank", "width=1000,height=800");
  if (!win) return false;
  const withEmail = members.some((m) => m.privateProfile?.email || m.profile?.email);
  const rows = members
    .map((m) => {
      const email = m.privateProfile?.email ?? m.profile?.email ?? "";
      const joined = m.joinedAt ?? (m.status === "pending" ? m.requestedAt : null);
      return `<tr>
        <td>${esc(m.profile?.displayName)}${m.isOwner ? " <b>(Owner)</b>" : ""}</td>
        ${withEmail ? `<td>${esc(email)}</td>` : ""}
        <td>${esc(m.memberNumber ?? "")}</td>
        <td>${esc(m.domain ?? "")}</td>
        <td>${esc(m.isOwner ? "Owner" : (MEMBER_ROLE_LABELS[m.role as MemberRole] ?? m.role))}</td>
        <td>${esc(STATUS[m.status] ?? m.status)}</td>
        <td>${esc(day(joined))}</td>
      </tr>`;
    })
    .join("");
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(organizationName)} — ${esc(title)}</title>
<style>
  body{font-family:Inter,system-ui,Arial,sans-serif;color:#0f172a;margin:28px}
  h1{font-size:20px;margin:0 0 4px;color:#0b1532} p{margin:0 0 16px;color:#64748b;font-size:12px}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th{background:#0b1532;color:#fff;text-align:left;padding:7px 8px}
  td{padding:6px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}
  tr:nth-child(even) td{background:#f8fafc}
  @page{margin:14mm}
</style></head><body>
<h1>${esc(organizationName)} — ${esc(title)}</h1>
<p>${members.length} ${members.length === 1 ? "person" : "people"} · exported ${esc(new Date().toLocaleString())}</p>
<table><thead><tr><th>Name</th>${withEmail ? "<th>Email</th>" : ""}<th>Member ID</th><th>Fockis domain</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
<tbody>${rows}</tbody></table>
<script>window.onload=function(){window.print();}</script>
</body></html>`);
  win.document.close();
  return true;
}
