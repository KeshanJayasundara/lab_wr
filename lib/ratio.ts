// Ratio support: some parameters are measured as a ratio (e.g. "1:2", "1:2.5") and use the unit "ratio".
// - The text the technician types ("1:2") is kept in TestRecord.valueText for display.
// - The numeric equivalent (a / b) is kept in TestRecord.value so status checks, analytics and reports keep working.

export const RATIO_UNIT = "ratio";

export const isRatioUnit = (unit?: string | null) => (unit || "").trim().toLowerCase() === RATIO_UNIT;

// Accepts "1:2", "1 : 2", "1/2", "1.5:3". Returns null if it is not a valid ratio.
export function parseRatio(input: unknown): { text: string; value: number } | null {
  if (input === null || input === undefined) return null;
  const m = String(input).trim().match(/^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const a = parseFloat(m[1]);
  const b = parseFloat(m[2]);
  if (!isFinite(a) || !isFinite(b) || b === 0) return null;
  return { text: `${m[1]}:${m[2]}`, value: a / b };
}

// What to show for a saved record: the original ratio text if there is one, otherwise the number.
export const displayValue = (r: { value: number; valueText?: string | null }) =>
  r.valueText ? r.valueText : String(r.value);