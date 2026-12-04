import { prisma } from "@/lib/prisma";
import { cleanName } from "@/lib/microbe";
import { guard, unauthorized, fail, ok } from "../../plant/_h";

const findByName = (name: string, excludeId?: string) =>
  prisma.microbeCategory.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
  });

// All categories with their organisms (records = number of samples the organism appears in)
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const rows = await prisma.microbeCategory.findMany({
      orderBy: { name: "asc" },
      include: { organisms: { orderBy: { name: "asc" }, include: { _count: { select: { counts: true } } } } },
    });
    return ok(rows.map((c) => ({
      id: c.id,
      name: c.name,
      organisms: c.organisms.map((o) => ({
        id: o.id, name: o.name, color: o.color, isActive: o.isActive, categoryId: o.categoryId, records: o._count.counts,
      })),
    })));
  } catch (e) { console.error(e); return fail("Failed to load categories", 500); }
}

export async function POST(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json().catch(() => ({}));
    const name = cleanName(b.name);
    if (!name || name.length > 60) return fail("Enter a category name (max 60 characters)");
    if (await findByName(name)) return fail("This category already exists", 409);
    return ok(await prisma.microbeCategory.create({ data: { name } }), 201);
  } catch (e) { console.error(e); return fail("Failed to add category", 500); }
}

export async function PUT(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json().catch(() => ({}));
    const id = typeof b.id === "string" ? b.id : "";
    const name = cleanName(b.name);
    if (!id || !name || name.length > 60) return fail("Enter a category name (max 60 characters)");
    if (await findByName(name, id)) return fail("This category already exists", 409);
    return ok(await prisma.microbeCategory.update({ where: { id }, data: { name } }));
  } catch (e) { console.error(e); return fail("Failed to update category", 500); }
}

export async function DELETE(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Missing id");
  try {
    const used = await prisma.microorganism.count({ where: { categoryId: id } });
    if (used > 0) return fail(`This category still has ${used} microorganism(s) (including removed ones). Move them to another category first.`, 409);
    await prisma.microbeCategory.delete({ where: { id } });
    return ok({ id });
  } catch (e) { console.error(e); return fail("Failed to delete category", 500); }
}