/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Types } from "mongoose";

import { InMemoryModel } from "../../reports/testing/in-memory-model";
import { PlaceChangesService } from "./place-changes.service";
import { PublicPlacesService } from "./public-places.service";

const id = () => new Types.ObjectId().toHexString();
const OWNER = id();
const OTHER = id();
const STAFF = { id: id(), role: "admin", permissions: ["map.addresses.verify"] } as any;

/** Mongoose-like documents (save / toObject) on top of the in-memory model. */
class DocModel extends InMemoryModel {
  findOne(filter: any = {}) {
    const q: any = super.findOne(filter);
    const exec = q.exec.bind(q);
    let lean = false;
    q.lean = () => ((lean = true), q);
    q.exec = async () => {
      const d = await exec();
      if (!d || lean) return d;
      const docs = (this as any).docs as any[];
      const plain = () => {
        const { save: _s, toObject: _t, ...rest } = d;
        return rest;
      };
      d.toObject = plain;
      d.save = async () => {
        const i = docs.findIndex((x) => String(x._id) === String(d._id));
        docs[i] = plain();
      };
      return d;
    };
    return q;
  }
}

function setup() {
  const places = new DocModel("PublicPlace");
  const notes: any[] = [];
  const notifications = { create: async (n: any) => void notes.push(n) } as any;
  const publicPlaces = new PublicPlacesService(places as any, { reverse: async () => ({}) } as any, undefined, notifications, undefined);
  (publicPlaces as any).reviewerIds = async () => [STAFF.id];
  const changes = new PlaceChangesService(new InMemoryModel("MapPlaceChangeRequest", [["reference"]]) as any, places as any, new InMemoryModel("MapCounter") as any, publicPlaces, notifications);
  return { places, publicPlaces, changes, notes };
}

async function place(t: ReturnType<typeof setup>, status = "approved") {
  const d = await t.places.create({
    name: "Église Bethel", category: "church", description: "", phone: "", website: "", openingHours: "", addressText: "Rue 4", countryCode: "HT", department: "Nord-Est", commune: "Ouanaminthe", neighborhood: "",
    location: { type: "Point", coordinates: [-71.72, 19.55] }, createdBy: new Types.ObjectId(OWNER), status, reviewNote: "", history: [],
  });
  return String(d._id);
}

describe("change requests for approved places", () => {
  it("the owner can't edit, move or delete an approved place directly", async () => {
    const t = setup();
    const p = await place(t);
    await expect(t.publicPlaces.update(OWNER, p, { latitude: 19.6, longitude: -71.7 } as any)).rejects.toThrow("change request");
    await expect(t.publicPlaces.withdraw(OWNER, p)).rejects.toThrow("removal request");
    // Places not yet approved can still be fixed directly.
    const pending = await place(t, "pending");
    expect((await t.publicPlaces.update(OWNER, pending, { name: "Église Bethel (Ouanaminthe)" } as any)).name).toBe("Église Bethel (Ouanaminthe)");
  });

  it("requests are validated, one open per place, only by the owner", async () => {
    const t = setup();
    const p = await place(t);
    await expect(t.changes.request(OTHER, p, { changes: { name: "X Y" }, message: "Wrong name here" })).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.changes.request(OWNER, p, { changes: { name: "Église Bethel" }, message: "Same name again" })).rejects.toThrow("Nothing was changed");
    await expect(t.changes.request(OWNER, p, { changes: { name: "Bethel" }, message: "no" })).rejects.toThrow("Explain");
    await expect(t.changes.request(OWNER, p, { changes: { latitude: 19.56 }, message: "The pin is on the wrong street" })).rejects.toThrow("both latitude and longitude");
    await expect(t.changes.request(OWNER, p, { changes: { category: "casino" }, message: "Wrong category" })).rejects.toBeInstanceOf(BadRequestException);
    const r = await t.changes.request(OWNER, p, { changes: { latitude: 19.5612, longitude: -71.7181, phone: "+509 3100 0000", name: "Église Bethel" }, message: "The pin is on the wrong street, the church is two blocks north." });
    expect(r).toMatchObject({ reference: "PCR-000001", status: "submitted", fields: "Phone, Location", open: true });
    expect(r.changes).not.toHaveProperty("name"); // unchanged values are dropped
    await new Promise((r) => setImmediate(r)); // notifications are sent in the background
    expect(t.notes.some((n) => n.recipientId === STAFF.id && n.link === `/admin/map/places/changes/${r.id}`)).toBe(true);
    await expect(t.changes.request(OWNER, p, { changes: { phone: "+509 1" }, message: "Another change please" })).rejects.toBeInstanceOf(ConflictException);
    expect((await t.changes.mine(OWNER)).items).toHaveLength(1);
    expect((await t.changes.mine(OTHER)).items).toHaveLength(0);
  });

  it("staff receive, work on and apply it; the person follows every step; the place stays on the map", async () => {
    const t = setup();
    const p = await place(t);
    const r = await t.changes.request(OWNER, p, { changes: { latitude: 19.5612, longitude: -71.7181 }, message: "The pin is on the wrong street." });
    await expect(t.changes.act(STAFF, r.id, { action: "decline" })).rejects.toThrow("why");
    await t.changes.act(STAFF, r.id, { action: "receive" });
    await expect(t.changes.cancel(OTHER, r.id)).rejects.toBeInstanceOf(BadRequestException);
    await t.changes.act(STAFF, r.id, { action: "start", note: "Checking the satellite view" });
    await expect(t.changes.cancel(OWNER, r.id)).rejects.toThrow("can't be cancelled"); // already being worked on
    // Staff adjust the pin a little before applying.
    const done = await t.changes.act(STAFF, r.id, { action: "apply", changes: { latitude: 19.5613, longitude: -71.718 }, note: "Moved to the entrance." });
    expect(done).toMatchObject({ status: "applied", placeStatus: "approved", current: { latitude: 19.5613, longitude: -71.718 } });
    await new Promise((r) => setImmediate(r));
    const mine = (await t.changes.mine(OWNER)).items[0];
    expect(mine.history.map((h: any) => h.status)).toEqual(["submitted", "received", "in_progress", "applied"]);
    expect(t.notes.filter((n) => n.recipientId === OWNER).map((n) => n.title)).toEqual([
      "PCR-000001 · Église Bethel: Received by Fockis",
      "PCR-000001 · Église Bethel: In progress",
      "PCR-000001 · Église Bethel: Done — the map was updated",
    ]);
    const stored = (t.places as any).docs[0];
    expect(stored.status).toBe("approved");
    expect(stored.history.at(-1).note).toContain("PCR-000001");
    await expect(t.changes.act(STAFF, r.id, { action: "apply" })).rejects.toBeInstanceOf(BadRequestException); // already applied
  });

  it("removal requests and declines", async () => {
    const t = setup();
    const p = await place(t);
    const a = await t.changes.request(OWNER, p, { kind: "remove", message: "The church closed last year." });
    await t.changes.act(STAFF, a.id, { action: "decline", note: "Neighbours say it is still open on Sundays." });
    expect((t.places as any).docs[0].status).toBe("approved");
    const b = await t.changes.request(OWNER, p, { kind: "remove", message: "It really closed, the building is sold." });
    await t.changes.act(STAFF, b.id, { action: "apply", note: "Confirmed closed." });
    expect((t.places as any).docs[0].status).toBe("removed");
  });

  it("the owner can cancel before staff start; staff can correct a place directly with a reason", async () => {
    const t = setup();
    const p = await place(t);
    const r = await t.changes.request(OWNER, p, { changes: { phone: "+509 3100 0000" }, message: "New phone number" });
    expect((await t.changes.cancel(OWNER, r.id)).status).toBe("cancelled");
    await expect(t.changes.staffEdit(STAFF, p, { changes: { category: "school" } })).rejects.toThrow("why");
    await expect(t.changes.staffEdit(STAFF, p, { changes: { category: "church" }, note: "No change" })).rejects.toThrow("Nothing was changed");
    const e = await t.changes.staffEdit(STAFF, p, { changes: { category: "school", latitude: 19.55, longitude: -71.71 }, note: "It is a church school." });
    expect(e.changed.sort()).toEqual(["category", "latitude", "longitude"]);
    await new Promise((r) => setImmediate(r));
    expect(t.notes.at(-1)).toMatchObject({ recipientId: OWNER, title: "Fockis updated “Église Bethel”" });
    expect((t.places as any).docs[0]).toMatchObject({ category: "school", status: "approved", location: { coordinates: [-71.71, 19.55] } });
    await expect(t.changes.staffEdit(STAFF, id(), { changes: { name: "Xx" }, note: "test" })).rejects.toBeInstanceOf(NotFoundException);
    void ForbiddenException;
  });
});
