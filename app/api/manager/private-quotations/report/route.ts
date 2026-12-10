import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { isQuotationStatus, QUOTATION_STATUSES, testCostOf } from "@/lib/quotationStatus";
import type { BillReport, ReportBill } from "@/lib/quotationReport";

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

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD : the bills whose bill date is inside the period, with the numbers the report shows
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
  const days = Math.round((toD.getTime() - fromD.getTime()) / 86_400_000) + 1;
  if (days > MAX_DAYS) return fail("The period is too long (5 years at most)", 400);

  try {
    const rows = await prisma.privateQuotation.findMany({
      // only bills that were STARTED in "Bill Status" (Pending / Complete), not the ones still Processing
      where: { billDate: { gte: from, lte: to }, status: { in: ["PENDING", "COMPLETE"] } },
      orderBy: [{ billDate: "asc" }, { createdAt: "asc" }],
      take: MAX_ROWS + 1,
    });
    const truncated = rows.length > MAX_ROWS;
    if (truncated) rows.pop();

    const bills: ReportBill[] = rows.map((r) => ({
      id: r.id,
      refNo: r.refNo,
      billDate: r.billDate ?? r.createdAt.toISOString().slice(0, 10),
      customerName: r.customerName,
      customerAddress: r.customerAddress,
      customerPhone: r.customerPhone,
      customerEmail: r.customerEmail,
      receiptNo: r.receiptNo,
      parameters: Array.isArray(r.lines)
        ? Array.from(new Set((r.lines as unknown[]).map((l) => (typeof (l as { name?: unknown })?.name === "string" ? (l as { name: string }).name.trim() : "")).filter(Boolean)))
        : [],
      category: r.category,
      samples: r.samples,
      tests: Array.isArray(r.lines) ? r.lines.length : 0,
      testsAmount: round2(Math.max(0, r.subtotal - r.transport)),
      testCost: testCostOf(r),
      transport: r.transport,
      sscl: r.sscl,
      vat: r.vat,
      total: r.total,
      status: isQuotationStatus(r.status) ? r.status : "PROCESSING",
    }));

    const sum = (f: (b: ReportBill) => number) => round2(bills.reduce((a, b) => a + f(b), 0));
    const total = sum((b) => b.total);

    // chart: one bar per day (up to 62 days), otherwise one bar per month
    const unit: "day" | "month" = days <= 62 ? "day" : "month";
    const periodMap = new Map<string, { count: number; total: number }>();
    if (unit === "day") {
      for (let t = fromD.getTime(); t <= toD.getTime(); t += 86_400_000) periodMap.set(new Date(t).toISOString().slice(0, 10), { count: 0, total: 0 });
    } else {
      const cur = new Date(Date.UTC(fromD.getUTCFullYear(), fromD.getUTCMonth(), 1));
      while (cur <= toD) {
        periodMap.set(cur.toISOString().slice(0, 7), { count: 0, total: 0 });
        cur.setUTCMonth(cur.getUTCMonth() + 1);
      }
    }
    for (const b of bills) {
      const p = periodMap.get(unit === "day" ? b.billDate : b.billDate.slice(0, 7));
      if (p) {
        p.count += 1;
        p.total += b.total;
      }
    }

    // customers, categories, tests
    const customers = new Map<string, { name: string; bills: number; total: number }>();
    const categories = new Map<string, { name: string; bills: number; total: number }>();
    for (const b of bills) {
      const ck = b.customerName.trim().toLowerCase();
      const c = customers.get(ck) ?? { name: b.customerName, bills: 0, total: 0 };
      c.bills += 1;
      c.total += b.total;
      customers.set(ck, c);

      const catName = b.category || "Not recorded";
      const g = categories.get(catName) ?? { name: catName, bills: 0, total: 0 };
      g.bills += 1;
      g.total += b.total;
      categories.set(catName, g);
    }
    const tests = new Map<string, { name: string; bills: number; samples: number; amount: number }>();
    for (const r of rows) {
      if (!Array.isArray(r.lines)) continue;
      for (const l of r.lines as unknown[]) {
        const name = typeof (l as { name?: unknown })?.name === "string" ? ((l as { name: string }).name) : "";
        if (!name) continue;
        const cost = Number((l as { cost?: unknown }).cost);
        const t = tests.get(name) ?? { name, bills: 0, samples: 0, amount: 0 };
        t.bills += 1;
        t.samples += r.samples;
        t.amount += Number.isFinite(cost) ? cost : 0;
        tests.set(name, t);
      }
    }

    const report: BillReport = {
      from,
      to,
      unit,
      truncated,
      summary: {
        bills: bills.length,
        customers: customers.size,
        samples: bills.reduce((a, b) => a + b.samples, 0),
        total,
        tests: sum((b) => b.testsAmount),
        transport: sum((b) => b.transport),
        sscl: sum((b) => b.sscl),
        vat: sum((b) => b.vat),
        average: bills.length ? round2(total / bills.length) : 0,
      },
      byStatus: QUOTATION_STATUSES.map((s) => {
        const list = bills.filter((b) => b.status === s);
        return { status: s, count: list.length, total: round2(list.reduce((a, b) => a + b.total, 0)) };
      }),
      periods: Array.from(periodMap, ([key, v]) => ({ key, count: v.count, total: round2(v.total) })),
      topTests: Array.from(tests.values())
        .map((t) => ({ ...t, amount: round2(t.amount) }))
        .sort((a, b) => b.bills - a.bills || b.amount - a.amount)
        .slice(0, 8),
      topCustomers: Array.from(customers.values())
        .map((c) => ({ ...c, total: round2(c.total) }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 5),
      byCategory: Array.from(categories.values())
        .map((c) => ({ ...c, total: round2(c.total) }))
        .sort((a, b) => b.total - a.total),
      bills,
    };
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    console.error("GET /api/manager/private-quotations/report failed:", (error as { code?: string })?.code, error);
    return fail(isSchemaMismatch(error) ? DB_HINT : "Failed to build the report", 500);
  }
}