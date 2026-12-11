import { NextResponse, connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { isQuotationStatus } from "@/lib/quotationStatus";
import { QUOTATION_REF_PATTERN, colomboYear, formatQuotationRef } from "@/lib/quotationRef";

// PUBLIC endpoint (no login): lets a customer follow their private-sample bill with the reference number
// printed as "Our ref:" on the quotation.
// It returns ONLY the status and the dates (and whether a receipt was sent). Never the name, phone, e-mail, amounts, staff names or the receipt itself.

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

// Very small per-IP limiter (best effort: each server instance keeps its own counter).
// Stops somebody from scanning 2026/NW/WR/001, 002, 003 ... in a loop.
const WINDOW_MS = 60_000;
const MAX_HITS = 30; // the popup refreshes every 20 s, so a normal visitor uses ~3 per minute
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

export async function GET(request: Request) {
  await connection(); // always run per request (never prerendered / cached)
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(ip)) return json({ success: false, error: "Too many requests. Please wait a minute and try again." }, 429);

  // Accepts the full reference or just the number:
  //   "2026/NW/WR/006"  /  "2026 / nw / wr / 6"  /  "006"  /  "6"
  // A bare number means "this year's bill" (the year in Sri Lanka right now).
  const raw = (new URL(request.url).searchParams.get("ref") ?? "").replace(/\s+/g, "").toUpperCase();
  const bare = /^\d{1,6}$/.test(raw);
  const ref = bare
    ? formatQuotationRef(colomboYear(), Number(raw))
    : raw.replace(/\/(\d{1,2})$/, (_, n: string) => `/${n.padStart(3, "0")}`);
  if (bare ? Number(raw) < 1 : !QUOTATION_REF_PATTERN.test(ref)) {
    return json({ success: false, error: "Please enter your reference number, e.g. 006 or 2026/NW/WR/006 (it is printed next to \"Our ref\" on your quotation)." }, 400);
  }

  try {
    const q = await prisma.privateQuotation.findUnique({
      where: { refNo: ref },
      select: { refNo: true, status: true, billDate: true, createdAt: true, startedAt: true, completedAt: true, updatedAt: true, receiptUpload: { select: { submittedAt: true, rejectedAt: true, rejectMessage: true } } },
    });
    if (!q) {
      return json({ success: false, error: bare ? `We could not find a report numbered ${raw} for this year. If your quotation is from an earlier year, please enter the full reference, e.g. 2025/NW/WR/${raw.padStart(3, "0")}.` : "We could not find a report with that reference number. Please check it and try again." }, 404);
    }
    return json({
      success: true,
      data: {
        refNo: q.refNo,
        status: isQuotationStatus(q.status) ? q.status : "PROCESSING",
        billDate: q.billDate,
        issuedAt: q.createdAt.toISOString(),
        startedAt: q.startedAt ? q.startedAt.toISOString() : null,
        completedAt: q.completedAt ? q.completedAt.toISOString() : null,
        updatedAt: q.updatedAt.toISOString(),
        receiptSubmittedAt: q.receiptUpload ? q.receiptUpload.submittedAt.toISOString() : null, // only "was a receipt sent", never the number or the photo
        // the manager sent the receipt back: the customer sees why and sends a new one
        receiptRejection: q.receiptUpload?.rejectedAt ? { message: q.receiptUpload.rejectMessage ?? "", at: q.receiptUpload.rejectedAt.toISOString() } : null,
      },
    });
  } catch (e) {
    console.error("PUBLIC TRACK ERROR:", e);
    return json({ success: false, error: "The service is busy right now. Please try again in a moment." }, 500);
  }
}