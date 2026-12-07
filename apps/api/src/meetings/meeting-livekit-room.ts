/**
 * Opens the LiveKit room for a Fockis Meeting with the meeting's saved
 * participant capacity.
 *
 * LiveKit rooms are created automatically on first join with NO participant
 * limit, and `maxParticipants` can only be set when the room is created. So
 * before the first media token is issued, the room is created explicitly with
 * the saved capacity. Calling CreateRoom for a room that already exists
 * returns the existing room unchanged, so this is safe to repeat.
 *
 * If LiveKit cannot be reached, the media token is still issued: the backend
 * admission checks (meetings.service) remain the authority on who may enter,
 * and LiveKit only ever receives tokens for admitted people.
 */
import { Logger } from "@nestjs/common";
import { RoomServiceClient } from "livekit-server-sdk";

const logger = new Logger("MeetingLiveKitRoom");
const opened = new Map<string, number>();

/** wss://x.livekit.cloud → https://x.livekit.cloud (RoomService uses HTTP). */
export function liveKitHttpUrl(url: string): string {
  return url.trim().replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://").replace(/\/+$/, "");
}

export async function ensureMeetingRoom(roomName: string, maxParticipants: number | null | undefined): Promise<{ created: boolean; maxParticipants: number | null; error?: string }> {
  const max = typeof maxParticipants === "number" && Number.isInteger(maxParticipants) && maxParticipants > 0 ? maxParticipants : null;
  if (opened.get(roomName) === (max ?? 0)) return { created: false, maxParticipants: max };
  const url = String(process.env.LIVEKIT_URL || process.env.LIVEKIT_SERVER_URL || "").trim();
  const key = process.env.LIVEKIT_API_KEY?.trim();
  const secret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !key || !secret) return { created: false, maxParticipants: max, error: "LiveKit is not configured." };
  try {
    const client = new RoomServiceClient(liveKitHttpUrl(url), key, secret);
    const room = await client.createRoom({ name: roomName, maxParticipants: max ?? 0, emptyTimeout: 10 * 60, departureTimeout: 60 });
    const actual = Number(room?.maxParticipants ?? 0);
    if (max !== null && actual !== max) {
      // The room was already open with another limit (opened before this fix,
      // or the capacity changed while it was open). Backend admission still
      // enforces the saved capacity.
      logger.warn(`LiveKit room ${roomName} is open with limit ${actual || "none"}; meeting capacity is ${max}.`);
    }
    opened.set(roomName, max ?? 0);
    if (opened.size > 5000) opened.clear();
    return { created: true, maxParticipants: actual || null };
  } catch (e) {
    logger.warn(`LiveKit room ${roomName} not prepared: ${String((e as Error)?.message ?? e).slice(0, 160)}`);
    return { created: false, maxParticipants: max, error: "LiveKit room could not be prepared." };
  }
}

/** Test hook. */
export function _resetOpenedRooms(): void {
  opened.clear();
}
