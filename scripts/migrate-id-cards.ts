import "dotenv/config";
import { closePool, ensureDbSynced } from "../backend/lib/db";
import {
  getIdCardMigrationStatus,
  migrateExistingIdCardsAndQrCodes,
  type IdCardMigrationMode,
} from "../backend/lib/id-card/migration";

async function main() {
  const args = new Set(process.argv.slice(2));
  const mode: IdCardMigrationMode = args.has("--rotate-all")
    ? "force_rotate_all"
    : "migrate_legacy_or_missing";

  await ensureDbSynced();

  const before = await getIdCardMigrationStatus();
  console.log("[idcard:migrate] Status before:", JSON.stringify(before, null, 2));

  const result = await migrateExistingIdCardsAndQrCodes({
    actor: { id: null, name: "CLI Migration Script", roleCode: "SYSTEM" },
    mode,
    trigger: "CLI_MIGRATION",
  });

  console.log("[idcard:migrate] Result:", JSON.stringify({
    batchId: result.batchId,
    designVersion: result.designVersion,
    mode: result.mode,
    totalEmployees: result.totalEmployees,
    migratedCount: result.migratedCount,
    rotatedOldQrCount: result.rotatedOldQrCount,
    issuedNewQrCount: result.issuedNewQrCount,
    alreadyMigratedCount: result.alreadyMigratedCount,
    oldTokensRevokedCount: result.oldTokensRevokedCount,
    verifiedCardsCount: result.verifiedCardsCount,
    errorCount: result.errorCount,
    locations: result.statusAfter.locations,
  }, null, 2));

  if (result.errorCount > 0) {
    console.error("[idcard:migrate] Errors:", result.errors);
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("[idcard:migrate] Failed:", error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
