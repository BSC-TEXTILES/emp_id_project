/**
 * Node.js-only startup work. Runs the loan due/overdue alert scan shortly
 * after the server starts and then every hour, so reminders are created even
 * when nobody opens the loan screens. The scan is idempotent (notifications
 * are de-duplicated per recipient) and never blocks server start-up.
 */
const FIRST_RUN_MS = 2 * 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

const state = globalThis as typeof globalThis & { __bscLoanScanTimer?: ReturnType<typeof setInterval> };

async function scan() {
  try {
    const { runLoanAlertScan } = await import("@bsc/backend/lib/loans/recovery/notifications");
    await runLoanAlertScan({ force: true });
  } catch (error) {
    console.error("[loans] scheduled alert scan failed", error);
  }
}

if (!state.__bscLoanScanTimer && process.env.LOAN_ALERT_SCAN !== "off") {
  setTimeout(() => void scan(), FIRST_RUN_MS).unref?.();
  state.__bscLoanScanTimer = setInterval(() => void scan(), INTERVAL_MS);
  state.__bscLoanScanTimer.unref?.();
}

export {};
