/**
 * Client-safe definitions and normalization helpers for Dynamic Master Data
 * (Brands, Categories, Manufacturers, Product Types, Colors, Sizes, Vendors, etc.).
 */

export const DYNAMIC_MASTER_CATEGORIES = [
  { key: "brand", label: "Brand", codePrefix: "BRD", plural: "Brands" },
  { key: "category", label: "Category", codePrefix: "CAT", plural: "Categories" },
  { key: "subcategory", label: "Subcategory", codePrefix: "SUB", plural: "Subcategories" },
  { key: "product_type", label: "Product Type", codePrefix: "PRD", plural: "Product Types" },
  { key: "manufacturer", label: "Manufacturer", codePrefix: "MFG", plural: "Manufacturers" },
  { key: "color", label: "Color", codePrefix: "CLR", plural: "Colors" },
  { key: "size", label: "Size", codePrefix: "SIZ", plural: "Sizes" },
  { key: "collection", label: "Collection", codePrefix: "COL", plural: "Collections" },
  { key: "vendor", label: "Vendor", codePrefix: "VND", plural: "Vendors" },
  { key: "unit", label: "Unit of Measurement", codePrefix: "UOM", plural: "Units" },
  { key: "cost_center", label: "Cost Center", codePrefix: "CST", plural: "Cost Centers" },
  { key: "division", label: "Division", codePrefix: "DIV", plural: "Divisions" },
  { key: "floor", label: "Floor", codePrefix: "FLR", plural: "Floors" },
  { key: "geo_tracking", label: "Geo Tracking", codePrefix: "GEO", plural: "Geo Tracking" },
  { key: "shift", label: "Shift", codePrefix: "SHF", plural: "Shifts" },
] as const;

export type DynamicMasterCategory = (typeof DYNAMIC_MASTER_CATEGORIES)[number]["key"];

export const DYNAMIC_CATEGORY_MAP = new Map(
  DYNAMIC_MASTER_CATEGORIES.map((c) => [c.key, c]),
);

/** Collapses repeated whitespace, trims, and lowercases for strict duplicate detection. */
export function normalizeMasterName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function cleanMasterDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function getMasterCategoryMeta(category: string) {
  return (
    DYNAMIC_CATEGORY_MAP.get(category as DynamicMasterCategory) ?? {
      key: category,
      label: category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      codePrefix: category.slice(0, 3).toUpperCase() || "MST",
      plural: category.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    }
  );
}
