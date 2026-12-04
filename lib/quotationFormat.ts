/**
 * Private-sample QUOTATION format (pure data + helpers, no database access, safe for browser and server).
 *
 * The letterhead, the fixed sentences, the footer and the default SSCL / VAT rates used to be hard-coded
 * (lib/quotationConfig.ts). They are now stored in the database like the Daily Testing format
 * (ReportFormat key "private-quotation", versioned) and edited on  Manager > Manage Report Formats > Private Sample.
 *
 * DEFAULT_QUOTATION_FORMAT is a copy of the old hard-coded text, so an untouched format prints exactly as before.
 */

import { QUOTATION } from "./quotationConfig";

export const QUOTATION_KEY = "private-quotation";

export type QuotationFormat = {
  schema: 2;
  kind: "quotation";
  boardSi: string;
  board: string;
  sectionSi: string;
  section: string;
  telephone: string;
  fax: string;
  managerPhone: string;
  email: string;
  addressLines: string[];
  /** heading above the table. {category} is replaced by the category name */
  titleText: string;
  /** first column of the table. {category} is replaced by the category name */
  feeLabel: string;
  intro: string;
  payNote: string;
  signTitle: string;
  footerMinistry: string;
  footerMotto: string;
  /** values the bill wizard starts with (the clerk can still change them for a bill) */
  defaultSsclRate: number;
  defaultVatRate: number;
};

export const DEFAULT_QUOTATION_FORMAT: QuotationFormat = {
  schema: 2,
  kind: "quotation",
  boardSi: QUOTATION.boardSi,
  board: QUOTATION.board,
  sectionSi: QUOTATION.sectionSi,
  section: QUOTATION.section,
  telephone: QUOTATION.telephone,
  fax: QUOTATION.fax,
  managerPhone: QUOTATION.managerPhone,
  email: QUOTATION.email,
  addressLines: [...QUOTATION.addressLines],
  titleText: "Quotation for {category} Quality Testing",
  feeLabel: "Analysis fee for {category} sample",
  intro: QUOTATION.intro,
  payNote: QUOTATION.payNote,
  signTitle: QUOTATION.signTitle,
  footerMinistry: QUOTATION.footerMinistry,
  footerMotto: QUOTATION.footerMotto,
  defaultSsclRate: 2.5,
  defaultVatRate: 18,
};

/** the single-value text fields (key + max length) */
export const TEXT_FIELDS: { key: keyof QuotationFormat; max: number }[] = [
  { key: "boardSi", max: 200 }, { key: "board", max: 200 }, { key: "sectionSi", max: 200 }, { key: "section", max: 200 },
  { key: "telephone", max: 200 }, { key: "fax", max: 100 }, { key: "managerPhone", max: 100 }, { key: "email", max: 200 },
  { key: "titleText", max: 200 }, { key: "feeLabel", max: 200 },
  { key: "intro", max: 1000 }, { key: "payNote", max: 1000 },
  { key: "signTitle", max: 200 }, { key: "footerMinistry", max: 300 }, { key: "footerMotto", max: 300 },
];

const str = (v: unknown, fallback: string, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : fallback);
const num = (v: unknown, fallback: number, min: number, max: number) => {
  if (typeof v !== "number" && !(typeof v === "string" && v.trim() !== "")) return fallback; // null / "" must not become 0
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : fallback;
};

/** a config coming from the database or the editor -> a complete, safe QuotationFormat (missing parts fall back to the default) */
export function sanitizeQuotationFormat(raw: unknown, base: QuotationFormat = DEFAULT_QUOTATION_FORMAT): QuotationFormat {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: QuotationFormat = { ...base, schema: 2, kind: "quotation" };
  for (const f of TEXT_FIELDS) (out as Record<string, unknown>)[f.key] = str(r[f.key], base[f.key] as string, f.max);
  const lines = Array.isArray(r.addressLines) ? r.addressLines : typeof r.addressLines === "string" ? r.addressLines.split("\n") : base.addressLines;
  out.addressLines = lines.map((l) => str(l, "", 120)).filter(Boolean).slice(0, 6);
  out.defaultSsclRate = num(r.defaultSsclRate, base.defaultSsclRate, 0, 99.9);
  out.defaultVatRate = num(r.defaultVatRate, base.defaultVatRate, 0, 100);
  return out;
}

/** problems that must stop a save (empty = ok) */
export function validateQuotationFormat(f: QuotationFormat): string[] {
  const errs: string[] = [];
  if (!f.board.trim()) errs.push("The board name (English) cannot be empty");
  if (!f.section.trim()) errs.push("The section name (English) cannot be empty");
  if (!f.intro.trim()) errs.push("The introduction sentence cannot be empty");
  if (!f.payNote.trim()) errs.push("The payment note cannot be empty");
  return errs;
}

export const fillCategory = (tpl: string, category: string) => tpl.replace(/\{category\}/gi, category);