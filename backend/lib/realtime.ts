import { EventEmitter } from "node:events";
import crypto from "node:crypto";

export type RealtimeEvent = {
  id: string;
  seq: number;
  type: string;
  payload: unknown;
  locationId?: number | null;
  /** When set, only users holding one of these permission keys receive the event. */
  permission?: string[];
  timestamp: number;
};

const globalForRealtime = globalThis as unknown as {
  __bscRealtimeHub?: EventEmitter;
  __bscEventSeq?: number;
};

const emitter = globalForRealtime.__bscRealtimeHub ?? new EventEmitter();
emitter.setMaxListeners(1000);

let seqCounter = globalForRealtime.__bscEventSeq ?? 0;

if (process.env.NODE_ENV !== "production") {
  globalForRealtime.__bscRealtimeHub = emitter;
  globalForRealtime.__bscEventSeq = seqCounter;
}

/**
 * Broadcasts an application-wide real-time event to all connected clients via SSE.
 * Includes unique event ID and sequence number for client-side deduplication.
 */
export function broadcast(
  type: string,
  payload: unknown = {},
  locationId?: number | null,
  opts: { permission?: string[] } = {},
) {
  seqCounter++;
  const event: RealtimeEvent = {
    id: `evt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    seq: seqCounter,
    type,
    payload,
    locationId: locationId ?? null,
    permission: opts.permission,
    timestamp: Date.now(),
  };
  emitter.emit("event", event);
}

/**
 * Subscribes a listener to application-wide real-time events.
 */
export function subscribe(listener: (event: RealtimeEvent) => void) {
  emitter.on("event", listener);
  return () => {
    emitter.off("event", listener);
  };
}
