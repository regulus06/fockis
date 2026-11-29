/**
 * Member-management list filter: tabs, status narrowing, joined dates,
 * escaped search (name, email, Fockis domain, member ID). Always one organization.
 */
import { Types } from "mongoose";
import { MembersService } from "./members.service";
import { MembershipStatus } from "../../enums/membership-status.enum";

function service(badges: { membershipId: Types.ObjectId }[] = []) {
  const svc = Object.create(MembersService.prototype) as MembersService;
  const Badge = {
    find: jest.fn(() => ({ select: () => ({ limit: () => ({ lean: () => ({ exec: async () => badges }) }) }) })),
  };
  (svc as any).membershipModel = { db: { models: { OrganizationBadge: Badge } } };
  return { svc, Badge };
}

const org = new Types.ObjectId();

describe("member list filter", () => {
  it("always limits to one organization", async () => {
    const { svc } = service();
    const f = await svc.memberFilter(org, {});
    expect(f.organizationId).toBe(org);
  });

  it("maps the tabs to membership statuses", async () => {
    const { svc } = service();
    expect((await svc.memberFilter(org, { scope: "members" })).status).toEqual({ $in: ["active", "inactive"] });
    expect((await svc.memberFilter(org, { scope: "requests" })).status).toBe("pending");
    expect((await svc.memberFilter(org, { scope: "inactive" })).status).toBe("inactive");
    expect((await svc.memberFilter(org, { scope: "archived" })).status).toBe("archived");
  });

  it("lets a status filter narrow a tab but never widen it", async () => {
    const { svc } = service();
    expect((await svc.memberFilter(org, { scope: "members", status: MembershipStatus.Active })).status).toBe("active");
    expect((await svc.memberFilter(org, { scope: "members", status: MembershipStatus.Archived })).status).toEqual({ $in: [] });
    expect((await svc.memberFilter(org, { scope: "requests", status: MembershipStatus.Active })).status).toEqual({ $in: [] });
  });

  it("filters by joined date range (whole days, UTC)", async () => {
    const { svc } = service();
    const f = await svc.memberFilter(org, { joinedFrom: "2026-11-01", joinedTo: "2026-11-30" });
    expect(f.joinedAt.$gte.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(f.joinedAt.$lte.toISOString()).toBe("2026-11-30T23:59:59.999Z");
    expect((await svc.memberFilter(org, { joinedFrom: "not-a-date" })).joinedAt).toBeUndefined();
  });

  it("searches name, email, domain and member ID with the text escaped", async () => {
    const badgeId = new Types.ObjectId();
    const { svc, Badge } = service([{ membershipId: badgeId }]);
    const f = await svc.memberFilter(org, { search: "a.b(c" });
    const rx = { $regex: "a\\.b\\(c", $options: "i" };
    expect(f.$or).toEqual([
      { "profile.displayName": rx },
      { "privateProfile.email": rx },
      { domain: rx },
      { _id: { $in: [badgeId] } },
    ]);
    expect(Badge.find).toHaveBeenCalledWith({ organizationId: org, memberNumber: rx });
  });

  it("ignores unknown roles", async () => {
    const { svc } = service();
    expect((await svc.memberFilter(org, { role: "superuser" as any })).role).toBeUndefined();
  });
});

describe("membership stats", () => {
  it("counts each status from the database (total = active + suspended)", async () => {
    const svc = Object.create(MembersService.prototype) as MembersService;
    (svc as any).requirePermission = jest.fn(async () => undefined);
    (svc as any).membershipModel = {
      aggregate: () => ({ exec: async () => [
        { _id: "active", n: 7 },
        { _id: "inactive", n: 2 },
        { _id: "pending", n: 3 },
        { _id: "archived", n: 4 },
      ] }),
      countDocuments: async () => 1,
    };
    const s = await svc.stats(String(org), String(new Types.ObjectId()));
    expect(s).toEqual({ total: 9, active: 7, pending: 3, inactive: 2, archived: 4, rejected: 1 });
    expect((svc as any).requirePermission).toHaveBeenCalledWith(String(org), expect.any(String), "view_members");
  });
});
