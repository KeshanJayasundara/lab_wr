import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPlantOperator } from "@/lib/plantOperatorAuth";
import { cleanLocationName, entryCodeOf, locationCode, locationKey, LOCATION_MAX_LENGTH } from "@/lib/galiLocation";

// GET /api/plant-operator/gali/locations?q=text
// Used by the Daily Gully Check form while the operator types a location:
//   - match:       the exact location if it already exists (code + the entry code of the NEXT visit), else null
//   - candidate:   the code a NEW location would get
//   - suggestions: up to 6 existing locations that contain the text
export async function GET(request: Request) {
  const operator = await verifyPlantOperator(request);
  if (!operator) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  const q = cleanLocationName(new URL(request.url).searchParams.get("q") ?? "").slice(0, LOCATION_MAX_LENGTH);
  try {
    if (!q) {
      // nothing typed yet: show the locations used most recently
      const recent = await prisma.galiLocation.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { name: true, code: true },
      });
      return NextResponse.json({ success: true, data: { match: null, candidate: null, suggestions: recent } });
    }

    const key = locationKey(q);
    const existing = await prisma.galiLocation.findUnique({ where: { nameKey: key }, select: { id: true, name: true, code: true } });
    let match: { name: string; code: string; nextEntryCode: string; visits: number } | null = null;
    if (existing) {
      const agg = await prisma.galiCheck.aggregate({ where: { locationId: existing.id }, _max: { visitNo: true }, _count: { _all: true } });
      const next = (agg._max.visitNo ?? 0) + 1;
      match = { name: existing.name, code: existing.code, nextEntryCode: entryCodeOf(existing.code, next), visits: agg._count._all };
    }

    const suggestions = await prisma.galiLocation.findMany({
      where: { nameKey: { contains: key } },
      orderBy: { name: "asc" },
      take: 6,
      select: { name: true, code: true },
    });

    return NextResponse.json({
      success: true,
      data: { match, candidate: match ? null : { code: locationCode(key), nextEntryCode: entryCodeOf(locationCode(key), 1) }, suggestions },
    });
  } catch (error) {
    console.error("GALI LOCATIONS GET ERROR:", error);
    return NextResponse.json({ success: false, error: "Failed to load locations" }, { status: 500 });
  }
}