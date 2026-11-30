import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";

import { actorId, hasPermission, isSuperAdmin, type Actor } from "../../reports/utils/actor";
import { FEATURE_LABEL, HAITI_DEPARTMENTS, IMPLEMENTED, MAP_FEATURES, STAGE_LABEL, STAGES, defaultStage, type MapFeature, type Stage } from "./map-ops.constants";
import { MAP_OPS_MODELS, oid, type Lean } from "./map-ops.schemas";

/** Staff who may use features that are in internal testing. */
export const MAP_STAFF_PERMISSION = "map.admin.view";

export interface FeatureState {
  feature: MapFeature;
  label: string;
  stage: Stage;
  stageLabel: string;
  /** Can this viewer use it here? (internal testing: Maps staff only). */
  available: boolean;
  beta: boolean;
  message: string;
  /** Where the setting comes from: "default", "country" or the region key. */
  source: string;
}

const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const CC = /^[A-Z]{2}$/;

/** "department:Nord-Est" / "commune:Ouanaminthe" / "" (whole country). */
export function regionKey(kind: string, name: string) {
  const n = clean(name, 100);
  if (!n) return "";
  if (kind !== "department" && kind !== "commune") throw new BadRequestException("A region is a department or a commune.");
  return `${kind}:${n}`;
}

/**
 * Feature availability by country and region. The most specific setting wins:
 * commune, then department, then the whole country, then the default.
 */
@Injectable()
export class MapAvailabilityService {
  private cache = new Map<string, { at: number; rows: Lean[] }>();

  constructor(@InjectModel(MAP_OPS_MODELS.availability) private readonly rows: Model<any>) {}

  private async countryRows(cc: string): Promise<Lean[]> {
    const hit = this.cache.get(cc);
    if (hit && Date.now() - hit.at < 30_000) return hit.rows;
    const rows = (await this.rows.find({ countryCode: cc }).lean().exec()) as Lean[];
    this.cache.set(cc, { at: Date.now(), rows });
    return rows;
  }

  async resolve(countryCode: unknown, area: { department?: string; commune?: string } = {}, viewer: Actor | null = null): Promise<Record<MapFeature, FeatureState>> {
    const cc = String(countryCode ?? "").toUpperCase();
    const rows = CC.test(cc) ? await this.countryRows(cc) : [];
    const keys = [area.commune ? `commune:${clean(area.commune, 100)}` : null, area.department ? `department:${clean(area.department, 100)}` : null, ""].filter((x) => x !== null) as string[];
    const staff = Boolean(viewer && (isSuperAdmin(viewer) || hasPermission(viewer, MAP_STAFF_PERMISSION)));
    const out = {} as Record<MapFeature, FeatureState>;
    for (const f of MAP_FEATURES) {
      let row: Lean | undefined;
      for (const k of keys) {
        row = rows.find((r) => r.feature === f && r.region === k);
        if (row) break;
      }
      let stage: Stage = row ? row.stage : defaultStage(f);
      // An unbuilt feature never reaches the public, whatever the setting says.
      if (!IMPLEMENTED.has(f) && (stage === "beta" || stage === "public")) stage = "internal";
      out[f] = {
        feature: f,
        label: FEATURE_LABEL[f],
        stage,
        stageLabel: STAGE_LABEL[stage],
        available: stage === "public" || stage === "beta" || (stage === "internal" && staff),
        beta: stage === "beta",
        message: row?.message ?? "",
        source: row ? (row.region || "country") : "default",
      };
    }
    return out;
  }

  async isAvailable(feature: MapFeature, countryCode: unknown, area: { department?: string; commune?: string } = {}, viewer: Actor | null = null) {
    return (await this.resolve(countryCode, area, viewer))[feature].available;
  }

  /** Throws a clear message when a feature can't be used here. */
  async assertAvailable(feature: MapFeature, countryCode: unknown, area: { department?: string; commune?: string } = {}, viewer: Actor | null = null) {
    const st = (await this.resolve(countryCode, area, viewer))[feature];
    if (!st.available) throw new ForbiddenException(st.message || `${st.label} ${st.stage === "suspended" ? "is temporarily suspended" : "isn't available"} in this area.`);
  }

  /* ---------------------------------------------------------------- admin */

  private superAdmin(a: Actor | null) {
    if (!a || !isSuperAdmin(a)) throw new ForbiddenException("Only the Super Admin can change where map features are available.");
    return actorId(a);
  }

  async adminList(a: Actor | null) {
    if (!a || !(isSuperAdmin(a) || hasPermission(a, MAP_STAFF_PERMISSION))) throw new ForbiddenException("You don't have access to Maps administration.");
    const rows = (await this.rows.find({}).sort({ countryCode: 1, region: 1, feature: 1 }).lean().exec()) as Lean[];
    const countries = [...new Set(["HT", ...rows.map((r) => r.countryCode)])];
    return {
      canManage: isSuperAdmin(a),
      features: MAP_FEATURES.map((f) => ({ feature: f, label: FEATURE_LABEL[f], implemented: IMPLEMENTED.has(f), defaultStage: defaultStage(f) })),
      stages: STAGES.map((s) => ({ stage: s, label: STAGE_LABEL[s] })),
      haitiDepartments: HAITI_DEPARTMENTS,
      countries,
      settings: rows.map((r) => ({ id: String(r._id), countryCode: r.countryCode, region: r.region, feature: r.feature, stage: r.stage, message: r.message, updatedAt: r.updatedAt })),
    };
  }

  async set(a: Actor | null, body: Lean) {
    const me = this.superAdmin(a);
    const cc = String(body?.countryCode ?? "").toUpperCase();
    if (!CC.test(cc)) throw new BadRequestException("Choose a country.");
    const feature = String(body?.feature ?? "") as MapFeature;
    if (!(MAP_FEATURES as readonly string[]).includes(feature)) throw new BadRequestException("Choose a feature.");
    const stage = String(body?.stage ?? "") as Stage;
    if (!(STAGES as readonly string[]).includes(stage)) throw new BadRequestException("Choose a rollout stage.");
    if (!IMPLEMENTED.has(feature) && (stage === "beta" || stage === "public")) {
      throw new BadRequestException(`${FEATURE_LABEL[feature]} isn't built yet. It can only be disabled or in internal testing.`);
    }
    const region = regionKey(String(body?.regionKind ?? ""), String(body?.regionName ?? ""));
    if (region.startsWith("department:") && cc === "HT" && !(HAITI_DEPARTMENTS as readonly string[]).includes(region.slice(11))) {
      throw new BadRequestException("Choose one of Haiti's ten departments.");
    }
    const message = clean(body?.message, 300);
    await this.rows
      .findOneAndUpdate(
        { countryCode: cc, region, feature },
        { $set: { stage, message, updatedBy: oid(me) }, $push: { history: { stage, message, by: oid(me), at: new Date() } } },
        { upsert: true, new: true },
      )
      .exec();
    this.cache.delete(cc);
    return this.adminList(a);
  }

  /** Back to the default (or to the wider area's setting). */
  async clear(a: Actor | null, id: string) {
    this.superAdmin(a);
    const _id = oid(id);
    if (!_id) throw new BadRequestException("Setting not found.");
    const row = (await this.rows.findOne({ _id }).lean().exec()) as Lean | null;
    if (row) {
      await this.rows.deleteOne({ _id }).exec();
      this.cache.delete(row.countryCode);
    }
    return this.adminList(a);
  }
}
