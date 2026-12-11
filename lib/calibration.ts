// Shared by the Calibration page (browser) and the API routes (server).
// No server-only imports in here.

// The bell reminds the manager this many days BEFORE a calibration is due
export const CALIBRATION_REMIND_DAYS = 2;

export const INTERVAL_UNITS = ["DAY", "WEEK", "MONTH", "YEAR"] as const;
export type IntervalUnit = (typeof INTERVAL_UNITS)[number];
export const CAL_TYPES = ["INTERNAL", "EXTERNAL"] as const;

export const unitLabel = (unit: string, n: number) => {
  const base = unit === "DAY" ? "Day" : unit === "WEEK" ? "Week" : unit === "MONTH" ? "Month" : "Year";
  return n === 1 ? base : `${base}s`;
};

// 1 WEEK -> "Weekly", 2 YEAR -> "Once in 2 Years"
export const frequencyLabel = (value: number, unit: string) => {
  if (value === 1) {
    if (unit === "DAY") return "Daily";
    if (unit === "WEEK") return "Weekly";
    if (unit === "MONTH") return "Monthly";
    if (unit === "YEAR") return "Yearly";
  }
  return `Once in ${value} ${unitLabel(unit, value)}`;
};

// Date-only maths in UTC (same convention as lib/inventory.ts). Takes/returns "YYYY-MM-DD".
// Months/years clamp to the last day of the month (31 Jan + 1 month = 28/29 Feb).
export const addInterval = (date: string, value: number, unit: string): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m || !Number.isFinite(value) || value < 1) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  let out: Date;
  if (unit === "DAY") out = new Date(Date.UTC(y, mo, d + value));
  else if (unit === "WEEK") out = new Date(Date.UTC(y, mo, d + value * 7));
  else {
    const months = unit === "YEAR" ? value * 12 : value;
    const lastDay = new Date(Date.UTC(y, mo + months + 1, 0)).getUTCDate();
    out = new Date(Date.UTC(y, mo + months, Math.min(d, lastDay)));
  }
  return isNaN(out.getTime()) ? null : out.toISOString().slice(0, 10);
};

export type CalState = "overdue" | "soon" | "ok" | "unset";

// days = whole days until the due date (negative = overdue), null = no due date
export const calState = (days: number | null, active = true): CalState => {
  if (!active || days === null || !Number.isFinite(days)) return "unset";
  if (days < 0) return "overdue";
  if (days <= CALIBRATION_REMIND_DAYS) return "soon";
  return "ok";
};

export const dueText = (days: number | null) => {
  if (days === null || !Number.isFinite(days)) return "No due date";
  if (days < 0) return `Overdue by ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"}`;
  if (days === 0) return "Due today";
  return `Due in ${days} ${days === 1 ? "day" : "days"}`;
};

// The schedule from "Calibration Schedule - Equipments, Water Reclamation Section (NW), Issue 1, 2024-05-20".
// Loaded with one click from the page. Dates are left empty: enter the last calibration date to start reminders.
export const DEFAULT_EQUIPMENT = [
  { slNo: 1, name: "pH meter (4, 7, 10)", identificationNo: "INV/8-II", modelNo: "pH 150", serialNo: "3096045", intervalValue: 1, intervalUnit: "WEEK", workingRange: "1.00-14.00", calibrationType: "INTERNAL", calibrationLab: "Laboratory-WR, Kurunegala", reference: "NWSDB/WR/ADM/F1/013" },
  { slNo: 2, name: "Electrical Conductivity Meter", identificationNo: "INV/15-I", modelNo: "CON 450", serialNo: "3117824", intervalValue: 1, intervalUnit: "WEEK", workingRange: "0 to 200 mS", calibrationType: "INTERNAL", calibrationLab: "Laboratory-WR, Kurunegala", reference: "NWSDB/WR/ADM/F1/012" },
  { slNo: 3, name: "Analytical Balance", identificationNo: "INV/2-I", modelNo: "BSA224S-CW", serialNo: "35390787", intervalValue: 2, intervalUnit: "YEAR", workingRange: "0.0001-220.0000 g", calibrationType: "EXTERNAL", calibrationLab: "SLSI", reference: "NWSDB/WR/ADM/F1/010" },
  { slNo: 4, name: "BOD Incubator (20 °C)", identificationNo: "INV/4-I", modelNo: "TC 135S (Lovibond)", serialNo: "EMT37HDP", intervalValue: 2, intervalUnit: "YEAR", workingRange: "2-40 °C", calibrationType: "EXTERNAL", calibrationLab: "SLSI", reference: "NWSDB/WR/ADM/F1/010" },
  { slNo: 5, name: "Incubator (IN75) (44.6 °C)", identificationNo: "INV/4-III", modelNo: "IN75", serialNo: "D317.0173", intervalValue: 2, intervalUnit: "YEAR", workingRange: "20-80 °C", calibrationType: "EXTERNAL", calibrationLab: "SLSI", reference: "NWSDB/WR/ADM/F1/014" },
  { slNo: 6, name: "Oven (105 °C)", identificationNo: "INV/4-IV", modelNo: "UN110", serialNo: "B417.1921", intervalValue: 2, intervalUnit: "YEAR", workingRange: "10-150 °C", calibrationType: "EXTERNAL", calibrationLab: "SLSI", reference: "NWSDB/WR/ADM/F1/014" },
  { slNo: 7, name: "Water Bath", identificationNo: "INV/14-I", modelNo: "WNB22", serialNo: "L517.0588", intervalValue: 2, intervalUnit: "YEAR", workingRange: "5-100 °C", calibrationType: "INTERNAL", calibrationLab: "SLSI/ITI", reference: "NWSDB/WR/ADM/F1/013" },
  { slNo: 8, name: "COD Digester (105 °C)", identificationNo: "INV/5-I", modelNo: "DRB200", serialNo: "16100CO340", intervalValue: 2, intervalUnit: "YEAR", workingRange: "37-165 °C", calibrationType: "EXTERNAL", calibrationLab: "SLSI/ITI", reference: "NWSDB/WR/ADM/F1/014" },
  { slNo: 9, name: "Spectrophotometer", identificationNo: "INV/10-I", modelNo: "DR 6000", serialNo: "1727156", intervalValue: 2, intervalUnit: "YEAR", workingRange: "340-900 nm wavelength range", calibrationType: "EXTERNAL", calibrationLab: "Service-certified Analytical Instrument", reference: "NWSDB/WR/ADM/F1/012" },
  { slNo: 10, name: "Autoclave", identificationNo: "INV/1-I", modelNo: "SA232x", serialNo: "1703883", intervalValue: 2, intervalUnit: "YEAR", workingRange: "115-134 °C, 0.9-2 bar", calibrationType: "EXTERNAL", calibrationLab: "SLSI/ITI", reference: "NWSDB/WR/ADM/F1/010" },
] as const;