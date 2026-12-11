import { prisma } from "@/lib/prisma";
import { daysUntil, formatDateOnly, toDateInput } from "@/lib/inventory";
import { CALIBRATION_REMIND_DAYS, frequencyLabel } from "@/lib/calibration";

let lastRun = 0;

// Creates the bell notification for every active instrument whose calibration is
//   - due within CALIBRATION_REMIND_DAYS days (2 days before, or today)  -> "CALIBRATION_SOON"
//   - already past its due date                                          -> "CALIBRATION_OVERDUE"
// One alert per instrument PER DUE DATE (dedupeKey), so a weekly instrument gets a fresh reminder every cycle
// and nothing is repeated every poll. No background job: runs when the bell polls or the Calibration page
// loads, throttled to once a minute unless force = true.
export async function syncCalibrationNotifications(force = false) {
  const now = Date.now();
  if (!force && now - lastRun < 60_000) return;
  lastRun = now;

  try {
    const d = new Date();
    const horizon = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + CALIBRATION_REMIND_DAYS));

    const list = await prisma.calibrationEquipment.findMany({
      where: { isActive: true, nextDueAt: { lte: horizon, not: null } },
    });
    if (list.length === 0) return;

    const rows = list.flatMap((e) => {
      if (!e.nextDueAt) return [];
      const days = daysUntil(e.nextDueAt);
      const overdue = days < 0;
      const type = overdue ? "CALIBRATION_OVERDUE" : "CALIBRATION_SOON";
      const due = toDateInput(e.nextDueAt);
      const when = formatDateOnly(e.nextDueAt);
      const label = `${e.name} (${e.identificationNo})`;

      const message = overdue
        ? `${label} calibration was due on ${when} (${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} overdue).`
        : days === 0
        ? `${label} calibration is due today (${when}).`
        : `${label} calibration is due in ${days} ${days === 1 ? "day" : "days"} (${when}).`;

      return [
        {
          type,
          audience: "MANAGER",
          dedupeKey: `${type}:${e.id}:${due}:MANAGER`,
          title: overdue ? "Calibration overdue" : "Calibration due soon",
          message,
          data: {
            kind: "CALIBRATION",
            state: overdue ? "overdue" : "soon",
            equipmentId: e.id,
            equipmentName: e.name,
            identificationNo: e.identificationNo,
            modelNo: e.modelNo,
            dueDate: due,
            lastCalibratedAt: e.lastCalibratedAt ? toDateInput(e.lastCalibratedAt) : null,
            frequency: frequencyLabel(e.intervalValue, e.intervalUnit),
            calibrationType: e.calibrationType,
            calibrationLab: e.calibrationLab,
          },
        },
      ];
    });

    await prisma.managerNotification.createMany({ data: rows, skipDuplicates: true });
  } catch (error) {
    // Alerts must never break the page that triggered them
    console.error("syncCalibrationNotifications failed:", error);
  }
}