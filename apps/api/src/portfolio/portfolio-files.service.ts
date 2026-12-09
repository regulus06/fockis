import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { Types } from "mongoose";

import { CloudStorageService } from "../uploads/cloud-storage.service";
import { FILE_CATEGORIES, IMAGE_EXT, checkUpload, fileIsPublic, type Lean } from "./portfolio.rules";
import { PortfolioService } from "./portfolio.service";

type Upload = { originalname: string; mimetype: string; size: number; buffer: Buffer };

/** Re-encodes an image (drops EXIF/GPS and anything hidden in it). Loaded lazily so tests can run without native code. */
async function sanitizeImage(buf: Buffer): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const sharp = require("sharp");
  return sharp(buf, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
}

/**
 * Portfolio files in the existing private Cloud Storage bucket.
 * - Images are re-encoded by Fockis and can be shown to visitors.
 * - Every other file is kept for its owner only ("awaiting security check")
 *   until a malware scanner is connected; visitors never get it before that.
 * - Nothing uploaded is ever run on the server.
 */
@Injectable()
export class PortfolioFilesService {
  private readonly logger = new Logger(PortfolioFilesService.name);

  constructor(
    private readonly portfolio: PortfolioService,
    private readonly storage: CloudStorageService,
  ) {}

  private view(f: Lean) {
    return {
      id: String(f._id),
      name: f.originalName,
      ext: f.ext,
      mime: f.mime,
      size: f.size,
      category: f.category,
      description: f.description ?? "",
      visibility: f.visibility,
      allowDownload: f.allowDownload !== false,
      scanStatus: f.scanStatus,
      publicReady: fileIsPublic(f),
      itemId: f.itemId ? String(f.itemId) : null,
      order: f.order ?? 0,
      createdAt: f.createdAt,
    };
  }

  async upload(userId: string, file: Upload | undefined, body: Lean) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose a file.");
    const p = await this.portfolio.mine(userId);
    const cfg = await this.portfolio.config();
    if (file.size > Number(cfg.maxFileBytes)) throw new BadRequestException(`Files can be up to ${Math.round(Number(cfg.maxFileBytes) / 1048576)} MB.`);
    const check = checkUpload(file.originalname, file.mimetype, file.buffer.subarray(0, 16));
    if (!check.ok) throw new BadRequestException(check.reason);
    const used = await this.portfolio.files.aggregate([{ $match: { ownerId: p.ownerId, deletedAt: null } }, { $group: { _id: null, s: { $sum: "$size" } } }]).exec();
    if (Number(used[0]?.s ?? 0) + file.size > Number(cfg.storageBytes)) throw new ForbiddenException({ code: "STORAGE_FULL", message: "Your portfolio storage is full. Remove files or upgrade your plan." });

    let buffer = file.buffer;
    let ext = check.ext;
    let mime = file.mimetype || "application/octet-stream";
    let scanStatus: "sanitized" | "pending_scan" = "pending_scan";
    if (IMAGE_EXT.has(ext)) {
      try {
        buffer = await sanitizeImage(file.buffer);
        ext = "webp";
        mime = "image/webp";
        scanStatus = "sanitized";
      } catch {
        throw new BadRequestException("This image couldn't be read.");
      }
    }
    let itemId: Types.ObjectId | null = null;
    if (body?.itemId) {
      if (!Types.ObjectId.isValid(String(body.itemId)) || !(await this.portfolio.items.exists({ _id: new Types.ObjectId(String(body.itemId)), portfolioId: p._id }))) throw new BadRequestException("That project was not found.");
      itemId = new Types.ObjectId(String(body.itemId));
    }
    const key = `portfolio/${String(p.ownerId)}/${randomUUID()}.${ext}`;
    await this.storage.uploadBuffer(buffer, key, mime);
    const baseName = String(file.originalname).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 140);
    const doc = await this.portfolio.files.create({
      ownerId: p.ownerId,
      portfolioId: p._id,
      itemId,
      category: (FILE_CATEGORIES as readonly string[]).includes(body?.category) ? body.category : IMAGE_EXT.has(check.ext) ? "screenshot" : "documentation",
      objectKey: key,
      originalName: scanStatus === "sanitized" ? baseName.replace(/\.[a-z0-9]+$/i, ".webp") : baseName,
      ext,
      mime,
      size: buffer.length,
      description: String(body?.description ?? "").slice(0, 300),
      scanStatus,
      visibility: body?.visibility === "private" ? "private" : "public",
    });
    // Attach to the project's file list.
    if (itemId) await this.portfolio.items.updateOne({ _id: itemId }, { $addToSet: { fileIds: doc._id } }).exec();
    return this.view(doc.toObject());
  }

  async list(userId: string, q: Lean = {}) {
    const p = await this.portfolio.mine(userId);
    const filter: Lean = { portfolioId: p._id, deletedAt: null };
    if (q.itemId && Types.ObjectId.isValid(String(q.itemId))) filter.itemId = new Types.ObjectId(String(q.itemId));
    if (q.category && (FILE_CATEGORIES as readonly string[]).includes(q.category)) filter.category = q.category;
    const rows = (await this.portfolio.files.find(filter).sort({ order: 1, createdAt: -1 }).limit(500).lean().exec()) as Lean[];
    return rows.map((f) => this.view(f));
  }

  private async own(userId: string, id: string) {
    const p = await this.portfolio.mine(userId);
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException("File not found.");
    const f = (await this.portfolio.files.findOne({ _id: new Types.ObjectId(id), portfolioId: p._id, deletedAt: null }).lean().exec()) as Lean | null;
    if (!f) throw new NotFoundException("File not found.");
    return { p, f };
  }

  async update(userId: string, id: string, body: Lean) {
    const { f } = await this.own(userId, id);
    const set: Lean = {};
    if (typeof body?.name === "string" && body.name.trim()) set.originalName = body.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 140);
    if (typeof body?.description === "string") set.description = body.description.slice(0, 300);
    if (body?.visibility === "public" || body?.visibility === "private") set.visibility = body.visibility;
    if (typeof body?.allowDownload === "boolean") set.allowDownload = body.allowDownload;
    if ((FILE_CATEGORIES as readonly string[]).includes(body?.category)) set.category = body.category;
    if (Number.isFinite(Number(body?.order))) set.order = Number(body.order);
    await this.portfolio.files.updateOne({ _id: f._id }, { $set: set }).exec();
    return this.view({ ...f, ...set });
  }

  async remove(userId: string, id: string) {
    const { f } = await this.own(userId, id);
    await this.portfolio.files.updateOne({ _id: f._id }, { $set: { deletedAt: new Date() } }).exec();
    await this.portfolio.items.updateMany({ fileIds: f._id }, { $pull: { fileIds: f._id } }).exec();
    await this.storage.deleteObject(f.objectKey).catch((e) => this.logger.warn(`Delete failed: ${String(e)}`));
    return { deleted: true };
  }

  /** A short-lived link for the owner (any file of theirs, including ones awaiting the check). */
  async ownerUrl(userId: string, id: string, download: boolean) {
    const { f } = await this.own(userId, id);
    return { url: await this.signed(f, download) };
  }

  /** A short-lived link for a visitor (checks are in PortfolioService.publicFile). */
  async publicUrl(username: string, id: string, viewerId: string | null, download: boolean) {
    const f = await this.portfolio.publicFile(username, id, viewerId);
    if (download && f.allowDownload === false) throw new NotFoundException("This file can't be downloaded.");
    return this.signed(f, download);
  }

  private signed(f: Lean, download: boolean) {
    const safe = String(f.originalName).replace(/["\r\n]/g, "_");
    return this.storage.getSignedUrl(f.objectKey, {
      expiresInSeconds: 600,
      // Anything that isn't an image or video is always downloaded, never shown inline.
      responseDisposition: download || !/^image\/|^video\/mp4$|^application\/pdf$/.test(String(f.mime)) ? `attachment; filename="${safe}"` : `inline; filename="${safe}"`,
      responseType: f.mime,
    });
  }

  async deleteAll(userId: string, body: Lean) {
    return this.portfolio.deletePortfolio(userId, body, this.storage);
  }
}
