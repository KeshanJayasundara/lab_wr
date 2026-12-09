/**
 * Microorganism REPORT format (pure data + helpers, no database access, safe for browser and server).
 *
 * Describes how the "Microorganism record" Excel (one sheet per month, tank blocks side by side) and the
 * "Microorganisms Full Count" Excel are laid out:
 *   - which microorganism columns are printed, in which order and under which name
 *   - which sample points (tanks) get a block, and the title of each block
 *   - which "other characteristics" columns are printed (SV30, MLSS, MLVSS, SVI, F/M, Sludge load, Flow, BOD5)
 *   - the constants used by the formulas (MLVSS factor, tank volume, flow split)
 *   - the wording of the Full Count sheet
 *
 * It is stored in the same ReportFormat / ReportFormatVersion tables as the other report formats
 * (key "microorganism-record", versioned), so NO database migration is needed.
 * DEFAULT_MICROBE_FORMAT reproduces the layout of the sample workbooks (Microorganism record 2026 / Full Count).
 */

export const MICROBE_REPORT_KEY = "microorganism-record";

export type CharKey = "sv30" | "mlss" | "mlvss" | "svi" | "fm" | "sl" | "flow" | "bod5";

export type CharDef = {
  key: CharKey;
  label: string;
  /** columns that must also be printed, because this one is a formula over them */
  needs: CharKey[];
  /** where the value comes from (shown in the editor) */
  source: string;
};

/** the "Other Characteristics" columns, in the order they are printed */
export const CHAR_DEFS: CharDef[] = [
  { key: "sv30", label: "SV₃₀(%)", needs: [], source: "Daily Testing - Aeration tank SV30" },
  { key: "mlss", label: "MLSS (mg/l)", needs: [], source: "Daily Testing - Aeration tank MLSS" },
  { key: "mlvss", label: "MLVSS (mg/l)", needs: ["mlss"], source: "MLSS × MLVSS factor" },
  { key: "svi", label: "SVI", needs: ["sv30", "mlss"], source: "SV30 ÷ MLSS × 10000" },
  { key: "fm", label: "F/M ratio", needs: ["mlvss", "flow", "bod5"], source: "((BOD₅ ÷ flow split) × flow) ÷ (MLVSS × tank volume)" },
  { key: "sl", label: "Sludge Load ((BOD₅mg/l)/MLSS (mg/l))", needs: ["mlss", "bod5"], source: "BOD₅ ÷ MLSS" },
  { key: "flow", label: "Flow rate (m³/day)", needs: [], source: "Daily Testing - Flow rate (printed once, in the last tank block)" },
  { key: "bod5", label: "BOD₅ (mg/l)", needs: [], source: "Daily Testing - Balance tank BOD5 (printed once, in the last tank block)" },
];

export type OrganismCfg = { id: string; label: string | null; hidden: boolean };
export type PointCfg = { name: string; title: string | null; tankNo: 1 | 2 | null; hidden: boolean };
export type CharCfg = { key: CharKey; label: string; show: boolean };

export type MicrobeReportFormat = {
  schema: 3;
  kind: "microbe";
  /** column order + names. Organisms that are not listed follow automatically (new organisms appear by themselves) */
  organisms: OrganismCfg[];
  /** sample points = tank blocks. Sample points that are not listed follow automatically */
  points: PointCfg[];
  characteristics: CharCfg[];
  showPercentRow: boolean;
  showAverageRow: boolean;
  /** MLVSS = MLSS × factor (one factor per aeration tank) */
  mlvssFactor1: number;
  mlvssFactor2: number;
  tankVolume: number;
  flowSplit: number;
  fullCount: {
    title: string;
    dateLabel: string;
    moLabel: string;
    mlvssLabel: string;
    fmLabel: string;
    sviLabel: string;
  };
};

export const DEFAULT_MICROBE_FORMAT: MicrobeReportFormat = {
  schema: 3,
  kind: "microbe",
  organisms: [],
  points: [],
  characteristics: CHAR_DEFS.map((c) => ({ key: c.key, label: c.label, show: true })),
  showPercentRow: true,
  showAverageRow: true,
  mlvssFactor1: 0.81,
  mlvssFactor2: 0.82,
  tankVolume: 1600,
  flowSplit: 2,
  fullCount: {
    title: "Microorganisms Full Count",
    dateLabel: "Date",
    moLabel: "MO Full count",
    mlvssLabel: "MLVSS",
    fmLabel: "F/M",
    sviLabel: "SVI",
  },
};

// ---------- sanitising ----------
const str = (v: unknown, fallback: string, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : fallback);
const num = (v: unknown, fallback: number) => {
  if (typeof v !== "number" && !(typeof v === "string" && v.trim() !== "")) return fallback; // null / "" must not become 0
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** a config coming from the database or the editor -> a complete, safe MicrobeReportFormat (missing parts fall back to the default) */
export function sanitizeMicrobeFormat(raw: unknown, base: MicrobeReportFormat = DEFAULT_MICROBE_FORMAT): MicrobeReportFormat {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const out: MicrobeReportFormat = JSON.parse(JSON.stringify(base));
  out.schema = 3; out.kind = "microbe";

  if (Array.isArray(r.organisms)) {
    const seen = new Set<string>();
    out.organisms = [];
    for (const o of r.organisms.slice(0, 500)) {
      const id = typeof o?.id === "string" ? o.id : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const label = str(o.label, "", 80);
      out.organisms.push({ id, label: label || null, hidden: !!o.hidden });
    }
  }
  if (Array.isArray(r.points)) {
    const seen = new Set<string>();
    out.points = [];
    for (const p of r.points.slice(0, 50)) {
      const name = typeof p?.name === "string" ? p.name.trim().replace(/\s+/g, " ").slice(0, 80) : "";
      if (typeof p?.name !== "string" || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      const title = str(p.title, "", 80);
      out.points.push({ name, title: title || null, tankNo: p.tankNo === 1 || p.tankNo === 2 ? p.tankNo : null, hidden: !!p.hidden });
    }
  }
  if (Array.isArray(r.characteristics)) {
    out.characteristics = CHAR_DEFS.map((d) => {
      const f = r.characteristics.find((c: any) => c?.key === d.key);
      const was = base.characteristics.find((c) => c.key === d.key);
      return { key: d.key, label: str(f?.label, was?.label ?? d.label, 80) || d.label, show: bool(f?.show, was?.show ?? true) };
    });
  }
  out.showPercentRow = bool(r.showPercentRow, base.showPercentRow);
  out.showAverageRow = bool(r.showAverageRow, base.showAverageRow);
  out.mlvssFactor1 = num(r.mlvssFactor1, base.mlvssFactor1);
  out.mlvssFactor2 = num(r.mlvssFactor2, base.mlvssFactor2);
  out.tankVolume = num(r.tankVolume, base.tankVolume);
  out.flowSplit = num(r.flowSplit, base.flowSplit);

  const fc = (r.fullCount && typeof r.fullCount === "object" ? r.fullCount : {}) as Record<string, unknown>;
  for (const k of Object.keys(base.fullCount) as (keyof MicrobeReportFormat["fullCount"])[]) {
    out.fullCount[k] = str(fc[k], base.fullCount[k], 80) || base.fullCount[k];
  }
  return out;
}

/** problems that must stop a save (empty = ok) */
export function validateMicrobeFormat(f: MicrobeReportFormat): string[] {
  const errs: string[] = [];
  const shown = new Set(f.characteristics.filter((c) => c.show).map((c) => c.key));
  for (const d of CHAR_DEFS) {
    if (!shown.has(d.key)) continue;
    const missing = d.needs.filter((k) => !shown.has(k)).map((k) => CHAR_DEFS.find((x) => x.key === k)!.label);
    if (missing.length) errs.push(`"${d.label}" needs ${missing.join(", ")} to be shown too (it is calculated from them)`);
  }
  if (!(f.mlvssFactor1 > 0 && f.mlvssFactor1 <= 1)) errs.push("MLVSS factor (tank 1) must be more than 0 and at most 1");
  if (!(f.mlvssFactor2 > 0 && f.mlvssFactor2 <= 1)) errs.push("MLVSS factor (tank 2) must be more than 0 and at most 1");
  if (!(f.tankVolume > 0)) errs.push("Aeration tank volume must be greater than 0");
  if (!(f.flowSplit > 0)) errs.push("Flow split must be greater than 0");
  return errs;
}

// ---------- ordering (shared by the editor and the Excel builder, so both always agree) ----------
export type OrganismInfo = { id: string; name: string; isActive: boolean; category: string; categoryOrder: number; created: number };
export type ColumnInfo = OrganismInfo & { label: string; hidden: boolean };

/**
 * Organisms in report order. Listed ones keep the order and names of the format; organisms that are not listed
 * (added later in Microorganism Management) are put after the last organism of their own category.
 */
export function orderOrganisms(cfg: MicrobeReportFormat, all: OrganismInfo[]): ColumnInfo[] {
  const byId = new Map(all.map((o) => [o.id, o]));
  const seen = new Set<string>();
  const out: ColumnInfo[] = [];
  // The per-organism order / names / hide settings are no longer editable (the editor section was removed), so the stored ones are ignored:
  // columns follow Microorganism Management (category order, then the order they were added) and use the organism's own name.
  for (const e of [] as typeof cfg.organisms) {
    const o = byId.get(e.id);
    if (!o || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({ ...o, label: e.label?.trim() || o.name, hidden: e.hidden });
  }
  const rest = all
    .filter((o) => !seen.has(o.id))
    .sort((a, b) => a.categoryOrder - b.categoryOrder || a.created - b.created || a.name.localeCompare(b.name));
  for (const o of rest) {
    let at = -1;
    out.forEach((x, i) => { if (x.category === o.category) at = i; });
    const col: ColumnInfo = { ...o, label: o.name, hidden: false };
    if (at >= 0) out.splice(at + 1, 0, col); else out.push(col);
  }
  return out;
}

export type PointInfo = { name: string; title: string; tankNo: 1 | 2 | null; hidden: boolean; configured: boolean };

/** "Aeration Tank 02" -> 2, "Aeration Tank 1" -> 1, anything else -> null (no Daily Testing data is looked up) */
export function tankNoOf(point: string): 1 | 2 | null {
  const m = point.replace(/\([^)]*\)/g, " ").trim().match(/(?:^|[\s\-_#])0?([12])\s*$/);
  return m ? (parseInt(m[1], 10) as 1 | 2) : null;
}

export const pointTitle = (name: string) => name || "Microorganisms";

/** sample points in report order: the format's own order first, then the others alphabetically */
export function resolvePoints(cfg: MicrobeReportFormat, found: string[]): PointInfo[] {
  const out: PointInfo[] = [];
  const seen = new Set<string>();
  const key = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  for (const p of cfg.points) {
    if (seen.has(key(p.name))) continue;
    seen.add(key(p.name));
    out.push({ name: p.name, title: p.title?.trim() || pointTitle(p.name), tankNo: p.tankNo ?? tankNoOf(p.name), hidden: p.hidden, configured: true });
  }
  for (const n of [...found].sort((a, b) => a.localeCompare(b))) {
    if (seen.has(key(n))) continue;
    seen.add(key(n));
    out.push({ name: n, title: pointTitle(n), tankNo: tankNoOf(n), hidden: false, configured: false });
  }
  return out;
}

export const charLabel = (cfg: MicrobeReportFormat, key: CharKey) =>
  cfg.characteristics.find((c) => c.key === key)?.label || CHAR_DEFS.find((d) => d.key === key)!.label;
export const charShown = (cfg: MicrobeReportFormat, key: CharKey) => !!cfg.characteristics.find((c) => c.key === key)?.show;