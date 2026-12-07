// Status of a private-sample bill (quotation).
//   PROCESSING  the bill was issued
//   PENDING     the manager pressed "Start" (the tests of the bill have started)
//   COMPLETE    the manager marked the tests as finished
// No server-only imports: the Bill Status pop-up (browser) uses this file too.

export const QUOTATION_STATUSES = ["PROCESSING", "PENDING", "COMPLETE"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const STATUS_LABEL: Record<QuotationStatus, string> = {
  PROCESSING: "Processing",
  PENDING: "Pending",
  COMPLETE: "Complete",
};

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
  createdAt: string;
  createdBy: string | null;
  startedAt: string | null;
  startedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
};