/**
 * Work Experience Calculator
 * Calculates precise years, months, and days between two dates
 * Uses calendar-based calculation accounting for different month lengths and leap years
 */

/**
 * Calculates work experience from joining date to current date (or specified end date)
 * Returns object with years, months, days and formatted string
 */
export interface WorkExperienceResult {
  years: number;
  months: number;
  days: number;
  formatted: string;
  shortFormatted: string;
}

/**
 * Calculate precise work experience between two dates
 * @param joiningDate - Employee's date of joining
 * @param endDate - End date for calculation (defaults to current date)
 * @returns WorkExperienceResult with years, months, days and formatted strings
 */
export function calculateWorkExperience(
  joiningDate: Date | string | null | undefined,
  endDate: Date = new Date()
): WorkExperienceResult {
  if (!joiningDate) {
    return { years: 0, months: 0, days: 0, formatted: "0 Years, 0 Months, 0 Days", shortFormatted: "0Y 0M 0D" };
  }

  const start = typeof joiningDate === "string" ? new Date(joiningDate) : joiningDate;
  const end = endDate instanceof Date ? endDate : new Date(endDate);

  // Validate dates
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { years: 0, months: 0, days: 0, formatted: "0 Years, 0 Months, 0 Days", shortFormatted: "0Y 0M 0D" };
  }

  // If joining date is in the future, return zero
  if (start > end) {
    return { years: 0, months: 0, days: 0, formatted: "0 Years, 0 Months, 0 Days", shortFormatted: "0Y 0M 0D" };
  }

  // Calculate years
  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  // Adjust for negative days
  if (days < 0) {
    // Get the last day of the previous month
    const lastMonth = new Date(end.getFullYear(), end.getMonth(), 0);
    days += lastMonth.getDate();
    months--;
  }

  // Adjust for negative months
  if (months < 0) {
    months += 12;
    years--;
  }

  const formatted = `${years} Year${years !== 1 ? "s" : ""}, ${months} Month${months !== 1 ? "s" : ""}, ${days} Day${days !== 1 ? "s" : ""}`;
  const shortFormatted = `${years}Y ${months}M ${days}D`;

  return { years, months, days, formatted, shortFormatted };
}

/**
 * Calculate work experience from joining date to today (alias for calculateWorkExperience)
 */
export function getWorkExperience(joiningDate: Date | string | null | undefined): WorkExperienceResult {
  return calculateWorkExperience(joiningDate);
}

/**
 * Format work experience for display in different contexts
 */
export function formatWorkExperience(
  joiningDate: Date | string | null | undefined,
  format: "full" | "short" | "compact" = "full"
): string {
  const result = calculateWorkExperience(joiningDate);
  
  switch (format) {
    case "short":
      return result.shortFormatted;
    case "compact":
      const parts = [];
      if (result.years > 0) parts.push(`${result.years}y`);
      if (result.months > 0) parts.push(`${result.months}m`);
      if (result.days > 0 || parts.length === 0) parts.push(`${result.days}d`);
      return parts.join(" ");
    case "full":
    default:
      return result.formatted;
  }
}

/**
 * Get work experience display for employee directory/profile
 * Returns object with label and value for consistent display
 */
export function getWorkExperienceDisplay(joiningDate: Date | string | null | undefined) {
  const result = calculateWorkExperience(joiningDate);
  return {
    label: "Work Experience",
    value: result.formatted,
    shortValue: result.shortFormatted,
    years: result.years,
    months: result.months,
    days: result.days,
  };
}

/**
 * Check if an employee has a work anniversary today
 * @param joiningDate - Employee's date of joining
 * @returns true if today is the work anniversary
 */
export function isWorkAnniversaryToday(joiningDate: Date | string | null | undefined): boolean {
  if (!joiningDate) return false;
  const start = typeof joiningDate === "string" ? new Date(joiningDate) : joiningDate;
  const today = new Date();
  return start.getMonth() === today.getMonth() && start.getDate() === today.getDate();
}

/**
 * Calculate years of service (for quick checks)
 */
export function getYearsOfService(joiningDate: Date | string | null | undefined): number {
  const result = calculateWorkExperience(joiningDate);
  return result.years;
}