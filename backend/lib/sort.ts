/**
 * Natural ascending comparators so numeric codes ("999" < "1001") and
 * prefixed IDs ("BSC-DVG-2" < "BSC-DVG-10") and section names always sort
 * in true human ascending order.
 */

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function compareNaturalAsc(a: string | null | undefined, b: string | null | undefined): number {
  const sa = (a ?? "").trim();
  const sb = (b ?? "").trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return COLLATOR.compare(sa, sb);
}

export function compareEmployeeCodeAsc(a: string | null | undefined, b: string | null | undefined): number {
  return compareNaturalAsc(a, b);
}

export function sortByNaturalAsc<T>(items: readonly T[], selector: (item: T) => string | null | undefined): T[] {
  return [...items].sort((a, b) => compareNaturalAsc(selector(a), selector(b)));
}
