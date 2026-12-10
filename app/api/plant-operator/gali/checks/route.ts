import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyPlantOperator } from "@/lib/plantOperatorAuth";
import { evaluateGaliParams } from "@/lib/galiRanges";
import { getGaliParameters } from "@/lib/plantConfig";
import { isDateStr } from "@/lib/plantConfig";
import { colomboMonthRange, currentColomboMonth } from "@/lib/galiReport";
import { cleanLocationName, entryCodeOf, locationCode, locationKey, LOCATION_MAX_LENGTH } from "@/lib/galiLocation";

// GET -> always an ARRAY of checks, newest first:
//   no date          : the CURRENT month (Sri Lanka time) - the Plant Operator dashboard counts use this
//   ?date=YYYY-MM-DD : only that ONE day - the "Recent Gully Checks" list uses this
export async function GET(request: Request) {
  const operator = await verifyPlantOperator(request);
  if (!operator) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const date = new URL(request.url).searchParams.get("date");
  try {
    let start: Date;
    let end: Date;
    if (date === null) {
      ({ start, end } = colomboMonthRange(currentColomboMonth()));
    } else {
      if (!isDateStr(date)) {
        return NextResponse.json({ success: false, error: "Invalid date" }, { status: 400 });
      }
      start = new Date(`${date}T00:00:00+05:30`);
      if (Number.isNaN(start.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid date" }, { status: 400 });
      }
      end = new Date(start.getTime() + 24 * 3600 * 1000);
    }
    const checks = await prisma.galiCheck.findMany({
      where: { createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        esValue: true,
        phValue: true,
        values: true,
        inRange: true,
        decision: true,
        checkedBy: true,
        createdAt: true,
        entryCode: true,
        vehicle: { select: { vehicleNumber: true } },
        location: { select: { name: true, code: true } },
      },
    });
    return NextResponse.json({ success: true, data: checks }, { status: 200 });
  } catch (error) {
    console.error("GALI CHECKS GET ERROR:", error);
    return NextResponse.json({ success: false, error: "Failed to load checks" }, { status: 500 });
  }
}

// POST: save a check + the operator's decision (APPROVED / REJECTED)
// body: { vehicleId, location, values: { [parameterId]: "5.2", ... }, decision }
export async function POST(request: Request) {
  const operator = await verifyPlantOperator(request);
  if (!operator) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = await request.json();
    const vehicleId = typeof body.vehicleId === "string" ? body.vehicleId : "";
    const decision = body.decision;
    const rawValues: Record<string, unknown> =
      body.values && typeof body.values === "object" && !Array.isArray(body.values) ? body.values : {};

    const locationName = cleanLocationName(typeof body.location === "string" ? body.location : "");

    if (!vehicleId) {
      return NextResponse.json({ success: false, error: "Select a vehicle first" }, { status: 400 });
    }
    if (!locationName) {
      return NextResponse.json({ success: false, error: "Enter the location the vehicle came from" }, { status: 400 });
    }
    if (locationName.length > LOCATION_MAX_LENGTH) {
      return NextResponse.json({ success: false, error: `Location is too long (max ${LOCATION_MAX_LENGTH} characters)` }, { status: 400 });
    }
    if (decision !== "APPROVED" && decision !== "REJECTED") {
      return NextResponse.json({ success: false, error: "Invalid decision" }, { status: 400 });
    }

    // The parameters (and their ranges) come from the Manager - the server never trusts the screen
    const params = await getGaliParameters();
    if (params.length === 0) {
      return NextResponse.json({ success: false, error: "The Manager has not added any Gali parameters yet" }, { status: 400 });
    }

    const nums: Record<string, number> = {};
    for (const p of params) {
      const raw = rawValues[p.id];
      const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
      if (!Number.isFinite(n) || Math.abs(n) > 1e6) {
        return NextResponse.json({ success: false, error: `Enter a valid ${p.name} value` }, { status: 400 });
      }
      nums[p.id] = n;
    }

    const vehicle = await prisma.galiVehicle.findUnique({ where: { id: vehicleId }, select: { id: true } });
    if (!vehicle) {
      return NextResponse.json({ success: false, error: "Vehicle not found" }, { status: 404 });
    }

    const { results, approved } = evaluateGaliParams(params, nums);
    if (decision === "APPROVED" && !approved) {
      return NextResponse.json(
        { success: false, error: "Values are outside the allowed range - this can only be rejected" },
        { status: 400 }
      );
    }

    // Snapshot of what was checked (so old records stay correct even if the Manager changes a range later)
    const snapshot = results.map((r) => ({ name: r.name, unit: r.unit, min: r.min, max: r.max, value: r.value, ok: r.ok }));
    // The old ES / PH columns (used by the monthly PDF) are still filled when those parameters exist
    const pick = (n: string) => results.find((r) => r.name.trim().toUpperCase() === n)?.value ?? 0;

    // Find the location (or create it with its 8-character code) and give this visit the next number.
    // If two operators save for the same location at the same moment, the unique index makes one of them
    // retry, so a visit number is never used twice.
    const key = locationKey(locationName);
    let check: { id: string; entryCode: string | null; locationCode: string } | null = null;
    for (let attempt = 0; attempt < 5 && !check; attempt++) {
      try {
        check = await prisma.$transaction(async (tx) => {
          let loc = await tx.galiLocation.findUnique({ where: { nameKey: key }, select: { id: true, code: true } });
          if (!loc) {
            // Same text always gives the same code; a different salt is only needed if another location already owns it
            let salt = 0;
            while (!loc) {
              const code = locationCode(key, salt);
              if (await tx.galiLocation.findUnique({ where: { code }, select: { id: true } })) {
                salt++;
                continue;
              }
              loc = await tx.galiLocation.create({
                data: { name: locationName, nameKey: key, code, createdBy: operator.name },
                select: { id: true, code: true },
              });
            }
          }
          const last = await tx.galiCheck.aggregate({ where: { locationId: loc.id }, _max: { visitNo: true } });
          const visitNo = (last._max.visitNo ?? 0) + 1;
          const entryCode = entryCodeOf(loc.code, visitNo);
          const created = await tx.galiCheck.create({
            data: {
              vehicleId,
              esValue: pick("ES"),
              phValue: pick("PH"),
              values: snapshot as unknown as Prisma.InputJsonValue,
              inRange: approved,
              decision,
              checkedBy: operator.name,
              locationId: loc.id,
              visitNo,
              entryCode,
            },
            select: { id: true, entryCode: true },
          });
          return { ...created, locationCode: loc.code };
        });
      } catch (e) {
        if ((e as { code?: string })?.code === "P2002" && attempt < 4) continue; // somebody saved at the same moment - try again
        throw e;
      }
    }
    return NextResponse.json({ success: true, data: { id: check!.id, entryCode: check!.entryCode, locationCode: check!.locationCode, location: locationName } }, { status: 201 });
  } catch (error) {
    console.error("GALI CHECKS POST ERROR:", error);
    return NextResponse.json({ success: false, error: "Failed to save the check" }, { status: 500 });
  }
}