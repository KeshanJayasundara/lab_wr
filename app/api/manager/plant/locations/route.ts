import { prisma } from "@/lib/prisma";
import { guard, unauthorized, ok, fail } from "../../_h";

// GET -> every Gully location (for the report's Location filter), with how many checks it has
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  try {
    const rows = await prisma.galiLocation.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true, _count: { select: { checks: true } } },
    });
    return ok(rows.map((r) => ({ id: r.id, name: r.name, code: r.code, checks: r._count.checks })));
  } catch (e) {
    console.error(e);
    return fail("Failed to load locations", 500);
  }
}