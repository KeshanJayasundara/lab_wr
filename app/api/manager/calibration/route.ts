import { prisma } from "@/lib/prisma";
import { guard, unauthorized, fail, ok } from "../plant/_h";
import { syncCalibrationNotifications } from "@/lib/calibrationAlerts";
import { addInterval, CAL_TYPES, INTERVAL_UNITS } from "@/lib/calibration";
import { normalizeExpiryInput } from "@/lib/inventory";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const optStr = (v: unknown) => str(v) || null;
// "YYYY-MM-DD" -> Date (UTC midnight). "" / null -> null. Anything else -> undefined (invalid)
const dateOrNull = (v: unknown): Date | null | undefined => {
  if (v === "" || v === null || v === undefined) return null;
  const n = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? normalizeExpiryInput(v) : null;
  return n ? new Date(`${n}T00:00:00.000Z`) : undefined;
};

// Reads + validates the body shared by POST and PUT
function parse(body: Record<string, unknown>) {
  const name = str(body.name);
  const identificationNo = str(body.identificationNo);
  if (!name) return { error: "Equipment name is required" };
  if (!identificationNo) return { error: "Identification No is required" };

  const intervalValue = Number(body.intervalValue);
  if (!Number.isInteger(intervalValue) || intervalValue < 1 || intervalValue > 1000) return { error: "Frequency must be a whole number of 1 or more" };
  const intervalUnit = str(body.intervalUnit);
  if (!(INTERVAL_UNITS as readonly string[]).includes(intervalUnit)) return { error: "Invalid frequency unit" };
  const calibrationType = str(body.calibrationType) || "EXTERNAL";
  if (!(CAL_TYPES as readonly string[]).includes(calibrationType)) return { error: "Calibration type must be Internal or External" };

  const last = dateOrNull(body.lastCalibratedAt);
  const next = dateOrNull(body.nextDueAt);
  if (last === undefined) return { error: "Invalid last calibrated date" };
  if (next === undefined) return { error: "Invalid next due date" };

  // No due date typed but a last-calibrated date exists: work it out from the frequency
  let nextDueAt: Date | null = next;
  if (!nextDueAt && last) {
    const calc = addInterval(last.toISOString().slice(0, 10), intervalValue, intervalUnit);
    nextDueAt = calc ? new Date(`${calc}T00:00:00.000Z`) : null;
  }

  const slNo = Number.isInteger(Number(body.slNo)) ? Number(body.slNo) : 0;

  return {
    data: {
      slNo,
      name,
      identificationNo,
      modelNo: optStr(body.modelNo),
      serialNo: optStr(body.serialNo),
      intervalValue,
      intervalUnit,
      workingRange: optStr(body.workingRange),
      calibrationType,
      calibrationLab: optStr(body.calibrationLab),
      reference: optStr(body.reference),
      lastCalibratedAt: last,
      nextDueAt,
      remarks: optStr(body.remarks),
      isActive: body.isActive === false ? false : true,
    },
  };
}

// GET: whole schedule
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    await syncCalibrationNotifications(true);
    const data = await prisma.calibrationEquipment.findMany({ orderBy: [{ slNo: "asc" }, { name: "asc" }] });
    return ok(data);
  } catch {
    return fail("Failed to load calibration schedule", 500);
  }
}

// POST: add equipment
export async function POST(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const body = await request.json();
    const p = parse(body);
    if (!p.data) return fail(p.error!);

    if (await prisma.calibrationEquipment.findUnique({ where: { identificationNo: p.data.identificationNo } }))
      return fail(`Identification No "${p.data.identificationNo}" already exists`, 409);

    if (!p.data.slNo) {
      const max = await prisma.calibrationEquipment.aggregate({ _max: { slNo: true } });
      p.data.slNo = (max._max.slNo ?? 0) + 1;
    }
    const created = await prisma.calibrationEquipment.create({ data: p.data });
    await syncCalibrationNotifications(true);
    return ok(created, 201);
  } catch {
    return fail("Failed to add equipment", 500);
  }
}

// PUT: edit equipment (body.id)
export async function PUT(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const body = await request.json();
    const id = str(body.id);
    if (!id) return fail("id is required");
    const p = parse(body);
    if (!p.data) return fail(p.error!);

    const clash = await prisma.calibrationEquipment.findFirst({
      where: { identificationNo: p.data.identificationNo, NOT: { id } },
      select: { id: true },
    });
    if (clash) return fail(`Identification No "${p.data.identificationNo}" already exists`, 409);

    const updated = await prisma.calibrationEquipment.update({ where: { id }, data: p.data });
    await syncCalibrationNotifications(true);
    return ok(updated);
  } catch {
    return fail("Failed to update equipment", 500);
  }
}

// DELETE ?id=...  (its calibration history is deleted with it)
export async function DELETE(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return fail("id is required");
    await prisma.calibrationEquipment.delete({ where: { id } });
    return ok({ id });
  } catch {
    return fail("Failed to delete equipment", 500);
  }
}