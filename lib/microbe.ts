// Shared helpers for the Microorganism module (safe to import in client and server code)

// Colours that are easy to tell apart. New organisms get the least used one.
export const MICROBE_COLORS = [
  "#2563eb", "#dc2626", "#16a34a", "#f59e0b", "#9333ea", "#0891b2", "#db2777", "#65a30d",
  "#ea580c", "#4f46e5", "#0d9488", "#a16207", "#e11d48", "#0ea5e9", "#7c2d12", "#475569",
  "#c026d3", "#14532d", "#1e3a8a", "#f472b6", "#84cc16", "#7f1d1d", "#22d3ee", "#000000",
];

export function nextColor(used: string[]) {
  const uses = (c: string) => used.filter((u) => u.toLowerCase() === c).length;
  return MICROBE_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best), MICROBE_COLORS[0]);
}

export const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

// "YYYY-MM-DD" that is a real calendar date
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export const todayColombo = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const cleanName = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

export const percent = (count: number, total: number) => (total > 0 ? (count / total) * 100 : 0);

export const MAX_COUNT = 1_000_000;

// Category for microorganisms added by a technician
export const OTHER_CATEGORY = "Other";

export type Organism = { id: string; name: string; color: string; isActive: boolean; categoryId: string; records?: number };
export type MicrobeCategoryRow = { id: string; name: string; organisms: Organism[] };