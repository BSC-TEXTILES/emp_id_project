import { NextRequest } from "next/server";
import { subscribe, RealtimeEvent } from "../lib/realtime";
import { requireApiUser } from "../lib/http";
import { can } from "../lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let user: Awaited<ReturnType<typeof requireApiUser>>;
  try {
    user = await requireApiUser();
  } catch {
    // Not wrapped in handler() (streaming response), so map auth failure here.
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  const encoder = new TextEncoder();

  let cleanupListener: (() => void) | null = null;
  let heartbeatTimer: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    start(controller) {
      // 1. Initial connection ack
      const initMsg = `data: ${JSON.stringify({ type: "CONNECTED", timestamp: Date.now() })}\n\n`;
      controller.enqueue(encoder.encode(initMsg));

      // 2. Real-time event subscriber (scoped to user's allowed locations when restricted)
      const onEvent = (event: RealtimeEvent) => {
        try {
          if (event.permission?.length && !event.permission.some((key) => can(user, key))) return;
          const payload = event.payload as Record<string, unknown> | undefined;
          const evLocId =
            typeof payload?.locationId === "number"
              ? payload.locationId
              : typeof event.locationId === "number"
                ? event.locationId
                : null;
          if (user.locationScoped && evLocId !== null && !user.scopeLocationIds.includes(evLocId)) {
            return;
          }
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
