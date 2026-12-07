/**
 * Parameter-name matching shared by the report builder (server) and the report-format editor (browser).
 * Pure functions only - no database, no Node APIs.
 */
import type { FormatConfig, RowCfg } from "./reportFormatConfig";
import { autoLabel, isCalcRow } from "./reportFormatConfig";

// ---------- name matching ----------
const SUP: Record<string, string> = {
  "₀":"0","₁":"1","₂":"2","₃":"3","₄":"4","₅":"5","₆":"6","₇":"7","₈":"8","₉":"9",
  "⁰":"0","¹":"1","²":"2","³":"3","⁴":"4","⁵":"5","⁶":"6","⁷":"7","⁸":"8","⁹":"9","ᶟ":"3",
};
const SUP_RE = new RegExp("[" + Object.keys(SUP).join("") + "]", "g");

export function normName(s: string) {
  return s.toLowerCase().replace(SUP_RE, (c) => SUP[c] || "").replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
}

/** short names written in brackets: "Biochemical Oxygen Demand (BOD\\5)" -> ["bod5"]. Units such as (mg/L), (°C), (%) are ignored. */
export function shortKeys(raw: string): string[] {
  const out: string[] = [];
  for (const m of raw.matchAll(/\(([^)]*)\)/g)) {
    const inner = m[1].trim();
    if (!inner || /[\/°%]/.test(inner)) continue;
    const k = normName(inner);
    if (k.length >= 2) out.push(k);
  }
  return out;
}

/** a colour row reads one wavelength: keys ["color436"] -> "436" */
export function colorWave(keys: string[]): string | undefined {
  for (const k of keys) { const m = k.match(/^colou?r(\d{3})$/); if (m) return m[1]; }
  return undefined;
}
/** "Color (Red - 436)" / "Colour 436" belong to the colour row of wavelength 436 */
export function isColorOf(name: string, wave: string): boolean {
  return /colou?r/i.test(name) && new RegExp(`(^|\\D)${wave}(\\D|$)`).test(name);
}

/** "Aeration Tank 02 (A/O)" -> 2, "Sedimentation Tank 01" -> 1, "Sludge tank" -> undefined (the tank number written in the unit name) */
export function tankFromUnitName(name: string | null | undefined): 1 | 2 | undefined {
  const m = (name ?? "").replace(/\([^)]*\)/g, " ").trim().match(/(?:^|[\s\-_#])0?([12])\s*$/);
  return m ? (parseInt(m[1], 10) as 1 | 2) : undefined;
}

// "SV30 (%) 1" / "MLSS - 2" / "SV30 Tank 2"  ->  { base: "sv30", idx: 1|2 }
export function splitSample(raw: string) {
  const m = raw.trim().match(/[\s\-_(#]0?([12])\)?\s*$/);
  const idx = m ? (parseInt(m[1], 10) as 1 | 2) : undefined;
  const base = normName(m ? raw.trim().slice(0, m.index) : raw);
  return { base: base || normName(raw), idx };
}


/** names that mean the same thing (long name, short name, common spellings). A row that knows one of them also knows the others. */
const ALIAS_GROUPS: string[][] = [
  ["cod", "chemicaloxygendemand"],
  ["bod5", "bod", "biochemicaloxygendemand"],
  ["nh4n", "nh4", "nh3n", "ammonia", "ammonianitrogen", "ammonicalnitrogen", "ammoniacalnitrogen", "ammoniumnitrogen"],
  ["s2", "sulfide", "sulphide"],
  ["do", "dissolvedoxygen"],
  ["tss", "totalsuspendedsolids"],
  ["mlss", "mixedliquorsuspendedsolids"],
  ["mlvss", "mixedliquorvolatilesuspendedsolids"],
  ["sv30", "sludgevolume30", "settledsludgevolume", "settledsludgevolume30"],
  ["svi", "sludgevolumeindex"],
  ["fm", "fmratio", "foodtomicroorganismratio", "foodmicroorganismratio"],
  ["sludgeload", "sludgeloading"],
  ["hrt", "hydraulicretentiontime"],
  ["ec", "conductivity", "electricalconductivity"],
  ["tn", "totaln", "totalnitrogen"],
  ["tp", "totalpo43", "totalpo4", "totalphosphate", "totalphosphorus", "totalphosphoruss"],
  ["og", "oilgrease", "oilandgrease"],
  ["temp", "temprature", "temperature"],
  ["fecolifm", "fecalcoliform", "faecalcoliform", "fcoliform", "ecoli"],
  ["totalchlorine", "totalresidualchlorine", "totalcl2"],
  ["residualchlorine", "resichlorine", "freechlorine"],
  ["no2", "nitrite"], ["no3", "nitrate"], ["f", "fluoride"], ["fe", "iron", "fe3", "totaliron"],
  ["color436", "colour436", "red436", "colorred", "colourred"],
  ["color525", "colour525", "yellow525", "coloryellow", "colouryellow"],
  ["color620", "colour620", "blue620", "colorblue", "colourblue"],
  ["reactivepo43", "reactivepo4", "reactivephosphate", "orthophosphate",
    "dissolvedpo43", "dissolvedpo4", "dissolvedphosphate", "dissolepo43"],
];
export function expandKeys(keys: string[]): string[] {
  const out = new Set(keys);
  for (const g of ALIAS_GROUPS) if (g.some((k) => out.has(k))) g.forEach((k) => out.add(k));
  return [...out];
}

/** "ORP", "Oxidation Reduction Potential" and the spellings used in the lab */
export const isOrpKey = (k: string) => k === "orp" || /^(oxidation|oxygen)(reduction|recuction)potential$/.test(k);

/** a parameter assigned to a test unit (Ranges / Standards page) */
export type Assigned = { unit: string; parameter: string };

export type MatchParam = { id: string; name: string; unit?: string | null; createdAt?: Date | string };

/** the parameter a built-in row should read: matches the long name OR the short name written in brackets (COD, BOD\\5, S^2-) */
export function matchRowParameter(r: RowCfg, params: MatchParam[]): MatchParam | undefined {
  const t = (p: MatchParam) => (p.createdAt ? new Date(p.createdAt).getTime() : 0);
  const sorted = [...params].sort((a, b) => t(a) - t(b));
  return sorted.find((p) => {
    const full = normName(p.name);
    const { base, idx } = splitSample(p.name);
    const keys = expandKeys(r.keys);
    // colour rows: the wavelength decides ("Color (Red - 436)" -> the 436 row), whatever the colour is called
    const wave = !r.idx ? colorWave(r.keys) : undefined;
    if (wave) return isColorOf(p.name, wave) || keys.includes(full);
    // a parameter without a "1"/"2" ending is used for both tanks (the tank is chosen when the test is entered)
    if (r.idx) {
      // long name, the name without the unit, or the short name written in brackets: "Mixed Liquor Suspended Solids (MLSS)" -> mlss
      const nameHit = keys.includes(base) || keys.includes(full) || shortKeys(p.name).some((k) => keys.includes(k));
      return nameHit && (idx === undefined || idx === r.idx);
    }
    return keys.includes(full) || keys.includes(base) || shortKeys(p.name).some((k) => keys.includes(k));
  });
}

/** link `r` to `p`; keep the label printed in the template when the parameter's own name would print something different */
export function linkRow(r: RowCfg, p: MatchParam) {
  r.parameterId = p.id;
  if (r.labelCell && normName(autoLabel(p.name, p.unit)) !== normName(r.templateLabel)) r.label = r.templateLabel;
}

/**
 * Links the built-in rows to parameters. A parameter assigned to the row's own tank wins over one that only has a similar name.
 * Rows the manager linked by hand (keys are empty) or set to "Not linked" are never changed.
 * Also removes an automatically added row once the built-in row shows the same parameter. Returns the number of changes.
 */
export function autoLinkConfig(cfg: FormatConfig, params: MatchParam[], assigned: Assigned[] = []): number {
  const key = (r: RowCfg, id: string) => `${r.block}|${r.idx ?? 0}|${id}`;
  const used = new Set(cfg.rows.filter((r) => !r.custom && r.parameterId).map((r) => key(r, r.parameterId!)));
  const byName = new Map(params.map((p) => [p.name.trim().toLowerCase(), p]));
  let n = 0;
  for (const r of cfg.rows) {
    if (r.custom || r.noAutoLink || isCalcRow(r) || ["sludge", "flow", "anoxic"].includes(r.block)) continue;
    if (r.parameterId && !r.keys.length) continue;
    const block = cfg.blocks.find((b) => b.key === r.block);
    const loc = block ? new RegExp(block.locPattern, "i") : null;
    const local = assigned
      .filter((a) => loc?.test(a.unit) && (!r.idx || (tankFromUnitName(a.unit) ?? r.idx) === r.idx))
      .map((a) => byName.get(a.parameter.trim().toLowerCase()))
      .filter((p): p is MatchParam => !!p);
    // already linked to something this tank really tests: leave it
    if (r.parameterId && local.some((p) => p.id === r.parameterId)) continue;
    const hit = matchRowParameter(r, local) ?? (r.parameterId ? undefined : matchRowParameter(r, params));
    if (!hit || hit.id === r.parameterId || used.has(key(r, hit.id))) continue;
    used.add(key(r, hit.id));
    linkRow(r, hit);
    n++;
  }
  const before = cfg.rows.length;
  cfg.rows = cfg.rows.filter((c) => {
    if (!c.custom || !c.auto || c.label || c.hidden || !c.parameterId) return true;
    const unit = c.locLabel ?? "";
    const block = cfg.blocks.find((b) => new RegExp(b.locPattern, "i").test(unit));
    if (!block) return true;
    const tank = tankFromUnitName(unit);
    return !cfg.rows.some((r) => !r.custom && !r.hidden && r.block === block.key && r.parameterId === c.parameterId && (!r.idx || !tank || r.idx === tank));
  });
  return n + (before - cfg.rows.length);
}