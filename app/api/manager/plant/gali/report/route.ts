import { NextResponse } from "next/server";
import { colomboDayRange, dayText, parseDayParam, parseMonthParam } from "@/lib/galiReport";
import { vacuumReportForMonth, vacuumReportForRange } from "@/lib/vacuumReportData";
import { prisma } from "@/lib/prisma";
import { guard, unauthorized, ok, fail } from "../../_h";

const MAX_DAYS = 366; // one year is plenty for a PDF

// Manager "Vacuum Check Report" (same layout the Plant Operator gets, but with filters).
//   ?month=YYYY-MM                  -> one calendar month
//   ?from=YYYY-MM-DD&to=YYYY-MM-DD  -> any date range (both days included)
//   &locationId=<id>                -> optional: only the checks of ONE location (leave out = all locations)
//   ?locations=1                    -> JSON list of every Gully location (for the Location dropdown)
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const q = new URL(request.url).searchParams;
  const locationId = q.get("locationId")?.trim() || null;

  if (q.get("locations")) {
    try {
      const rows = await prisma.galiLocation.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true, _count: { select: { checks: true } } },
      });
      return ok(rows.map((r) => ({ id: r.id, name: r.name, code: r.code, checks: r._count.checks })));
    } catch (e) {
      console.error(e);
      return fail("Failed to load locations", 500);
    }
  }

  try {
    let pdf: Uint8Array | null;
    let name: string;

    if (q.get("from") || q.get("to")) {
      const from = parseDayParam(q.get("from"));
      const to = parseDayParam(q.get("to"));
      if (!from || !to) return fail("Select a valid From and To date");
      const { start, end } = colomboDayRange(from, to);
      if (end <= start) return fail("The From date must be before the To date");
      if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_DAYS) return fail(`Select a period of at most ${MAX_DAYS} days`);
      pdf = await vacuumReportForRange(from, to, locationId);
      name = `Vacuum-Check-Report-${dayText(from)}_to_${dayText(to)}`;
    } else {
      const month = parseMonthParam(q.get("month"));
      if (!month) return fail("Select a valid month or date range");
      pdf = await vacuumReportForMonth(month, locationId);
      name = `Vacuum-Check-Report-${month.year}-${String(month.month).padStart(2, "0")}`;
    }

    if (!pdf) return fail("No Gully checks were recorded for the selected period / location.", 404);
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${name}${locationId ? "-location" : ""}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error(e);
    return fail("Failed to generate the report", 500);
  }
}