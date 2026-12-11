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

// "Clicked by mistake? Go back" works for ONE HOUR after the status was changed (Start / Complete).
// After that the status is locked: nobody can step it back any more.
export const UNDO_WINDOW_MS = 60 * 60 * 1000;
export const UNDO_LOCKED_MESSAGE = "The status was changed more than 1 hour ago, so it can no longer be changed back.";

// When the CURRENT status was set (Pending = when it was started, Complete = when it was completed)
export function statusChangedAt(q: { status: string; startedAt: string | Date | null; completedAt: string | Date | null }): string | Date | null {
  return q.status === "COMPLETE" ? q.completedAt : q.status === "PENDING" ? q.startedAt : null;
}

// Milliseconds left to undo (0 = locked, also when the time is unknown)
export function undoMsLeft(changedAt: string | Date | null | undefined, now: number = Date.now()): number {
  if (!changedAt) return 0;
  const t = new Date(changedAt).getTime();
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, UNDO_WINDOW_MS - (now - t));
}

export const isQuotationStatus = (v: unknown): v is QuotationStatus => typeof v === "string" && (QUOTATION_STATUSES as readonly string[]).includes(v);

// What the customer sent on the public Track page (the photo itself is loaded separately, see /receipt/image)
export type CustomerReceipt = {
  receiptNo: string; // typed by the customer
  submittedAt: string;
  imageSize: number;
  // set when the manager sent it back; null = waiting for the manager to check it
  rejection: { reason: string; message: string; at: string; by: string | null; emailed: boolean } | null;
};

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
  receipt: CustomerReceipt | null; // the receipt the customer sent on the Track page (null = none yet)
};