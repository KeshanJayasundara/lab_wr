import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { expiryState, serialCode } from "@/lib/inventory";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

// DELETE ?id=<batchId>: remove ONE chemical batch (an expired / soon-to-expire stock) from the inventory.
// Only that batch's quantity is taken off the chemical; its other batches are not touched.
// The removal is saved in Recent Activity and the batch's expiry notifications are cleared.
export async function DELETE(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Batch ID is required", 400);

  try {
    const batch = await prisma.inventoryBatch.findUnique({
      where: { id },
      include: { item: { include: { category: { select: { name: true } } } } },
    });
    if (!batch) return fail("Batch not found (it may already be removed)", 404);

    if (!batch.expiryDate) return fail("This batch has no expiry date, so it cannot be removed as expired", 400);
    const state = expiryState(batch.expiryDate);
    if (state === "ok") return fail("Only expired or soon-to-expire batches can be removed", 400);

    await prisma.$transaction(async (tx) => {
      await tx.inventoryStockItem.update({
        where: { id: batch.itemId },
        data: { quantity: Math.max(0, batch.item.quantity - batch.quantity) },
      });
      await tx.inventoryRemoval.create({
        data: {
          itemName: batch.item.name,
          itemModel: batch.item.model,
          categoryName: batch.item.category.name,
          quantity: batch.quantity,
          unit: batch.item.unit,
          reason: state === "expired" ? "EXPIRED" : "EXPIRING_SOON",
          note: `Batch ${serialCode(batch.serialNo)}`,
          serialNo: batch.serialNo,
          expiryDate: batch.expiryDate,
          removedBy: manager.name,
        },
      });
      await tx.inventoryBatch.delete({ where: { id } });
      await tx.managerNotification.deleteMany({ where: { dedupeKey: { contains: id } } });
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return fail("Failed to remove batch", 500);
  }
}