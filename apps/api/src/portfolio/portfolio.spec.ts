jest.mock("../notifications/notifications.service", () => ({ NotificationsService: class {} }));
jest.mock("../uploads/cloud-storage.service", () => ({ CloudStorageService: class {} }));

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { fakeModel } from "../org/invitations/invitations.fake";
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
    const a: any = await t.svc.createItem(OWNER, "lab", { data: { title: "VLAN Configuration and Network Segmentation", tools: ["Cisco Packet Tracer"], commands: "```\nvlan 10\n```" } });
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
    const a: any = await t.svc.createItem(OWNER, "project", { data: { title: "Firewall Configuration with pfSense", summary: "v1" } });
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
    const p: any = await t.svc.createItem(OWNER, "project", { data: { title: "With report" } });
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
    const p: any = await t.svc.createItem(OWNER, "lab", { data: { title: "Lab" } });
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
