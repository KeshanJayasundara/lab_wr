import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseMonthParam } from "@/lib/galiReport";
import { ensureShifts } from "@/lib/plantConfig";
import { buildTankReportPdf } from "@/lib/tankReport";
import { guard, unauthorized, fail } from "../../_h";

// GET ?month=YYYY-MM[&tankId=] -> the monthly Tank Operator report as a PDF (same layout as the Gali report)
// Every tank gets its own tables: "every shift" parameters (rows = day + shift) and "once a day" parameters (rows = day),
// an In and an Out column for In & Out parameters, values outside the range in red, and Minimum / Average / Maximum rows.
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const sp = new URL(request.url).searchParams;
  const month = parseMonthParam(sp.get("month"));
  if (!month) return fail("Select a valid month");
  const tankId = sp.get("tankId");
  try {
    const mm = `${month.year}-${String(month.month).padStart(2, "0")}`;
    const [shifts, tanks, facility] = await Promise.all([
      ensureShifts(),
      prisma.plantTank.findMany({
        where: tankId ? { id: tankId } : {},
        orderBy: { name: "asc" },
        include: {
          parameters: { orderBy: { createdAt: "asc" } },
          readings: { where: { date: { startsWith: mm } }, orderBy: [{ date: "asc" }, { shiftNo: "asc" }] },
        },
      }),
      prisma.facilityProfile.findUnique({ where: { id: "singleton" } }).catch(() => null),
    ]);
    const withData = tanks.filter((t) => t.readings.length > 0);
    if (withData.length === 0) return fail("No tank readings were recorded in the selected month.", 404);

    const facilityLines = [facility?.departmentName, facility?.region].filter((v): v is string => !!v && v.trim() !== "");
    const pdf = buildTankReportPdf({
      month,
      facilityLines,
      shiftLabels: Object.fromEntries(shifts.map((s) => [s.shiftNo, s.label])),
      tanks: withData.map((t) => ({
        name: t.name,
        parameters: t.parameters.map((p) => ({ id: p.id, name: p.name, unit: p.unit, min: p.min, max: p.max, checkMode: p.checkMode, frequency: p.frequency })),
        readings: t.readings.map((r) => ({
          date: r.date,
          shiftNo: r.shiftNo,
          values: (r.values ?? {}) as Record<string, number>,
          valuesOut: (r.valuesOut ?? null) as Record<string, number> | null,
          recordedBy: r.recordedBy,
        })),
      })),
    });
    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Tank-Report-${mm}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) { console.error(e); return fail("Failed to generate the report", 500); }
}