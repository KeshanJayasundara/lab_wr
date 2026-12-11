"use client";

/**
 * Generate Report (Manager > Private Samples > Bill Status > a Complete bill)
 *
 * The customer's personal "Test Report" of one private-sample bill:
 *   1. the manager types the RESULT (and, if wanted, the TEST METHOD) of every test of the bill
 *   2. chooses which columns are printed: Test Method, and one Tolerance Limits column per standard
 *   3. checks the live preview (cover page + report page)
 *   4. presses Generate -> the PDF is downloaded
 *
 * The sample details (report title line, source of sample, collection date, collected by) are NOT typed here:
 * they are filled in automatically (the office defaults, the bill date, or what was saved with the first report of the bill).
 * The report number (2026/NW/KWR/P/001 ...) is taken the first time the PDF is generated; a bill keeps its number
 * when the report is generated again. The customer, address, units and limits come from the bill and the price list.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { X, Loader2, FileText, FileDown, AlertCircle, CheckCircle2, Eye, PencilLine, User, Hash, Wand2, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { METHOD_MAX, RESULT_MAX, coverDate, type TestReportParameter, type TestReportStandard } from "@/lib/testReportTypes";

type LoadedStandard = TestReportStandard & { used: boolean };
// Filled from the server (defaults or the last saved report). Only `note` can be edited here.
type FormState = { subtitle: string; source: string; collectedOn: string; collectedBy: string; note: string };

const field =
  "w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/60 disabled:opacity-60";
const label = "block mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500";

// The header pictures of the project's public folder (the same ones the PDF uses)
const LAB_LOGO = "/Code_Generated_Image.jpeg"; // laboratory logo, top left
const BOARD_LOGO = "/logo.png"; // board logo, top right

// ------------------------------------------------------------------ preview pieces (same layout as the PDF)
function PreviewHeader({ continuation }: { continuation: boolean }) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LAB_LOGO} alt="" className="h-9 w-auto" />
        <div className="text-center leading-tight">
          <p className="font-bold text-[11px]">{continuation ? "..... Continuation Sheet" : "LABORATORY - WATER RECLAMATION SECTION (NW)"}</p>
          <p className="font-bold text-[9.5px] mt-0.5">{continuation ? "LABORATORY - WATER RECLAMATION SECTION (NW)" : "National Water Supply & Drainage Board"}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={BOARD_LOGO} alt="" className="h-9 w-9 object-contain" />
      </div>
      <div className="mt-1.5 h-[2px] bg-[#2f5496]" />
    </div>
  );
}

export default function TestReportModal({ billId, refNo, onClose }: { billId: string; refNo: string; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [customer, setCustomer] = useState({ name: "", address: "" });
  const [reportNo, setReportNo] = useState("");
  const [reportNoTaken, setReportNoTaken] = useState(false);
  const [params, setParams] = useState<TestReportParameter[]>([]);
  const [standards, setStandards] = useState<LoadedStandard[]>([]);
  const [form, setForm] = useState<FormState>({ subtitle: "", source: "", collectedOn: "", collectedBy: "", note: "" });
  const [showMethod, setShowMethod] = useState(true);
  const [pickedStd, setPickedStd] = useState<string[]>([]);
  const [bulkMethod, setBulkMethod] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [view, setView] = useState<"form" | "preview">("form"); // small screens only
  const [page, setPage] = useState<"cover" | "report">("report");
  const resultRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`/api/manager/private-quotations/test-report?id=${encodeURIComponent(billId)}`, { cache: "no-store", credentials: "same-origin" });
        const json = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok || !json?.success) {
          setLoadError(json?.error || `Server error (${res.status})`);
          return;
        }
        const d = json.data;
        setCustomer({ name: d.customerName, address: d.customerAddress });
        setReportNo(d.reportNo);
        setReportNoTaken(!!d.reportNoTaken);
        setParams(d.parameters);
        setStandards(d.standards);
        setForm({ subtitle: d.form.subtitle, source: d.form.source, collectedOn: d.form.collectedOn, collectedBy: d.form.collectedBy, note: d.form.note });
        setShowMethod(d.form.showMethod);
        // first time: every standard that has limits for this bill is ticked; later: what was chosen last time
        const used = (d.standards as LoadedStandard[]).filter((s) => s.used).map((s) => s.id);
        setPickedStd(Array.isArray(d.form.standardIds) ? d.form.standardIds : used);
      } catch {
        if (live) setLoadError("Could not load the report data");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [billId]);

  const shownStd = useMemo(() => standards.filter((s) => pickedStd.includes(s.id)), [standards, pickedStd]);
  const usedStd = useMemo(() => standards.filter((s) => s.used), [standards]);
  const filled = params.filter((p) => p.result.trim()).length;
  const missing = params.length - filled;
  const ready = params.length > 0 && missing === 0;
  const percent = params.length ? Math.round((filled / params.length) * 100) : 0;
  const issueDate = coverDate(new Date());

  const setParam = (i: number, patch: Partial<TestReportParameter>) => {
    setDone("");
    setParams((list) => list.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  };
  const setNote = (note: string) => {
    setDone("");
    setForm((f) => ({ ...f, note }));
  };
  const toggleStd = (id: string) => {
    setDone("");
    setPickedStd((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  };
  // writes one test method into every test that has no method yet
  const applyBulkMethod = () => {
    const m = bulkMethod.trim().slice(0, METHOD_MAX);
    if (!m) return;
    setDone("");
    setParams((list) => list.map((p) => (p.method.trim() ? p : { ...p, method: m })));
    setBulkMethod("");
  };
  // Enter in a result box goes to the next one
  const nextResult = (i: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    resultRefs.current[i + 1]?.focus();
  };

  const generate = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const res = await fetch("/api/manager/private-quotations/test-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          id: billId,
          results: params.map((p) => ({ name: p.name, result: p.result, method: p.method })),
          showMethod,
          standardIds: pickedStd,
          ...form,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `Server error (${res.status})`);
      }
      const no = res.headers.get("X-Report-No") || reportNo;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Test-Report-${no.replace(/\//g, "-")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setReportNo(no);
      setReportNoTaken(true);
      setDone(`Report ${no} was generated and downloaded.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate the report");
    } finally {
      setBusy(false);
    }
  };

  const toBeSent = [customer.name, customer.address].filter(Boolean).join(", ");

  // ------------------------------------------------------------------ preview
  // faint "NWSDB" word across every page (same as the PDF)
  const watermark = (
    <div aria-hidden className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden">
      <span className="-rotate-45 whitespace-nowrap font-sans text-[76px] font-extrabold leading-none text-[#2f5496] opacity-[0.09]">NWSDB</span>
    </div>
  );

  const preview = (
    <div className="rounded-2xl bg-slate-100 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="inline-flex rounded-full bg-white border border-slate-200 p-0.5 text-xs font-semibold">
          {(["cover", "report"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setPage(k)}
              className={`px-3 py-1 rounded-full cursor-pointer ${page === k ? "bg-blue-600 text-white" : "text-slate-600 hover:text-slate-900"}`}
            >
              {k === "cover" ? "Cover page" : "Report page"}
            </button>
          ))}
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Live preview</span>
      </div>

      <div className="relative bg-white shadow-md mx-auto w-full max-w-[420px] aspect-[1/1.414] overflow-hidden font-serif text-slate-900 text-[10px] leading-snug">
        {watermark}
        <div className="relative h-full overflow-auto p-4">
          {page === "cover" ? (
            <div className="h-full flex flex-col">
              <PreviewHeader continuation={false} />
              <div className="text-[8px] leading-tight text-slate-700">
                <p>Ayurveda Junction, Colombo Road, Kurunegala.</p>
                <p>Telephone : 0372226403 &nbsp; Fax: 0372056529</p>
                <p>e-mail : stplabkuru@gmail.com</p>
              </div>
              <div className="mt-8 text-center">
                <p className="font-bold text-[14px] underline">TEST REPORT</p>
                <p className="mt-1 text-[10.5px]">{form.subtitle}</p>
              </div>
              <p className="mt-10 text-center text-[10.5px]">
                <b>Report No:</b> {reportNo}
              </p>
              <div className="mt-8 text-center">
                <p className="font-bold text-[10.5px]">Report Required by :</p>
                <p className="mt-1.5 text-[10.5px]">{customer.name}</p>
                {customer.address && <p className="text-[10.5px] px-6">{customer.address}</p>}
              </div>
              <div className="mt-10 text-center text-[10.5px]">
                <p className="font-bold">Issued by:</p>
                <p className="mt-1.5">Laboratory</p>
                <p>Water Reclamation Section (NW)</p>
              </div>
              <p className="mt-8 text-center font-bold text-[11px]">{issueDate}</p>
              <p className="mt-auto text-center font-bold italic text-[8.5px]">&ldquo;Water - Every Drop is Precious&rdquo;</p>
            </div>
          ) : (
            <div>
              <PreviewHeader continuation />
              <p className="text-center font-bold text-[12px] underline mb-2">TEST REPORT</p>
              <table className="w-full text-[9px] mb-2">
                <tbody>
                  {[
                    ["Client / Organization", customer.name],
                    ["Laboratory Sample No", reportNo],
                    ["Source of sample", form.source],
                    ["Date & Time of Collection", form.collectedOn],
                    ["Sample collected by", form.collectedBy],
                    ["Report to be sent", toBeSent],
                  ].map(([k, v], i) => (
                    <tr key={k} className="align-top">
                      <td className="pr-1 w-3">{i + 1}.</td>
                      <td className="pr-1 whitespace-nowrap">{k}</td>
                      <td className="pr-1">:</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="font-bold text-[9.5px] mb-1">Test Results:</p>
              <table className="w-full border-collapse text-[8.5px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th rowSpan={shownStd.length ? 2 : 1} className="border border-slate-500 px-1 py-1">Parameter</th>
                    <th rowSpan={shownStd.length ? 2 : 1} className="border border-slate-500 px-1">Units</th>
                    <th rowSpan={shownStd.length ? 2 : 1} className="border border-slate-500 px-1">Results</th>
                    {showMethod && (
                      <th rowSpan={shownStd.length ? 2 : 1} className="border border-slate-500 px-1">Test Method</th>
                    )}
                    {shownStd.length > 0 && (
                      <th colSpan={shownStd.length} className="border border-slate-500 px-1">Tolerance Limits**</th>
                    )}
                  </tr>
                  {shownStd.length > 0 && (
                    <tr className="bg-slate-100">
                      {shownStd.map((s) => (
                        <th key={s.id} className="border border-slate-500 px-1 py-0.5 text-[7.5px]">{s.name}</th>
                      ))}
                    </tr>
                  )}
                </thead>
                <tbody>
                  {params.map((p) => (
                    <tr key={p.name} className="text-center">
                      <td className="border border-slate-500 px-1 py-1 text-left">{p.name}</td>
                      <td className="border border-slate-500 px-1">{p.unit}</td>
                      <td className="border border-slate-500 px-1 font-bold">{p.result || <span className="text-slate-300">-</span>}</td>
                      {showMethod && <td className="border border-slate-500 px-1">{p.method}</td>}
                      {shownStd.map((s) => (
                        <td key={s.id} className="border border-slate-500 px-1">{p.limits[s.id] ?? ""}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {shownStd.length > 0 && form.note && <p className="mt-1.5 text-[7.5px]">** {form.note}</p>}
              {params.some((p) => /mg\/l/i.test(p.unit)) && (
                <p className="mt-1 text-[8.5px]">
                  Note: <i>mg/l - Milligrams per liter</i>
                </p>
              )}
              <p className="mt-1 text-[8px] text-slate-700">
                This report is issued for the information of the client. It shall not be published in total or in part without the written authority of the General Manager, National Water Supply &amp; Drainage Board. This report is limited specifically to this specimen.
              </p>
              <div className="mt-8 flex justify-between text-[9px] font-bold">
                <span className="border-t border-slate-800 pt-1 w-28">Authorized Signature</span>
                <span className="border-t border-slate-800 pt-1 w-20">Date</span>
              </div>
            </div>
          )}
        </div>
      </div>
      <p className="mt-2 text-[10px] text-slate-500 text-center">
        {reportNoTaken ? "This bill already has its report number." : "The report number is fixed when you press Generate."} The date on the cover page is the day the PDF is generated.
      </p>
    </div>
  );

  // ------------------------------------------------------------------ form
  const formPanel = (
    <div className="space-y-5">
      {/* who the report is for */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex items-start gap-2.5">
          <span className="mt-0.5 p-1.5 rounded-lg bg-white border border-slate-200 text-slate-400">
            <User size={14} />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Report for</p>
            <p className="text-sm font-bold text-slate-900 break-words">{customer.name}</p>
            {customer.address && <p className="text-xs text-slate-500 break-words">{customer.address}</p>}
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 p-1.5 rounded-lg bg-white border border-slate-200 text-slate-400">
            <Hash size={14} />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Report No</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{reportNo}</p>
          </div>
        </div>
      </div>

      {/* 1. results */}
      <section>
        <div className="flex items-end justify-between gap-3 mb-2">
          <div>
            <h4 className="text-sm font-bold text-slate-800">1. Results of the tests</h4>
            <p className="text-[11px] text-slate-500 mt-0.5">Type the result of every test. Press Enter to move to the next one. Units and limits come from the price list.</p>
          </div>
          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${ready ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-50 text-slate-600 border-slate-200"}`}>
            {filled} / {params.length}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className={`h-full rounded-full transition-all ${ready ? "bg-emerald-500" : "bg-blue-500"}`} style={{ width: `${percent}%` }} />
        </div>

        {showMethod && params.length > 1 && (
          <div className="mb-3 rounded-2xl border border-dashed border-slate-300 bg-white p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 shrink-0">
              <Wand2 size={14} className="text-blue-500" /> Same test method for the empty rows
            </p>
            <input
              className={field}
              value={bulkMethod}
              maxLength={METHOD_MAX}
              onChange={(e) => setBulkMethod(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyBulkMethod();
                }
              }}
              placeholder="e.g. APHA 2540D"
              aria-label="Test method for every empty row"
            />
            <Button type="button" variant="outline" onClick={applyBulkMethod} disabled={!bulkMethod.trim()} className="rounded-xl h-10 px-4 text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50">
              Apply
            </Button>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 overflow-hidden">
          <div className={`hidden sm:grid ${showMethod ? "grid-cols-[2rem_1.4fr_0.9fr_1.1fr]" : "grid-cols-[2rem_1.4fr_0.9fr]"} gap-2 px-3 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500`}>
            <span>#</span>
            <span>Test</span>
            <span>Result *</span>
            {showMethod && <span>Test method</span>}
          </div>
          {params.map((p, i) => {
            const ok = !!p.result.trim();
            return (
              <div
                key={p.name}
                className={`grid grid-cols-1 ${showMethod ? "sm:grid-cols-[2rem_1.4fr_0.9fr_1.1fr]" : "sm:grid-cols-[2rem_1.4fr_0.9fr]"} gap-x-2 gap-y-1.5 px-3 py-2.5 border-t border-slate-100 items-center ${ok ? "" : "bg-amber-50/30"}`}
              >
                <span className={`hidden sm:flex w-6 h-6 rounded-full items-center justify-center text-[10px] font-bold ${ok ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"}`}>
                  {ok ? <CheckCircle2 size={13} /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-800 break-words">{p.name}</span>
                  <span className="block text-[11px] text-slate-500">{p.unit ? `Unit: ${p.unit}` : "No unit"}</span>
                </span>
                <input
                  ref={(el) => {
                    resultRefs.current[i] = el;
                  }}
                  className={field}
                  value={p.result}
                  maxLength={RESULT_MAX}
                  onChange={(e) => setParam(i, { result: e.target.value })}
                  onKeyDown={nextResult(i)}
                  placeholder="Result"
                  aria-label={`Result of ${p.name}`}
                  inputMode="text"
                  autoComplete="off"
                />
                {showMethod && (
                  <input
                    className={field}
                    value={p.method}
                    maxLength={METHOD_MAX}
                    onChange={(e) => setParam(i, { method: e.target.value })}
                    placeholder="Test method (optional)"
                    aria-label={`Test method of ${p.name}`}
                    autoComplete="off"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. columns */}
      <section>
        <h4 className="text-sm font-bold text-slate-800 mb-2">2. Columns in the report</h4>
        <div className="rounded-2xl border border-slate-200 p-3.5 space-y-3.5">
          <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={showMethod} onChange={(e) => { setDone(""); setShowMethod(e.target.checked); }} />
            Test Method
          </label>
          <div>
            <p className="text-sm font-semibold text-slate-800">Tolerance Limits</p>
            {usedStd.length === 0 ? (
              <p className="mt-1 flex items-start gap-1.5 text-[11px] text-slate-500">
                <Info size={13} className="mt-0.5 shrink-0" /> No limits are saved for the tests of this bill in Test Pricing, so there is no Tolerance Limits column.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {usedStd.map((s) => {
                  const on = pickedStd.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                        on ? "bg-blue-50 border-blue-300 text-blue-800" : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <input type="checkbox" className="w-3.5 h-3.5 accent-blue-600" checked={on} onChange={() => toggleStd(s.id)} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          {shownStd.length > 0 && (
            <div>
              <label className={label}>Line under the table (about the limits)</label>
              <input className={field} value={form.note} maxLength={400} onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
        </div>
      </section>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-sm" onClick={() => !busy && onClose()}>
      <div className="bg-white shadow-2xl rounded-3xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Generate report">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
              <FileText size={20} className="text-blue-600" /> Generate Report
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 break-words">
              Bill {refNo}
              {reportNo ? <> &middot; Report No {reportNo}</> : null}
            </p>
          </div>
          <button type="button" onClick={() => !busy && onClose()} aria-label="Close" className="p-2 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer flex-shrink-0">
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 size={18} className="animate-spin" /> Loading...
          </div>
        ) : loadError ? (
          <div className="p-6">
            <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm border bg-red-50 text-red-700 border-red-200">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              <span>{loadError}</span>
            </div>
          </div>
        ) : (
          <>
            {/* small screens: switch between the form and the preview */}
            <div className="lg:hidden px-5 pt-3 flex-shrink-0">
              <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-xs font-semibold">
                <button type="button" onClick={() => setView("form")} className={`px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 cursor-pointer ${view === "form" ? "bg-white shadow text-slate-900" : "text-slate-500"}`}>
                  <PencilLine size={13} /> Enter results
                </button>
                <button type="button" onClick={() => setView("preview")} className={`px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 cursor-pointer ${view === "preview" ? "bg-white shadow text-slate-900" : "text-slate-500"}`}>
                  <Eye size={13} /> Preview
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <div className="grid lg:grid-cols-[1.15fr_1fr] gap-5">
                <div className={view === "form" ? "" : "hidden lg:block"}>{formPanel}</div>
                <div className={view === "preview" ? "" : "hidden lg:block"}>
                  <div className="lg:sticky lg:top-0">{preview}</div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-shrink-0">
              <div className="min-w-0 text-sm">
                {error ? (
                  <p className="flex items-start gap-2 text-red-700 font-semibold">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
                  </p>
                ) : done ? (
                  <p className="flex items-start gap-2 text-emerald-700 font-semibold">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {done}
                  </p>
                ) : !ready ? (
                  <p className="text-slate-500 text-xs">
                    {missing} result{missing === 1 ? "" : "s"} still missing. Enter the result of every test to generate the report.
                  </p>
                ) : (
                  <p className="text-slate-500 text-xs">All results entered. Check the preview, then generate.</p>
                )}
              </div>
              <div className="flex gap-2 justify-end shrink-0">
                <Button type="button" variant="outline" onClick={() => !busy && onClose()} className="rounded-full h-11 px-5 font-semibold cursor-pointer">
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={generate}
                  disabled={!ready || busy}
                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-full h-11 px-6 font-semibold cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />} Generate PDF
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}