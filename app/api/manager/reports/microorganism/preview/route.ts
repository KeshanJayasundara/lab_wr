import { connection } from "next/server";
import { guard, unauthorized, fail, ok } from "../../../plant/_h";
import { loadMicrobeFilterOptions, loadMicrobeInputs } from "@/lib/microbeReportFormatStore";
import { previewMonth } from "@/lib/microbeReport";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// GET .../microorganism/preview?options=1                                  -> years / months with samples + sample points (for the filters)
// GET .../microorganism/preview?year=2026&month=8&point=Aeration Tank 01   -> the report as data, one row per day (month=all -> whole year, point omitted -> every sample point)
// The numbers are exactly the ones of the Excel download (same builder, same report format version per month).
export async function GET(request: Request) {
  await connection();
  if (!(await guard(request))) return unauthorized();
  try {
    const q = new URL(request.url).searchParams;
    if (q.get("options")) return ok(await loadMicrobeFilterOptions());

    const year = Number(q.get("year"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return fail("Select a valid year");
    const monthRaw = q.get("month") ?? "all";
    const month = monthRaw === "all" ? null : Number(monthRaw);
    if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) return fail("Select a valid month");
    const point = q.get("point"); // null = every sample point

    const inputs = await loadMicrobeInputs(year, month, point);
    if (inputs.length === 0) {
      return fail(`No microorganism samples were found for ${month ? `${MONTH_NAMES[month - 1]} ` : ""}${year}${point !== null ? ` (${point || "no sample point"})` : ""}.`, 404);
    }
    try {
      const months = inputs.map(previewMonth);
      return ok({ months, sampleDays: new Set(months.flatMap((m) => m.tanks.flatMap((t) => t.days.filter((d) => d.counts).map((d) => d.date)))).size });
    } catch (e: any) {
      return fail(e?.message || "The report could not be built", 422); // e.g. every column hidden in the report format
    }
  } catch (error: any) {
    console.error("Microorganism report preview error:", error);
    return fail(error?.message || "Failed to load the microorganism report", 500);
  }
}