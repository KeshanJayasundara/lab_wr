// Reads the "Microorganism record" Excel workbook (past data) into plain samples.
// No database code in here, so it can be tested on its own and used by the import API.
//
// Layout it understands (one sheet per month):
//   row 1  tank name above the first column of each tank block   ("Aeration Tank 01", "Aeration Tank 2")
//   row 2  group of the columns                                  ("Protozoa", "Metozoa", ...)
//   row 3  microorganism names, ending with a "Total" column     ("Sessile Ciliates" ... "Total")
//   then   for every day:  a "Nos" row (counts)  and a "%" row (formulas, ignored)
// Tank blocks sit side by side. Columns after "Total" (SV30, MLSS ...) are not microorganisms and are ignored.
import type ExcelJS from "exceljs";
import { cleanName, MAX_COUNT } from "@/lib/microbe";

export type ParsedSample = {
  sheet: string;
  row: number;
  date: string; // YYYY-MM-DD
  tank: string; // tank name as written in the sheet
  counts: Record<string, number>; // organism key -> count (only counts above 0)
  total: number;
  error?: string; // set when the sample cannot be imported
};

export type ParsedOrganism = {
  key: string;
  name: string;
  group: string; // "Protozoa" / "Metozoa" ... or "" when the sheet has none
  sheets: string[]; // sheets in which it has at least one count
};

export type ParsedSheet = {
  name: string;
  samples: number; // days with at least one count
  empty: number; // dated rows without any count (skipped)
  template: boolean; // blank layout sheet such as "Formate -2026"
};

export type ParsedMicrobeFile = {
  sheets: ParsedSheet[];
  tanks: string[];
  organisms: ParsedOrganism[];
  samples: ParsedSample[];
  notes: string[];
};

/** "Sessile  Ciliates" / "sessile ciliates" / "Sessile-Ciliates" -> same key. Also treats Metazoa/Metozoa alike. */
export const looseKey = (v: string) =>
  v.toLowerCase().replace(/metazoa/g, "metozoa").replace(/[^\p{L}\p{N}]+/gu, "");

/** "Aeration Tank 2" -> "Aeration Tank 02" */
export function tidyPoint(v: string) {
  const name = cleanName(v);
  return name.replace(/(\d+)$/, (n) => n.padStart(2, "0"));
}

const NO_DATA = new Set(["", "-", "–", "—", "nil", "n/a", "na", "null"]);

// ExcelJS gives formulas as { formula, result }, rich text as { richText }, errors as { error }
function plain(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as any;
    if ("error" in o) return null;
    if ("result" in o) return plain(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text).join("");
    if ("text" in o) return String(o.text);
    return null;
  }
  return v;
}

const text = (v: ExcelJS.CellValue) => {
  const p = plain(v);
  return typeof p === "string" ? cleanName(p) : typeof p === "number" ? String(p) : "";
};

const pad = (n: number) => String(n).padStart(2, "0");

/** A real calendar date from an Excel date, "2026-03-15" or "15/03/2026". null when it is not a date. */
export function parseDay(v: ExcelJS.CellValue): string | null {
  const p = plain(v);
  let y: number, m: number, d: number;
  if (p instanceof Date) {
    if (isNaN(p.getTime())) return null;
    // Excel dates have no time zone: ExcelJS returns them as UTC midnight
    y = p.getUTCFullYear(); m = p.getUTCMonth() + 1; d = p.getUTCDate();
  } else if (typeof p === "string") {
    const s = p.trim();
    let r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
    if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) { d = +r[1]; m = +r[2]; y = +r[3]; }
    else return null;
  } else return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

type Cell = { count: number } | { error: string } | null;

// blank, "-", 0 and error cells all mean "no count"
function readCount(v: ExcelJS.CellValue): Cell {
  const p = plain(v);
  if (p === null || p === undefined) return null;
  let n: number;
  if (typeof p === "number") n = p;
  else if (typeof p === "string") {
    const s = p.trim();
    if (NO_DATA.has(s.toLowerCase())) return null;
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return { error: `"${s}" is not a number` };
    n = Number(s);
  } else return { error: "is not a number" };
  if (!Number.isFinite(n)) return null;
  if (n < 0 || !Number.isInteger(n)) return { error: `${n} is not a whole number from 0 up` };
  if (n > MAX_COUNT) return { error: `${n} is too large` };
  return n === 0 ? null : { count: n };
}

type Block = { tank: string; first: number; last: number; groups: string[]; names: string[]; keys: string[] };

const colLetter = (n: number) => {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export function parseMicrobeWorkbook(wb: ExcelJS.Workbook): ParsedMicrobeFile {
  const out: ParsedMicrobeFile = { sheets: [], tanks: [], organisms: [], samples: [], notes: [] };
  const organisms = new Map<string, ParsedOrganism>();
  const seen = new Map<string, ParsedSample>(); // "date|tank" -> first sample that had data

  for (const ws of wb.worksheets) {
    const template = /format|template/i.test(ws.name);
    const sheet: ParsedSheet = { name: ws.name, samples: 0, empty: 0, template };
    out.sheets.push(sheet);

    // header row = the row that holds "Sessile Ciliates" (the first microorganism column)
    let headerRow = 0;
    for (let r = 1; r <= Math.min(ws.rowCount, 15) && !headerRow; r++) {
      ws.getRow(r).eachCell((c) => { if (/^sessile/i.test(text(c.value))) headerRow = r; });
    }
    if (!headerRow) { out.notes.push(`Sheet "${ws.name}": no microorganism header row found (skipped)`); continue; }

    // one block per "Sessile Ciliates" column, up to the next "Total" column
    const hr = ws.getRow(headerRow);
    const blocks: Block[] = [];
    hr.eachCell((c, col) => {
      if (!/^sessile/i.test(text(c.value))) return;
      let last = 0;
      for (let k = col + 1; k <= ws.columnCount && !last; k++) if (/^total$/i.test(text(hr.getCell(k).value))) last = k - 1;
      if (!last) { out.notes.push(`Sheet "${ws.name}": no "Total" column after ${colLetter(col)}${headerRow} (block skipped)`); return; }
      let tank = "";
      for (let r = 1; r < headerRow - 1 && !tank; r++) tank = text(ws.getCell(r, col).value);
      tank = cleanName(tank) || `Tank ${blocks.length + 1}`;

      const groupRow = ws.getRow(headerRow - 1);
      let group = "";
      const groups: string[] = [], names: string[] = [], keys: string[] = [];
      for (let k = col; k <= last; k++) {
        group = text(groupRow.getCell(k).value) || group;
        groups.push(group);
        names.push(text(hr.getCell(k).value));
        keys.push(looseKey(names[names.length - 1]));
      }
      blocks.push({ tank, first: col, last, groups, names, keys });
    });
    if (blocks.length === 0) continue;
    for (const b of blocks) if (!out.tanks.includes(b.tank)) out.tanks.push(b.tank);

    const labelCol = blocks[0].first - 1; // "Nos" / "%"
    const dateCol = blocks[0].first - 2;
    if (dateCol < 1) { out.notes.push(`Sheet "${ws.name}": no date column before the first block (skipped)`); continue; }

    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      if (!/^nos$/i.test(text(row.getCell(labelCol).value))) continue; // "%" rows, charts below the table
      const date = parseDay(row.getCell(dateCol).value);
      if (!date) continue; // "Average" row and similar

      let rowHasData = false;
      for (const b of blocks) {
        const counts: Record<string, number> = {};
        let total = 0;
        let error = "";
        for (let i = 0; i < b.keys.length; i++) {
          if (!b.keys[i]) continue;
          const cellRef = `${colLetter(b.first + i)}${r}`;
          const c = readCount(row.getCell(b.first + i).value);
          if (!c) continue;
          if ("error" in c) { error ||= `${cellRef}: ${c.error}`; continue; }
          counts[b.keys[i]] = (counts[b.keys[i]] ?? 0) + c.count;
          total += c.count;
          const o = organisms.get(b.keys[i]) ?? { key: b.keys[i], name: b.names[i], group: b.groups[i], sheets: [] };
          if (!o.sheets.includes(ws.name)) o.sheets.push(ws.name);
          organisms.set(b.keys[i], o);
        }
        if (!error && total === 0) continue; // nothing counted for this tank on this day
        rowHasData = true;

        const sample: ParsedSample = { sheet: ws.name, row: r, date, tank: b.tank, counts, total };
        if (error) sample.error = error;
        else {
          const key = `${date}|${b.tank.toLowerCase()}`;
          const first = seen.get(key);
          if (first) sample.error = `Same day and tank is already in sheet "${first.sheet}" (row ${first.row})`;
          else seen.set(key, sample);
        }
        out.samples.push(sample);
        sheet.samples += 1;
      }
      if (!rowHasData) sheet.empty += 1;
    }
  }

  out.organisms = [...organisms.values()];
  return out;
}