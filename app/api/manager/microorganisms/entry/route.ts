// Manager > Microorganism Entry: the Manager enters daily sample counts (same logic as /api/technician/microorganisms).
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { cleanName, isDay, nextColor, todayColombo, MAX_COUNT, OTHER_CATEGORY } from "@/lib/microbe";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });
const ok = (data: unknown, status = 200) => NextResponse.json({ success: true, data }, { status });

// ?date=YYYY-MM-DD&point=...
// Returns the organism list, the sample already saved for that day + point (if any) and recent samples
export async function GET(request: Request) {
  if (!(await verifyManagerUser(request))) return fail("Unauthorized", 401);
  const q = new URL(request.url).searchParams;
  const date = q.get("date");
  const point = cleanName(q.get("point") ?? "");
  if (!isDay(date)) return fail("Select a date");
  try {
    const [categories, sample, recent, points, units] = await Promise.all([
      prisma.microbeCategory.findMany({ orderBy: { name: "asc" }, include: { organisms: { orderBy: { name: "asc" } } } }),
      prisma.microbeSample.findFirst({ where: { date, samplePoint: { equals: point, mode: "insensitive" } }, include: { counts: true } }),
      prisma.microbeSample.findMany({ orderBy: [{ date: "desc" }, { updatedAt: "desc" }], take: 15, include: { counts: true } }),
      prisma.microbeSample.findMany({ distinct: ["samplePoint"], select: { samplePoint: true } }),
      prisma.testType.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ]);

    const counted = new Set(sample?.counts.map((c) => c.organismId));
    return ok({
      // removed organisms only appear when this saved sample already has a count for them
      categories: categories
        .map((c) => ({ id: c.id, name: c.name, organisms: c.organisms.filter((o) => o.isActive || counted.has(o.id)) }))
        .filter((c) => c.organisms.length > 0),
      sample: sample && {
        id: sample.id,
        note: sample.note,
        recordedBy: sample.recordedBy,
        counts: Object.fromEntries(sample.counts.map((c) => [c.organismId, c.count])),
      },
      recent: recent.map((s) => ({
        id: s.id, date: s.date, samplePoint: s.samplePoint, recordedBy: s.recordedBy,
        organisms: s.counts.length, total: s.counts.reduce((a, c) => a + c.count, 0),
      })),
      points: [...new Set([...points.map((p) => p.samplePoint), ...units.map((u) => u.name)])].filter(Boolean),
    });
  } catch (e) { console.error(e); return fail("Failed to load data", 500); }
}

// Create or update the sample of one day + sample point: { date, point, note, counts: { organismId: number } }
export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);
  try {
    const b = await request.json().catch(() => ({}));
    const date = b.date;
    let point = cleanName(b.point);
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";
    if (!isDay(date)) return fail("Select a date");
    if (date > todayColombo()) return fail("The sample date cannot be in the future");
    if (point.length > 80) return fail("Sample point can be at most 80 characters");

    const entries = Object.entries((b.counts ?? {}) as Record<string, unknown>);
    if (entries.some(([, v]) => !Number.isInteger(v) || (v as number) < 0 || (v as number) > MAX_COUNT)) {
      return fail(`Counts must be whole numbers from 0 to ${MAX_COUNT}`);
    }
    const counts = (entries as [string, number][]).filter(([, v]) => v > 0);
    if (counts.length === 0) return fail("Enter a count for at least one microorganism");
    const known = await prisma.microorganism.count({ where: { id: { in: counts.map(([id]) => id) } } });
    if (known !== counts.length) return fail("The microorganism list has changed. Refresh the page and try again", 409);

    const existing = await prisma.microbeSample.findFirst({ where: { date, samplePoint: { equals: point, mode: "insensitive" } } });
    if (existing) point = existing.samplePoint;

    const saved = await prisma.$transaction(async (tx) => {
      const sample = await tx.microbeSample.upsert({
        where: { date_samplePoint: { date, samplePoint: point } },
        create: { date, samplePoint: point, note, recordedBy: user.name },
        update: { note, recordedBy: user.name },
      });
      await tx.microbeCount.deleteMany({ where: { sampleId: sample.id } });
      await tx.microbeCount.createMany({ data: counts.map(([organismId, count]) => ({ sampleId: sample.id, organismId, count })) });
      return sample;
    });
    return ok({ id: saved.id, updated: !!existing }, existing ? 200 : 201);
  } catch (e) { console.error(e); return fail("Failed to save the sample", 500); }
}

// Technician found a microorganism that is not in the list: { name } -> stored in the "Other" category
export async function PATCH(request: Request) {
  if (!(await verifyManagerUser(request))) return fail("Unauthorized", 401);
  try {
    const b = await request.json().catch(() => ({}));
    const name = cleanName(b.name);
    if (!name || name.length > 80) return fail("Enter a name (max 80 characters)");

    const dup = await prisma.microorganism.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      include: { category: true },
    });
    if (dup) {
      return fail(
        dup.isActive
          ? `"${dup.name}" is already in the list, under "${dup.category.name}"`
          : `"${dup.name}" was removed by the Lab Manager. Ask the Manager to restore it`,
        409
      );
    }

    const category =
      (await prisma.microbeCategory.findFirst({ where: { name: { equals: OTHER_CATEGORY, mode: "insensitive" } } })) ??
      (await prisma.microbeCategory.upsert({ where: { name: OTHER_CATEGORY }, create: { name: OTHER_CATEGORY }, update: {} }));
    const used = (await prisma.microorganism.findMany({ select: { color: true } })).map((o) => o.color);
    const o = await prisma.microorganism.create({ data: { name, color: nextColor(used), categoryId: category.id } });

    return ok({
      category: { id: category.id, name: category.name },
      organism: { id: o.id, name: o.name, color: o.color, isActive: o.isActive, categoryId: o.categoryId },
    }, 201);
  } catch (e: any) {
    if (e?.code === "P2002") return fail("This microorganism was just added. Refresh the page", 409);
    console.error(e);
    return fail("Failed to add the microorganism", 500);
  }
}

export async function DELETE(request: Request) {
  if (!(await verifyManagerUser(request))) return fail("Unauthorized", 401);
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail("Missing id");
  try { await prisma.microbeSample.delete({ where: { id } }); return ok({ id }); }
  catch { return fail("Sample not found", 404); }
}