import { prisma } from "@/lib/prisma";
import { addDays, isDay } from "@/lib/microbe";
import { guard, unauthorized, fail, ok } from "../../plant/_h";

// ?from=YYYY-MM-DD&to=YYYY-MM-DD[&point=...]
// Returns one row per day that has samples: { date, samples, total, counts: { organismId: count } }
export async function GET(request: Request) {
  if (!(await guard(request))) return unauthorized();
  const q = new URL(request.url).searchParams;
  const from = q.get("from");
  const to = q.get("to");
  const point = q.get("point"); // null = all sample points
  if (!isDay(from) || !isDay(to) || from > to) return fail("Select a valid date range");
  if (addDays(from, 1100) < to) return fail("The date range can be at most 3 years");
  try {
    const [samples, organisms, points] = await Promise.all([
      prisma.microbeSample.findMany({
        where: { date: { gte: from, lte: to }, ...(point === null ? {} : { samplePoint: point }) },
        include: { counts: true },
        orderBy: { date: "asc" },
      }),
      prisma.microorganism.findMany({ orderBy: { name: "asc" }, include: { category: true, _count: { select: { counts: true } } } }),
      prisma.microbeSample.findMany({ distinct: ["samplePoint"], select: { samplePoint: true }, orderBy: { samplePoint: "asc" } }),
    ]);

    const days = new Map<string, { date: string; samples: number; total: number; counts: Record<string, number> }>();
    for (const s of samples) {
      const day = days.get(s.date) ?? { date: s.date, samples: 0, total: 0, counts: {} };
      day.samples += 1;
      for (const c of s.counts) {
        day.counts[c.organismId] = (day.counts[c.organismId] ?? 0) + c.count;
        day.total += c.count;
      }
      days.set(s.date, day);
    }

    return ok({
      days: [...days.values()],
      // removed organisms are listed only while they still have recorded counts
      organisms: organisms
        .filter((o) => o.isActive || o._count.counts > 0)
        .map((o) => ({ id: o.id, name: o.name, color: o.color, isActive: o.isActive, category: o.category.name })),
      points: points.map((p) => p.samplePoint),
    });
  } catch (e) { console.error(e); return fail("Failed to load chart data", 500); }
}