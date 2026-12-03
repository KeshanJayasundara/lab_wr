/**
 * Report-format configuration (pure data + helpers, no database access).
 *
 * A "format" describes how the Daily Wastewater Quality workbook is laid out:
 *   - which parameter feeds which row (linked by parameter id, not by name)
 *   - the label shown on each row (empty = follow the parameter name + unit)
 *   - the constants used by the formulas (MLVSS factor, tank volume ...)
 *   - the standard / limit lines used by the charts
 *
 * The default below reproduces EXACTLY what lib/dailyReport.ts used to have hard-coded,
 * so the export of an untouched format is identical to the old export.
 */

import { formatChem } from "./chemFormat";

export type BlockKey = "balance" | "disinfection" | "anoxic" | "aeration" | "sediment" | "sludge" | "flow" | "efficiency" | "custom";

export type BlockCfg = {
  key: BlockKey;
  title: string;
  /** regular expression source, tested (case-insensitive) against the Test Unit name */
  locPattern: string;
  /** row that holds the "Time" of the sample for this block */
  timeRow?: number;
};

export type RowCfg = {
  /** stable id used by formulas / links, e.g. "bal.nh4" - never changes */
  id: string;
  /** worksheet row (layout is fixed in this phase) */
  row: number;
  block: BlockKey;
  /** label that is printed in the template (display only, used by the editor) */
  templateLabel: string;
  /** which column carries the label in the worksheet (null = label cannot be overridden) */
  labelCell: "B" | "C" | null;
  /** optional "Report label": empty = follow the linked parameter (name + unit) */
  label: string | null;
  /** link to Test Management > Parameter (TestParameter.id) */
  parameterId: string | null;
  /** extra name aliases used to recognise records (fallback when nothing is linked) */
  keys: string[];
  /** sample number (Tank 1 / Tank 2) for rows that exist twice */
  idx?: 1 | 2;
  /** calculated row: formula with {rowId} / {CONSTANT} tokens */
  formula?: string;
  /** efficiency row: (in - out) / in * 100 */
  eff?: { inId: string; outId: string };
  hidden?: boolean;
  /** row added by the manager (printed in the "Additional parameters" block below the charts) */
  custom?: boolean;
  /** custom row that was added automatically because a new parameter was assigned to a test unit */
  auto?: boolean;
  /** the manager chose "Not linked" on purpose: automatic linking must leave this row alone */
  noAutoLink?: boolean;
  /** custom rows only: Test Unit name the parameter is read from (e.g. "Balance Tank") */
  locLabel?: string;
};

/** custom rows have no fixed worksheet row: the sheet builder places them below the charts (see dailyReport.ts) */
export const CUSTOM_ROW_PLACEHOLDER = 0;

export type ConstantCfg = { key: string; label: string; value: number; unit?: string; help?: string };
export type StandardCfg = { key: string; label: string; /** worksheet column of the chart-data table */ col: number; value: number };

export type FormatConfig = {
  schema: 1;
  /** hide rows that have no test at all in the month */
  hideEmptyRows: boolean;
  /** the Disinfection "Date" row = test day + this many days */
  dateOffsetDays: number;
  disinfectionDateRow: number;
  blocks: BlockCfg[];
  rows: RowCfg[];
  /** "Test unit|parameterId" pairs the manager deleted on purpose: automatic adding must not bring them back */
  autoSkip?: string[];
  constants: ConstantCfg[];
  standards: StandardCfg[];
};

const COMMON = (p: string, start: number, block: BlockKey, title: string): RowCfg[] => {
  const mk = (n: number, id: string, templateLabel: string, keys: string[]): RowCfg => ({
    id: `${p}.${id}`, row: start + n, block, templateLabel, labelCell: "B", label: null, parameterId: null, keys,
  });
  return [
    mk(1, "temp", "Temprature (°C)", ["temprature", "temperature", "temp"]),
    mk(2, "ph", "pH", ["ph"]),
    mk(3, "do", "DO (mg/L)", ["do", "dissolvedoxygen"]),
    mk(4, "nh4", title === "Balance" ? "Ammonical Nitrogen (mg/L)" : "Ammonical Nitrogen (mg/L)", ["ammonia", "ammonianitrogen", "nh4n", "nh3n", "nh4"]),
    mk(5, "tss", "TSS (mg/L)", ["tss", "totalsuspendedsolids"]),
    mk(6, "cod", "COD (mg/L)", ["cod"]),
    mk(7, "bod5", "BOD5 (mg/L)", ["bod5", "bod"]),
    mk(8, "ec", title === "Balance" ? "EC (μS/cm)" : "Electrical Conductivity (μS/cm)", ["ec", "conductivity", "electricalconductivity"]),
  ];
};

export function buildDefaultFormat(): FormatConfig {
  const rows: RowCfg[] = [
    // ---- Balance (rows 5-16; row 4 = time) ----
    ...COMMON("bal", 4, "balance", "Balance"),
    { id: "bal.s2", row: 13, block: "balance", templateLabel: "Sulfide(S²⁻) (mg/l)", labelCell: "B", label: null, parameterId: null, keys: ["s2", "sulphide", "sulfide"] },
    { id: "bal.tn", row: 14, block: "balance", templateLabel: "Total Nitrogen (mg/l)", labelCell: "B", label: null, parameterId: null, keys: ["totaln", "tn", "totalnitrogen"] },
    { id: "bal.tp", row: 15, block: "balance", templateLabel: "Total Phosporus(mg/l)", labelCell: "B", label: null, parameterId: null, keys: ["totalpo43", "totalpo4", "totalphosphate", "totalphosphorus"] },
    { id: "bal.og", row: 16, block: "balance", templateLabel: "Oil & Grease (mg/ l)", labelCell: "B", label: null, parameterId: null, keys: ["oilgrease", "oilandgrease", "og"] },

    // ---- Disinfection tank (rows 20-39; row 19 = time) ----
    ...COMMON("dis", 19, "disinfection", "Disinfection Tank"),
    { id: "dis.tcl", row: 28, block: "disinfection", templateLabel: "Total Residual Chlorine (mg/l)", labelCell: "B", label: null, parameterId: null, keys: ["totalchlorine"] },
    { id: "dis.rcl", row: 29, block: "disinfection", templateLabel: "Residual Chlorine (mg/L)", labelCell: "B", label: null, parameterId: null, keys: ["residualchlorine", "resichlorine", "freechlorine"] },
    { id: "dis.fcoli", row: 30, block: "disinfection", templateLabel: "Fe.colifm (per 100ml)", labelCell: "B", label: null, parameterId: null, keys: ["fecolifm", "fecalcoliform", "faecalcoliform", "fcoliform", "ecoli"] },
    { id: "dis.col436", row: 31, block: "disinfection", templateLabel: "Red 436", labelCell: "C", label: null, parameterId: null, keys: ["color436", "colour436", "red436"] },
    { id: "dis.col525", row: 32, block: "disinfection", templateLabel: "Yellow 525", labelCell: "C", label: null, parameterId: null, keys: ["color525", "colour525", "yellow525"] },
    { id: "dis.col620", row: 33, block: "disinfection", templateLabel: "Blue 620", labelCell: "C", label: null, parameterId: null, keys: ["color620", "colour620", "blue620"] },
    { id: "dis.no2", row: 34, block: "disinfection", templateLabel: "Nitrite(NO₂⁻ )(mg/l)", labelCell: "C", label: null, parameterId: null, keys: ["no2", "nitrite"] },
    { id: "dis.no3", row: 35, block: "disinfection", templateLabel: "Nitrate(NO⁻₃) (mg/l)", labelCell: "C", label: null, parameterId: null, keys: ["no3", "nitrate"] },
    { id: "dis.f", row: 36, block: "disinfection", templateLabel: "Fluoride(F⁻ )(mg/l)", labelCell: "C", label: null, parameterId: null, keys: ["f", "fluoride"] },
    { id: "dis.s2", row: 37, block: "disinfection", templateLabel: "Sulfide(S²⁻ )(mg/l)", labelCell: "C", label: null, parameterId: null, keys: ["s2", "sulphide", "sulfide"] },
    { id: "dis.po4", row: 38, block: "disinfection", templateLabel: "Reactive PO₄ᶟ⁻", labelCell: "C", label: null, parameterId: null, keys: ["reactivepo43", "reactivepo4", "reactivephosphate"] },
    { id: "dis.fe", row: 39, block: "disinfection", templateLabel: "Iron (mg/l)", labelCell: "C", label: null, parameterId: null, keys: ["fe", "iron"] },

    // ---- Anoxic ----
    { id: "anx.t1", row: 41, block: "anoxic", templateLabel: "ORP - Tank 01", labelCell: null, label: null, parameterId: null, keys: ["tank01", "tank1"] },
    { id: "anx.t2", row: 42, block: "anoxic", templateLabel: "ORP - Tank 02", labelCell: null, label: null, parameterId: null, keys: ["tank02", "tank2"] },

    // ---- Aeration tank ----
    { id: "aer.sv30.1", row: 44, block: "aeration", templateLabel: "SV30 (%)", labelCell: "B", label: null, parameterId: null, keys: ["sv30"], idx: 1 },
    { id: "aer.sv30.2", row: 45, block: "aeration", templateLabel: "SV30 (%) - tank 2", labelCell: null, label: null, parameterId: null, keys: ["sv30"], idx: 2 },
    { id: "aer.mlss.1", row: 46, block: "aeration", templateLabel: "MLSS (mg/L)", labelCell: "B", label: null, parameterId: null, keys: ["mlss"], idx: 1 },
    { id: "aer.mlss.2", row: 47, block: "aeration", templateLabel: "MLSS (mg/L) - tank 2", labelCell: null, label: null, parameterId: null, keys: ["mlss"], idx: 2 },
    { id: "aer.mlvss.1", row: 48, block: "aeration", templateLabel: "MLVSS (mg/L)", labelCell: "B", label: null, parameterId: null, keys: ["mlvss"], idx: 1, formula: "{aer.mlss.1}*{MLVSS_FACTOR_1}" },
    { id: "aer.mlvss.2", row: 49, block: "aeration", templateLabel: "MLVSS (mg/L) - tank 2", labelCell: null, label: null, parameterId: null, keys: ["mlvss"], idx: 2, formula: "{aer.mlss.2}*{MLVSS_FACTOR_2}" },
    { id: "aer.svi.1", row: 50, block: "aeration", templateLabel: "SVI (ml/g)", labelCell: "B", label: null, parameterId: null, keys: ["svi"], idx: 1, formula: "({aer.sv30.1}/{aer.mlss.1})*10000" },
    { id: "aer.svi.2", row: 51, block: "aeration", templateLabel: "SVI (ml/g) - tank 2", labelCell: null, label: null, parameterId: null, keys: ["svi"], idx: 2, formula: "({aer.sv30.2}/{aer.mlss.2})*10000" },
    { id: "aer.fm.1", row: 52, block: "aeration", templateLabel: "F/M Ratio", labelCell: "B", label: null, parameterId: null, keys: ["fm", "fmratio"], idx: 1, formula: "(({bal.bod5})*({flow}/{FLOW_SPLIT}))/({TANK_VOLUME}*{aer.mlvss.1})" },
    { id: "aer.fm.2", row: 53, block: "aeration", templateLabel: "F/M Ratio - tank 2", labelCell: null, label: null, parameterId: null, keys: ["fm", "fmratio"], idx: 2, formula: "(({bal.bod5})*({flow}/{FLOW_SPLIT}))/({TANK_VOLUME}*{aer.mlvss.2})" },
    { id: "aer.hrt", row: 54, block: "aeration", templateLabel: "HRT", labelCell: "B", label: null, parameterId: null, keys: ["hrt"], formula: "({TANK_VOLUME}/({flow}/{FLOW_SPLIT}))*24" },
    { id: "aer.sl.1", row: 55, block: "aeration", templateLabel: "Sludge Load", labelCell: "B", label: null, parameterId: null, keys: ["sludgeload"], idx: 1, formula: "{bal.bod5}/{aer.mlss.1}" },
    { id: "aer.sl.2", row: 56, block: "aeration", templateLabel: "Sludge Load - tank 2", labelCell: null, label: null, parameterId: null, keys: ["sludgeload"], idx: 2, formula: "{bal.bod5}/{aer.mlss.2}" },

    // ---- Sedimentation / sludge / flow ----
    { id: "sed.tss.1", row: 58, block: "sediment", templateLabel: "TSS", labelCell: null, label: null, parameterId: null, keys: ["tss"], idx: 1 },
    { id: "sed.tss.2", row: 59, block: "sediment", templateLabel: "TSS - tank 2", labelCell: null, label: null, parameterId: null, keys: ["tss"], idx: 2 },
    { id: "sludge", row: 61, block: "sludge", templateLabel: "Sludge tank TSS", labelCell: null, label: null, parameterId: null, keys: [] },
    { id: "flow", row: 63, block: "flow", templateLabel: "Flow rate", labelCell: null, label: null, parameterId: null, keys: [] },

    // ---- Daily efficiency ----
    { id: "eff.nh4", row: 65, block: "efficiency", templateLabel: "Ammonical Nitrogen (mg/L)", labelCell: "B", label: null, parameterId: null, keys: [], eff: { inId: "bal.nh4", outId: "dis.nh4" } },
    { id: "eff.tss", row: 66, block: "efficiency", templateLabel: "TSS (mg/L)", labelCell: "B", label: null, parameterId: null, keys: [], eff: { inId: "bal.tss", outId: "dis.tss" } },
    { id: "eff.cod", row: 67, block: "efficiency", templateLabel: "COD (mg/L)", labelCell: "B", label: null, parameterId: null, keys: [], eff: { inId: "bal.cod", outId: "dis.cod" } },
    { id: "eff.bod5", row: 68, block: "efficiency", templateLabel: "BOD5 (mg/L)", labelCell: "B", label: null, parameterId: null, keys: [], eff: { inId: "bal.bod5", outId: "dis.bod5" } },
    { id: "eff.s2", row: 69, block: "efficiency", templateLabel: "Sulfide(S²⁻) (mg/l)", labelCell: "B", label: null, parameterId: null, keys: [], eff: { inId: "bal.s2", outId: "dis.s2" } },
  ];

  return {
    schema: 1,
    hideEmptyRows: false,
    dateOffsetDays: 1,
    disinfectionDateRow: 18,
    blocks: [
      { key: "balance", title: "Balance Tank", locPattern: "balanc", timeRow: 4 },
      { key: "disinfection", title: "Disinfection Tank", locPattern: "disinfect", timeRow: 19 },
      { key: "anoxic", title: "Anoxic Tank", locPattern: "anoxic" },
      { key: "aeration", title: "Aeration tank", locPattern: "aerat" },
      { key: "sediment", title: "Sedimentation Tank", locPattern: "sediment" },
    ],
    rows,
    constants: [
      { key: "MLVSS_FACTOR_1", label: "MLVSS factor - Aeration tank 1", value: 0.81, help: "MLVSS = MLSS × factor" },
      { key: "MLVSS_FACTOR_2", label: "MLVSS factor - Aeration tank 2", value: 0.82, help: "MLVSS = MLSS × factor" },
      { key: "TANK_VOLUME", label: "Aeration tank volume", value: 1600, help: "Used in F/M ratio and HRT" },
      { key: "FLOW_SPLIT", label: "Flow split between aeration tanks", value: 2, help: "Daily flow is divided by this number (2 tanks)" },
    ],
    standards: [
      { key: "std.temp", label: "Temperature standard (°C)", col: 6, value: 40 },
      { key: "std.ph.min", label: "pH minimum", col: 12, value: 6 },
      { key: "std.ph.max", label: "pH maximum", col: 13, value: 8.5 },
      { key: "std.nh4", label: "NH₄-N standard (mg/l)", col: 18, value: 50 },
      { key: "std.tss", label: "TSS standard (mg/l)", col: 23, value: 50 },
      { key: "std.cod", label: "COD standard (mg/l)", col: 28, value: 250 },
      { key: "std.bod", label: "BOD₅ standard (mg/l)", col: 35, value: 30 },
    ],
  };
}

export const DEFAULT_FORMAT: FormatConfig = buildDefaultFormat();

/** rows that are calculated or derived: they cannot be linked to a parameter in the editor */
export const isCalcRow = (r: RowCfg) => !!r.formula || !!r.eff;

/** "Ammonical Nitrogen" + "mg/L" -> "Ammonical Nitrogen (mg/L)" (unit omitted when the name already has brackets) */
export function autoLabel(name: string, unit?: string | null) {
  // parameters are stored as plain text (S^2-, NO3^-, mg/m3); the report prints them the proper way (S²⁻, NO₃⁻, mg/m³)
  const n = formatChem(name.trim());
  const u = formatChem((unit || "").trim(), "unit");
  return u && !n.includes("(") ? `${n} (${u})` : n;
}

/** {rowId} -> column+row, {CONSTANT} -> number. Throws on an unknown token so a broken format is caught early. */
export function resolveFormula(formula: string, col: string, cfg: FormatConfig): string {
  const rowOf = new Map(cfg.rows.map((r) => [r.id, r.row]));
  const consts = new Map(cfg.constants.map((c) => [c.key, c.value]));
  return formula.replace(/\{([^}]+)\}/g, (_m, tok: string) => {
    if (rowOf.has(tok)) return `${col}${rowOf.get(tok)}`;
    if (consts.has(tok)) return String(consts.get(tok));
    throw new Error(`Unknown token {${tok}} in report formula`);
  });
}

/** validate a config coming from the database / the editor; returns a list of problems (empty = ok) */
export function validateFormat(cfg: FormatConfig): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const r of cfg.rows) {
    if (ids.has(r.id)) errs.push(`Duplicate row id ${r.id}`);
    ids.add(r.id);
  }
  for (const c of cfg.constants) if (!Number.isFinite(c.value)) errs.push(`${c.label} must be a number`);
  for (const s of cfg.standards) if (!Number.isFinite(s.value)) errs.push(`${s.label} must be a number`);
  for (const r of cfg.rows) {
    if (!r.custom) continue;
    if (!r.parameterId) errs.push(`Additional row "${r.label || r.templateLabel}": choose a parameter`);
    if (!r.locLabel || !r.locLabel.trim()) errs.push(`Additional row "${r.label || r.templateLabel}": choose a test unit`);
  }
  const need = (k: string) => cfg.constants.find((c) => c.key === k);
  for (const k of ["TANK_VOLUME", "FLOW_SPLIT"]) {
    const c = need(k);
    if (!c || !(c.value > 0)) errs.push(`${c?.label ?? k} must be greater than 0`);
  }
  for (const r of cfg.rows) {
    for (const f of [r.formula]) {
      if (!f) continue;
      try { resolveFormula(f, "D", cfg); } catch (e: any) { errs.push(`${r.id}: ${e.message}`); }
    }
    if (r.eff) {
      if (!ids.has(r.eff.inId) && !cfg.rows.some((x) => x.id === r.eff!.inId)) errs.push(`${r.id}: missing input row`);
    }
  }
  return errs;
}