import { prisma } from "@/lib/prisma";
import { cleanName, isColor, nextColor } from "@/lib/microbe";
import { guard, unauthorized, fail, ok } from "../plant/_h";

const findByName = (name: string, excludeId?: string) =>
  prisma.microorganism.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
    include: { category: true },
  });

const duplicateText = (o: { name: string; isActive: boolean; category: { name: string } }) =>
  o.isActive
    ? `"${o.name}" already exists in category "${o.category.name}"`
    : `"${o.name}" was removed earlier. Use Restore in category "${o.category.name}"`;

// Assign one or more microorganisms to a category: { categoryId, names: string[] }
export async function POST(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json().catch(() => ({}));
    const categoryId = typeof b.categoryId === "string" ? b.categoryId : "";
    const names: string[] = Array.isArray(b.names) ? b.names.map(cleanName).filter(Boolean) : [];
    if (!categoryId || !(await prisma.microbeCategory.findUnique({ where: { id: categoryId } }))) return fail("Select a category");
    if (names.length === 0) return fail("Enter at least one microorganism name");
    if (names.length > 50) return fail("Add at most 50 at a time");
    if (names.some((n) => n.length > 80)) return fail("A name can be at most 80 characters");
    const lower = names.map((n) => n.toLowerCase());
    if (new Set(lower).size !== lower.length) return fail("The same name is entered twice");

    // Check everything first, so nothing is half saved
    for (const name of names) {
      const dup = await findByName(name);
      if (dup) return fail(duplicateText(dup), 409);
    }

    const used = (await prisma.microorganism.findMany({ select: { color: true } })).map((o) => o.color);
    const data = names.map((name) => {
      const color = nextColor(used);
      used.push(color);
      return { name, color, categoryId };
    });
    await prisma.microorganism.createMany({ data });
    return ok({ added: data.length }, 201);
  } catch (e) { console.error(e); return fail("Failed to add microorganisms", 500); }
}

// Edit name / colour / category, or restore a removed one: { id, name?, color?, categoryId?, isActive? }
export async function PUT(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json().catch(() => ({}));
    const id = typeof b.id === "string" ? b.id : "";
    if (!id || !(await prisma.microorganism.findUnique({ where: { id } }))) return fail("Microorganism not found", 404);

    const data: { name?: string; color?: string; categoryId?: string; isActive?: boolean } = {};
    if (b.name !== undefined) {
      const name = cleanName(b.name);
      if (!name || name.length > 80) return fail("Enter a name (max 80 characters)");
      const dup = await findByName(name, id);
      if (dup) return fail(duplicateText(dup), 409);
      data.name = name;
    }
    if (b.color !== undefined) {
      if (!isColor(b.color)) return fail("Invalid colour");
      data.color = b.color.toLowerCase();
    }
    if (b.categoryId !== undefined) {
      if (typeof b.categoryId !== "string" || !(await prisma.microbeCategory.findUnique({ where: { id: b.categoryId } }))) return fail("Select a category");
      data.categoryId = b.categoryId;
    }
    if (typeof b.isActive === "boolean") data.isActive = b.isActive;
    return ok(await prisma.microorganism.update({ where: { id }, data }));
  } catch (e) { console.error(e); return fail("Failed to update microorganism", 500); }
}

// Never loses lab results: an organism with sample counts is only deactivated
export async function DELETE(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Missing id");
  try {
    const records = await prisma.microbeCount.count({ where: { organismId: id } });
    if (records > 0) {
      await prisma.microorganism.update({ where: { id }, data: { isActive: false } });
      return ok({ id, kept: true });
    }
    await prisma.microorganism.delete({ where: { id } });
    return ok({ id, kept: false });
  } catch (e) { console.error(e); return fail("Failed to delete microorganism", 500); }
}