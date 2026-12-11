// Number of the customer Test Report (private samples), printed as "Report No" on the cover page and as
// "Laboratory Sample No" inside the report:
//   2026 / NW / KWR / P / 001
//   year   fixed letters   running number of the reports of that year (starts again at 001 every new year)
// No server-only imports, so the browser (preview) can use it too.
import { colomboYear } from "./quotationRef";

export const currentReportYear = (now: Date = new Date()): number => colomboYear(now);

export const formatTestReportNo = (year: number, no: number): string => `${year}/NW/KWR/P/${String(no).padStart(3, "0")}`;