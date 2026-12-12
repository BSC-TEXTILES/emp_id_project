import { execute, query } from "../../database/connection";

const GUARDS: { name: string; table: string; timing: "UPDATE" | "DELETE" }[] = [
  { name: "audit_tx_logs_no_update", table: "audit_transaction_logs", timing: "UPDATE" },
  { name: "audit_tx_logs_no_delete", table: "audit_transaction_logs", timing: "DELETE" },
  { name: "audit_meta_no_update", table: "audit_event_metadata", timing: "UPDATE" },
  { name: "audit_meta_no_delete", table: "audit_event_metadata", timing: "DELETE" },
  { name: "lifecycle_events_no_update", table: "employee_lifecycle_events", timing: "UPDATE" },
  { name: "lifecycle_events_no_delete", table: "employee_lifecycle_events", timing: "DELETE" },
  { name: "export_activity_no_update", table: "export_activity_logs", timing: "UPDATE" },
  { name: "export_activity_no_delete", table: "export_activity_logs", timing: "DELETE" },
  { name: "import_activity_no_update", table: "import_activity_logs", timing: "UPDATE" },
  { name: "import_activity_no_delete", table: "import_activity_logs", timing: "DELETE" },
];

let done = false;

/**
 * Creates BEFORE UPDATE / BEFORE DELETE triggers that reject any change to
 * recorded audit rows, so even direct SQL from the application account cannot
 * rewrite history. Never throws: if the database user lacks the TRIGGER
 * privilege (common on shared hosting with binary logging), a warning is logged
 * and tamper *detection* by the hash chain remains in force.
 */
export async function ensureAuditGuards(): Promise<{ created: string[]; failed: string[] }> {
  const created: string[] = [];
  const failed: string[] = [];
  if (done) return { created, failed };
  try {
    const existing = await query<{ name: string }[]>(
      "SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()",
    );
    const have = new Set(existing.map((r) => r.name));
    for (const g of GUARDS) {
      if (have.has(g.name)) continue;
      try {
        await execute(
          `CREATE TRIGGER \`${g.name}\` BEFORE ${g.timing} ON \`${g.table}\` FOR EACH ROW ` +
            `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Audit records are append-only: ${g.timing} is not allowed on ${g.table}'`,
        );
        created.push(g.name);
      } catch (error) {
        failed.push(`${g.name}: ${(error as { code?: string }).code ?? (error as Error).message}`);
      }
    }
    if (failed.length) {
      console.warn(`[audit-trail] could not create ${failed.length} append-only trigger(s); hash-chain verification still detects tampering. ${failed[0]}`);
    }
    done = true;
  } catch (error) {
    console.warn("[audit-trail] append-only guard check skipped:", (error as Error).message);
  }
  return { created, failed };
}
