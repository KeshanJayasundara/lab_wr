"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X, RefreshCw, Receipt, FlaskConical, CheckCircle2, Loader2, AlertCircle, Phone, Mail, ArrowRight, Clock } from "lucide-react";
import { QUOTATION } from "@/lib/quotationConfig";

type Status = "PROCESSING" | "PENDING" | "COMPLETE";
type Tracked = {
  refNo: string;
  status: Status;
  billDate: string | null;
  issuedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

const POLL_MS = 20_000; // how often an open result refreshes by itself

const dateOf = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", day: "2-digit", month: "short", year: "numeric" }).format(new Date(iso)) : null;
const timeOf = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Colombo", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)) : null;

// The 3 steps the customer sees (the manager's PROCESSING / PENDING / COMPLETE, in customer language)
const STEPS = [
  { key: "PROCESSING", icon: Receipt, title: "Quotation issued", doneTitle: "Quotation issued" },
  { key: "PENDING", icon: FlaskConical, title: "Testing in progress", doneTitle: "Testing completed" },
  { key: "COMPLETE", icon: CheckCircle2, title: "Report ready", doneTitle: "Report ready" },
] as const;
const ORDER: Status[] = ["PROCESSING", "PENDING", "COMPLETE"];

// The message box under the timeline
const NOTE: Record<Status, { tone: string; icon: typeof Receipt; title: string; text: string }> = {
  PROCESSING: {
    tone: "bg-slate-50 border-slate-200 text-slate-800",
    icon: Clock,
    title: "Your quotation has been issued",
    text: "Please make the payment to the National Water Supply and Drainage Board and submit the receipt, so that we can start your tests.",
  },
  PENDING: {
    tone: "bg-blue-50/70 border-blue-100 text-slate-800",
    icon: FlaskConical,
    title: "Your samples are being tested",
    text: "Our laboratory team is analysing your samples. This page updates automatically, so you can keep it open.",
  },
  COMPLETE: {
    tone: "bg-blue-50/70 border-blue-100 text-slate-800",
    icon: CheckCircle2,
    title: "Your report is ready",
    text: "Please contact the Water Reclamation Section to collect your report.",
  },
};

function stepTime(t: Tracked, key: Status) {
  return key === "PROCESSING" ? t.issuedAt : key === "PENDING" ? t.startedAt : t.completedAt;
}

function ResultView({ result, checkedAt, loading, onRefresh, onReset }: { result: Tracked; checkedAt: Date | null; loading: boolean; onRefresh: () => void; onReset: () => void }) {
  const currentIdx = ORDER.indexOf(result.status);
  const note = NOTE[result.status];
  const NoteIcon = note.icon;
  const finished = result.status === "COMPLETE";
  const progress = currentIdx <= 0 ? 0 : currentIdx >= 2 ? 100 : 50; // % of the line that is filled
  const phone = QUOTATION.telephone.split(" / ")[0];
  return (
    <div>
      {/* Reference + status */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl bg-white/80 border border-slate-200/70 px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Reference number</p>
          <p className="text-lg font-extrabold text-slate-900 tracking-wide whitespace-nowrap">{result.refNo}</p>
        </div>
        <span
          className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold ${
            finished ? "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200" : result.status === "PENDING" ? "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200" : "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200"
          }`}
        >
          {finished ? "Ready" : result.status === "PENDING" ? "In progress" : "Awaiting payment"}
        </span>
      </div>

      {/* Timeline */}
      <div className="relative mt-8 mb-2">
        {/* grey line + coloured progress (runs from the 1st circle centre to the 3rd) */}
        <div aria-hidden className="absolute top-[22px] left-[16.667%] right-[16.667%] h-1 rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-blue-500 transition-all duration-700" style={{ width: `${progress}%` }} />
        </div>
        <ol className="relative grid grid-cols-3">
          {STEPS.map((st, i) => {
            const state = i < currentIdx || (i === currentIdx && finished) ? "done" : i === currentIdx ? "current" : "upcoming";
            const Icon = st.icon;
            const at = stepTime(result, st.key);
            return (
              <li key={st.key} className="flex flex-col items-center text-center px-1" aria-current={state === "current" ? "step" : undefined}>
                <span
                  className={`relative flex h-11 w-11 items-center justify-center rounded-full ring-4 ring-white transition-colors ${
                    state === "done" ? "bg-blue-500 text-white" : state === "current" ? "bg-white text-blue-600 border-2 border-blue-500 shadow-md shadow-blue-500/20" : "bg-slate-100 text-slate-300"
                  }`}
                >
                  {state === "current" && <span aria-hidden className="absolute inset-0 rounded-full bg-blue-400/40 animate-ping" />}
                  <Icon size={20} className="relative" />
                </span>
                <p className={`mt-3 text-xs sm:text-sm font-bold leading-snug ${state === "upcoming" ? "text-slate-400" : "text-slate-900"}`}>
                  {state === "done" ? st.doneTitle : st.title}
                </p>
                {state !== "upcoming" && at ? (
                  <p className="mt-1 text-[11px] sm:text-xs leading-snug text-slate-500 font-medium">
                    {dateOf(at)}
                    <br />
                    <span className="font-semibold text-slate-600">{timeOf(at)}</span>
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] sm:text-xs text-slate-400 font-medium">{state === "current" ? "In progress" : "Waiting"}</p>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* What it means for the customer */}
      <div className={`mt-6 rounded-2xl border px-4 py-4 sm:px-5 ${note.tone}`}>
        <div className="flex items-start gap-3">
          <span className="shrink-0 mt-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-blue-600 shadow-sm ring-1 ring-blue-100"><NoteIcon size={18} /></span>
          <div className="min-w-0">
            <p className="font-bold text-slate-900">{note.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{note.text}</p>
          </div>
        </div>
        {finished && (
          <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
            <a href={`tel:${phone.replace(/\s+/g, "")}`} className="flex items-center justify-center gap-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-sm font-semibold transition">
              <Phone size={16} /> Call {phone}
            </a>
            <a href={`mailto:${QUOTATION.email}`} className="flex items-center justify-center gap-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-5 py-2.5 text-sm font-semibold transition min-w-0">
              <Mail size={16} className="shrink-0" /> <span className="text-xs sm:text-sm break-all sm:break-normal">{QUOTATION.email}</span>
            </a>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          {!finished && (
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75 animate-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500" />
            </span>
          )}
          {finished ? "Last checked" : "Live"}
          {checkedAt ? ` · ${timeOf(checkedAt.toISOString())}` : ""}
        </p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onRefresh()} disabled={loading} className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 transition disabled:opacity-60">
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button type="button" onClick={onReset} className="rounded-full px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 transition">
            Check another report
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TrackReport({ variant = "hero", embedded = false }: { variant?: "hero" | "nav"; embedded?: boolean }) {
  // embedded = used as a normal page (/track): the card is always shown, no overlay, no close button
  const [openState, setOpen] = useState(false);
  const open = embedded || openState;
  const [ref, setRef] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Tracked | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef(""); // the reference currently being followed (used by auto-refresh)

  const lookup = useCallback(async (value: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await fetch(`/api/public/track?ref=${encodeURIComponent(value)}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (json?.success) {
        activeRef.current = json.data.refNo;
        setResult(json.data);
        setCheckedAt(new Date());
        setError("");
      } else if (!silent) {
        setResult(null);
        activeRef.current = "";
        setError(json?.error || "Something went wrong. Please try again.");
      }
    } catch {
      if (!silent) {
        setResult(null);
        activeRef.current = "";
        setError("Could not connect. Please check your internet connection and try again.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Live updates: refresh while the pop-up is open, the tab is visible and the report is not finished
  useEffect(() => {
    if (!open || !result || result.status === "COMPLETE") return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && activeRef.current) lookup(activeRef.current, true);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [open, result, lookup]);

  // Esc closes, page behind does not scroll, input is focused
  useEffect(() => {
    if (!open || embedded) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      clearTimeout(t);
    };
  }, [open, embedded]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = ref.trim();
    if (!v) return setError("Please enter your reference number.");
    lookup(v);
  };

  const reset = () => {
    setResult(null);
    setError("");
    setRef("");
    activeRef.current = "";
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const trigger =
    variant === "nav" ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-base font-semibold text-slate-700 hover:text-blue-700 hover:bg-white/60 px-4 py-2 rounded-full transition-all duration-200 hover:-translate-y-0.5"
      >
        Track Report
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative flex items-center gap-2 bg-white/70 hover:bg-white/90 backdrop-blur-xl text-blue-700 border border-white/80 px-6 py-3 sm:px-8 sm:py-4 rounded-full font-semibold text-base sm:text-lg transition-all shadow-lg shadow-slate-900/10 ring-1 ring-inset ring-white/60 hover:-translate-y-0.5 active:translate-y-0"
      >
        <Search size={20} />
        Track My Report
      </button>
    );

  const modal = (
    <div className={embedded ? "relative flex justify-center" : "fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4"} role={embedded ? undefined : "dialog"} aria-modal={embedded ? undefined : true} aria-labelledby="track-title">
      {!embedded && <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setOpen(false)} />}
      <div className={`${embedded ? "" : "max-h-[92vh] overflow-y-auto"} relative w-full sm:max-w-2xl ${embedded ? "rounded-[2rem]" : "rounded-t-[2rem] sm:rounded-[2rem]"} bg-white/80 backdrop-blur-2xl border border-white/80 ring-1 ring-inset ring-white/60 shadow-[0_24px_80px_rgba(15,23,42,0.35)] text-left`}>
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 pt-6">
          <div>
            <h2 id="track-title" className="text-xl font-extrabold text-slate-900 tracking-tight">Track Your Report</h2>
            <p className="text-sm text-slate-600 mt-1 font-medium">See where your laboratory report is right now.</p>
          </div>
          {!embedded && (
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="shrink-0 -mr-2 -mt-1 p-2 rounded-full text-slate-500 hover:text-slate-900 hover:bg-white/70 transition">
              <X size={20} />
            </button>
          )}
        </div>

        <div className="px-6 pb-6 pt-5">
          {/* Search form (hidden while a result is shown) */}
          {!result && (
            <form onSubmit={submit} noValidate>
              <label htmlFor="track-ref" className="block text-sm font-semibold text-slate-800 mb-2">Reference number</label>
              <input
                id="track-ref"
                ref={inputRef}
                value={ref}
                onChange={(e) => setRef(e.target.value.toUpperCase())}
                placeholder="e.g. 006 or 2026/NW/WR/006"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
                className="w-full rounded-2xl border border-slate-200 bg-white/90 px-4 py-3.5 text-base font-semibold tracking-wide text-slate-900 placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15 transition"
              />
              <p className="text-xs text-slate-500 mt-2">You can find it on your quotation, next to <span className="font-semibold">&ldquo;Our ref&rdquo;</span>. The last number (e.g. 006) is enough.</p>

              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700 font-medium">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="mt-5 w-full flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 disabled:opacity-70 text-white px-6 py-3.5 font-semibold shadow-lg shadow-blue-500/30 ring-1 ring-inset ring-white/30 transition"
              >
                {loading ? <><Loader2 size={18} className="animate-spin" /> Checking...</> : <>Check Status <ArrowRight size={18} /></>}
              </button>
            </form>
          )}

          {/* Result: horizontal timeline */}
          {result && <ResultView result={result} checkedAt={checkedAt} loading={loading} onRefresh={() => lookup(result.refNo)} onReset={reset} />}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {!embedded && trigger}
      {embedded ? modal : open && createPortal(modal, document.body)}
    </>
  );
}