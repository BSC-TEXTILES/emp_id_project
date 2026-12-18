import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const errObj = err instanceof Error ? err : new Error(String(err));
  console.error("[next:onRequestError]", {
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    digest: (err as { digest?: string })?.digest,
    message: errObj.message,
    stack: errObj.stack,
  });
};

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Server code that works with "today" (birthdays, dashboard periods, alerts)
    // uses local-time Date methods. Pin the process to the business timezone so a
    // host running on UTC does not shift those days by 5h30. Database values are
    // unaffected: the driver reads and writes them as explicit UTC.
    const { BUSINESS_TIMEZONE } = await import("@bsc/backend/lib/date");
    process.env.TZ = process.env.APP_TIMEZONE || BUSINESS_TIMEZONE;
    await import("./instrumentation-node");
  }
}
