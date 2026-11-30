export type WorkExperience = {
  years: number;
  months: number;
  days: number;
  formatted: string;
};

/**
 * Calculates exact calendar-based work experience from joining date to current date.
 * Accounts for leap years and exact month lengths without 365-day approximations.
 * Format: "X Years, Y Months, Z Days"
 */
export function calculateExactExperience(
  joiningDate: Date | string | null | undefined,
  asOfDate: Date = new Date()
): WorkExperience {
  if (!joiningDate) {
    return { years: 0, months: 0, days: 0, formatted: "—" };
  }

  const start = new Date(joiningDate);
  const end = new Date(asOfDate);

  if (isNaN(start.getTime()) || start > end) {
    return { years: 0, months: 0, days: 0, formatted: "0 Years, 0 Months, 0 Days" };
  }

  const startYear = start.getFullYear();
  const startMonth = start.getMonth();
  const startDay = start.getDate();

  const endYear = end.getFullYear();
  const endMonth = end.getMonth();
  const endDay = end.getDate();

  let years = endYear - startYear;
  let months = endMonth - startMonth;
  let days = endDay - startDay;

  if (days < 0) {
    // Borrow days from the previous month of end date
    const prevMonthLastDay = new Date(endYear, endMonth, 0).getDate();
    days += prevMonthLastDay;
    months -= 1;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const formatted = `${years} Year${years === 1 ? "" : "s"}, ${months} Month${months === 1 ? "" : "s"}, ${days} Day${days === 1 ? "" : "s"}`;

  return { years, months, days, formatted };
}
