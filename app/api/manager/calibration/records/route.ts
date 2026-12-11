import { prisma } from "@/lib/prisma";
import { guard, unauthorized, fail, ok } from "../../plant/_h";
import { addInterval } from "@/lib/calibration";
import { normalizeExpiryInput, toDateInput } from "@/lib/inventory";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const toDate = (v: unknown): Date | null => {
  const n = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? normalizeExpiryInput(v) : null;
  return n ? new Date(`${n}T00:00:00.000Z`) : null;
};

// GET ?equipmentId=...  -> calibration history, newest first
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const equipmentId = new URL(request.url).searchParams.get("equipmentId");
    if (!equipmentId) return fail("equipmentId is required");
    const data = await prisma.calibrationRecord.findMany({
      where: { equipmentId },
      orderBy: [{ calibratedAt: "desc" }, { createdAt: "desc" }],
    });
    return ok(data);
  } catch {
    return fail("Failed to load history", 500);
  }
}

// POST: log a calibration that was done. Updates the equipment's last / next due date,
// and marks that instrument's open reminders as read.
export async function POST(request: Request) {
  const manager = await guard(request);
  if (!manager) return unauthorized();
  try {
    const body = await request.json();
    const equipmentId = str(body.equipmentId);
    const performedBy = str(body.performedBy);
    const calibratedAt = toDate(body.calibratedAt);
    if (!equipmentId) return fail("equipmentId is required");
    if (!calibratedAt) return fail("Calibrated date is required");
    if (!performedBy) return fail("Performed by is required");

    const eq = await prisma.calibrationEquipment.findUnique({ where: { id: equipmentId } });
    if (!eq) return fail("Equipment not found", 404);

    let nextDueAt: Date | null = null;
    if (body.nextDueAt) {
      nextDueAt = toDate(body.nextDueAt);
      if (!nextDueAt) return fail("Invalid next due date");
    } else {
      const calc = addInterval(toDateInput(calibratedAt), eq.intervalValue, eq.intervalUnit);
      nextDueAt = calc ? new Date(`${calc}T00:00:00.000Z`) : null;
    }

    const [record] = await prisma.$transaction([
      prisma.calibrationRecord.create({
        data: {
          equipmentId,
          calibratedAt,
          nextDueAt,
          performedBy,
          certificateNo: str(body.certificateNo) || null,
          remarks: str(body.remarks) || null,
          createdBy: manager.name,
        },
      }),
      // An older (back-dated) entry must not push the schedule backwards
      ...(!eq.lastCalibratedAt || calibratedAt >= eq.lastCalibratedAt
        ? [prisma.calibrationEquipment.update({ where: { id: equipmentId }, data: { lastCalibratedAt: calibratedAt, nextDueAt } })]
        : []),
      prisma.managerNotification.updateMany({
        where: { type: { in: ["CALIBRATION_SOON", "CALIBRATION_OVERDUE"] }, dedupeKey: { contains: equipmentId }, isRead: false },
        data: { isRead: true },
      }),
    ]);
    return ok(record, 201);
  } catch {
    return fail("Failed to save calibration record", 500);
  }
}

// DELETE ?id=...  -> removes one history entry and re-calculates the equipment's last / next due from what is left
export async function DELETE(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return fail("id is required");
    const rec = await prisma.calibrationRecord.findUnique({ where: { id } });
    if (!rec) return fail("Record not found", 404);

    await prisma.calibrationRecord.delete({ where: { id } });
    const latest = await prisma.calibrationRecord.findFirst({
      where: { equipmentId: rec.equipmentId },
      orderBy: [{ calibratedAt: "desc" }, { createdAt: "desc" }],
    });
    const eq = await prisma.calibrationEquipment.findUnique({ where: { id: rec.equipmentId } });
    if (eq) {
      let next: Date | null = latest?.nextDueAt ?? null;
      if (latest && !next) {
        const calc = addInterval(toDateInput(latest.calibratedAt), eq.intervalValue, eq.intervalUnit);
        next = calc ? new Date(`${calc}T00:00:00.000Z`) : null;
      }
      await prisma.calibrationEquipment.update({
        where: { id: eq.id },
        data: { lastCalibratedAt: latest?.calibratedAt ?? null, nextDueAt: latest ? next : eq.nextDueAt },
      });
    }
    return ok({ id });
  } catch {
    return fail("Failed to delete record", 500);
  }
}