import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

// "  Lab   chemicals " -> "Lab chemicals"
const cleanName = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

async function nameTaken(name: string, exceptId?: string) {
  const found = await prisma.inventoryCategory.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  return !!found;
}

// POST: add a category
export async function POST(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const name = cleanName(body?.name);
    if (!name) return fail("Category name is required", 400);
    if (name.length > 60) return fail("Category name must be 60 characters or less", 400);
    if (await nameTaken(name)) return fail(`Category "${name}" already exists`, 409);

    const created = await prisma.inventoryCategory.create({ data: { name } });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch {
    return fail("Failed to add category", 500);
  }
}

// PUT: rename a category
export async function PUT(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  try {
    const body = await request.json();
    const id = typeof body?.id === "string" ? body.id : "";
    const name = cleanName(body?.name);
    if (!id || !name) return fail("Category ID and name are required", 400);
    if (name.length > 60) return fail("Category name must be 60 characters or less", 400);
    if (await nameTaken(name, id)) return fail(`Category "${name}" already exists`, 409);

    const updated = await prisma.inventoryCategory.update({ where: { id }, data: { name } });
    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch {
    return fail("Failed to rename category", 500);
  }
}

// DELETE ?id=...: only an empty category can be deleted (so stock records are never lost by accident)
export async function DELETE(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return fail("Unauthorized", 401);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Category ID is required", 400);

  try {
    const itemCount = await prisma.inventoryStockItem.count({ where: { categoryId: id } });
    if (itemCount > 0) {
      return fail(`This category still has ${itemCount} item${itemCount === 1 ? "" : "s"}. Delete or move them first.`, 400);
    }
    await prisma.inventoryCategory.delete({ where: { id } });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return fail("Failed to delete category", 500);
  }
}