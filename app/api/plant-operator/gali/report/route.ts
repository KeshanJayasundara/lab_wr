import { NextResponse } from "next/server";
import { verifyPlantOperator } from "@/lib/plantOperatorAuth";
import { parseMonthParam } from "@/lib/galiReport";
import { vacuumReportForMonth } from "@/lib/vacuumReportData";

// GET /api/plant-operator/gali/report?month=YYYY-MM
// Returns the "Vacuum Check Report" PDF with every Gully check of the selected month.
export async function GET(request: Request) {
  const operator = await verifyPlantOperator(request);
  if (!operator) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const month = parseMonthParam(new URL(request.url).searchParams.get("month"));
  if (!month) {
    return NextResponse.json({ success: false, error: "Select a valid month" }, { status: 400 });
  }

  try {
    const pdf = await vacuumReportForMonth(month);
    if (!pdf) {
      return NextResponse.json({ success: false, error: "No Gully checks were recorded in the selected month." }, { status: 404 });
    }
    const fileName = `Vacuum-Check-Report-${month.year}-${String(month.month).padStart(2, "0")}.pdf`;
    return new NextResponse(pdf as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("VACCUM REPORT ERROR:", error);
    return NextResponse.json({ success: false, error: "Failed to generate the report" }, { status: 500 });
  }
}