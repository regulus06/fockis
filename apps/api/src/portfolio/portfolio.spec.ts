jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
import { PortfolioAdminService } from "./portfolio-admin.service";
import { PortfolioFilesService } from "./portfolio-files.service";
import { checkUpload, cleanItem, projectItem, safeUrl, usernameProblem, youtubeId } from "./portfolio.rules";
import { PortfolioService } from "./portfolio.service";

const id = () => new Types.ObjectId().toHexString();
const OWNER = id();
const OTHER = id();
const TEEN = id();
const ymd = (y: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - y);
  return d.toISOString().slice(0, 10);
};

/** fakeModel plus the few extra query shapes the portfolio service uses. */
function model() {
  const m: any = fakeModel();
  const count = m.countDocuments;
  m.countDocuments = (f: any) => {
    const p = count(f);
    return { exec: () => p, then: (a: any, b: any) => p.then(a, b) };
  };
  m.aggregate = (pipeline: any[]) => ({
    exec: async () => {
      const match = pipeline[0]?.$match ?? {};
      const rows = (await m.find(match).lean().exec()) as any[];
      const group = pipeline[1]?.$group;
      if (!group) return rows;
      if (group._id === null) {
        const [k, spec] = Object.entries(group).find(([key]) => key !== "_id") as [string, any];
        const field = String(spec.$sum).replace("$", "");
        return [{ _id: null, [k]: rows.reduce((s, r) => s + Number(r[field] ?? 0), 0) }];
      }
      const keys = Object.entries(group._id as Record<string, string>);
      const map = new Map<string, any>();
      for (const r of rows) {
        const kid = Object.fromEntries(keys.map(([k, v]) => [k, r[String(v).replace("$", "")]]));
        const key = JSON.stringify(kid);
        map.set(key, { _id: kid, n: (map.get(key)?.n ?? 0) + 1 });
      }
      return [...map.values()];
    },
  });
  const upd = m.updateOne;
  m.updateOne = (f: any, u: any, o?: any) => {
    if (!o?.upsert) return upd(f, u, o);
    const run = async () => {
      const hit = await m.findOne(f).lean().exec();
      if (!hit) await m.create({ ...f });
      const r = await upd(f, u).exec();
      // Real MongoDB nests dotted $inc paths ("referrers.x"); mirror that here.
      for (const row of m.rows)
        for (const k of Object.keys(row))
          if (k.includes(".")) {
            const [a, b] = k.split(".");
            row[a] = { ...(row[a] ?? {}), [b]: row[k] };
            delete row[k];
          }
      return r;
    };
    return { exec: run };
  };
  const fodel = m.findOneAndDelete;
  if (!fodel)
    m.findOneAndDelete = (f: any) => ({
      lean: () => ({
        exec: async () => {
          const r = await m.findOne(f).lean().exec();
          if (r) await m.deleteOne({ _id: r._id }).exec?.();
          if (r) m.rows.splice(m.rows.findIndex((x: any) => String(x._id) === String(r._id)), 1);
          return r;
        },
      }),
    });
  return m;
}

function setup() {
  const User = model();
  User.rows.push(
    { _id: new Types.ObjectId(OWNER), firstName: "Elince", lastName: "Regulus", username: "elince", birthDate: ymd(25), country: "US" },
    { _id: new Types.ObjectId(OTHER), firstName: "Paul", username: "paul", birthDate: ymd(30) },
    { _id: new Types.ObjectId(TEEN), firstName: "Tina", username: "tina", birthDate: ymd(15) },
  );
  const m = { portfolio: model(), item: model(), file: model(), field: model(), template: model(), view: model(), config: model(), report: model() };
  m.template.rows.push({ _id: new Types.ObjectId(), key: "fockis-professional", name: "Fockis Professional", active: true, sectionOrder: [] }, { _id: new Types.ObjectId(), key: "student", name: "Student", active: true, sectionOrder: [] });
  m.config.rows.push({ _id: "global", enabled: true, creationEnabled: true, discoveryEnabled: true, maxProjects: 3, maxItems: 50, storageBytes: 1000, maxFileBytes: 600 });
  const notes: any[] = [];
  const svc = new PortfolioService({ models: { User, AuditLog: model() } } as any, m.portfolio, m.item, m.file, m.field, m.template, m.view, m.config, m.report, { create: async (d: any) => notes.push(d) } as any);
  const stored: Record<string, Buffer> = {};
  const storage: any = {
    uploadBuffer: async (b: Buffer, k: string) => ((stored[k] = b), k),
    getSignedUrl: async (k: string, o: any) => `https://signed/${k}?d=${encodeURIComponent(o.responseDisposition ?? "")}`,
    deleteObject: async (k: string) => void delete stored[k],
  };
  const files = new PortfolioFilesService(svc, storage);
  return { svc, files, m, notes, stored, User };
}

async function withPortfolio(username = "elinceregulus") {
  const t = setup();
  await t.svc.create(OWNER, { username, profile: { fullName: "Elince Regulus", title: "Cybersecurity Student", accountType: "student", field: "Cybersecurity", school: "Clark State College" }, templateKey: "fockis-professional" });
  return t;
}

const PDF = Buffer.from("%PDF-1.7\n%test");

describe("portfolio rules", () => {
  it("checks portfolio addresses", () => {
    expect(usernameProblem("elinceregulus")).toBeNull();
    expect(usernameProblem("ab")).toBe("invalid");
    expect(usernameProblem("Bad Name")).toBe("invalid");
    expect(usernameProblem("a--b")).toBe("invalid");
    expect(usernameProblem("studio")).toBe("reserved");
    expect(usernameProblem("explore")).toBe("reserved");
    expect(usernameProblem("fockis-support")).toBe("reserved");
    expect(usernameProblem("admin-team")).toBe("reserved");
  });

  it("keeps only http(s) links and real YouTube videos", () => {
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("data:text/html,x")).toBe("");
    expect(safeUrl("https://github.com/me")).toBe("https://github.com/me");
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://evil.com/watch?v=dQw4w9WgXcQ")).toBe("");
  });

  it("cleans project fields (no script links, enums enforced)", () => {
    const d = cleanItem("project", { title: "VLAN Lab", difficulty: "godlike", type: "practical_lab", links: [{ label: "x", url: "javascript:x" }, { label: "Repo", url: "https://gitlab.com/x" }], tools: "Packet Tracer, Wireshark" });
    expect(d.difficulty).toBe("");
    expect(d.links).toEqual([{ label: "Repo", url: "https://gitlab.com/x" }]);
    expect(d.tools).toEqual(["Packet Tracer", "Wireshark"]);
    expect(() => cleanItem("project", { title: "" })).toThrow("title");
  });

  it("uses the chosen cover, else the first public image, never a private or unchecked one", () => {
    const f = (id: string, mime: string, extra: Record<string, unknown> = {}) => ({ _id: id, originalName: id, mime, visibility: "public", scanStatus: "sanitized", ...extra });
    const files = new Map<string, any>([
      ["doc", f("doc", "application/pdf", { scanStatus: "clean" })],
      ["hidden", f("hidden", "image/png", { visibility: "private" })],
      ["a", f("a", "image/png")],
      ["b", f("b", "image/jpeg")],
    ]);
    const item = (data: Record<string, unknown>) => ({ _id: "i1", kind: "project", slug: "x", status: "completed", visibility: "public", published: true, fileIds: ["doc", "hidden", "a", "b"], data });
    expect(projectItem(item({}), files)!.cover.id).toBe("a");
    expect(projectItem(item({ coverFileId: "b" }), files)!.cover.id).toBe("b");
    expect(projectItem(item({ coverFileId: "hidden" }), files)!.cover.id).toBe("a");
    expect(projectItem({ ...item({}), fileIds: ["doc"] }, files)!.cover).toBeNull();
  });

  it("refuses programs and mismatched files", () => {
    expect(checkUpload("report.pdf", "application/pdf", PDF)).toEqual({ ok: true, ext: "pdf" });
    expect(checkUpload("lab.pkt", "application/octet-stream", Buffer.from("xxxxxxxx"))).toEqual({ ok: true, ext: "pkt" });
    expect(checkUpload("setup.exe", "application/octet-stream", Buffer.from("MZ"))).toMatchObject({ ok: false });
    expect(checkUpload("report.exe.pdf", "application/pdf", PDF)).toMatchObject({ ok: false });
    expect(checkUpload("fake.pdf", "application/pdf", Buffer.from("MZ......"))).toMatchObject({ ok: false });
    expect(checkUpload("page.svg", "image/svg+xml", Buffer.from("<svg"))).toMatchObject({ ok: false });
    expect(checkUpload("notes.pkt", "application/octet-stream", Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]))).toMatchObject({ ok: false });
  });
});

describe("portfolio service", () => {
  it("creates one private, unpublished portfolio per account with a unique address", async () => {
    const t = await withPortfolio();
    const me: any = await t.svc.me(OWNER);
    expect(me.portfolio.visibility).toBe("private");
    expect(me.portfolio.status).toBe("draft");
    await expect(t.svc.create(OWNER, { username: "another", profile: { fullName: "X Y" } })).rejects.toThrow(ConflictException);
    await expect(t.svc.create(OTHER, { username: "elinceregulus", profile: { fullName: "Paul P" } })).rejects.toThrow(ConflictException);
    await expect(t.svc.create(OTHER, { username: "studio", profile: { fullName: "Paul P" } })).rejects.toThrow(BadRequestException);
    expect(await t.svc.usernameAvailable(OTHER, "elinceregulus")).toEqual({ available: false, reason: "taken" });
    expect(await t.svc.usernameAvailable(OWNER, "elinceregulus")).toEqual({ available: true, reason: null });
  });

  it("a private or draft portfolio is invisible to everyone but its owner", async () => {
    const t = await withPortfolio();
    await expect(t.svc.publicView("elinceregulus", null)).rejects.toThrow(NotFoundException);
    await expect(t.svc.publicView("elinceregulus", OTHER)).rejects.toThrow(NotFoundException);
    const own: any = await t.svc.publicView("elinceregulus", OWNER);
    expect(own.notPublic).toBe(true);
    expect((await t.svc.explore({})).items).toHaveLength(0);
  });

  it("publishing needs confirmation and a public/unlisted choice; visitors then see only published projects", async () => {
    const t = await withPortfolio();
    const a: any = await t.svc.createItem(OWNER, "lab", { data: { title: "VLAN Configuration and Network Segmentation", tools: ["Cisco Packet Tracer"], difficulty: "beginner", commands: "```\nvlan 10\n```" } });
    await t.svc.createItem(OWNER, "project", { data: { title: "Secret draft" } });
    await t.svc.publishItem(OWNER, a.id, {});
    await expect(t.svc.publish(OWNER, { visibility: "public" })).rejects.toThrow(BadRequestException);
    await expect(t.svc.publish(OWNER, { confirm: true })).rejects.toThrow("Public or Unlisted");
    await t.svc.publish(OWNER, { visibility: "public", confirm: true, discoverable: true });
    const v: any = await t.svc.publicView("elinceregulus", null);
    expect(v.view.labs.map((x: any) => x.title)).toEqual(["VLAN Configuration and Network Segmentation"]);
    expect(v.view.projects).toHaveLength(0);
    expect(JSON.stringify(v.view)).not.toContain("Secret draft");
    expect(v.view.featured).toHaveLength(1);
    expect((await t.svc.explore({})).items[0]).toMatchObject({ username: "elinceregulus", fullName: "Elince Regulus" });
    expect(t.notes.some((n) => n.title === "Portfolio published")).toBe(true);
  });

  it("unpublished edits stay private until published again; making a project private removes it at once", async () => {
    const t = await withPortfolio();
    const a: any = await t.svc.createItem(OWNER, "project", { data: { title: "Firewall Configuration with pfSense", summary: "v1", difficulty: "intermediate" } });
    await t.svc.publishItem(OWNER, a.id, {});
    await t.svc.publish(OWNER, { visibility: "unlisted", confirm: true });
    await t.svc.updateItem(OWNER, a.id, { data: { summary: "v2 not yet published" } });
    let v: any = await t.svc.publicView("elinceregulus", null);
    expect(v.view.projects[0].summary).toBe("v1");
    expect((await t.svc.me(OWNER) as any).portfolio.hasUnpublishedChanges).toBe(true);
    await t.svc.publish(OWNER, { confirm: true });
    v = await t.svc.publicView("elinceregulus", null);
    expect(v.view.projects[0].summary).toBe("v2 not yet published");
    await t.svc.updateItem(OWNER, a.id, { visibility: "private" });
    v = await t.svc.publicView("elinceregulus", null);
    expect(v.view.projects).toHaveLength(0);
    // Unlisted portfolios are never listed in Explore.
    expect((await t.svc.explore({})).items).toHaveLength(0);
  });

  it("setting the portfolio to private hides it from visitors immediately", async () => {
    const t = await withPortfolio();
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    await t.svc.publicView("elinceregulus", null);
    await t.svc.setVisibility(OWNER, { visibility: "private" });
    await expect(t.svc.publicView("elinceregulus", null)).rejects.toThrow(NotFoundException);
  });

  it("only the owner can change items; IDs from other portfolios are refused", async () => {
    const t = await withPortfolio();
    const a: any = await t.svc.createItem(OWNER, "project", { data: { title: "Mine" } });
    await t.svc.create(OTHER, { username: "paulp", profile: { fullName: "Paul P" } });
    await expect(t.svc.updateItem(OTHER, a.id, { data: { title: "Hijacked" } })).rejects.toThrow(NotFoundException);
    await expect(t.svc.deleteItem(OTHER, a.id)).rejects.toThrow(NotFoundException);
    await expect(t.svc.publishItem(OTHER, a.id, {})).rejects.toThrow(NotFoundException);
    expect((await t.svc.getItem(OWNER, a.id)).data.title).toBe("Mine");
  });

  it("project limits come from the configuration and keep existing drafts", async () => {
    const t = await withPortfolio();
    for (let i = 0; i < 3; i++) await t.svc.createItem(OWNER, "project", { data: { title: `P${i}` } });
    await expect(t.svc.createItem(OWNER, "lab", { data: { title: "Too many" } })).rejects.toThrow(ForbiddenException);
    expect(await t.svc.listItems(OWNER, "project")).toHaveLength(3);
    // Certificates aren't projects.
    await t.svc.createItem(OWNER, "certificate", { data: { title: "CCNA" } });
  });

  it("teens can publish but are never discoverable or contactable from the portfolio", async () => {
    const t = setup();
    await t.svc.create(TEEN, { username: "tina-lab", profile: { fullName: "Tina T" } });
    await t.svc.publish(TEEN, { visibility: "public", confirm: true, discoverable: true, searchIndexing: true });
    const v: any = await t.svc.publicView("tina-lab", null);
    expect(v.view.contact).toEqual({ enabled: false });
    expect(v.view.searchIndexing).toBe(false);
    expect((await t.svc.explore({})).items).toHaveLength(0);
  });

  it("contact goes through Fockis Messages and never exposes an email", async () => {
    const t = await withPortfolio();
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    const v: any = await t.svc.publicView("elinceregulus", null);
    expect(v.view.contact).toEqual({ enabled: true, ownerUserId: OWNER });
    expect(JSON.stringify(v)).not.toContain("@");
  });

  it("suspended portfolios are hidden from visitors", async () => {
    const t = await withPortfolio();
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    t.m.portfolio.rows[0].suspendedAt = new Date();
    await expect(t.svc.publicView("elinceregulus", null)).rejects.toThrow(NotFoundException);
  });

  it("views are counted per day without the owner or bots", async () => {
    const t = await withPortfolio();
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    await t.svc.recordView("elinceregulus", { kind: "portfolio", referrer: "https://www.linkedin.com/feed" }, null, "Mozilla/5.0");
    await t.svc.recordView("elinceregulus", { kind: "portfolio" }, OWNER, "Mozilla/5.0");
    await t.svc.recordView("elinceregulus", { kind: "portfolio" }, null, "Googlebot/2.1");
    const a: any = await t.svc.analytics(OWNER, 7);
    expect(a.totals.portfolioViews).toBe(1);
    expect(a.referrers[0]).toEqual({ source: "linkedin.com", count: 1 });
  });
});

describe("portfolio files", () => {
  it("documents stay owner-only until a scanner approves them; visitors never get them", async () => {
    const t = await withPortfolio();
    const f: any = await t.files.upload(OWNER, { originalname: "report.pdf", mimetype: "application/pdf", size: PDF.length, buffer: PDF }, { category: "project_report" });
    expect(f.scanStatus).toBe("pending_scan");
    expect(f.publicReady).toBe(false);
    const p: any = await t.svc.createItem(OWNER, "project", { data: { title: "With report", difficulty: "advanced" } });
    await t.svc.updateItem(OWNER, p.id, { fileIds: [f.id] });
    await t.svc.publishItem(OWNER, p.id, {});
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    const v: any = await t.svc.publicView("elinceregulus", null);
    expect(v.view.projects[0].files).toEqual([]);
    await expect(t.files.publicUrl("elinceregulus", f.id, null, true)).rejects.toThrow(NotFoundException);
    // The owner can always open their own file.
    expect((await t.files.ownerUrl(OWNER, f.id, true)).url).toContain("attachment");
    await expect(t.files.ownerUrl(OTHER, f.id, true)).rejects.toThrow(NotFoundException);
  });

  it("a file that passed the check is served only while it is part of the published copy", async () => {
    const t = await withPortfolio();
    const f: any = await t.files.upload(OWNER, { originalname: "topology.pdf", mimetype: "application/pdf", size: PDF.length, buffer: PDF }, {});
    t.m.file.rows[0].scanStatus = "clean"; // as a scanner would mark it
    const p: any = await t.svc.createItem(OWNER, "lab", { data: { title: "Lab", difficulty: "expert" } });
    await t.svc.updateItem(OWNER, p.id, { fileIds: [f.id] });
    await t.svc.publish(OWNER, { visibility: "public", confirm: true });
    // Not published yet → not in the public copy → refused.
    await expect(t.files.publicUrl("elinceregulus", f.id, null, false)).rejects.toThrow(NotFoundException);
    await t.svc.publishItem(OWNER, p.id, { confirm: true });
    expect(await t.files.publicUrl("elinceregulus", f.id, null, true)).toContain("attachment");
    await t.files.update(OWNER, f.id, { allowDownload: false });
    await expect(t.files.publicUrl("elinceregulus", f.id, null, true)).rejects.toThrow("can't be downloaded");
    await t.files.remove(OWNER, f.id);
    await expect(t.files.publicUrl("elinceregulus", f.id, null, false)).rejects.toThrow(NotFoundException);
  });

  it("enforces file size, storage quota and type", async () => {
    const t = await withPortfolio();
    const big = Buffer.concat([PDF, Buffer.alloc(700)]);
    await expect(t.files.upload(OWNER, { originalname: "big.pdf", mimetype: "application/pdf", size: big.length, buffer: big }, {})).rejects.toThrow("up to");
    await expect(t.files.upload(OWNER, { originalname: "x.exe", mimetype: "application/octet-stream", size: 2, buffer: Buffer.from("MZ") }, {})).rejects.toThrow(BadRequestException);
    t.m.config.rows[0].storageBytes = 900;
    const half = Buffer.concat([PDF, Buffer.alloc(480)]);
    await t.files.upload(OWNER, { originalname: "a.pdf", mimetype: "application/pdf", size: half.length, buffer: half }, {});
    await expect(t.files.upload(OWNER, { originalname: "b.pdf", mimetype: "application/pdf", size: half.length, buffer: half }, {})).rejects.toThrow(ForbiddenException);
  });

  it("images are re-encoded (metadata removed) and can be shown publicly", async () => {
    const t = await withPortfolio();
    t.m.config.rows[0].maxFileBytes = 10_000_000;
    t.m.config.rows[0].storageBytes = 10_000_000;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sharp = require("sharp");
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#10243d" } }).png().withMetadata({ exif: { IFD0: { Copyright: "GPS-SECRET" } } }).toBuffer();
    const f: any = await t.files.upload(OWNER, { originalname: "shot.png", mimetype: "image/png", size: png.length, buffer: png }, { category: "screenshot" });
    expect(f).toMatchObject({ scanStatus: "sanitized", publicReady: true, ext: "webp", name: "shot.webp" });
    const stored = Object.values(t.stored)[0];
    expect(stored.toString("latin1")).not.toContain("GPS-SECRET");
  });

  it("deleting the portfolio needs the address typed and removes everything", async () => {
    const t = await withPortfolio();
    await t.files.upload(OWNER, { originalname: "a.pdf", mimetype: "application/pdf", size: PDF.length, buffer: PDF }, {});
    await t.svc.createItem(OWNER, "skill", { data: { name: "VLANs" } });
    await expect(t.files.deleteAll(OWNER, { confirmUsername: "wrong" })).rejects.toThrow(BadRequestException);
    await t.files.deleteAll(OWNER, { confirmUsername: "elinceregulus" });
    expect(t.m.portfolio.rows).toHaveLength(0);
    expect(t.m.item.rows).toHaveLength(0);
    expect(Object.keys(t.stored)).toHaveLength(0);
  });
});

describe("portfolio discovery (publish once, appears everywhere)", () => {
  async function ready(opts: { discoverable?: boolean; visibility?: string } = {}) {
    const t = setup();
    for (const [i, f] of [["cybersecurity", "Cybersecurity"], ["it-networking", "IT & Networking"]].entries()) t.m.field.rows.push({ _id: new Types.ObjectId(), key: f[0], name: f[1], icon: "shield", order: i, active: true });
    await t.svc.create(OWNER, { username: "elinceregulus", profile: { fullName: "Elince Regulus", title: "Cybersecurity Student", accountType: "student", field: "cybersecurity", school: "Clark State College" } });
    t.m.config.rows[0].maxProjects = 20;
    await t.svc.publish(OWNER, { visibility: opts.visibility ?? "public", confirm: true, discoverable: opts.discoverable ?? true });
    const admin = new PortfolioAdminService(t.svc);
    return { ...t, admin };
  }
  const project = async (t: any, data: any, body: any = {}) => {
    const a: any = await t.svc.createItem(OWNER, "project", { data });
    return t.svc.publishItem(OWNER, a.id, { confirm: true, ...body });
  };
  const listed = async (t: any, q: any = {}) => (await t.svc.publicProjects(q)).items;

  it("a project can't be published without a level; drafts save without one; all four levels are kept", async () => {
    const t = await ready();
    const d: any = await t.svc.createItem(OWNER, "project", { data: { title: "Draft without a level" } });
    expect(d.data.difficulty).toBe("");
    await expect(t.svc.publishItem(OWNER, d.id, { confirm: true })).rejects.toThrow("difficulty");
    for (const level of ["beginner", "intermediate", "advanced", "expert"]) {
      const r: any = await project(t, { title: `Level ${level}`, difficulty: level });
      expect(r.data.difficulty).toBe(level);
    }
    expect((await listed(t)).map((x: any) => x.difficulty).sort()).toEqual(["advanced", "beginner", "expert", "intermediate"]);
    expect((await listed(t, { difficulty: "expert" })).map((x: any) => x.title)).toEqual(["Level expert"]);
    // Nothing invents a level for old projects.
    expect(cleanItem("project", { title: "Old", difficulty: "" }).difficulty).toBe("");
  });

  it("publishing once puts the project on the homepage, its field, its level and the owner's portfolio", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "VLAN Configuration and Network Segmentation", summary: "Implemented VLANs", tools: ["Cisco Packet Tracer", "Networking"], difficulty: "beginner" });
    expect(r.exposure).toMatchObject({ listed: true, onPortfolio: true });
    const [card] = await listed(t);
    expect(card).toMatchObject({ title: "VLAN Configuration and Network Segmentation", difficulty: "beginner", fieldKey: "cybersecurity", username: "elinceregulus", views: 0 });
    expect(card.creator).toMatchObject({ name: "Elince Regulus", audience: "student" });
    expect(card.searchText).toBeUndefined();
    expect(await listed(t, { field: "cybersecurity", difficulty: "beginner" })).toHaveLength(1);
    expect(await listed(t, { field: "it-networking" })).toHaveLength(0);
    for (const search of ["vlan", "packet tracer", "elince", "clark"]) expect(await listed(t, { search })).toHaveLength(1);
    expect(await listed(t, { tool: "cisco packet tracer" })).toHaveLength(1);
    expect(await listed(t, { audience: "professional" })).toHaveLength(0);
    const v: any = await t.svc.publicView("elinceregulus", null);
    expect(v.view.projects.map((x: any) => x.title)).toEqual(["VLAN Configuration and Network Segmentation"]);
    // A project's own field wins over the portfolio's.
    const net: any = await project(t, { title: "Inter-VLAN routing", difficulty: "intermediate", fieldKey: "it-networking" });
    expect((await listed(t, { field: "it-networking" })).map((x: any) => x.id)).toEqual([net.id]);
    await expect(t.svc.createItem(OWNER, "project", { data: { title: "Bad field", fieldKey: "astrology" } })).rejects.toThrow(BadRequestException);
  });

  it("changing the level updates every place the project is shown (same record)", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Firewall", difficulty: "beginner" });
    const v0 = (await t.svc.changes()).version;
    await t.svc.updateItem(OWNER, r.id, { data: { difficulty: "intermediate" } });
    // Draft edits stay private until published again.
    expect((await listed(t))[0].difficulty).toBe("beginner");
    await t.svc.publishItem(OWNER, r.id, { confirm: true });
    expect((await listed(t))[0].difficulty).toBe("intermediate");
    expect((await t.svc.publicView("elinceregulus", null)).view.projects[0].difficulty).toBe("intermediate");
    expect(t.m.item.rows.filter((x: any) => x.kind === "project")).toHaveLength(1);
    expect((await t.svc.changes()).version >= v0).toBe(true);
  });

  it("private, unlisted, unpublished and opted-out projects never appear in discovery", async () => {
    const t = await ready();
    const a: any = await project(t, { title: "Public one", difficulty: "advanced" });
    const b: any = await project(t, { title: "Unlisted one", difficulty: "advanced" }, { visibility: "unlisted" });
    const c: any = await project(t, { title: "Opted out", difficulty: "advanced" }, { discoverable: false });
    expect((await listed(t)).map((x: any) => x.title)).toEqual(["Public one"]);
    expect(b.exposure.reasons).toContain("project_unlisted");
    expect(c.exposure.reasons).toContain("project_not_discoverable");
    const v: any = await t.svc.publicView("elinceregulus", null);
    // Unlisted: not in any list, but its direct link works.
    expect(JSON.stringify(v.view)).not.toContain("Unlisted one");
    expect((await t.svc.publicProject("elinceregulus", b.slug, null)).project.title).toBe("Unlisted one");
    await t.svc.updateItem(OWNER, a.id, { visibility: "private" });
    expect(await listed(t)).toHaveLength(0);
    await expect(t.svc.publicProject("elinceregulus", a.slug, null)).rejects.toThrow(NotFoundException);
    await t.svc.updateItem(OWNER, c.id, { discoverable: true });
    expect((await listed(t)).map((x: any) => x.title)).toEqual(["Opted out"]);
    await t.svc.unpublishItem(OWNER, c.id);
    expect(await listed(t)).toHaveLength(0);
  });

  it("a private, unlisted or non-discoverable portfolio keeps its projects out of discovery", async () => {
    const t = await ready();
    await project(t, { title: "Shown", difficulty: "beginner" });
    expect(await listed(t)).toHaveLength(1);
    await t.svc.setVisibility(OWNER, { visibility: "private" });
    expect(await listed(t)).toHaveLength(0);
    await expect(t.svc.publicView("elinceregulus", null)).rejects.toThrow(NotFoundException);
    const u = await ready({ visibility: "unlisted" });
    const r: any = await project(u, { title: "In unlisted portfolio", difficulty: "beginner" });
    expect(r.exposure.reasons).toContain("portfolio_unlisted");
    expect(await listed(u)).toHaveLength(0);
    const n = await ready({ discoverable: false });
    const r2: any = await project(n, { title: "Not discoverable", difficulty: "beginner" });
    expect(r2.exposure).toMatchObject({ listed: false, onPortfolio: true });
    expect(await listed(n)).toHaveLength(0);
    // A project published while the portfolio is private explains why it isn't public, and never changes the portfolio.
    const p = setup();
    await p.svc.create(OWNER, { username: "privateone", profile: { fullName: "Elince Regulus" } });
    const d: any = await p.svc.createItem(OWNER, "project", { data: { title: "Private parent", difficulty: "beginner" } });
    const res: any = await p.svc.publishItem(OWNER, d.id, {});
    expect(res.exposure.reasons).toContain("portfolio_unpublished");
    expect((await p.svc.me(OWNER)).portfolio!.visibility).toBe("private");
  });

  it("teens' projects are never listed (age privacy)", async () => {
    const t = setup();
    await t.svc.create(TEEN, { username: "tinateen", profile: { fullName: "Tina T" } });
    const a: any = await t.svc.createItem(TEEN, "project", { data: { title: "Teen project", difficulty: "beginner" } });
    await t.svc.publishItem(TEEN, a.id, {});
    await t.svc.publish(TEEN, { visibility: "public", confirm: true, discoverable: true });
    expect((await t.svc.publicProjects({})).items).toHaveLength(0);
    expect((await t.svc.byUser(TEEN)).portfolio).toBeNull();
  });

  it("public portfolios are discoverable even without projects, with real counts", async () => {
    const t = await ready();
    const res: any = await t.svc.explore({ field: "cybersecurity" });
    expect(res.items[0]).toMatchObject({ username: "elinceregulus", school: "Clark State College", projects: 0 });
    expect((await t.svc.explore({ audience: "professional" })).items).toHaveLength(0);
    expect((await t.svc.explore({ school: "clark" })).items).toHaveLength(1);
    const prof: any = await t.svc.byUser(OWNER);
    expect(prof.portfolio.username).toBe("elinceregulus");
    await t.svc.updateProfile(OWNER, { showOnProfile: false });
    expect((await t.svc.byUser(OWNER)).portfolio).toBeNull();
  });

  it("views are counted once per visitor (refreshes, bots and the owner don't count)", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Counted", difficulty: "beginner" });
    const ua = "Mozilla/5.0";
    await t.svc.recordView("elinceregulus", { kind: "project", slug: r.slug }, OTHER, ua);
    await t.svc.recordView("elinceregulus", { kind: "project", slug: r.slug }, OTHER, ua);
    await t.svc.recordView("elinceregulus", { kind: "project", slug: r.slug }, null, "Googlebot");
    await t.svc.recordView("elinceregulus", { kind: "project", slug: r.slug }, OWNER, ua);
    await t.svc.recordView("elinceregulus", { kind: "project", slug: r.slug }, null, ua, "1.2.3.4");
    expect((await listed(t))[0].views).toBe(2);
    expect((await t.svc.analytics(OWNER)).projects[0]).toMatchObject({ title: "Counted", views: 2 });
  });

  it("signed-in visitors can save visible projects only", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Save me", difficulty: "beginner" });
    await t.svc.toggleSave(OTHER, r.id, true);
    expect((await t.svc.savedProjects(OTHER)).items.map((x: any) => x.title)).toEqual(["Save me"]);
    expect((await t.svc.publicProject("elinceregulus", r.slug, OTHER)).saved).toBe(true);
    const hidden: any = await t.svc.createItem(OWNER, "project", { data: { title: "Hidden" } });
    await expect(t.svc.toggleSave(OTHER, hidden.id, true)).rejects.toThrow(NotFoundException);
    await t.svc.updateItem(OWNER, r.id, { visibility: "private" });
    expect((await t.svc.savedProjects(OTHER)).items).toHaveLength(0);
  });

  it("visitors can report a project, including a misleading level", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Reported", difficulty: "expert" });
    await t.svc.report("elinceregulus", { reason: "misleading_difficulty", projectSlug: r.slug }, null);
    const rep: any = await t.admin.reports({ status: "open" });
    expect(rep.items[0]).toMatchObject({ reason: "misleading_difficulty", project: { title: "Reported", difficulty: "expert" } });
    await t.admin.resolveReport(OTHER, rep.items[0].id, { status: "reviewed", resolution: "Level is fine" });
    expect((await t.admin.reports({ status: "open" })).items).toHaveLength(0);
  });

  it("admins feature only eligible content, suspend/restore it and never make private content public", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Feature me", difficulty: "advanced" });
    const pid = (await t.svc.me(OWNER)).portfolio!.id;
    await t.admin.featureProject(OTHER, r.id, true);
    expect(await listed(t, { featured: "1" })).toHaveLength(1);
    await t.admin.featurePortfolio(OTHER, pid, true);
    expect((await t.svc.explore({ featured: "1" })).items).toHaveLength(1);
    await t.admin.suspendProject(OTHER, r.id, { reason: "Contains a password" });
    expect(await listed(t)).toHaveLength(0);
    await expect(t.svc.publicProject("elinceregulus", r.slug, null)).rejects.toThrow(NotFoundException);
    expect(t.notes.some((n) => n.title === "Project suspended")).toBe(true);
    await t.admin.restoreProject(OTHER, r.id);
    expect((await listed(t)).map((x: any) => x.title)).toEqual(["Feature me"]);
    expect((await t.svc.publicProject("elinceregulus", r.slug, null)).project.title).toBe("Feature me");
    await t.admin.suspendPortfolio(OTHER, pid, { reason: "Impersonation" });
    expect(await listed(t)).toHaveLength(0);
    await t.admin.restorePortfolio(OTHER, pid);
    expect(await listed(t)).toHaveLength(1);
    // Private portfolio: can't be featured, and restore never changes visibility.
    await t.svc.setVisibility(OWNER, { visibility: "private" });
    await expect(t.admin.featurePortfolio(OTHER, pid, true)).rejects.toThrow(BadRequestException);
    await t.admin.suspendPortfolio(OTHER, pid, { reason: "Test" });
    await t.admin.restorePortfolio(OTHER, pid);
    expect((await t.svc.me(OWNER)).portfolio!.visibility).toBe("private");
    expect(await listed(t)).toHaveLength(0);
  });

  it("a difficulty correction needs a reason, tells the owner and is audited", async () => {
    const t = await ready();
    const r: any = await project(t, { title: "Enterprise SOC", difficulty: "expert" });
    await expect(t.admin.correctDifficulty(OTHER, r.id, { difficulty: "beginner" })).rejects.toThrow("reason");
    await expect(t.admin.correctDifficulty(OTHER, r.id, { difficulty: "master", reason: "x".repeat(5) })).rejects.toThrow(BadRequestException);
    await t.admin.correctDifficulty(OTHER, r.id, { difficulty: "intermediate", reason: "Single lab, not enterprise" });
    expect((await listed(t))[0].difficulty).toBe("intermediate");
    expect(t.notes.some((n) => /Expert to Intermediate/.test(n.message))).toBe(true);
    const audit = (t.svc as any).connection.models.AuditLog.rows;
    expect(audit.some((a: any) => a.action === "portfolio.admin.project.difficulty")).toBe(true);
  });

  it("with review turned on, new projects wait for approval; already listed ones stay", async () => {
    const t = await ready();
    await project(t, { title: "Before review", difficulty: "beginner" });
    await t.admin.updateSettings(OTHER, { moderation: { requireProjectApproval: true }, home: { projectsCount: 9, hidden: ["templates"] } });
    const r: any = await project(t, { title: "After review", difficulty: "beginner" });
    expect(r.exposure.pendingReview).toBe(true);
    expect((await listed(t)).map((x: any) => x.title)).toEqual(["Before review"]);
    await t.admin.approveProject(OTHER, r.id);
    expect(await listed(t)).toHaveLength(2);
    expect((await t.svc.catalog()).home).toMatchObject({ projectsCount: 9, hidden: ["templates"] });
    await t.admin.updateSettings(OTHER, { discoveryEnabled: false });
    expect(await listed(t)).toHaveLength(0);
  });

  it("fields are managed by key (never renamed keys) and inactive fields can't be chosen", async () => {
    const t = await ready();
    await t.admin.createField(OTHER, { key: "law", name: "Law", icon: "scale" });
    await expect(t.admin.createField(OTHER, { key: "Law!", name: "x" })).rejects.toThrow(BadRequestException);
    await t.admin.updateField(OTHER, "law", { active: false });
    await expect(t.svc.createItem(OWNER, "project", { data: { title: "Case study", fieldKey: "law" } })).rejects.toThrow(BadRequestException);
  });
});
