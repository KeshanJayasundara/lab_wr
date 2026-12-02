"use client";

import { autoLabel } from "@/lib/reportFormatConfig";
import { matchRowParameter, linkRow, splitSample } from "@/lib/paramMatch";
import { formatChem } from "@/lib/chemFormat";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Wand2, Search, Info, X, FileSpreadsheet, Download, Loader2, Check, AlertTriangle, RotateCcw, Save, History, Table2, Eye, EyeOff, Plus, Trash2 } from "lucide-react";

// Same frosted-glass look as the rest of the manager portal
const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";
const field =
  "w-full px-3 py-2 min-h-[40px] rounded-xl border border-white/70 bg-white/60 backdrop-blur-xl text-base sm:text-xs text-slate-800 shadow-sm transition-all hover:bg-white/85 hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:bg-white/90 disabled:opacity-60 disabled:cursor-not-allowed";
const btn =
  "inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-white/70 bg-white/60 text-slate-700 hover:bg-white/90 shadow-sm transition-all hover:-translate-y-0.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[40px] rounded-full text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all hover:-translate-y-0.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0";

type Param = { id: string; name: string; unit: string | null };
type RowCfg = {
  id: string; row: number; block: string; templateLabel: string; labelCell: "B" | "C" | null;
  label: string | null; parameterId: string | null; keys: string[]; idx?: number;
  formula?: string; eff?: { inId: string; outId: string }; hidden?: boolean;
  custom?: boolean; locLabel?: string;
};
type Constant = { key: string; label: string; value: number; unit?: string; help?: string };
type Standard = { key: string; label: string; col: number; value: number };
type Cfg = {
  hideEmptyRows: boolean; dateOffsetDays: number;
  blocks: { key: string; title: string }[]; rows: RowCfg[]; constants: Constant[]; standards: Standard[];
};
type Version = { id: string; version: number; effectiveFrom: string; note: string | null; createdBy: string | null; createdAt: string };
type Detail = {
  key: string; name: string; description: string | null; version: number; effectiveFrom: string; note: string | null;
  config: Cfg; versions: Version[]; parameters: Param[];
};
type FormatItem = { key: string; name: string; description: string | null; latestVersion: number };

const BLOCK_TITLES: Record<string, string> = {
  balance: "Balance Tank", disinfection: "Disinfection Tank", anoxic: "Anoxic Tank", aeration: "Aeration tank",
  sediment: "Sedimentation Tank", sludge: "Sludge Tank", flow: "Flow rate", efficiency: "Daily Efficiency (calculated)", custom: "Additional parameters",
};
const BLOCK_ORDER = ["balance", "disinfection", "anoxic", "aeration", "sediment", "sludge", "flow", "efficiency", "custom"];
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDate = (s: string) => new Date(s).toISOString().slice(0, 10);

const thCell = "px-2 py-2 text-left font-semibold border-b border-r border-slate-200 whitespace-nowrap";
const tdCell = "border-b border-r border-slate-200";
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

type Tab = "sheet" | "versions" | "export";

export default function ManageReportFormatsPage() {
  const [formats, setFormats] = useState<FormatItem[]>([]);
  const [key, setKey] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [tab, setTab] = useState<Tab>("sheet");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [showDays, setShowDays] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [pSearch, setPSearch] = useState("");
  const [helpOpen, setHelpOpen] = useState(true);
  const [newIds, setNewIds] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);

  const [asNewVersion, setAsNewVersion] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [note, setNote] = useState("");

  // export tab
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [exMonth, setExMonth] = useState("");
  const [exCat, setExCat] = useState("all");
  const [exporting, setExporting] = useState(false);

  const [monthOptions, setMonthOptions] = useState<{ value: string; label: string }[]>([]);
  // "now" is read in an effect (never during render) - required by cacheComponents / prerendering
  useEffect(() => {
    const now = new Date();
    setEffectiveFrom((v) => v || todayStr());
    const opts = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      return { value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` };
    });
    setMonthOptions(opts);
    setExMonth((v) => v || opts[0].value);
  }, []);

  const load = useCallback(async (k: string) => {
    setLoading(true); setError("");
    try {
      const res = await fetch(`/api/manager/report-formats?key=${encodeURIComponent(k)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Failed to load the report format");
      setDetail(j.data); setCfg(j.data.config); setDirty(false); setNote(""); setNewIds([]); setRemoved([]); setEditing(null);
    } catch (e: any) {
      setError(e.message || "Failed to load the report format");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/manager/report-formats", { cache: "no-store" });
        const j = await res.json();
        if (!res.ok || !j.success) throw new Error(j.error || "Failed to load report formats");
        setFormats(j.data);
        if (j.data[0]) { setKey(j.data[0].key); await load(j.data[0].key); } else setLoading(false);
      } catch (e: any) {
        setError(e.message || "Failed to load report formats"); setLoading(false);
      }
    })();
    fetch("/api/manager/categories").then((r) => r.json()).then((j) => j.success && setCategories(j.data.map((c: any) => ({ id: c.id, name: c.name })))).catch(() => {});
    fetch("/api/manager/types").then((r) => r.json()).then((j) => j.success && setTypes([...new Set<string>(j.data.map((t: any) => String(t.name)))].sort())).catch(() => {});
  }, [load]);

  const paramById = useMemo(() => new Map((detail?.parameters ?? []).map((p) => [p.id, p])), [detail]);

  const patchRow = (id: string, patch: Partial<RowCfg>) => {
    setCfg((c) => (c ? { ...c, rows: c.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : c));
    setDirty(true);
  };
  const patchConst = (k: string, v: number) => { setCfg((c) => (c ? { ...c, constants: c.constants.map((x) => (x.key === k ? { ...x, value: v } : x)) } : c)); setDirty(true); };
  const patchStd = (k: string, v: number) => { setCfg((c) => (c ? { ...c, standards: c.standards.map((x) => (x.key === k ? { ...x, value: v } : x)) } : c)); setDirty(true); };

  // parameters that two rows of the same block would read at once
  const duplicates = useMemo(() => {
    const seen = new Map<string, string>(); const bad = new Set<string>();
    for (const r of cfg?.rows ?? []) {
      if (!r.parameterId) continue;
      const k = `${r.block}|${r.custom ? r.locLabel ?? "" : ""}|${r.idx ?? 0}|${r.parameterId}`;
      if (seen.has(k)) { bad.add(r.id); bad.add(seen.get(k)!); } else seen.set(k, r.id);
    }
    return bad;
  }, [cfg]);

  const displayLabel = (r: RowCfg) => {
    if (r.label && r.label.trim()) return formatChem(r.label.trim());
    const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
    if (p) return autoLabel(p.name, p.unit);
    return r.custom ? "" : r.templateLabel;
  };
  // link every unlinked built-in row to the parameter with the same name (long name or the short name in brackets)
  const autoLink = () => {
    if (!cfg || !detail) return;
    const used = new Set(cfg.rows.filter((r) => r.parameterId).map((r) => `${r.block}|${r.idx ?? 0}|${r.parameterId}`));
    let n = 0;
    const rows = cfg.rows.map((r) => {
      if (r.custom || r.parameterId || r.formula || r.eff || ["sludge", "flow", "anoxic"].includes(r.block)) return r;
      const hit = matchRowParameter(r as any, detail.parameters);
      const k = hit ? `${r.block}|${r.idx ?? 0}|${hit.id}` : "";
      if (!hit || used.has(k)) return r;
      used.add(k);
      const c = { ...r }; linkRow(c as any, hit); n++;
      return c;
    });
    setCfg({ ...cfg, rows });
    if (n) setDirty(true);
    setNotice(n ? `Linked ${n} row${n > 1 ? "s" : ""} to their parameters. Check them, then press Save changes.` : "Nothing more to link: every row that has a matching parameter is already linked.");
  };
  const unlinkedCount = (cfg?.rows ?? []).filter((r) => !r.custom && !r.parameterId && !r.formula && !r.eff && !["sludge", "flow", "anoxic"].includes(r.block)).length;
  const addCustom = () => {
    const id = `custom.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    setCfg((c) => (c ? { ...c, rows: [...c.rows, { id, row: 0, block: "custom", templateLabel: "Additional parameter", labelCell: "B", label: null, parameterId: null, keys: [], custom: true, locLabel: "" }] } : c));
    setNewIds((n) => [...n, id]); setDirty(true); setEditing(id);
  };
  const removeCustom = (id: string) => {
    if (!window.confirm("Delete this row from the report?")) return;
    setCfg((c) => (c ? { ...c, rows: c.rows.filter((r) => r.id !== id) } : c));
    if (newIds.includes(id)) setNewIds((n) => n.filter((x) => x !== id)); else setRemoved((x) => [...x, id]);
    setDirty(true); setEditing(null);
  };
  const incomplete = useMemo(() => (cfg?.rows ?? []).some((r) => r.custom && (!r.parameterId || !r.locLabel)), [cfg]);

  // formula text with the constants as editable yellow cells
  const renderFormula = (f: string) => {
    const nameOf = (id: string) => { const x = cfg?.rows.find((r) => r.id === id); return x ? (displayLabel(x) || x.templateLabel).replace(/\s*\(.*?\)\s*$/, "") : id; };
    return (
      <span className="font-mono text-[11px] text-indigo-800 flex flex-wrap items-center gap-x-1 gap-y-0.5">
        <span>=</span>
        {f.split(/(\{[^}]+\})/g).filter(Boolean).map((t, i) => {
          const m = t.match(/^\{([^}]+)\}$/);
          if (!m) return <span key={i}>{t}</span>;
          const c = cfg?.constants.find((x) => x.key === m[1]);
          if (c) return (
            <input key={i} type="number" step="any" title={`${c.label}${c.help ? " — " + c.help : ""}`}
              className="w-16 rounded border border-amber-300 bg-amber-100 px-1 py-0.5 text-center text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={Number.isFinite(c.value) ? c.value : ""} onChange={(e) => patchConst(c.key, e.target.value === "" ? NaN : Number(e.target.value))} />
          );
          return <span key={i} className="rounded bg-white/80 border border-indigo-200 px-1">{nameOf(m[1])}</span>;
        })}
      </span>
    );
  };

  const save = async () => {
    if (!cfg || !detail) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/manager/report-formats?key=${encodeURIComponent(detail.key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: cfg.rows.filter((r) => !newIds.includes(r.id)).map((r) => ({ id: r.id, parameterId: r.parameterId, label: r.label, hidden: !!r.hidden, ...(r.custom ? { locLabel: r.locLabel } : {}) })),
          addRows: cfg.rows.filter((r) => newIds.includes(r.id)).map((r) => ({ id: r.id, parameterId: r.parameterId, locLabel: r.locLabel, label: r.label })),
          removeRows: removed,
          constants: cfg.constants.map((c) => ({ key: c.key, value: Number(c.value) })),
          standards: cfg.standards.map((c) => ({ key: c.key, value: Number(c.value) })),
          options: { hideEmptyRows: cfg.hideEmptyRows, dateOffsetDays: Number(cfg.dateOffsetDays) },
          newVersion: asNewVersion, effectiveFrom, note,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Save failed");
      setNotice(asNewVersion ? `Saved as version ${j.version} (effective from ${effectiveFrom}).` : `Changes saved to version ${j.version}.`);
      setAsNewVersion(false);
      await load(detail.key);
    } catch (e: any) {
      setError(e.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const post = async (body: any, ok: string) => {
    if (!detail) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/manager/report-formats?key=${encodeURIComponent(detail.key)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Action failed");
      setNotice(`${ok} (version ${j.version}).`);
      await load(detail.key);
    } catch (e: any) {
      setError(e.message || "Action failed");
    } finally {
      setSaving(false);
    }
  };

  const resetDefault = () => {
    if (!window.confirm("Reset this report to the default layout?\n\nA NEW version is created from the built-in format. Your earlier versions stay in the history.")) return;
    post({ action: "reset", effectiveFrom }, "Reset to default");
  };

  const exportNow = async () => {
    setExporting(true); setError("");
    try {
      const res = await fetch(`/api/manager/reports/export?month=${exMonth}&categoryId=${encodeURIComponent(exCat)}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Export failed"); }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const name = cd.match(/filename="([^"]+)"/)?.[1] || `Daily_testing_records_${exMonth}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e.message || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const rowsByBlock = useMemo(() => {
    const m = new Map<string, RowCfg[]>();
    for (const r of cfg?.rows ?? []) m.set(r.block, [...(m.get(r.block) ?? []), r]);
    // built-in rows sort by worksheet row; additional rows keep the order they were added in
    return BLOCK_ORDER.filter((b) => m.has(b)).map((b) => ({ block: b, rows: b === "custom" ? m.get(b)! : m.get(b)!.sort((a, c) => a.row - c.row) }));
  }, [cfg]);

  const tabs: { id: Tab; label: string; Icon: typeof Table2 }[] = [
    { id: "sheet", label: "Report sheet", Icon: Table2 },
    { id: "versions", label: "Versions", Icon: History },
    { id: "export", label: "Preview & Export", Icon: Eye },
  ];

  return (
    <div className="space-y-5 pb-24">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
          <FileSpreadsheet className="text-blue-600" size={22} /> Manage Report Formats
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          Edit the report like an Excel sheet: pick the parameter of each row, rename labels, change formula constants and add new parameter rows.
          Rows follow the parameter itself, so renaming a parameter in Parameter Management updates the report automatically.
        </p>
      </div>

      {formats.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {formats.map((f) => (
            <button key={f.key} className={`${btn} ${f.key === key ? "!bg-blue-600 !text-white" : ""}`} onClick={() => { setKey(f.key); load(f.key); }}>
              {f.name}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-300/60 bg-red-50/80 px-4 py-3 text-xs text-red-700">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-300/60 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-700">
          <Check size={15} className="mt-0.5 flex-shrink-0" /> <span>{notice}</span>
        </div>
      )}

      {loading && (
        <div className={`${glass} rounded-3xl p-10 flex items-center justify-center gap-2 text-sm text-slate-600`}>
          <Loader2 className="animate-spin" size={18} /> Loading report format…
        </div>
      )}

      {!loading && detail && cfg && (
        <>
          <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="text-sm font-bold text-slate-800">{detail.name}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Version {detail.version} · effective from {fmtDate(detail.effectiveFrom)}
                {detail.note ? ` · ${detail.note}` : ""}
              </p>
            </div>
            <button className={btn} onClick={resetDefault} disabled={saving}>
              <RotateCcw size={14} /> Reset to default
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {tabs.map(({ id, label, Icon }) => (
              <button key={id} onClick={() => setTab(id)} className={`${btn} ${tab === id ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          {/* ---------------- SHEET (Excel-like grid) ---------------- */}
          {tab === "sheet" && (
            <div className="space-y-4">
              {helpOpen && (
                <div className="flex items-start gap-3 rounded-2xl border border-blue-200/70 bg-blue-50/80 px-4 py-3 text-xs text-slate-700">
                  <Info size={16} className="mt-0.5 flex-shrink-0 text-blue-600" />
                  <ol className="flex-1 list-decimal pl-4 space-y-0.5">
                    <li>Click a <b>Parameter</b> cell → search and pick the parameter, or type a new label.</li>
                    <li>Click <b>Add parameter row</b> at the bottom to print one more parameter.</li>
                    <li>Press <b>Save changes</b>. Use <b>Preview &amp; Export</b> to check it with real data.</li>
                    <li>Names are stored as plain text (S^2-) and printed properly (S²⁻) in the report.</li>
                  </ol>
                  <button type="button" onClick={() => setHelpOpen(false)} className="p-1 rounded-lg hover:bg-blue-100 cursor-pointer" aria-label="Close help"><X size={14} /></button>
                </div>
              )}
              <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-center gap-x-6 gap-y-3`}>
                <button type="button" className={btn} onClick={autoLink} title="Link every row that is not linked yet to the parameter with the same name">
                  <Wand2 size={14} /> Auto-link parameters{unlinkedCount ? ` (${unlinkedCount} not linked)` : ""}
                </button>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" className="h-4 w-4" checked={showDays} onChange={(e) => setShowDays(e.target.checked)} />
                  <span><b>Show day columns</b> (preview of the sheet layout)</span>
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={cfg.hideEmptyRows} onChange={(e) => { setCfg({ ...cfg, hideEmptyRows: e.target.checked }); setDirty(true); }} />
                  <span><b>Hide rows with no data</b> in the month</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <span><b>Disinfection date</b> = test day +</span>
                  <input type="number" className={`${field} !w-16 !min-h-[34px]`} min={-5} max={5} value={cfg.dateOffsetDays}
                    onChange={(e) => { setCfg({ ...cfg, dateOffsetDays: Number(e.target.value) }); setDirty(true); }} />
                  <span>day(s)</span>
                </label>
              </div>

              <div className={`${glass} rounded-3xl overflow-hidden`}>
                <div className="px-4 sm:px-5 py-2.5 border-b border-white/60 bg-white/30 text-[11px] text-slate-600">
                  Click a <b>Parameter</b> cell to pick the parameter or rename the label. Click a <span className="rounded bg-amber-100 px-1 border border-amber-300">yellow</span> number to edit a constant.
                  Day cells are filled from test records when the report is exported.
                </div>
                {dirty && <div className="px-4 sm:px-5 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800 font-semibold">You have unsaved changes{incomplete ? " — finish the highlighted new row first (choose a test unit and a parameter)." : "."}</div>}
                <div className="overflow-auto max-h-[70vh]" onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }}>
                  <table className="text-xs border-separate border-spacing-0 min-w-full">
                    <thead className="sticky top-0 z-20">
                      <tr className="bg-slate-100 text-slate-600 text-[11px]">
                        <th className={`${thCell} sticky left-0 z-30 bg-slate-100 min-w-[130px] w-[130px]`}>Location</th>
                        <th className={`${thCell} sticky left-[130px] z-30 bg-slate-100 min-w-[250px] w-[250px]`}>Parameter</th>
                        <th className={`${thCell} min-w-[56px] w-[56px] text-center`}>Tank</th>
                        <th className={`${thCell} min-w-[230px]`}>Formula</th>
                        {showDays && DAYS.map((d) => <th key={d} className={`${thCell} min-w-[34px] w-[34px] text-center`}>{d}</th>)}
                        <th className={`${thCell} min-w-[64px] text-center bg-blue-50`}>Average</th>
                        <th className={`${thCell} min-w-[52px] text-center bg-blue-50`}>Min</th>
                        <th className={`${thCell} min-w-[52px] text-center bg-blue-50`}>Max</th>
                        <th className={`${thCell} min-w-[64px] text-center`} />
                      </tr>
                    </thead>
                    <tbody>
                      {rowsByBlock.map(({ block, rows }) =>
                        rows.map((r, idx) => {
                          const calc = !!r.formula || !!r.eff;
                          const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
                          const missing = !!r.parameterId && !p;
                          const label = displayLabel(r);
                          const dup = duplicates.has(r.id);
                          const pTank = p ? splitSample(p.name).idx : undefined; // undefined = no "1"/"2" ending = fine for both tanks
                          const tankMismatch = !!r.idx && !!p && pTank !== undefined && pTank !== r.idx;
                          const bad = missing || dup || tankMismatch || (!!r.custom && (!r.parameterId || !r.locLabel));
                          const isOpen = editing === r.id;
                          const bg = r.hidden ? "bg-slate-50 text-slate-400" : calc ? "bg-indigo-50/60" : "bg-white";
                          return (
                            <tr key={r.id} className={r.hidden ? "opacity-60" : ""}>
                              {(block === "custom" || idx === 0) && (
                                <td rowSpan={block === "custom" ? 1 : rows.length}
                                  className={`${tdCell} sticky left-0 z-10 bg-slate-50 font-semibold text-slate-700 align-middle`}>
                                  {block === "custom" ? (r.locLabel || <span className="text-red-500 font-normal">choose unit</span>) : BLOCK_TITLES[block] ?? block}
                                </td>
                              )}
                              <td className={`${tdCell} sticky left-[130px] z-10 ${bg} ${bad ? "!border-red-400 bg-red-50" : ""} relative`}>
                                <button type="button" className="w-full text-left px-2 py-1.5 cursor-pointer hover:bg-blue-50/70 min-h-[32px]" onClick={() => { setPSearch(""); setEditing(isOpen ? null : r.id); }} title="Click to edit">
                                  <span className="block truncate max-w-[230px]">{label || <i className="text-slate-400">— not set —</i>}</span>
                                  {(p || missing) ? <span className={`block text-[10px] truncate max-w-[230px] ${tankMismatch ? "text-red-600" : "text-slate-400"}`}>{missing ? "deleted parameter" : tankMismatch ? `linked: ${formatChem(p!.name)} — this is Tank ${pTank}, not Tank ${r.idx}` : `linked: ${formatChem(p!.name)}`}</span>
                                    : !calc && !r.custom && !["sludge", "flow", "anoxic"].includes(r.block) ? <span className="block text-[10px] text-amber-600">not linked (matched by name)</span> : null}
                                </button>
                                {isOpen && (
                                  <>
                                    <div className="fixed inset-0 z-40" onClick={() => setEditing(null)} />
                                    <div className="absolute left-0 top-full z-50 w-[300px] rounded-2xl border border-blue-200 bg-white shadow-2xl p-3 space-y-2.5 text-xs">
                                      {r.custom && (
                                        <label className="block">
                                          <span className="font-semibold text-slate-700">Test unit (where the sample is taken)</span>
                                          <select className={`${field} mt-1`} value={r.locLabel ?? ""} onChange={(e) => patchRow(r.id, { locLabel: e.target.value })}>
                                            <option value="">— choose —</option>
                                            {types.map((t) => <option key={t} value={t}>{t}</option>)}
                                          </select>
                                        </label>
                                      )}
                                      {!calc && !["sludge", "flow", "anoxic"].includes(r.block) && (
                                        <div>
                                          <span className="font-semibold text-slate-700">Parameter</span>
                                          <div className="relative mt-1">
                                            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                            <input autoFocus className={`${field} !pl-8`} placeholder="Type to search… (e.g. sulfide, COD)" value={pSearch} onChange={(e) => setPSearch(e.target.value)} />
                                          </div>
                                          <div className={`mt-1.5 max-h-44 overflow-y-auto rounded-xl border bg-white ${dup || missing ? "border-red-400" : "border-slate-200"}`}>
                                            {!r.custom && (
                                              <button type="button" onClick={() => patchRow(r.id, { parameterId: null })}
                                                className={`w-full text-left px-3 py-1.5 text-[11px] hover:bg-slate-50 cursor-pointer ${!r.parameterId ? "font-semibold text-blue-700" : "text-slate-500"}`}>
                                                {r.keys.length ? "Not linked (matched by name)" : "Not linked"}
                                              </button>
                                            )}
                                            {missing && <div className="px-3 py-1.5 text-[11px] text-red-600">The linked parameter was deleted. Pick another one.</div>}
                                            {detail.parameters
                                              .filter((x) => !pSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(pSearch.trim().toLowerCase()))
                                              .map((x) => (
                                                <button key={x.id} type="button" onClick={() => patchRow(r.id, { parameterId: x.id })}
                                                  className={`w-full text-left px-3 py-1.5 text-[12px] hover:bg-blue-50 cursor-pointer flex items-center justify-between gap-2 ${r.parameterId === x.id ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-700"}`}>
                                                  <span className="truncate">{formatChem(x.name)}</span>
                                                  {x.unit && <span className="text-[10px] text-slate-400 flex-shrink-0">{formatChem(x.unit, "unit")}</span>}
                                                </button>
                                              ))}
                                            {detail.parameters.length > 0 && !detail.parameters.some((x) => !pSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(pSearch.trim().toLowerCase())) && (
                                              <div className="px-3 py-2 text-[11px] text-slate-500">No parameter matches &quot;{pSearch}&quot;.</div>
                                            )}
                                          </div>
                                          {dup && <span className="text-[10px] text-red-600">Another row already uses this parameter here.</span>}
                                          {r.idx && <span className="block text-[10px] text-slate-500">This row is Tank {r.idx}. You can link the same parameter (e.g. TSS) to both tank rows: the technician chooses Tank 1 / Tank 2 when entering the test.</span>}
                                        </div>
                                      )}
                                      {["sludge", "flow", "anoxic"].includes(r.block) && <p className="text-[11px] text-slate-500">This row is matched by unit / name automatically.</p>}
                                      {r.labelCell ? (
                                        <label className="block">
                                          <span className="font-semibold text-slate-700">Label printed in the report</span>
                                          <input className={`${field} mt-1`} value={r.label ?? ""} maxLength={120}
                                            placeholder={p ? `Follows parameter: ${autoLabel(p.name, p.unit)}` : r.templateLabel}
                                            onChange={(e) => patchRow(r.id, { label: e.target.value || null })} />
                                          <span className="block text-[10px] text-slate-500">Empty = parameter name + unit (follows renames). Type S^2- for S²⁻, NO3 for NO₃, m^3 for m³.</span>
                                          <span className="mt-1 block rounded-lg bg-slate-50 border border-slate-200 px-2 py-1 text-[12px] text-slate-700">Prints as: <b>{displayLabel(r) || "—"}</b></span>
                                        </label>
                                      ) : <p className="text-[11px] text-slate-500">The label of this row is fixed by the template.</p>}
                                      <div className="flex justify-end"><button type="button" className={btn} onClick={() => setEditing(null)}>Done</button></div>
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className={`${tdCell} text-center font-semibold align-middle ${r.idx ? (tankMismatch ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-700") : "bg-white text-slate-300"}`}>
                                {r.idx ? `Tank ${r.idx}` : "—"}
                              </td>
                              <td className={`${tdCell} ${calc ? "bg-indigo-50/60" : "bg-white"} px-2 py-1 align-middle`}>
                                {r.formula ? renderFormula(r.formula) : r.eff ? (
                                  <span className="text-[11px] text-indigo-700 font-mono">= (in − out) / in × 100</span>
                                ) : <span className="text-slate-300">—</span>}
                              </td>
                              {showDays && DAYS.map((d) => <td key={d} className={`${tdCell} text-center text-slate-300 ${bg}`}>{d === 1 && r.hidden ? "hidden" : "·"}</td>)}
                              {[0, 1, 2].map((k) => <td key={k} className={`${tdCell} text-center text-slate-300 bg-blue-50/40`}>·</td>)}
                              <td className={`${tdCell} text-center whitespace-nowrap`}>
                                <button type="button" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" title={r.hidden ? "Show row" : "Hide row"} onClick={() => patchRow(r.id, { hidden: !r.hidden })}>
                                  {r.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                                {r.custom && (
                                  <button type="button" className="p-1.5 rounded-lg hover:bg-red-50 text-red-500 cursor-pointer" title="Delete row" onClick={() => removeCustom(r.id)}>
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                      <tr>
                        <td className={`${tdCell} sticky left-0 z-10 bg-slate-50 font-semibold text-slate-700`}>Additional</td>
                        <td colSpan={6 + (showDays ? DAYS.length : 0)} className={`${tdCell} px-2 py-2`}>
                          <button type="button" className={btnPrimary} onClick={addCustom}>
                            <Plus size={14} /> Add parameter row
                          </button>
                          <span className="ml-3 text-[11px] text-slate-500">New rows are printed in an &quot;Additional parameters&quot; table under the charts. Existing rows never move.</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={`${glass} rounded-3xl overflow-hidden`}>
                <div className="px-4 sm:px-5 py-2.5 border-b border-white/60 bg-white/30">
                  <p className="text-sm font-bold text-slate-800">Chart data table (standard lines)</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="text-xs border-separate border-spacing-0">
                    <thead><tr className="bg-slate-100 text-[11px] text-slate-600">
                      {cfg.standards.map((s) => <th key={s.key} className={`${thCell} min-w-[120px]`}>{s.label}</th>)}
                    </tr></thead>
                    <tbody><tr>
                      {cfg.standards.map((s) => (
                        <td key={s.key} className={`${tdCell} p-0`}>
                          <input type="number" step="any" className="w-full px-2 py-2 bg-amber-50 text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                            value={Number.isFinite(s.value) ? s.value : ""} onChange={(e) => patchStd(s.key, e.target.value === "" ? NaN : Number(e.target.value))} />
                        </td>
                      ))}
                    </tr></tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ---------------- VERSIONS ---------------- */}
          {tab === "versions" && (
            <div className={`${glass} rounded-3xl overflow-hidden`}>
              <div className="px-4 sm:px-5 py-3 border-b border-white/60 bg-white/30">
                <p className="text-sm font-bold text-slate-800">Version history</p>
                <p className="text-[11px] text-slate-600">A month is exported with the version in force at the end of that month.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] text-slate-500">
                      <th className="px-4 py-2">Version</th><th className="px-4 py-2">Effective from</th>
                      <th className="px-4 py-2">Note</th><th className="px-4 py-2">Saved by</th><th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {detail.versions.map((v) => (
                      <tr key={v.id} className="border-t border-white/50">
                        <td className="px-4 py-2 font-semibold text-slate-800">v{v.version}{v.version === detail.version ? " (current)" : ""}</td>
                        <td className="px-4 py-2 tabular-nums">{fmtDate(v.effectiveFrom)}</td>
                        <td className="px-4 py-2 text-slate-600">{v.note || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{v.createdBy || "—"}</td>
                        <td className="px-4 py-2 text-right">
                          {v.version !== detail.version && (
                            <button className={btn} disabled={saving} onClick={() => window.confirm(`Copy version ${v.version} forward as a new version?`) && post({ action: "restore", versionId: v.id }, `Restored version ${v.version}`)}>
                              Restore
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

          {/* ---------------- EXPORT ---------------- */}
          {tab === "export" && (
            <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-4`}>
              <p className="text-xs text-slate-600">
                Generate the workbook with <b>real data</b> to check the layout. Save your changes first, the export uses the saved format.
                {dirty && <span className="text-amber-700 font-semibold"> You have unsaved changes.</span>}
              </p>
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Month</span>
                  <select className={`${field} mt-1`} value={exMonth} onChange={(e) => setExMonth(e.target.value)}>
                    {monthOptions.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Test category</span>
                  <select className={`${field} mt-1`} value={exCat} onChange={(e) => setExCat(e.target.value)}>
                    <option value="all">All categories</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              </div>
              <button className={btnPrimary} onClick={exportNow} disabled={exporting || !exMonth}>
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export Excel
              </button>
            </div>
          )}

          {/* ---------------- SAVE BAR ---------------- */}
          {tab === "sheet" && (
            <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-end gap-4 sticky bottom-3 z-20`}>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" className="h-4 w-4" checked={asNewVersion} onChange={(e) => setAsNewVersion(e.target.checked)} />
                <span><b>Save as a new version</b> (keeps the old one for earlier months)</span>
              </label>
              {asNewVersion && (
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-700">Effective from</span>
                  <input type="date" className={`${field} mt-0.5`} value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
                </label>
              )}
              <label className="block flex-1 min-w-[180px]">
                <span className="text-[11px] font-semibold text-slate-700">Note (optional)</span>
                <input className={`${field} mt-0.5`} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="What changed?" />
              </label>
              <button className={btnPrimary} onClick={save} disabled={saving || !dirty || duplicates.size > 0 || incomplete}>
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save changes
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}