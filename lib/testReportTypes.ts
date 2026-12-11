// Shared (browser + server) types and small helpers of the customer Test Report.
// No server-only imports, so the Test Report pop-up can use this file too.

export const TEST_REPORT_DEFAULTS = {
  subtitle: "Analysis of Wastewater",
  source: "Outlet of wastewater",
  collectedBy: "Senior Chemist (WR), Water Reclamation Section, National Water Supply and Drainage Board, Kurunegala",
  note: "Gazette Extraordinary Of The Democratic Socialist Republic Of Sri Lanka - 27.01.2022",
} as const;

export const RESULT_MAX = 40;
export const METHOD_MAX = 60;
export const TEXT_FIELD_MAX = 200;

export type TestReportStandard = { id: string; name: string };

// One parameter of the bill, as the pop-up shows it (unit and limits come from the price list)
export type TestReportParameter = {
  name: string;
  unit: string;
  limits: Record<string, string>; // standardId -> limit text
  result: string; // typed by the manager (empty = not typed yet)
  method: string; // typed by the manager
};

// A row of the printed table
export type TestReportRow = {
  name: string;
  unit: string;
  result: string;
  method: string;
  limits: Record<string, string>;
};

// Everything the PDF needs
export type TestReportPdfInput = {
  reportNo: string;
  issuedAt: Date; // the day the report was generated (cover page date)
  customerName: string;
  customerAddress: string;
  subtitle: string;
  source: string;
  collectedOn: string;
  collectedBy: string;
  note: string; // the line under the table that explains the tolerance limits
  showMethod: boolean;
  standards: TestReportStandard[]; // the tolerance columns that are printed (empty = no tolerance columns)
  rows: TestReportRow[];
};

// "2026-12-11" -> "2026/12/11"
export const slashDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.replace(/-/g, "/") : iso);

// 11/12/2026 in Sri Lanka time (cover page date)
export function coverDate(value: Date): string {
  const d = new Date(value.getTime() + 5.5 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

// "Analysis of Wastewater" for a waste-water bill, otherwise "Analysis of <category>"
export function defaultSubtitle(category: string | null | undefined): string {
  const c = (category ?? "").trim();
  if (!c || /waste/i.test(c)) return TEST_REPORT_DEFAULTS.subtitle;
  return `Analysis of ${c}`;
}