import { NextRequest } from "next/server";
import { subscribe, RealtimeEvent } from "../lib/realtime";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  let cleanupListener: (() => void) | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    start(controller) {
      // 1. Initial connection ack
      const initMsg = `data: ${JSON.stringify({ type: "CONNECTED", timestamp: Date.now() })}\n\n`;
      controller.enqueue(encoder.encode(initMsg));

      // 2. Real-time event subscriber
      const onEvent = (event: RealtimeEvent) => {
        try {
          const chunk = `data: ${JSON.stringify(event)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Stream might be closed
        }
      };

      cleanupListener = subscribe(onEvent);

      // 3. Heartbeat every 25 seconds to keep connection open across reverse proxies
      heartbeatTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "PING", timestamp: Date.now() })}\n\n`));
        } catch {
          // Closed
        }
      }, 25000);
    },
    cancel() {
      if (cleanupListener) cleanupListener();
      if (heartbeatTimer) clearInterval(heartbeatTimer);
    },
  });

  req.signal.addEventListener("abort", () => {
    if (cleanupListener) cleanupListener();
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // Disables Nginx buffering on Hostinger
    },
  });
}
