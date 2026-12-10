import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { colomboYear, formatQuotationRef } from "@/lib/quotationRef";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

// GET: the number the NEXT quotation will get (only looks, does not use it up) - shown in the preview
export async function GET(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);
  try {
    const year = colomboYear();
    const row = await prisma.quotationCounter.findUnique({ where: { year } });
    return NextResponse.json({ success: true, ref: formatQuotationRef(year, (row?.lastNo ?? 0) + 1) });
  } catch {
    return fail("Could not read the reference number", 500);
  }
}

// POST: takes the next number of this year for real (called once, when the PDF is created) and saves the bill
// with the status PROCESSING, so the manager can follow it in "Bill Status".
// The increment happens inside the database, so two people can never get the same number.
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "");

export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const customerName = clean(body.customerName, 120);
  if (!customerName) return fail("The customer name is missing", 400);
  const customerPhone = clean(body.customerPhone, 40) || null;
  const customerEmail = clean(body.customerEmail, 254) || null;
  const customerAddress = clean(body.customerAddress, 400) || null;
  const totalNum = Number(body.total);
  const total = Number.isFinite(totalNum) && totalNum >= 0 ? Math.round(totalNum * 100) / 100 : 0;
  const money = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  };
  const samplesNum = Math.floor(Number(body.samples));
  const samples = Number.isFinite(samplesNum) && samplesNum >= 1 ? Math.min(samplesNum, 100000) : 1;
  const category = clean(body.category, 120) || null;
  const lines = (Array.isArray(body.lines) ? body.lines : [])
    .slice(0, 300)
    .map((l) => ({ name: clean((l as { name?: unknown })?.name, 120), cost: money((l as { cost?: unknown })?.cost) }))
    .filter((l) => l.name);
  const billDate = typeof body.billDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.billDate) ? body.billDate : null;

  const year = colomboYear();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const q = await prisma.$transaction(async (tx) => {
        const row = await tx.quotationCounter.upsert({
          where: { year },
          create: { year, lastNo: 1 },
          update: { lastNo: { increment: 1 } },
        });
        return tx.privateQuotation.create({
          data: {
            refNo: formatQuotationRef(year, row.lastNo),
            year,
            seq: row.lastNo,
            customerName,
            customerPhone,
            customerEmail,
            customerAddress,
            total,
            category,
            samples,
            subtotal: money(body.subtotal),
            transport: money(body.transport),
            sscl: money(body.sscl),
            vat: money(body.vat),
            lines: lines as Prisma.InputJsonValue,
            billDate,
            createdBy: user.name,
          },
        });
      });
      return NextResponse.json({ success: true, ref: q.refNo, quotation: { id: q.id, status: q.status } });
    } catch (e) {
      // two requests tried to create the first row of the year at the same moment: just try again
      if ((e as { code?: string })?.code === "P2002" && attempt < 2) continue;
      return fail("Could not create the reference number", 500);
    }
  }
  return fail("Could not create the reference number", 500);
}