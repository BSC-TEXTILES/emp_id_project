import { describe, expect, it } from "vitest";
import { resolveLocationCode, formatEmployeeDisplay } from "../lib/employee-code";
import { DEFAULT_LOCATION_MAP } from "../lib/settings";

describe("Global Employee Identification System", () => {
  it("resolves location codes correctly for standard locations", () => {
    expect(resolveLocationCode("Davangere", DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    expect(resolveLocationCode("Davanagere", DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    expect(resolveLocationCode("DVG", DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    expect(resolveLocationCode("Shivamogga", DEFAULT_LOCATION_MAP, "DVG")).toBe("SHV");
    expect(resolveLocationCode("Shimoga", DEFAULT_LOCATION_MAP, "DVG")).toBe("SHV");
    expect(resolveLocationCode("SHV", DEFAULT_LOCATION_MAP, "DVG")).toBe("SHV");
    expect(resolveLocationCode("Belagavi", DEFAULT_LOCATION_MAP, "DVG")).toBe("BLG");
    expect(resolveLocationCode("Belgaum", DEFAULT_LOCATION_MAP, "DVG")).toBe("BLG");
    expect(resolveLocationCode("BLG", DEFAULT_LOCATION_MAP, "DVG")).toBe("BLG");
  });

  it("falls back to default location code when unknown or null", () => {
    expect(resolveLocationCode(null, DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    expect(resolveLocationCode("", DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    expect(resolveLocationCode("UnknownStore", DEFAULT_LOCATION_MAP, "DVG")).toBe("DVG");
    // Direct valid 3-letter uppercase code
    expect(resolveLocationCode("MYS", DEFAULT_LOCATION_MAP, "DVG")).toBe("MYS");
  });

  it("formats employee display with Full Name (BSC-LOC-SEQ) format", () => {
    // Testing object form
    const formattedObj = formatEmployeeDisplay({
      fullName: "Ravichandra S",
      employeeCode: "BSC-DVG-0001",
    });
    expect(formattedObj).toBe("Ravichandra S (BSC-DVG-0001)");

    // Testing two strings form
    const formattedArgs = formatEmployeeDisplay("Anand Patil", "BSC-BLG-0005");
    expect(formattedArgs).toBe("Anand Patil (BSC-BLG-0005)");
  });
});
