import { NextResponse } from "next/server";
import type { Prisma, PrivateQuotation } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { isQuotationStatus, QUOTATION_STATUSES, RECEIPT_NO_MAX, RECEIPT_NO_PATTERN, type QuotationRecord } from "@/lib/quotationStatus";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const DB_HINT = "The database is not updated yet (the new receiptNo column is missing). Stop the server, run: npx prisma db push, then npx prisma generate, then npm run dev.";
// Prisma P2022 / P2021 = a column / table of the schema does not exist in the database yet
const isSchemaMismatch = (e: unknown) => ["P2022", "P2021"].includes((e as { code?: string })?.code ?? "");

const toRecord = (q: PrivateQuotation): QuotationRecord => ({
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
});

// GET ?q=<bill number or customer name>&status=PROCESSING|PENDING|COMPLETE
// q understands "2027/NW/WR/001", "2027-NW-WR-1" and a bare number like "001" (that number in any year).
// Returns the newest 50 matches + how many bills are in each status (for the tabs).
export async function GET(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  try {
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const status = url.searchParams.get("status") ?? "";

    const where: Prisma.PrivateQuotationWhereInput = {};
    if (isQuotationStatus(status)) where.status = status;

    if (q) {
      const full = /^(\d{4})[\s/\-]*NW[\s/\-]*WR[\s/\-]*(\d{1,6})$/i.exec(q);
      if (full) {
        where.year = Number(full[1]);
        where.seq = Number(full[2]);
      } else if (/^\d{1,6}$/.test(q)) {
        where.seq = Number(q);
      } else {
        where.OR = [
          { refNo: { contains: q.replace(/-/g, "/"), mode: "insensitive" } },
          { customerName: { contains: q, mode: "insensitive" } },
        ];
      }
    }

    const [rows, grouped] = await Promise.all([
      prisma.privateQuotation.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.privateQuotation.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

    const counts: Record<string, number> = { PROCESSING: 0, PENDING: 0, COMPLETE: 0 };
    for (const g of grouped) if (g.status in counts) counts[g.status] = g._count._all;

    return NextResponse.json({ success: true, data: rows.map(toRecord), counts });
  } catch (error) {
    console.error("GET /api/manager/private-quotations failed:", (error as { code?: string })?.code, error);
    return fail(isSchemaMismatch(error) ? DB_HINT : "Failed to load the bills", 500);
  }
}

// PATCH { id, action }
//   start     PROCESSING -> PENDING    (the tests of the bill start; { receiptNo } is REQUIRED and is saved on the bill)
//   complete  PENDING    -> COMPLETE   (the tests are finished)
//   undo      COMPLETE -> PENDING, PENDING -> PROCESSING   (a step back, for a wrong click; going back to Processing clears the receipt number)
// The status is changed only if it is still what the screen showed, so two people cannot overwrite each other.
export async function PATCH(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request", 400);
  }
  const id = typeof body?.id === "string" ? body.id : "";
  const action = typeof body?.action === "string" ? body.action : "";
  if (!id) return fail("Bill id is missing", 400);
  if (!["start", "complete", "undo"].includes(action)) return fail("Unknown action", 400);

  try {
    const current = await prisma.privateQuotation.findUnique({ where: { id } });
    if (!current) return fail("Bill not found", 404);

    let from: string;
    let data: Prisma.PrivateQuotationUpdateManyMutationInput;
    const now = new Date();

    if (action === "start") {
      if (current.status !== "PROCESSING") return fail(`This bill is already ${current.status.toLowerCase()}`, 409);
      const receiptNo = typeof body?.receiptNo === "string" ? body.receiptNo.trim().replace(/\s+/g, " ") : "";
      if (!receiptNo) return fail("Enter the receipt number to start this bill", 400);
      if (receiptNo.length > RECEIPT_NO_MAX) return fail(`The receipt number is too long (max ${RECEIPT_NO_MAX} characters)`, 400);
      if (!RECEIPT_NO_PATTERN.test(receiptNo)) return fail("The receipt number can have only letters, numbers and - / . _", 400);
      from = "PROCESSING";
      data = { status: "PENDING", receiptNo, startedAt: now, startedBy: user.name };
    } else if (action === "complete") {
      if (current.status === "PROCESSING") return fail("Press Start first, then mark the bill as complete", 409);
      if (current.status !== "PENDING") return fail("This bill is already complete", 409);
      from = "PENDING";
      data = { status: "COMPLETE", completedAt: now, completedBy: user.name };
    } else if (current.status === "COMPLETE") {
      from = "COMPLETE";
      data = { status: "PENDING", completedAt: null, completedBy: null };
    } else if (current.status === "PENDING") {
      from = "PENDING";
      data = { status: "PROCESSING", receiptNo: null, startedAt: null, startedBy: null };
    } else {
      return fail("There is nothing to undo", 409);
    }

    const changed = await prisma.privateQuotation.updateMany({ where: { id, status: from }, data });
    if (changed.count === 0) return fail("The status was changed by someone else. Please refresh.", 409);

    const fresh = await prisma.privateQuotation.findUnique({ where: { id } });
    return NextResponse.json({ success: true, data: fresh ? toRecord(fresh) : null });
  } catch (error) {
    console.error("PATCH /api/manager/private-quotations failed:", (error as { code?: string })?.code, error);
    return fail(isSchemaMismatch(error) ? DB_HINT : "Could not update the status", 500);
  }
}