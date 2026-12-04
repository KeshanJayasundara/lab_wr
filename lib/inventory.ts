// Shared by the Inventory Management page (browser) and the API routes (server).
// No server-only imports in here.

// Expiry dates are only tracked for the Chemical category ("Chemical", "Chemicals", "Lab Chemicals" ...)
export const isChemicalCategory = (name: string) => /chemical/i.test(name);

// Equipment category ("Equipment", "Lab Equipment" ...): every equipment item gets its own QR code
export const isEquipmentCategory = (name: string) => /equipment/i.test(name);

// A batch is "expiring soon" when it expires within this many days
export const EXPIRY_WARN_DAYS = 7;

// Serial number -> printable code: 12 -> "CHM-00012"
export const serialCode = (serialNo: number) => `CHM-${String(serialNo).padStart(5, "0")}`;

const MS_PER_DAY = 86_400_000;

// Today as a date-only value (00:00 UTC of today's calendar date)
export const todayDateOnly = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

// Whole days from today until the expiry date (negative = already expired). Expiry is a date-only value.
// No expiry date (null) = never expires: infinitely many days left
export const daysUntil = (expiry: string | Date | null) => {
  if (!expiry) return Number.POSITIVE_INFINITY;
  const e = new Date(expiry);
  const expiryMs = Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate());
  return Math.round((expiryMs - todayDateOnly()) / MS_PER_DAY);
};

export type ExpiryState = "expired" | "soon" | "ok";

export const expiryState = (expiry: string | Date | null): ExpiryState => {
  const days = daysUntil(expiry);
  return days < 0 ? "expired" : days <= EXPIRY_WARN_DAYS ? "soon" : "ok";
};

// A chemical may only print a year ("2027") or a month + year ("03/2027") as its expiry.
// Such an expiry is valid until the END of that period, so it is stored as the LAST day of it:
//   "2027-03-15" -> 15 Mar 2027      "2027-03" -> 31 Mar 2027      "2027" -> 31 Dec 2027
// Returns "YYYY-MM-DD", or null when the value is not (yet) a valid year / month / date.
export const normalizeExpiryInput = (raw: string): string | null => {
  const v = (raw ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const d = new Date(`${v}T00:00:00.000Z`);
    return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
  }
  m = /^(\d{4})-(\d{2})$/.exec(v);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y < 1900 || mo < 1 || mo > 12) return null;
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); // day 0 of next month = last day of this month
    return `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}`;
  }
  m = /^(\d{4})$/.exec(v);
  if (m) return Number(m[1]) < 1900 ? null : `${m[1]}-12-31`;
  return null;
};

// "2027-03-15" (what <input type="date"> uses) from a stored date
export const toDateInput = (expiry: string | Date) => new Date(expiry).toISOString().slice(0, 10);

// Readable date-only text: 15 Mar 2027 (UTC so the day never shifts)
export const formatDateOnly = (expiry: string | Date | null) =>
  expiry ? new Date(expiry).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "No expiry date";

// "Expires in 3 days" / "Expires today" / "Expired 2 days ago"
export const expiryText = (expiry: string | Date | null) => {
  if (!expiry) return "No expiry date";
  const d = daysUntil(expiry);
  if (d < 0) return `Expired ${Math.abs(d)} ${Math.abs(d) === 1 ? "day" : "days"} ago`;
  if (d === 0) return "Expires today";
  return `Expires in ${d} ${d === 1 ? "day" : "days"}`;
};