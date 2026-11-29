/**
 * Creating a member account: existing Fockis accounts only (no passwords are
 * created), no duplicates, Fockis domain inside the organization's domain.
 */
import { Types } from "mongoose";
import { MembersService } from "./members.service";

const orgId = new Types.ObjectId();
const actor = String(new Types.ObjectId());
const userId = new Types.ObjectId();

function setup(opts: { user?: any; existing?: any; takenMember?: boolean; takenIdentity?: boolean } = {}) {
  const svc = Object.create(MembersService.prototype) as MembersService;
  const saved: any[] = [];
  const User = {
    findOne: jest.fn(() => ({ select: () => ({ lean: () => ({ exec: async () => (opts.user === undefined ? { _id: userId, email: "Ana@Example.com", firstName: "Ana", lastName: "Joseph", profilePicture: "" } : opts.user) }) }) })),
  };
  function Model(this: any, doc: any) {
    Object.assign(this, doc, { _id: new Types.ObjectId() });
    this.save = async () => saved.push(this);
  }
  Object.assign(Model, {
    db: { models: { User, OrganizationBadge: undefined } },
    findOne: jest.fn(async () => opts.existing ?? null),
    exists: jest.fn(async () => (opts.takenMember ? { _id: 1 } : null)),
  });
  Object.assign(svc as any, {
    membershipModel: Model,
    organizationDomainModel: { exists: jest.fn(async () => (opts.takenIdentity ? { _id: 1 } : null)) },
    getOrganization: async () => ({ _id: orgId }),
    requirePermission: jest.fn(async () => undefined),
    getOrganizationBaseDomain: async () => "springfield.fockis.com",
    syncOrganizationBadge: async () => undefined,
    toResponse: async (m: any) => m,
  });
  return { svc, saved };
}

describe("create member account", () => {
  it("adds an existing Fockis account with its domain, start date and private contact", async () => {
    const { svc, saved } = setup();
    const m: any = await svc.add(String(orgId), { email: "ana@example.com", domain: "ana.springfield.fockis.com", phone: "+509 1234", startDate: "2026-11-01" } as any, actor);
    expect(saved).toHaveLength(1);
    expect(m.domain).toBe("ana.springfield.fockis.com");
    expect(m.status).toBe("active");
    expect(m.profile.displayName).toBe("Ana Joseph");
    expect(m.privateProfile).toEqual({ email: "ana@example.com", phone: "+509 1234" });
    expect(m.joinedAt.toISOString().slice(0, 10)).toBe("2026-11-01");
    expect(m).not.toHaveProperty("password");
  });

  it("never creates an account: unknown emails are refused", async () => {
    const { svc, saved } = setup({ user: null });
    await expect(svc.add(String(orgId), { email: "new@example.com", domain: "new.springfield.fockis.com" } as any, actor)).rejects.toThrow(/registration link/);
    expect(saved).toHaveLength(0);
  });

  it("refuses duplicates and points to the right action", async () => {
    const { svc } = setup({ existing: { status: "archived" } });
    await expect(svc.add(String(orgId), { email: "ana@example.com", domain: "ana.springfield.fockis.com" } as any, actor)).rejects.toThrow(/reactivate it from the Archived tab/);
  });

  it("requires a domain inside the organization's Fockis domain", async () => {
    const { svc } = setup();
    await expect(svc.add(String(orgId), { email: "ana@example.com", domain: "ana.other.fockis.com" } as any, actor)).rejects.toThrow(/name\.springfield\.fockis\.com/);
    await expect(svc.add(String(orgId), { email: "ana@example.com", domain: "a.b.springfield.fockis.com" } as any, actor)).rejects.toThrow(/name\.springfield/);
  });

  it("refuses a domain someone already uses", async () => {
    await expect(setup({ takenMember: true }).svc.add(String(orgId), { email: "ana@example.com", domain: "ana.springfield.fockis.com" } as any, actor)).rejects.toThrow(/already used/);
    await expect(setup({ takenIdentity: true }).svc.add(String(orgId), { email: "ana@example.com", domain: "ana.springfield.fockis.com" } as any, actor)).rejects.toThrow(/already used/);
  });

  it("does not hand out administrator roles here", async () => {
    const { svc } = setup();
    await expect(svc.add(String(orgId), { email: "ana@example.com", domain: "ana.springfield.fockis.com", role: "administrator" } as any, actor)).rejects.toThrow(/role management/);
  });
});
