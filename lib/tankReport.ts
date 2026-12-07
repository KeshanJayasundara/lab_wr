// Tank Operator monthly report as a PDF. Same look as the Gali report (lib/galiReport.ts): green title, facility lines,
// month + generated time, summary boxes, shaded table header, striped rows, "Page x of y" footer.
// No extra npm package is needed - the PDF is written by hand (A4 landscape, Helvetica).
// Every table uses the full page width; wide tables are split into column groups so every parameter stays readable.

import { monthLabel, type MonthKey } from "@/lib/galiReport";

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // lab works on Sri Lanka time (UTC+5:30, no DST)
const pad = (n: number) => String(n).padStart(2, "0");

// "2026-11-20 14:35" in Sri Lanka time
function formatColombo(value: Date | string) {
  const d = new Date(new Date(value).getTime() + COLOMBO_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-11-25" -> "Wed 25 Nov 2026"
function formatDay(date: string) {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return date;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return `${WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]} ${d} ${MONTHS[mo - 1]} ${y}`;
}

export type TankReportParam = {
  id: string;
  name: string;
  unit: string | null;
  min: number | null;
  max: number | null;
  checkMode: string; // "SINGLE" | "IN_OUT"
  frequency: string; // "SHIFT" | "DAILY"
};

export type TankReportReading = {
  date: string; // YYYY-MM-DD
  shiftNo: number; // 0 = once a day
  values: Record<string, number>;
  valuesOut: Record<string, number> | null;
  recordedBy: string;
};

export type TankReportTank = { name: string; parameters: TankReportParam[]; readings: TankReportReading[] };

type Color = [number, number, number];

const PAGE_W = 841.89; // A4 landscape (points)
const PAGE_H = 595.28;
const MARGIN = 40;
const ROW_H = 18;
const HEAD_H = 44; // tallest possible table header (used to check there is room on the page)
const FOOTER_Y = 24;
const CONTENT_W = PAGE_W - MARGIN * 2;

const DATE_W = 84;
const SHIFT_W = 104;
const BY_MIN = 120; // "Recorded By" gets all the width the value columns do not use
const VAL_MIN = 70;
const VAL_MAX = 120;

const GREEN: Color = [0.02, 0.49, 0.33];
const RED: Color = [0.75, 0.1, 0.1];
const DARK: Color = [0.1, 0.13, 0.18];
const GRAY: Color = [0.4, 0.45, 0.5];
const HEAD_BG: Color = [0.9, 0.95, 0.93];
const STAT_BG: Color = [0.93, 0.97, 0.95];
const RED_BG: Color = [1, 0.92, 0.92];

// The built-in PDF font only knows Latin-1 characters - anything else becomes "?"
function clean(text: string) {
  return String(text ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function esc(text: string) {
  return clean(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

// Cut text that is too long for its column (approximate Helvetica width)
function fit(text: string, width: number, size: number) {
  const t = clean(text);
  const maxChars = Math.max(1, Math.floor((width - 6) / (size * 0.55)));
  return t.length > maxChars ? t.slice(0, Math.max(1, maxChars - 1)) + "." : t;
}

const textWidth = (text: string, size: number, bold = false) => clean(text).length * size * (bold ? 0.58 : 0.54);

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (c: Color) => `${c[0]} ${c[1]} ${c[2]}`;

class Page {
  ops: string[] = [];
  text(x: number, y: number, str: string, opts: { size?: number; bold?: boolean; color?: Color } = {}) {
    const { size = 9, bold = false, color = DARK } = opts;
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb(color)} rg ${num(x)} ${num(y)} Td (${esc(str)}) Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, color: Color) {
    this.ops.push(`${rgb(color)} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: Color, width = 0.5) {
    this.ops.push(`${rgb(color)} RG ${width} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }
}

const isOut = (p: TankReportParam, v: number) => (p.min !== null && v < p.min) || (p.max !== null && v > p.max);
// "6.5 to 8.5" / "from 0.5" / "up to 5" / "" (no range set)
const rangeLabel = (p: TankReportParam) =>
  p.min !== null && p.max !== null ? `${p.min} to ${p.max}` : p.min !== null ? `from ${p.min}` : p.max !== null ? `up to ${p.max}` : "";
// Values are shown with at most 4 decimals, statistics with at most 2
const fmtVal = (v: number) => String(Math.round(v * 10000) / 10000);
const fmtStat = (v: number) => String(Math.round(v * 100) / 100);

// Facility lines without repeats: "Plant - Kurunegala" + "Kurunegala" becomes just "Plant - Kurunegala"
function uniqueLines(lines: string[]) {
  const all = lines.map((l) => l.trim()).filter(Boolean);
  return all.filter((l, i) => !all.some((o, j) => j !== i && (o.toLowerCase().includes(l.toLowerCase()) && (o.length > l.length || j < i))));
}

// One table column: a value of a parameter (the In value, or the Out value of an In & Out parameter)
type Col = { p: TankReportParam; set: "in" | "out"; x: number };

type Item =
  | { kind: "data"; r: TankReportReading; i: number }
  | { kind: "stat"; label: string; f: (v: number[]) => number };

const STATS: { label: string; f: (v: number[]) => number }[] = [
  { label: "Minimum", f: (v) => Math.min(...v) },
  { label: "Average", f: (v) => v.reduce((a, b) => a + b, 0) / v.length },
  { label: "Maximum", f: (v) => Math.max(...v) },
];

export function buildTankReportPdf(opts: {
  month: MonthKey;
  tanks: TankReportTank[];
  shiftLabels: Record<number, string>;
  facilityLines?: string[]; // e.g. department name / region (optional)
  generatedAt?: Date;
}): Uint8Array {
  const { month, tanks, shiftLabels, facilityLines = [], generatedAt = new Date() } = opts;

  // ---- summary numbers ----
  let readingRows = 0;
  let outOfRange = 0;
  const days = new Set<string>();
  const knownIds = (t: TankReportTank) => new Set(t.parameters.map((p) => p.id));
  for (const t of tanks) {
    const ids = knownIds(t);
    for (const r of t.readings) {
      if (!Object.keys(r.values ?? {}).some((id) => ids.has(id))) continue;
      readingRows++;
      days.add(r.date);
      for (const p of t.parameters) {
        const a = r.values?.[p.id];
        const b = r.valuesOut?.[p.id];
        if (typeof a === "number" && isOut(p, a)) outOfRange++;
        if (typeof b === "number" && isOut(p, b)) outOfRange++;
      }
    }
  }

  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);
  let y = PAGE_H - MARGIN;

  const newPage = () => {
    page = new Page();
    pages.push(page);
    y = PAGE_H - MARGIN;
  };

  // ---- first page: title + summary ----
  page.text(MARGIN, y - 14, "Tank Operator Monthly Report", { size: 18, bold: true, color: GREEN });
  y -= 22;
  uniqueLines(facilityLines).forEach((l) => {
    page.text(MARGIN, y - 12, l, { size: 10, color: GRAY });
    y -= 14;
  });
  page.text(MARGIN, y - 14, `Month: ${monthLabel(month)}`, { size: 12, bold: true });
  y -= 18;
  page.text(MARGIN, y - 12, `Generated: ${formatColombo(generatedAt)} (Sri Lanka time)`, { size: 8.5, color: GRAY });
  y -= 22;

  const boxW = (CONTENT_W - 30) / 4;
  const boxes: { label: string; value: number; color: Color }[] = [
    { label: "Tanks reported", value: tanks.length, color: DARK },
    { label: "Days with data", value: days.size, color: DARK },
    { label: "Entries recorded", value: readingRows, color: GREEN },
    { label: "Values outside the range", value: outOfRange, color: outOfRange > 0 ? RED : GREEN },
  ];
  boxes.forEach((b, i) => {
    const bx = MARGIN + i * (boxW + 10);
    page.rect(bx, y - 44, boxW, 44, [0.96, 0.97, 0.97]);
    page.text(bx + 10, y - 16, b.label, { size: 9, color: GRAY });
    page.text(bx + 10, y - 36, String(b.value), { size: 16, bold: true, color: b.color });
  });
  y -= 62;

  // ---- one block per tank ----
  for (const t of tanks) {
    const ids = knownIds(t);
    const groups = [
      {
        title: "Every shift",
        withShift: true,
        params: t.parameters.filter((p) => p.frequency !== "DAILY"),
        rows: t.readings.filter((r) => r.shiftNo !== 0),
      },
      {
        title: "Once a day",
        withShift: false,
        params: t.parameters.filter((p) => p.frequency === "DAILY"),
        rows: t.readings.filter((r) => r.shiftNo === 0),
      },
    ]
      .map((g) => ({
        ...g,
        // only rows that hold a value of one of this group's parameters, oldest first
        rows: g.rows
          .filter((r) => g.params.some((p) => r.values?.[p.id] !== undefined) && Object.keys(r.values ?? {}).some((id) => ids.has(id)))
          .sort((a, b) => a.date.localeCompare(b.date) || a.shiftNo - b.shiftNo),
      }))
      .filter((g) => g.params.length > 0 && g.rows.length > 0);

    if (groups.length === 0) continue;

    // tank heading (needs room for the heading + one table header + two rows)
    if (y - (30 + 14 + HEAD_H + ROW_H * 2) < MARGIN + 20) newPage();
    page.rect(MARGIN, y - 22, CONTENT_W, 22, HEAD_BG);
    page.text(MARGIN + 8, y - 15, clean(t.name), { size: 11, bold: true, color: GREEN });
    const countText = `${t.parameters.length} parameter${t.parameters.length === 1 ? "" : "s"}`;
    page.text(PAGE_W - MARGIN - 8 - textWidth(countText, 8.5), y - 15, countText, { size: 8.5, color: GRAY });
    y -= 30;

    for (const g of groups) {
      const leftW = DATE_W + (g.withShift ? SHIFT_W : 0);
      const maxCols = Math.max(2, Math.floor((CONTENT_W - leftW - BY_MIN) / VAL_MIN));

      // split the parameters into column groups that fit the page width (an In & Out parameter keeps its two columns together)
      const chunks: TankReportParam[][] = [];
      let cur: TankReportParam[] = [];
      let used = 0;
      for (const p of g.params) {
        const w = p.checkMode === "IN_OUT" ? 2 : 1;
        if (used + w > maxCols && cur.length > 0) {
          chunks.push(cur);
          cur = [];
          used = 0;
        }
        cur.push(p);
        used += w;
      }
      if (cur.length > 0) chunks.push(cur);

      chunks.forEach((chunk, ci) => {
        const ncols = chunk.reduce((n, p) => n + (p.checkMode === "IN_OUT" ? 2 : 1), 0);
        // the table always fills the page width: value columns share the space (up to VAL_MAX each), "Recorded By" takes the rest
        const colW = Math.min(VAL_MAX, Math.floor((CONTENT_W - leftW - BY_MIN) / ncols));
        const byX = MARGIN + leftW + ncols * colW;
        const byW = MARGIN + CONTENT_W - byX;

        const cols: Col[] = [];
        let cx = MARGIN + leftW;
        for (const p of chunk) {
          cols.push({ p, set: "in", x: cx });
          cx += colW;
          if (p.checkMode === "IN_OUT") {
            cols.push({ p, set: "out", x: cx });
            cx += colW;
          }
        }

        const valuesOf = (c: Col) =>
          g.rows.map((r) => (c.set === "out" ? r.valuesOut : r.values)?.[c.p.id]).filter((v): v is number => typeof v === "number");

        const items: Item[] = g.rows.map((r, i) => ({ kind: "data", r, i }));
        if (g.rows.length >= 2) STATS.forEach((s) => items.push({ kind: "stat", label: s.label, f: s.f }));

        // the header is only as tall as it needs to be: unit / range lines are drawn only for parameters that have them
        const metaOf = (p: TankReportParam) => [p.unit ?? "", rangeLabel(p)].filter(Boolean);
        const extraLines = Math.max(0, ...chunk.map((p) => (p.checkMode === "IN_OUT" ? (metaOf(p).length > 0 ? 1 : 0) + 1 : metaOf(p).length)));
        const headH = 26 + extraLines * 9.5;

        const subtitle = chunks.length > 1 ? `${g.title} (parameters ${ci + 1} of ${chunks.length})` : g.title;
        const drawHead = (continued: boolean) => {
          page.text(MARGIN + 2, y - 9, continued ? `${t.name} - ${subtitle} (continued)` : subtitle, { size: 9, bold: true, color: DARK });
          y -= 14;
          const labelY = y - (headH / 2 + 3);
          page.rect(MARGIN, y - headH, CONTENT_W, headH, HEAD_BG);
          page.text(MARGIN + 6, labelY, "Date", { size: 8.5, bold: true });
          if (g.withShift) page.text(MARGIN + DATE_W + 6, labelY, "Shift", { size: 8.5, bold: true });
          let seen: string | null = null;
          for (const c of cols) {
            if (seen !== c.p.id) {
              seen = c.p.id;
              const inOut = c.p.checkMode === "IN_OUT";
              const span = inOut ? colW * 2 : colW;
              // line 1: the parameter, then its unit and range (only what is set)
              page.text(c.x + 3, y - 13, fit(c.p.name, span, 8), { size: 8, bold: true });
              const meta = metaOf(c.p);
              if (inOut) {
                if (meta.length > 0) page.text(c.x + 3, y - 23, fit(meta.join(", "), span, 7), { size: 7, color: GRAY });
              } else {
                meta.forEach((m, k) => page.text(c.x + 3, y - 23 - k * 9, fit(m, span, 7), { size: 7, color: GRAY }));
              }
            }
            if (c.p.checkMode === "IN_OUT") page.text(c.x + 3, y - (metaOf(c.p).length > 0 ? 33 : 23), c.set === "in" ? "In" : "Out", { size: 7.5, bold: true, color: GRAY });
          }
          page.text(byX + 3, labelY, "Recorded By", { size: 8.5, bold: true });
          page.line(MARGIN, y - headH, MARGIN + CONTENT_W, y - headH, [0.6, 0.7, 0.66], 0.8);
          y -= headH;
        };

        if (y - (14 + HEAD_H + ROW_H * 2) < MARGIN + 20) newPage();
        drawHead(false);

        let statsStarted = false;
        items.forEach((it) => {
          if (y - ROW_H < MARGIN + 20) {
            newPage();
            drawHead(true);
          }
          const ty = y - 12.5;

          if (it.kind === "data") {
            const r = it.r;
            if (it.i % 2 === 1) page.rect(MARGIN, y - ROW_H, CONTENT_W, ROW_H, [0.975, 0.98, 0.98]);
            // values outside the range get a light red cell + red bold text
            for (const c of cols) {
              const v = (c.set === "out" ? r.valuesOut : r.values)?.[c.p.id];
              if (typeof v === "number" && isOut(c.p, v)) page.rect(c.x, y - ROW_H + 1, colW, ROW_H - 1, RED_BG);
            }
            page.text(MARGIN + 6, ty, formatDay(r.date), { size: 8.5 });
            if (g.withShift) page.text(MARGIN + DATE_W + 6, ty, fit(shiftLabels[r.shiftNo] ?? `Shift ${r.shiftNo}`, SHIFT_W, 8.5), { size: 8.5 });
            for (const c of cols) {
              const v = (c.set === "out" ? r.valuesOut : r.values)?.[c.p.id];
              if (typeof v === "number") page.text(c.x + 3, ty, fit(fmtVal(v), colW, 8.5), { size: 8.5, bold: isOut(c.p, v), color: isOut(c.p, v) ? RED : DARK });
              else page.text(c.x + 3, ty, "-", { size: 8.5, color: GRAY });
            }
            page.text(byX + 3, ty, fit(r.recordedBy, byW, 8), { size: 8, color: GRAY });
            page.line(MARGIN, y - ROW_H, MARGIN + CONTENT_W, y - ROW_H, [0.88, 0.9, 0.9], 0.4);
          } else {
            // Minimum / Average / Maximum of the month for every value column
            if (!statsStarted) {
              statsStarted = true;
              page.line(MARGIN, y, MARGIN + CONTENT_W, y, [0.6, 0.7, 0.66], 0.8);
            }
            page.rect(MARGIN, y - ROW_H, CONTENT_W, ROW_H, STAT_BG);
            page.text(MARGIN + 6, ty, it.label, { size: 8.5, bold: true, color: GREEN });
            for (const c of cols) {
              const v = valuesOf(c);
              if (v.length === 0) {
                page.text(c.x + 3, ty, "-", { size: 8.5, color: GRAY });
                continue;
              }
              const x = it.f(v);
              page.text(c.x + 3, ty, fit(fmtStat(x), colW, 8.5), { size: 8.5, bold: true, color: isOut(c.p, x) ? RED : DARK });
            }
            page.line(MARGIN, y - ROW_H, MARGIN + CONTENT_W, y - ROW_H, [0.82, 0.88, 0.85], 0.4);
          }
          y -= ROW_H;
        });
        y -= 16; // gap before the next table
      });
    }

    y -= 4;
  }

  if (readingRows === 0) {
    page.text(MARGIN + 6, y - 14, "No tank readings were recorded in this month.", { size: 10, color: GRAY });
  } else {
    if (y - 14 < MARGIN + 20) newPage();
    page.text(
      MARGIN + 2,
      y - 10,
      "Values outside the configured range are shown in red. Minimum / Average / Maximum are calculated from the entries of this month. \"Once a day\" parameters are listed in their own table.",
      { size: 8, color: GRAY },
    );
  }

  // ---- footer on every page ----
  pages.forEach((p, i) => {
    p.line(MARGIN, FOOTER_Y + 12, PAGE_W - MARGIN, FOOTER_Y + 12, [0.85, 0.87, 0.87], 0.5);
    p.text(MARGIN, FOOTER_Y, `Tank Operator Monthly Report - ${monthLabel(month)}`, { size: 8, color: GRAY });
    p.text(PAGE_W - MARGIN - 50, FOOTER_Y, `Page ${i + 1} of ${pages.length}`, { size: 8, color: GRAY });
  });

  // ---- assemble the PDF file ----
  // object layout: 1 catalog, 2 pages, 3 font, 4 bold font, then (page, content) pairs
  const objects: string[] = [];
  const pageObjIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((p, i) => {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    const stream = p.ops.join("\n");
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, "latin1");
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefAt = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(out, "latin1"));
}