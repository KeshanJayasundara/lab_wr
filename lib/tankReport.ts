import { jsPDF } from "jspdf";
import { REPORT_LOGO_PNG_BASE64 } from "@/lib/reportLogo";
import { monthLabel, type MonthKey } from "@/lib/galiReport";
import { VACUUM_REPORT_SECTION } from "@/lib/vacuumReport";

// "Tank Operator Report" - monthly PDF of the Tank Operator readings.
// Header and footer are the same as the Gali report ("Vacuum Check Report", lib/vacuumReport.ts):
//   header : logo | Tank Operator Report - (year) | Water Reclamation Section(NW)
//   footer : Page 01 of 01 / Issue 1, Date of issue <the day the report was generated>
// Body: one block per tank. Inside a tank, "every shift" parameters (rows = day + shift) and "once a day" parameters
// (rows = day) are separate tables. An In & Out parameter has an In and an Out column, values outside the range are red,
// and each table ends with the Minimum / Average / Maximum of the month. Columns are built from the tank's parameters,
// so a parameter the Manager adds later appears in the report by itself.

export const TANK_REPORT_TITLE = "Tank Operator Report";
export const TANK_REPORT_SECTION = VACUUM_REPORT_SECTION;

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // everything is printed in Sri Lanka time (UTC+5:30, no DST)
const pad = (n: number) => String(n).padStart(2, "0");

// "2026-12-07" in Sri Lanka time (Date of issue)
function dateText(value: Date | string) {
  const d = new Date(new Date(value).getTime() + COLOMBO_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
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

// The built-in PDF fonts only know Latin-1: anything else is printed as "?"
const clean = (t: unknown) =>
  String(t ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const isOut = (p: TankReportParam, v: number) => (p.min !== null && v < p.min) || (p.max !== null && v > p.max);
// "6.5 to 8.5" / "from 0.5" / "up to 5" / "" (no range set)
const rangeLabel = (p: TankReportParam) =>
  p.min !== null && p.max !== null ? `${p.min} to ${p.max}` : p.min !== null ? `from ${p.min}` : p.max !== null ? `up to ${p.max}` : "";
// Values are printed with at most 4 decimals, statistics with at most 2
const fmtVal = (v: number) => String(Math.round(v * 10000) / 10000);
const fmtStat = (v: number) => String(Math.round(v * 100) / 100);

const STATS: { label: string; f: (v: number[]) => number }[] = [
  { label: "Minimum", f: (v) => Math.min(...v) },
  { label: "Average", f: (v) => v.reduce((a, b) => a + b, 0) / v.length },
  { label: "Maximum", f: (v) => Math.max(...v) },
];

type Item = { kind: "data"; r: TankReportReading; i: number } | { kind: "stat"; label: string; f: (v: number[]) => number };

export function buildTankReportPdf(opts: {
  month: MonthKey;
  tanks: TankReportTank[];
  shiftLabels: Record<number, string>;
  issuedAt?: Date; // "Date of issue" - the day this report is generated
}): Uint8Array {
  const { month, tanks, shiftLabels, issuedAt = new Date() } = opts;

  // ---- summary numbers (shown at the top of every page) ----
  let entries = 0;
  let outOfRange = 0;
  const days = new Set<string>();
  for (const t of tanks) {
    const ids = new Set(t.parameters.map((p) => p.id));
    for (const r of t.readings) {
      if (!Object.keys(r.values ?? {}).some((id) => ids.has(id))) continue;
      entries++;
      days.add(r.date);
      for (const p of t.parameters) {
        const a = r.values?.[p.id];
        const b = r.valuesOut?.[p.id];
        if (typeof a === "number" && isOut(p, a)) outOfRange++;
        if (typeof b === "number" && isOut(p, b)) outOfRange++;
      }
    }
  }

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 28;
  const contentW = W - M * 2;

  const INK: Color = [30, 41, 59];
  const MUTED: Color = [100, 116, 139];
  const LINE: Color = [148, 163, 184];
  const HEAD_BG: Color = [236, 240, 245];
  const BAND_BG: Color = [222, 236, 230];
  const STAT_BG: Color = [236, 247, 241];
  const ZEBRA: Color = [248, 250, 252];
  const WHITE: Color = [255, 255, 255];
  const RED_BG: Color = [254, 226, 226];
  const GREEN: Color = [4, 120, 87];
  const RED: Color = [185, 28, 28];

  // ---- vertical layout (same banner / footer positions as the Vacuum Check Report) ----
  const BANNER_Y = 24;
  const BANNER_H = 58;
  const INFO_Y = BANNER_Y + BANNER_H + 18;
  const TABLE_Y = INFO_Y + 12;
  const FOOT_ROW = 16;
  const FOOT_Y = H - 24 - FOOT_ROW * 2;
  const BODY_MAX = FOOT_Y - 8;
  const ROW_H = 20;
  const BAND_H = 22;

  // ---- column widths ----
  const NO_W = 24;
  const DATE_W = 84;
  const SHIFT_W = 96;
  const BY_MIN = 110; // "Recorded By" gets all the width the value columns do not use
  const VAL_MIN = 62;
  const VAL_MAX = 110;
  const FS = 8; // body font size

  const setInk = (c: Color) => doc.setTextColor(c[0], c[1], c[2]);
  const setFill = (c: Color) => doc.setFillColor(c[0], c[1], c[2]);
  const wrap = (text: string, w: number) => doc.splitTextToSize(clean(text), Math.max(8, w - 6)) as string[];

  // text that must stay on one line: cut with "." when it does not fit
  const oneLine = (text: string, w: number) => {
    let t = clean(text);
    if (doc.getTextWidth(t) <= w - 6) return t;
    while (t.length > 1 && doc.getTextWidth(t + ".") > w - 6) t = t.slice(0, -1);
    return t + ".";
  };

  let y = TABLE_Y;
  const newPage = () => {
    doc.addPage();
    y = TABLE_Y;
  };

  // one bordered cell
  const cell = (x: number, cy: number, w: number, h: number, fill: Color) => {
    setFill(fill);
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.4);
    doc.rect(x, cy, w, h, "FD");
  };

  // ---- one block per tank ----
  for (const t of tanks) {
    const ids = new Set(t.parameters.map((p) => p.id));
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

    // tank band (needs room for the band, one caption, a table header and two rows)
    if (y + BAND_H + 14 + 44 + ROW_H * 2 > BODY_MAX) newPage();
    cell(M, y, contentW, BAND_H, BAND_BG);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    setInk(GREEN);
    doc.text(clean(t.name), M + 8, y + BAND_H / 2 + 4);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    setInk(MUTED);
    doc.text(`${t.parameters.length} parameter${t.parameters.length === 1 ? "" : "s"}`, M + contentW - 8, y + BAND_H / 2 + 3, { align: "right" });
    y += BAND_H + 10;

    for (const g of groups) {
      const leftW = NO_W + DATE_W + (g.withShift ? SHIFT_W : 0);
      const maxCols = Math.max(2, Math.floor((contentW - leftW - BY_MIN) / VAL_MIN));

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
        const colW = Math.min(VAL_MAX, Math.floor((contentW - leftW - BY_MIN) / ncols));
        const byW = contentW - leftW - ncols * colW;

        // value columns: x of every parameter + whether it is the In or the Out value
        type VCol = { p: TankReportParam; set: "in" | "out"; x: number };
        const cols: VCol[] = [];
        let cx = M + leftW;
        for (const p of chunk) {
          cols.push({ p, set: "in", x: cx });
          cx += colW;
          if (p.checkMode === "IN_OUT") {
            cols.push({ p, set: "out", x: cx });
            cx += colW;
          }
        }
        const byX = M + leftW + ncols * colW;

        // ---- header: parameter name (wraps), unit and range under it; In & Out parameters get an In | Out sub-row ----
        const IO_H = 14;
        const headInfo = chunk.map((p) => {
          const inOut = p.checkMode === "IN_OUT";
          const span = inOut ? colW * 2 : colW;
          doc.setFont("helvetica", "bold");
          doc.setFontSize(FS);
          const nameLines = wrap(p.name, span).slice(0, 2);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(FS - 1);
          const meta = [p.unit ?? "", rangeLabel(p)].filter(Boolean);
          const metaLines = (inOut ? wrap(meta.join(", "), span) : meta.flatMap((m) => wrap(m, span).slice(0, 1))).slice(0, 2);
          const contentH = nameLines.length * (FS + 1.5) + metaLines.length * (FS + 0.5) + 8;
          return { p, inOut, span, nameLines, metaLines, contentH };
        });
        const headH = Math.max(30, ...headInfo.map((h) => h.contentH + (h.inOut ? IO_H : 0)));

        const subtitle = chunks.length > 1 ? `${g.title} (parameters ${ci + 1} of ${chunks.length})` : g.title;

        const drawHeader = (continued: boolean) => {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(9);
          setInk(INK);
          doc.text(continued ? `${clean(t.name)} - ${subtitle} (continued)` : subtitle, M + 2, y + 9);
          y += 14;

          // left-hand columns + "Recorded By"
          const fixed: { title: string; x: number; w: number }[] = [
            { title: "No", x: M, w: NO_W },
            { title: "Date", x: M + NO_W, w: DATE_W },
            ...(g.withShift ? [{ title: "Shift", x: M + NO_W + DATE_W, w: SHIFT_W }] : []),
            { title: "Recorded By", x: byX, w: byW },
          ];
          fixed.forEach((c) => {
            cell(c.x, y, c.w, headH, HEAD_BG);
            doc.setFont("helvetica", "bold");
            doc.setFontSize(FS);
            setInk(INK);
            doc.text(c.title, c.x + c.w / 2, y + headH / 2 + FS / 3, { align: "center" });
          });

          // parameter columns
          let hx = M + leftW;
          headInfo.forEach((h) => {
            const rectH = h.inOut ? headH - IO_H : headH;
            cell(hx, y, h.span, rectH, HEAD_BG);
            const block = h.nameLines.length * (FS + 1.5) + h.metaLines.length * (FS + 0.5);
            let ty = y + (rectH - block) / 2 + FS - 1;
            doc.setFont("helvetica", "bold");
            doc.setFontSize(FS);
            setInk(INK);
            h.nameLines.forEach((ln) => {
              doc.text(ln, hx + h.span / 2, ty, { align: "center" });
              ty += FS + 1.5;
            });
            doc.setFont("helvetica", "normal");
            doc.setFontSize(FS - 1);
            setInk(MUTED);
            h.metaLines.forEach((ln) => {
              doc.text(ln, hx + h.span / 2, ty - 1, { align: "center" });
              ty += FS + 0.5;
            });
            if (h.inOut) {
              (["In", "Out"] as const).forEach((label, k) => {
                cell(hx + k * colW, y + rectH, colW, IO_H, HEAD_BG);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(FS - 0.5);
                setInk(INK);
                doc.text(label, hx + k * colW + colW / 2, y + rectH + IO_H / 2 + 2.5, { align: "center" });
              });
            }
            hx += h.span;
          });
          y += headH;
        };

        const valuesOf = (c: VCol) =>
          g.rows.map((r) => (c.set === "out" ? r.valuesOut : r.values)?.[c.p.id]).filter((v): v is number => typeof v === "number");

        const items: Item[] = g.rows.map((r, i) => ({ kind: "data" as const, r, i }));
        if (g.rows.length >= 2) STATS.forEach((s) => items.push({ kind: "stat", label: s.label, f: s.f }));

        if (y + 14 + headH + ROW_H * 2 > BODY_MAX) newPage();
        drawHeader(false);

        items.forEach((it) => {
          if (y + ROW_H > BODY_MAX) {
            newPage();
            drawHeader(true);
          }
          const ty = y + ROW_H / 2 + FS / 3;

          if (it.kind === "data") {
            const r = it.r;
            const base = it.i % 2 === 1 ? ZEBRA : WHITE;
            doc.setFont("helvetica", "normal");
            doc.setFontSize(FS);

            cell(M, y, NO_W, ROW_H, base);
            setInk(MUTED);
            doc.text(String(it.i + 1), M + NO_W / 2, ty, { align: "center" });

            cell(M + NO_W, y, DATE_W, ROW_H, base);
            setInk(INK);
            doc.text(oneLine(formatDay(r.date), DATE_W), M + NO_W + 3, ty);

            if (g.withShift) {
              cell(M + NO_W + DATE_W, y, SHIFT_W, ROW_H, base);
              setInk(INK);
              doc.text(oneLine(shiftLabels[r.shiftNo] ?? `Shift ${r.shiftNo}`, SHIFT_W), M + NO_W + DATE_W + 3, ty);
            }

            for (const c of cols) {
              const v = (c.set === "out" ? r.valuesOut : r.values)?.[c.p.id];
              const bad = typeof v === "number" && isOut(c.p, v);
              cell(c.x, y, colW, ROW_H, bad ? RED_BG : base);
              if (typeof v === "number") {
                doc.setFont("helvetica", bad ? "bold" : "normal");
                setInk(bad ? RED : INK);
                doc.text(fmtVal(v), c.x + colW / 2, ty, { align: "center" });
              } else {
                doc.setFont("helvetica", "normal");
                setInk(MUTED);
                doc.text("-", c.x + colW / 2, ty, { align: "center" });
              }
            }

            cell(byX, y, byW, ROW_H, base);
            doc.setFont("helvetica", "normal");
            setInk(MUTED);
            doc.text(oneLine(r.recordedBy, byW), byX + 3, ty);
          } else {
            // Minimum / Average / Maximum of the month for every value column
            cell(M, y, leftW, ROW_H, STAT_BG);
            doc.setFont("helvetica", "bold");
            doc.setFontSize(FS);
            setInk(GREEN);
            doc.text(it.label, M + 6, ty);
            for (const c of cols) {
              cell(c.x, y, colW, ROW_H, STAT_BG);
              const v = valuesOf(c);
              doc.setFont("helvetica", "bold");
              if (v.length === 0) {
                setInk(MUTED);
                doc.text("-", c.x + colW / 2, ty, { align: "center" });
              } else {
                const x = it.f(v);
                setInk(isOut(c.p, x) ? RED : INK);
                doc.text(fmtStat(x), c.x + colW / 2, ty, { align: "center" });
              }
            }
            cell(byX, y, byW, ROW_H, STAT_BG);
          }
          y += ROW_H;
        });
        y += 14; // gap before the next table
      });
    }
    y += 4;
  }

  // ---- closing note / empty month ----
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  setInk(MUTED);
  if (entries === 0) {
    doc.setFontSize(10);
    doc.text("No tank readings were recorded in this month.", M + 6, y + 14);
  } else {
    if (y + 12 > BODY_MAX) newPage();
    doc.text(
      "Values outside the configured range are shown in red. Minimum / Average / Maximum are worked out from this month's entries.",
      M + 2,
      y + 8,
    );
  }

  // ---- header + footer on every page (so the page count is known) ----
  const pageCount = doc.getNumberOfPages();
  const monthText = monthLabel(month);
  const issue = dateText(issuedAt);

  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.8);

    // banner: [logo] | title / section
    const LOGO_W = 64;
    doc.rect(M, BANNER_Y, contentW, BANNER_H);
    doc.line(M + LOGO_W, BANNER_Y, M + LOGO_W, BANNER_Y + BANNER_H);
    doc.addImage(`data:image/png;base64,${REPORT_LOGO_PNG_BASE64}`, "PNG", M + 7, BANNER_Y + 5, 48, 48, "office-logo");
    const bx = M + LOGO_W + (contentW - LOGO_W) / 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    setInk(INK);
    doc.text(`${TANK_REPORT_TITLE} - (${month.year})`, bx, BANNER_Y + 26, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    setInk(MUTED);
    doc.text(TANK_REPORT_SECTION, bx, BANNER_Y + 44, { align: "center" });

    // month + summary (the number of values outside the range turns red when there are any)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    setInk(INK);
    doc.text(`Month: ${monthText}`, M, INFO_Y);
    const summary: { label: string; value: string; color: Color }[] = [
      { label: "Tanks", value: String(tanks.length), color: INK },
      { label: "Days with data", value: String(days.size), color: INK },
      { label: "Entries", value: String(entries), color: INK },
      { label: "Out of range", value: String(outOfRange), color: outOfRange > 0 ? RED : INK },
    ];
    let rx = W - M;
    doc.setFontSize(8.5);
    for (let i = summary.length - 1; i >= 0; i--) {
      doc.setFont("helvetica", "bold");
      setInk(summary[i].color);
      doc.text(summary[i].value, rx, INFO_Y, { align: "right" });
      rx -= doc.getTextWidth(summary[i].value) + 4;
      doc.setFont("helvetica", "normal");
      setInk(MUTED);
      const lab = `${summary[i].label}:`;
      doc.text(lab, rx, INFO_Y, { align: "right" });
      rx -= doc.getTextWidth(lab) + 16;
    }

    // footer: two boxed rows, like the office sheet
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.8);
    doc.rect(M, FOOT_Y, contentW, FOOT_ROW * 2);
    doc.line(M, FOOT_Y + FOOT_ROW, M + contentW, FOOT_Y + FOOT_ROW);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    setInk(INK);
    doc.text(`Page ${pad(p)} of ${pad(pageCount)}`, W / 2, FOOT_Y + FOOT_ROW - 5, { align: "center" });
    doc.text(`Issue 1, Date of issue ${issue}`, W / 2, FOOT_Y + FOOT_ROW * 2 - 5, { align: "center" });
  }

  return new Uint8Array(doc.output("arraybuffer"));
}