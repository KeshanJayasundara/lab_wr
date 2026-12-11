import { NextResponse, connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeQuotationRef } from "@/lib/quotationRef";
import { RECEIPT_NO_MAX, RECEIPT_NO_PATTERN } from "@/lib/quotationStatus";
import { RECEIPT_PHOTO_MAX_BYTES, detectImageType } from "@/lib/receiptUpload";

// PUBLIC endpoint (no login): a customer follows their private-sample bill on the Track page and, after paying,
// sends the RECEIPT NUMBER and a PHOTO OF THE RECEIPT. The manager checks them later (Bill Status) and starts the bill.
//   POST multipart/form-data: ref, receiptNo, photo
// It only accepts a bill that is still PROCESSING (not started yet) and answers with nothing but "submitted".

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const fail = (error: string, status: number) => json({ success: false, error }, status);

// small per-IP limiter (best effort: each server instance keeps its own counter)
const WINDOW_MS = 10 * 60_000;
const MAX_HITS = 10;
const hits = new Map<string, { n: number; reset: number }>();
function limited(ip: string) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + WINDOW_MS });
    return false;
  }
  h.n += 1;
  return h.n > MAX_HITS;
}

export async function POST(request: Request) {
  await connection();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(ip)) return fail("Too many attempts. Please wait a few minutes and try again.", 429);

  // refuse very large bodies before reading them
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > RECEIPT_PHOTO_MAX_BYTES + 200_000) return fail("The photo is too large. Please choose a smaller photo (up to 3 MB).", 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("We could not read your submission. Please try again.", 400);
  }

  const ref = normalizeQuotationRef(String(form.get("ref") ?? ""));
  if (!ref) return fail("The reference number is not valid.", 400);

  const receiptNo = String(form.get("receiptNo") ?? "").trim().replace(/\s+/g, " ");
  if (!receiptNo) return fail("Please enter the receipt number.", 400);
  if (receiptNo.length > RECEIPT_NO_MAX) return fail(`The receipt number is too long (max ${RECEIPT_NO_MAX} characters).`, 400);
  if (!RECEIPT_NO_PATTERN.test(receiptNo)) return fail("The receipt number can have only letters, numbers and - / . _", 400);

  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return fail("Please add a photo of your receipt.", 400);
  if (photo.size > RECEIPT_PHOTO_MAX_BYTES) return fail("The photo is too large. Please choose a smaller photo (up to 3 MB).", 413);
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const mime = detectImageType(bytes);
  if (!mime) return fail("The photo must be a JPG, PNG or WEBP image.", 400);

  try {
    const q = await prisma.privateQuotation.findUnique({ where: { refNo: ref }, select: { id: true, status: true } });
    if (!q) return fail("We could not find a report with that reference number.", 404);
    if (q.status !== "PROCESSING") return fail("This report has already been started, so no receipt is needed.", 409);

    const data = { receiptNo, imageMime: mime, imageSize: bytes.length, imageData: Buffer.from(bytes) };
    const saved = await prisma.privateReceiptUpload.upsert({
      where: { quotationId: q.id },
      create: { quotationId: q.id, ...data },
      update: { ...data, submittedAt: new Date(), rejectReason: null, rejectMessage: null, rejectedAt: null, rejectedBy: null, notifiedAt: null }, // a new receipt clears "sent back"
      select: { submittedAt: true },
    });
    return json({ success: true, data: { receiptSubmittedAt: saved.submittedAt.toISOString() } });
  } catch (e) {
    console.error("PUBLIC RECEIPT UPLOAD ERROR:", (e as { code?: string })?.code, e);
    return fail("The service is busy right now. Please try again in a moment.", 500);
  }
}