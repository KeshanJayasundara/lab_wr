/**
 * Editable Word (.docx) copy of the private-sample quotation.
 *
 * Built straight from the same data + the same stored format as the PDF (QuotationDoc), so both always match.
 * No extra npm package: a .docx is a zip of XML files and jszip is already a dependency.
 * Works in the browser (bill wizard) and on the server.
 */

import { formatChem } from "@/lib/chemFormat";
import { DEFAULT_QUOTATION_FORMAT, fillCategory, type QuotationFormat } from "@/lib/quotationFormat";
import type { QuotationData } from "@/app/dashboard/manager/private-samples/QuotationDoc";

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

const LATIN = "Times New Roman";
const SINHALA = "Iskoola Pota";

const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type RunOpt = { b?: boolean; i?: boolean; u?: boolean; sz?: number; si?: boolean };

/** one run (newlines become line breaks). sz = half-points. si = Sinhala text (complex-script font) */
function run(text: string, o: RunOpt = {}): string {
  if (!text) return "";
  const font = o.si ? SINHALA : LATIN;
  const sz = o.sz ?? 22;
  const rpr =
    `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${SINHALA}" w:eastAsia="${font}"/>` +
    (o.b ? "<w:b/><w:bCs/>" : "") + (o.i ? "<w:i/><w:iCs/>" : "") + (o.u ? '<w:u w:val="single"/>' : "") +
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`;
  return text
    .split("\n")
    .map((part, i) => `${i ? `<w:r><w:rPr>${rpr}</w:rPr><w:br/></w:r>` : ""}<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${esc(part)}</w:t></w:r>`)
    .join("");
}

type ParaOpt = { jc?: "left" | "center" | "right"; before?: number; after?: number; ind?: string; tabs?: string; pbdr?: string; keepNext?: boolean };
const para = (inner: string, o: ParaOpt = {}) =>
  `<w:p><w:pPr>${o.keepNext ? "<w:keepNext/>" : ""}${o.pbdr ? `<w:pBdr>${o.pbdr}</w:pBdr>` : ""}${o.tabs ? `<w:tabs>${o.tabs}</w:tabs>` : ""}` +
  `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 0}" w:line="276" w:lineRule="auto"/>${o.ind ?? ""}<w:jc w:val="${o.jc ?? "left"}"/></w:pPr>${inner}</w:p>`;

/* ---------- table helpers ---------- */
const NOB = '<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>';
const line = (side: "top" | "left" | "bottom" | "right", on: boolean) => `<w:${side} w:val="${on ? "single" : "nil"}" w:sz="4" w:space="0" w:color="000000"/>`;
const borders = (t: boolean, b: boolean) => `<w:tcBorders>${line("top", t)}${line("left", true)}${line("bottom", b)}${line("right", true)}</w:tcBorders>`;

function tc(width: number, content: string, o: { span?: number; vMerge?: "restart" | "cont"; borders?: string; valign?: "top" | "center" } = {}) {
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ""}` +
    `${o.vMerge === "restart" ? '<w:vMerge w:val="restart"/>' : o.vMerge === "cont" ? "<w:vMerge/>" : ""}${o.borders ?? ""}` +
    `<w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar>` +
    `<w:vAlign w:val="${o.valign ?? "top"}"/></w:tcPr>${content || para("")}</w:tc>`
  );
}
const tr = (cells: string, height?: number) =>
  `<w:tr><w:trPr><w:cantSplit/>${height ? `<w:trHeight w:val="${height}" w:hRule="atLeast"/>` : ""}</w:trPr>${cells}</w:tr>`;
const table = (widths: number[], rows: string, borderless = false) =>
  `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
  (borderless ? "" : `<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/></w:tblBorders>`) +
  `</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>`;

/* ---------- logo ---------- */
function pngSize(b: Uint8Array): { w: number; h: number } {
  if (b.length > 24 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  return { w: 1, h: 1 };
}
function logoXml(size: { w: number; h: number }): string {
  const cx = 857250; // 90px
  const cy = Math.round((cx * size.h) / size.w);
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logo"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

/* ---------- the document ---------- */
const PAGE_W = 11906;
const MARGIN_X = 850;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 10206

function documentXml(d: QuotationData, F: QuotationFormat, hideSignature: boolean, logo: { w: number; h: number } | null): string {
  const body: string[] = [];
  const category = d.categoryName;

  // letterhead: [blank] [names] [logo]
  const lw = [1350, CONTENT_W - 2700, 1350];
  body.push(
    table(lw, tr(
      tc(lw[0], "", { borders: NOB }) +
      tc(lw[1],
        para(run(F.boardSi, { b: true, sz: 26, si: true }), { jc: "center" }) +
        para(run(F.board, { b: true, sz: 26 }), { jc: "center" }) +
        para(run(F.sectionSi, { b: true, sz: 26, si: true }), { jc: "center" }) +
        para(run(F.section, { b: true, sz: 24 }), { jc: "center", before: 60 }),
        { borders: NOB, valign: "center" }) +
      tc(lw[2], para(logo ? logoXml(logo) : "", { jc: "right" }), { borders: NOB, valign: "center" })
    ), true)
  );

  // contacts
  const cw = [4300, 3300, CONTENT_W - 7600];
  const small = (t: string, o: RunOpt = {}) => run(t, { sz: 19, ...o });
  body.push(
    table(cw, tr(
      tc(cw[0],
        para(small("දුරකථන", { si: true }) + small(` Telephone: ${F.telephone}`)) +
        para(small("කළමනාකරු (ජල පිළිසැකසුම්)", { si: true }) + small(` Manager (Water Reclamation): ${F.managerPhone}`), { before: 60 }),
        { borders: NOB }) +
      tc(cw[1],
        para(small("ෆැක්ස්", { si: true }) + small(` Fax: ${F.fax}`)) +
        para(small("ඊ-මේල්", { si: true }) + small(` E-mail: ${F.email}`), { before: 60 }),
        { borders: NOB }) +
      tc(cw[2], F.addressLines.map((l) => para(small(l))).join("") || para(""), { borders: NOB })
    ), true)
  );

  // ref + date (right tab)
  const dateText = d.date ? d.date.replace(/-/g, ".") : "";
  body.push(
    para(
      run("මගේ අංකය", { si: true, sz: 21 }) + run(" Our ref: ", { sz: 21 }) + run(d.refNo || "………………………", { b: true, sz: 21 }) +
      `<w:r><w:tab/></w:r>` +
      run("දිනය", { si: true, sz: 21 }) + run(" Date: ", { sz: 21 }) + run(dateText, { b: true, sz: 21 }),
      { before: 240, tabs: `<w:tab w:val="right" w:pos="${CONTENT_W}"/>` }
    )
  );

  // addressee
  const addr = d.customer.address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  body.push(para(run(d.customer.name, { b: true }), { before: 320, keepNext: true }));
  for (const l of addr) body.push(para(run(l, { b: true }), { keepNext: true }));
  if (d.customer.phone) body.push(para(run(`Tel: ${d.customer.phone}`)));

  // title + intro
  body.push(para(run(fillCategory(F.titleText, category), { b: true, u: true }), { before: 360 }));
  body.push(para(run(F.intro), { before: 140, after: 180 }));

  // charges table
  const tw = [2200, CONTENT_W - 2200 - 1300 - 2200, 1300, 2200];
  const n = d.lines.length;
  const hasTransport = d.transport > 0;
  type Sum = { label: string; amount: number; b?: boolean; i?: boolean };
  const sums: Sum[] = [];
  if (hasTransport) sums.push({ label: "Transport Cost", amount: d.transport });
  sums.push({ label: "Sub Total", amount: d.subtotal, i: true });
  sums.push({ label: "SSCL", amount: d.sscl });
  sums.push({ label: `${d.vatRate}% VAT`, amount: d.vat });
  sums.push({ label: "Total", amount: d.total, b: true });

  const right = (t: string, o: RunOpt = {}) => para(run(t, o), { jc: "right" });
  const rows: string[] = [];
  rows.push(tr(
    tc(tw[0] + tw[1], para(run("Description"), { jc: "center" }), { span: 2, borders: borders(true, true), valign: "center" }) +
    tc(tw[2], para(run("No of samples")), { borders: borders(true, true), valign: "center" }) +
    tc(tw[3], para(run("cost/Rs"), { jc: "center" }), { borders: borders(true, true), valign: "center" }),
    620
  ));
  d.lines.forEach((l, i) => {
    const last = i === n - 1;
    rows.push(tr(
      tc(tw[0], i === 0 ? para(run(fillCategory(F.feeLabel, category), { b: true })) : "", { vMerge: i === 0 ? "restart" : "cont", borders: borders(true, true) }) +
      tc(tw[1], para(run(formatChem(l.name))), { borders: borders(i === 0, false) }) +
      tc(tw[2], i === 0 ? para(run(String(d.samples).padStart(2, "0")), { jc: "center" }) : "", { vMerge: i === 0 ? "restart" : "cont", borders: borders(true, true) }) +
      tc(tw[3], right(money(l.cost)), { borders: borders(i === 0, false) })
    ));
    void last;
  });
  sums.forEach((s, i) => {
    const first = n === 0 && i === 0;
    rows.push(tr(
      tc(tw[0] + tw[1], para(run(s.label, { b: s.b, i: s.i })), { span: 2, borders: borders(true, true) }) +
      tc(tw[2], first ? para(run(String(d.samples).padStart(2, "0")), { jc: "center" }) : "", { vMerge: first ? "restart" : "cont", borders: borders(true, true) }) +
      tc(tw[3], right(money(s.amount), { b: s.b }), { borders: borders(true, true) })
    ));
  });
  body.push(table(tw, rows.join("")));

  body.push(para(run(F.payNote), { before: 200 }));

  if (!hideSignature) {
    body.push(
      para(run(F.signTitle, { b: true }), {
        before: 720, after: 1500, ind: '<w:ind w:right="4700"/>',
        pbdr: '<w:top w:val="dotted" w:sz="6" w:space="4" w:color="000000"/>',
      })
    );
  }

  const sect =
    `<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="${PAGE_W}" w:h="16838"/>` +
    `<w:pgMar w:top="700" w:right="${MARGIN_X}" w:bottom="1300" w:left="${MARGIN_X}" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body.join("")}${sect}</w:body></w:document>`;
}

function footerXml(F: QuotationFormat): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>` +
    para(run(F.footerMinistry, { sz: 18 }), { jc: "center", pbdr: '<w:top w:val="single" w:sz="12" w:space="6" w:color="000000"/>' }) +
    para(run(F.footerMotto, { b: true, i: true, sz: 20 }), { jc: "center" }) +
    `</w:ftr>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
  `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${LATIN}" w:hAnsi="${LATIN}" w:cs="${SINHALA}" w:eastAsia="${LATIN}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB" w:bidi="si-LK"/></w:rPr></w:rPrDefault>` +
  `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
  `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;

const CONTENT_TYPES = (logo: boolean) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
  (logo ? `<Default Extension="png" ContentType="image/png"/>` : "") +
  `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
  `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
  `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`;

const ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const DOC_RELS = (logo: boolean) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  `<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>` +
  (logo ? `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>` : "") +
  `</Relationships>`;

export type DocxOptions = { fmt?: QuotationFormat; logo?: Uint8Array | null; hideSignature?: boolean };

/** every file of the .docx (path -> content). Pure: no zip, no browser APIs (this is what the tests look at) */
export function buildQuotationDocxFiles(data: QuotationData, opt: DocxOptions = {}): Record<string, string | Uint8Array> {
  const F = opt.fmt ?? DEFAULT_QUOTATION_FORMAT;
  const logo = opt.logo && opt.logo.length ? opt.logo : null;
  const files: Record<string, string | Uint8Array> = {
    "[Content_Types].xml": CONTENT_TYPES(!!logo),
    "_rels/.rels": ROOT_RELS,
    "word/document.xml": documentXml(data, F, !!opt.hideSignature, logo ? pngSize(logo) : null),
    "word/styles.xml": STYLES,
    "word/footer1.xml": footerXml(F),
    "word/_rels/document.xml.rels": DOC_RELS(!!logo),
  };
  if (logo) files["word/media/logo.png"] = logo;
  return files;
}

/** the editable Word file */
export async function makeQuotationDocx(data: QuotationData, opt: DocxOptions = {}): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const [path, content] of Object.entries(buildQuotationDocxFiles(data, opt))) zip.file(path, content);
  return zip.generateAsync({ type: "blob", mimeType: DOCX_MIME, compression: "DEFLATE" });
}

/** the board logo from /public, for the browser (null if it cannot be loaded: the Word file is then made without it) */
export async function fetchLogoBytes(url = "/logo.png"): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}