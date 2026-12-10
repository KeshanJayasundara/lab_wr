"use client";

/**
 * Private Sample Report (Manager > Private Samples > Report)
 *
 * Only bills that were STARTED in "Bill Status" (status Pending or Complete) are in the report.
 *
 * The manager picks a period (this month, last month ... or any From / To dates) and sees the private-sample bills of
 * that period in the report format:
 *   Bill number | Bill date | Customer name | Address | Contact No | Receipt number | Samples |
 *   Checked parameters | Test cost | Total cost
 *   Receipt number = typed in "Bill Status" when the bill was started
 *   Test cost  = the prices of the selected tests only (without transport, SSCL and VAT)
 *   Total cost = everything together
 * The report is downloaded as the "Private sample Report" PDF (same header / footer as the Gali and Tank reports).
 */

import React, { useEffect, useState } from "react";
import { X, FileText, Loader2, FileDown, AlertCircle, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BillReport } from "@/lib/quotationReport";

/* ───────────────────────── helpers ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const fmtDate = (s: string) => parseYmd(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const plain = (n: number) => n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type PresetKey = "this-month" | "last-month" | "last-3-months" | "this-year";
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "last-3-months", label: "Last 3 months" },
  { key: "this-year", label: "This year" },
];
const presetRange = (key: PresetKey): { from: string; to: string } => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (key === "this-month") return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
  if (key === "last-month") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (key === "last-3-months") return { from: ymd(new Date(y, m - 2, 1)), to: ymd(new Date(y, m + 1, 0)) };
  return { from: ymd(new Date(y, 0, 1)), to: ymd(new Date(y, 11, 31)) };
};

const inputCls =
  "h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/60";

/* ───────────────────────── component ───────────────────────── */

export default function BillReportModal({ onClose }: { onClose: () => void }) {
  const [range, setRange] = useState(() => presetRange("this-month"));
  const [data, setData] = useState<BillReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const rangeProblem = !range.from || !range.to ? "Choose the From and To dates" : range.from > range.to ? "The From date must not be after the To date" : "";
  const activePreset = PRESETS.find((p) => {
    const r = presetRange(p.key);
    return r.from === range.from && r.to === range.to;
  })?.key;

  useEffect(() => {
    if (rangeProblem) return;
    let alive = true;
    setLoading(true);
    setError("");
    setPdfError("");
    fetch(`/api/manager/private-quotations/report?from=${range.from}&to=${range.to}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to build the report");
        if (alive) setData(json.data as BillReport);
      })
      .catch((e) => {
        if (alive) {
          setData(null);
          setError(e instanceof Error ? e.message : "Failed to build the report");
        }
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range.from, range.to, rangeProblem]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const bills = data?.bills ?? [];
  const sumTests = bills.reduce((a, b) => a + (b.testCost ?? 0), 0);
  const missingTests = bills.filter((b) => b.testCost === null).length;
  const sumTotal = bills.reduce((a, b) => a + b.total, 0);
  const empty = !!data && bills.length === 0;

  /* ── "Private sample Report" PDF (built on the server, same header / footer as the Gali and Tank reports) ── */
  const downloadPdf = async () => {
    if (!data || pdfBusy) return;
    setPdfBusy(true);
    setPdfError("");
    try {
      const res = await fetch(`/api/manager/private-quotations/report/pdf?from=${data.from}&to=${data.to}`, { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `Server error (${res.status})`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `Private-Sample-Report_${data.from}_to_${data.to}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "Failed to download the report");
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white shadow-2xl rounded-3xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Private sample report">
        {/* header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
              <FileText size={20} className="text-blue-600" /> Private sample Report
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Choose a period to see its private-sample bills, then download the report.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" title="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* period */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setRange(presetRange(p.key))}
                  className={`h-9 px-4 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                    activePreset === p.key ? "bg-blue-600 border-blue-600 text-white shadow-sm" : "bg-white border-slate-200 text-slate-600 hover:border-blue-300"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-[11px] font-bold text-slate-600">
                From
                <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className={`${inputCls} block mt-1`} />
              </label>
              <label className="text-[11px] font-bold text-slate-600">
                To
                <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className={`${inputCls} block mt-1`} />
              </label>
              {!activePreset && !rangeProblem && <span className="text-[11px] font-semibold text-blue-700 pb-3">Custom period</span>}
            </div>
            {rangeProblem && (
              <p className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
                <AlertCircle size={14} /> {rangeProblem}
              </p>
            )}
          </div>

          {/* states */}
          {loading && (
            <div className="py-16 flex flex-col items-center gap-2 text-slate-400">
              <Loader2 className="animate-spin" size={26} />
              <span className="text-xs font-semibold">Building the report...</span>
            </div>
          )}
          {!loading && error && !rangeProblem && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle size={16} /> {error}
            </div>
          )}
          {!loading && !error && empty && (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50/60 py-14 px-6 text-center">
              <span className="inline-flex p-3 rounded-2xl bg-white shadow-sm text-slate-400 mb-3">
                <Receipt size={26} />
              </span>
              <p className="text-sm font-bold text-slate-700">No started bills in this period</p>
              <p className="text-xs text-slate-500 mt-1">A bill appears here only after it is started in Bill Status (with its receipt number). Try another period.</p>
            </div>
          )}

          {/* the report */}
          {!loading && !error && data && !empty && !rangeProblem && (
            <div className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[1150px]">
                  <thead>
                    <tr className="bg-slate-100 text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      <th className="px-3 py-2.5">Bill number</th>
                      <th className="px-3 py-2.5">Bill date</th>
                      <th className="px-3 py-2.5">Customer name</th>
                      <th className="px-3 py-2.5">Address</th>
                      <th className="px-3 py-2.5">Contact No</th>
                      <th className="px-3 py-2.5">Receipt number</th>
                      <th className="px-3 py-2.5 text-center">Samples</th>
                      <th className="px-3 py-2.5">Checked parameters</th>
                      <th className="px-3 py-2.5 text-right">Test cost (Rs.)</th>
                      <th className="px-3 py-2.5 text-right">Total cost (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bills.map((b) => (
                      <tr key={b.id} className="align-top">
                        <td className="px-3 py-2.5 font-bold text-slate-900 tabular-nums whitespace-nowrap">{b.refNo}</td>
                        <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{fmtDate(b.billDate)}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{b.customerName}</td>
                        <td className="px-3 py-2.5 text-slate-700 max-w-[16rem]">{b.customerAddress || <span className="text-slate-300">-</span>}</td>
                        <td className="px-3 py-2.5 text-slate-700 tabular-nums whitespace-nowrap">{b.customerPhone || <span className="text-slate-300">-</span>}</td>
                        <td className="px-3 py-2.5 text-slate-700 tabular-nums">{b.receiptNo || <span className="text-slate-300">-</span>}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums text-slate-800">{b.samples}</td>
                        <td className="px-3 py-2.5 text-slate-700 max-w-[20rem]">{b.parameters.length ? b.parameters.join(", ") : <span className="text-slate-300">-</span>}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{b.testCost === null ? <span className="text-slate-300">-</span> : plain(b.testCost)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900">{plain(b.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-50 font-bold text-slate-900">
                      <td colSpan={8} className="px-3 py-3 text-right">
                        Total ({bills.length} bill{bills.length === 1 ? "" : "s"})
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{plain(sumTests)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{plain(sumTotal)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="px-3 py-2 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50/60">
                Test cost = the prices of the selected tests only (without transport, SSCL and VAT). Total cost = tests + transport + SSCL + VAT.
                {missingTests > 0 && ` "-" = ${missingTests} older bill${missingTests === 1 ? " was" : "s were"} made before the tests were saved with the bill.`}
                {data.truncated && " Only the first bills of this long period are shown. Choose a shorter period."}
              </p>
            </div>
          )}
        </div>

        {/* footer */}
        <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 flex-shrink-0 bg-white">
          <p className={`text-[11px] ${pdfError ? "font-semibold text-red-600" : "text-slate-500"}`}>
            {pdfError || (data && !empty ? `${fmtDate(data.from)} to ${fmtDate(data.to)}` : "Pick a period to see the report")}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              onClick={downloadPdf}
              disabled={!data || empty || loading || pdfBusy}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-full h-10 px-5 font-semibold cursor-pointer flex items-center gap-2 disabled:opacity-50"
            >
              {pdfBusy ? <Loader2 size={16} className="animate-spin" /> : <FileDown size={16} />} Private sample Report (PDF)
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}