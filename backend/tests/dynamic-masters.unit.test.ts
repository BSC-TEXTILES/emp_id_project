import { describe, expect, it } from "vitest";
import {
  cleanMasterDisplayName,
  DYNAMIC_MASTER_CATEGORIES,
  getMasterCategoryMeta,
  normalizeMasterName,
} from "../lib/dynamic-masters-shared";

describe("dynamic master data", () => {
  it("normalizes names case-insensitively with collapsed whitespace for duplicate prevention", () => {
    expect(normalizeMasterName("  Raymond  ")).toBe("raymond");
    expect(normalizeMasterName("Peter   England")).toBe("peter england");
    expect(normalizeMasterName("RAYMOND")).toBe(normalizeMasterName("raymond"));
    expect(cleanMasterDisplayName("  Peter   England  ")).toBe("Peter England");
  });

  it("registers brand, category, manufacturer, product type, color, size, and vendor", () => {
    const keys = DYNAMIC_MASTER_CATEGORIES.map((c) => c.key);
    for (const k of ["brand", "category", "manufacturer", "product_type", "color", "size", "vendor"] as const) {
      expect(keys).toContain(k);
    }
    expect(getMasterCategoryMeta("brand")).toEqual({
      key: "brand",
      label: "Brand",
      codePrefix: "BRD",
      plural: "Brands",
    });
  });
});
