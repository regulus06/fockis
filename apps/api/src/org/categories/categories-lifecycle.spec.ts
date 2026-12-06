/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Every category, end to end on the API side:
 *   creation (type of the category + its required fields + default tools)
 *   → public website data (anonymous visitor)
 *   → administration (records of every kind of the category, counts)
 *   → member portal (members-only records visible to members only).
 */
import { BadRequestException } from "@nestjs/common";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { OrganizationType } from "../enums/organization-type.enum";
import { typesOfCategory } from "../home/org-categories";
import { CATEGORY_CONFIG, type FieldDef } from "./category-config.data";
import { defaultFeatures } from "./category-config";
import { OrgItemsService } from "./org-items.service";

function sample(f: FieldDef): unknown {
  switch (f.type) {
    case "select":
      return f.options?.[0];
    case "multi":
      return f.options?.slice(0, 2);
    case "number":
      return 3;
    case "money":
      return 25;
    case "date":
      return "2026-12-20";
    case "datetime":
      return "2026-12-20T18:00:00.000Z";
    case "time":
      return "09:00";
    case "url":
      return "https://example.org/file.pdf";
    default:
      return `Sample ${f.label}`;
  }
}

describe("all 13 categories: creation → website → administration → portal", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { OrganizationsService } = require("../organizations/services/organizations.service");
  const orgModel = new InMemoryModel("Organization");
  const itemModel = new InMemoryModel("OrgItem");
  const ok = async () => undefined;
  const args: any[] = Array.from({ length: 14 }, () => ({}));
  args[0] = orgModel;
  args[4] = { assignOwner: ok, deleteAllForOrganization: ok };
  args[5] = { createMainBranch: ok, createAdditionalBranch: ok, deleteAllForOrganization: ok };
  args[6] = { createOwnerMembership: ok, deleteAllForOrganization: ok };
  const orgs = new OrganizationsService(...args);
  jest.spyOn(orgs as any, "toOrganizationResponse").mockImplementation(async (o: any) => ({ id: String(o._id) }));

  const owner = new Types.ObjectId().toHexString();
  const member = new Types.ObjectId().toHexString();
  const members = {
    isAdmin: async (_o: string, u: string) => u === owner,
    hasPermission: async () => false,
    getMembershipOrNull: async (_o: string, u: string) => (u === member ? { status: "active" } : null),
  };
  const items = new OrgItemsService(itemModel as any, orgModel as any, members as any);
  const allTypes = Object.values(OrganizationType) as string[];

  it.each(CATEGORY_CONFIG.map((c) => [c.id]))("%s", async (category) => {
    const def = CATEGORY_CONFIG.find((c) => c.id === category)!;
    const types = typesOfCategory(category as any, allTypes);
    expect(types.length).toBeGreaterThan(0);

    // 1. creation: missing required fields are refused, then the real create
    const required = def.profile.filter((f) => f.required);
    const domain = `${category}-${Date.now()}.fockis.com`;
    if (required.length) {
      await expect(orgs.create({ name: `Test ${category}`, organizationType: types[0], domain, category, profile: {} }, { id: owner })).rejects.toBeInstanceOf(BadRequestException);
    }
    const profile = Object.fromEntries(def.profile.map((f) => [f.key, sample(f)]));
    const { id } = await orgs.create({ name: `Test ${category}`, organizationType: types[0], domain, category, profile, features: defaultFeatures(category) }, { id: owner });
    const saved = orgModel.docs.find((d: any) => String(d._id) === id);
    expect(saved).toMatchObject({ category, features: defaultFeatures(category) });
    for (const f of required) expect(saved.profile[f.key]).toBeDefined();
    saved.status = "active";

    // 2. administration: one record of every kind whose tool is on by default
    const kinds = def.kinds.filter((k) => defaultFeatures(category).includes(k.feature));
    for (const k of kinds) {
      const fields = Object.fromEntries(k.fields.map((f) => [f.key, sample(f)]));
      await items.create(id, { kind: k.kind, title: `${k.label} A`, fields }, owner);
      await items.create(id, { kind: k.kind, title: `${k.label} members`, fields, visibility: "members" }, owner);
    }
    const counts = await items.counts(id, owner);
    for (const k of kinds) expect(counts[k.kind]).toEqual({ total: 2, published: 2 });

    // 3. public website: visitors only see public records
    const pub = await items.list(id, {}, null);
    expect(pub.items).toHaveLength(kinds.length);
    expect(pub.items.every((i: any) => i.visibility === "public")).toBe(true);

    // 4. member portal: active members also see members-only records
    const mine = await items.list(id, {}, member);
    expect(mine.items).toHaveLength(kinds.length * 2);

    // kinds of another category are refused
    const foreign = CATEGORY_CONFIG.flatMap((c) => c.kinds).find((k) => !def.kinds.some((x) => x.kind === k.kind));
    if (foreign) await expect(items.create(id, { kind: foreign.kind, title: "x", fields: {} }, owner)).rejects.toBeInstanceOf(BadRequestException);
  });
});
