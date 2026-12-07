import { prisma } from "@/lib/prisma";
import {
  CUSTOM_ROW_PLACEHOLDER, DEFAULT_FORMAT, FormatConfig, RowCfg, autoLabel, buildDefaultFormat, isCalcRow, validateFormat,
} from "@/lib/reportFormatConfig";
import { matchRowParameter, linkRow, autoLinkConfig } from "@/lib/paramMatch";
import { ParamMap, ReportMonth, ResolvedFormat, resolveFormat, monthRangeUtc, hasReportRow } from "@/lib/dailyReport";

export const DAILY_KEY = "daily-testing";
const DAILY_NAME = "Daily Testing Report";
const DAILY_DESC = "Daily Wastewater quality workbook (one sheet per month: Balance, Disinfection, Aeration, Daily Efficiency and charts).";

type Param = { id: string; name: string; unit: string | null; createdAt?: Date };

// ---- seed: link every row to the matching Test Management parameter --------------------------
export function seedConfig(params: Param[]): FormatConfig {
  const cfg = buildDefaultFormat();
  for (const r of cfg.rows) {
    if (isCalcRow(r) || r.block === "sludge" || r.block === "flow" || r.block === "anoxic") continue;
    const hit = matchRowParameter(r, params);
    if (hit) linkRow(r, hit);
  }
  return cfg;
}

const today = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
};

async function allParams(): Promise<Param[]> {
  return prisma.testParameter.findMany({ select: { id: true, name: true, unit: true, createdAt: true }, orderBy: { createdAt: "asc" } });
}

/** the daily report format row (created with version 1 on first use) */
export async function ensureDailyFormat() {
  const found = await prisma.reportFormat.findUnique({ where: { key: DAILY_KEY } });
  if (found) return found;
  const params = await allParams();
  try {
    return await prisma.reportFormat.create({
      data: {
        key: DAILY_KEY, name: DAILY_NAME, description: DAILY_DESC,
        versions: { create: { version: 1, effectiveFrom: new Date(Date.UTC(2000, 0, 1)), config: seedConfig(params) as any, note: "Initial format (copy of the built-in layout)", createdBy: "system" } },
      },
    });
  } catch {
    // two requests raced to create it
    return (await prisma.reportFormat.findUnique({ where: { key: DAILY_KEY } }))!;
  }
}

type AutoCandidate = { parameterName: string; type: { id: string; name: string } };

/**
 * Parameters assigned to test units (Ranges / Standards page) that may need a report row.
 * Only the "Daily ..." categories belong to the daily report. If no category is called "daily" (the manager named it
 * differently), every category is used, so a new parameter is never silently skipped.
 */
async function loadAutoCandidates(): Promise<AutoCandidate[]> {
  const daily = await prisma.testCategory.findMany({ where: { name: { contains: "daily", mode: "insensitive" } }, select: { id: true } });
  return prisma.tankParameterConfig.findMany({
    where: daily.length ? { type: { categoryId: { in: daily.map((c) => c.id) } } } : {},
    select: { parameterName: true, type: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * A parameter that was newly assigned to a test unit gets its own row in the report ("Additional parameters" block)
 * automatically. Parameters that already have a row, and rows the manager deleted on purpose (cfg.autoSkip), are left
 * alone. Returns how many rows were added (the config is changed in place).
 */
export function addNewParameterRows(cfg: FormatConfig, params: Param[], configs: AutoCandidate[]): number {
  const byName = new Map(params.map((p) => [p.name.trim().toLowerCase(), p]));
  const pm: ParamMap = new Map(params.map((p) => [p.id, { name: p.name, unit: p.unit }]));
  const skip = new Set(cfg.autoSkip ?? []);
  let n = 0;
  for (const c of configs) {
    const p = byName.get(c.parameterName.trim().toLowerCase());
    if (!p) continue;
    const unit = c.type.name;
    if (skip.has(`${unit}|${p.id}`)) continue;
    if (cfg.rows.some((r) => r.custom && r.locLabel === unit && r.parameterId === p.id)) continue;
    if (hasReportRow(cfg, pm, unit, p.name)) continue;
    const id = `custom.a${p.id.replace(/[^a-z0-9]/g, "").slice(0, 8)}${c.type.id.replace(/[^a-z0-9]/g, "").slice(0, 6)}`;
    if (cfg.rows.some((r) => r.id === id)) continue;
    cfg.rows.push({
      id, row: CUSTOM_ROW_PLACEHOLDER, block: "custom", templateLabel: "Additional parameter", labelCell: "B",
      label: null, parameterId: p.id, keys: [], custom: true, auto: true, locLabel: unit,
    });
    n++;
  }
  return n;
}

/** current month in Sri Lanka time (the lab works on Colombo time) */
const currentMonth = (): ReportMonth => {
  const c = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return { year: c.getUTCFullYear(), month: c.getUTCMonth() + 1 };
};

/** the version a month is exported with: the last one (by "use from" date) that starts before the month ends */
function pickVersion<T extends { version: number; effectiveFrom: Date }>(versions: T[], ym: ReportMonth): T | undefined {
  if (versions.length === 0) return undefined;
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.version - b.version);
  const end = monthRangeUtc(ym).end.getTime();
  let pick = sorted[0];
  for (const v of sorted) if (v.effectiveFrom.getTime() < end) pick = v;
  return pick;
}

/**
 * Adds report rows for new parameters (safe to call any time). The rows go into BOTH the newest version (what the editor
 * shows) AND the version that the current month is exported with. These can be different versions when a version was saved
 * with an earlier "use from" date - before, only the newest was updated, so the export never showed the new parameter.
 * Returns how many rows were added.
 */
export async function syncNewParameters(): Promise<number> {
  try {
    await ensureDailyFormat();
    const f = await prisma.reportFormat.findUnique({ where: { key: DAILY_KEY }, include: { versions: true } });
    if (!f || f.versions.length === 0) return 0;
    const targets = new Map<string, (typeof f.versions)[number]>();
    const newest = f.versions.reduce((a, b) => (b.version > a.version ? b : a));
    targets.set(newest.id, newest);
    const inForce = pickVersion(f.versions, currentMonth());
    if (inForce) targets.set(inForce.id, inForce);

    const [params, candidates] = await Promise.all([allParams(), loadAutoCandidates()]);
    let total = 0;
    for (const v of targets.values()) {
      const cfg = parseConfig(v.config);
      const linked = autoLinkConfig(cfg, params, candidates.map((c) => ({ unit: c.type.name, parameter: c.parameterName })));
      const n = addNewParameterRows(cfg, params, candidates);
      if (n + linked > 0) {
        await prisma.reportFormatVersion.update({ where: { id: v.id }, data: { config: cfg as any } });
        total += n + linked;
      }
    }
    return total;
  } catch (e) {
    console.error("Adding new parameters to the report format failed:", e);
    return 0;
  }
}

export async function listFormats() {
  await ensureDailyFormat();
  const formats = await prisma.reportFormat.findMany({
    orderBy: { createdAt: "asc" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  return formats.map((f) => ({
    key: f.key, name: f.name, description: f.description,
    latestVersion: f.versions[0]?.version ?? 0,
    effectiveFrom: f.versions[0]?.effectiveFrom ?? null,
    updatedAt: f.versions[0]?.createdAt ?? f.updatedAt,
  }));
}

function parseConfig(raw: unknown): FormatConfig {
  const cfg = raw as FormatConfig;
  if (!cfg || cfg.schema !== 1 || !Array.isArray(cfg.rows)) return buildDefaultFormat();
  return cfg;
}

export async function getFormatDetail(key: string) {
  if (key === DAILY_KEY) { await ensureDailyFormat(); await syncNewParameters(); }
  const f = await prisma.reportFormat.findUnique({
    where: { key },
    include: { versions: { orderBy: { version: "desc" } } },
  });
  if (!f || f.versions.length === 0) return null;
  const params = await allParams();
  const latest = f.versions[0];
  const config = parseConfig(latest.config);
  const assigned = (await loadUnitParams().catch(() => [])).map((u) => ({ unit: u.unit, parameter: u.parameter }));
  // rows that are not linked yet are linked automatically (same name, long or short form)
  try {
    if (autoLinkConfig(config, params, assigned) > 0) await prisma.reportFormatVersion.update({ where: { id: latest.id }, data: { config: config as any } });
  } catch (e) { console.error("Auto-link failed:", e); }
  return {
    key: f.key, name: f.name, description: f.description,
    version: latest.version, effectiveFrom: latest.effectiveFrom, note: latest.note,
    config,
    versions: f.versions.map((v) => ({ id: v.id, version: v.version, effectiveFrom: v.effectiveFrom, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt })),
    parameters: params.map((p) => ({ id: p.id, name: p.name, unit: p.unit })),
    assigned,
  };
}

export type SavePatch = {
  rows?: { id: string; parameterId?: string | null; label?: string | null; hidden?: boolean; locLabel?: string }[];
  /** rows added from the editor (printed in the "Additional parameters" block) */
  addRows?: { id: string; parameterId: string; locLabel: string; label?: string | null }[];
  /** ids of additional rows to delete (built-in rows can never be removed) */
  removeRows?: string[];
  constants?: { key: string; value: number }[];
  standards?: { key: string; value: number }[];
  options?: { hideEmptyRows?: boolean; dateOffsetDays?: number };
  newVersion?: boolean;
  effectiveFrom?: string; // YYYY-MM-DD (new version only)
  note?: string;
};

/** merge the editor's changes onto the latest version. The structure (rows, formulas) can never be broken from the UI. */
export async function saveFormat(key: string, patch: SavePatch, by: string) {
  const f = await prisma.reportFormat.findUnique({ where: { key }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return { ok: false as const, status: 404, error: "Report format not found" };
  const latest = f.versions[0];
  const cfg = parseConfig(latest.config);

  for (const id of patch.removeRows ?? []) {
    const i = cfg.rows.findIndex((r) => r.id === id);
    if (i < 0) continue;
    if (!cfg.rows[i].custom) return { ok: false as const, status: 400, error: "Only additional rows can be deleted" };
    const gone = cfg.rows[i];
    if (gone.auto && gone.parameterId) cfg.autoSkip = [...new Set([...(cfg.autoSkip ?? []), `${gone.locLabel}|${gone.parameterId}`])];
    cfg.rows.splice(i, 1);
  }
  for (const a of patch.addRows ?? []) {
    if (!/^custom\.[a-z0-9]{3,20}$/.test(a.id) || cfg.rows.some((r) => r.id === a.id)) return { ok: false as const, status: 400, error: "Invalid new row" };
    const par = await prisma.testParameter.findUnique({ where: { id: a.parameterId }, select: { id: true } });
    if (!par) return { ok: false as const, status: 400, error: "Parameter of the new row no longer exists" };
    if (!a.locLabel?.trim()) return { ok: false as const, status: 400, error: "Choose a test unit for the new row" };
    if (cfg.autoSkip) cfg.autoSkip = cfg.autoSkip.filter((s) => s !== `${a.locLabel.trim()}|${a.parameterId}`);
    cfg.rows.push({
      id: a.id, row: CUSTOM_ROW_PLACEHOLDER, block: "custom", templateLabel: "Additional parameter", labelCell: "B",
      label: a.label?.trim() ? a.label.trim().slice(0, 120) : null, parameterId: a.parameterId, keys: [],
      custom: true, locLabel: a.locLabel.trim().slice(0, 120),
    });
  }

  if (patch.rows?.length) {
    const ids = [...new Set(patch.rows.map((r) => r.parameterId).filter((x): x is string => !!x))];
    const found = ids.length ? await prisma.testParameter.findMany({ where: { id: { in: ids } }, select: { id: true } }) : [];
    const okIds = new Set(found.map((p) => p.id));
    for (const pr of patch.rows) {
      const row = cfg.rows.find((r) => r.id === pr.id);
      if (!row && patch.removeRows?.includes(pr.id)) continue;
      if (!row) return { ok: false as const, status: 400, error: `Unknown row ${pr.id}` };
      if (pr.parameterId !== undefined && !isCalcRow(row)) {
        if (pr.parameterId && !okIds.has(pr.parameterId)) return { ok: false as const, status: 400, error: `Parameter for "${row.templateLabel}" no longer exists` };
        const next = pr.parameterId || null;
        if (next !== row.parameterId) {
          row.keys = []; // re-linked: the old name aliases must not match any more
          if (next === null) row.noAutoLink = true; else delete row.noAutoLink; // "Not linked" is a deliberate choice
        }
        row.parameterId = next;
      }
      if (pr.label !== undefined) row.label = pr.label && pr.label.trim() ? pr.label.trim().slice(0, 120) : null;
      if (pr.hidden !== undefined) row.hidden = !!pr.hidden;
      if (pr.locLabel !== undefined && row.custom && pr.locLabel.trim()) row.locLabel = pr.locLabel.trim().slice(0, 120);
    }
  }
  for (const c of patch.constants ?? []) {
    const t = cfg.constants.find((x) => x.key === c.key);
    if (t) t.value = Number(c.value);
  }
  for (const c of patch.standards ?? []) {
    const t = cfg.standards.find((x) => x.key === c.key);
    if (t) t.value = Number(c.value);
  }
  if (patch.options?.hideEmptyRows !== undefined) cfg.hideEmptyRows = !!patch.options.hideEmptyRows;
  if (patch.options?.dateOffsetDays !== undefined) {
    const n = Math.trunc(Number(patch.options.dateOffsetDays));
    if (!Number.isFinite(n) || n < -5 || n > 5) return { ok: false as const, status: 400, error: "Date offset must be between -5 and 5 days" };
    cfg.dateOffsetDays = n;
  }

  // two rows must not read the same parameter in the same block
  const seen = new Map<string, string>();
  for (const r of cfg.rows) {
    if (!r.parameterId) continue;
    const k = `${r.block}|${r.custom ? r.locLabel : ""}|${r.idx ?? 0}|${r.parameterId}`;
    const nm = r.label || r.templateLabel;
    if (seen.has(k)) return { ok: false as const, status: 400, error: `"${nm}" and "${seen.get(k)}" use the same parameter` };
    seen.set(k, nm);
  }
  const errs = validateFormat(cfg);
  if (errs.length) return { ok: false as const, status: 400, error: errs[0] };

  const note = patch.note?.trim().slice(0, 200) || null;
  if (patch.newVersion) {
    const eff = patch.effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(patch.effectiveFrom) ? new Date(`${patch.effectiveFrom}T00:00:00Z`) : today();
    const created = await prisma.reportFormatVersion.create({
      data: { formatId: f.id, version: latest.version + 1, effectiveFrom: eff, config: cfg as any, note, createdBy: by },
    });
    return { ok: true as const, version: created.version };
  }
  await prisma.reportFormatVersion.update({ where: { id: latest.id }, data: { config: cfg as any, ...(note ? { note } : {}) } });
  return { ok: true as const, version: latest.version };
}

/** "Reset to default": a NEW version built from the built-in layout (history is kept) */
export async function resetFormat(key: string, by: string, effectiveFrom?: string) {
  const f = await prisma.reportFormat.findUnique({ where: { key }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return null;
  const eff = effectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) ? new Date(`${effectiveFrom}T00:00:00Z`) : today();
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: eff, config: seedConfig(await allParams()) as any, note: "Reset to default", createdBy: by },
  });
  return created.version;
}

/** copy an older version forward as a new version */
export async function restoreVersion(key: string, versionId: string, by: string) {
  const f = await prisma.reportFormat.findUnique({ where: { key }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const src = await prisma.reportFormatVersion.findUnique({ where: { id: versionId } });
  if (!f || !f.versions[0] || !src || src.formatId !== f.id) return null;
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: today(), config: src.config as any, note: `Restored from version ${src.version}`, createdBy: by },
  });
  return created.version;
}

/**
 * Every parameter assigned to a test unit, with its category. The report builder gives each of them a row, so a parameter that
 * was typed on the Ranges page (and is not in Test Management) still shows up in the downloaded report.
 * Same category rule as loadAutoCandidates: "Daily ..." categories, or all categories when none is called "daily".
 */
async function loadUnitParams(): Promise<NonNullable<ResolvedFormat["unitParams"]>> {
  const rows = await prisma.tankParameterConfig.findMany({
    select: { parameterName: true, createdAt: true, type: { select: { name: true, category: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const all = rows.map((r) => ({ unit: r.type.name, parameter: r.parameterName.trim(), category: r.type.category.name, createdAt: r.createdAt }));
  const daily = all.filter((r) => /daily/i.test(r.category));
  return daily.length ? daily : all;
}

/** version in force at the end of a month, as a ready-to-use format for the sheet builder */
export async function makeResolver(key: string = DAILY_KEY): Promise<(ym: ReportMonth) => ResolvedFormat> {
  try {
    if (key === DAILY_KEY) { await ensureDailyFormat(); await syncNewParameters(); }
    const f = await prisma.reportFormat.findUnique({ where: { key }, include: { versions: { orderBy: { effectiveFrom: "asc" } } } });
    const params = await allParams();
    const pm: ParamMap = new Map(params.map((p) => [p.id, { name: p.name, unit: p.unit }]));
    const versions = f?.versions ?? [];
    const unitParams = await loadUnitParams().catch((e) => { console.error("Unit parameters could not be loaded:", e); return []; });
    return (ym: ReportMonth) => {
      const pick = pickVersion(versions, ym);
      const fmt = pick ? resolveFormat(parseConfig(pick.config), pm) : resolveFormat(DEFAULT_FORMAT, pm);
      return { ...fmt, unitParams };
    };
  } catch (e) {
    console.error("Report format could not be loaded, using the built-in layout:", e);
    return () => resolveFormat(DEFAULT_FORMAT);
  }
}

/** report formats whose LATEST version reads this parameter (used to warn before a delete) */
export async function formatsUsingParameter(parameterId: string): Promise<{ format: string; rows: string[] }[]> {
  const formats = await prisma.reportFormat.findMany({ include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const out: { format: string; rows: string[] }[] = [];
  for (const f of formats) {
    const v = f.versions[0];
    if (!v) continue;
    const rows = parseConfig(v.config).rows.filter((r) => r.parameterId === parameterId).map((r) => r.label || r.templateLabel);
    if (rows.length) out.push({ format: f.name, rows });
  }
  return out;
}

export type { RowCfg };