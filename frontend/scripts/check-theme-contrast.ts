/**
 * Validates the light/dark theme tokens against WCAG 2.2 AA.
 * Run: npx tsx frontend/scripts/check-theme-contrast.ts
 */
import { contrastReport } from "../src/lib/theme/palette";

const rows = contrastReport();
const failures = rows.filter((r) => r.ratio < r.min);
for (const f of failures) console.log(`FAIL ${f.mode.padEnd(5)} ${f.pair.padEnd(40)} ${f.ratio.toFixed(2)} < ${f.min}`);
console.log(`${rows.length - failures.length}/${rows.length} pairs pass WCAG AA`);
process.exitCode = failures.length ? 1 : 0;
