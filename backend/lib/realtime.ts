import { EventEmitter } from "node:events";

export type RealtimeEvent = {
  type: string;
  payload: unknown;
  timestamp: number;
};

const globalForRealtime = globalThis as unknown as {
  __bscRealtimeHub?: EventEmitter;
};

const emitter = globalForRealtime.__bscRealtimeHub ?? new EventEmitter();
emitter.setMaxListeners(500);

if (process.env.NODE_ENV !== "production") {
  globalForRealtime.__bscRealtimeHub = emitter;
}

/**
 * Broadcasts an application-wide real-time event to all connected clients via SSE.
 */
export function broadcast(type: string, payload: unknown = {}) {
  const event: RealtimeEvent = {
    type,
    payload,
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
