import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { isChemicalCategory, todayDateOnly, normalizeExpiryInput } from "@/lib/inventory";
import { syncExpiryNotifications } from "@/lib/expiryAlerts";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

// Validates the body shared by POST and PUT. Returns the cleaned values or an error message.
function parseItem(
  body: Record<string, unknown> | null
): { error: string } | { name: string; model: string; quantity: number; unit: string; categoryId: string } {
  const name = clean(body?.name);
  const model = clean(body?.model); // optional
  const unit = clean(body?.unit);
  const categoryId = typeof body?.categoryId === "string" ? body.categoryId : "";
  const quantity = Number(body?.quantity);

  if (!categoryId) return { error: "Please select a category" };
  if (!name) return { error: "Item name is required" };
  if (name.length > 100) return { error: "Item name must be 100 characters or less" };
  if (model.length > 100) return { error: "Model must be 100 characters or less" };
  if (body?.quantity === "" || body?.quantity === null || body?.quantity === undefined || !Number.isFinite(quantity)) {
    return { error: "Quantity must be a valid number" };
  }
  if (quantity < 0) return { error: "Quantity cannot be negative" };
  if (quantity > 1_000_000_000) return { error: "Quantity is too large" };
  // Unit is optional: no unit is stored as an empty string
  if (unit.length > 20) return { error: "Unit must be 20 characters or less" };

  return { name, model, quantity, unit, categoryId };
}

// Low stock level: optional, empty = 0 = no warning
function parseLowLevel(raw: unknown): { error: string } | { lowStockLevel: number } {
  if (raw === undefined || raw === null || raw === "") return { lowStockLevel: 0 };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: "Low stock level must be a valid number" };
  if (n < 0) return { error: "Low stock level cannot be negative" };
  if (n > 1_000_000_000) return { error: "Low stock level is too large" };
  return { lowStockLevel: n };
}

// Expiry date: optional. "YYYY-MM-DD", "YYYY-MM" (= end of that month) or "YYYY" (= end of that year).
// Must not be in the past. Stored as a date-only value (UTC midnight) = the last day of the period.
function parseExpiry(raw: unknown): { error: string } | { expiryDate: Date | null } {
  if (raw === undefined || raw === null || raw === "") return { expiryDate: null };
  if (typeof raw !== "string") return { error: "Expiry date is not valid" };
  const full = normalizeExpiryInput(raw);
  if (!full) return { error: "Expiry date is not valid" };
  const date = new Date(`${full}T00:00:00.000Z`);
  if (isNaN(date.getTime())) return { error: "Expiry date is not valid" };
  if (date.getTime() < todayDateOnly()) return { error: "Expiry date is already in the past" };
  return { expiryDate: date };
}

// An item is the same item only when BOTH the name and the model match (case does not matter).
// Same name + different model = a separate item with its own quantity.
async function itemTaken(categoryId: string, name: string, model: string, exceptId?: string) {
  const found = await prisma.inventoryStockItem.findFirst({
    where: {
      categoryId,
      name: { equals: name, mode: "insensitive" },
      model: { equals: model, mode: "insensitive" },
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
    select: { id: true },
  });
  return !!found;
}

const itemLabel = (name: string, model: string) => (model ? `"${name}" (model ${model})` : `"${name}"`);

// POST: add an item to a category.
// Chemical category: the first batch (serial code + QR code) is created for the stock, with its expiry date,
// or with NO expiry date when none is given (the QR code is made either way). Quantity 0 = nothing to label yet.
export async function POST(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const parsed = parseItem(body);
    if ("error" in parsed) return fail(parsed.error, 400);
    const low = parseLowLevel(body?.lowStockLevel);
    if ("error" in low) return fail(low.error, 400);
    const expiry = parseExpiry(body?.expiryDate);
    if ("error" in expiry) return fail(expiry.error, 400);

    const category = await prisma.inventoryCategory.findUnique({ where: { id: parsed.categoryId }, select: { id: true, name: true } });
    if (!category) return fail("Selected category no longer exists", 404);
    if (await itemTaken(parsed.categoryId, parsed.name, parsed.model)) {
      return fail(`${itemLabel(parsed.name, parsed.model)} already exists in ${category.name}. Use "Add stock" on it to increase its quantity.`, 409);
    }

    if (expiry.expiryDate) {
      if (!isChemicalCategory(category.name)) return fail("Expiry dates are only used in the Chemical category", 400);
      if (parsed.quantity <= 0) return fail("Quantity must be greater than 0 when an expiry date is given", 400);
    }

    const makeBatch = isChemicalCategory(category.name) && parsed.quantity > 0;
    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryStockItem.create({ data: { ...parsed, lowStockLevel: low.lowStockLevel } });
      const batch = makeBatch
        ? await tx.inventoryBatch.create({ data: { itemId: item.id, expiryDate: expiry.expiryDate, quantity: parsed.quantity } })
        : null;
      return { item, batch };
    });

    if (result.batch?.expiryDate) await syncExpiryNotifications(true); // the batch may already be inside the 7-day window

    return NextResponse.json(
      {
        success: true,
        data: result.item,
        batch: result.batch ? { id: result.batch.id, serialNo: result.batch.serialNo, expiryDate: result.batch.expiryDate, isNew: true } : null,
      },
      { status: 201 }
    );
  } catch {
    return fail("Failed to add item", 500);
  }
}

// PUT: edit an item (name, model, quantity, unit, move it to another category, or change its low stock level).
// lowStockLevel is only updated when it is sent in the body.
// A chemical that has batches stays in its category (its QR codes belong to it).
// A chemical that has batches WITH an expiry date keeps its quantity (it is the sum of its batches).
// A chemical with only a no-expiry batch can have its quantity corrected: its batch follows it.
export async function PUT(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const id = typeof body?.id === "string" ? body.id : "";
    if (!id) return fail("Item ID is required", 400);

    const parsed = parseItem(body);
    if ("error" in parsed) return fail(parsed.error, 400);

    let lowStockLevel: number | undefined;
    if (body?.lowStockLevel !== undefined) {
      const low = parseLowLevel(body.lowStockLevel);
      if ("error" in low) return fail(low.error, 400);
      lowStockLevel = low.lowStockLevel;
    }

    const existing = await prisma.inventoryStockItem.findUnique({
      where: { id },
      select: { id: true, quantity: true, categoryId: true, batches: { select: { id: true, expiryDate: true } } },
    });
    if (!existing) return fail("Item not found", 404);

    const hasBatches = existing.batches.length > 0;
    const hasDatedBatches = existing.batches.some((b) => b.expiryDate !== null);
    if (hasBatches && parsed.categoryId !== existing.categoryId) {
      return fail("This chemical has batches (QR codes), so it cannot be moved to another category.", 400);
    }

    const category = await prisma.inventoryCategory.findUnique({ where: { id: parsed.categoryId }, select: { id: true, name: true } });
    if (!category) return fail("Selected category no longer exists", 404);
    if (await itemTaken(parsed.categoryId, parsed.name, parsed.model, id)) {
      return fail(`${itemLabel(parsed.name, parsed.model)} already exists in ${category.name}`, 409);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryStockItem.update({
        where: { id },
        data: {
          ...parsed,
          quantity: hasDatedBatches ? existing.quantity : parsed.quantity,
          ...(lowStockLevel !== undefined ? { lowStockLevel } : {}),
        },
      });
      // only a no-expiry batch: it holds all of the stock, so it follows the corrected quantity
      if (hasBatches && !hasDatedBatches) {
        await tx.inventoryBatch.updateMany({ where: { itemId: id }, data: { quantity: 0 } });
        await tx.inventoryBatch.update({ where: { id: existing.batches[0].id }, data: { quantity: parsed.quantity } });
      }
      return item;
    });
    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch {
    return fail("Failed to update item", 500);
  }
}

// PATCH { id, addQuantity, expiryDate? }: new stock arrived. The amount is ADDED on top of the current quantity
// (one atomic increment in the database, so two people restocking at once never overwrite each other).
// Chemical category:
//   - same expiry date as an existing batch -> added to that batch (same serial code)
//   - different expiry date                 -> a NEW batch with its own serial code (isNew = true -> QR code)
//   - NO expiry date                        -> added to the chemical's no-expiry batch (made the first time, isNew = true -> QR code)
export async function PATCH(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const id = typeof body?.id === "string" ? body.id : "";
    const amount = Number(body?.addQuantity);

    if (!id) return fail("Item ID is required", 400);
    if (body?.addQuantity === "" || body?.addQuantity === null || body?.addQuantity === undefined || !Number.isFinite(amount)) {
      return fail("Quantity to add must be a valid number", 400);
    }
    if (amount <= 0) return fail("Quantity to add must be greater than 0", 400);
    if (amount > 1_000_000_000) return fail("Quantity is too large", 400);

    const expiry = parseExpiry(body?.expiryDate);
    if ("error" in expiry) return fail(expiry.error, 400);

    const existing = await prisma.inventoryStockItem.findUnique({
      where: { id },
      select: { id: true, category: { select: { name: true } } },
    });
    if (!existing) return fail("Item not found", 404);
    if (expiry.expiryDate && !isChemicalCategory(existing.category.name)) {
      return fail("Expiry dates are only used in the Chemical category", 400);
    }

    const expiryDate = expiry.expiryDate;
    const chemical = isChemicalCategory(existing.category.name);
    const result = await prisma.$transaction(async (tx) => {
      // stock that was added before batches existed (no batch holds it yet) goes into the first no-expiry batch
      const before = await tx.inventoryStockItem.findUnique({ where: { id }, select: { quantity: true, batches: { select: { quantity: true } } } });
      const item = await tx.inventoryStockItem.update({ where: { id }, data: { quantity: { increment: amount } } });

      let batch = null;
      let isNew = false;
      if (chemical && !expiryDate) {
        const noExpiry = await tx.inventoryBatch.findFirst({ where: { itemId: id, expiryDate: null }, orderBy: { createdAt: "asc" } });
        if (noExpiry) {
          batch = await tx.inventoryBatch.update({ where: { id: noExpiry.id }, data: { quantity: { increment: amount } } });
        } else {
          const unbatched = (before?.quantity ?? 0) - (before?.batches ?? []).reduce((sum, b) => sum + b.quantity, 0);
          batch = await tx.inventoryBatch.create({ data: { itemId: id, expiryDate: null, quantity: amount + (unbatched > 1e-9 ? unbatched : 0) } });
          isNew = true;
        }
      } else if (expiryDate) {
        const sameExpiry = await tx.inventoryBatch.findUnique({ where: { itemId_expiryDate: { itemId: id, expiryDate } } });
        if (sameExpiry) {
          batch = await tx.inventoryBatch.update({ where: { id: sameExpiry.id }, data: { quantity: { increment: amount } } });
        } else {
          batch = await tx.inventoryBatch.create({ data: { itemId: id, expiryDate, quantity: amount } });
          isNew = true;
        }
      }
      return { item, batch, isNew };
    });

    if (result.batch?.expiryDate) await syncExpiryNotifications(true);

    return NextResponse.json(
      {
        success: true,
        data: result.item,
        batch: result.batch ? { id: result.batch.id, serialNo: result.batch.serialNo, expiryDate: result.batch.expiryDate, isNew: result.isNew } : null,
      },
      { status: 200 }
    );
  } catch {
    return fail("Failed to add stock", 500);
  }
}

// DELETE ?id=...
export async function DELETE(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Item ID is required", 400);

  try {
    // Its batches are deleted with it, so their expiry notifications must go too
    const batches = await prisma.inventoryBatch.findMany({ where: { itemId: id }, select: { id: true } });
    if (batches.length > 0) {
      await prisma.managerNotification.deleteMany({
        where: { OR: batches.map((b) => ({ dedupeKey: { contains: b.id } })) },
      });
    }
    await prisma.inventoryStockItem.delete({ where: { id } });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return fail("Failed to delete item", 500);
  }
}