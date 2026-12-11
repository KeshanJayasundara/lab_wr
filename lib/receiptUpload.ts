// Receipt photo that a customer uploads on the public "Track Report" page (private-sample bills).
// No server-only imports, so the browser can use the limits too.

export const RECEIPT_PHOTO_MAX_BYTES = 3 * 1024 * 1024; // 3 MB (the host accepts about 4.5 MB per request)
export type ReceiptImageType = "image/jpeg" | "image/png" | "image/webp";

// Decides the real type from the first bytes of the file (never trust the name / type the browser sends)
export function detectImageType(b: Uint8Array): ReceiptImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

// Why a manager sends a customer's receipt back (Bill Status > Customer's receipt)
export const RECEIPT_REJECT_REASONS = [
  { key: "UNCLEAR_IMAGE", label: "Not clear image, resend", message: "The photo of your receipt is not clear. Please send a clear photo of the whole receipt." },
  { key: "NOT_MATCH", label: "Not match, recheck", message: "The receipt number you entered does not match the receipt in the photo. Please check it and send the receipt again." },
  { key: "OTHER", label: "Others", message: "" },
] as const;
export type ReceiptRejectReason = (typeof RECEIPT_REJECT_REASONS)[number]["key"];
export const isRejectReason = (v: unknown): v is ReceiptRejectReason => RECEIPT_REJECT_REASONS.some((r) => r.key === v);
export const REJECT_MESSAGE_MAX = 300;