import { prisma } from "@/lib/prisma";
import {
  DEFAULT_MICROBE_FORMAT, MICROBE_REPORT_KEY, sanitizeMicrobeFormat, validateMicrobeFormat,
  type MicrobeReportFormat, type OrganismInfo,
} from "@/lib/microbeReportFormat";
import { findRow, monthRangeUtc, type ReportMonth, type ReportRecord } from "@/lib/dailyReport";
import { makeResolver } from "@/lib/reportFormatStore";
import type { DailyFigures, DayFigures, MicrobeSampleRow, MonthInput } from "@/lib/microbeReport";

/**
 * Database side of the Microorganism report format.
 * Uses the same ReportFormat / ReportFormatVersion tables as the Daily Testing and Private Sample formats
 * (key "microorganism-record"), so NO database migration is needed.
 */

const NAME = "Microorganism Report";
const DESC = "Microorganism record (counts, %, SV30, MLSS, MLVSS, SVI, F/M per tank, one sheet per month).";
const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const todayUtc = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
};
const parseDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : todayUtc());
const pad = (n: number) => String(n).padStart(2, "0");

/** the format row (created with version 1 = the built-in layout, on first use) */
export async function ensureMicrobeFormat() {
  const found = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY } });
  if (found) return found;
  try {
    return await prisma.reportFormat.create({
      data: {
        key: MICROBE_REPORT_KEY, name: NAME, description: DESC,
        versions: { create: { version: 1, effectiveFrom: new Date(Date.UTC(2000, 0, 1)), config: DEFAULT_MICROBE_FORMAT as any, note: "Initial format (layout of the Microorganism record workbook)", createdBy: "system" } },
      },
    });
  } catch {
    return (await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY } }))!; // two requests raced to create it
  }
}

/** every microorganism, with the order of its category (the report groups columns like "Protozoa" / "Metozoa") */
export async function loadOrganisms(): Promise<OrganismInfo[]> {
  const [orgs, cats] = await Promise.all([
    prisma.microorganism.findMany({ include: { category: true }, orderBy: { createdAt: "asc" } }),
    prisma.microbeCategory.findMany({ orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);
  const order = new Map(cats.map((c, i) => [c.id, i]));
  return orgs.map((o) => ({
    id: o.id, name: o.name, isActive: o.isActive, category: o.category.name,
    categoryOrder: order.get(o.categoryId) ?? 999, created: o.createdAt.getTime(),
  }));
}

/** what the editor loads: latest version + history + the organisms and sample points that exist */
export async function getMicrobeDetail() {
  await ensureMicrobeFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY }, include: { versions: { orderBy: { version: "desc" } } } });
  if (!f || f.versions.length === 0) return null;
  const latest = f.versions[0];
  const [organisms, points] = await Promise.all([
    loadOrganisms(),
    prisma.microbeSample.findMany({ distinct: ["samplePoint"], select: { samplePoint: true }, orderBy: { samplePoint: "asc" } }),
  ]);
  return {
    key: f.key, name: f.name, description: f.description,
    version: latest.version, effectiveFrom: latest.effectiveFrom, note: latest.note,
    config: sanitizeMicrobeFormat(latest.config),
    versions: f.versions.map((v) => ({ id: v.id, version: v.version, effectiveFrom: v.effectiveFrom, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt })),
    organisms,
    points: points.map((p) => p.samplePoint),
  };
}

export type MicrobeSavePatch = {
  config: Partial<MicrobeReportFormat>;
  newVersion?: boolean;
  effectiveFrom?: string; // YYYY-MM-DD (new version only)
  note?: string;
};

export async function saveMicrobeFormat(patch: MicrobeSavePatch, by: string) {
  await ensureMicrobeFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return { ok: false as const, status: 404, error: "Report format not found" };
  const latest = f.versions[0];
  const was = sanitizeMicrobeFormat(latest.config);
  const cfg = sanitizeMicrobeFormat({ ...was, ...(patch.config ?? {}) }, was);
  const errs = validateMicrobeFormat(cfg);
  if (errs.length) return { ok: false as const, status: 400, error: errs[0] };
  const note = patch.note?.trim().slice(0, 200) || null;
  if (patch.newVersion) {
    const created = await prisma.reportFormatVersion.create({
      data: { formatId: f.id, version: latest.version + 1, effectiveFrom: parseDate(patch.effectiveFrom), config: cfg as any, note, createdBy: by },
    });
    return { ok: true as const, version: created.version };
  }
  await prisma.reportFormatVersion.update({ where: { id: latest.id }, data: { config: cfg as any, ...(note ? { note } : {}) } });
  return { ok: true as const, version: latest.version };
}

/** "Reset to default": a NEW version with the built-in layout (history is kept) */
export async function resetMicrobeFormat(by: string, effectiveFrom?: string) {
  await ensureMicrobeFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return null;
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: parseDate(effectiveFrom), config: DEFAULT_MICROBE_FORMAT as any, note: "Reset to default", createdBy: by },
  });
  return created.version;
}

/** copy an older version forward as a new version */
export async function restoreMicrobeVersion(versionId: string, by: string) {
  const f = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const src = await prisma.reportFormatVersion.findUnique({ where: { id: versionId } });
  if (!f || !f.versions[0] || !src || src.formatId !== f.id) return null;
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: todayUtc(), config: sanitizeMicrobeFormat(src.config) as any, note: `Restored from version ${src.version}`, createdBy: by },
  });
  return created.version;
}

/** the version a month is exported with: the last one (by "use from" date) that starts before the month ends */
export async function makeMicrobeResolver(): Promise<(ym: ReportMonth) => MicrobeReportFormat> {
  try {
    await ensureMicrobeFormat();
    const f = await prisma.reportFormat.findUnique({ where: { key: MICROBE_REPORT_KEY }, include: { versions: true } });
    const versions = [...(f?.versions ?? [])].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.version - b.version);
    return (ym) => {
      if (versions.length === 0) return DEFAULT_MICROBE_FORMAT;
      const end = Date.UTC(ym.year, ym.month, 1);
      let pick = versions[0];
      for (const v of versions) if (v.effectiveFrom.getTime() < end) pick = v;
      return sanitizeMicrobeFormat(pick.config);
    };
  } catch (e) {
    console.error("Microorganism report format could not be loaded, using the built-in layout:", e);
    return () => DEFAULT_MICROBE_FORMAT;
  }
}

// ---------- data for the report ----------
const IDS = ["aer.sv30.1", "aer.sv30.2", "aer.mlss.1", "aer.mlss.2", "bal.bod5", "flow"] as const;

/**
 * SV30 / MLSS (per tank), BOD5 and flow of every day of a month, taken from the Daily Testing results.
 * The same matching as the Daily Testing report is used (findRow), so a row linked to a parameter in
 * Manage Report Formats > Daily Testing is found here as well. The latest result of a day wins.
 */
async function loadDailyFigures(ym: ReportMonth, resolveDaily: Awaited<ReturnType<typeof makeResolver>>): Promise<DailyFigures> {
  const fmt = resolveDaily(ym);
  const idOfRow = new Map<number, string>();
  for (const r of fmt.cfg.rows) if (!r.custom && (IDS as readonly string[]).includes(r.id)) idOfRow.set(r.row, r.id);

  const { start, end } = monthRangeUtc(ym);
  const records = await prisma.testRecord.findMany({
    where: { createdAt: { gte: start, lt: end } },
    select: { parameter: true, value: true, unit: true, createdAt: true, tankNo: true, type: { select: { name: true, category: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });

  const latest = new Map<string, number>(); // `${rowId}|${day}` -> value (records are oldest first, so the last one wins)
  for (const r of records) {
    const rec: ReportRecord = {
      parameter: r.parameter, value: r.value, unit: r.unit, createdAt: r.createdAt, tankNo: r.tankNo,
      type: r.type ? { name: r.type.name, category: r.type.category ? { name: r.type.category.name } : null } : null,
    };
    const row = findRow(rec, fmt);
    const id = row === null ? undefined : idOfRow.get(row);
    if (!id) continue;
    const day = new Date(r.createdAt.getTime() + COLOMBO_OFFSET_MS).toISOString().slice(0, 10);
    latest.set(`${id}|${day}`, r.value);
  }

  const out: DailyFigures = new Map();
  for (const key of latest.keys()) {
    const day = key.slice(key.indexOf("|") + 1);
    if (out.has(day)) continue;
    const v = (id: string) => latest.get(`${id}|${day}`) ?? null;
    const figures: DayFigures = {
      sv30: [v("aer.sv30.1"), v("aer.sv30.2")],
      mlss: [v("aer.mlss.1"), v("aer.mlss.2")],
      bod5: v("bal.bod5"),
      flow: v("flow"),
    };
    out.set(day, figures);
  }
  return out;
}

/**
 * Everything the Excel builders need. month = null -> the whole year (only months that have samples).
 * Returns an empty list when there is no sample in the period.
 */
export async function loadMicrobeInputs(year: number, month: number | null, point?: string | null): Promise<MonthInput[]> {
  const months = month ? [month] : Array.from({ length: 12 }, (_, i) => i + 1);
  const from = month ? `${year}-${pad(month)}-01` : `${year}-01-01`;
  const to = month ? `${year}-${pad(month)}-31` : `${year}-12-31`;

  const [samples, organisms, resolveFmt, resolveDaily] = await Promise.all([
    prisma.microbeSample.findMany({ where: { date: { gte: from, lte: to } }, include: { counts: true }, orderBy: [{ date: "asc" }, { samplePoint: "asc" }] }),
    loadOrganisms(),
    makeMicrobeResolver(),
    makeResolver(),
  ]);

  // point = undefined / null -> every sample point; a string (may be "") -> only that sample point
  const norm = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  const wanted = point === undefined || point === null ? null : norm(point);

  const out: MonthInput[] = [];
  for (const m of months) {
    const prefix = `${year}-${pad(m)}-`;
    const rows: MicrobeSampleRow[] = samples
      .filter((s) => s.date.startsWith(prefix) && (wanted === null || norm(s.samplePoint) === wanted))
      .map((s) => ({ date: s.date, point: s.samplePoint, counts: Object.fromEntries(s.counts.map((c) => [c.organismId, c.count])) }));
    if (rows.length === 0) continue;
    const ym = { year, month: m };
    out.push({ year, month: m, fmt: resolveFmt(ym), samples: rows, organisms, daily: await loadDailyFigures(ym, resolveDaily) });
  }
  return out;
}

/** what the filters on Reports & Exports offer: the years / months that have samples and the sample points used */
export async function loadMicrobeFilterOptions() {
  const rows = await prisma.microbeSample.findMany({ select: { date: true, samplePoint: true } });
  const byYear = new Map<number, Set<number>>();
  const points = new Set<string>();
  for (const r of rows) {
    const y = Number(r.date.slice(0, 4)), mo = Number(r.date.slice(5, 7));
    if (!Number.isInteger(y) || !Number.isInteger(mo)) continue;
    if (!byYear.has(y)) byYear.set(y, new Set());
    byYear.get(y)!.add(mo);
    points.add(r.samplePoint);
  }
  return {
    periods: [...byYear.entries()].sort((a, b) => b[0] - a[0]).map(([year, ms]) => ({ year, months: [...ms].sort((a, b) => a - b) })),
    points: [...points].sort((a, b) => a.localeCompare(b)).map((p) => ({ value: p, label: p || "No sample point" })),
  };
}