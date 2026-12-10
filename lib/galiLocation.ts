import { createHash } from "crypto";

// Gully "locations": where a Gully vehicle came from.
// Every location gets a code of 8 characters (made automatically from the location text), and every visit of that
// location gets the next visit number:   K7M2QX9A-001, K7M2QX9A-002, K7M2QX9A-003 ...

// No 0 / O / 1 / I, so the code is easy to read out loud or copy from paper
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols

export const LOCATION_MAX_LENGTH = 80;

// "  Kurunegala   Town " -> "Kurunegala Town"
export const cleanLocationName = (s: string) => s.trim().replace(/\s+/g, " ");

// Same place typed with different capitals / spaces is the SAME location
export const locationKey = (s: string) => cleanLocationName(s).toLowerCase();

// 8-character code. Always the same for the same location; `salt` is only used in the (very rare) case
// that two different locations would end up with the same code.
export function locationCode(key: string, salt = 0): string {
  const hash = createHash("sha256").update(salt === 0 ? key : `${key}#${salt}`).digest();
  let out = "";
  for (let i = 0; i < 8; i++) out += ALPHABET[hash[i] % ALPHABET.length];
  return out;
}

export const entryCodeOf = (code: string, visitNo: number) => `${code}-${String(visitNo).padStart(3, "0")}`;