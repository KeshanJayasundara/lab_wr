import { prisma } from "@/lib/prisma";
import { guard, unauthorized, fail, ok } from "../../plant/_h";
import { DEFAULT_EQUIPMENT } from "@/lib/calibration";

// POST: loads the 10 instruments of the printed "Calibration Schedule - Equipments" sheet.
// Instruments that already exist (same Identification No) are skipped, so it is safe to click twice.
export async function POST(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const res = await prisma.calibrationEquipment.createMany({
      data: DEFAULT_EQUIPMENT.map((e) => ({ ...e })),
      skipDuplicates: true,
    });
    return ok({ added: res.count, total: DEFAULT_EQUIPMENT.length });
  } catch {
    return fail("Failed to load the default schedule", 500);
  }
}