export interface IndianFinancialYear {
  startDate: string;
  endDate: string;
  label: string;
}

/**
 * Returns the Indian financial year (1 April–31 March) containing the
 * supplied date. Date-only values are compared as YYYY-MM-DD strings so
 * browser timezone conversion cannot shift a payment across the boundary.
 */
function datePartsInIndia(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day") };
}

export function dateOnlyInIndia(date: Date = new Date()): string {
  const indiaDate = datePartsInIndia(date);
  return `${indiaDate.year}-${String(indiaDate.month).padStart(2, "0")}-${String(indiaDate.day).padStart(2, "0")}`;
}

export function indianFinancialYearFor(date: Date = new Date()): IndianFinancialYear {
  const indiaDate = datePartsInIndia(date);
  const year = indiaDate.month >= 4 ? indiaDate.year : indiaDate.year - 1;
  const nextYear = year + 1;

  return {
    startDate: `${year}-04-01`,
    endDate: `${nextYear}-03-31`,
    label: `FY ${year}-${String(nextYear).slice(-2)}`,
  };
}

export function isDateInIndianFinancialYear(
  paymentDate: string | Date | null | undefined,
  financialYear: IndianFinancialYear = indianFinancialYearFor(),
): boolean {
  if (!paymentDate) return false;
  const dateOnly = paymentDate instanceof Date
    ? dateOnlyInIndia(paymentDate)
    : String(paymentDate).slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)
    && dateOnly >= financialYear.startDate
    && dateOnly <= financialYear.endDate;
}