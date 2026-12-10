import { jsPDF } from "jspdf";
import { REPORT_LOGO_PNG_BASE64 } from "@/lib/reportLogo";
import { VACUUM_REPORT_SECTION } from "@/lib/vacuumReport";

// "Private sample Report" - PDF of the private-sample bills of a period (Manager > Private Samples > Report).
// Header and footer are the same as the Gali "Vaccum Check Report" and the "Tank Operator Report":
//   header : logo | Private sample Report - (year) | Water Reclamation Section(NW)
//   footer : Page 01 of 01 / Issue 1, Date of issue <the day the report was generated>
// The (year) in the header is the CURRENT year (Sri Lanka time) at the moment the report is generated, so it changes by itself.
// Columns: Bill number | Bill date | Customer name | Address | Contact No | Receipt number | Samples |
//          Checked parameters | Test cost | Total cost
//   Receipt number     = the number typed in "Bill Status" when the bill was started
//   Samples            = the number of samples of the bill
//   Checked parameters = the tests (parameters) selected in the bill
//   Test cost          = the prices of those tests only (no transport, no SSCL, no VAT)
//   Total cost         = everything together (tests + transport + SSCL + VAT)

export const PRIVATE_SAMPLE_REPORT_TITLE = "Private sample Report";
export const PRIVATE_SAMPLE_REPORT_SECTION = VACUUM_REPORT_SECTION;

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Sri Lanka time (UTC+5:30, no DST)
const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-12-07" in Sri Lanka time (Date of issue)
function issueDate(value: Date) {
  const d = new Date(value.getTime() + COLOMBO_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// The year in Sri Lanka right now (used in the header)
export const colomboYearNow = (now: Date = new Date()) => new Date(now.getTime() + COLOMBO_OFFSET_MS).getUTCFullYear();

// "2026-11-25" -> "25 Nov 2026"
function dayText(date: string) {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : date;
}

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// The built-in PDF fonts only know Latin-1: anything else is printed as "?"
const clean = (t: unknown) =>
  String(t ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export type PrivateSampleReportRow = {
  refNo: string; // bill number
  billDate: string; // YYYY-MM-DD
  customerName: string;
  customerAddress: string | null;
  customerPhone: string | null; // Contact No
  samples: number; // number of samples
  receiptNo: string | null;
  parameters: string[]; // the checked parameters (tests) of the bill
  testCost: number | null; // prices of the tests only; null = an older bill that did not save its tests / prices
  totalCost: number; // everything
};

type Color = [number, number, number];

export function buildPrivateSampleReportPdf(opts: {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  rows: PrivateSampleReportRow[];
  issuedAt?: Date; // "Date of issue" and the header year come from this (default: now)
}): Uint8Array {
  const { from, to, rows, issuedAt = new Date() } = opts;

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 24;
  const contentW = W - M * 2;

  const INK: Color = [30, 41, 59];
  const MUTED: Color = [100, 116, 139];
  const LINE: Color = [148, 163, 184];
  const HEAD_BG: Color = [236, 240, 245];
  const STAT_BG: Color = [236, 247, 241];
  const ZEBRA: Color = [248, 250, 252];
  const setInk = (c: Color) => doc.setTextColor(c[0], c[1], c[2]);

  // same banner / footer positions as the Vacuum Check Report and the Tank Operator Report
  const BANNER_Y = 24;
  const BANNER_H = 58;
  const INFO_Y = BANNER_Y + BANNER_H + 18;
  const TABLE_Y = INFO_Y + 12;
  const FOOT_ROW = 16;
  const FOOT_Y = H - 24 - FOOT_ROW * 2;
  const BODY_MAX = FOOT_Y - 8;
  const HEAD_H = 26;
  const MIN_ROW_H = 20;
  const LINE_H = 10;
  const FS = 8.5;

  // columns (they add up to the content width)
  const colDefs = [
    { key: "bill", title: "Bill number", w: 90, align: "left" as const },
    { key: "date", title: "Bill date", w: 58, align: "left" as const },
    { key: "name", title: "Customer name", w: 84, align: "left" as const },
    { key: "addr", title: "Address", w: 104, align: "left" as const },
    { key: "tel", title: "Contact No", w: 66, align: "left" as const },
    { key: "rec", title: "Receipt number", w: 66, align: "left" as const },
    { key: "smp", title: "Samples", w: 44, align: "center" as const },
    { key: "par", title: "Checked parameters", w: 0, align: "left" as const }, // takes what is left
    { key: "test", title: "Test cost (Rs.)", w: 66, align: "right" as const },
    { key: "total", title: "Total cost (Rs.)", w: 72, align: "right" as const },
  ];
  colDefs.find((c) => c.key === "par")!.w = contentW - colDefs.reduce((a, c) => a + c.w, 0);
  let cx = M;
  const cols = colDefs.map((c) => {
    const col = { ...c, x: cx };
    cx += c.w;
    return col;
  });
  const col = (k: string) => cols.find((c) => c.key === k)!;
  const PAD = 4;

  const drawHeadRow = (y: number) => {
    doc.setFillColor(HEAD_BG[0], HEAD_BG[1], HEAD_BG[2]);
    doc.rect(M, y, contentW, HEAD_H, "F");
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.6);
    doc.rect(M, y, contentW, HEAD_H);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(FS);
    setInk(INK);
    cols.forEach((c, i) => {
      if (i > 0) doc.line(c.x, y, c.x, y + HEAD_H);
      const lines: string[] = doc.splitTextToSize(c.title, c.w - PAD * 2);
      const top = y + HEAD_H / 2 - ((lines.length - 1) * LINE_H) / 2 + FS / 3;
      const tx = c.align === "center" ? c.x + c.w / 2 : c.align === "right" ? c.x + c.w - PAD : c.x + PAD;
      doc.text(lines, tx, top, { align: c.align, lineHeightFactor: LINE_H / FS });
    });
  };

  const newPage = () => {
    doc.addPage();
    drawHeadRow(TABLE_Y);
    return TABLE_Y + HEAD_H;
  };

  // ---- body ----
  drawHeadRow(TABLE_Y);
  let y = TABLE_Y + HEAD_H;

  let sumTests = 0;
  let sumTotal = 0;
  let missingTests = 0;

  rows.forEach((r, i) => {
    if (r.testCost === null) missingTests++;
    else sumTests += r.testCost;
    sumTotal += r.totalCost;

    // text of every cell, cut into lines that fit its column
    doc.setFont("helvetica", "normal");
    doc.setFontSize(FS);
    const wrap = (text: string, key: string): string[] => doc.splitTextToSize(clean(text), col(key).w - PAD * 2);
    const billLines = wrap(r.refNo, "bill");
    const nameLines = wrap(r.customerName, "name");
    const addrLines = wrap(r.customerAddress || "-", "addr");
    const telLines = wrap(r.customerPhone || "-", "tel");
    const receiptLines = wrap(r.receiptNo || "-", "rec");
    const paramLines = wrap(r.parameters.length ? r.parameters.join(", ") : "-", "par");

    const h = Math.max(MIN_ROW_H, Math.max(billLines.length, nameLines.length, addrLines.length, telLines.length, receiptLines.length, paramLines.length) * LINE_H + 9);

    if (y + h > BODY_MAX) y = newPage();

    if (i % 2 === 1) {
      doc.setFillColor(ZEBRA[0], ZEBRA[1], ZEBRA[2]);
      doc.rect(M, y, contentW, h, "F");
    }
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
    doc.setLineWidth(0.4);
    doc.line(M, y + h, M + contentW, y + h);
    doc.setLineWidth(0.6);
    doc.line(M, y, M, y + h);
    doc.line(M + contentW, y, M + contentW, y + h);
    cols.forEach((c, k) => k > 0 && doc.line(c.x, y, c.x, y + h));

    const ty = y + 12;
    const put = (lines: string[], key: string, muted = false, bold = false) => {
      doc.setFont("helvetica", bold ? "bold" : "normal");
      setInk(muted ? MUTED : INK);
      doc.text(lines, col(key).x + PAD, ty, { lineHeightFactor: LINE_H / FS });
    };
    put(billLines, "bill", false, true);
    put([dayText(r.billDate)], "date");
    put(nameLines, "name", false, true);
    put(addrLines, "addr", !r.customerAddress);
    put(telLines, "tel", !r.customerPhone);
    put(receiptLines, "rec", !r.receiptNo);
    doc.setFont("helvetica", "normal");
    setInk(INK);
    doc.text(String(r.samples), col("smp").x + col("smp").w / 2, ty, { align: "center" });
    put(paramLines, "par", r.parameters.length === 0);
    setInk(r.testCost === null ? MUTED : INK);
    doc.setFont("helvetica", "normal");
    doc.text(r.testCost === null ? "-" : money(r.testCost), col("test").x + col("test").w - PAD, ty, { align: "right" });
    setInk(INK);
    doc.setFont("helvetica", "bold");
    doc.text(money(r.totalCost), col("total").x + col("total").w - PAD, ty, { align: "right" });

    y += h;
  });

  // ---- totals row ----
  const TOT_H = 22;
  if (y + TOT_H > BODY_MAX) y = newPage();
  doc.setFillColor(STAT_BG[0], STAT_BG[1], STAT_BG[2]);
  doc.rect(M, y, contentW, TOT_H, "F");
  doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
  doc.setLineWidth(0.8);
  doc.rect(M, y, contentW, TOT_H);
  doc.line(col("test").x, y, col("test").x, y + TOT_H);
  doc.line(col("total").x, y, col("total").x, y + TOT_H);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(FS + 0.5);
  setInk(INK);
  const base = y + TOT_H / 2 + 3.5;
  doc.text(`Total (${rows.length} bill${rows.length === 1 ? "" : "s"})`, col("par").x + col("par").w - PAD, base, { align: "right" });
  // if no bill of the period has its test prices saved (only older bills), show "-" instead of a false 0.00
  doc.text(missingTests === rows.length ? "-" : money(sumTests), col("test").x + col("test").w - PAD, base, { align: "right" });
  doc.text(money(sumTotal), col("total").x + col("total").w - PAD, base, { align: "right" });
  y += TOT_H + 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  setInk(MUTED);
  const notes = [
    "Test cost = the prices of the selected tests only (without transport, SSCL and VAT). Total cost = tests + transport + SSCL + VAT.",
    ...(missingTests > 0 ? [`"-" in Test cost / Checked parameters: ${missingTests} older bill${missingTests === 1 ? " was" : "s were"} made before the tests were saved with the bill, so they cannot be shown.`] : []),
  ];
  notes.forEach((n) => {
    if (y + 10 < BODY_MAX) doc.text(n, M + 2, y + 6);
    y += 11;
  });

  // ---- header + footer on every page (so the page count is known) ----
  const pageCount = doc.getNumberOfPages();
  const issue = issueDate(issuedAt);
  const year = colomboYearNow(issuedAt);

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
    doc.text(`${PRIVATE_SAMPLE_REPORT_TITLE} - (${year})`, bx, BANNER_Y + 26, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    setInk(MUTED);
    doc.text(PRIVATE_SAMPLE_REPORT_SECTION, bx, BANNER_Y + 44, { align: "center" });

    // period + summary
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    setInk(INK);
    doc.text(`Period: ${dayText(from)} to ${dayText(to)}`, M, INFO_Y);
    const summary = [
      { label: "Bills", value: String(rows.length) },
      { label: "Total cost", value: `Rs. ${money(sumTotal)}` },
    ];
    let rx = W - M;
    doc.setFontSize(8.5);
    for (let i = summary.length - 1; i >= 0; i--) {
      doc.setFont("helvetica", "bold");
      setInk(INK);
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