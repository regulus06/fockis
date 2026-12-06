/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException } from "@nestjs/common";
import { Types } from "mongoose";
import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { defaultFeatures } from "./category-config";

describe("creating a real organization with its category setup", () => {
  // OrganizationsService.create with in-memory storage and stub collaborators.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { OrganizationsService } = require("../organizations/services/organizations.service");
  function make() {
    const orgModel = new InMemoryModel("Organization");
    const ok = async () => undefined;
    const args: any[] = Array.from({ length: 14 }, () => ({}));
    args[0] = orgModel;
    args[4] = { assignOwner: ok, deleteAllForOrganization: ok };
    args[5] = { createMainBranch: ok, createAdditionalBranch: ok, deleteAllForOrganization: ok };
    args[6] = { createOwnerMembership: ok, deleteAllForOrganization: ok };
    const svc = new OrganizationsService(...args);
    jest.spyOn(svc as any, "toOrganizationResponse").mockImplementation(async (o: any) => ({ id: String(o._id) }));
    return { svc, orgModel };
  }
  const creator = { id: new Types.ObjectId().toHexString() } as any;

  it("saves the category, the validated creation fields and the chosen tools", async () => {
    const { svc, orgModel } = make();
    await svc.create({ name: "Riverside United FC", organizationType: "sports_club", domain: "riversideunited.fockis.com", category: "sports", profile: { sport: "Football (soccer)", level: "Amateur league", denomination: "x" }, features: ["teams", "matches", "giving"] }, creator);
    const saved = orgModel.docs[0];
    expect(saved.category).toBe("sports");
    expect(saved.profile).toEqual({ sport: "Football (soccer)", level: "Amateur league" });
    expect(saved.features).toEqual(["teams", "matches"]);
  });

  it("refuses a type from another category and missing required fields", async () => {
    const { svc, orgModel } = make();
    await expect(svc.create({ name: "Grace", organizationType: "church", domain: "grace1.fockis.com", category: "sports", profile: {} }, creator)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ name: "Northline", organizationType: "company", domain: "northline1.fockis.com", category: "business", profile: { industry: "Retail" } }, creator)).rejects.toBeInstanceOf(BadRequestException);
    expect(orgModel.docs).toHaveLength(0);
  });

  it("without a category in the request (older clients) the type decides and default tools are used", async () => {
    const { svc, orgModel } = make();
    await svc.create({ name: "Old Client Church", organizationType: "church", domain: "oldclient.fockis.com", profile: { denomination: "Baptist", leader: "Rev. A" } }, creator);
    expect(orgModel.docs[0]).toMatchObject({ category: "faith" });
    expect(orgModel.docs[0].features).toEqual(defaultFeatures("faith"));
  });
});
