/** Classify MySQL infrastructure failures without exposing connection strings to clients. */
export function databaseUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as { code?: unknown; errno?: unknown; errorCode?: unknown; name?: unknown };
  const code = failure.code ?? failure.errorCode;
  return (
    typeof code === "string" &&
    [
      "ECONNREFUSED",
      "ETIMEDOUT",
      "ENOTFOUND",
      "EHOSTUNREACH",
      "PROTOCOL_CONNECTION_LOST",
      "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
      "ER_ACCESS_DENIED_ERROR",
      "ER_DBACCESS_DENIED_ERROR",
      "ER_BAD_DB_ERROR",
      "ER_CON_COUNT_ERROR",
    ].includes(code)
  );
}
