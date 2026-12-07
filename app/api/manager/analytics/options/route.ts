import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { jwtVerify } from "jose";

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || "nwsdb_lims_super_secret_key_2026"
);

async function verifyManager(request: Request) {
  try {
    const cookieHeader = request.headers.get("cookie");
    const tokenCookie = cookieHeader
      ?.split("; ")
      .find((row) => row.startsWith("token="))
      ?.split("=")[1];

    if (!tokenCookie) return null;
    const verified = await jwtVerify(tokenCookie, JWT_SECRET);
    const payload = verified.payload as any;
    if (payload.role !== "MANAGER" && payload.role !== "ADMIN") return null;
    return payload;
  } catch {
    return null;
  }
}

const norm = (s: string) => s.trim().toLowerCase();

// Start / end of the chosen time period (Colombo time), the same periods as the chart in ../route.ts
function periodWindow(q: URLSearchParams): { gte: Date; lt: Date } | null {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;
  const TZ = 5.5 * HOUR;
  const range = q.get("range");
  const now = Date.now() + TZ;
  const today = Math.floor(now / DAY) * DAY;
  const win = (start: number, end: number) => ({ gte: new Date(start - TZ), lt: new Date(end - TZ) });

  if (range === "24h") {
    const hour = Math.floor(now / HOUR) * HOUR;
    return win(hour - 23 * HOUR, hour + HOUR);
  }
  if (range === "7d") return win(today - 6 * DAY, today + DAY);
  if (range === "30d") return win(today - 29 * DAY, today + DAY);
  if (range === "month") {
    const t = new Date(today);
    return win(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1), today + DAY);
  }
  if (range === "custom") {
    const from = Date.parse(`${q.get("from")}T00:00:00Z`);
    const to = Date.parse(`${q.get("to")}T00:00:00Z`);
    if (isNaN(from) || isNaN(to) || to < from) return null;
    return win(from, Math.min(to + DAY, from + 366 * DAY));
  }
  return null;
}

// GET: Unit/Tank -> Parameters tree for the analytics dropdowns.
// Each parameter carries its unit (mg/L...), standard limits and how many readings exist.
export async function GET(request: Request) {
  const manager = await verifyManager(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  try {
    const period = periodWindow(new URL(request.url).searchParams);
    const [types, counts, masterParams, inPeriod] = await Promise.all([
      prisma.testType.findMany({
        include: { category: true, ranges: true },
        orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
      }),
      prisma.testRecord.groupBy({
        by: ["typeId", "parameter"],
        where: { typeId: { not: null } },
        _count: { _all: true },
      }),
      prisma.testParameter.findMany({ select: { name: true, unit: true } }),
      // readings inside the chosen period: verified only, because that is what the chart plots
      period
        ? prisma.testRecord.groupBy({
            by: ["typeId", "parameter"],
            where: { typeId: { not: null }, createdAt: period, isVerified: true },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    const periodMap = new Map<string, number>();
    for (const c of inPeriod) {
      const key = `${c.typeId}|${norm(c.parameter)}`;
      periodMap.set(key, (periodMap.get(key) ?? 0) + c._count._all);
    }

    // typeId|normalized parameter -> { total readings, first spelling seen in records }
    const countMap = new Map<string, { count: number; name: string }>();
    for (const c of counts) {
      const key = `${c.typeId}|${norm(c.parameter)}`;
      const prev = countMap.get(key);
      countMap.set(key, {
        count: (prev?.count ?? 0) + c._count._all,
        name: prev?.name ?? c.parameter.trim(),
      });
    }

    const masterUnit = new Map(masterParams.map((p) => [norm(p.name), p.unit]));

    const data = types
      .map((t) => {
        const params = new Map<
          string,
          { name: string; unit: string | null; standardMin: number | null; standardMax: number | null; recordCount: number }
        >();

        // 1) configured parameters (canonical name + unit + limits)
        for (const r of t.ranges) {
          const key = norm(r.parameterName);
          params.set(key, {
            name: r.parameterName.trim(),
            unit: r.unit ?? masterUnit.get(key) ?? null,
            standardMin: r.standardMin ?? null,
            standardMax: r.standardMax ?? null,
            recordCount: countMap.get(`${t.id}|${key}`)?.count ?? 0,
          });
        }

        // 2) parameters that have readings but no range configured for this unit
        for (const [k, v] of countMap) {
          const [typeId, key] = k.split("|");
          if (typeId !== t.id || params.has(key)) continue;
          params.set(key, {
            name: v.name,
            unit: masterUnit.get(key) ?? null,
            standardMin: null,
            standardMax: null,
            recordCount: v.count,
          });
        }

        return {
          typeId: t.id,
          name: t.name,
          code: t.code,
          categoryName: t.category.name,
          parameters: [...params.entries()]
            .map(([key, p]) => ({ ...p, periodCount: period ? periodMap.get(`${t.id}|${key}`) ?? 0 : null }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        };
      })
      .filter((u) => u.parameters.length > 0);

    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error: any) {
    console.error("GET analytics options error:", error);
    return NextResponse.json({ success: false, error: "Failed to load analytics options" }, { status: 500 });
  }
}