"use client";

/**
 * Manage Report Formats > "Microorganism" tab.
 * Edits the stored Microorganism report format: which microorganism columns are printed (order + names),
 * which tanks (sample points) get a block, the "other characteristics" columns, the formula constants and the
 * Saved in the database through /api/manager/report-formats?key=microorganism-record
 * (same versioning as the other formats). The report is downloaded on Reports & Exports > Microorganism Report.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Eye, EyeOff, History, Loader2, Pencil, RotateCcw, Save, Table2, Undo2, X } from "lucide-react";
import {
  CHAR_DEFS, MICROBE_REPORT_KEY, orderOrganisms, resolvePoints, validateMicrobeFormat,
  type CharKey, type MicrobeReportFormat, type OrganismInfo,
} from "@/lib/microbeReportFormat";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";
const field =
  "w-full px-3 py-2 min-h-[40px] rounded-xl border border-white/70 bg-white/60 backdrop-blur-xl text-base sm:text-xs text-slate-800 shadow-sm transition-all hover:bg-white/85 hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:bg-white/90 disabled:opacity-60";
const btn =
  "inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-white/70 bg-white/60 text-slate-700 hover:bg-white/90 shadow-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[40px] rounded-full text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed";
const iconBtn =
  "inline-flex items-center justify-center h-8 w-8 rounded-full border border-white/70 bg-white/60 text-slate-600 hover:bg-white/90 hover:text-blue-700 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

type Version = { id: string; version: number; effectiveFrom: string; note: string | null; createdBy: string | null; createdAt: string };
type Detail = {
  key: string; name: string; description: string | null; version: number; effectiveFrom: string; note: string | null;
  config: MicrobeReportFormat; versions: Version[]; organisms: OrganismInfo[]; points: string[];
};

const fmtDate = (s: string) => new Date(s).toISOString().slice(0, 10);
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const pk = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
const CHAR_NAME: Record<CharKey, string> = { sv30: "SV30", mlss: "MLSS", mlvss: "MLVSS", svi: "SVI", fm: "F/M", sl: "Sludge load", flow: "Flow rate", bod5: "BOD5" };

export default function MicrobeFormatEditor({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [cfg, setCfg] = useState<MicrobeReportFormat | null>(null);
  const [tab, setTab] = useState<"edit" | "versions">("edit");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [asNewVersion, setAsNewVersion] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [note, setNote] = useState("");

  const url = `/api/manager/report-formats?key=${MICROBE_REPORT_KEY}`;

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const res = await fetch(url, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Could not load the microorganism report format. Refresh the page and try again.");
      setDetail(j.data); setCfg(j.data.config); setDirty(false); setNote("");
    } catch (e: any) {
      setError(e.message || "Could not load the microorganism report format.");
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => { setEffectiveFrom(todayStr()); load(); }, [load]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(""), 7000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const patch = (p: Partial<MicrobeReportFormat>) => { setCfg((c) => (c ? { ...c, ...p } : c)); setDirty(true); };

  // ---- microorganism columns ----
  const cols = useMemo(() => (cfg && detail ? orderOrganisms(cfg, detail.organisms) : []), [cfg, detail]);

  // ---- tanks (sample points) ----
  const points = useMemo(() => (cfg && detail ? resolvePoints(cfg, detail.points) : []), [cfg, detail]);
  const pointList = () => points.map((p) => ({ name: p.name, title: cfg?.points.find((x) => pk(x.name) === pk(p.name))?.title ?? null, tankNo: cfg?.points.find((x) => pk(x.name) === pk(p.name))?.tankNo ?? null, hidden: p.hidden }));
  const editPoint = (name: string, p: Partial<{ title: string | null; tankNo: 1 | 2 | null; hidden: boolean }>) =>
    patch({ points: pointList().map((x) => (pk(x.name) === pk(name) ? { ...x, ...p } : x)) });
  const movePoint = (name: string, dir: -1 | 1) => {
    const l = pointList();
    const i = l.findIndex((x) => pk(x.name) === pk(name)), j = i + dir;
    if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    patch({ points: l });
  };

  const editChar = (key: CharKey, p: Partial<{ label: string; show: boolean }>) =>
    patch({ characteristics: cfg!.characteristics.map((c) => (c.key === key ? { ...c, ...p } : c)) });
  const setNumber = (k: "mlvssFactor1" | "mlvssFactor2" | "tankVolume" | "flowSplit", v: string) => patch({ [k]: v === "" ? NaN : Number(v) } as Partial<MicrobeReportFormat>);

  const blockers = useMemo(() => {
    if (!cfg) return [];
    const b = validateMicrobeFormat(cfg);
    if (cols.length > 0 && cols.every((c) => c.hidden)) b.push("Show at least one microorganism");
    if (points.length > 0 && points.every((p) => p.hidden)) b.push("Show at least one tank");
    return b;
  }, [cfg, cols, points]);

  const save = useCallback(async () => {
    if (!cfg || saving || !dirty || blockers.length) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: cfg, newVersion: asNewVersion, effectiveFrom, note }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Save failed. Your changes are still here, so try again.");
      const msg = asNewVersion ? `Saved as version ${j.version}, effective from ${effectiveFrom}.` : `Saved to version ${j.version}.`;
      setAsNewVersion(false);
      await load();
      setNotice(msg);
    } catch (e: any) {
      setError(e.message || "Save failed. Your changes are still here, so try again.");
    } finally {
      setSaving(false);
    }
  }, [cfg, saving, dirty, blockers.length, url, asNewVersion, effectiveFrom, note, load]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [save]);

  const post = async (body: Record<string, unknown>, ok: string) => {
    setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Action failed. Please try again.");
      await load();
      setNotice(`${ok} (now version ${j.version}).`);
    } catch (e: any) {
      setError(e.message || "Action failed. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const discard = () => { if (window.confirm("Discard all unsaved changes?")) { setNotice(""); load(); } };
  const resetDefault = () => {
    if (!window.confirm("Reset the microorganism report to the built-in layout?\n\nA NEW version is created. Your earlier versions stay in the history." + (dirty ? "\n\nYour unsaved changes will be lost." : ""))) return;
    post({ action: "reset", effectiveFrom }, "Reset to default");
  };

  // ---- small preview of the printed header (uses the real names, example numbers) ----
  const preview = useMemo(() => {
    if (!cfg) return null;
    const shown = cols.filter((c) => !c.hidden);
    const nos = shown.map((_, i) => ((i * 7 + 5) % 23) + 2);
    const total = nos.reduce((a, b) => a + b, 0);
    const sv30 = 80, mlss = 3500, flow = 3600, bod5 = 375;
    const mlvss = mlss * cfg.mlvssFactor1;
    const vals: Record<CharKey, number> = {
      sv30, mlss, mlvss, svi: (sv30 / mlss) * 10000,
      fm: ((bod5 / cfg.flowSplit) * flow) / (mlvss * cfg.tankVolume), sl: bod5 / mlss, flow, bod5,
    };
    const dec: Record<CharKey, number> = { sv30: 0, mlss: 0, mlvss: 0, svi: 1, fm: 2, sl: 2, flow: 0, bod5: 0 };
    const chars = cfg.characteristics.filter((c) => c.show);
    return { shown, nos, total, vals, dec, chars };
  }, [cfg, cols]);

  const firstPoint = points.find((p) => !p.hidden);

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-300/60 bg-red-50/80 px-4 py-3 text-xs text-red-700">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss" className="p-0.5 rounded hover:bg-red-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-300/60 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-700">
          <Check size={15} className="mt-0.5 flex-shrink-0" /> <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="p-0.5 rounded hover:bg-emerald-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {loading && (
        <div className={`${glass} rounded-3xl p-10 flex items-center justify-center gap-2 text-sm text-slate-600`}>
          <Loader2 className="animate-spin" size={18} /> Loading microorganism report format…
        </div>
      )}

      {!loading && detail && cfg && (
        <>
          <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="text-sm font-bold text-slate-800">{detail.name}</p>
              <p className="text-[11px] text-slate-600 mt-0.5 max-w-2xl">
                Version {detail.version} · in use from {fmtDate(detail.effectiveFrom)}{detail.note ? ` · ${detail.note}` : ""}. Download the report on <b>Reports &amp; Exports</b> (Microorganism Reports).
              </p>
            </div>
            <button className={btn} onClick={resetDefault} disabled={saving} title="Creates a new version from the built-in layout"><RotateCcw size={14} /> Reset to default</button>
          </div>

          <div className="flex gap-2" role="tablist">
            <button role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")} className={`${btn} ${tab === "edit" ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>
              <Pencil size={14} /> Edit format {dirty && <span className="h-2 w-2 rounded-full bg-amber-400" aria-label="Unsaved changes" />}
            </button>
            <button role="tab" aria-selected={tab === "versions"} onClick={() => setTab("versions")} className={`${btn} ${tab === "versions" ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>
              <History size={14} /> Versions
            </button>
          </div>

          {tab === "edit" && (
            <div className="space-y-4">
              {/* Preview of the printed header */}
              {preview && (
                <div className={`${glass} rounded-3xl p-4 sm:p-5`}>
                  <p className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><Table2 size={15} className="text-blue-600" /> Layout preview <span className="ml-1 h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" /></p>
                  <p className="text-[11px] text-slate-600 mb-3">One tank block of a monthly sheet, with example numbers. Updates as you change the format below.</p>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="text-[11px] border-collapse min-w-full">
                      <thead>
                        <tr className="bg-sky-100 text-slate-800">
                          <th className="border border-slate-300 px-2 py-1" />
                          <th className="border border-slate-300 px-2 py-1 font-bold" colSpan={preview.shown.length + 1 + preview.chars.length}>{firstPoint?.title ?? "Microorganisms"}</th>
                        </tr>
                        <tr className="bg-sky-50 text-slate-700">
                          <th className="border border-slate-300 px-2 py-1" />
                          {groupRuns(preview.shown).map((g, i) => <th key={i} colSpan={g.n} className="border border-slate-300 px-2 py-1 font-semibold">{g.label}</th>)}
                          <th className="border border-slate-300 px-2 py-1" />
                          {preview.chars.length > 0 && <th colSpan={preview.chars.length} className="border border-slate-300 px-2 py-1 font-semibold">Other Characteristics</th>}
                        </tr>
                        <tr className="bg-slate-100 text-slate-800">
                          <th className="border border-slate-300 px-2 py-1">Date</th>
                          {preview.shown.map((c) => <th key={c.id} className="border border-slate-300 px-2 py-1 font-semibold">{c.label}</th>)}
                          <th className="border border-slate-300 px-2 py-1 font-semibold">Total</th>
                          {preview.chars.map((c) => <th key={c.key} className="border border-slate-300 px-2 py-1 font-semibold max-w-[130px]">{c.label}</th>)}
                        </tr>
                      </thead>
                      <tbody className="text-center text-slate-700">
                        <tr>
                          <td className="border border-slate-300 px-2 py-1 font-semibold">1-Jan · Nos</td>
                          {preview.nos.map((n, i) => <td key={i} className="border border-slate-300 px-2 py-1">{n}</td>)}
                          <td className="border border-slate-300 px-2 py-1 font-bold">{preview.total}</td>
                          {preview.chars.map((c) => <td key={c.key} className="border border-slate-300 px-2 py-1">{preview.vals[c.key].toFixed(preview.dec[c.key])}</td>)}
                        </tr>
                        {cfg.showPercentRow && (
                          <tr className="italic text-slate-500">
                            <td className="border border-slate-300 px-2 py-1">%</td>
                            {preview.nos.map((n, i) => <td key={i} className="border border-slate-300 px-2 py-1">{Math.round((n / preview.total) * 100)}</td>)}
                            <td className="border border-slate-300 px-2 py-1" />
                            {preview.chars.map((c) => <td key={c.key} className="border border-slate-300 px-2 py-1" />)}
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tanks */}
              <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                <div>
                  <p className="text-sm font-bold text-slate-800">Tanks (sample points)</p>
                  <p className="text-[11px] text-slate-600">Every sample point that has samples gets its own block, side by side. SV₃₀, MLSS and the other characteristics of a block are taken from the Daily Testing results of the chosen aeration tank.</p>
                </div>
                {points.length === 0 ? (
                  <p className="text-xs text-slate-600">No samples yet. The sample points appear here after the first microorganism sample is saved.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {points.map((p, i) => {
                      const stored = cfg.points.find((x) => pk(x.name) === pk(p.name));
                      return (
                        <li key={p.name || "(none)"} className={`flex flex-wrap items-center gap-2 rounded-2xl border border-white/70 bg-white/50 px-2.5 py-1.5 ${p.hidden ? "opacity-60" : ""}`}>
                          <div className="flex gap-1">
                            <button className={iconBtn} onClick={() => movePoint(p.name, -1)} disabled={i === 0} aria-label={`Move ${p.title} up`}><ChevronUp size={14} /></button>
                            <button className={iconBtn} onClick={() => movePoint(p.name, 1)} disabled={i === points.length - 1} aria-label={`Move ${p.title} down`}><ChevronDown size={14} /></button>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-700 min-w-[110px]">{p.name || "(no sample point)"}</span>
                          <input className={`${field} !min-h-[34px] !py-1 flex-1 min-w-[150px]`} value={stored?.title ?? ""} maxLength={80} placeholder={p.name || "Microorganisms"}
                            onChange={(e) => editPoint(p.name, { title: e.target.value || null })} aria-label={`Block title of ${p.name || "no sample point"}`} />
                          <select className={`${field} !min-h-[34px] !py-1 !w-auto`} value={stored?.tankNo ?? 0} aria-label={`Daily Testing data of ${p.name || "no sample point"}`}
                            onChange={(e) => editPoint(p.name, { tankNo: e.target.value === "1" ? 1 : e.target.value === "2" ? 2 : null })}>
                            <option value={0}>Daily data: automatic{p.tankNo ? ` (tank ${p.tankNo})` : " (none)"}</option>
                            <option value={1}>Daily data: aeration tank 1</option>
                            <option value={2}>Daily data: aeration tank 2</option>
                          </select>
                          <button className={iconBtn} onClick={() => editPoint(p.name, { hidden: !p.hidden })} aria-label={p.hidden ? `Show ${p.title}` : `Hide ${p.title}`} title={p.hidden ? "Hidden - click to show" : "Shown - click to hide"}>
                            {p.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-[10px] text-slate-500">Automatic = the number at the end of the sample point name (&quot;Aeration Tank 02&quot; = tank 2). A sample point without a number gets no SV₃₀ / MLSS values unless you choose a tank here.</p>
              </div>

              {/* Other characteristics */}
              <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                <div>
                  <p className="text-sm font-bold text-slate-800">Other characteristics</p>
                  <p className="text-[11px] text-slate-600">Printed after the Total of every block. Calculated columns are live Excel formulas over the other columns of the same row. Flow rate and BOD₅ are printed once, in the last block.</p>
                </div>
                <ul className="space-y-1.5">
                  {CHAR_DEFS.map((d) => {
                    const c = cfg.characteristics.find((x) => x.key === d.key)!;
                    return (
                      <li key={d.key} className={`flex flex-wrap items-center gap-2 rounded-2xl border border-white/70 bg-white/50 px-3 py-1.5 ${c.show ? "" : "opacity-60"}`}>
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 min-w-[110px]">
                          <input type="checkbox" className="h-4 w-4" checked={c.show} onChange={(e) => editChar(d.key, { show: e.target.checked })} />
                          <span className="font-semibold">{CHAR_NAME[d.key]}</span>
                        </label>
                        <input className={`${field} !min-h-[34px] !py-1 flex-1 min-w-[160px]`} value={c.label} maxLength={80} onChange={(e) => editChar(d.key, { label: e.target.value })} aria-label={`Printed name of ${d.key}`} />
                        <span className="text-[10px] text-slate-500 basis-full sm:basis-auto sm:max-w-[40%]">{d.source}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Options + constants */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                  <p className="text-sm font-bold text-slate-800">Rows</p>
                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" className="h-4 w-4 mt-0.5" checked={cfg.showPercentRow} onChange={(e) => patch({ showPercentRow: e.target.checked })} />
                    <span><b>% row</b> under every day (percentage of the Total)</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" className="h-4 w-4 mt-0.5" checked={cfg.showAverageRow} onChange={(e) => patch({ showAverageRow: e.target.checked })} />
                    <span><b>Average row</b> at the end of the month (Nos rows and % rows are averaged separately)</span>
                  </label>
                </div>

                <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                  <p className="text-sm font-bold text-slate-800">Formula constants</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {([
                      ["mlvssFactor1", "MLVSS factor - tank 1", "MLVSS = MLSS × factor"],
                      ["mlvssFactor2", "MLVSS factor - tank 2", "MLVSS = MLSS × factor"],
                      ["tankVolume", "Aeration tank volume", "Used in F/M ratio"],
                      ["flowSplit", "Flow split between tanks", "Daily flow ÷ this number"],
                    ] as const).map(([k, label, help]) => (
                      <label key={k} className="block">
                        <span className="text-[11px] font-semibold text-slate-700">{label}</span>
                        <input type="number" step="any" className={`${field} mt-0.5 ${Number.isFinite(cfg[k]) ? "" : "!border-red-400 !bg-red-50"}`} value={Number.isFinite(cfg[k]) ? cfg[k] : ""} onChange={(e) => setNumber(k, e.target.value)} />
                        <span className="text-[10px] text-slate-500">{help}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "versions" && (
            <div className={`${glass} rounded-3xl overflow-hidden`}>
              <div className="px-4 sm:px-5 py-3 border-b border-white/60 bg-white/30">
                <p className="text-sm font-bold text-slate-800">Version history</p>
                <p className="text-[11px] text-slate-600">A month is exported with the newest version whose &quot;use from&quot; date is before the end of that month. Restoring copies an old version forward as a new one, so nothing is lost.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] text-slate-500">
                      <th className="px-4 py-2">Version</th><th className="px-4 py-2">In use from</th>
                      <th className="px-4 py-2">Note</th><th className="px-4 py-2">Saved by</th><th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {detail.versions.map((v) => (
                      <tr key={v.id} className={`border-t border-white/50 ${v.version === detail.version ? "bg-blue-50/50" : ""}`}>
                        <td className="px-4 py-2 font-semibold text-slate-800">v{v.version}{v.version === detail.version && <span className="ml-2 rounded-full bg-blue-600 text-white text-[10px] px-2 py-0.5">Current</span>}</td>
                        <td className="px-4 py-2 tabular-nums">{fmtDate(v.effectiveFrom)}</td>
                        <td className="px-4 py-2 text-slate-600">{v.note || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{v.createdBy || "—"}</td>
                        <td className="px-4 py-2 text-right">
                          {v.version !== detail.version && (
                            <button className={btn} disabled={saving} onClick={() => window.confirm(`Copy version ${v.version} forward as a new version?` + (dirty ? "\n\nYour unsaved changes will be lost." : "")) && post({ action: "restore", versionId: v.id }, `Restored version ${v.version}`)}>
                              <Undo2 size={13} /> Restore
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "edit" && (
            <div className={`${glass} rounded-3xl p-4 sm:p-5 sticky bottom-3 z-20 space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs min-w-[200px]">
                  {!dirty ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold"><Check size={14} /> All changes saved</span>
                  ) : blockers.length ? (
                    <span className="inline-flex items-start gap-1.5 text-red-700 font-semibold"><AlertTriangle size={14} className="mt-0.5 flex-shrink-0" /> Can&apos;t save yet: {blockers.join(" · ")}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold"><span className="h-2 w-2 rounded-full bg-amber-400" /> You have unsaved changes</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button className={btn} onClick={discard} disabled={!dirty || saving}><Undo2 size={14} /> Discard</button>
                  <button className={btnPrimary} onClick={save} disabled={saving || !dirty || blockers.length > 0}>
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
              {dirty && (
                <div className="flex flex-wrap items-end gap-4 border-t border-white/60 pt-3">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" className="h-4 w-4" checked={asNewVersion} onChange={(e) => setAsNewVersion(e.target.checked)} />
                    <span><b>Save as a new version</b> (months before that date keep the old layout)</span>
                  </label>
                  {asNewVersion && (
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-700">Use from</span>
                      <input type="date" className={`${field} mt-0.5`} value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
                    </label>
                  )}
                  <label className="block flex-1 min-w-[180px]">
                    <span className="text-[11px] font-semibold text-slate-700">Note (optional)</span>
                    <input className={`${field} mt-0.5`} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="What did you change?" />
                  </label>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** neighbouring columns of the same category -> one group header */
function groupRuns(cols: { category: string }[]) {
  const out: { label: string; n: number }[] = [];
  for (const c of cols) {
    const last = out[out.length - 1];
    if (last && last.label === c.category) last.n++;
    else out.push({ label: c.category, n: 1 });
  }
  return out;
}