import { randomUUID } from "crypto";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { cleanName, nextColor, todayColombo, OTHER_CATEGORY } from "@/lib/microbe";
import { looseKey, parseMicrobeWorkbook, tidyPoint, type ParsedSample } from "@/lib/microbeImport";
import { guard, unauthorized, fail, ok } from "../../plant/_h";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Conflict = "skip" | "overwrite" | "merge";
type Where = "other" | "excel";

// POST multipart/form-data
//   file          the "Microorganism record" .xlsx
//   mode          "preview" (default, saves nothing) | "commit"
//   conflict      what to do when the day + sample point already has a sample: skip (default) | overwrite | merge
//   newCategory   where microorganisms that are not in the system go: other (default) | excel (the group written in the sheet)
//   points        JSON { "<tank name in Excel>": "<sample point name to save>" }   (optional, a default is suggested)
//   sheets        JSON array of sheet names to import (commit; default = every sheet except blank layout sheets)
//   confirmOverwrite  "true" - required to commit with conflict = overwrite
export async function POST(request: Request) {
  const manager = await guard(request);
  if (!manager) return unauthorized();

  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("Please choose a file");
    if (!/\.xlsx$/i.test(file.name)) return fail("Please choose an .xlsx Excel file");
    if (file.size > MAX_FILE_BYTES) return fail("File is too large (max 5 MB)");

    const commit = form.get("mode") === "commit";
    const conflictRaw = String(form.get("conflict") ?? "skip");
    const conflict: Conflict = conflictRaw === "overwrite" || conflictRaw === "merge" ? conflictRaw : "skip";
    const where: Where = form.get("newCategory") === "excel" ? "excel" : "other";

    let pointsIn: Record<string, string> = {};
    let sheetsIn: string[] | null = null;
    try { const raw = form.get("points"); if (typeof raw === "string" && raw) pointsIn = JSON.parse(raw); } catch { /* use defaults */ }
    try { const raw = form.get("sheets"); if (typeof raw === "string" && raw) sheetsIn = JSON.parse(raw); } catch { /* use defaults */ }

    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as any); }
    catch { return fail("Could not read the Excel file"); }
    const parsed = parseMicrobeWorkbook(wb);
    if (parsed.samples.length === 0) return fail("No microorganism counts were found. Use the Microorganism record Excel (one sheet per month, tank blocks with a Total column)");

    // ---- sample point name for every tank in the file ----------------------------------------
    // Suggestion: the name already used in the system (same text ignoring case and "01" / "1"), else the tidied Excel name.
    const [known, units] = await Promise.all([
      prisma.microbeSample.findMany({ distinct: ["samplePoint"], select: { samplePoint: true } }),
      prisma.testType.findMany({ select: { name: true } }),
    ]);
    const knownPoints = [...new Set([...known.map((k) => k.samplePoint), ...units.map((u) => u.name)])].filter(Boolean).sort();
    const pointKey = (v: string) => looseKey(v).replace(/0+(\d)/g, "$1");
    const pointFor = (tank: string) => {
      const typed = cleanName(pointsIn[tank]);
      if (typed) return typed;
      const tidy = tidyPoint(tank);
      return knownPoints.find((p) => pointKey(p) === pointKey(tidy)) ?? tidy;
    };
    const tanks = parsed.tanks.map((t) => ({ tank: t, point: pointFor(t) }));
    if (tanks.some((t) => t.point.length > 80)) return fail("Sample point can be at most 80 characters");

    // ---- which sheets / samples -------------------------------------------------------------
    const chosen = new Set(sheetsIn ?? parsed.sheets.filter((s) => !s.template).map((s) => s.name));
    const today = todayColombo();
    const samples = parsed.samples.map((s) => {
      let error = s.error;
      if (!error && s.date > today) error = "The sample date is in the future";
      if (!error && s.date < "2000-01-01") error = "The sample date is too old";
      return { ...s, error, point: pointFor(s.tank) };
    });
    const usable = samples.filter((s) => chosen.has(s.sheet) && !s.error);

    // The same day + sample point can come from two tanks only if two tanks were given the same name
    const pairs = new Set<string>();
    for (const s of usable) {
      const k = `${s.date}|${s.point.toLowerCase()}`;
      if (pairs.has(k)) return fail(`Two tanks have the same sample point name "${s.point}". Give each tank its own name`);
      pairs.add(k);
    }

    // ---- microorganisms: existing or new ------------------------------------------------------
    const [dbOrganisms, dbCategories] = await Promise.all([
      prisma.microorganism.findMany({ include: { category: true } }),
      prisma.microbeCategory.findMany(),
    ]);
    const orgByKey = new Map(dbOrganisms.map((o) => [looseKey(o.name), o]));
    const catByKey = new Map(dbCategories.map((c) => [looseKey(c.name), c]));
    const usedKeys = new Set(usable.flatMap((s) => Object.keys(s.counts)));
    const organisms = parsed.organisms
      .filter((o) => o.sheets.some((n) => chosen.has(n)))
      .map((o) => {
        const have = orgByKey.get(o.key);
        const catName = where === "excel" && o.group ? cleanName(o.group) : OTHER_CATEGORY;
        const cat = catByKey.get(looseKey(catName));
        return {
          key: o.key, name: o.name, group: o.group, sheets: o.sheets,
          exists: !!have,
          category: have ? have.category.name : cat ? cat.name : catName,
          newCategory: !have && !cat,
          removed: !!have && !have.isActive,
        };
      });

    // ---- existing samples on the same day + point --------------------------------------------
    const existing = await prisma.microbeSample.findMany({
      where: { date: { in: [...new Set(samples.filter((s) => !s.error).map((s) => s.date))] } },
      include: { counts: true },
    });
    const existingBy = new Map(existing.map((e) => [`${e.date}|${e.samplePoint.toLowerCase()}`, e]));
    const idToKey = new Map(dbOrganisms.map((o) => [o.id, looseKey(o.name)]));
    const statusOf = (s: ParsedSample & { point: string }) => {
      const e = existingBy.get(`${s.date}|${s.point.toLowerCase()}`);
      if (!e) return { status: "new" as const };
      const same =
        e.counts.length === Object.keys(s.counts).length &&
        e.counts.every((c) => s.counts[idToKey.get(c.organismId) ?? ""] === c.count);
      return {
        status: same ? ("same" as const) : ("exists" as const),
        existingTotal: e.counts.reduce((a, c) => a + c.count, 0),
        existingOrganisms: e.counts.length,
      };
    };

    if (!commit) {
      return ok({
        tanks,
        knownPoints,
        sheets: parsed.sheets,
        organisms,
        notes: parsed.notes,
        rows: samples.map((s) => ({
          sheet: s.sheet, row: s.row, date: s.date, point: s.point, organisms: Object.keys(s.counts).length, total: s.total,
          error: s.error, ...(s.error ? {} : statusOf(s)),
        })),
      });
    }

    // ================================ save ================================
    if (usable.length === 0) return fail("Nothing to import in the selected sheets");
    const plan = usable.map((s) => ({ s, ...statusOf(s) }));
    const overwriting = plan.filter((p) => p.status === "exists");
    if (conflict === "overwrite" && overwriting.length > 0 && form.get("confirmOverwrite") !== "true") {
      return fail("Confirm the overwrite first", 409);
    }

    const recordedBy = `${manager.name} (Excel import)`;
    const result = await prisma.$transaction(async (tx) => {
      // categories + microorganisms that are not in the system yet
      const catId = new Map<string, string>();
      const newCategories: string[] = [];
      const newOrganisms: string[] = [];
      const orgId = new Map(dbOrganisms.map((o) => [looseKey(o.name), o.id]));
      const colours = dbOrganisms.map((o) => o.color);
      for (const o of organisms) {
        if (orgId.has(o.key) || !usedKeys.has(o.key)) continue;
        const catName = where === "excel" && o.group ? cleanName(o.group) : OTHER_CATEGORY;
        const ck = looseKey(catName);
        let id = catId.get(ck) ?? catByKey.get(ck)?.id;
        if (!id) {
          id = (await tx.microbeCategory.create({ data: { name: catName } })).id;
          newCategories.push(catName);
        }
        catId.set(ck, id);
        const color = nextColor(colours);
        colours.push(color);
        orgId.set(o.key, (await tx.microorganism.create({ data: { name: o.name, color, categoryId: id } })).id);
        newOrganisms.push(o.name);
      }

      const countsOf = (sampleId: string, s: ParsedSample) =>
        Object.entries(s.counts).map(([key, count]) => ({ sampleId, organismId: orgId.get(key)!, count }));

      const fresh = plan.filter((p) => p.status === "new");
      const touched = conflict === "skip" ? [] : plan.filter((p) => p.status === "exists");

      // new samples
      const newRows = fresh.map((p) => ({ id: randomUUID(), p }));
      if (newRows.length) {
        await tx.microbeSample.createMany({
          data: newRows.map(({ id, p }) => ({ id, date: p.s.date, samplePoint: p.s.point, note: "Imported from Excel", recordedBy })),
        });
      }
      // samples that already exist: overwrite = all old counts go, merge = only the organisms in the Excel are replaced
      const touchedRows = touched.map((p) => ({ id: existingBy.get(`${p.s.date}|${p.s.point.toLowerCase()}`)!.id, p }));
      if (touchedRows.length) {
        if (conflict === "overwrite") {
          await tx.microbeCount.deleteMany({ where: { sampleId: { in: touchedRows.map((t) => t.id) } } });
        } else {
          await tx.microbeCount.deleteMany({
            where: { OR: touchedRows.map((t) => ({ sampleId: t.id, organismId: { in: Object.keys(t.p.s.counts).map((k) => orgId.get(k)!) } })) },
          });
        }
        await tx.microbeSample.updateMany({ where: { id: { in: touchedRows.map((t) => t.id) } }, data: { recordedBy } });
      }

      const data = [...newRows, ...touchedRows].flatMap(({ id, p }) => countsOf(id, p.s));
      for (let i = 0; i < data.length; i += 1000) await tx.microbeCount.createMany({ data: data.slice(i, i + 1000) });

      return {
        created: newRows.length,
        overwritten: conflict === "overwrite" ? touchedRows.length : 0,
        merged: conflict === "merge" ? touchedRows.length : 0,
        skipped: plan.length - newRows.length - touchedRows.length,
        newOrganisms,
        newCategories,
      };
    }, { timeout: 60_000, maxWait: 10_000 });

    const months = Object.entries(
      plan.filter((p) => p.status === "new" || (conflict !== "skip" && p.status === "exists")).reduce<Record<string, number>>((acc, p) => { const m = p.s.date.slice(0, 7); acc[m] = (acc[m] ?? 0) + 1; return acc; }, {})
    ).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
    return ok({ ...result, months });
  } catch (e: any) {
    if (e?.code === "P2002") return fail("A sample was added by someone else while importing. Nothing was saved. Check the file again", 409);
    console.error(e);
    return fail("Failed to import the file", 500);
  }
}