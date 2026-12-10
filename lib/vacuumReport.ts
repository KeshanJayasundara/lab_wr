import { jsPDF } from "jspdf";
import { REPORT_LOGO_PNG_BASE64 } from "@/lib/reportLogo";
import type { MonthKey } from "@/lib/galiReport";

// "Vacuum Check Report" - monthly PDF of the Gully vehicle checks.
// Layout follows the office's sheet "Calibration Schedule - Equipments":
//   header  : logo | report name - (year) | Water Reclamation Section(NW)
//   table   : one row per check, one column per parameter (columns are built from the data, so a parameter the
//             Manager adds later appears in the report by itself)
//   footer  : Page 01 of 01 / Issue 1, Date of issue <the day the report was generated>

export const VACUUM_REPORT_TITLE = "Vaccum Check Report";
export const VACUUM_REPORT_SECTION = "Water Reclamation Section(NW)";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

export type VacuumReading = { name: string; unit?: string | null; value: number; ok?: boolean };
export type VacuumRow = {
  createdAt: Date | string;
  vehicleNumber: string;
  location: string | null;
  entryCode: string | null;
  readings: VacuumReading[];
  decision: "APPROVED" | "REJECTED" | string;
  checkedBy: string;
};

const keyOf = (name: string) => name.trim().toUpperCase();
const numText = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : "-");

// Everything is printed in Sri Lanka time
function colomboParts(value: Date | string) {
  const d = new Date(new Date(value).getTime() + COLOMBO_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
}
const dateText = (v: Date | string) => {
  const p = colomboParts(v);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
};
const timeText = (v: Date | string) => {
  const p = colomboParts(v);
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${pad(h12)}:${pad(p.mm)} ${p.hh < 12 ? "AM" : "PM"}`;
};

// The built-in PDF fonts only know Latin-1: anything else is printed as "?"
const clean = (t: unknown) =>
  String(t ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

type Col = { key: string; title: string; sub?: string; w: number; align: "left" | "center" };

export function buildVacuumReportPdf(opts: {
  month?: MonthKey; // a whole calendar month (the Plant Operator report)
  period?: { from: string; to: string }; // OR a custom range "YYYY-MM-DD" .. "YYYY-MM-DD" (Manager report)
  locationName?: string | null; // only when the report is for ONE location
  rows: VacuumRow[];
  parameterOrder?: string[]; // parameter names in the order the Manager created them
  issuedAt?: Date; // "Date of issue" - the day this report is generated
}): Uint8Array {
  const { month, period, locationName, parameterOrder = [], issuedAt = new Date() } = opts;
  // What is printed under the title: "Month: November 2026" or "Period: 2026-11-05 to 2026-12-09"
  const periodText = period
    ? (period.from === period.to ? `Date: ${period.from}` : `Period: ${period.from} to ${period.to}`)
    : `Month: ${MONTH_NAMES[(month?.month ?? 1) - 1]} ${month?.year ?? ""}`;
  const titleYear = period ? period.to.slice(0, 4) : String(month?.year ?? "");
  const shortLocation = locationName && locationName.length > 34 ? `${locationName.slice(0, 33)}...` : locationName;
  const infoLine = shortLocation ? `${periodText}     Location: ${shortLocation}` : periodText;
  const rows = [...opts.rows].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  // ---- parameter columns: Manager's order first, then anything older checks still carry ----
  const params: { key: string; name: string; unit: string | null }[] = [];
  const seen = new Set<string>();
  const addParam = (name: string, unit?: string | null) => {
    const k = keyOf(name);
    if (!k || seen.has(k)) return;
    seen.add(k);
    params.push({ key: k, name: name.trim(), unit: unit ?? null });
  };
  parameterOrder.forEach((n) => addParam(n));
  rows.forEach((r) => r.readings.forEach((x) => addParam(x.name, x.unit)));
  // the unit is taken from the readings when the Manager list did not carry it
  params.forEach((p) => {
    if (!p.unit) p.unit = rows.flatMap((r) => r.readings).find((x) => keyOf(x.name) === p.key)?.unit ?? null;
  });

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 28;
  const contentW = W - M * 2;

  const INK: [number, number, number] = [30, 41, 59];
  const MUTED: [number, number, number] = [100, 116, 139];
  const LINE: [number, number, number] = [148, 163, 184];
  const HEAD_BG: [number, number, number] = [236, 240, 245];
  const GREEN: [number, number, number] = [4, 120, 87];
  const RED: [number, number, number] = [185, 28, 28];

  // ---- column widths ----
  const fixedLeft: Col[] = [
    { key: "no", title: "No", w: 22, align: "center" },
    { key: "date", title: "Date", w: 54, align: "center" },
    { key: "time", title: "Time", w: 46, align: "center" },
    { key: "vehicle", title: "Vehicle No", w: 78, align: "left" },
    { key: "location", title: "Location", w: 110, align: "left" },
    { key: "entry", title: "Entry Code", w: 76, align: "left" },
  ];
  const fixedRight: Col[] = [
    { key: "decision", title: "Decision", w: 52, align: "center" },
    { key: "by", title: "Checked By", w: 76, align: "left" },
  ];
  const paramCols: Col[] = params.map((p) => ({ key: `p:${p.key}`, title: p.name, sub: p.unit ?? undefined, w: 54, align: "center" }));
  const cols: Col[] = [...fixedLeft, ...paramCols, ...fixedRight];
  const natural = cols.reduce((s, c) => s + c.w, 0);
  const scale = contentW / natural; // fill the page width (shrinks when there are many parameters)
  cols.forEach((c) => (c.w = c.w * scale));
  const fontSize = scale < 0.82 ? 6.5 : scale < 0.95 ? 7.5 : 8;

  // The entry code (e.g. K7M2QX9A-003) must never be cut in two: give it the width it needs, shrink the others
  doc.setFont("helvetica", "bold");
  doc.setFontSize(fontSize);
  const entryCol = cols.find((c) => c.key === "entry")!;
  const entryNeeded = doc.getTextWidth("WWWWWWWW-000") * 0.82 + 8;
  if (entryCol.w < entryNeeded) {
    const others = cols.filter((c) => c !== entryCol);
    const rest = contentW - entryNeeded;
    const k = rest / others.reduce((sum, c) => sum + c.w, 0);
    others.forEach((c) => (c.w = c.w * k));
    entryCol.w = entryNeeded;
  }

  // ---- vertical layout ----
  const BANNER_Y = 24;
  const BANNER_H = 58;
  const INFO_Y = BANNER_Y + BANNER_H + 18;
  const TABLE_Y = INFO_Y + 12;
  const FOOT_ROW = 16;
  const FOOT_Y = H - 24 - FOOT_ROW * 2;
  const BODY_MAX = FOOT_Y - 8;
  const HEAD_H = 28;

  const setInk = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2]);
  const cellLines = (text: string, w: number) => doc.splitTextToSize(clean(text), Math.max(8, w - 6)) as string[];

  const drawHeaderRow = (y: number) => {
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.5);
    let x = M;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(fontSize);
    setInk(INK);
    cols.forEach((c) => {
      doc.setFillColor(HEAD_BG[0], HEAD_BG[1], HEAD_BG[2]); // set again for every cell: drawing text changes the colour
      doc.rect(x, y, c.w, HEAD_H, "FD");
      const cx = c.align === "center" ? x + c.w / 2 : x + 3;
      const lines = cellLines(c.title, c.w);
      const total = lines.length + (c.sub ? 1 : 0);
      let ty = y + HEAD_H / 2 - ((total - 1) * (fontSize + 1.5)) / 2 + fontSize / 3;
      lines.forEach((ln) => {
        doc.setFont("helvetica", "bold");
        doc.text(ln, cx, ty, { align: c.align === "center" ? "center" : "left" });
        ty += fontSize + 1.5;
      });
      if (c.sub) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(fontSize - 1);
        setInk(MUTED);
        doc.text(clean(c.sub), cx, ty, { align: c.align === "center" ? "center" : "left" });
        doc.setFontSize(fontSize);
        setInk(INK);
      }
      x += c.w;
    });
  };

  // ---- rows ----
  let y = TABLE_Y;
  drawHeaderRow(y);
  y += HEAD_H;

  rows.forEach((r, i) => {
    const byKey = new Map(r.readings.map((x) => [keyOf(x.name), x]));
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    const texts: Record<string, string> = {
      no: String(i + 1),
      date: dateText(r.createdAt),
      time: timeText(r.createdAt),
      vehicle: r.vehicleNumber,
      location: r.location || "-",
      entry: r.entryCode || "-",
      decision: r.decision === "APPROVED" ? "Approved" : "Rejected",
      by: r.checkedBy,
    };
    const wrapKeys = ["vehicle", "location", "entry", "by"];
    const maxLines = Math.max(1, ...cols.filter((c) => wrapKeys.includes(c.key)).map((c) => cellLines(texts[c.key], c.w).length));
    const rowH = Math.max(20, maxLines * (fontSize + 2) + 8);

    if (y + rowH > BODY_MAX) {
      doc.addPage();
      y = TABLE_Y;
      drawHeaderRow(y);
      y += HEAD_H;
    }

    let x = M;
    cols.forEach((c) => {
      if (i % 2 === 1) doc.setFillColor(248, 250, 252);
      else doc.setFillColor(255, 255, 255);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.setLineWidth(0.4);
      doc.rect(x, y, c.w, rowH, "FD");

      const cx = c.align === "center" ? x + c.w / 2 : x + 3;
      const opt = { align: c.align === "center" ? ("center" as const) : ("left" as const) };
      doc.setFont("helvetica", "normal");
      doc.setFontSize(fontSize);
      setInk(INK);

      if (c.key.startsWith("p:")) {
        const reading = byKey.get(c.key.slice(2));
        if (!reading) {
          setInk(MUTED);
          doc.text("-", cx, y + rowH / 2 + fontSize / 3, opt);
        } else {
          if (reading.ok === false) {
            setInk(RED);
            doc.setFont("helvetica", "bold");
          }
          doc.text(numText(reading.value), cx, y + rowH / 2 + fontSize / 3, opt);
        }
      } else if (c.key === "decision") {
        const approved = r.decision === "APPROVED";
        setInk(approved ? GREEN : RED);
        doc.setFont("helvetica", "bold");
        doc.text(texts.decision, cx, y + rowH / 2 + fontSize / 3, opt);
      } else if (wrapKeys.includes(c.key)) {
        const lines = cellLines(texts[c.key], c.w);
        if (c.key === "vehicle" || c.key === "entry") doc.setFont("helvetica", "bold");
        let ty = y + rowH / 2 - ((lines.length - 1) * (fontSize + 2)) / 2 + fontSize / 3;
        lines.forEach((ln) => {
          doc.text(ln, cx, ty, opt);
          ty += fontSize + 2;
        });
      } else {
        doc.text(clean(texts[c.key]), cx, y + rowH / 2 + fontSize / 3, opt);
      }
      x += c.w;
    });
    y += rowH;
  });

  if (rows.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    setInk(MUTED);
    doc.text("No checks were recorded in this period.", M + 6, y + 18);
  }

  // ---- header + footer on every page (so the page count is known) ----
  const approved = rows.filter((r) => r.decision === "APPROVED").length;
  const rejected = rows.length - approved;
  const pageCount = doc.getNumberOfPages();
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
    const cx = M + LOGO_W + (contentW - LOGO_W) / 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    setInk(INK);
    doc.text(`${VACUUM_REPORT_TITLE} - (${titleYear})`, cx, BANNER_Y + 26, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    setInk(MUTED);
    doc.text(VACUUM_REPORT_SECTION, cx, BANNER_Y + 44, { align: "center" });

    // month + summary
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    setInk(INK);
    doc.text(clean(infoLine), M, INFO_Y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    setInk(MUTED);
    doc.text(`Total checks: ${rows.length}     Approved: ${approved}     Rejected: ${rejected}`, W - M, INFO_Y, { align: "right" });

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