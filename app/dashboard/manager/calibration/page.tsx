"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Gauge, Plus, Search, Pencil, Trash2, CheckCircle2, History, X, AlertTriangle, CalendarClock,
  ListChecks, Download, Power,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { daysUntil, formatDateOnly, toDateInput } from "@/lib/inventory";
import {
  addInterval, calState, CalState, dueText, frequencyLabel, INTERVAL_UNITS, unitLabel,
  CALIBRATION_REMIND_DAYS,
} from "@/lib/calibration";

// Shared "frosted glass" look (same as the other manager pages)
const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";
const btnPrimary =
  "bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white font-semibold rounded-full cursor-pointer shadow-md shadow-blue-500/30 ring-1 ring-inset ring-white/30 transition-all hover:-translate-y-0.5 active:translate-y-0";
const btnGlass =
  "text-slate-700 border-white/70 bg-white/60 hover:bg-white/90 backdrop-blur-xl rounded-full cursor-pointer shadow-sm transition-all hover:-translate-y-0.5";
const inputCls =
  "w-full rounded-xl border border-white/70 bg-white/70 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-blue-400/50";
const labelCls = "block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1";

type Equipment = {
  id: string;
  slNo: number;
  name: string;
  identificationNo: string;
  modelNo: string | null;
  serialNo: string | null;
  intervalValue: number;
  intervalUnit: string;
  workingRange: string | null;
  calibrationType: string;
  calibrationLab: string | null;
  reference: string | null;
  lastCalibratedAt: string | null;
  nextDueAt: string | null;
  remarks: string | null;
  isActive: boolean;
};

type RecordRow = {
  id: string;
  calibratedAt: string;
  nextDueAt: string | null;
  performedBy: string;
  certificateNo: string | null;
  remarks: string | null;
  createdBy: string;
};

const stateStyle: Record<CalState, string> = {
  overdue: "bg-red-400/20 text-red-700 border-red-400/40",
  soon: "bg-amber-400/20 text-amber-700 border-amber-400/40",
  ok: "bg-emerald-400/20 text-emerald-700 border-emerald-400/40",
  unset: "bg-white/60 text-slate-600 border-white/70",
};
const stateName: Record<CalState, string> = { overdue: "Overdue", soon: "Due soon", ok: "On schedule", unset: "No date" };

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type FormState = {
  id?: string;
  name: string;
  identificationNo: string;
  modelNo: string;
  serialNo: string;
  intervalValue: string;
  intervalUnit: string;
  workingRange: string;
  calibrationType: string;
  calibrationLab: string;
  reference: string;
  lastCalibratedAt: string;
  nextDueAt: string;
  remarks: string;
  isActive: boolean;
  slNo: number;
};

const emptyForm = (): FormState => ({
  name: "", identificationNo: "", modelNo: "", serialNo: "", intervalValue: "1", intervalUnit: "YEAR", workingRange: "",
  calibrationType: "EXTERNAL", calibrationLab: "", reference: "", lastCalibratedAt: "", nextDueAt: "", remarks: "", isActive: true, slNo: 0,
});

const toForm = (e: Equipment): FormState => ({
  id: e.id, name: e.name, identificationNo: e.identificationNo, modelNo: e.modelNo ?? "", serialNo: e.serialNo ?? "",
  intervalValue: String(e.intervalValue), intervalUnit: e.intervalUnit, workingRange: e.workingRange ?? "",
  calibrationType: e.calibrationType, calibrationLab: e.calibrationLab ?? "", reference: e.reference ?? "",
  lastCalibratedAt: e.lastCalibratedAt ? toDateInput(e.lastCalibratedAt) : "", nextDueAt: e.nextDueAt ? toDateInput(e.nextDueAt) : "",
  remarks: e.remarks ?? "", isActive: e.isActive, slNo: e.slNo,
});

// Glass pop-up (bottom sheet on phones)
function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-200"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`bg-white/80 backdrop-blur-2xl border border-white/70 ring-1 ring-inset ring-white/50 shadow-[0_24px_60px_rgba(15,23,42,0.25)] rounded-t-3xl sm:rounded-3xl w-full ${wide ? "max-w-2xl" : "max-w-md"} max-h-[92dvh] sm:max-h-[90vh] flex flex-col animate-in zoom-in-95 fade-in duration-200`}
      >
        <div className="flex justify-between items-start gap-3 p-4 sm:p-5 pb-3 border-b border-white/60">
          <h3 className="text-base font-semibold tracking-tight text-slate-900 min-w-0 break-words">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-800 hover:bg-white/70 p-1.5 -m-1.5 rounded-full cursor-pointer transition-all hover:rotate-90 shrink-0">
            <X size={20} />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain px-4 sm:px-5 py-4">{children}</div>
        {footer && <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/60">{footer}</div>}
      </div>
    </div>
  );
}

const Field = ({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) => (
  <div className={className}>
    <label className={labelCls}>{label}</label>
    {children}
  </div>
);

export default function ManagerCalibrationPage() {
  const [items, setItems] = useState<Equipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [q, setQ] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | CalState>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "INTERNAL" | "EXTERNAL">("all");

  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [calTarget, setCalTarget] = useState<Equipment | null>(null);
  const [calForm, setCalForm] = useState({ calibratedAt: "", nextDueAt: "", performedBy: "", certificateNo: "", remarks: "" });
  const [calError, setCalError] = useState("");

  const [historyOf, setHistoryOf] = useState<Equipment | null>(null);
  const [history, setHistory] = useState<RecordRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Equipment | null>(null);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 3500);
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/manager/calibration", { cache: "no-store", credentials: "same-origin" });
      const json = await res.json();
      if (res.ok && json.success) {
        setItems(json.data);
        setError("");
      } else setError(json.error || "Failed to load calibration schedule");
    } catch {
      setError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const call = async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.error || `Error ${res.status}`);
    return json.data;
  };

  const rows = useMemo(
    () =>
      items.map((e) => {
        const days = e.nextDueAt ? daysUntil(e.nextDueAt) : null;
        return { e, days, state: calState(days, e.isActive) };
      }),
    [items]
  );

  const counts = useMemo(() => {
    const c = { total: rows.length, overdue: 0, soon: 0, ok: 0, unset: 0 };
    rows.forEach((r) => c[r.state]++);
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows
      .filter((r) => (stateFilter === "all" ? true : r.state === stateFilter))
      .filter((r) => (typeFilter === "all" ? true : r.e.calibrationType === typeFilter))
      .filter((r) => !s || [r.e.name, r.e.identificationNo, r.e.modelNo, r.e.serialNo, r.e.calibrationLab].some((v) => (v ?? "").toLowerCase().includes(s)));
  }, [rows, q, stateFilter, typeFilter]);

  // ---- add / edit ----
  const setF = (patch: Partial<FormState>) => setForm((f) => (f ? { ...f, ...patch } : f));

  // last date / frequency changed -> suggest the next due date (still editable)
  const autoNext = (last: string, value: string, unit: string) => (last ? addInterval(last, Number(value), unit) ?? "" : "");

  const saveForm = async () => {
    if (!form) return;
    setFormError("");
    if (!form.name.trim()) return setFormError("Equipment name is required");
    if (!form.identificationNo.trim()) return setFormError("Identification No is required");
    setSaving(true);
    try {
      await call("/api/manager/calibration", form.id ? "PUT" : "POST", form);
      setForm(null);
      flash(form.id ? "Equipment updated" : "Equipment added");
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  // ---- mark calibrated ----
  const openCalibrate = (e: Equipment) => {
    setCalTarget(e);
    setCalError("");
    const today = todayStr();
    setCalForm({ calibratedAt: today, nextDueAt: addInterval(today, e.intervalValue, e.intervalUnit) ?? "", performedBy: "", certificateNo: "", remarks: "" });
  };

  const saveCalibration = async () => {
    if (!calTarget) return;
    setCalError("");
    if (!calForm.calibratedAt) return setCalError("Calibrated date is required");
    if (!calForm.performedBy.trim()) return setCalError("Performed by is required");
    setSaving(true);
    try {
      await call("/api/manager/calibration/records", "POST", { equipmentId: calTarget.id, ...calForm });
      setCalTarget(null);
      flash("Calibration recorded");
      await load();
    } catch (e) {
      setCalError(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  // ---- history ----
  const loadHistory = async (e: Equipment) => {
    setHistoryLoading(true);
    try {
      setHistory(await call(`/api/manager/calibration/records?equipmentId=${encodeURIComponent(e.id)}`, "GET"));
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };
  const openHistory = (e: Equipment) => {
    setHistoryOf(e);
    setHistory([]);
    loadHistory(e);
  };
  const deleteRecord = async (id: string) => {
    if (!historyOf) return;
    try {
      await call(`/api/manager/calibration/records?id=${encodeURIComponent(id)}`, "DELETE");
      await Promise.all([loadHistory(historyOf), load()]);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Failed to delete record");
    }
  };

  // ---- delete equipment / toggle active / seed ----
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await call(`/api/manager/calibration?id=${encodeURIComponent(deleteTarget.id)}`, "DELETE");
      flash(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
      await load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Failed to delete");
      setDeleteTarget(null);
    }
  };

  const toggleActive = async (e: Equipment) => {
    try {
      await call("/api/manager/calibration", "PUT", { ...toForm(e), isActive: !e.isActive });
      await load();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Failed to update");
    }
  };

  const loadDefaults = async () => {
    try {
      const r = await call("/api/manager/calibration/seed", "POST");
      flash(r.added ? `${r.added} instruments added from the schedule sheet` : "All instruments from the schedule sheet already exist");
      await load();
    } catch (e) {
      flash(e instanceof Error ? e.message : "Failed to load the schedule");
    }
  };

  const actionBtn = "p-2 rounded-full text-slate-600 hover:bg-white/80 cursor-pointer transition-all hover:-translate-y-0.5";

  const Actions = ({ e }: { e: Equipment }) => (
    <div className="flex items-center justify-end gap-0.5">
      <button type="button" title="Mark as calibrated" onClick={() => openCalibrate(e)} className={`${actionBtn} hover:text-emerald-700`}><CheckCircle2 size={16} /></button>
      <button type="button" title="Calibration history" onClick={() => openHistory(e)} className={`${actionBtn} hover:text-blue-700`}><History size={16} /></button>
      <button type="button" title="Edit" onClick={() => { setFormError(""); setForm(toForm(e)); }} className={`${actionBtn} hover:text-blue-700`}><Pencil size={16} /></button>
      <button type="button" title={e.isActive ? "Pause reminders" : "Resume reminders"} onClick={() => toggleActive(e)} className={`${actionBtn} ${e.isActive ? "hover:text-amber-700" : "text-amber-600"}`}><Power size={16} /></button>
      <button type="button" title="Delete" onClick={() => setDeleteTarget(e)} className={`${actionBtn} hover:text-red-700`}><Trash2 size={16} /></button>
    </div>
  );

  const StatusPill = ({ state, days }: { state: CalState; days: number | null }) => (
    <div>
      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-xl border ${stateStyle[state]}`}>
        {state === "overdue" ? <AlertTriangle size={12} /> : state === "soon" ? <CalendarClock size={12} /> : state === "ok" ? <CheckCircle2 size={12} /> : null}
        {stateName[state]}
      </span>
      {state !== "unset" && <p className="text-[10px] text-slate-500 mt-1">{dueText(days)}</p>}
    </div>
  );

  const summary: { key: "all" | CalState; label: string; value: number; cls: string }[] = [
    { key: "all", label: "Total equipment", value: counts.total, cls: "text-slate-900" },
    { key: "overdue", label: "Overdue", value: counts.overdue, cls: "text-red-700" },
    { key: "soon", label: `Due within ${CALIBRATION_REMIND_DAYS} days`, value: counts.soon, cls: "text-amber-700" },
    { key: "ok", label: "On schedule", value: counts.ok, cls: "text-emerald-700" },
    { key: "unset", label: "No date / paused", value: counts.unset, cls: "text-slate-600" },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className={`${glass} p-4 sm:p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
        <div>
          <h1 className="text-lg sm:text-2xl font-semibold tracking-tight text-slate-900 flex items-start sm:items-center gap-3 leading-tight">
            <span className="p-2 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/30 ring-1 ring-inset ring-white/40 shrink-0">
              <Gauge size={22} />
            </span>
            <span className="mt-1 sm:mt-0">Equipment Calibration Schedule</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-2">
            Track when each instrument is due. You get a bell reminder {CALIBRATION_REMIND_DAYS} days before the due date, and again when it is overdue.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={loadDefaults} className={`${btnGlass} h-9 px-4 text-xs font-semibold`}>
            <Download size={14} /> Load schedule sheet
          </Button>
          <Button onClick={() => { setFormError(""); setForm(emptyForm()); }} className={`${btnPrimary} h-9 px-4 text-xs`}>
            <Plus size={14} /> Add equipment
          </Button>
        </div>
      </div>

      {/* Summary (click to filter) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {summary.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStateFilter(s.key)}
            className={`${glass} rounded-2xl p-3.5 text-left cursor-pointer transition-all hover:-translate-y-0.5 ${stateFilter === s.key ? "ring-2 ring-blue-400/70" : ""}`}
          >
            <p className={`text-2xl font-bold ${s.cls}`}>{s.value}</p>
            <p className="text-[11px] font-semibold text-slate-600 mt-0.5">{s.label}</p>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className={`${glass} rounded-3xl p-3 sm:p-4 flex flex-col sm:flex-row gap-3`}>
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ID, model, serial or lab..." className={`${inputCls} pl-9`} />
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className={`${inputCls} sm:w-44`}>
          <option value="all">Internal + External</option>
          <option value="INTERNAL">Internal only</option>
          <option value="EXTERNAL">External only</option>
        </select>
      </div>

      {error && <div className="rounded-2xl bg-red-50/80 border border-red-200 text-red-700 text-xs font-semibold px-4 py-3">{error}</div>}

      {/* Desktop table */}
      <div className={`${glass} hidden lg:block rounded-3xl overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/40 border-b border-white/60 text-slate-600 text-[11px] font-bold uppercase tracking-wider">
                <th className="py-3.5 px-3 w-10">No</th>
                <th className="py-3.5 px-3">Equipment</th>
                <th className="py-3.5 px-3">Model / Serial</th>
                <th className="py-3.5 px-3">Frequency</th>
                <th className="py-3.5 px-3">Type &amp; Lab</th>
                <th className="py-3.5 px-3">Last calibrated</th>
                <th className="py-3.5 px-3">Next due</th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/50 text-xs text-slate-700">
              {loading && <tr><td colSpan={9} className="py-10 text-center text-slate-500">Loading...</td></tr>}
              {!loading && visible.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    {items.length === 0 ? (
                      <span className="inline-flex flex-col items-center gap-3">
                        No equipment yet.
                        <Button onClick={loadDefaults} className={`${btnPrimary} h-9 px-4 text-xs`}><ListChecks size={14} /> Load the 10 instruments from the schedule sheet</Button>
                      </span>
                    ) : "No equipment matches the filter."}
                  </td>
                </tr>
              )}
              {visible.map(({ e, days, state }) => (
                <tr key={e.id} className={`hover:bg-white/55 transition-all duration-200 ${e.isActive ? "" : "opacity-60"}`}>
                  <td className="py-3 px-3 font-bold text-slate-500">{String(e.slNo).padStart(2, "0")}</td>
                  <td className="py-3 px-3">
                    <p className="font-bold text-slate-900">{e.name}</p>
                    <p className="text-[11px] text-slate-500">{e.identificationNo}{e.workingRange ? ` · ${e.workingRange}` : ""}</p>
                  </td>
                  <td className="py-3 px-3"><p className="font-semibold">{e.modelNo || "-"}</p><p className="text-[11px] text-slate-500">{e.serialNo || "-"}</p></td>
                  <td className="py-3 px-3 font-semibold">{frequencyLabel(e.intervalValue, e.intervalUnit)}</td>
                  <td className="py-3 px-3">
                    <span className="font-semibold">{e.calibrationType === "INTERNAL" ? "Internal" : "External"}</span>
                    <p className="text-[11px] text-slate-500 max-w-[11rem]">{e.calibrationLab || "-"}</p>
                  </td>
                  <td className="py-3 px-3">{e.lastCalibratedAt ? formatDateOnly(e.lastCalibratedAt) : "-"}</td>
                  <td className="py-3 px-3 font-semibold">{e.nextDueAt ? formatDateOnly(e.nextDueAt) : "-"}</td>
                  <td className="py-3 px-3">{e.isActive ? <StatusPill state={state} days={days} /> : <span className="text-[11px] font-semibold text-slate-500">Reminders paused</span>}</td>
                  <td className="py-3 px-3"><Actions e={e} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className="lg:hidden space-y-3">
        {loading && <div className={`${glass} rounded-3xl py-10 text-center text-xs text-slate-500`}>Loading...</div>}
        {!loading && visible.length === 0 && (
          <div className={`${glass} rounded-3xl py-8 px-4 text-center text-xs text-slate-500 space-y-3`}>
            <p>{items.length === 0 ? "No equipment yet." : "No equipment matches the filter."}</p>
            {items.length === 0 && <Button onClick={loadDefaults} className={`${btnPrimary} h-10 px-4 text-xs`}><ListChecks size={14} /> Load schedule sheet</Button>}
          </div>
        )}
        {visible.map(({ e, days, state }) => (
          <div key={e.id} className={`${glass} rounded-3xl p-4 space-y-3 ${e.isActive ? "" : "opacity-70"}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-500">{String(e.slNo).padStart(2, "0")} · {e.identificationNo}</p>
                <h3 className="text-sm font-semibold text-slate-900 break-words">{e.name}</h3>
              </div>
              {e.isActive ? <StatusPill state={state} days={days} /> : <span className="text-[11px] font-semibold text-slate-500">Paused</span>}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-slate-600">
              <div><span className="text-slate-500">Model</span><p className="font-semibold text-slate-800 break-words">{e.modelNo || "-"}</p></div>
              <div><span className="text-slate-500">Frequency</span><p className="font-semibold text-slate-800">{frequencyLabel(e.intervalValue, e.intervalUnit)}</p></div>
              <div><span className="text-slate-500">Last calibrated</span><p className="font-semibold text-slate-800">{e.lastCalibratedAt ? formatDateOnly(e.lastCalibratedAt) : "-"}</p></div>
              <div><span className="text-slate-500">Next due</span><p className="font-semibold text-slate-800">{e.nextDueAt ? formatDateOnly(e.nextDueAt) : "-"}</p></div>
              <div className="col-span-2"><span className="text-slate-500">{e.calibrationType === "INTERNAL" ? "Internal" : "External"}</span><p className="font-semibold text-slate-800">{e.calibrationLab || "-"}</p></div>
            </div>
            <div className="pt-2 border-t border-white/60"><Actions e={e} /></div>
          </div>
        ))}
      </div>

      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] rounded-full bg-slate-900/90 text-white text-xs font-semibold px-5 py-2.5 shadow-xl animate-in fade-in slide-in-from-bottom-2">{toast}</div>}

      {/* Add / edit equipment */}
      {form && (
        <Modal
          wide
          title={form.id ? "Edit equipment" : "Add equipment"}
          onClose={() => setForm(null)}
          footer={
            <>
              <Button variant="outline" onClick={() => setForm(null)} className={`${btnGlass} h-11 sm:h-9 text-xs font-semibold`}>Cancel</Button>
              <Button onClick={saveForm} disabled={saving} className={`${btnPrimary} h-11 sm:h-9 text-xs justify-center`}>{saving ? "Saving..." : form.id ? "Save changes" : "Add equipment"}</Button>
            </>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Name of the equipment *" className="sm:col-span-2"><input className={inputCls} value={form.name} onChange={(e) => setF({ name: e.target.value })} placeholder="e.g. pH meter (4, 7, 10)" /></Field>
            <Field label="Identification No *"><input className={inputCls} value={form.identificationNo} onChange={(e) => setF({ identificationNo: e.target.value })} placeholder="e.g. INV/8-II" /></Field>
            <Field label="Model No"><input className={inputCls} value={form.modelNo} onChange={(e) => setF({ modelNo: e.target.value })} /></Field>
            <Field label="Serial No"><input className={inputCls} value={form.serialNo} onChange={(e) => setF({ serialNo: e.target.value })} /></Field>
            <Field label="Working range"><input className={inputCls} value={form.workingRange} onChange={(e) => setF({ workingRange: e.target.value })} placeholder="e.g. 1.00-14.00" /></Field>

            <Field label="Calibrate every *">
              <div className="flex gap-2">
                <input
                  type="number" min={1} className={`${inputCls} w-24`} value={form.intervalValue}
                  onChange={(e) => setF({ intervalValue: e.target.value, nextDueAt: autoNext(form.lastCalibratedAt, e.target.value, form.intervalUnit) || form.nextDueAt })}
                />
                <select
                  className={inputCls} value={form.intervalUnit}
                  onChange={(e) => setF({ intervalUnit: e.target.value, nextDueAt: autoNext(form.lastCalibratedAt, form.intervalValue, e.target.value) || form.nextDueAt })}
                >
                  {INTERVAL_UNITS.map((u) => <option key={u} value={u}>{unitLabel(u, Number(form.intervalValue) || 1)}</option>)}
                </select>
              </div>
            </Field>
            <Field label="Internal / External">
              <select className={inputCls} value={form.calibrationType} onChange={(e) => setF({ calibrationType: e.target.value })}>
                <option value="INTERNAL">Internal</option>
                <option value="EXTERNAL">External</option>
              </select>
            </Field>
            <Field label="Calibration laboratory"><input className={inputCls} value={form.calibrationLab} onChange={(e) => setF({ calibrationLab: e.target.value })} placeholder="e.g. SLSI" /></Field>
            <Field label="Reference"><input className={inputCls} value={form.reference} onChange={(e) => setF({ reference: e.target.value })} placeholder="e.g. NWSDB/WR/ADM/F1/013" /></Field>

            <Field label="Last calibrated on">
              <input
                type="date" className={inputCls} value={form.lastCalibratedAt}
                onChange={(e) => setF({ lastCalibratedAt: e.target.value, nextDueAt: autoNext(e.target.value, form.intervalValue, form.intervalUnit) || form.nextDueAt })}
              />
            </Field>
            <Field label="Next due date">
              <input type="date" className={inputCls} value={form.nextDueAt} onChange={(e) => setF({ nextDueAt: e.target.value })} />
              <p className="text-[10px] text-slate-500 mt-1">Filled automatically from the last date + frequency. You can change it. Reminders start {CALIBRATION_REMIND_DAYS} days before.</p>
            </Field>
            <Field label="Remarks" className="sm:col-span-2"><textarea rows={2} className={inputCls} value={form.remarks} onChange={(e) => setF({ remarks: e.target.value })} /></Field>
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setF({ isActive: e.target.checked })} /> Send reminders for this equipment
            </label>
            {formError && <p className="sm:col-span-2 text-xs font-semibold text-red-600">{formError}</p>}
          </div>
        </Modal>
      )}

      {/* Mark as calibrated */}
      {calTarget && (
        <Modal
          title={`Record calibration - ${calTarget.name}`}
          onClose={() => setCalTarget(null)}
          footer={
            <>
              <Button variant="outline" onClick={() => setCalTarget(null)} className={`${btnGlass} h-11 sm:h-9 text-xs font-semibold`}>Cancel</Button>
              <Button onClick={saveCalibration} disabled={saving} className={`${btnPrimary} h-11 sm:h-9 text-xs justify-center`}>{saving ? "Saving..." : "Save calibration"}</Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-[11px] text-slate-500">{calTarget.identificationNo} · {frequencyLabel(calTarget.intervalValue, calTarget.intervalUnit)}</p>
            <Field label="Calibrated on *">
              <input
                type="date" className={inputCls} value={calForm.calibratedAt}
                onChange={(e) => setCalForm({ ...calForm, calibratedAt: e.target.value, nextDueAt: addInterval(e.target.value, calTarget.intervalValue, calTarget.intervalUnit) ?? calForm.nextDueAt })}
              />
            </Field>
            <Field label="Next due date"><input type="date" className={inputCls} value={calForm.nextDueAt} onChange={(e) => setCalForm({ ...calForm, nextDueAt: e.target.value })} /></Field>
            <Field label="Performed by *"><input className={inputCls} value={calForm.performedBy} onChange={(e) => setCalForm({ ...calForm, performedBy: e.target.value })} placeholder="Person / company (e.g. SLSI)" /></Field>
            <Field label="Certificate / report No"><input className={inputCls} value={calForm.certificateNo} onChange={(e) => setCalForm({ ...calForm, certificateNo: e.target.value })} /></Field>
            <Field label="Remarks"><textarea rows={2} className={inputCls} value={calForm.remarks} onChange={(e) => setCalForm({ ...calForm, remarks: e.target.value })} /></Field>
            {calError && <p className="text-xs font-semibold text-red-600">{calError}</p>}
          </div>
        </Modal>
      )}

      {/* History */}
      {historyOf && (
        <Modal
          wide
          title={`Calibration history - ${historyOf.name}`}
          onClose={() => setHistoryOf(null)}
          footer={
            <>
              <Button variant="outline" onClick={() => setHistoryOf(null)} className={`${btnGlass} h-11 sm:h-9 text-xs font-semibold`}>Close</Button>
              <Button onClick={() => { const t = historyOf; setHistoryOf(null); openCalibrate(t); }} className={`${btnPrimary} h-11 sm:h-9 text-xs justify-center`}><Plus size={14} /> Record calibration</Button>
            </>
          }
        >
          {historyLoading ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading...</p>
          ) : history.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No calibration recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {history.map((r) => (
                <div key={r.id} className="rounded-2xl border border-white/70 bg-white/60 p-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold text-slate-900">{formatDateOnly(r.calibratedAt)} <span className="font-medium text-slate-500">→ next {r.nextDueAt ? formatDateOnly(r.nextDueAt) : "-"}</span></p>
                    <p className="text-slate-600">By {r.performedBy}{r.certificateNo ? ` · Cert. ${r.certificateNo}` : ""}</p>
                    {r.remarks && <p className="text-slate-500 break-words">{r.remarks}</p>}
                    <p className="text-[10px] text-slate-400">Logged by {r.createdBy}</p>
                  </div>
                  <button type="button" title="Delete record" onClick={() => deleteRecord(r.id)} className="p-2 rounded-full text-slate-500 hover:text-red-700 hover:bg-white/80 cursor-pointer shrink-0"><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <Modal
          title="Delete equipment?"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <Button variant="outline" onClick={() => setDeleteTarget(null)} className={`${btnGlass} h-11 sm:h-9 text-xs font-semibold`}>Cancel</Button>
              <Button onClick={confirmDelete} className="h-11 sm:h-9 text-xs justify-center rounded-full bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer">Delete</Button>
            </>
          }
        >
          <p className="text-xs text-slate-600 leading-relaxed">
            <strong className="text-slate-900">{deleteTarget.name}</strong> ({deleteTarget.identificationNo}) and all of its calibration history will be permanently deleted. To just stop the reminders, use the pause button instead.
          </p>
        </Modal>
      )}
    </div>
  );
}