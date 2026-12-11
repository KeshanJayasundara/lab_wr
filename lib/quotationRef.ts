// Reference number printed as "Our ref:" on the private-sample quotation.
//   2027 / NW / WR / 001
//   year   NW/WR are fixed   running number of the quotations of that year (starts at 001 every new year)
// No server-only imports, so the wizard (browser) can use it too.

// The year in Sri Lanka right now (so the number changes exactly at local midnight on 1 January)
export const colomboYear = (now: Date = new Date()): number =>
  Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric" }).format(now));

export const formatQuotationRef = (year: number, no: number): string => `${year}/NW/WR/${String(no).padStart(3, "0")}`;

// For checking a ref sent from the browser
export const QUOTATION_REF_PATTERN = /^\d{4}\/NW\/WR\/\d{3,}$/;

// Turns what a customer typed ("6", "006", "2026 / nw / wr / 6", "2026/NW/WR/006") into the full reference, or null.
// A bare number means "this year's bill".
export function normalizeQuotationRef(input: string): string | null {
  const raw = input.replace(/\s+/g, "").toUpperCase();
  if (/^\d{1,6}$/.test(raw)) return Number(raw) < 1 ? null : formatQuotationRef(colomboYear(), Number(raw));
  const ref = raw.replace(/\/(\d{1,2})$/, (_, n: string) => `/${n.padStart(3, "0")}`);
  return QUOTATION_REF_PATTERN.test(ref) ? ref : null;
}