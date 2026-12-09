import { NextResponse, connection } from "next/server";
import { guard, unauthorized, fail } from "../../plant/_h";
import { loadMicrobeInputs } from "@/lib/microbeReportFormatStore";
import { buildMicrobeRecord } from "@/lib/microbeReport";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// GET /api/manager/reports/microorganism?year=2026&month=all   -> Microorganism record, 2026 workbook layout (one sheet per month with samples)
// GET /api/manager/reports/microorganism?year=2026&month=8     -> Microorganism record of August 2026
// Add &point=Aeration Tank 01 to print only one sample point (leave it out for every sample point).
// The columns / names / constants come from Manage Report Formats > Microorganism (the version in force for each month).
export async function GET(request: Request) {
  await connection(); // opt out of prerendering (same as the Daily Testing export)
  if (!(await guard(request))) return unauthorized();
  try {
    const q = new URL(request.url).searchParams;
    const year = Number(q.get("year"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail("Select a valid year");
    const monthRaw = q.get("month") ?? "all";
    const month = monthRaw === "all" ? null : Number(monthRaw);
    if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) return fail("Select a valid month");

    const point = q.get("point"); // null = every sample point
    const months = await loadMicrobeInputs(year, month, point);
    if (months.length === 0) {
      return fail(`No microorganism samples were found for ${month ? `${MONTH_NAMES[month - 1]} ` : ""}${year}.`, 404);
    }

    let buffer: Buffer;
    try {
      buffer = await buildMicrobeRecord(months);
    } catch (e: any) {
      // problems caused by the report format (for example every column is hidden) are shown to the manager as they are
      return fail(e?.message || "The report could not be built", 422);
    }

    const base = "Microorganism_record";
    const pointPart = point ? `_${point.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}` : "";
    const file = `${base}_${year}${month ? `_${String(month).padStart(2, "0")}` : ""}${pointPart}.xlsx`;
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    console.error("Microorganism report export error:", error);
    return fail(error?.message || "Failed to generate the microorganism report", 500);
  }
}