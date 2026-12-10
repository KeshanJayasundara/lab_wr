import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { buildPrivateSampleReportPdf, type PrivateSampleReportRow } from "@/lib/privateSampleReport";
import { testCostOf } from "@/lib/quotationStatus";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const DB_HINT = "The database is not updated yet (the new receiptNo column is missing). Stop the server, run: npx prisma db push, then npx prisma generate, then npm run dev.";
// Prisma P2022 / P2021 = a column / table of the schema does not exist in the database yet
const isSchemaMismatch = (e: unknown) => ["P2022", "P2021"].includes((e as { code?: string })?.code ?? "");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;
const MAX_ROWS = 5000;
const MAX_DAYS = 1830; // 5 years

const parseDay = (s: string) => {
  if (!DATE.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
};

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD -> the "Private sample Report" PDF of the bills whose bill date is inside the period.
// Same header + footer as the Gali / Tank reports. One row per bill:
//   bill number, bill date, receipt number, checked parameters, test cost (tests only), total cost (everything).
export async function GET(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  const fromD = parseDay(from);
  const toD = parseDay(to);
  if (!fromD || !toD) return fail("Choose a valid From and To date", 400);
  if (fromD > toD) return fail("The From date must not be after the To date", 400);
  if (Math.round((toD.getTime() - fromD.getTime()) / 86_400_000) + 1 > MAX_DAYS) return fail("The period is too long (5 years at most)", 400);

  try {
    const bills = await prisma.privateQuotation.findMany({
      // only bills that were STARTED in "Bill Status" (Pending / Complete), not the ones still Processing
      where: { billDate: { gte: from, lte: to }, status: { in: ["PENDING", "COMPLETE"] } },
      orderBy: [{ billDate: "asc" }, { createdAt: "asc" }],
      take: MAX_ROWS,
    });
    if (bills.length === 0) return fail("There are no started bills in the selected period.", 404);

    const rows: PrivateSampleReportRow[] = bills.map((b) => {
      const names: string[] = [];
      if (Array.isArray(b.lines)) {
        for (const l of b.lines as unknown[]) {
          const name = typeof (l as { name?: unknown })?.name === "string" ? (l as { name: string }).name.trim() : "";
          if (name && !names.includes(name)) names.push(name);
        }
      }
      return {
        refNo: b.refNo,
        billDate: b.billDate ?? b.createdAt.toISOString().slice(0, 10),
        customerName: b.customerName,
        customerAddress: b.customerAddress,
        customerPhone: b.customerPhone,
        samples: b.samples,
        receiptNo: b.receiptNo,
        parameters: names,
        testCost: testCostOf(b), // the prices of the selected tests only: no transport, no SSCL, no VAT
        totalCost: round2(b.total), // everything together
      };
    });

    const pdf = buildPrivateSampleReportPdf({ from, to, rows, issuedAt: new Date() });
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Private-Sample-Report_${from}_to_${to}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("GET /api/manager/private-quotations/report/pdf failed:", (e as { code?: string })?.code, e);
    return fail(isSchemaMismatch(e) ? DB_HINT : "Failed to generate the report", 500);
  }
}