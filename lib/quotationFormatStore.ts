import { prisma } from "@/lib/prisma";
import {
  DEFAULT_QUOTATION_FORMAT, QUOTATION_KEY, sanitizeQuotationFormat, validateQuotationFormat, type QuotationFormat,
} from "@/lib/quotationFormat";

/**
 * Database side of the Private Sample (quotation) format.
 * Uses the same ReportFormat / ReportFormatVersion tables as the Daily Testing format (key "private-quotation"),
 * so NO database migration is needed.
 */

const NAME = "Private Sample Quotation";
const DESC = "Quotation / bill for private samples: letterhead, fixed sentences, footer and default SSCL / VAT rates. Printed as PDF and as an editable Word file.";

const todayUtc = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
};
const parseDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : todayUtc());

/** the format row (created with version 1 = the old built-in text, on first use) */
export async function ensureQuotationFormat() {
  const found = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY } });
  if (found) return found;
  try {
    return await prisma.reportFormat.create({
      data: {
        key: QUOTATION_KEY, name: NAME, description: DESC,
        versions: { create: { version: 1, effectiveFrom: new Date(Date.UTC(2000, 0, 1)), config: DEFAULT_QUOTATION_FORMAT as any, note: "Initial format (copy of the built-in quotation)", createdBy: "system" } },
      },
    });
  } catch {
    return (await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY } }))!; // two requests raced to create it
  }
}

/** what the editor loads: latest version + history */
export async function getQuotationDetail() {
  await ensureQuotationFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY }, include: { versions: { orderBy: { version: "desc" } } } });
  if (!f || f.versions.length === 0) return null;
  const latest = f.versions[0];
  return {
    key: f.key, name: f.name, description: f.description,
    version: latest.version, effectiveFrom: latest.effectiveFrom, note: latest.note,
    config: sanitizeQuotationFormat(latest.config),
    versions: f.versions.map((v) => ({ id: v.id, version: v.version, effectiveFrom: v.effectiveFrom, note: v.note, createdBy: v.createdBy, createdAt: v.createdAt })),
  };
}

/** what a new quotation is printed with: the newest version whose "use from" date has arrived */
export async function getQuotationInForce() {
  await ensureQuotationFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY }, include: { versions: true } });
  const versions = f?.versions ?? [];
  if (!versions.length) return { version: 0, config: DEFAULT_QUOTATION_FORMAT };
  const now = todayUtc().getTime();
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.version - b.version);
  let pick = sorted[0];
  for (const v of sorted) if (v.effectiveFrom.getTime() <= now) pick = v;
  return { version: pick.version, config: sanitizeQuotationFormat(pick.config) };
}

export type QuotationSavePatch = {
  config: Partial<QuotationFormat>;
  newVersion?: boolean;
  effectiveFrom?: string; // YYYY-MM-DD (new version only)
  note?: string;
};

export async function saveQuotationFormat(patch: QuotationSavePatch, by: string) {
  await ensureQuotationFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return { ok: false as const, status: 404, error: "Report format not found" };
  const latest = f.versions[0];
  const cfg = sanitizeQuotationFormat({ ...sanitizeQuotationFormat(latest.config), ...(patch.config ?? {}) }, sanitizeQuotationFormat(latest.config));
  const errs = validateQuotationFormat(cfg);
  if (errs.length) return { ok: false as const, status: 400, error: errs[0] };
  const note = patch.note?.trim().slice(0, 200) || null;
  if (patch.newVersion) {
    const created = await prisma.reportFormatVersion.create({
      data: { formatId: f.id, version: latest.version + 1, effectiveFrom: parseDate(patch.effectiveFrom), config: cfg as any, note, createdBy: by },
    });
    return { ok: true as const, version: created.version };
  }
  await prisma.reportFormatVersion.update({ where: { id: latest.id }, data: { config: cfg as any, ...(note ? { note } : {}) } });
  return { ok: true as const, version: latest.version };
}

/** "Reset to default": a NEW version with the built-in text (history is kept) */
export async function resetQuotationFormat(by: string, effectiveFrom?: string) {
  await ensureQuotationFormat();
  const f = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!f || !f.versions[0]) return null;
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: parseDate(effectiveFrom), config: DEFAULT_QUOTATION_FORMAT as any, note: "Reset to default", createdBy: by },
  });
  return created.version;
}

/** copy an older version forward as a new version */
export async function restoreQuotationVersion(versionId: string, by: string) {
  const f = await prisma.reportFormat.findUnique({ where: { key: QUOTATION_KEY }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const src = await prisma.reportFormatVersion.findUnique({ where: { id: versionId } });
  if (!f || !f.versions[0] || !src || src.formatId !== f.id) return null;
  const created = await prisma.reportFormatVersion.create({
    data: { formatId: f.id, version: f.versions[0].version + 1, effectiveFrom: todayUtc(), config: sanitizeQuotationFormat(src.config) as any, note: `Restored from version ${src.version}`, createdBy: by },
  });
  return created.version;
}