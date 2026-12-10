import { prisma } from "@/lib/prisma";
import { colomboDayRange, colomboMonthRange, dayText, type DayKey, type MonthKey } from "@/lib/galiReport";
import { buildVacuumReportPdf, type VacuumReading } from "@/lib/vacuumReport";

// Loads Gully checks and builds the "Vacuum Check Report" PDF (same layout for Operator and Manager).
// Operator: a whole month.   Manager: a month OR any date range, for all locations or one location.
// Returns null when the period has no checks.
type Period = { month: MonthKey } | { from: DayKey; to: DayKey };

// Shared by every report: loads the checks of a period (optionally of ONE location) and builds the PDF.
async function buildReport(period: Period, locationId?: string | null): Promise<Uint8Array | null> {
  const { start, end } = "month" in period ? colomboMonthRange(period.month) : colomboDayRange(period.from, period.to);
  const checks = await prisma.galiCheck.findMany({
    where: { createdAt: { gte: start, lt: end }, ...(locationId ? { locationId } : {}) },
    orderBy: { createdAt: "asc" },
    select: {
      esValue: true,
      phValue: true,
      values: true,
      decision: true,
      checkedBy: true,
      createdAt: true,
      entryCode: true,
      vehicle: { select: { vehicleNumber: true } },
      location: { select: { name: true } },
    },
  });
  if (checks.length === 0) return null;

  const locationName = locationId ? (await prisma.galiLocation.findUnique({ where: { id: locationId }, select: { name: true } }))?.name ?? null : null;

  // Parameters in the order the Manager created them. A parameter added later is simply one more column.
  const parameters = await prisma.galiParameter.findMany({ orderBy: { createdAt: "asc" }, select: { name: true } });

  return buildVacuumReportPdf({
    ...("month" in period ? { month: period.month } : { period: { from: dayText(period.from), to: dayText(period.to) } }),
    locationName,
    parameterOrder: parameters.map((p) => p.name),
    issuedAt: new Date(), // Date of issue = the day the report is generated
    rows: checks.map((c) => {
      // New checks carry every parameter; very old checks only have ES / PH
      const saved = Array.isArray(c.values) ? (c.values as unknown as VacuumReading[]) : [];
      const readings: VacuumReading[] =
        saved.length > 0
          ? saved
          : [
              { name: "ES", value: c.esValue },
              { name: "PH", value: c.phValue },
            ];
      return {
        createdAt: c.createdAt,
        vehicleNumber: c.vehicle.vehicleNumber,
        location: c.location?.name ?? null,
        entryCode: c.entryCode,
        readings,
        decision: c.decision,
        checkedBy: c.checkedBy,
      };
    }),
  });
}

// Whole calendar month, all locations: exactly what the Plant Operator downloads (unchanged).
export async function vacuumReportForMonth(month: MonthKey, locationId?: string | null) {
  return buildReport({ month }, locationId);
}

// Manager: any date range (a few days, a month, a year...), all locations or ONE location.
export async function vacuumReportForRange(from: DayKey, to: DayKey, locationId?: string | null) {
  return buildReport({ from, to }, locationId);
}