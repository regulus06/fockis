import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";

import {
  InjectModel,
} from "@nestjs/mongoose";

import {
  Model,
  Types,
} from "mongoose";

import {
  Gift,
  GiftDocument,
} from "./schemas/gift.schema";

import {
  GiftTransaction,
  GiftTransactionDocument,
} from "./schemas/gift-transaction.schema";


import {
  CreateGiftDto,
} from "./dto/create-gift.dto";

import {
  SendGiftDto,
} from "./dto/send-gift.dto";




@Injectable()
export class GiftsService {
  constructor(
    @InjectModel(Gift.name)
    private readonly giftModel:
      Model<GiftDocument>,

    @InjectModel(GiftTransaction.name)
    private readonly transactionModel:
      Model<GiftTransactionDocument>,
  ) {}

  // ============================================================
  // GET ALL ACTIVE GIFTS
  // ============================================================

  async getGifts() {
    return this.giftModel
      .find({
        isActive: true,
      })
      .sort({
        coinPrice: 1,
      })
      .lean()
      .exec();
  }

  // ============================================================
  // GET SINGLE GIFT
  // ============================================================

  async getGift(
    id: string,
  ) {
    if (
      !Types.ObjectId.isValid(id)
    ) {
      throw new BadRequestException(
        "Invalid gift ID",
      );
    }

    const gift =
      await this.giftModel.findOne({
        _id: id,
        isActive: true,
      });

    if (!gift) {
      throw new NotFoundException(
        "Gift not found",
      );
    }

    return gift;
  }

  // ============================================================
  // CREATE GIFT
  // ============================================================

  async createGift(
    dto: CreateGiftDto,
  ) {
    return this.giftModel.create(
      dto,
    );
  }

  // ============================================================
  // GET POST GIFT SENDERS
  //
  // Returns every gift transaction for a given post, newest
  // first, with the sender's username/profilePicture populated.
  //
  // Used to power the "who sent this" popover when a viewer
  // taps the gift count on a post's action bar.
  // ============================================================

  async getPostGiftSenders(
    postId: string,
  ) {
    if (
      !Types.ObjectId.isValid(
        postId,
      )
    ) {
      throw new BadRequestException(
        `Invalid post ID: ${postId}`,
      );
    }

    const transactions =
      await this.transactionModel
        .find({
          postId:
            new Types.ObjectId(
              postId,
            ),
          // Failed or unfinished sends are never shown.
          status: {
            $nin: ["failed", "pending", "reversed"],
          },
        })
        .sort({
          createdAt: -1,
        })
        .populate(
          "senderId",
          "username profilePicture",
        )
        .lean();

    // Owners can hide who sent gifts (Gifts & Coins → "Show sender names
    // publicly"). The records stay; only the public list is anonymous.
    const receiverIds = [
      ...new Set(
        transactions.map((t: any) => String(t.receiverId)),
      ),
    ].filter((id) => Types.ObjectId.isValid(id));

    const hidden = new Set(
      (
        await this.transactionModel.db
          .collection("fockis_gc_user_prefs")
          .find(
            {
              userId: { $in: receiverIds.map((id) => new Types.ObjectId(id)) },
              showSenders: false,
            },
            { projection: { userId: 1 } },
          )
          .toArray()
      ).map((p: any) => String(p.userId)),
    );

    return transactions.map(
      (transaction: any) => {
        if (hidden.has(String(transaction.receiverId))) {
          return {
            senderId: "",
            username: "Someone",
            profilePicture: "",
            giftId: String(transaction.giftId),
            giftName: transaction.giftName,
            emoji: transaction.emoji,
            coinsSpent: transaction.coinsSpent,
            createdAt: transaction.createdAt,
          };
        }

        const sender =
          transaction.senderId &&
          typeof transaction.senderId ===
            "object"
            ? transaction.senderId
            : null;

        return {
          senderId: sender
            ? String(
                sender._id,
              )
            : String(
                transaction.senderId,
              ),

          username:
            sender?.username ||
            "Unknown",

          profilePicture:
            sender?.profilePicture ||
            "",

          giftId: String(
            transaction.giftId,
          ),

          giftName:
            transaction.giftName,

          emoji:
            transaction.emoji,

          coinsSpent:
            transaction.coinsSpent,

          createdAt:
            transaction.createdAt,
        };
      },
    );
  }

  // ============================================================
  // SEND GIFT
  //
  // Supports:
  //
  // 1. Feed post gift
  //
  //    senderId
  //    receiverId
  //    giftId
  //    postId
  //
  // 2. LIVE gift
  //
  //    senderId
  //    receiverId
  //    giftId
  //    liveId
  //
  // ============================================================

  // ============================================================
  // SEND GIFT
  //
  // Sending now goes through Gifts & Coins (GcSendService):
  // signed-in sender only, full permission checks, idempotent,
  // earnings recorded once with a holding period, coins returned
  // if anything fails. This method stays for any server-side
  // caller and forwards to it; the sender is never taken from
  // a browser here.
  // ============================================================

  private sendHandler:
    | ((senderId: string, input: Record<string, unknown>) => Promise<unknown>)
    | null = null;

  setSendHandler(
    handler: (senderId: string, input: Record<string, unknown>) => Promise<unknown>,
  ) {
    this.sendHandler = handler;
  }

  async sendGift(
    dto: SendGiftDto,
  ) {
    if (!this.sendHandler) {
      throw new BadRequestException("Gifts are starting up. Try again in a moment.");
    }

    return this.sendHandler(String(dto.senderId ?? ""), {
      recipientId: dto.receiverId,
      giftId: dto.giftId,
      contentType: dto.postId ? "post" : dto.liveId ? "live" : undefined,
      contentId: dto.postId || dto.liveId || undefined,
    });
  }
}