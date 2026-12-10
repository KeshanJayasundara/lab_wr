// Status of a private-sample bill (quotation).
//   PROCESSING  the bill was issued
//   PENDING     the manager entered the receipt number and pressed "Start" (the tests of the bill have started)
//   COMPLETE    the manager marked the tests as finished
// No server-only imports: the Bill Status pop-up (browser) uses this file too.

export const QUOTATION_STATUSES = ["PROCESSING", "PENDING", "COMPLETE"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const STATUS_LABEL: Record<QuotationStatus, string> = {
  PROCESSING: "Processing",
  PENDING: "Pending",
  COMPLETE: "Complete",
};

// Receipt number / code typed before a bill can be started (letters, digits and - / . _ space; max 40 chars).
export const RECEIPT_NO_MAX = 40;
export const RECEIPT_NO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\-\/._ ]*$/;

// Test cost of a bill = the prices of the selected tests only (no transport, SSCL or VAT).
// Bills made before the tests were saved have neither tests nor a subtotal: null (shown as "-"), never a false 0.00.
export function testCostOf(q: { lines: unknown; subtotal: number; transport: number }): number | null {
  if (Array.isArray(q.lines) && q.lines.length > 0) {
    const sum = (q.lines as { cost?: unknown }[]).reduce((a, l) => a + (Number.isFinite(Number(l?.cost)) ? Number(l.cost) : 0), 0);
    return Math.round(sum * 100) / 100;
  }
  if (q.subtotal > 0) return Math.round(Math.max(0, q.subtotal - q.transport) * 100) / 100;
  return null;
}

export const isQuotationStatus = (v: unknown): v is QuotationStatus => typeof v === "string" && (QUOTATION_STATUSES as readonly string[]).includes(v);

// Shape sent by /api/manager/private-quotations
export type QuotationRecord = {
  id: string;
  refNo: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  total: number;
  billDate: string | null;
  status: QuotationStatus;
  receiptNo: string | null;
  createdAt: string;
  createdBy: string | null;
  startedAt: string | null;
  startedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
};