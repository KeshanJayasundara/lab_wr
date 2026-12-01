import { prisma } from "@/lib/prisma";
import { guard, unauthorized, fail, ok } from "../_h";

export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    return ok(await prisma.plantTank.findMany({ orderBy: { name: "asc" }, include: { parameters: { orderBy: { createdAt: "asc" } } } }));
  } catch (e) { console.error(e); return fail("Failed to load tanks", 500); }
}

export async function POST(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json();
    const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 60) return fail("Enter a tank name (max 60 characters)");
    if (await prisma.plantTank.findUnique({ where: { name } })) return fail("This tank already exists", 409);
    // Reading type / check frequency are set per PARAMETER (see tank-parameters), not per tank
    return ok(await prisma.plantTank.create({ data: { name }, include: { parameters: true } }), 201);
  } catch (e) { console.error(e); return fail("Failed to add tank", 500); }
}

// Rename a tank. Parameters and readings are linked by id (tankId), so every screen / report
// that reads the tank picks up the new name automatically - nothing else needs updating.
export async function PUT(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const b = await request.json();
    const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
    if (typeof b.id !== "string" || !b.id) return fail("Missing id");
    if (!name || name.length > 60) return fail("Enter a tank name (max 60 characters)");
    return ok(await prisma.plantTank.update({ where: { id: b.id }, data: { name }, include: { parameters: { orderBy: { createdAt: "asc" } } } }));
  } catch (e: any) {
    if (e?.code === "P2002") return fail("This tank already exists", 409);
    if (e?.code === "P2025") return fail("Tank not found", 404);
    console.error(e); return fail("Failed to rename tank", 500);
  }
}

export async function DELETE(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Missing id");
  try { await prisma.plantTank.delete({ where: { id } }); return ok({ id }); } catch { return fail("Tank not found", 404); }
}