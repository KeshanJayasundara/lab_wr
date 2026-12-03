import ExcelJS from "exceljs";
import JSZip from "jszip";
import path from "path";
import { promises as fs } from "fs";
import { formatChem } from "./chemFormat";
import {
  DEFAULT_FORMAT, FormatConfig, RowCfg, autoLabel, resolveFormula,
} from "./reportFormatConfig";
import { relocateRows, RowMove } from "./sheetRows";

/**
 * Builds the "Daily Wastewater quality" workbook in the exact layout of
 * templates/daily_testing_format.xlsx (sheet "Formate"), filled from TestRecord rows.
 *
 *  - one sheet per month, named like "July - 2026"
 *  - one column per day of the month (empty days = "-"), then Monthly Average / Minimum / Maximum / No. of tests
 *  - Daily Efficiency + chart-data tables are rebuilt as live formulas for the number of days
 *  - the template's 6 charts are re-attached to every month sheet
 */

export type ReportRecord = {
  parameter: string;
  value: number;
  unit?: string | null;
  createdAt: Date | string;
  testedBy?: string | null;
  /** 1 / 2 = which tank the sample came from (Sedimentation / Aeration). null = tank 1 */
  tankNo?: number | null;
  type?: { name: string; category?: { name: string } | null } | null;
};

export type ReportMonth = { year: number; month: number }; // month = 1..12

/** a parameter the manager assigned to a test unit: it gets a report row even before it has any result */
export type AssignedParam = { tank: string; parameter: string; unit?: string | null };

const TEMPLATE_PATH = path.join(process.cwd(), "templates", "daily_testing_format.xlsx");
const TEMPLATE_SHEET = "Formate";
const COL_FIRST_DAY = 4; // column D
const TPL_STAT_COL = 32; // AF  (Monthly Average) in the template
const TPL_DAYS = 28; // template has 28 day columns (D..AE)
const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // lab works on Sri Lanka time
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

import { normName, splitSample, shortKeys, expandKeys, tankFromUnitName, colorWave, isColorOf } from "./paramMatch";
export { normName, shortKeys };

export type RowSpec = { row: number; keys: string[]; idx?: 1 | 2 };
export type Block = { loc: RegExp; timeRow?: number; rows: RowSpec[] };

/** parameters known to Test Management: id -> name / unit (so a row follows a rename) */
export type ParamMap = Map<string, { name: string; unit?: string | null }>;

/** exact = rows created automatically: they only take the parameter with exactly that name */
export type CustomMatch = { row: number; keys: string[]; loc: RegExp; idx?: 1 | 2; exact?: string };

/** whole name, including the text in brackets: "Nitrogen (Organic)" and "Nitrogen (Total)" stay different */
const exactKey = (s: string) => normName(s.replace(/[()]/g, " ")) || s.trim().toLowerCase();

/** units that hold two tanks under one name (the technician picks Tank 1 / 2) */
const hasTwoTanks = (tank: string) => /sediment|aerat/i.test(tank) && !tankFromUnitName(tank);

/** a report format ready to be used by the sheet builder */
export type ResolvedFormat = {
  cfg: FormatConfig;
  params: ParamMap;
  blocks: Block[];
  sludgeRow: number;
  flowRow: number;
  /** additional rows of the month being built (worksheet rows are set per month by fillMonthSheet) */
  customs?: CustomMatch[];
  /** parameters assigned to test units, loaded with the format (used when the caller passes no list) */
  unitParams?: { unit: string; parameter: string; category: string; createdAt: Date }[];
};

const rowKeys = (r: RowCfg, params?: ParamMap): string[] => {
  const p = r.parameterId ? params?.get(r.parameterId) : undefined;
  if (!p) return expandKeys(r.keys);
  // linked parameter: its CURRENT name always matches (rename-proof), the old aliases stay as a safety net
  return expandKeys([...new Set([normName(p.name), splitSample(p.name).base, ...shortKeys(p.name), ...r.keys])]);
};

export function blocksFromConfig(cfg: FormatConfig, params?: ParamMap): Block[] {
  return cfg.blocks.map((b) => ({
    loc: new RegExp(b.locPattern, "i"),
    timeRow: b.timeRow,
    rows: cfg.rows
      .filter((r) => r.block === b.key && !r.eff)
      .map((r) => ({ row: r.row, keys: rowKeys(r, params), idx: r.idx })),
  }));
}

export function resolveFormat(cfg: FormatConfig = DEFAULT_FORMAT, params: ParamMap = new Map()): ResolvedFormat {
  const rowOf = (id: string, fallback: number) => cfg.rows.find((r) => r.id === id)?.row ?? fallback;
  return { cfg, params, blocks: blocksFromConfig(cfg, params), sludgeRow: rowOf("sludge", 61), flowRow: rowOf("flow", 63) };
}

const DEFAULT_RESOLVED = resolveFormat();

// kept for lib/importTemplate.ts (it reads the default layout)
export const BLOCKS: Block[] = DEFAULT_RESOLVED.blocks;
export const SLUDGE_ROW = DEFAULT_RESOLVED.sludgeRow;
export const FLOW_ROW = DEFAULT_RESOLVED.flowRow;

export function findRow(rec: ReportRecord, fmt: ResolvedFormat = DEFAULT_RESOLVED): number | null {
  const tankName = `${rec.type?.name ?? ""}`;
  const full = normName(rec.parameter);
  const { base, idx: nameIdx } = splitSample(rec.parameter);
  // tank number: chosen when the test was entered, else the number in the unit name ("Aeration Tank 02"), else a "… 2" ending in the parameter name
  const idx = rec.tankNo === 1 || rec.tankNo === 2 ? rec.tankNo : tankFromUnitName(tankName) ?? nameIdx;
  const shorts = shortKeys(rec.parameter);

  const hasShort = (keys: string[]) => shorts.length > 0 && shorts.some((k) => keys.includes(k));
  const customs = (fmt.customs ?? []).filter((c) => c.loc.test(tankName) && (!c.idx || c.idx === (idx ?? 1)));
  for (const c of customs) if (c.exact && c.exact === exactKey(rec.parameter)) return c.row;
  const own = fmt.blocks.find((b) => b.loc.test(tankName));
  const plain = own ? own.rows.filter((sp) => !sp.idx) : [];

  // 1) the most exact match first: a name written in brackets ("Color (Red - 436)" -> red436), then the colour wavelength
  for (const c of customs) if (hasShort(c.keys)) return c.row;
  for (const sp of plain) { const w = colorWave(sp.keys); if (w && isColorOf(rec.parameter, w)) return sp.row; }
  for (const sp of plain) if (hasShort(sp.keys)) return sp.row;
  // 2) rows added by the manager win over the built-in layout (parameter + test unit must both match)
  for (const c of customs) if (c.keys.includes(full) || c.keys.includes(base)) return c.row;

  if (/flow/.test(full)) return fmt.flowRow;

  // the template's anoxic rows are "ORP - Tank 01 / 02"
  if (own && /anoxic/i.test(tankName) && [base, ...shorts].some((k) => k === "orp" || k === "oxidationreductionpotential")) {
    const orp = fmt.cfg.rows.find((r) => r.id === `anx.t${idx ?? 1}`);
    if (orp) return orp.row;
  }

  for (const block of fmt.blocks) {
    if (!block.loc.test(tankName)) continue;
    for (const spec of block.rows) {
      if (spec.idx) {
        if ((spec.keys.includes(base) || shorts.some((k) => spec.keys.includes(k))) && (idx ?? 1) === spec.idx) return spec.row;
      } else if (spec.keys.includes(full) || spec.keys.includes(base) || shorts.some((k) => spec.keys.includes(k))) {
        return spec.row;
      }
    }
    return null;
  }
  // the sludge tank row is TSS only; its other parameters get rows of their own
  if (/sludge/i.test(tankName) && [full, base, ...shorts].some((k) => /tss|suspendedsolids/.test(k))) return fmt.sludgeRow;
  return null;
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** how an additional row of the format recognises its results */
function customMatchOf(r: RowCfg, params?: ParamMap): Omit<CustomMatch, "row" | "idx"> {
  const unit = escapeRe(r.locLabel || "\u0000");
  const p = r.parameterId ? params?.get(r.parameterId) : undefined;
  // automatically added rows take exactly their own unit + parameter ("COD (Filtered)" must not take "COD")
  if (r.auto && p) return { keys: [], loc: new RegExp(`^${unit}$`, "i"), exact: exactKey(p.name) };
  return { keys: rowKeys(r, params), loc: new RegExp(unit, "i") };
}

/** does the report already have a row for this parameter of this test unit? */
export function hasReportRow(cfg: FormatConfig, params: ParamMap, unit: string, parameter: string): boolean {
  const fmt = resolveFormat(cfg, params);
  const customs = cfg.rows.filter((r) => r.custom).map((r, k) => ({ ...customMatchOf(r, params), row: 1000 + k }));
  return findRow({ parameter, value: 0, createdAt: new Date(0), type: { name: unit } }, { ...fmt, customs }) !== null;
}

// ---------- small helpers ----------
const letter = (n: number) => {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const colombo = (d: Date | string) => new Date(new Date(d).getTime() + COLOMBO_OFFSET_MS);
const dayKey = (c: Date) => `${c.getUTCFullYear()}-${String(c.getUTCMonth() + 1).padStart(2, "0")}-${String(c.getUTCDate()).padStart(2, "0")}`;

export function monthRangeUtc({ year, month }: ReportMonth) {
  const start = new Date(Date.UTC(year, month - 1, 1) - COLOMBO_OFFSET_MS);
  const end = new Date(Date.UTC(year, month, 1) - COLOMBO_OFFSET_MS);
  return { start, end };
}

// ---------- sheet builder ----------
function fillMonthSheet(ws: ExcelJS.Worksheet, ym: ReportMonth, records: ReportRecord[], unmapped: any[], fmt0: ResolvedFormat, assigned: AssignedParam[]) {
  // Additional rows (added in the editor, or automatically below) are first written far below the sheet.
  // At the end they are moved into the block of their tank; rows of other units stay in "Additional parameters".
  const N0 = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const customBase = 70 + N0 + 20; // header row of the "Additional parameters" block (template charts end above it)
  const parkBase = 1000;

  const blockOfTank = (tank: string) =>
    fmt0.cfg.blocks.find((b) => new RegExp(b.locPattern, "i").test(tank))?.key ?? (/sludge/i.test(tank) ? "sludge" : null);

  type Extra = { cfg: RowCfg; match: Omit<CustomMatch, "row"> };
  const extras: Extra[] = [];
  /** one row, or two (Tank 1 / Tank 2) for a unit with two tanks */
  const addExtra = (r: RowCfg, match: Omit<CustomMatch, "row" | "idx">) => {
    if (hasTwoTanks(r.locLabel ?? "")) for (const idx of [1, 2] as const) extras.push({ cfg: { ...r, id: `${r.id}.${idx}`, idx }, match: { ...match, idx } });
    else extras.push({ cfg: r, match });
  };
  // rows added by the manager in "Manage Report Formats"
  for (const r of fmt0.cfg.rows.filter((x) => x.custom)) {
    addExtra(r, customMatchOf(r, fmt0.params));
  }
  const parked = () => extras.map((e, k) => ({ ...e.match, row: parkBase + k }));
  const rowFor = (tank: string, parameter: string, tankNo?: number | null) =>
    findRow({ parameter, value: 0, createdAt: new Date(0), tankNo, type: { name: tank } }, { ...fmt0, customs: parked() });

  let autoNo = 0;
  const addAuto = (tank: string, parameter: string, unit?: string | null) => {
    const blockKey = blockOfTank(tank);
    addExtra(
      {
        id: `auto.${++autoNo}`, row: 0, block: "custom", templateLabel: parameter, labelCell: "B",
        label: autoLabel(parameter, unit), parameterId: null, keys: [], custom: true, locLabel: tank,
      },
      { keys: [], loc: new RegExp(`^${escapeRe(tank)}$`, "i"), exact: exactKey(parameter) },
    );
  };

  // 0a) every parameter assigned to a unit gets a row, even when it has no result yet
  const taken = new Map<number, AssignedParam[]>(); // built-in row -> assigned parameters that would read it
  // rows the manager deleted on purpose are not brought back as empty rows (results still get a row in 0b)
  const skipped = new Set(
    (fmt0.cfg.autoSkip ?? []).map((x) => {
      const cut = x.lastIndexOf("|");
      return `${x.slice(0, cut)}|${exactKey(fmt0.params.get(x.slice(cut + 1))?.name ?? "")}`;
    }),
  );
  const wanted = assigned.filter((a) => !skipped.has(`${a.tank}|${exactKey(a.parameter)}`));
  for (const a of wanted) {
    const row = rowFor(a.tank, a.parameter);
    if (!row) addAuto(a.tank, a.parameter, a.unit);
    else if (row < parkBase && row !== fmt0.flowRow) taken.set(row, [...(taken.get(row) ?? []), a]);
  }
  // two different parameters of ONE unit must not share a row (e.g. "COD" and "COD (Filtered)")
  for (const [row, list] of taken) {
    const cfgRow = fmt0.cfg.rows.find((r) => r.row === row && !r.custom);
    const linked = cfgRow?.parameterId ? fmt0.params.get(cfgRow.parameterId)?.name : undefined;
    for (const tank of new Set(list.map((a) => a.tank))) {
      const same = list.filter((a) => a.tank === tank);
      if (same.length < 2) continue;
      const keep =
        same.find((a) => linked && exactKey(a.parameter) === exactKey(linked)) ??
        same.find((a) => cfgRow && expandKeys(cfgRow.keys).includes(exactKey(a.parameter))) ??
        same[0];
      for (const a of same) if (a !== keep && exactKey(a.parameter) !== exactKey(keep.parameter)) addAuto(a.tank, a.parameter, a.unit);
    }
  }
  // 0b) results of parameters that are no longer assigned must not drop out of the report either
  const monthKey0 = `${ym.year}-${String(ym.month).padStart(2, "0")}`;
  for (const rec of records) {
    const tank = rec.type?.name;
    if (!tank || !dayKey(colombo(rec.createdAt)).startsWith(monthKey0)) continue;
    if (!rowFor(tank, rec.parameter, rec.tankNo)) addAuto(tank, rec.parameter, rec.unit);
  }

  // where each additional row ends up
  const anchorOf = (blockKey: string) =>
    blockKey === "sludge" ? fmt0.sludgeRow : Math.max(...fmt0.cfg.rows.filter((r) => r.block === blockKey && !r.custom).map((r) => r.row));
  const parkedRows = extras.map((e, k) => ({ ...e, row: parkBase + k, blockKey: blockOfTank(e.cfg.locLabel ?? "") }));
  const inBlock = parkedRows.filter((e) => e.blockKey);
  const loose = parkedRows.filter((e) => !e.blockKey).sort((a, b) => (a.cfg.locLabel ?? "").localeCompare(b.cfg.locLabel ?? ""));
  const moves: RowMove[] = [
    ...inBlock.map((e) => ({ from: e.row, after: anchorOf(e.blockKey!) })),
    ...loose.map((e, k) => ({ from: e.row, to: customBase + 1 + k })),
  ];

  // The Location column already names the tank, so the parameter label does not repeat it.
  // "Aeration Tank 02" shows its number in the Tank column, like the template rows do.
  for (const e of parkedRows) {
    const no = tankFromUnitName(e.cfg.locLabel);
    if (!e.cfg.idx && no && ["anoxic", "aeration", "sediment"].includes(e.blockKey ?? "")) e.cfg = { ...e.cfg, idx: no };
  }
  // only when two different units of one block would print identical rows is the unit name added
  const printed = (r: RowCfg) => {
    const p = r.parameterId ? fmt0.params.get(r.parameterId) : undefined;
    return r.label?.trim() || (p ? autoLabel(p.name, p.unit) : r.templateLabel);
  };
  const sameRow = (e: (typeof parkedRows)[number]) => `${e.blockKey}|${normName(printed(e.cfg).replace(/[()]/g, " "))}|${e.cfg.idx ?? 0}`;
  const unitsOf = new Map<string, Set<string>>();
  for (const e of inBlock) unitsOf.set(sameRow(e), (unitsOf.get(sameRow(e)) ?? new Set()).add(e.cfg.locLabel ?? ""));
  const clashing = inBlock.filter((e) => unitsOf.get(sameRow(e))!.size > 1);
  for (const e of clashing) e.cfg = { ...e.cfg, label: `${printed(e.cfg)} - ${e.cfg.locLabel}` };

  const customCfg: RowCfg[] = parkedRows.map((e) => ({ ...e.cfg, row: e.row }));
  const cfg: FormatConfig = { ...fmt0.cfg, rows: [...fmt0.cfg.rows.filter((r) => !r.custom), ...customCfg] };
  const fmt: ResolvedFormat = { ...fmt0, cfg, customs: parked() };
  const EFFICIENCY = cfg.rows
    .filter((r) => r.eff)
    .map((r) => ({
      row: r.row,
      inRow: cfg.rows.find((x) => x.id === r.eff!.inId)!.row,
      outRow: cfg.rows.find((x) => x.id === r.eff!.outId)!.row,
    }));
  const calcByRow = new Map<number, string>(cfg.rows.filter((r) => r.formula).map((r) => [r.row, r.formula as string]));
  const monthKey = `${ym.year}-${String(ym.month).padStart(2, "0")}`;

  // 1) map records -> (template row, day). latest record of the day wins
  type Cell = { value: number; ts: number };
  const cells = new Map<string, Cell>(); // `${row}|${day}`
  const firstTime = new Map<string, number>(); // `${timeRow}|${day}` -> earliest ts
  const days = new Set<string>();

  for (const rec of records) {
    const c = colombo(rec.createdAt);
    const dk = dayKey(c);
    if (!dk.startsWith(monthKey)) continue;
    const row = findRow(rec, fmt);
    if (!row) {
      unmapped.push({ date: new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate())), tank: rec.type?.name ?? "", parameter: rec.parameter, value: rec.value, unit: rec.unit ?? "", by: rec.testedBy ?? "" });
      continue;
    }
    days.add(dk);
    const ts = new Date(rec.createdAt).getTime();
    const key = `${row}|${dk}`;
    const prev = cells.get(key);
    if (!prev || ts >= prev.ts) cells.set(key, { value: rec.value, ts });

    const block = fmt.blocks.find((b) => b.loc.test(rec.type?.name ?? ""));
    if (block?.timeRow) {
      const tk = `${block.timeRow}|${dk}`;
      const t = firstTime.get(tk);
      if (t === undefined || ts < t) firstTime.set(tk, ts);
    }
  }

  // always show the FULL month (1st .. last day); days / cells with no test are filled with "-"
  const lastDay = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const dayList = Array.from({ length: lastDay }, (_, i) => `${monthKey}-${String(i + 1).padStart(2, "0")}`);
  const N = dayList.length;
  const firstCol = COL_FIRST_DAY;
  const lastCol = COL_FIRST_DAY + N - 1;
  const statCol = lastCol + 1;
  const colOf = (i: number) => COL_FIRST_DAY + i;
  const rangeOf = (r: number) => `${letter(firstCol)}${r}:${letter(lastCol)}${r}`;

  // 2) capture template styles before touching anything
  const MAIN_FIRST = 3, MAIN_LAST = 69;
  const dayStyle: Record<number, any> = {};
  const statStyle: Record<number, any[]> = {};
  const statHeader: any[] = [];
  const statTemplateFormula: Record<number, boolean> = {};
  for (let r = MAIN_FIRST; r <= MAIN_LAST; r++) {
    dayStyle[r] = clone(ws.getCell(r, COL_FIRST_DAY).style);
    statStyle[r] = [0, 1, 2, 3].map((k) => clone(ws.getCell(r, TPL_STAT_COL + k).style));
    const v: any = ws.getCell(r, TPL_STAT_COL).value;
    statTemplateFormula[r] = !!(v && typeof v === "object" && "formula" in v);
  }
  for (let k = 0; k < 4; k++) statHeader.push(ws.getCell(3, TPL_STAT_COL + k).value);

  const stdByCol = new Map<number, number>(cfg.standards.map((x) => [x.col, x.value]));

  // chart-data block (rows 70+): read the pattern of the first data row (71)
  const patt: { col: number; src?: number; konst?: any; style: any }[] = [];
  for (let c = 3; c <= 48; c++) {
    const cell = ws.getCell(71, c);
    const v: any = cell.value;
    const f = v && typeof v === "object" && "formula" in v ? String(v.formula) : null;
    const m = f ? f.match(/^([A-Z]+)(\d+)$/) : null;
    if (m) patt.push({ col: c, src: parseInt(m[2], 10), style: clone(cell.style) });
    else if (v !== null && v !== undefined) patt.push({ col: c, konst: v, style: clone(cell.style) });
  }
  const bottomStyle = patt.length ? patt[0].style : {};

  // 3) clear old day/stat area + old chart-data rows
  const clearTo = Math.max(TPL_STAT_COL + 3, statCol + 3);
  for (let r = MAIN_FIRST; r <= MAIN_LAST; r++) {
    for (let c = COL_FIRST_DAY; c <= clearTo; c++) {
      const cell = ws.getCell(r, c);
      cell.value = null;
      cell.style = {};
    }
  }
  for (let r = 71; r <= Math.max(98, 70 + N); r++) {
    for (let c = 3; c <= 48; c++) {
      const cell = ws.getCell(r, c);
      cell.value = null;
      cell.style = {};
    }
  }

  for (let i = 0; i < N; i++) ws.getColumn(colOf(i)).width = 9.7;

  // 4) header row (dates + stat titles)
  ws.getRow(1).height = 36; // the merged title "Daily Wastewater quality" wraps onto 2 lines
  ws.getCell("C1").value = MONTH_NAMES[ym.month - 1];
  ws.getCell("C1").style = clone(ws.getCell("B1").style);
  dayList.forEach((dk, i) => {
    const [y, m, d] = dk.split("-").map(Number);
    const cell = ws.getCell(3, colOf(i));
    cell.value = new Date(Date.UTC(y, m - 1, d));
    cell.style = clone(dayStyle[3]);
  });
  for (let k = 0; k < 4; k++) {
    const cell = ws.getCell(3, statCol + k);
    cell.value = statHeader[k];
    cell.style = clone(statStyle[3][k]);
  }

  // 5) body rows
  const timeRows = fmt.blocks.filter((b) => b.timeRow).map((b) => b.timeRow as number);
  const dataRows = new Set<number>([
    ...fmt.blocks.flatMap((b) => b.rows.map((r) => r.row)),
    fmt.sludgeRow, fmt.flowRow,
  ]);
  const effRows = new Set(EFFICIENCY.map((e) => e.row));

  for (let r = 4; r <= MAIN_LAST; r++) {
    const isTime = timeRows.includes(r);
    const hasStats = dataRows.has(r) || effRows.has(r) || isTime;
    const styled = dayStyle[r] !== undefined;
    if (!styled) continue;

    for (let i = 0; i < N; i++) {
      const col = colOf(i);
      const cell = ws.getCell(r, col);
      cell.style = clone(dayStyle[r]);

      const center = () => { cell.alignment = { ...(cell.alignment || {}), horizontal: "center", vertical: "middle" }; };

      if (r === cfg.disinfectionDateRow) {
        // "Date" row of the disinfection block: sample date = test day + 1 (same as the template)
        const [yy, mm, dd] = dayList[i].split("-").map(Number);
        cell.value = new Date(Date.UTC(yy, mm - 1, dd + cfg.dateOffsetDays));
        cell.numFmt = "[$-409]d\\-mmm;@";
        center();
      } else if (effRows.has(r)) {
        const e = EFFICIENCY.find((x) => x.row === r)!;
        const L = letter(col);
        cell.value = { formula: `IF(OR(NOT(ISNUMBER(${L}${e.inRow})),NOT(ISNUMBER(${L}${e.outRow}))),"-",IFERROR(((${L}${e.inRow}-${L}${e.outRow})/${L}${e.inRow})*100,"-"))` } as any;
        center();
      } else if (isTime) {
        const t = firstTime.get(`${r}|${dayList[i]}`);
        if (t !== undefined) {
          const c = colombo(new Date(t));
          cell.value = c.getUTCHours() + c.getUTCMinutes() / 100; // same convention as the sheet: 8:30 -> 8.30
        } else {
          cell.value = "-";
        }
        center();
      } else {
        const hit = cells.get(`${r}|${dayList[i]}`);
        if (hit) {
          cell.value = hit.value;
          center();
        } else if (calcByRow.has(r)) {
          // calculated rows (MLVSS, SVI, F/M, HRT, sludge load): live formula built from the format (constants editable)
          const f = resolveFormula(calcByRow.get(r)!, letter(col), cfg);
          cell.value = { formula: `IFERROR(${f},"-")` } as any;
          center();
        } else if (dataRows.has(r)) {
          cell.value = "-";
          center();
        }
      }
    }

    for (let k = 0; k < 4; k++) {
      const cell = ws.getCell(r, statCol + k);
      cell.style = clone(statStyle[r][k]);
    }
    if (!hasStats) continue;

    const rng = rangeOf(r);
    const avg = ws.getCell(r, statCol), min = ws.getCell(r, statCol + 1), max = ws.getCell(r, statCol + 2), cnt = ws.getCell(r, statCol + 3);
    if (!isTime) avg.value = { formula: `IF(COUNT(${rng})=0,"",AVERAGE(${rng}))` } as any;
    min.value = { formula: `IF(COUNT(${rng})=0,"",MIN(${rng}))` } as any;
    max.value = { formula: `IF(COUNT(${rng})=0,"",MAX(${rng}))` } as any;
    cnt.value = { formula: `COUNT(${rng})` } as any;
    if (isTime) { min.numFmt = "0.00"; max.numFmt = "0.00"; }
    cnt.numFmt = "0";
  }

  // 5a) additional rows (written in the parking area, moved into place in step 7)
  // each additional row takes the look (colour, font) of a normal row of its own tank block
  const styleRowOf: Record<string, number> = { balance: 5, disinfection: 20, anoxic: 41, aeration: 46, sediment: 58, sludge: 61 };
  if (loose.length) {
    const hdr = (c: number) => clone(ws.getCell(3, c).style);
    ws.getCell(customBase, 1).value = "Additional parameters"; ws.getCell(customBase, 1).style = hdr(1);
    ws.getCell(customBase, 2).value = "Parameter"; ws.getCell(customBase, 2).style = hdr(2);
    ws.getCell(customBase, 3).style = hdr(3);
    dayList.forEach((dk, i) => {
      const [y, m, d] = dk.split("-").map(Number);
      const cell = ws.getCell(customBase, colOf(i));
      cell.value = new Date(Date.UTC(y, m - 1, d)); cell.style = clone(dayStyle[3]);
    });
    for (let k = 0; k < 4; k++) { const cell = ws.getCell(customBase, statCol + k); cell.value = statHeader[k]; cell.style = clone(statStyle[3][k]); }
  }
  for (const rc of customCfg) {
    const r = rc.row;
    const like = styleRowOf[parkedRows[r - parkBase].blockKey ?? ""] ?? 5;
    const labelStyle = clone(ws.getCell(like, 2).style);
    labelStyle.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    ws.getRow(r).height = (rc.label?.length ?? 0) > 34 ? 32 : 18;
    ws.getCell(r, 1).value = rc.locLabel || ""; ws.getCell(r, 1).style = clone(labelStyle);
    ws.getCell(r, 2).style = clone(labelStyle);
    ws.getCell(r, 3).style = clone(ws.getCell(rc.idx ? 46 : like, rc.idx ? 3 : 2).style);
    if (rc.idx) ws.getCell(r, 3).value = rc.idx;
    for (let i = 0; i < N; i++) {
      const cell = ws.getCell(r, colOf(i));
      cell.style = clone(dayStyle[like]);
      const hit = cells.get(`${r}|${dayList[i]}`);
      cell.value = hit ? hit.value : "-";
      cell.alignment = { ...(cell.alignment || {}), horizontal: "center", vertical: "middle" };
    }
    for (let k = 0; k < 4; k++) ws.getCell(r, statCol + k).style = clone(statStyle[like][k]);
    const rng = rangeOf(r);
    ws.getCell(r, statCol).value = { formula: `IF(COUNT(${rng})=0,"",AVERAGE(${rng}))` } as any;
    ws.getCell(r, statCol + 1).value = { formula: `IF(COUNT(${rng})=0,"",MIN(${rng}))` } as any;
    ws.getCell(r, statCol + 2).value = { formula: `IF(COUNT(${rng})=0,"",MAX(${rng}))` } as any;
    ws.getCell(r, statCol + 3).value = { formula: `COUNT(${rng})` } as any;
  }

  // 5b) row labels (Report label, or the linked parameter's current name + unit) and hidden rows
  const hasData = new Set<number>();
  for (const k of cells.keys()) hasData.add(parseInt(k.split("|")[0], 10));
  for (const rc of cfg.rows) {
    if (rc.labelCell && !rc.eff) {
      const p = rc.parameterId ? fmt.params.get(rc.parameterId) : undefined;
      const text = rc.label && rc.label.trim() ? formatChem(rc.label.trim()) : p ? autoLabel(p.name, p.unit) : null;
      if (text) ws.getCell(`${rc.labelCell}${rc.row}`).value = text;
    } else if (rc.labelCell && rc.eff && rc.label && rc.label.trim()) {
      ws.getCell(`${rc.labelCell}${rc.row}`).value = formatChem(rc.label.trim());
    }
    const emptyRow = cfg.hideEmptyRows && !rc.eff && !rc.formula && !hasData.has(rc.row);
    if (rc.hidden || emptyRow) ws.getRow(rc.row).hidden = true;
  }

  // 6) chart-data tables (rows 71..70+N)
  for (let i = 0; i < N; i++) {
    const r = 71 + i;
    for (const p of patt) {
      const cell = ws.getCell(r, p.col);
      cell.style = clone(p.style ?? bottomStyle);
      if (p.src === 3) cell.value = { formula: `${letter(colOf(i))}${p.src}` } as any; // date
      else if (p.src) {
        // "-" (no test) must not be plotted as 0 -> #N/A (hidden below) leaves a gap in the charts
        const ref = `${letter(colOf(i))}${p.src}`;
        cell.value = { formula: `IF(ISNUMBER(${ref}),${ref},NA())` } as any;
      }
      else cell.value = stdByCol.get(p.col) ?? p.konst; // chart standard lines come from the format
    }
  }

  // 7) move the additional rows into their tank blocks (everything below shifts down)
  const mapRow = relocateRows(ws, moves, Math.max(statCol + 3, 48));
  for (const e of parkedRows) {
    const r = mapRow(e.row);
    if (!e.cfg.idx) ws.mergeCells(r, 2, r, 3);
  }
  // column A: stretch the tank's location cell over its new rows
  const groups = new Map<string, number[]>();
  for (const e of parkedRows) {
    const key = e.blockKey ? `b:${e.blockKey}` : `u:${e.cfg.locLabel}`;
    groups.set(key, [...(groups.get(key) ?? []), mapRow(e.row)]);
  }
  for (const [key, rows] of groups) {
    let top = Math.min(...rows);
    const bottom = Math.max(...rows);
    if (key.startsWith("b:")) top = mapRow(anchorOf(key.slice(2)));
    const master = ws.getCell(top, 1).master;
    const start = Number(master.row);
    const style = clone(master.style);
    if (master.isMerged) ws.unMergeCells(master.address);
    if (bottom > start) ws.mergeCells(start, 1, bottom, 1);
    for (let r = start; r <= bottom; r++) ws.getCell(r, 1).style = clone(style);
  }

  const offset = inBlock.length; // rows inserted above the chart-data table and the charts
  // hide the #N/A helper values in the chart-data tables
  ws.addConditionalFormatting({
    ref: `C${71 + offset}:AV${70 + N + offset}`,
    rules: [{ type: "expression", formulae: [`ISNA(C${71 + offset})`], priority: 1, style: { font: { color: { argb: "FFFFFFFF" } } } } as any],
  });

  return { N, offset };
}

// ---------- chart re-attachment (exceljs cannot copy charts, so we graft the template's) ----------
async function graftCharts(buf: Buffer, tplBuf: Buffer, sheets: { name: string; N: number; offset: number }[]) {
  const tpl = await JSZip.loadAsync(tplBuf);
  const out = await JSZip.loadAsync(buf);

  const tplDrawing = await tpl.file("xl/drawings/drawing1.xml")!.async("string");
  const tplDrawingRels = await tpl.file("xl/drawings/_rels/drawing1.xml.rels")!.async("string");
  const chartTargets = [...tplDrawingRels.matchAll(/Target="\.\.\/charts\/(chart\d+\.xml)"/g)].map((m) => m[1]);
  const tplCharts: Record<string, string> = {};
  for (const t of chartTargets) tplCharts[t] = await tpl.file(`xl/charts/${t}`)!.async("string");

  const wbXml = await out.file("xl/workbook.xml")!.async("string");
  const wbRels = await out.file("xl/_rels/workbook.xml.rels")!.async("string");
  const sheetFile = (name: string) => {
    const esc = name.replace(/&/g, "&amp;");
    const m = wbXml.match(new RegExp(`<sheet [^>]*name="${esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*r:id="([^"]+)"`));
    if (!m) return null;
    const t = wbRels.match(new RegExp(`<Relationship [^>]*Id="${m[1]}"[^>]*Target="([^"]+)"`)) || wbRels.match(new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${m[1]}"`));
    if (!t) return null;
    return t[1].replace(/^\/?(xl\/)?/, "xl/");
  };

  let ct = await out.file("[Content_Types].xml")!.async("string");
  let chartCounter = 0;

  for (let s = 0; s < sheets.length; s++) {
    const { name, N, offset } = sheets[s];
    const sf = sheetFile(name);
    if (!sf) continue;
    const delta = N - TPL_DAYS;
    const drawingName = `drawing_rep${s + 1}.xml`;

    // charts
    let drawingRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`;
    const idMap: Record<string, string> = {};
    for (const t of chartTargets) {
      chartCounter++;
      const newName = `chart_rep${chartCounter}.xml`;
      idMap[t] = newName;
      let x = tplCharts[t]
        .replace(/<c:(num|str)Cache>[\s\S]*?<\/c:\1Cache>/g, "")
        .replace(/Formate!/g, `'${name.replace(/'/g, "''")}'!`)
        .replace(/(\$[A-Z]{1,3}\$)98\b/g, `$1${70 + N}`)
        .replace(/(\$[A-Z]{1,3}\$)(\d+)/g, (_m, col, row) => `${col}${Number(row) >= 70 ? Number(row) + offset : row}`);
      out.file(`xl/charts/${newName}`, x);
      ct = ct.replace("</Types>", `<Override PartName="/xl/charts/${newName}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
    }
    // keep original rIds of the template drawing
    for (const m of tplDrawingRels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="\.\.\/charts\/(chart\d+\.xml)"[^>]*\/>/g)) {
      drawingRels += `<Relationship Id="${m[1]}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/${idMap[m[2]]}"/>`;
    }
    drawingRels += `</Relationships>`;

    const shifted = tplDrawing.replace(/<xdr:row>(\d+)<\/xdr:row>/g, (_, n) => `<xdr:row>${parseInt(n, 10) + delta + offset}</xdr:row>`);
    out.file(`xl/drawings/${drawingName}`, shifted);
    out.file(`xl/drawings/_rels/${drawingName}.rels`, drawingRels);
    ct = ct.replace("</Types>", `<Override PartName="/xl/drawings/${drawingName}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);

    // sheet -> drawing relationship
    const relsPath = sf.replace("worksheets/", "worksheets/_rels/") + ".rels";
    let rels = out.file(relsPath) ? await out.file(relsPath)!.async("string") : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    rels = rels.replace("</Relationships>", `<Relationship Id="rIdRepDrawing" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/${drawingName}"/></Relationships>`);
    out.file(relsPath, rels);

    let sx = await out.file(sf)!.async("string");
    if (!/<worksheet[^>]*xmlns:r=/.test(sx)) sx = sx.replace("<worksheet ", `<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" `);
    const tag = `<drawing r:id="rIdRepDrawing"/>`;
    const m = sx.match(/<(legacyDrawing|legacyDrawingHF|drawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)[ >\/]/);
    sx = m ? sx.replace(m[0], tag + m[0]) : sx.replace("</worksheet>", tag + "</worksheet>");
    out.file(sf, sx);
  }

  out.file("[Content_Types].xml", ct);
  return out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ---------- public API ----------
export type BuildOptions = {
  /** report format that applies to a month (default: the built-in layout) */
  resolve?: (ym: ReportMonth) => ResolvedFormat;
  /** parameters assigned to the test units of this report */
  assigned?: AssignedParam[];
};

export async function buildDailyReport(records: ReportRecord[], months: ReportMonth[], opts: BuildOptions = {}): Promise<Buffer> {
  const tplBuf = await fs.readFile(TEMPLATE_PATH);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tplBuf as any);

  const tpl = wb.getWorksheet(TEMPLATE_SHEET);
  if (!tpl) throw new Error(`Template sheet "${TEMPLATE_SHEET}" not found in daily_testing_format.xlsx`);

  // keep a copy of the blank template sheet, then drop every original tab (they may share names with the new ones)
  const tplModel: any = clone(tpl.model);
  const tplMerges = tpl.model.merges;
  const colNum = (l: string) => l.split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
  const slaveStyles: { r: number; c: number; style: any }[] = [];
  for (const rng of tplMerges) {
    const mm = rng.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!mm) continue;
    for (let r = +mm[2]; r <= +mm[4]; r++)
      for (let c = colNum(mm[1]); c <= colNum(mm[3]); c++)
        if (r !== +mm[2] || c !== colNum(mm[1])) slaveStyles.push({ r, c, style: clone(tpl.getCell(r, c).style) });
  }
  [...wb.worksheets].forEach((w) => wb.removeWorksheet(w.id));

  const made: { ws: ExcelJS.Worksheet; ym: ReportMonth; name: string }[] = [];
  for (const ym of months) {
    const name = `${MONTH_NAMES[ym.month - 1]} - ${ym.year}`;
    const ws = wb.addWorksheet(name);
    const model: any = clone(tplModel);
    model.name = name;
    model.mergeCells = tplMerges;
    ws.model = model;
    slaveStyles.forEach(({ r, c, style }) => { ws.getCell(r, c).style = clone(style); });
    ws.name = name;
    made.push({ ws, ym, name });
  }

  const unmapped: any[] = [];
  const sizes: { name: string; N: number; offset: number }[] = [];
  for (const m of made) {
    const fmt = opts.resolve?.(m.ym) ?? DEFAULT_RESOLVED;
    const { N, offset } = fillMonthSheet(m.ws, m.ym, records, unmapped, fmt, opts.assigned ?? fmt.unitParams?.map((u) => ({ tank: u.unit, parameter: u.parameter })) ?? []);
    sizes.push({ name: m.name, N, offset });
  }

  if (unmapped.length) {
    const u = wb.addWorksheet("Unmapped Records");
    u.addRow(["Date", "Tank / Unit", "Parameter", "Value", "Unit", "Tested By"]).font = { bold: true };
    unmapped.forEach((x) => u.addRow([x.date, x.tank, x.parameter, x.value, x.unit, x.by]));
    u.getColumn(1).numFmt = "yyyy-mm-dd";
    [14, 24, 28, 12, 12, 20].forEach((w, i) => (u.getColumn(i + 1).width = w));
  }

  wb.views = [{ x: 0, y: 0, width: 14805, height: 8010, firstSheet: 0, activeTab: 0, visibility: "visible" } as any];
  const raw = Buffer.from(await wb.xlsx.writeBuffer());
  return graftCharts(raw, tplBuf, sizes);
}