import { jsPDF } from "jspdf";
import { LAB_LOGO_JPEG_BASE64, NWSDB_EMBLEM_PNG_BASE64 } from "./reportHeaderImages";
import { coverDate, type TestReportPdfInput } from "./testReportTypes";

// Customer "Test Report" of a private sample (Manager > Private Samples > Bill Status > Generate Report).
// Follows the office's report template:
//   page 1  cover page       : header, TEST REPORT, Report No, Report Required by, Issued by, date, slogan
//   page 2+ continuation     : header, the 6 sample details, "Test Results" table, notes, signature line
// The table has Parameter | Units | Results always; Test Method and one "Tolerance Limits" column per standard are optional.

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 48;
const CW = PAGE_W - M * 2;

type Color = [number, number, number];
const INK: Color = [17, 24, 39];
const MUTED: Color = [100, 116, 139];
const BLUE: Color = [47, 84, 150];
const HEAD_BG: Color = [236, 241, 248];
const GRID: Color = [120, 134, 156];

// Built-in PDF fonts only know Latin-1: fold the typographic characters to plain ones, anything else becomes "?"
const clean = (t: unknown) =>
  String(t ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u03BC/g, "\u00B5")
    .replace(/\u2082/g, "2")
    .replace(/\u2085/g, "5")
    .replace(/\u00B2/g, "2")
    .replace(/\u00B3/g, "3")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?")
    .replace(/\s{2,}/g, " ")
    .trim();

export function buildPrivateTestReportPdf(input: TestReportPdfInput): Uint8Array {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  const setInk = (c: Color) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c: Color) => doc.setDrawColor(c[0], c[1], c[2]);
  let curStyle: "normal" | "bold" | "italic" | "bolditalic" = "normal";
  const font = (style: "normal" | "bold" | "italic" | "bolditalic", size: number) => {
    curStyle = style;
    doc.setFont("times", style);
    doc.setFontSize(size);
  };
  // Draws text. The micro sign (as in "\u00B5S/cm") is drawn with the PDF Symbol font, so it shows in every PDF viewer.
  const MU = "\u00B5";
  const put = (text: string, x: number, y: number, align: "left" | "center" | "right" = "left") => {
    if (!text.includes(MU)) {
      doc.text(text, x, y, { align });
      return;
    }
    const segs: { t: string; mu: boolean }[] = [];
    text.split(MU).forEach((part, i) => {
      if (i > 0) segs.push({ t: "m", mu: true });
      if (part) segs.push({ t: part, mu: false });
    });
    const face = (mu: boolean) => doc.setFont(mu ? "symbol" : "times", mu ? "normal" : curStyle);
    const width = segs.reduce((a, sg) => {
      face(sg.mu);
      return a + doc.getTextWidth(sg.t);
    }, 0);
    let px = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    segs.forEach((sg) => {
      face(sg.mu);
      doc.text(sg.t, px, y);
      px += doc.getTextWidth(sg.t);
    });
    doc.setFont("times", curStyle);
  };
  const wrap = (text: string, width: number) => doc.splitTextToSize(clean(text), width) as string[];

  const logo = `data:image/jpeg;base64,${LAB_LOGO_JPEG_BASE64}`;
  const emblem = `data:image/png;base64,${NWSDB_EMBLEM_PNG_BASE64}`;

  // ---------- pieces used on every page ----------
  const header = (continuation: boolean) => {
    doc.addImage(logo, "JPEG", M, 24, 74, 52, "lab-logo");
    doc.addImage(emblem, "PNG", PAGE_W - M - 58, 22, 58, 58, "nwsdb-logo");
    setInk(INK);
    if (continuation) {
      font("bold", 14);
      doc.text("..... Continuation Sheet", PAGE_W / 2, 44, { align: "center" });
      font("bold", 11.5);
      doc.text("LABORATORY - WATER RECLAMATION SECTION (NW)", PAGE_W / 2, 66, { align: "center" });
    } else {
      font("bold", 12.5);
      doc.text("LABORATORY - WATER RECLAMATION SECTION (NW)", PAGE_W / 2, 46, { align: "center" });
      font("bold", 11.5);
      doc.text("National Water Supply & Drainage Board", PAGE_W / 2, 66, { align: "center" });
    }
    setDraw(BLUE);
    doc.setLineWidth(1.6);
    doc.line(M, 84, PAGE_W - M, 84);
  };

  // faint "NWSDB" word across the middle of EVERY page (cover page and continuation sheets), turned 45 degrees.
  // It is drawn first on a page, so the text and the table are printed on top of it.
  const WATERMARK_TEXT = "NWSDB";
  const watermark = () => {
    const GState = (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState;
    const d = doc as unknown as { setGState: (g: unknown) => void };
    const ANGLE = 45;
    const SIZE = 150;
    const rad = (ANGLE * Math.PI) / 180;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(SIZE);
    const w = doc.getTextWidth(WATERMARK_TEXT);
    const capH = SIZE * 0.72;
    // text runs along (cos, -sin) in page coordinates; "up" is perpendicular to it
    const dir = [Math.cos(rad), -Math.sin(rad)];
    const up = [-Math.sin(rad), -Math.cos(rad)];
    const cxm = PAGE_W / 2;
    const cym = PAGE_H / 2;
    const x0 = cxm - (w / 2) * dir[0] - (capH / 2) * up[0];
    const y0 = cym - (w / 2) * dir[1] - (capH / 2) * up[1];
    d.setGState(new GState({ opacity: 0.09 }));
    doc.setTextColor(BLUE[0], BLUE[1], BLUE[2]);
    doc.text(WATERMARK_TEXT, x0, y0, { angle: ANGLE });
    d.setGState(new GState({ opacity: 1 }));
  };

  const footers = () => {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      font("bolditalic", 9.5);
      setInk(INK);
      doc.text("\"Water - Every Drop is Precious\"", PAGE_W / 2, PAGE_H - 30, { align: "center" });
      font("normal", 7.5);
      setInk(MUTED);
      doc.text(`Report No: ${clean(input.reportNo)}`, M, PAGE_H - 30);
      doc.text(`Page ${i} of ${n}`, PAGE_W - M, PAGE_H - 30, { align: "right" });
    }
  };

  // =====================================================
  // PAGE 1 - cover page
  // =====================================================
  watermark();
  header(false);
  font("normal", 9.5);
  setInk(INK);
  doc.text("Ayurveda Junction, Colombo Road, Kurunegala.", M, 100);
  doc.text("Telephone : 0372226403   Fax: 0372056529", M, 112);
  doc.text("e-mail : stplabkuru@gmail.com", M, 124);

  const cx = PAGE_W / 2;
  let y = 196;
  font("bold", 17);
  doc.text("TEST REPORT", cx, y, { align: "center" });
  setDraw(INK);
  doc.setLineWidth(0.8);
  doc.line(cx - 54, y + 4, cx + 54, y + 4);
  y += 26;
  font("normal", 12.5);
  doc.text(clean(input.subtitle), cx, y, { align: "center" });

  y = 300;
  font("bold", 12.5);
  doc.text("Report No:", cx - 6, y, { align: "right" });
  font("normal", 12.5);
  doc.text(clean(input.reportNo), cx + 2, y);

  y = 372;
  font("bold", 12.5);
  doc.text("Report Required by :", cx, y, { align: "center" });
  y += 24;
  font("normal", 12.5);
  const addrLines = clean(input.customerAddress ? input.customerAddress.replace(/\s*[\r\n]+\s*/g, ", ") : "");
  const toLines = [...wrap(input.customerName, 360), ...(addrLines ? wrap(addrLines, 360) : [])];
  for (const line of toLines) {
    doc.text(line, cx, y, { align: "center" });
    y += 17;
  }

  y = Math.max(y + 60, 520);
  font("bold", 12.5);
  doc.text("Issued by:", cx, y, { align: "center" });
  y += 24;
  font("normal", 12.5);
  doc.text("Laboratory", cx, y, { align: "center" });
  y += 20;
  doc.text("Water Reclamation Section (NW)", cx, y, { align: "center" });

  y += 62;
  font("bold", 13);
  doc.text(coverDate(input.issuedAt), cx, y, { align: "center" });

  // =====================================================
  // PAGE 2+ - continuation sheet
  // =====================================================
  const newSheet = () => {
    doc.addPage();
    watermark();
    header(true);
  };
  newSheet();

  y = 112;
  font("bold", 15);
  setInk(INK);
  doc.text("TEST REPORT", cx, y, { align: "center" });
  doc.setLineWidth(0.8);
  setDraw(INK);
  doc.line(cx - 50, y + 4, cx + 50, y + 4);

  // the six sample details
  y = 142;
  const LABEL_X = M + 16;
  const COLON_X = M + 172;
  const VALUE_X = M + 184;
  const VALUE_W = PAGE_W - M - VALUE_X;
  const toBeSent = [clean(input.customerName), addrLines].filter(Boolean).join(", ");
  const details: [string, string][] = [
    ["Client / Organization", input.customerName],
    ["Laboratory Sample No", input.reportNo],
    ["Source of sample", input.source],
    ["Date & Time of Collection", input.collectedOn],
    ["Sample collected by", input.collectedBy],
    ["Report to be sent", toBeSent],
  ];
  font("normal", 11);
  details.forEach(([label, value], i) => {
    const lines = wrap(value, VALUE_W);
    font("normal", 11);
    doc.text(`${i + 1}.`, M + 2, y);
    doc.text(label, LABEL_X, y);
    doc.text(":", COLON_X, y);
    lines.forEach((l, k) => put(l, VALUE_X, y + k * 14));
    y += Math.max(1, lines.length) * 14 + 7;
  });

  y += 6;
  font("bold", 11.5);
  doc.text("Test Results:", M, y);
  y += 10;

  // ---------- table ----------
  const stds = input.standards;
  const hasTol = stds.length > 0;
  const showMethod = input.showMethod;

  const wUnit = 50;
  const wRes = 62;
  const wMethod = showMethod ? 92 : 0;
  const wStd = stds.length === 0 ? 0 : stds.length <= 2 ? 66 : stds.length === 3 ? 58 : 50;
  const wParam = CW - wUnit - wRes - wMethod - wStd * stds.length;

  type Col = { x: number; w: number; key: string };
  const cols: Col[] = [];
  let cxp = M;
  const addCol = (key: string, w: number) => {
    cols.push({ key, x: cxp, w });
    cxp += w;
  };
  addCol("param", wParam);
  addCol("unit", wUnit);
  addCol("res", wRes);
  if (showMethod) addCol("method", wMethod);
  stds.forEach((s) => addCol(`std:${s.id}`, wStd));

  const PAD = 5;
  const LH = 12;
  const HEAD1 = hasTol ? 20 : 0;
  const HEAD2 = hasTol ? 38 : 30;
  const HEAD_H = HEAD1 + HEAD2;

  const cell = (x: number, top: number, w: number, h: number, fill?: Color) => {
    if (fill) {
      doc.setFillColor(fill[0], fill[1], fill[2]);
      doc.rect(x, top, w, h, "F");
    }
    setDraw(GRID);
    doc.setLineWidth(0.6);
    doc.rect(x, top, w, h);
  };
  const centerText = (lines: string[], x: number, top: number, w: number, h: number, align: "center" | "left" = "center") => {
    const total = lines.length * LH;
    let ty = top + (h - total) / 2 + LH - 3;
    lines.forEach((l) => {
      if (align === "center") put(l, x + w / 2, ty, "center");
      else put(l, x + PAD, ty);
      ty += LH;
    });
  };

  const drawTableHead = (top: number) => {
    setInk(INK);
    font("bold", 10);
    const labelFor = (key: string) => (key === "param" ? "Parameter" : key === "unit" ? "Units" : key === "res" ? "Results" : "Test Method");
    cols.forEach((c) => {
      if (c.key.startsWith("std:")) return;
      cell(c.x, top, c.w, HEAD_H, HEAD_BG);
      centerText([labelFor(c.key)], c.x, top, c.w, HEAD_H);
    });
    if (hasTol) {
      const first = cols.find((c) => c.key.startsWith("std:"))!;
      const tolW = wStd * stds.length;
      cell(first.x, top, tolW, HEAD1, HEAD_BG);
      centerText(["Tolerance Limits**"], first.x, top, tolW, HEAD1);
      stds.forEach((s, i) => {
        const c = cols[cols.length - stds.length + i];
        cell(c.x, top + HEAD1, c.w, HEAD2, HEAD_BG);
        font("bold", 8.5);
        const lines = wrap(s.name, c.w - PAD * 2);
        centerText(lines.slice(0, 3), c.x, top + HEAD1, c.w, HEAD2);
        font("bold", 10);
      });
    }
  };

  // keep room for notes + signature (about 170pt) on the same sheet as the end of the table
  const FOOT_NEED = 175;
  const BODY_MAX = PAGE_H - 52;

  let top = y;
  drawTableHead(top);
  top += HEAD_H;

  const rows = input.rows;
  rows.forEach((r) => {
    font("normal", 10);
    const paramLines = wrap(r.name, wParam - PAD * 2);
    const methodLines = showMethod ? wrap(r.method, wMethod - PAD * 2) : [""];
    const resLines = wrap(r.result, wRes - PAD * 2);
    const stdLines = stds.map((s) => wrap(r.limits[s.id] ?? "", wStd - 4));
    const unitLines = wrap(r.unit, wUnit - PAD * 2);
    const maxLines = Math.max(paramLines.length, methodLines.length, resLines.length, unitLines.length, ...stdLines.map((l) => l.length), 1);
    const h = Math.max(28, maxLines * LH + 12);

    if (top + h > BODY_MAX) {
      newSheet();
      top = 112;
      drawTableHead(top);
      top += HEAD_H;
    }
    setInk(INK);
    font("normal", 10);
    cols.forEach((c) => {
      cell(c.x, top, c.w, h);
      if (c.key === "param") centerText(paramLines, c.x, top, c.w, h, "left");
      else if (c.key === "unit") centerText(unitLines, c.x, top, c.w, h);
      else if (c.key === "res") {
        font("bold", 10);
        centerText(resLines, c.x, top, c.w, h);
        font("normal", 10);
      } else if (c.key === "method") centerText(methodLines, c.x, top, c.w, h);
      else {
        const i = stds.findIndex((s) => `std:${s.id}` === c.key);
        centerText(stdLines[i] ?? [""], c.x, top, c.w, h);
      }
    });
    top += h;
  });

  // ---------- notes + signature ----------
  y = top + 14;
  if (y + FOOT_NEED > BODY_MAX) {
    newSheet();
    y = 118;
  }
  setInk(INK);
  if (hasTol && clean(input.note)) {
    font("normal", 8.5);
    const noteLines = wrap(`** ${input.note}`, CW);
    noteLines.forEach((l) => {
      doc.text(l, M, y);
      y += 11;
    });
    y += 2;
  }
  if (rows.some((r) => /mg\/l/i.test(r.unit))) {
    font("normal", 10);
    doc.text("Note:", M, y);
    font("italic", 10);
    doc.text("mg/l - Milligrams per liter", M + 32, y);
    y += 16;
  }
  font("normal", 9.5);
  wrap(
    "This report is issued for the information of the client. It shall not be published in total or in part without the written authority of the General Manager, National Water Supply & Drainage Board. This report is limited specifically to this specimen.",
    CW
  ).forEach((l) => {
    doc.text(l, M, y);
    y += 12;
  });

  y += 56;
  setDraw(INK);
  doc.setLineWidth(0.6);
  doc.line(M, y, M + 170, y);
  doc.line(PAGE_W - M - 120, y, PAGE_W - M, y);
  font("bold", 11);
  doc.text("Authorized Signature", M, y + 15);
  doc.text("Date", PAGE_W - M - 120, y + 15);

  footers();
  return new Uint8Array(doc.output("arraybuffer"));
}