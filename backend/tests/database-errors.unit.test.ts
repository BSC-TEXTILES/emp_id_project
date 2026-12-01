import { describe, expect, it } from "vitest";
import { databaseUnavailable } from "../lib/database-errors";
describe("database outage classification", () => {
 it.each(["P1000", "P1001", "P1010", "P2024"])("recognizes %s", code => expect(databaseUnavailable({code})).toBe(true));
 it("recognizes initialization errors without leaking their message", () => expect(databaseUnavailable({name:"PrismaClientInitializationError",message:"private connection details"})).toBe(true));
 it("does not classify validation, duplicate or programming errors as outages", () => {
  expect(databaseUnavailable({code:"P2002"})).toBe(false);
  expect(databaseUnavailable(new TypeError("bad field"))).toBe(false);
  expect(databaseUnavailable(null)).toBe(false);
 });
});
