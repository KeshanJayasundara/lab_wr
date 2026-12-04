import { prisma } from "@/lib/prisma";
import { EXPIRY_WARN_DAYS, daysUntil, formatDateOnly, serialCode, toDateInput } from "@/lib/inventory";

let lastRun = 0;

// Creates the expiry notifications (for the Manager AND the Technicians) for every chemical batch that
//   - expires within EXPIRY_WARN_DAYS days  -> "EXPIRY_SOON"
//   - has already expired                   -> "EXPIRY_EXPIRED"
// Each alert is created only once per batch (dedupeKey). There is no background job: this runs whenever
// the bell polls or the Inventory page loads, throttled to once a minute unless force = true.
export async function syncExpiryNotifications(force = false) {
  const now = Date.now();
  if (!force && now - lastRun < 60_000) return;
  lastRun = now;

  try {
    const d = new Date();
    const horizon = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + EXPIRY_WARN_DAYS));

    const batches = await prisma.inventoryBatch.findMany({
      where: { quantity: { gt: 0 }, expiryDate: { lte: horizon } },
      include: { item: { select: { name: true, unit: true, category: { select: { name: true } } } } },
    });
    if (batches.length === 0) return;

    const rows = batches.flatMap((b) => {
      if (!b.expiryDate) return []; // a batch without an expiry date never gets an alert
      const days = daysUntil(b.expiryDate);
      const expired = days < 0;
      const type = expired ? "EXPIRY_EXPIRED" : "EXPIRY_SOON";
      const code = serialCode(b.serialNo);
      const when = formatDateOnly(b.expiryDate);

      const message = expired
        ? `${b.item.name} (${code}) expired on ${when}. Do not use this batch.`
        : days === 0
        ? `${b.item.name} (${code}) expires today (${when}).`
        : `${b.item.name} (${code}) expires in ${days} ${days === 1 ? "day" : "days"} (${when}).`;

      const data = {
        kind: "EXPIRY",
        state: expired ? "expired" : "soon",
        batchId: b.id,
        itemId: b.itemId,
        itemName: b.item.name,
        categoryName: b.item.category.name,
        serialCode: code,
        expiryDate: toDateInput(b.expiryDate),
        quantity: b.quantity,
        unit: b.item.unit,
      };

      return ["MANAGER", "TECHNICIAN"].map((audience) => ({
        type,
        audience,
        dedupeKey: `${type}:${b.id}:${audience}`,
        title: expired ? "Chemical expired" : "Chemical expiring soon",
        message,
        data,
      }));
    });

    await prisma.managerNotification.createMany({ data: rows, skipDuplicates: true });
  } catch (error) {
    // Alerts must never break the page that triggered them
    console.error("syncExpiryNotifications failed:", error);
  }
}