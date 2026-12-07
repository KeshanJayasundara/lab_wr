"use client";

/**
 * Private Samples Report (Manager > Private Samples)
 *
 * The manager picks a period (this month, last month ... or any From / To dates) and sees what happened with the
 * private-sample bills in it: how many bills, how much was billed, how far the tests are (Processing / Pending /
 * Complete), a chart over time, the most requested tests, the best customers and the list of bills.
 * The report can be downloaded as a CSV file (opens in Excel) or printed / saved as a PDF.
 */

import React, { useEffect, useMemo, useState } from "react";
import { X, BarChart3, Loader2, Download, Printer, AlertCircle, Receipt, CheckCircle2, Clock, Users, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL, type QuotationStatus } from "@/lib/quotationStatus";
import type { BillReport } from "@/lib/quotationReport";

/* ───────────────────────── helpers ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const fmtDate = (s: string) => parseYmd(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const money = (n: number) => `Rs. ${n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

const STATUS_COLOR: Record<QuotationStatus, { bar: string; badge: string }> = {
  PROCESSING: { bar: "bg-blue-500", badge: "bg-blue-50 text-blue-700 border-blue-200" },
  PENDING: { bar: "bg-amber-400", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  COMPLETE: { bar: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

const inputCls =
  "h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/60";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

/* ───────────────────────── component ───────────────────────── */

export default function BillReportModal({ onClose }: { onClose: () => void }) {
  const [range, setRange] = useState(() => presetRange("this-month"));
  const [data, setData] = useState<BillReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const status = useMemo(() => {
    const get = (s: QuotationStatus) => data?.byStatus.find((x) => x.status === s) ?? { status: s, count: 0, total: 0 };
    return { PROCESSING: get("PROCESSING"), PENDING: get("PENDING"), COMPLETE: get("COMPLETE") };
  }, [data]);

  /* ── chart ── */
  const maxBar = data ? Math.max(1, ...data.periods.map((p) => p.total)) : 1;
  const barLabel = (key: string, i: number) => {
    if (!data) return "";
    if (data.unit === "month") {
      const [y, m] = key.split("-").map(Number);
      return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
    }
    const d = parseYmd(key);
    return i === 0 || d.getDate() === 1 ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : String(d.getDate());
  };
  const barTitle = (key: string, count: number, total: number) => {
    const when = data?.unit === "month" ? parseYmd(`${key}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : fmtDate(key);
    return `${when}: ${count} bill${count === 1 ? "" : "s"}, ${money(total)}`;
  };

  /* ── CSV (opens in Excel) ── */
  const downloadCsv = () => {
    if (!data) return;
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const head = ["Bill number", "Bill date", "Customer", "Category", "Samples", "Tests", "Tests (Rs.)", "Transport (Rs.)", "SSCL (Rs.)", "VAT (Rs.)", "Total (Rs.)", "Status"];
    const rows = data.bills.map((b) => [b.refNo, b.billDate, b.customerName, b.category ?? "", b.samples, b.tests, b.testsAmount.toFixed(2), b.transport.toFixed(2), b.sscl.toFixed(2), b.vat.toFixed(2), b.total.toFixed(2), STATUS_LABEL[b.status]]);
    const s = data.summary;
    rows.push(["TOTAL", "", `${s.bills} bills`, "", s.samples, "", s.tests.toFixed(2), s.transport.toFixed(2), s.sscl.toFixed(2), s.vat.toFixed(2), s.total.toFixed(2), ""]);
    const csv = "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `Private-Samples-Report_${data.from}_to_${data.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /* ── Print / save as PDF ── */
  const print = () => {
    if (!data) return;
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) return;
    const s = data.summary;
    const tr = (cells: (string | number)[], right: number[] = []) =>
      `<tr>${cells.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${esc(String(c))}</td>`).join("")}</tr>`;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Private Samples Report</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:24px;font-size:12px}
        h1{font-size:20px;margin:0 0 2px} h2{font-size:14px;margin:18px 0 6px;border-bottom:1px solid #cbd5e1;padding-bottom:3px}
        .sub{color:#475569;margin:0 0 12px}
        table{width:100%;border-collapse:collapse} th,td{padding:5px 6px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}
        th{background:#f1f5f9;font-size:11px} .r{text-align:right} .cards{display:flex;gap:10px;flex-wrap:wrap}
        .card{border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;min-width:120px} .card b{display:block;font-size:16px}
        .card span{color:#64748b;font-size:11px} tfoot td{font-weight:700;border-top:2px solid #0f172a}
        @media print{body{margin:10mm}}
      </style></head><body>
      <h1>Private Samples Report</h1>
      <p class="sub">NWSDB &middot; Water Reclamation &nbsp;|&nbsp; ${esc(fmtDate(data.from))} to ${esc(fmtDate(data.to))}</p>
      <div class="cards">
        <div class="card"><span>Bills</span><b>${s.bills}</b></div>
        <div class="card"><span>Total billed</span><b>${esc(money(s.total))}</b></div>
        <div class="card"><span>Completed</span><b>${status.COMPLETE.count}</b></div>
        <div class="card"><span>In progress</span><b>${status.PROCESSING.count + status.PENDING.count}</b></div>
        <div class="card"><span>Customers</span><b>${s.customers}</b></div>
      </div>
      <h2>Bill status</h2>
      <table><thead><tr><th>Status</th><th class="r">Bills</th><th class="r">Amount (Rs.)</th></tr></thead><tbody>
        ${(["PROCESSING", "PENDING", "COMPLETE"] as QuotationStatus[]).map((k) => tr([STATUS_LABEL[k], status[k].count, plain(status[k].total)], [1, 2])).join("")}
      </tbody></table>
      <h2>Where the total comes from</h2>
      <table><tbody>
        ${tr(["Tests", plain(s.tests)], [1])}${tr(["Transport", plain(s.transport)], [1])}${tr(["SSCL", plain(s.sscl)], [1])}${tr(["VAT", plain(s.vat)], [1])}
      </tbody><tfoot>${tr(["Total billed", plain(s.total)], [1])}</tfoot></table>
      ${
        data.topTests.length
          ? `<h2>Most requested tests</h2><table><thead><tr><th>Test</th><th class="r">Bills</th><th class="r">Samples</th><th class="r">Amount (Rs.)</th></tr></thead><tbody>${data.topTests
              .map((t) => tr([t.name, t.bills, t.samples, plain(t.amount)], [1, 2, 3]))
              .join("")}</tbody></table>`
          : ""
      }
      <h2>Bills (${data.bills.length})</h2>
      <table><thead><tr><th>Bill number</th><th>Date</th><th>Customer</th><th>Category</th><th class="r">Samples</th><th class="r">Total (Rs.)</th><th>Status</th></tr></thead><tbody>
        ${data.bills.map((b) => tr([b.refNo, fmtDate(b.billDate), b.customerName, b.category ?? "", b.samples, plain(b.total), STATUS_LABEL[b.status]], [4, 5])).join("")}
      </tbody></table>
      <script>window.onload=function(){window.focus();window.print();}</script>
      </body></html>`);
    w.document.close();
  };

  const s = data?.summary;
  const empty = !!data && data.summary.bills === 0;
  const total = Math.max(1, s?.bills ?? 1);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white shadow-2xl rounded-3xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Private samples report">
        {/* header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
              <BarChart3 size={20} className="text-blue-600" /> Private Samples Report
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Bills, money and test progress for the period you choose.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" title="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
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
              <p className="text-sm font-bold text-slate-700">No bills in this period</p>
              <p className="text-xs text-slate-500 mt-1">
                {fmtDate(range.from)} to {fmtDate(range.to)}. Try another period.
              </p>
            </div>
          )}

          {/* the report */}
          {!loading && !error && data && !empty && s && (
            <>
              {data.truncated && (
                <p className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-800">
                  There are more bills in this period than the report can show. Choose a shorter period for exact numbers.
                </p>
              )}

              {/* summary cards */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                {[
                  { icon: <Receipt size={16} />, label: "Bills issued", value: String(s.bills), sub: `${s.samples} sample${s.samples === 1 ? "" : "s"}`, tone: "text-blue-600 bg-blue-50" },
                  { icon: <TrendingUp size={16} />, label: "Total billed", value: money(s.total), sub: `Average ${money(s.average)}`, tone: "text-violet-600 bg-violet-50", wide: true },
                  { icon: <CheckCircle2 size={16} />, label: "Completed", value: String(status.COMPLETE.count), sub: money(status.COMPLETE.total), tone: "text-emerald-600 bg-emerald-50" },
                  { icon: <Clock size={16} />, label: "In progress", value: String(status.PROCESSING.count + status.PENDING.count), sub: `${status.PROCESSING.count} processing, ${status.PENDING.count} pending`, tone: "text-amber-600 bg-amber-50" },
                  { icon: <Users size={16} />, label: "Customers", value: String(s.customers), sub: "different customers", tone: "text-sky-600 bg-sky-50" },
                ].map((c) => (
                  <div key={c.label} className={`rounded-2xl border border-slate-200 p-3.5 ${c.wide ? "col-span-2 lg:col-span-1" : ""}`}>
                    <span className={`inline-flex p-1.5 rounded-lg ${c.tone}`}>{c.icon}</span>
                    <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">{c.label}</p>
                    <p className="text-lg font-extrabold text-slate-900 tabular-nums break-words leading-tight">{c.value}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{c.sub}</p>
                  </div>
                ))}
              </div>

              {/* status + where the money comes from */}
              <div className="grid lg:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-slate-200 p-4">
                  <p className="text-sm font-bold text-slate-900 mb-3">Test progress</p>
                  <div className="flex h-3 rounded-full overflow-hidden bg-slate-100">
                    {(["PROCESSING", "PENDING", "COMPLETE"] as QuotationStatus[]).map((k) => (
                      <div key={k} className={STATUS_COLOR[k].bar} style={{ width: `${(status[k].count / total) * 100}%` }} title={`${STATUS_LABEL[k]}: ${status[k].count}`} />
                    ))}
                  </div>
                  <ul className="mt-3 space-y-2">
                    {(["PROCESSING", "PENDING", "COMPLETE"] as QuotationStatus[]).map((k) => (
                      <li key={k} className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full ${STATUS_COLOR[k].bar}`} />
                          <span className="font-semibold text-slate-700">{STATUS_LABEL[k]}</span>
                          <span className="text-xs text-slate-400">{Math.round((status[k].count / total) * 100)}%</span>
                        </span>
                        <span className="text-right tabular-nums">
                          <b className="text-slate-900">{status[k].count}</b> <span className="text-xs text-slate-500">· {money(status[k].total)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-slate-200 p-4">
                  <p className="text-sm font-bold text-slate-900 mb-3">Where the total comes from</p>
                  <ul className="space-y-2.5">
                    {[
                      ["Tests", s.tests, "bg-blue-500"],
                      ["Transport", s.transport, "bg-teal-500"],
                      ["SSCL", s.sscl, "bg-amber-400"],
                      ["VAT", s.vat, "bg-violet-500"],
                    ].map(([label, value, color]) => (
                      <li key={label as string}>
                        <div className="flex justify-between text-sm">
                          <span className="font-semibold text-slate-700">{label as string}</span>
                          <span className="tabular-nums text-slate-900">{money(value as number)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                          <div className={`h-full rounded-full ${color as string}`} style={{ width: `${s.total ? ((value as number) / s.total) * 100 : 0}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 pt-3 border-t border-slate-200 flex justify-between text-sm font-extrabold text-slate-900">
                    <span>Total billed</span>
                    <span className="tabular-nums">{money(s.total)}</span>
                  </div>
                </div>
              </div>

              {/* chart */}
              <div className="rounded-2xl border border-slate-200 p-4">
                <p className="text-sm font-bold text-slate-900 mb-1">Billed {data.unit === "month" ? "per month" : "per day"}</p>
                <p className="text-[11px] text-slate-500 mb-3">Hover or tap a bar to see its bills and amount.</p>
                <div className="overflow-x-auto pb-1">
                  <div className="flex items-end gap-1 h-40" style={{ minWidth: `${data.periods.length * 22}px` }}>
                    {data.periods.map((p) => (
                      <div key={p.key} className="flex-1 min-w-[16px] h-full flex flex-col justify-end items-center gap-1" title={barTitle(p.key, p.count, p.total)}>
                        <div
                          className={`w-full rounded-t-md ${p.total > 0 ? "bg-blue-500 hover:bg-blue-600" : "bg-slate-100"} transition-colors`}
                          style={{ height: p.total > 0 ? `${Math.max(4, (p.total / maxBar) * 100)}%` : "3px" }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-1 mt-1" style={{ minWidth: `${data.periods.length * 22}px` }}>
                    {data.periods.map((p, i) => (
                      <span key={p.key} className="flex-1 min-w-[16px] text-center text-[9px] text-slate-400 leading-tight whitespace-nowrap overflow-hidden">
                        {data.periods.length <= 31 || i % 3 === 0 || data.unit === "month" ? barLabel(p.key, i) : ""}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* tests / customers / categories */}
              <div className="grid lg:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-slate-200 p-4">
                  <p className="text-sm font-bold text-slate-900 mb-2">Most requested tests</p>
                  {data.topTests.length === 0 ? (
                    <p className="text-xs text-slate-500">The test list is saved with bills made from now on, so older bills do not appear here.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {data.topTests.map((t, i) => (
                        <li key={t.name} className="py-2 flex items-center justify-between gap-3 text-sm">
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-500 flex items-center justify-center shrink-0">{i + 1}</span>
                            <span className="truncate font-semibold text-slate-800">{t.name}</span>
                          </span>
                          <span className="text-right text-xs text-slate-500 shrink-0 tabular-nums">
                            {t.bills} bill{t.bills === 1 ? "" : "s"} · {t.samples} sample{t.samples === 1 ? "" : "s"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm font-bold text-slate-900 mb-2">Top customers</p>
                    <ul className="divide-y divide-slate-100">
                      {data.topCustomers.map((c) => (
                        <li key={c.name} className="py-2 flex items-center justify-between gap-3 text-sm">
                          <span className="truncate font-semibold text-slate-800">{c.name}</span>
                          <span className="text-right text-xs text-slate-500 shrink-0 tabular-nums">
                            {c.bills} bill{c.bills === 1 ? "" : "s"} · <b className="text-slate-900">{money(c.total)}</b>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {data.byCategory.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 p-4">
                      <p className="text-sm font-bold text-slate-900 mb-2">By test category</p>
                      <ul className="divide-y divide-slate-100">
                        {data.byCategory.map((c) => (
                          <li key={c.name} className="py-2 flex items-center justify-between gap-3 text-sm">
                            <span className="truncate font-semibold text-slate-800">{c.name}</span>
                            <span className="text-right text-xs text-slate-500 shrink-0 tabular-nums">
                              {c.bills} bill{c.bills === 1 ? "" : "s"} · <b className="text-slate-900">{money(c.total)}</b>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              {/* the bills */}
              <div className="rounded-2xl border border-slate-200 overflow-hidden">
                <p className="text-sm font-bold text-slate-900 px-4 py-3 bg-slate-50 border-b border-slate-200">All bills in this period ({data.bills.length})</p>
                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-sm min-w-[680px]">
                    <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-wide text-slate-400">
                      <tr className="border-b border-slate-200">
                        <th className="text-left font-bold px-4 py-2">Bill number</th>
                        <th className="text-left font-bold px-3 py-2">Date</th>
                        <th className="text-left font-bold px-3 py-2">Customer</th>
                        <th className="text-right font-bold px-3 py-2">Samples</th>
                        <th className="text-right font-bold px-3 py-2">Total</th>
                        <th className="text-left font-bold px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.bills.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-bold text-slate-900 tabular-nums whitespace-nowrap">{b.refNo}</td>
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{fmtDate(b.billDate)}</td>
                          <td className="px-3 py-2.5 text-slate-800 max-w-[16rem] truncate">{b.customerName}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{b.samples}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">{money(b.total)}</td>
                          <td className="px-4 py-2.5">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${STATUS_COLOR[b.status].badge}`}>{STATUS_LABEL[b.status]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* footer */}
        <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 flex-shrink-0 bg-white">
          <p className="text-[11px] text-slate-500">
            {data && !empty ? `${fmtDate(data.from)} to ${fmtDate(data.to)}` : "Pick a period to see the report"}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              onClick={downloadCsv}
              disabled={!data || empty || loading}
              className="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-full h-10 px-5 font-semibold cursor-pointer flex items-center gap-2 disabled:opacity-50"
            >
              <Download size={16} /> Excel (CSV)
            </Button>
            <Button
              type="button"
              onClick={print}
              disabled={!data || empty || loading}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-full h-10 px-5 font-semibold cursor-pointer flex items-center gap-2 disabled:opacity-50"
            >
              <Printer size={16} /> Print / PDF
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}