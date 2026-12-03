import { NextResponse } from "next/server";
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

// POST: takes the next number of this year for real (called once, when the PDF is created).
// The increment happens inside the database, so two people can never get the same number.
export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  const year = colomboYear();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const row = await prisma.quotationCounter.upsert({
        where: { year },
        create: { year, lastNo: 1 },
        update: { lastNo: { increment: 1 } },
      });
      return NextResponse.json({ success: true, ref: formatQuotationRef(year, row.lastNo) });
    } catch (e) {
      // two requests tried to create the first row of the year at the same moment: just try again
      if ((e as { code?: string })?.code === "P2002" && attempt < 2) continue;
      return fail("Could not create the reference number", 500);
    }
  }
  return fail("Could not create the reference number", 500);
}