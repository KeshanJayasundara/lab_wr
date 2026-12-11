import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { loadBillParameters } from "@/lib/privateTestReportData";
import { buildPrivateTestReportPdf } from "@/lib/privateTestReportPdf";
import { currentReportYear, formatTestReportNo } from "@/lib/testReportNo";
import { METHOD_MAX, RESULT_MAX, TEST_REPORT_DEFAULTS, TEXT_FIELD_MAX, defaultSubtitle, slashDate, type TestReportRow } from "@/lib/testReportTypes";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const DB_HINT = "The database is not updated yet (the Test Report tables are missing). Stop the server, run: npx prisma db push, then npx prisma generate, then npm run dev.";
// Prisma P2022 / P2021 = a column / table of the schema does not exist in the database yet
const isSchemaMismatch = (e: unknown) => ["P2022", "P2021"].includes((e as { code?: string })?.code ?? "");

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

type SavedResult = { name: string; result: string; method: string };
const readSaved = (json: unknown): SavedResult[] =>
  Array.isArray(json)
    ? (json as unknown[]).map((r) => ({
        name: text((r as { name?: unknown })?.name, 200),
        result: text((r as { result?: unknown })?.result, RESULT_MAX),
        method: text((r as { method?: unknown })?.method, METHOD_MAX),
      }))
    : [];

// GET ?id=<bill id>
// What the "Generate Report" pop-up needs: the bill's customer, its parameters (unit + limits), the standards,
// and - when a report was already made for this bill - what was typed last time and its report number.
export async function GET(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return fail("Bill id is missing", 400);

  try {
    const q = await prisma.privateQuotation.findUnique({ where: { id }, include: { testReport: true } });
    if (!q) return fail("Bill not found", 404);
    if (q.status !== "COMPLETE") return fail("The report can be made only after the bill is Complete", 409);

    const { parameters, standards } = await loadBillParameters(q);
    if (parameters.length === 0) return fail("This bill has no saved tests, so a report cannot be made for it.", 409);

    const saved = q.testReport;
    const savedRows = readSaved(saved?.results);
    const year = currentReportYear();
    let reportNo = saved?.reportNo ?? null;
    if (!reportNo) {
      const counter = await prisma.testReportCounter.findUnique({ where: { year } });
      reportNo = formatTestReportNo(year, (counter?.lastNo ?? 0) + 1); // only a preview: the number is taken when the PDF is generated
    }

    return NextResponse.json({
      success: true,
      data: {
        billId: q.id,
        refNo: q.refNo,
        customerName: q.customerName,
        customerAddress: q.customerAddress ?? "",
        reportNo,
        reportNoTaken: !!saved,
        parameters: parameters.map((p) => {
          const old = savedRows.find((r) => r.name.toLowerCase() === p.name.toLowerCase());
          return { ...p, result: old?.result ?? "", method: old?.method ?? "" };
        }),
        standards,
        form: {
          subtitle: saved?.subtitle ?? defaultSubtitle(q.category),
          source: saved?.source ?? TEST_REPORT_DEFAULTS.source,
          collectedOn: saved?.collectedOn ?? slashDate(q.billDate ?? q.createdAt.toISOString().slice(0, 10)),
          collectedBy: saved?.collectedBy ?? TEST_REPORT_DEFAULTS.collectedBy,
          note: saved?.note ?? TEST_REPORT_DEFAULTS.note,
          showMethod: saved?.showMethod ?? true,
          standardIds: Array.isArray(saved?.standardIds) ? (saved!.standardIds as unknown[]).filter((x): x is string => typeof x === "string") : null,
        },
      },
    });
  } catch (error) {
    console.error("GET /api/manager/private-quotations/test-report failed:", (error as { code?: string })?.code, error);
    return fail(isSchemaMismatch(error) ? DB_HINT : "Failed to load the report data", 500);
  }
}

// POST { id, results: [{ name, result, method }], showMethod, standardIds: [..], subtitle, source, collectedOn, collectedBy, note }
// Saves what was typed, takes the report number (only the FIRST time for a bill; later the same number is kept)
// and returns the Test Report PDF.
export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request", 400);
  }
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return fail("Bill id is missing", 400);

  try {
    const q = await prisma.privateQuotation.findUnique({ where: { id }, include: { testReport: true } });
    if (!q) return fail("Bill not found", 404);
    if (q.status !== "COMPLETE") return fail("The report can be made only after the bill is Complete", 409);

    const { parameters, standards } = await loadBillParameters(q);
    if (parameters.length === 0) return fail("This bill has no saved tests, so a report cannot be made for it.", 409);

    // results: every parameter of the bill needs a result (the method is optional text)
    const sent = readSaved(body.results);
    const rows: TestReportRow[] = [];
    for (const p of parameters) {
      const s = sent.find((r) => r.name.toLowerCase() === p.name.toLowerCase());
      if (!s || !s.result) return fail(`Enter the result of ${p.name}`, 400);
      rows.push({ name: p.name, unit: p.unit, result: s.result, method: s.method, limits: p.limits });
    }

    const showMethod = body.showMethod !== false;
    const idsSent = Array.isArray(body.standardIds) ? (body.standardIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const shown = standards.filter((s) => idsSent.includes(s.id)).map((s) => ({ id: s.id, name: s.name })); // keeps the column order of the price list

    const subtitle = text(body.subtitle, TEXT_FIELD_MAX) || defaultSubtitle(q.category);
    const source = text(body.source, TEXT_FIELD_MAX) || TEST_REPORT_DEFAULTS.source;
    const collectedOn = text(body.collectedOn, 60) || slashDate(q.billDate ?? q.createdAt.toISOString().slice(0, 10));
    const collectedBy = text(body.collectedBy, TEXT_FIELD_MAX * 2) || TEST_REPORT_DEFAULTS.collectedBy;
    const note = text(body.note, TEXT_FIELD_MAX * 2);

    const issuedAt = new Date();
    const year = currentReportYear(issuedAt);
    const data = {
      results: rows.map((r) => ({ name: r.name, result: r.result, method: r.method })) as Prisma.InputJsonValue,
      subtitle,
      source,
      collectedOn,
      collectedBy,
      note,
      showMethod,
      standardIds: shown.map((s) => s.id) as Prisma.InputJsonValue,
      issuedAt,
      generatedBy: user.name,
    };

    // A bill keeps ONE report number. The number is taken only the first time; two people pressing at the same moment retry.
    let reportNo = "";
    for (let attempt = 0; attempt < 4 && !reportNo; attempt++) {
      try {
        reportNo = await prisma.$transaction(async (tx) => {
          const existing = await tx.privateTestReport.findUnique({ where: { quotationId: id }, select: { id: true, reportNo: true } });
          if (existing) {
            await tx.privateTestReport.update({ where: { id: existing.id }, data });
            return existing.reportNo;
          }
          const counter = await tx.testReportCounter.upsert({ where: { year }, create: { year, lastNo: 1 }, update: { lastNo: { increment: 1 } } });
          const no = formatTestReportNo(year, counter.lastNo);
          await tx.privateTestReport.create({ data: { ...data, quotationId: id, reportNo: no, year, seq: counter.lastNo } });
          return no;
        });
      } catch (e) {
        if ((e as { code?: string })?.code === "P2002" && attempt < 3) continue;
        throw e;
      }
    }

    const pdf = buildPrivateTestReportPdf({
      reportNo,
      issuedAt,
      customerName: q.customerName,
      customerAddress: q.customerAddress ?? "",
      subtitle,
      source,
      collectedOn,
      collectedBy,
      note,
      showMethod,
      standards: shown,
      rows,
    });

    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Test-Report-${reportNo.replace(/\//g, "-")}.pdf"`,
        "X-Report-No": reportNo,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("POST /api/manager/private-quotations/test-report failed:", (error as { code?: string })?.code, error);
    return fail(isSchemaMismatch(error) ? DB_HINT : "Failed to generate the report", 500);
  }
}