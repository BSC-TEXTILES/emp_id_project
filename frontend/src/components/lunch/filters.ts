/** Filter state shared by the lunch pages (server) and their client components. */

export type LunchFilterState = {
  q: string;
  locationId: string;
  departmentId: string;
  employeeId: string;
  year: string;
  month: string;
  preset: string;
  from: string;
  to: string;
  status: string;
};

export const EMPTY_FILTERS: LunchFilterState = { q: "", locationId: "", departmentId: "", employeeId: "", year: "", month: "", preset: "", from: "", to: "", status: "" };

/** Reads filters from page searchParams on the server, so the first render matches the URL. */
export function filtersFromSearchParams(sp: Record<string, string | string[] | undefined>): Partial<LunchFilterState> {
  const out: Partial<LunchFilterState> = {};
  for (const k of Object.keys(EMPTY_FILTERS) as (keyof LunchFilterState)[]) {
    const v = sp[k];
    const text = Array.isArray(v) ? v[0] : v;
    if (text) out[k] = text.slice(0, 100);
  }
  return out;
}

