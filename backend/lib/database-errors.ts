/** Classify infrastructure failures without exposing connection strings to clients. */
export function databaseUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as { code?: unknown; errorCode?: unknown; name?: unknown };
  const code = failure.code ?? failure.errorCode;
  return failure.name === "PrismaClientInitializationError" ||
    (typeof code === "string" && ["P1000", "P1001", "P1002", "P1003", "P1008", "P1010", "P1017", "P2024"].includes(code));
}
