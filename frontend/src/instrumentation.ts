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
    await import("./instrumentation-node");
  }
}
