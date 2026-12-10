"use client";

/**
 * Bill Status (Manager > Private Samples)
 *
 * Every bill that is created gets a status:
 *   Processing  the bill was issued
 *   Pending     the manager typed the receipt number and pressed "Start" (the tests of the bill have started)
 *   Complete    the manager marked the tests as finished
 *
 * The manager types the bill number (e.g. 2027/NW/WR/001, or just 001), sees the bill and its status,
 * and moves it to the next step. All bills are listed below with a filter per status.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, Search, Loader2, ClipboardList, Check, Play, CheckCircle2, Undo2, AlertCircle, Phone, CalendarDays, Receipt, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QUOTATION_STATUSES, STATUS_LABEL, RECEIPT_NO_MAX, RECEIPT_NO_PATTERN, type QuotationRecord, type QuotationStatus } from "@/lib/quotationStatus";

type Filter = "ALL" | QuotationStatus;
type Counts = Record<QuotationStatus, number>;

const BADGE: Record<QuotationStatus, string> = {
  PROCESSING: "bg-blue-50 text-blue-700 border-blue-200",
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  COMPLETE: "bg-emerald-50 text-emerald-700 border-emerald-200",
};
const DOT: Record<QuotationStatus, string> = {
  PROCESSING: "bg-blue-600",
  PENDING: "bg-amber-500",
  COMPLETE: "bg-emerald-500",
};

const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const money = (n: number) => `Rs. ${n.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const field =
  "w-full h-11 px-4 rounded-2xl border border-slate-200 bg-white text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/60";

// Receipt number box: its own full style (does not depend on the shared `field` class), always white with dark text.
const receiptField =
  "block w-full h-12 px-4 rounded-2xl border-2 bg-white text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-4 disabled:opacity-60";

export default function BillStatusModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState(""); // what the manager typed
  const [appliedQ, setAppliedQ] = useState(""); // what the list is filtered with (set when Find is pressed)
  const [filter, setFilter] = useState<Filter>("ALL");
  const [list, setList] = useState<QuotationRecord[]>([]);
  const [counts, setCounts] = useState<Counts>({ PROCESSING: 0, PENDING: 0, COMPLETE: 0 });
  const [selected, setSelected] = useState<QuotationRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [receiptNo, setReceiptNo] = useState(""); // receipt number typed before "Start"
  const [notice, setNotice] = useState<{ type: "ok" | "error" | "info"; text: string } | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // Loads the list (+ the numbers on the tabs). Returns the rows so "Find" can open a single match straight away.
  const fetchList = useCallback(async (q: string, f: Filter): Promise<QuotationRecord[] | null> => {
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (f !== "ALL") params.set("status", f);
      const res = await fetch(`/api/manager/private-quotations?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to load the bills");
      setList(json.data as QuotationRecord[]);
      setCounts(json.counts as Counts);
      // keep the open bill up to date if it is in the list
      setSelected((cur) => (cur ? (json.data as QuotationRecord[]).find((r) => r.id === cur.id) ?? cur : cur));
      return json.data as QuotationRecord[];
    } catch (e) {
      setNotice({ type: "error", text: e instanceof Error ? e.message : "Failed to load the bills" });
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchList(appliedQ, filter).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [appliedQ, filter, fetchList]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const open = (q: QuotationRecord) => {
    setSelected(q);
    setReceiptNo("");
    setNotice(null);
    // on a phone the details are under the list: bring them into view
    if (typeof window !== "undefined" && window.innerWidth < 1024) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    setNotice(null);
    setFilter("ALL");
    setAppliedQ(q);
    if (!q) return;
    setLoading(true);
    const rows = await fetchList(q, "ALL");
    setLoading(false);
    if (rows === null) return;
    if (rows.length === 0) {
      setSelected(null);
      setNotice({ type: "error", text: `No bill found for "${q}". Check the bill number and try again.` });
    } else if (rows.length === 1) {
      open(rows[0]);
    } else {
      setNotice({ type: "info", text: `${rows.length} bills match. Pick one from the list.` });
    }
  };

  const clearSearch = () => {
    setQuery("");
    setAppliedQ("");
    setNotice(null);
  };

  const receiptClean = receiptNo.trim().replace(/\s+/g, " ");
  const receiptOk = receiptClean.length > 0 && receiptClean.length <= RECEIPT_NO_MAX && RECEIPT_NO_PATTERN.test(receiptClean);

  const act = async (action: "start" | "complete" | "undo") => {
    if (!selected) return;
    if (action === "start" && !receiptOk) {
      setNotice({ type: "error", text: "Enter a valid receipt number (letters, numbers and - / . _) to start this bill." });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/manager/private-quotations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "start" ? { id: selected.id, action, receiptNo: receiptClean } : { id: selected.id, action }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.data) throw new Error(json?.error || "Could not update the status");
      const updated = json.data as QuotationRecord;
      setSelected(updated);
      setReceiptNo("");
      setNotice({
        type: "ok",
        text:
          action === "start"
            ? `Bill ${updated.refNo} is now Pending (tests started). Receipt no: ${updated.receiptNo ?? ""}`
            : action === "complete"
            ? `Bill ${updated.refNo} is now Complete.`
            : `Bill ${updated.refNo} went back to ${STATUS_LABEL[updated.status]}.`,
      });
      await fetchList(appliedQ, filter);
    } catch (e) {
      setNotice({ type: "error", text: e instanceof Error ? e.message : "Could not update the status" });
      await fetchList(appliedQ, filter); // the bill may have been changed by someone else: show the real status
    } finally {
      setBusy(false);
    }
  };

  const total = counts.PROCESSING + counts.PENDING + counts.COMPLETE;
  const tabs: { key: Filter; label: string; n: number }[] = [
    { key: "ALL", label: "All", n: total },
    ...QUOTATION_STATUSES.map((s) => ({ key: s as Filter, label: STATUS_LABEL[s], n: counts[s] })),
  ];

  /* ── the status steps of the open bill ── */
  const steps = selected
    ? [
        { key: "PROCESSING" as const, title: "Processing", sub: "Bill issued", at: selected.createdAt, by: selected.createdBy },
        { key: "PENDING" as const, title: "Pending", sub: selected.receiptNo ? `Receipt ${selected.receiptNo}` : "Tests started", at: selected.startedAt, by: selected.startedBy },
        { key: "COMPLETE" as const, title: "Complete", sub: "Tests finished", at: selected.completedAt, by: selected.completedBy },
      ]
    : [];
  const idx = selected ? QUOTATION_STATUSES.indexOf(selected.status) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && onClose()}>
      <div
        className="bg-white shadow-2xl rounded-3xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Bill status"
      >
        {/* header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
              <ClipboardList size={20} className="text-blue-600" /> Bill Status
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Follow the tests of each private-sample bill: Processing, then Pending, then Complete.</p>
          </div>
          <button onClick={onClose} disabled={busy} className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" title="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="grid lg:grid-cols-5 gap-5">
            {/* ───── left: find + list ───── */}
            <div className="lg:col-span-2 space-y-3 min-w-0">
              <form onSubmit={find} className="space-y-2">
                <label className="text-xs font-semibold text-slate-700">Bill number</label>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="e.g. 2027/NW/WR/001"
                      className={`${field} pl-10`}
                      autoComplete="off"
                      autoFocus
                    />
                  </div>
                  <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-11 px-5 font-semibold cursor-pointer">
                    Find
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">
                  You can type the full number, or only the last part (001). A customer name also works.
                  {appliedQ && (
                    <button type="button" onClick={clearSearch} className="ml-2 font-semibold text-blue-600 hover:underline cursor-pointer">
                      Show all bills
                    </button>
                  )}
                </p>
              </form>

              {/* status tabs */}
              <div className="flex gap-1 p-1 rounded-2xl bg-slate-100 overflow-x-auto">
                {tabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setFilter(t.key)}
                    className={`flex-1 shrink-0 h-9 px-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      filter === t.key ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {t.label} <span className={`ml-0.5 ${filter === t.key ? "text-blue-500" : "text-slate-400"}`}>{t.n}</span>
                  </button>
                ))}
              </div>

              {/* bills */}
              <div className="rounded-2xl border border-slate-200 overflow-hidden">
                <div className="max-h-[22rem] overflow-y-auto divide-y divide-slate-100">
                  {loading ? (
                    <div className="py-10 flex justify-center text-slate-400">
                      <Loader2 className="animate-spin" size={22} />
                    </div>
                  ) : list.length === 0 ? (
                    <p className="py-10 px-4 text-center text-sm text-slate-500">
                      {appliedQ || filter !== "ALL" ? "No bills here." : "No bills yet. A bill appears here as soon as its PDF is created."}
                    </p>
                  ) : (
                    list.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => open(b)}
                        className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          selected?.id === b.id ? "bg-blue-50" : "hover:bg-slate-50"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-slate-900 tabular-nums">{b.refNo}</span>
                          <span className="block text-xs text-slate-500 truncate">
                            {b.customerName} · {fmtDate(b.createdAt)}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${BADGE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* ───── right: the open bill ───── */}
            <div ref={detailRef} className="lg:col-span-3 min-w-0 scroll-mt-2">
              {notice && (
                <div
                  className={`mb-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold flex items-start gap-2 ${
                    notice.type === "ok"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : notice.type === "info"
                      ? "bg-blue-50 border-blue-200 text-blue-800"
                      : "bg-red-50 border-red-200 text-red-700"
                  }`}
                >
                  {notice.type === "ok" ? <Check size={14} className="mt-0.5 shrink-0" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" />}
                  {notice.text}
                </div>
              )}

              {!selected ? (
                <div className="h-full min-h-[16rem] rounded-3xl border border-dashed border-slate-300 bg-slate-50/60 flex flex-col items-center justify-center text-center px-6 py-10">
                  <span className="p-3 rounded-2xl bg-white shadow-sm text-slate-400 mb-3">
                    <Receipt size={26} />
                  </span>
                  <p className="text-sm font-bold text-slate-700">No bill selected</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs">Type a bill number and press Find, or pick a bill from the list, to see its status and update it.</p>
                </div>
              ) : (
                <div className="rounded-3xl border border-slate-200 overflow-hidden">
                  {/* bill details */}
                  <div className="p-4 sm:p-5 bg-slate-50/70 border-b border-slate-200">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Bill number</p>
                        <p className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums break-all">{selected.refNo}</p>
                      </div>
                      <span className={`rounded-full border px-3 py-1 text-xs font-bold flex items-center gap-1.5 ${BADGE[selected.status]}`}>
                        <span className={`w-2 h-2 rounded-full ${DOT[selected.status]}`} />
                        {STATUS_LABEL[selected.status]}
                      </span>
                    </div>
                    <div className="mt-3 grid sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <p className="flex items-center gap-2 text-slate-700 min-w-0">
                        <User size={15} className="text-slate-400 shrink-0" />
                        <span className="truncate font-semibold">{selected.customerName}</span>
                      </p>
                      <p className="flex items-center gap-2 text-slate-700">
                        <Phone size={15} className="text-slate-400 shrink-0" />
                        {selected.customerPhone || <span className="text-slate-400">No phone</span>}
                      </p>
                      <p className="flex items-center gap-2 text-slate-700">
                        <CalendarDays size={15} className="text-slate-400 shrink-0" />
                        {selected.billDate ? fmtDate(selected.billDate + "T00:00:00") : fmtDate(selected.createdAt)}
                      </p>
                      <p className="flex items-center gap-2 text-slate-900 font-bold tabular-nums">
                        <Receipt size={15} className="text-slate-400 shrink-0" />
                        {money(selected.total)}
                      </p>
                      {selected.receiptNo && (
                        <p className="flex items-center gap-2 text-slate-700 sm:col-span-2">
                          <ClipboardList size={15} className="text-slate-400 shrink-0" />
                          <span className="text-slate-500">Receipt no:</span>
                          <span className="font-bold tabular-nums break-all">{selected.receiptNo}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* status steps */}
                  <div className="p-4 sm:p-5">
                    <ol className="grid grid-cols-3 gap-2">
                      {steps.map((st, i) => {
                        const done = i < idx || (i === idx && selected.status === "COMPLETE");
                        const current = i === idx && selected.status !== "COMPLETE";
                        return (
                          <li key={st.key} className="relative text-center">
                            {i > 0 && <span className={`absolute top-4 right-1/2 w-full h-0.5 -z-0 ${i <= idx ? "bg-emerald-400" : "bg-slate-200"}`} aria-hidden />}
                            <span
                              className={`relative z-10 mx-auto w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                                done
                                  ? "bg-emerald-500 text-white"
                                  : current
                                  ? `${DOT[st.key]} text-white ring-4 ${st.key === "PROCESSING" ? "ring-blue-100" : "ring-amber-100"}`
                                  : "bg-slate-200 text-slate-500"
                              }`}
                            >
                              {done ? <Check size={15} /> : i + 1}
                            </span>
                            <p className={`mt-2 text-xs font-bold ${done || current ? "text-slate-900" : "text-slate-400"}`}>{st.title}</p>
                            <p className="text-[11px] text-slate-500">{st.sub}</p>
                            {st.at && (
                              <p className="mt-0.5 text-[10px] text-slate-400 leading-snug">
                                {fmtDateTime(st.at)}
                                {st.by ? <><br />by {st.by}</> : null}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ol>

                    {/* the action for the current status */}
                    <div className="mt-5 rounded-2xl bg-slate-50 border border-slate-200 p-4">
                      {selected.status === "PROCESSING" && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!busy) act("start");
                          }}
                          className="space-y-3"
                        >
                          <div className="w-full">
                            <label htmlFor="receipt-no" className="block mb-1.5 text-sm font-bold text-slate-800">
                              Receipt number <span className="text-red-500">*</span>
                            </label>
                            <input
                              id="receipt-no"
                              type="text"
                              value={receiptNo}
                              onChange={(e) => setReceiptNo(e.target.value)}
                              maxLength={RECEIPT_NO_MAX}
                              placeholder="Enter the receipt number / code"
                              className={`${receiptField} ${
                                receiptNo.trim() && !receiptOk
                                  ? "border-red-400 focus:border-red-500 focus:ring-red-100"
                                  : "border-blue-300 focus:border-blue-500 focus:ring-blue-100"
                              }`}
                              autoComplete="off"
                              disabled={busy}
                            />
                            {receiptNo.trim() && !receiptOk && (
                              <p className="mt-1.5 text-[11px] font-semibold text-red-600">Use only letters, numbers and - / . _</p>
                            )}
                          </div>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <p className="text-xs text-slate-600 leading-relaxed">
                              Enter the receipt number, then press <b>Start</b> when the tests of this bill begin. The status changes to <b>Pending</b>.
                              A bill cannot be started without a receipt number.
                            </p>
                            <Button
                              type="submit"
                              disabled={busy || !receiptOk}
                              title={receiptOk ? "Start the tests" : "Enter the receipt number first"}
                              className="bg-blue-600 hover:bg-blue-700 text-white rounded-full h-11 px-6 font-semibold cursor-pointer flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {busy ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />} Start
                            </Button>
                          </div>
                        </form>
                      )}

                      {selected.status === "PENDING" && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <p className="text-xs text-slate-600 leading-relaxed">
                            The tests are in progress. Press <b>Complete</b> when all the tests of this bill are finished.
                          </p>
                          <Button
                            onClick={() => act("complete")}
                            disabled={busy}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-full h-11 px-6 font-semibold cursor-pointer flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
                          >
                            {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} Complete
                          </Button>
                        </div>
                      )}

                      {selected.status === "COMPLETE" && (
                        <p className="text-sm font-bold text-emerald-700 flex items-center gap-2">
                          <CheckCircle2 size={18} /> All the tests of this bill are complete.
                        </p>
                      )}

                      {selected.status !== "PROCESSING" && (
                        <div className="mt-3 pt-3 border-t border-slate-200">
                          <button
                            type="button"
                            onClick={() => act("undo")}
                            disabled={busy}
                            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Undo2 size={13} /> Clicked by mistake? Go back to {selected.status === "COMPLETE" ? "Pending" : "Processing"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}