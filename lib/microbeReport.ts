/**
 * Excel builders for the Microorganism reports (no database code in here, so it can be tested on its own).
 *
 *  buildMicrobeRecord  - "Microorganism record" (the 2026 workbook layout): one sheet per month, one block per tank (sample point):
 *                        counts ("Nos" row) and percentages ("%" row) for every sample day, Total, SV30, MLSS, MLVSS,
 *                        SVI, F/M, Sludge load, Flow, BOD5 and an Average row. Under that, one table per microorganism
 *                        (and one for Total) and per tank: Date, its %, SV30, MLSS, MLVSS, SVI, F/M, Sludge load.
 *                        Every microorganism of the report gets its table automatically (a newly added one too).
 *                        Calculated cells are live Excel formulas.
 *
 * What is printed (columns, names, order, constants) comes from the Microorganism report format
 * (lib/microbeReportFormat.ts, edited in Manage Report Formats > Microorganism).
 */
import ExcelJS from "exceljs";
import {
  CHAR_DEFS, charLabel, charShown, orderOrganisms, resolvePoints,
  type CharKey, type ColumnInfo, type MicrobeReportFormat, type OrganismInfo, type PointInfo,
} from "./microbeReportFormat";

export type DayFigures = {
  /** [tank 1, tank 2] */
  sv30: [number | null, number | null];
  mlss: [number | null, number | null];
  bod5: number | null;
  flow: number | null;
};
/** "YYYY-MM-DD" -> figures taken from the Daily Testing results */
export type DailyFigures = Map<string, DayFigures>;
export type MicrobeSampleRow = { date: string; point: string; counts: Record<string, number> };
export type MonthInput = {
  year: number;
  month: number; // 1..12
  fmt: MicrobeReportFormat;
  samples: MicrobeSampleRow[];
  organisms: OrganismInfo[];
  daily: DailyFigures;
};

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const sheetNameOf = (m: { year: number; month: number }) => `${MONTH_NAMES[m.month - 1]}-${m.year}`;

const letter = (n: number) => {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const ref = (col: number, row: number) => `${letter(col)}${row}`;
const pk = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const avg = (xs: (number | null)[]) => {
  const n = xs.filter(isNum);
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
};

// ---------- the numbers of one tank on one day ----------
type BlockDay = {
  counts: number[] | null; // one per column; null = no sample of this tank on this day
  total: number | null;
  sv30: number | null; mlss: number | null; mlvss: number | null; svi: number | null; fm: number | null; sl: number | null;
  flow: number | null; bod5: number | null;
};
type Block = { point: PointInfo; days: Map<string, BlockDay> };
type Prepared = { cols: ColumnInfo[]; blocks: Block[]; dates: string[] };

export function prepareMonth(m: MonthInput): Prepared {
  const fmt = m.fmt;
  const used = new Set<string>();
  for (const s of m.samples) for (const id of Object.keys(s.counts)) used.add(id);
  // removed organisms only keep a column while they still have counts in the month
  const cols = orderOrganisms(fmt, m.organisms).filter((o) => !o.hidden && (o.isActive || used.has(o.id)));
  if (cols.length === 0) throw new Error("No microorganism column is left to print. Show at least one microorganism in the report format.");

  const found = [...new Set(m.samples.map((s) => s.point))];
  const points = resolvePoints(fmt, found).filter((p) => !p.hidden && found.some((f) => pk(f) === pk(p.name)));
  if (points.length === 0) throw new Error("Every sample point is hidden in the report format.");

  const blocks: Block[] = points.map((point) => ({ point, days: new Map() }));
  const dates = new Set<string>();
  for (const s of m.samples) if (points.some((p) => pk(p.name) === pk(s.point))) dates.add(s.date);

  for (const b of blocks) {
    for (const date of dates) {
      const s = m.samples.find((x) => x.date === date && pk(x.point) === pk(b.point.name));
      const counts = s ? cols.map((c) => s.counts[c.id] ?? 0) : null;
      const total = counts ? counts.reduce((a, c) => a + c, 0) : null;

      const d = m.daily.get(date);
      const t = b.point.tankNo;
      const sv30 = t && d ? d.sv30[t - 1] : null;
      const mlss = t && d ? d.mlss[t - 1] : null;
      const factor = t === 2 ? fmt.mlvssFactor2 : fmt.mlvssFactor1;
      const mlvss = isNum(mlss) ? mlss * factor : null;
      const flow = d?.flow ?? null;
      const bod5 = d?.bod5 ?? null;
      b.days.set(date, {
        counts, total, sv30, mlss, mlvss, flow, bod5,
        svi: isNum(sv30) && isNum(mlss) && mlss > 0 ? (sv30 / mlss) * 10000 : null,
        fm: isNum(bod5) && isNum(flow) && isNum(mlvss) && mlvss > 0 ? ((bod5 / fmt.flowSplit) * flow) / (mlvss * fmt.tankVolume) : null,
        sl: isNum(bod5) && isNum(mlss) && mlss > 0 ? bod5 / mlss : null,
      });
    }
  }
  return { cols, blocks, dates: [...dates].sort() };
}

// ---------- styling ----------
const thin: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF9CA3AF" } }, left: { style: "thin", color: { argb: "FF9CA3AF" } },
  bottom: { style: "thin", color: { argb: "FF9CA3AF" } }, right: { style: "thin", color: { argb: "FF9CA3AF" } },
};
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const FILL_TITLE = fill("FFD6E4F0");
const FILL_GROUP = fill("FFE8F0F8");
const FILL_HEAD = fill("FFF1F5F9");
const FILL_AVG = fill("FFFEF9E7");
const center: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle", wrapText: true };

const CHAR_FORMAT: Record<CharKey, string> = { sv30: "0", mlss: "0", mlvss: "0", svi: "0.0", fm: "0.00", sl: "0.00", flow: "0", bod5: "0" };

function style(cell: ExcelJS.Cell, o: { bold?: boolean; fill?: ExcelJS.Fill; numFmt?: string; italic?: boolean; size?: number; color?: string } = {}) {
  cell.border = thin;
  cell.alignment = center;
  cell.font = { name: "Calibri", size: o.size ?? 10, bold: o.bold, italic: o.italic, color: o.color ? { argb: o.color } : undefined };
  if (o.fill) cell.fill = o.fill;
  if (o.numFmt) cell.numFmt = o.numFmt;
}
const merge = (ws: ExcelJS.Worksheet, r1: number, c1: number, r2: number, c2: number) => {
  if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
};
const utcDate = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)));

function pageSetup(ws: ExcelJS.Worksheet) {
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };
}

// ---------- 1) Microorganism record ----------
type BlockLayout = { first: number; totalCol: number; chars: Partial<Record<CharKey, number>>; last: number };

function layoutBlocks(blocks: Block[], nCols: number, fmt: MicrobeReportFormat): BlockLayout[] {
  let c = 5; // A, B = margin, C = date, D = "Nos" / "%"
  return blocks.map((_, bi) => {
    const first = c;
    c += nCols;
    const totalCol = c++;
    const chars: Partial<Record<CharKey, number>> = {};
    for (const d of CHAR_DEFS) {
      if (!charShown(fmt, d.key)) continue;
      if ((d.key === "flow" || d.key === "bod5") && bi !== blocks.length - 1) continue; // printed once, in the last block
      chars[d.key] = c++;
    }
    const last = c - 1;
    c++; // empty column between two blocks
    return { first, totalCol, chars, last };
  });
}

function fillRecordSheet(ws: ExcelJS.Worksheet, m: MonthInput) {
  const fmt = m.fmt;
  const { cols, blocks, dates } = prepareMonth(m);
  const lay = layoutBlocks(blocks, cols.length, fmt);
  const lastLay = lay[lay.length - 1];
  const pct = fmt.showPercentRow;
  const step = pct ? 2 : 1;
  const firstRow = 4;
  const lastRow = firstRow + dates.length * step - 1;
  const nosRows = dates.map((_, i) => firstRow + i * step);
  const pctRows = pct ? nosRows.map((r) => r + 1) : [];

  // column widths
  ws.getColumn(1).width = 2; ws.getColumn(2).width = 2; ws.getColumn(3).width = 11; ws.getColumn(4).width = 14;
  blocks.forEach((_, bi) => {
    const L = lay[bi];
    for (let i = 0; i < cols.length; i++) ws.getColumn(L.first + i).width = 12.5;
    ws.getColumn(L.totalCol).width = 9;
    for (const k of Object.keys(L.chars) as CharKey[]) ws.getColumn(L.chars[k]!).width = k === "sl" ? 18 : 12.5;
    ws.getColumn(L.last + 1).width = 3;
  });

  // rows "group" (Protozoa / Metozoa / Other Characteristics) and "names" of one tank block; also used again above the Average rows
  function drawGroupAndNames(b: Block, L: BlockLayout, rowGroup: number, rowNames: number) {
    // groups of neighbouring columns of the same category ("Protozoa", "Metozoa" ...)
    let i = 0;
    while (i < cols.length) {
      let j = i;
      while (j + 1 < cols.length && cols[j + 1].category === cols[i].category) j++;
      merge(ws, rowGroup, L.first + i, rowGroup, L.first + j);
      ws.getCell(rowGroup, L.first + i).value = cols[i].category;
      for (let c = L.first + i; c <= L.first + j; c++) style(ws.getCell(rowGroup, c), { bold: true, fill: FILL_GROUP });
      i = j + 1;
    }
    style(ws.getCell(rowGroup, L.totalCol), { fill: FILL_GROUP });
    const charCols = Object.values(L.chars) as number[];
    if (charCols.length) {
      const c1 = Math.min(...charCols), c2 = Math.max(...charCols);
      merge(ws, rowGroup, c1, rowGroup, c2);
      ws.getCell(rowGroup, c1).value = "Other Characteristics";
      for (let c = c1; c <= c2; c++) style(ws.getCell(rowGroup, c), { bold: true, fill: FILL_GROUP });
    }
    cols.forEach((o, k) => { ws.getCell(rowNames, L.first + k).value = o.label; style(ws.getCell(rowNames, L.first + k), { bold: true, fill: FILL_HEAD }); });
    ws.getCell(rowNames, L.totalCol).value = "Total";
    style(ws.getCell(rowNames, L.totalCol), { bold: true, fill: FILL_HEAD });
    for (const k of Object.keys(L.chars) as CharKey[]) {
      ws.getCell(rowNames, L.chars[k]!).value = charLabel(fmt, k);
      style(ws.getCell(rowNames, L.chars[k]!), { bold: true, fill: FILL_HEAD });
    }
  }

  // header: row 1 = tank title, row 2 = group, row 3 = column names
  ws.getRow(1).height = 20; ws.getRow(2).height = 18; ws.getRow(3).height = 48;
  merge(ws, 3, 3, 3, 4);
  ws.getCell(3, 3).value = "Date";
  style(ws.getCell(3, 3), { bold: true, fill: FILL_HEAD });
  style(ws.getCell(3, 4), { bold: true, fill: FILL_HEAD });

  blocks.forEach((b, bi) => {
    const L = lay[bi];
    merge(ws, 1, L.first, 1, L.last);
    ws.getCell(1, L.first).value = b.point.title;
    for (let c = L.first; c <= L.last; c++) style(ws.getCell(1, c), { bold: true, size: 11, fill: FILL_TITLE });

    drawGroupAndNames(b, L, 2, 3);
  });

  // data rows
  dates.forEach((date, di) => {
    const nr = nosRows[di];
    const pr = pct ? nr + 1 : 0;
    merge(ws, nr, 3, pct ? pr : nr, 3);
    ws.getCell(nr, 3).value = utcDate(date);
    style(ws.getCell(nr, 3), { bold: true, numFmt: "d-mmm" });
    if (pct) style(ws.getCell(pr, 3), {});
    ws.getCell(nr, 4).value = "Nos"; style(ws.getCell(nr, 4), { bold: true });
    if (pct) { ws.getCell(pr, 4).value = "%"; style(ws.getCell(pr, 4), { bold: true, italic: true }); }

    blocks.forEach((b, bi) => {
      const L = lay[bi];
      const d = b.days.get(date)!;
      const cOf = (k: CharKey) => L.chars[k];
      // style every cell of the block first, so empty cells still have borders
      for (let c = L.first; c <= L.last; c++) { style(ws.getCell(nr, c), {}); if (pct) style(ws.getCell(pr, c), { italic: true, color: "FF475569" }); }

      if (d.counts) {
        cols.forEach((_, k) => { ws.getCell(nr, L.first + k).value = d.counts![k]; });
        const rng = `${ref(L.first, nr)}:${ref(L.first + cols.length - 1, nr)}`;
        const tot = ref(L.totalCol, nr);
        ws.getCell(nr, L.totalCol).value = { formula: `IF(COUNT(${rng})=0,"",SUM(${rng}))`, result: d.total ?? "" };
        ws.getCell(nr, L.totalCol).font = { name: "Calibri", size: 10, bold: true };
        if (pct) {
          cols.forEach((_, k) => {
            const cell = ref(L.first + k, nr);
            const result = d.total && d.total > 0 ? (d.counts![k] / d.total) * 100 : "";
            const pc = ws.getCell(pr, L.first + k);
            pc.value = { formula: `IF(ISNUMBER(${tot}),IF(${tot}>0,(${cell}/${tot})*100,""),"")`, result };
            pc.numFmt = "0";
          });
        }
      }

      // calculated characteristics: formulas over the cells of this row (plain numbers if a source column is not printed)
      const put = (k: CharKey, value: number | null, formula?: string) => {
        const col = cOf(k);
        if (!col) return;
        const cell = ws.getCell(nr, col);
        cell.numFmt = CHAR_FORMAT[k];
        if (formula) cell.value = { formula, result: value ?? "" };
        else if (value !== null) cell.value = value;
      };
      const at = (k: CharKey) => (cOf(k) ? ref(cOf(k)!, nr) : null);
      const flowRef = lastLay.chars.flow ? ref(lastLay.chars.flow, nr) : null; // flow + BOD5 sit in the last block
      const bodRef = lastLay.chars.bod5 ? ref(lastLay.chars.bod5, nr) : null;
      put("sv30", d.sv30);
      put("mlss", d.mlss);
      const factor = b.point.tankNo === 2 ? fmt.mlvssFactor2 : fmt.mlvssFactor1;
      put("mlvss", d.mlvss, at("mlss") ? `IF(ISNUMBER(${at("mlss")}),${at("mlss")}*${factor},"")` : undefined);
      put("svi", d.svi, at("sv30") && at("mlss") ? `IF(AND(ISNUMBER(${at("sv30")}),ISNUMBER(${at("mlss")})),IF(${at("mlss")}>0,(${at("sv30")}/${at("mlss")})*10000,""),"")` : undefined);
      put("fm", d.fm, at("mlvss") && flowRef && bodRef
        ? `IF(AND(ISNUMBER(${bodRef}),ISNUMBER(${flowRef}),ISNUMBER(${at("mlvss")})),IF(${at("mlvss")}>0,((${bodRef}/${fmt.flowSplit})*${flowRef})/(${at("mlvss")}*${fmt.tankVolume}),""),"")` : undefined);
      put("sl", d.sl, at("mlss") && bodRef ? `IF(AND(ISNUMBER(${bodRef}),ISNUMBER(${at("mlss")})),IF(${at("mlss")}>0,${bodRef}/${at("mlss")},""),"")` : undefined);
      put("flow", d.flow);
      put("bod5", d.bod5);
    });
  });

  // average of the month (only the "Nos" rows are averaged for Nos, only the "%" rows for %)
  let nextRow = lastRow + 2; // first free row under the daily rows / the Average rows
  if (fmt.showAverageRow && dates.length) {
    // the column names are printed once more above the averages (as in the 2026 workbook)
    const hg = lastRow + 2, hn = lastRow + 3;
    ws.getRow(hn).height = 32;
    merge(ws, hn, 3, hn, 4);
    ws.getCell(hn, 3).value = "Microbe";
    style(ws.getCell(hn, 3), { bold: true, fill: FILL_HEAD }); style(ws.getCell(hn, 4), { bold: true, fill: FILL_HEAD });
    blocks.forEach((b, bi) => drawGroupAndNames(b, lay[bi], hg, hn));
    const ar = lastRow + 4;
    const apr = ar + 1;
    nextRow = (pct ? apr : ar) + 2;
    merge(ws, ar, 3, pct ? apr : ar, 3);
    ws.getCell(ar, 3).value = "Average";
    style(ws.getCell(ar, 3), { bold: true, fill: FILL_AVG });
    if (pct) style(ws.getCell(apr, 3), { fill: FILL_AVG });
    ws.getCell(ar, 4).value = "Nos"; style(ws.getCell(ar, 4), { bold: true, fill: FILL_AVG });
    if (pct) { ws.getCell(apr, 4).value = "%"; style(ws.getCell(apr, 4), { bold: true, italic: true, fill: FILL_AVG }); }

    blocks.forEach((b, bi) => {
      const L = lay[bi];
      for (let c = L.first; c <= L.last; c++) { style(ws.getCell(ar, c), { bold: true, fill: FILL_AVG, numFmt: "0.0" }); if (pct) style(ws.getCell(apr, c), { italic: true, fill: FILL_AVG, numFmt: "0.0" }); }
      const days = dates.map((dt) => b.days.get(dt)!);
      const avgCell = (col: number, rows: number[], values: (number | null)[], target: number) => {
        if (rows.length === 0) return;
        ws.getCell(target, col).value = { formula: `IFERROR(AVERAGE(${rows.map((r) => ref(col, r)).join(",")}),"")`, result: avg(values) ?? "" };
      };
      cols.forEach((_, k) => {
        avgCell(L.first + k, nosRows, days.map((d) => (d.counts ? d.counts[k] : null)), ar);
        if (pct) avgCell(L.first + k, pctRows, days.map((d) => (d.counts && d.total ? (d.counts[k] / d.total) * 100 : null)), apr);
      });
      avgCell(L.totalCol, nosRows, days.map((d) => d.total), ar);
      for (const k of Object.keys(L.chars) as CharKey[]) {
        avgCell(L.chars[k]!, nosRows, days.map((d) => d[k]), ar);
        ws.getCell(ar, L.chars[k]!).numFmt = CHAR_FORMAT[k] === "0" ? "0.0" : CHAR_FORMAT[k];
      }
    });
  }

  // one table per microorganism (+ Total) and per tank, under the daily rows
  const widen = (col: number, w: number) => { const cur = ws.getColumn(col).width ?? 0; if (cur < w) ws.getColumn(col).width = w; };
  const anaChars = CHAR_DEFS.map((d) => d.key).filter((k) => k !== "flow" && k !== "bod5" && charShown(fmt, k));
  const tables: { label: string; colIdx: number | "total" }[] = [
    ...cols.map((o, k) => ({ label: o.label, colIdx: k as number | "total" })),
    { label: "Total Microorganism count", colIdx: "total" },
  ];
  let band = nextRow + 1;
  blocks.forEach((b, bi) => {
    const L = lay[bi];
    const dayOf = (date: string) => b.days.get(date)!;
    let c0 = 3;
    tables.forEach((t) => {
      const isTotal = t.colIdx === "total";
      const width = 2 + anaChars.length; // Date, value, characteristics
      const colOfValue = c0 + 1;
      // title
      merge(ws, band, c0, band, c0 + width - 1);
      ws.getCell(band, c0).value = `${t.label} (${b.point.title})`;
      for (let c = c0; c < c0 + width; c++) style(ws.getCell(band, c), { bold: true, size: 11, fill: FILL_TITLE });
      // header
      const hr = band + 1;
      ws.getCell(hr, c0).value = "Date";
      ws.getCell(hr, colOfValue).value = isTotal ? "Total" : t.label;
      anaChars.forEach((k, i) => { ws.getCell(hr, c0 + 2 + i).value = charLabel(fmt, k); });
      for (let c = c0; c < c0 + width; c++) style(ws.getCell(hr, c), { bold: true, fill: FILL_HEAD });
      ws.getRow(band).height = 20; ws.getRow(hr).height = 48;
      widen(c0, 11); widen(colOfValue, 14);
      anaChars.forEach((k, i) => widen(c0 + 2 + i, k === "sl" ? 18 : 12.5));

      dates.forEach((date, di) => {
        const r = hr + 1 + di * step;
        const src = nosRows[di];
        const d = dayOf(date);
        // every cell spans the same 1-2 rows as the daily rows above
        for (let c = c0; c < c0 + width; c++) { style(ws.getCell(r, c), {}); if (step === 2) { style(ws.getCell(r + 1, c), {}); merge(ws, r, c, r + 1, c); } }
        const dc = ws.getCell(r, c0);
        dc.value = utcDate(date);
        dc.numFmt = "d-mmm"; dc.font = { name: "Calibri", size: 10, bold: true };

        const vc = ws.getCell(r, colOfValue);
        if (d.counts) {
          if (isTotal) {
            vc.value = { formula: `${ref(L.totalCol, src)}`, result: d.total ?? "" };
            vc.numFmt = "0";
          } else {
            const k = t.colIdx as number;
            const cell = ref(L.first + k, src), tot = ref(L.totalCol, src);
            vc.value = { formula: `IF(ISNUMBER(${tot}),IF(${tot}>0,(${cell}/${tot})*100,""),"")`, result: d.total && d.total > 0 ? (d.counts[k] / d.total) * 100 : "" };
            vc.numFmt = "0";
          }
        }
        anaChars.forEach((k, i) => {
          const col = L.chars[k];
          const cc = ws.getCell(r, c0 + 2 + i);
          const v = d[k];
          if (!col) return;
          cc.numFmt = CHAR_FORMAT[k];
          cc.value = { formula: `IF(ISNUMBER(${ref(col, src)}),${ref(col, src)},"")`, result: isNum(v) ? v : "" };
        });
      });
      c0 += width + 1;
    });
    band += 2 + dates.length * step + 2; // title + header + rows + gap
  });

  ws.views = [{ state: "frozen", xSplit: 4, ySplit: 3 }];
  pageSetup(ws);
}

export async function buildMicrobeRecord(months: MonthInput[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "NWSDB LIMS";
  for (const m of months) fillRecordSheet(wb.addWorksheet(sheetNameOf(m)), m);
  if (months.length === 0) throw new Error("No microorganism samples to export");
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- on-screen preview (same numbers as the Excel files, laid out one row per day so a person can read it) ----------
export type PreviewChars = Record<CharKey, number | null>;
export type PreviewDay = { date: string; counts: number[] | null; pct: (number | null)[] | null; total: number | null; chars: PreviewChars };
export type PreviewTank = {
  title: string;
  tankNo: 1 | 2 | null;
  days: PreviewDay[];
  average: { counts: (number | null)[]; pct: (number | null)[]; total: number | null; chars: PreviewChars } | null;
};
export type MonthPreview = {
  year: number;
  month: number;
  sheet: string;
  columns: { id: string; label: string; category: string }[];
  /** characteristics printed in the Microorganism record (in order, with the names of the report format) */
  shownChars: { key: CharKey; label: string }[];
  showPercent: boolean;
  showAverage: boolean;
  fullCount: { title: string; dateLabel: string; moLabel: string; mlvssLabel: string; fmLabel: string; sviLabel: string };
  tanks: PreviewTank[];
};

const CHAR_KEYS: CharKey[] = ["sv30", "mlss", "mlvss", "svi", "fm", "sl", "flow", "bod5"];

export function previewMonth(m: MonthInput): MonthPreview {
  const fmt = m.fmt;
  const { cols, blocks, dates } = prepareMonth(m);
  const tanks: PreviewTank[] = blocks.map((b) => {
    const days: PreviewDay[] = dates.map((date) => {
      const d = b.days.get(date)!;
      const chars = Object.fromEntries(CHAR_KEYS.map((k) => [k, d[k]])) as PreviewChars;
      return {
        date,
        counts: d.counts,
        pct: d.counts ? d.counts.map((c) => (d.total && d.total > 0 ? (c / d.total) * 100 : null)) : null,
        total: d.total,
        chars,
      };
    });
    const withCounts = days.filter((d) => d.counts);
    const average = days.length === 0 ? null : {
      counts: cols.map((_, k) => avg(withCounts.map((d) => d.counts![k]))),
      pct: cols.map((_, k) => avg(withCounts.map((d) => d.pct![k]))),
      total: avg(days.map((d) => d.total)),
      chars: Object.fromEntries(CHAR_KEYS.map((k) => [k, avg(days.map((d) => d.chars[k]))])) as PreviewChars,
    };
    return { title: b.point.title, tankNo: b.point.tankNo, days, average };
  });
  return {
    year: m.year, month: m.month, sheet: sheetNameOf(m),
    columns: cols.map((c) => ({ id: c.id, label: c.label, category: c.category })),
    shownChars: CHAR_DEFS.filter((d) => charShown(fmt, d.key)).map((d) => ({ key: d.key, label: charLabel(fmt, d.key) })),
    showPercent: fmt.showPercentRow,
    showAverage: fmt.showAverageRow,
    fullCount: { ...fmt.fullCount },
    tanks,
  };
}