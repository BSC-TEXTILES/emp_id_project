import { describe, expect, it } from "vitest";
import { databaseUnavailable } from "../lib/database-errors";

describe("database outage classification", () => {
  it.each([
    "ECONNREFUSED",
    "ETIMEDOUT",
    "ER_ACCESS_DENIED_ERROR",
    "ER_BAD_DB_ERROR",
    "PROTOCOL_CONNECTION_LOST",
  ])("recognizes %s", (code) => {
    expect(databaseUnavailable({ code })).toBe(true);
  });

  it("does not classify duplicate key or validation errors as outages", () => {
    expect(databaseUnavailable({ code: "ER_DUP_ENTRY" })).toBe(false);
    expect(databaseUnavailable(new Error("Invalid input"))).toBe(false);
  });
});
