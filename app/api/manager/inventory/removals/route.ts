import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { isChemicalCategory } from "@/lib/inventory";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

const REASONS = ["BROKEN", "DISMISSED", "OTHER"];

// POST { itemId, quantity, reason, note }: take some stock out of a NON-chemical item (broken, dismissed ...).
// The reason is saved in Recent Activity together with the removal, so stock never disappears without a record.
// Chemicals are not removed this way: their stock leaves only as an expired batch (see /batches).
export async function POST(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const itemId = typeof body?.itemId === "string" ? body.itemId : "";
    const reason = typeof body?.reason === "string" ? body.reason : "";
    const note = typeof body?.note === "string" ? body.note.trim().replace(/\s+/g, " ") : "";
    const quantity = Number(body?.quantity);

    if (!itemId) return fail("Item ID is required", 400);
    if (!REASONS.includes(reason)) return fail("Please select a reason", 400);
    if (body?.quantity === "" || body?.quantity === null || body?.quantity === undefined || !Number.isFinite(quantity) || quantity <= 0) {
      return fail("Quantity to remove must be greater than 0", 400);
    }
    if (note.length > 200) return fail("Note must be 200 characters or less", 400);
    if (reason === "OTHER" && !note) return fail("Please add a short note for the reason", 400);

    const item = await prisma.inventoryStockItem.findUnique({
      where: { id: itemId },
      include: { category: { select: { name: true } } },
    });
    if (!item) return fail("Item not found", 404);
    if (isChemicalCategory(item.category.name)) {
      return fail("Chemical stock can only be removed when a batch has expired (use the batch list).", 400);
    }
    if (quantity > item.quantity) return fail("Only " + item.quantity + " in stock. You cannot remove more than that.", 400);

    const enough = await prisma.$transaction(async (tx) => {
      // Conditional decrement: if somebody else took stock in the meantime this updates nothing
      const res = await tx.inventoryStockItem.updateMany({
        where: { id: itemId, quantity: { gte: quantity } },
        data: { quantity: { decrement: quantity } },
      });
      if (res.count === 0) return false;
      await tx.inventoryRemoval.create({
        data: {
          itemName: item.name,
          itemModel: item.model,
          categoryName: item.category.name,
          quantity,
          unit: item.unit,
          reason,
          note,
          removedBy: manager.name,
        },
      });
      return true;
    });
    if (!enough) return fail("Not enough stock left. Please refresh and try again.", 409);

    return NextResponse.json({ success: true }, { status: 201 });
  } catch {
    return fail("Failed to remove stock", 500);
  }
}