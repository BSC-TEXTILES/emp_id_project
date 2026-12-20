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

/**
 * Email outbox worker: delivers queued mail and retries failures with
 * back-off. Rows are claimed atomically, so several server instances can run
 * it at once without sending a message twice. EMAIL_WORKER=off disables it.
 */
const EMAIL_INTERVAL_MS = Number(process.env.EMAIL_WORKER_INTERVAL_MS ?? 30_000);
const mailState = globalThis as typeof globalThis & { __bscEmailTimer?: ReturnType<typeof setInterval>; __bscEmailBusy?: boolean };

async function deliverEmail() {
  if (mailState.__bscEmailBusy) return;
  mailState.__bscEmailBusy = true;
  try {
    const { emailService } = await import("@bsc/backend/lib/email/email-service");
    await emailService.processDue();
  } catch (error) {
    console.error("[email] outbox worker failed", error);
  } finally {
    mailState.__bscEmailBusy = false;
  }
}

if (!mailState.__bscEmailTimer && process.env.EMAIL_WORKER !== "off") {
  mailState.__bscEmailTimer = setInterval(() => void deliverEmail(), EMAIL_INTERVAL_MS);
  mailState.__bscEmailTimer.unref?.();
}

/**
 * Attendance: after the configured check-in deadline, raises one "missed
 * check-in" alert per store and day (idempotent). ATTENDANCE_SWEEP=off disables it.
 */
const ATT_INTERVAL_MS = 10 * 60 * 1000;
const attState = globalThis as typeof globalThis & { __bscAttendanceTimer?: ReturnType<typeof setInterval> };

async function attendanceSweep() {
  try {
    const { runMissedCheckInSweep } = await import("@bsc/backend/lib/attendance/service");
    await runMissedCheckInSweep({ force: true });
  } catch (error) {
    console.error("[attendance] scheduled missed check-in sweep failed", error);
  }
}

if (!attState.__bscAttendanceTimer && process.env.ATTENDANCE_SWEEP !== "off") {
  attState.__bscAttendanceTimer = setInterval(() => void attendanceSweep(), ATT_INTERVAL_MS);
  attState.__bscAttendanceTimer.unref?.();
}

export {};
