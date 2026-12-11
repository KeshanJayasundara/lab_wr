/**
 * Private-sample "standard" columns (e.g. "Inland Surface Waters", "Agriculture purposes").
 *
 * Every priced parameter can carry one limit text per standard. The Manager can add new
 * standards and rename them at any time (Private Samples > Standards), so nothing here
 * hard-codes a standard name - rows always point to the standard by id.
 *
 * Used by the pricing page now, and ready for the customer's personal report later.
 */

export type PrivateStandard = { id: string; name: string };

// standardId -> limit text, e.g. { "<id of Inland Surface Waters>": "6.0 - 8.5" }
export type LimitMap = Record<string, string>;

export const MAX_LIMIT_LENGTH = 100;
export const MAX_STANDARD_NAME_LENGTH = 80;

// Keep only non-empty text values (trimmed, max 100 characters) from an unknown JSON object.
export function cleanLimits(input: unknown): LimitMap {
  const out: LimitMap = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [standardId, raw] of Object.entries(input as Record<string, unknown>)) {
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    const value = String(raw).trim().slice(0, MAX_LIMIT_LENGTH);
    if (standardId && value) out[standardId] = value;
  }
  return out;
}

// [{ standardId, value }] (as returned by the API) -> LimitMap
export function limitsToMap(list: { standardId: string; value: string }[] | null | undefined): LimitMap {
  const map: LimitMap = {};
  for (const l of list ?? []) map[l.standardId] = l.value;
  return map;
}

// For the customer report: the limit of one parameter row for each standard, in column order.
export function limitsInOrder(standards: PrivateStandard[], limits: LimitMap): { standard: PrivateStandard; value: string }[] {
  return standards.map((standard) => ({ standard, value: limits[standard.id] ?? "" }));
}