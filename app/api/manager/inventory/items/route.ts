import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

// Validates the body shared by POST and PUT. Returns the cleaned values or an error message.
function parseItem(body: Record<string, unknown> | null): { error: string } | { name: string; quantity: number; unit: string; categoryId: string } {
  const name = clean(body?.name);
  const unit = clean(body?.unit);
  const categoryId = typeof body?.categoryId === "string" ? body.categoryId : "";
  const quantity = Number(body?.quantity);

  if (!categoryId) return { error: "Please select a category" };
  if (!name) return { error: "Item name is required" };
  if (name.length > 100) return { error: "Item name must be 100 characters or less" };
  if (body?.quantity === "" || body?.quantity === null || body?.quantity === undefined || !Number.isFinite(quantity)) {
    return { error: "Quantity must be a valid number" };
  }
  if (quantity < 0) return { error: "Quantity cannot be negative" };
  if (quantity > 1_000_000_000) return { error: "Quantity is too large" };
  // Unit is optional: no unit is stored as an empty string
  if (unit.length > 20) return { error: "Unit must be 20 characters or less" };

  return { name, quantity, unit, categoryId };
}

// Low stock level: optional, set only when the item is first added (empty = 0 = no warning)
function parseLowLevel(raw: unknown): { error: string } | { lowStockLevel: number } {
  if (raw === undefined || raw === null || raw === "") return { lowStockLevel: 0 };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: "Low stock level must be a valid number" };
  if (n < 0) return { error: "Low stock level cannot be negative" };
  if (n > 1_000_000_000) return { error: "Low stock level is too large" };
  return { lowStockLevel: n };
}

async function nameTaken(categoryId: string, name: string, exceptId?: string) {
  const found = await prisma.inventoryStockItem.findFirst({
    where: { categoryId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  return !!found;
}

// POST: add an item to a category
export async function POST(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const parsed = parseItem(body);
    if ("error" in parsed) return fail(parsed.error, 400);
    const low = parseLowLevel(body?.lowStockLevel);
    if ("error" in low) return fail(low.error, 400);

    const category = await prisma.inventoryCategory.findUnique({ where: { id: parsed.categoryId }, select: { id: true, name: true } });
    if (!category) return fail("Selected category no longer exists", 404);
    if (await nameTaken(parsed.categoryId, parsed.name)) {
      return fail(`"${parsed.name}" already exists in ${category.name}. Use "Add stock" on it to increase its quantity.`, 409);
    }

    const created = await prisma.inventoryStockItem.create({ data: { ...parsed, lowStockLevel: low.lowStockLevel } });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch {
    return fail("Failed to add item", 500);
  }
}

// PUT: edit an item (name, quantity, unit, or move it to another category).
// The low stock level is NOT editable here: it is fixed when the item is first added.
export async function PUT(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const id = typeof body?.id === "string" ? body.id : "";
    if (!id) return fail("Item ID is required", 400);

    const parsed = parseItem(body);
    if ("error" in parsed) return fail(parsed.error, 400);

    const existing = await prisma.inventoryStockItem.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return fail("Item not found", 404);

    const category = await prisma.inventoryCategory.findUnique({ where: { id: parsed.categoryId }, select: { id: true, name: true } });
    if (!category) return fail("Selected category no longer exists", 404);
    if (await nameTaken(parsed.categoryId, parsed.name, id)) {
      return fail(`"${parsed.name}" already exists in ${category.name}`, 409);
    }

    const updated = await prisma.inventoryStockItem.update({ where: { id }, data: parsed });
    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch {
    return fail("Failed to update item", 500);
  }
}

// PATCH { id, addQuantity }: new stock arrived. The amount is ADDED on top of the current quantity
// (done in the database as one atomic increment, so two people restocking at once never overwrite each other).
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

    const existing = await prisma.inventoryStockItem.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return fail("Item not found", 404);

    const updated = await prisma.inventoryStockItem.update({
      where: { id },
      data: { quantity: { increment: amount } },
    });
    return NextResponse.json({ success: true, data: updated }, { status: 200 });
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
    await prisma.inventoryStockItem.delete({ where: { id } });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return fail("Failed to delete item", 500);
  }
}