import ExcelJS from "exceljs";

/** move row `from` either to directly below row `after` (inserting a row there) or to the empty row `to` */
export type RowMove = { from: number; after: number } | { from: number; to: number };

/**
 * Rearranges worksheet rows, keeping values, styles, heights, merged cells and formula references correct.
 * (ExcelJS' own insertRow / spliceRows break merged cells and do not update formulas.)
 * Returns old row number -> new row number. Row numbers in `to` are counted before the insertion.
 */
export function relocateRows(ws: ExcelJS.Worksheet, moves: RowMove[], maxCol: number): (row: number) => number {
  const inserts = moves.filter((m): m is { from: number; after: number } => "after" in m);
  const shift = (row: number) => row + inserts.filter((m) => m.after < row).length;
  const target = new Map<number, number>();
  const used = new Map<number, number>();
  for (const m of moves) {
    if ("after" in m) {
      const k = (used.get(m.after) ?? 0) + 1;
      used.set(m.after, k);
      target.set(m.from, shift(m.after) + k);
    } else target.set(m.from, shift(m.to));
  }
  const mapRow = (row: number) => target.get(row) ?? shift(row);
  if (!moves.length) return mapRow;

  const shiftFormula = (f: string) =>
    f.split(/("(?:[^"]|"")*")/).map((part, i) =>
      i % 2 ? part : part.replace(/(?<![A-Za-z_])(\$?[A-Z]{1,3}\$?)(\d+)(?![\d(A-Za-z_])/g, (_m, col: string, row: string) => `${col}${mapRow(Number(row))}`),
    ).join("");

  const merges: string[] = [...((ws.model as any).merges ?? [])];
  const last = Math.max(ws.rowCount, ...moves.map((m) => m.from));
  const rows = [];
  for (let r = 1; r <= last; r++) {
    const row = ws.getRow(r);
    const cells = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = ws.getCell(r, c);
      const slave = cell.isMerged && cell.master.address !== cell.address;
      const value: any = slave ? null : cell.value;
      const isFormula = !!value && typeof value === "object" && ("formula" in value || "sharedFormula" in value);
      cells.push({ value: isFormula ? { formula: shiftFormula(cell.formula) } : value, style: JSON.parse(JSON.stringify(cell.style ?? {})) });
    }
    rows.push({ r, height: row.height, hidden: row.hidden, cells });
  }
  for (const range of merges) ws.unMergeCells(range);
  const end = Math.max(...rows.map((x) => mapRow(x.r)), last);
  for (let r = 1; r <= end; r++) {
    const row = ws.getRow(r);
    row.height = undefined as any;
    row.hidden = false;
    for (let c = 1; c <= maxCol; c++) { const cell = ws.getCell(r, c); cell.value = null; cell.style = {}; }
  }
  for (const x of rows) {
    const row = ws.getRow(mapRow(x.r));
    if (x.height) row.height = x.height;
    if (x.hidden) row.hidden = true;
    x.cells.forEach((s, i) => { const cell = row.getCell(i + 1); cell.value = s.value; });
  }
  for (const range of merges) {
    ws.mergeCells(range.replace(/(\d+)/g, (n) => String(mapRow(Number(n)))));
  }
  // styles last: merging copies the first cell's style over the others
  for (const x of rows) x.cells.forEach((s, i) => { ws.getCell(mapRow(x.r), i + 1).style = s.style; });
  return mapRow;
}