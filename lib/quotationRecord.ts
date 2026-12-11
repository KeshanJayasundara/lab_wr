import type { PrivateQuotation } from "@prisma/client";
import { isQuotationStatus, type QuotationRecord } from "@/lib/quotationStatus";

// The receipt the customer sent (number + state), WITHOUT the photo bytes (the photo has its own route)
export const RECEIPT_META_SELECT = {
  receiptNo: true,
  imageSize: true,
  submittedAt: true,
  rejectReason: true,
  rejectMessage: true,
  rejectedAt: true,
  rejectedBy: true,
  notifiedAt: true,
} as const;
export const RECEIPT_INCLUDE = { receiptUpload: { select: RECEIPT_META_SELECT } } as const;

type ReceiptMeta = {
  receiptNo: string;
  imageSize: number;
  submittedAt: Date;
  rejectReason: string | null;
  rejectMessage: string | null;
  rejectedAt: Date | null;
  rejectedBy: string | null;
  notifiedAt: Date | null;
};
export type QuotationWithReceipt = PrivateQuotation & { receiptUpload?: ReceiptMeta | null };

export const toRecord = (q: QuotationWithReceipt): QuotationRecord => {
  const r = q.receiptUpload ?? null;
  return {
    id: q.id,
    refNo: q.refNo,
    customerName: q.customerName,
    customerPhone: q.customerPhone,
    customerEmail: q.customerEmail,
    total: q.total,
    billDate: q.billDate,
    status: isQuotationStatus(q.status) ? q.status : "PROCESSING",
    receiptNo: q.receiptNo,
    createdAt: q.createdAt.toISOString(),
    createdBy: q.createdBy,
    startedAt: q.startedAt ? q.startedAt.toISOString() : null,
    startedBy: q.startedBy,
    completedAt: q.completedAt ? q.completedAt.toISOString() : null,
    completedBy: q.completedBy,
    receipt: r
      ? {
          receiptNo: r.receiptNo,
          submittedAt: r.submittedAt.toISOString(),
          imageSize: r.imageSize,
          rejection: r.rejectedAt
            ? { reason: r.rejectReason ?? "OTHER", message: r.rejectMessage ?? "", at: r.rejectedAt.toISOString(), by: r.rejectedBy, emailed: !!r.notifiedAt }
            : null,
        }
      : null,
  };
};