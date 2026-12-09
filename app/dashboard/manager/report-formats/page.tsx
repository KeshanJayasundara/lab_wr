"use client";

import { autoLabel } from "@/lib/reportFormatConfig";
import { matchRowParameter, linkRow, splitSample, normName, shortKeys, tankFromUnitName, isOrpKey } from "@/lib/paramMatch";
import { formatChem } from "@/lib/chemFormat";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import QuotationFormatEditor from "./QuotationFormatEditor";
import MicrobeFormatEditor from "./MicrobeFormatEditor";
import { QUOTATION_KEY } from "@/lib/quotationFormat";
import { MICROBE_REPORT_KEY } from "@/lib/microbeReportFormat";
import { Microscope, Receipt, Wand2, Search, Info, X, FileSpreadsheet, Download, Loader2, Check, AlertTriangle, RotateCcw, Save, History, Table2, Eye, EyeOff, Plus, Trash2, Undo2, Link2, Link2Off, Calculator } from "lucide-react";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";
const field =
  "w-full px-3 py-2 min-h-[40px] rounded-xl border border-white/70 bg-white/60 backdrop-blur-xl text-base sm:text-xs text-slate-800 shadow-sm transition-all hover:bg-white/85 hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:bg-white/90 disabled:opacity-60 disabled:cursor-not-allowed";
const btn =
  "inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-white/70 bg-white/60 text-slate-700 hover:bg-white/90 shadow-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[40px] rounded-full text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed";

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
  blocks: { key: string; title: string; locPattern: string }[]; rows: RowCfg[]; constants: Constant[]; standards: Standard[];
};
type Version = { id: string; version: number; effectiveFrom: string; note: string | null; createdBy: string | null; createdAt: string };
type Detail = {
  key: string; name: string; description: string | null; version: number; effectiveFrom: string; note: string | null;
  config: Cfg; versions: Version[]; parameters: Param[]; assigned?: { unit: string; parameter: string }[];
};
type FormatItem = { key: string; name: string; description: string | null; latestVersion: number };
type Filter = "all" | "issues" | "unlinked";

const BLOCK_TITLES: Record<string, string> = {
  balance: "Balance Tank", disinfection: "Disinfection Tank", anoxic: "Anoxic Tank", aeration: "Aeration tank",
  sediment: "Sedimentation Tank", sludge: "Sludge Tank", flow: "Flow rate", efficiency: "Daily Efficiency (calculated)", custom: "Additional parameters",
};
const BLOCK_ORDER = ["balance", "disinfection", "anoxic", "aeration", "sediment", "sludge", "flow", "efficiency", "custom"];
const AUTO_BLOCKS = ["sludge", "flow", "anoxic"]; // matched by unit / name automatically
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

const DAILY = "daily-testing"; // key of the Daily Testing format (the other tab is the Private Sample / quotation format)

export default function ManageReportFormatsPage() {
  const [formats, setFormats] = useState<FormatItem[]>([]);
  const [key, setKey] = useState("");
  const isQ = key === QUOTATION_KEY; // the Private Sample (billing) tab is open
  const isM = key === MICROBE_REPORT_KEY; // the Microorganism tab is open
  const isOther = isQ || isM; // tabs that have their own editor (everything below the tabs is for Daily Testing)
  const [qDirty, setQDirty] = useState(false); // unsaved changes in the Private Sample editor
  const [mDirty, setMDirty] = useState(false); // unsaved changes in the Microorganism editor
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
  const [filter, setFilter] = useState<Filter>("all");
  const [rowQuery, setRowQuery] = useState("");

  // "Add parameter" dialog
  const [addOpen, setAddOpen] = useState(false);
  const [addUnit, setAddUnit] = useState("");
  const [addParam, setAddParam] = useState("");
  const [addSearch, setAddSearch] = useState("");
  const [addLabel, setAddLabel] = useState("");
  const [flashId, setFlashId] = useState<string | null>(null);

  const [asNewVersion, setAsNewVersion] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [note, setNote] = useState("");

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
      if (!res.ok || !j.success) throw new Error(j.error || "Could not load the report format. Refresh the page and try again.");
      setDetail(j.data); setCfg(j.data.config); setDirty(false); setNote(""); setNewIds([]); setRemoved([]); setEditing(null);
    } catch (e: any) {
      setError(e.message || "Could not load the report format.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/manager/report-formats", { cache: "no-store" });
        const j = await res.json();
        if (!res.ok || !j.success) throw new Error(j.error || "Could not load the report formats.");
        setFormats(j.data);
        const first = j.data.find((f: FormatItem) => f.key === DAILY) ?? j.data.find((f: FormatItem) => f.key !== QUOTATION_KEY && f.key !== MICROBE_REPORT_KEY);
        if (first) { setKey(first.key); await load(first.key); } else setLoading(false);
      } catch (e: any) {
        setError(e.message || "Could not load the report formats."); setLoading(false);
      }
    })();
    fetch("/api/manager/categories").then((r) => r.json()).then((j) => j.success && setCategories(j.data.map((c: any) => ({ id: c.id, name: c.name })))).catch(() => {});
    fetch("/api/manager/types").then((r) => r.json()).then((j) => j.success && setTypes([...new Set<string>(j.data.map((t: any) => String(t.name)))].sort())).catch(() => {});
  }, [load]);

  // success messages disappear on their own
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(t);
  }, [notice]);

  // browser warning when leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const paramById = useMemo(() => new Map((detail?.parameters ?? []).map((p) => [p.id, p])), [detail]);

  // Sludge / Flow / Anoxic rows are not linked by hand: find the assigned parameter they read, so it can be shown
  const autoSource = (r: RowCfg) =>
    (detail?.assigned ?? []).find((a) => {
      const keys = [normName(a.parameter), splitSample(a.parameter).base, ...shortKeys(a.parameter)];
      if (r.block === "flow") return /flow/i.test(a.parameter);
      if (r.block === "sludge") return /sludge/i.test(a.unit) && keys.some((k) => /tss|suspendedsolids/.test(k));
      const tank = r.id === "anx.t2" ? 2 : 1;
      return /anoxic/i.test(a.unit) && (tankFromUnitName(a.unit) ?? tank) === tank && keys.some(isOrpKey);
    });

  const patchRow = (id: string, patch: Partial<RowCfg>) => {
    setCfg((c) => (c ? { ...c, rows: c.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : c));
    setDirty(true);
  };
  const patchConst = (k: string, v: number) => { setCfg((c) => (c ? { ...c, constants: c.constants.map((x) => (x.key === k ? { ...x, value: v } : x)) } : c)); setDirty(true); };
  const patchStd = (k: string, v: number) => { setCfg((c) => (c ? { ...c, standards: c.standards.map((x) => (x.key === k ? { ...x, value: v } : x)) } : c)); setDirty(true); };

  const duplicates = useMemo(() => {
    const seen = new Map<string, string>(); const bad = new Set<string>();
    for (const r of cfg?.rows ?? []) {
      if (!r.parameterId) continue;
      const k = `${r.block}|${r.custom ? r.locLabel ?? "" : ""}|${r.idx ?? 0}|${r.parameterId}`;
      if (seen.has(k)) { bad.add(r.id); bad.add(seen.get(k)!); } else seen.set(k, r.id);
    }
    return bad;
  }, [cfg]);

  const isCalc = (r: RowCfg) => !!r.formula || !!r.eff;
  const isAuto = (r: RowCfg) => AUTO_BLOCKS.includes(r.block);
  const needsLink = (r: RowCfg) => !r.custom && !isCalc(r) && !isAuto(r);

  const displayLabel = (r: RowCfg) => {
    if (r.label && r.label.trim()) return formatChem(r.label.trim());
    const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
    if (p) return autoLabel(p.name, p.unit);
    return r.custom ? "" : r.templateLabel;
  };

  // one place that decides what is wrong with a row (used by the table, the filter and the save bar)
  const rowIssue = useCallback((r: RowCfg): string | null => {
    const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
    if (r.parameterId && !p) return "The linked parameter was deleted. Pick another one.";
    if (duplicates.has(r.id)) return "Another row in this table already uses this parameter.";
    const pTank = p ? splitSample(p.name).idx : undefined;
    if (r.idx && p && pTank !== undefined && pTank !== r.idx) return `This is Tank ${r.idx}, but the linked parameter is for Tank ${pTank}.`;
    if (r.custom && !r.locLabel) return "Choose a test unit.";
    if (r.custom && !r.parameterId) return "Choose a parameter.";
    return null;
  }, [paramById, duplicates]);

  const issueCount = useMemo(() => (cfg?.rows ?? []).filter((r) => rowIssue(r)).length, [cfg, rowIssue]);
  const unlinkedCount = (cfg?.rows ?? []).filter((r) => needsLink(r) && !r.parameterId).length;
  const badNumbers = useMemo(
    () => [...(cfg?.constants ?? []), ...(cfg?.standards ?? [])].filter((x) => !Number.isFinite(x.value)).length,
    [cfg]
  );

  // why the Save button is disabled (shown in plain words instead of a silently greyed-out button)
  const blockers = useMemo(() => {
    const b: string[] = [];
    if (issueCount) b.push(`Fix ${issueCount} row${issueCount > 1 ? "s" : ""} marked in red`);
    if (badNumbers) b.push(`Fill in ${badNumbers} empty yellow number${badNumbers > 1 ? "s" : ""}`);
    return b;
  }, [issueCount, badNumbers]);

  const autoLink = () => {
    if (!cfg || !detail) return;
    const used = new Set(cfg.rows.filter((r) => r.parameterId).map((r) => `${r.block}|${r.idx ?? 0}|${r.parameterId}`));
    let n = 0;
    const rows = cfg.rows.map((r) => {
      if (!needsLink(r) || r.parameterId) return r;
      const hit = matchRowParameter(r as any, detail.parameters);
      const k = hit ? `${r.block}|${r.idx ?? 0}|${hit.id}` : "";
      if (!hit || used.has(k)) return r;
      used.add(k);
      const c = { ...r }; linkRow(c as any, hit); n++;
      return c;
    });
    setCfg({ ...cfg, rows });
    if (n) setDirty(true);
    setNotice(n ? `Linked ${n} row${n > 1 ? "s" : ""} to matching parameters. Check them, then press Save changes.` : "Nothing to link. Every row with a matching parameter is already linked.");
  };

  const openAdd = () => { setEditing(null); setAddParam(""); setAddSearch(""); setAddLabel(""); setAddOpen(true); };
  const closeAdd = () => setAddOpen(false);
  const addDup = !!cfg && !!addUnit && !!addParam && cfg.rows.some((r) => r.custom && r.locLabel === addUnit && r.parameterId === addParam);
  const addParamObj = addParam ? paramById.get(addParam) : undefined;
  const addPreview = addLabel.trim() ? formatChem(addLabel.trim()) : addParamObj ? autoLabel(addParamObj.name, addParamObj.unit) : "";
  const canAdd = !!addUnit && !!addParam && !addDup;
  const confirmAdd = (another: boolean) => {
    if (!canAdd) return;
    const id = `custom.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    setFilter("all"); setRowQuery("");
    setCfg((c) => (c ? { ...c, rows: [...c.rows, { id, row: 0, block: "custom", templateLabel: "Additional parameter", labelCell: "B", label: addLabel.trim() || null, parameterId: addParam, keys: [], custom: true, locLabel: addUnit }] } : c));
    setNewIds((n) => [...n, id]); setDirty(true);
    setNotice(`Added "${addPreview}" under ${addUnit}. Press Save changes to keep it.`);
    setFlashId(id);
    setTimeout(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
    setTimeout(() => setFlashId((f) => (f === id ? null : f)), 3500);
    if (another) { setAddParam(""); setAddSearch(""); setAddLabel(""); } else setAddOpen(false);
  };
  const removeCustom = (id: string) => {
    if (!window.confirm("Delete this row from the report?")) return;
    setCfg((c) => (c ? { ...c, rows: c.rows.filter((r) => r.id !== id) } : c));
    if (newIds.includes(id)) setNewIds((n) => n.filter((x) => x !== id)); else setRemoved((x) => [...x, id]);
    setDirty(true); setEditing(null);
  };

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
            <input key={i} type="number" step="any" aria-label={c.label} title={`${c.label}${c.help ? " — " + c.help : ""}`}
              className={`w-16 rounded border px-1 py-0.5 text-center text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 ${Number.isFinite(c.value) ? "border-amber-300 bg-amber-100" : "border-red-400 bg-red-50"}`}
              value={Number.isFinite(c.value) ? c.value : ""} onChange={(e) => patchConst(c.key, e.target.value === "" ? NaN : Number(e.target.value))} />
          );
          return <span key={i} className="rounded bg-white/80 border border-indigo-200 px-1">{nameOf(m[1])}</span>;
        })}
      </span>
    );
  };

  const save = useCallback(async () => {
    if (!cfg || !detail || saving || !dirty || blockers.length) return;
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
      if (!res.ok || !j.success) throw new Error(j.error || "Save failed. Your changes are still here, so try again.");
      const msg = asNewVersion ? `Saved as version ${j.version}, effective from ${effectiveFrom}.` : `Saved to version ${j.version}.`;
      setAsNewVersion(false);
      await load(detail.key);
      setNotice(msg);
    } catch (e: any) {
      setError(e.message || "Save failed. Your changes are still here, so try again.");
    } finally {
      setSaving(false);
    }
  }, [cfg, detail, saving, dirty, blockers, newIds, removed, asNewVersion, effectiveFrom, note, load]);

  // Ctrl/Cmd + S saves
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [save]);

  const discard = () => {
    if (!detail) return;
    if (!window.confirm("Discard all unsaved changes?")) return;
    setNotice(""); load(detail.key);
  };

  const post = async (body: any, ok: string) => {
    if (!detail) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/manager/report-formats?key=${encodeURIComponent(detail.key)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Action failed. Please try again.");
      await load(detail.key);
      setNotice(`${ok} (now version ${j.version}).`);
    } catch (e: any) {
      setError(e.message || "Action failed. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const resetDefault = () => {
    if (!window.confirm("Reset this report to the default layout?\n\nA NEW version is created from the built-in format. Your earlier versions stay in the history." + (dirty ? "\n\nYour unsaved changes will be lost." : ""))) return;
    post({ action: "reset", effectiveFrom }, "Reset to default");
  };

  const switchFormat = (k: string) => {
    if (k === key) return;
    if ((isQ ? qDirty : isM ? mDirty : dirty) && !window.confirm("You have unsaved changes. Switch format and lose them?")) return;
    setError(""); setNotice(""); setDirty(false); setQDirty(false); setMDirty(false);
    setKey(k);
    if (k !== QUOTATION_KEY && k !== MICROBE_REPORT_KEY) load(k);
  };

  const exportNow = async () => {
    setExporting(true); setError("");
    try {
      const res = await fetch(`/api/manager/reports/export?month=${exMonth}&categoryId=${encodeURIComponent(exCat)}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Export failed. Please try again."); }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const name = cd.match(/filename="([^"]+)"/)?.[1] || `Daily_testing_records_${exMonth}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      setNotice(`Downloaded ${name}.`);
    } catch (e: any) {
      setError(e.message || "Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  // an added row is listed inside the group of its tank; only units without a group of their own stay under "Additional parameters"
  const groupOf = (r: RowCfg) => {
    if (!r.custom || !r.locLabel) return r.block;
    const own = cfg?.blocks.find((b) => new RegExp(b.locPattern, "i").test(r.locLabel!))?.key;
    return own ?? (/sludge/i.test(r.locLabel) ? "sludge" : "custom");
  };

  const rowsByBlock = useMemo(() => {
    const q = rowQuery.trim().toLowerCase();
    const m = new Map<string, RowCfg[]>();
    for (const r of cfg?.rows ?? []) {
      if (filter === "issues" && !rowIssue(r)) continue;
      if (filter === "unlinked" && !(needsLink(r) && !r.parameterId)) continue;
      if (q) {
        const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
        const hay = `${displayLabel(r)} ${r.templateLabel} ${p?.name ?? ""} ${BLOCK_TITLES[groupOf(r)] ?? ""} ${r.locLabel ?? ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const g = groupOf(r);
      m.set(g, [...(m.get(g) ?? []), r]);
    }
    // template rows in sheet order, then the added rows (the same order as in the downloaded report)
    const order = (a: RowCfg, c: RowCfg) => Number(!!a.custom) - Number(!!c.custom) || (a.custom ? 0 : a.row - c.row);
    return BLOCK_ORDER.filter((b) => m.has(b)).map((b) => ({ block: b, rows: [...m.get(b)!].sort(order) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, filter, rowQuery, rowIssue, paramById]);

  const tabs: { id: Tab; label: string; Icon: typeof Table2 }[] = [
    { id: "sheet", label: "Report sheet", Icon: Table2 },
    { id: "versions", label: "Versions", Icon: History },
    { id: "export", label: "Preview & Export", Icon: Eye },
  ];

  const filterChips: { id: Filter; label: string; count?: number }[] = [
    { id: "all", label: "All rows" },
    { id: "unlinked", label: "Not linked", count: unlinkedCount },
    { id: "issues", label: "Needs fixing", count: issueCount },
  ];

  return (
    <div className="space-y-5 pb-28">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
          <FileSpreadsheet className="text-blue-600" size={22} /> Manage Report Formats
        </h1>
        <p className="text-xs text-slate-600 mt-1 max-w-3xl">
          Choose which parameter each report row shows, rename labels, edit formula constants and add extra rows.
          Rows follow the parameter, so renaming a parameter in Parameter Management updates the report too.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report formats">
        {[
          { k: DAILY, label: "Daily Testing", Icon: FileSpreadsheet },
          { k: QUOTATION_KEY, label: "Private Sample (Billing)", Icon: Receipt },
          { k: MICROBE_REPORT_KEY, label: "Microorganism", Icon: Microscope },
        ].map(({ k, label, Icon }) => (
          <button key={k} role="tab" aria-selected={k === key} className={`${btn} ${k === key ? "!bg-blue-600 !text-white !border-blue-600" : ""}`} onClick={() => switchFormat(k)}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {isQ && <QuotationFormatEditor onDirtyChange={setQDirty} />}
      {isM && <MicrobeFormatEditor onDirtyChange={setMDirty} />}

      {!isOther && error && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-300/60 bg-red-50/80 px-4 py-3 text-xs text-red-700">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss" className="p-0.5 rounded hover:bg-red-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}
      {!isOther && notice && (
        <div role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-300/60 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-700">
          <Check size={15} className="mt-0.5 flex-shrink-0" /> <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="p-0.5 rounded hover:bg-emerald-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {!isOther && loading && (
        <div className={`${glass} rounded-3xl p-10 flex items-center justify-center gap-2 text-sm text-slate-600`}>
          <Loader2 className="animate-spin" size={18} /> Loading report format…
        </div>
      )}

      {!isOther && !loading && detail && cfg && (
        <>
          <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="text-sm font-bold text-slate-800">{detail.name}</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Version {detail.version} · in use from {fmtDate(detail.effectiveFrom)}
                {detail.note ? ` · ${detail.note}` : ""}
              </p>
            </div>
            <button className={btn} onClick={resetDefault} disabled={saving} title="Creates a new version from the built-in layout">
              <RotateCcw size={14} /> Reset to default
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
            {tabs.map(({ id, label, Icon }) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`${btn} flex-shrink-0 ${tab === id ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>
                <Icon size={14} /> {label}
                {id === "sheet" && dirty && <span className="h-2 w-2 rounded-full bg-amber-400" aria-label="Unsaved changes" />}
              </button>
            ))}
          </div>

          {/* ---------------- SHEET ---------------- */}
          {tab === "sheet" && (
            <div className="space-y-4">
              {helpOpen && (
                <div className="flex items-start gap-3 rounded-2xl border border-blue-200/70 bg-blue-50/80 px-4 py-3 text-xs text-slate-700">
                  <Info size={16} className="mt-0.5 flex-shrink-0 text-blue-600" />
                  <ol className="flex-1 list-decimal pl-4 space-y-0.5">
                    <li>Click a cell in the <b>Parameter</b> column to pick a parameter or rename the label.</li>
                    <li>Need one more parameter in the report? Press <b>Add parameter row</b> at the bottom of the table.</li>
                    <li>Press <b>Save changes</b> (or Ctrl+S), then open <b>Preview &amp; Export</b> to check it with real data.</li>
                    <li>Type names as plain text, e.g. S^2- or NO3. The report prints them as S²⁻ and NO₃.</li>
                  </ol>
                  <button type="button" onClick={() => setHelpOpen(false)} className="p-1 rounded-lg hover:bg-blue-100 cursor-pointer" aria-label="Close help"><X size={14} /></button>
                </div>
              )}

              {/* tools */}
              <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-4`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search size={14} className="absolute z-10 pointer-events-none left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input className={`${field} !pl-9`} placeholder="Search rows (e.g. COD, aeration)" value={rowQuery} onChange={(e) => setRowQuery(e.target.value)} aria-label="Search rows" />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filterChips.map((c) => (
                      <button key={c.id} type="button" onClick={() => setFilter(c.id)} aria-pressed={filter === c.id}
                        className={`${btn} !min-h-[34px] !px-3 ${filter === c.id ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>
                        {c.label}{c.count ? <span className={`rounded-full px-1.5 text-[10px] ${filter === c.id ? "bg-white/25" : c.id === "issues" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{c.count}</span> : null}
                      </button>
                    ))}
                  </div>
                  <button type="button" className={btnPrimary} onClick={openAdd}><Plus size={14} /> Add parameter</button>
                  <button type="button" className={btn} onClick={autoLink} disabled={!unlinkedCount} title="Links every unlinked row to the parameter with the same name">
                    <Wand2 size={14} /> Auto-link{unlinkedCount ? ` ${unlinkedCount} row${unlinkedCount > 1 ? "s" : ""}` : ""}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/60 pt-3">
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" className="h-4 w-4" checked={showDays} onChange={(e) => setShowDays(e.target.checked)} />
                    <span>Show day columns (layout preview)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" className="h-4 w-4" checked={cfg.hideEmptyRows} onChange={(e) => { setCfg({ ...cfg, hideEmptyRows: e.target.checked }); setDirty(true); }} />
                    <span>Hide rows that have no data in the month</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <span>Disinfection date = test day +</span>
                    <input type="number" aria-label="Disinfection date offset in days" className={`${field} !w-16 !min-h-[34px]`} min={-5} max={5} value={cfg.dateOffsetDays}
                      onChange={(e) => { setCfg({ ...cfg, dateOffsetDays: Number(e.target.value) }); setDirty(true); }} />
                    <span>day(s)</span>
                  </label>
                </div>
              </div>

              <div className={`${glass} rounded-3xl overflow-hidden`}>
                <div className="px-4 sm:px-5 py-2.5 border-b border-white/60 bg-white/30 text-[11px] text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1"><Link2 size={12} className="text-emerald-600" /> linked</span>
                  <span className="inline-flex items-center gap-1"><Link2Off size={12} className="text-amber-600" /> not linked, matched by name</span>
                  <span className="inline-flex items-center gap-1"><Calculator size={12} className="text-indigo-600" /> calculated</span>
                  <span className="inline-flex items-center gap-1"><span className="rounded bg-amber-100 px-1 border border-amber-300">123</span> editable constant</span>
                </div>
                <div className="overflow-auto max-h-[70vh]" onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }}>
                  <table className="text-xs border-separate border-spacing-0 min-w-full">
                    <thead className="sticky top-0 z-[41]">
                      <tr className="bg-slate-100 text-slate-600 text-[11px]">
                        <th className={`${thCell} sticky left-0 z-30 bg-slate-100 min-w-[130px] w-[130px]`}>Location</th>
                        <th className={`${thCell} sticky left-[130px] z-30 bg-slate-100 min-w-[250px] w-[250px]`}>Parameter</th>
                        <th className={`${thCell} min-w-[56px] w-[56px] text-center`}>Tank</th>
                        <th className={`${thCell} min-w-[230px]`}>Formula</th>
                        {showDays && DAYS.map((d) => <th key={d} className={`${thCell} min-w-[34px] w-[34px] text-center`}>{d}</th>)}
                        <th className={`${thCell} min-w-[64px] text-center bg-blue-50`}>Average</th>
                        <th className={`${thCell} min-w-[52px] text-center bg-blue-50`}>Min</th>
                        <th className={`${thCell} min-w-[52px] text-center bg-blue-50`}>Max</th>
                        <th className={`${thCell} min-w-[72px] text-center`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rowsByBlock.length === 0 && (
                        <tr><td colSpan={9 + (showDays ? DAYS.length : 0)} className="px-4 py-8 text-center text-slate-500">
                          {filter !== "all" || rowQuery ? (
                            <>No rows match. <button type="button" className="text-blue-600 underline cursor-pointer" onClick={() => { setFilter("all"); setRowQuery(""); }}>Show all rows</button></>
                          ) : "This format has no rows yet."}
                        </td></tr>
                      )}
                      {rowsByBlock.map(({ block, rows }) =>
                        rows.map((r, idx) => {
                          const calc = isCalc(r);
                          const p = r.parameterId ? paramById.get(r.parameterId) : undefined;
                          const missing = !!r.parameterId && !p;
                          const label = displayLabel(r);
                          const dup = duplicates.has(r.id);
                          const issue = rowIssue(r);
                          const bad = !!issue;
                          const isOpen = editing === r.id;
                          const source = isAuto(r) ? autoSource(r) : undefined;
                          const bg = r.hidden ? "bg-slate-50 text-slate-400" : calc ? "bg-indigo-50/60" : "bg-white";
                          return (
                            <tr key={r.id} id={`row-${r.id}`} className={`${r.hidden ? "opacity-60" : ""} ${flashId === r.id ? "outline outline-2 -outline-offset-2 outline-emerald-400 bg-emerald-50" : ""}`}>
                              {(block === "custom" || idx === 0) && (
                                <td rowSpan={block === "custom" ? 1 : rows.length}
                                  className={`${tdCell} sticky left-0 z-10 bg-slate-50 font-semibold text-slate-700 align-middle px-2`}>
                                  {block === "custom" ? (r.locLabel || <span className="text-red-500 font-normal">choose unit</span>) : BLOCK_TITLES[block] ?? block}
                                </td>
                              )}
                              <td className={`${tdCell} sticky left-[130px] ${isOpen ? "z-40" : "z-10"} ${bad ? "bg-red-50 !border-red-300" : bg}`}>
                                <button type="button" aria-expanded={isOpen} className="w-full text-left px-2 py-1.5 cursor-pointer hover:bg-blue-50/70 min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                                  onClick={() => { setPSearch(""); setEditing(isOpen ? null : r.id); }}>
                                  <span className="block truncate max-w-[230px]">{label || <i className="text-slate-400">Click to set up</i>}</span>
                                  {bad ? (
                                    <span className="flex items-center gap-1 text-[10px] text-red-600 max-w-[230px]"><AlertTriangle size={10} className="flex-shrink-0" /><span className="truncate" title={issue!}>{issue}</span></span>
                                  ) : p ? (
                                    <span className="flex items-center gap-1 text-[10px] text-slate-500 max-w-[230px]"><Link2 size={10} className="text-emerald-600 flex-shrink-0" /><span className="truncate">{formatChem(p.name)}{r.custom && block !== "custom" ? ` · ${r.locLabel}` : ""}</span></span>
                                  ) : calc ? (
                                    <span className="flex items-center gap-1 text-[10px] text-indigo-600"><Calculator size={10} />Calculated</span>
                                  ) : source ? (
                                    <span className="flex items-center gap-1 text-[10px] text-slate-500 max-w-[230px]"><Link2 size={10} className="text-emerald-600 flex-shrink-0" /><span className="truncate" title={`${formatChem(source.parameter)} (${source.unit})`}>{formatChem(source.parameter)} · {source.unit}</span></span>
                                  ) : isAuto(r) ? (
                                    <span className="flex items-center gap-1 text-[10px] text-amber-600"><Link2Off size={10} />No parameter assigned yet</span>
                                  ) : (
                                    <span className="flex items-center gap-1 text-[10px] text-amber-600"><Link2Off size={10} />Matched by name</span>
                                  )}
                                </button>
                                {isOpen && (
                                  <>
                                    <div className="fixed inset-0 z-40" onClick={() => setEditing(null)} />
                                    <div role="dialog" aria-label="Edit row" ref={(el) => el?.scrollIntoView({ block: "nearest" })} className="scroll-mb-32 absolute left-0 top-full z-50 w-[320px] max-w-[88vw] rounded-2xl border border-blue-200 bg-white shadow-2xl p-3 space-y-2.5 text-xs">
                                      {r.custom && (
                                        <label className="block">
                                          <span className="font-semibold text-slate-700">Test unit (where the sample is taken)</span>
                                          <select className={`${field} mt-1`} value={r.locLabel ?? ""} onChange={(e) => patchRow(r.id, { locLabel: e.target.value })}>
                                            <option value="">Choose a unit…</option>
                                            {types.map((t) => <option key={t} value={t}>{t}</option>)}
                                          </select>
                                        </label>
                                      )}
                                      {!calc && !isAuto(r) && (
                                        <div>
                                          <span className="font-semibold text-slate-700">Parameter</span>
                                          <div className="relative mt-1">
                                            <Search size={13} className="absolute z-10 pointer-events-none left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                            <input autoFocus className={`${field} !pl-8`} placeholder="Search… (e.g. sulfide, COD)" value={pSearch} onChange={(e) => setPSearch(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key !== "Enter") return;
                                                const first = detail.parameters.find((x) => `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(pSearch.trim().toLowerCase()));
                                                if (first && pSearch.trim()) { patchRow(r.id, { parameterId: first.id }); setPSearch(""); }
                                              }} />
                                          </div>
                                          <div className={`mt-1.5 max-h-44 overflow-y-auto rounded-xl border bg-white ${dup || missing ? "border-red-400" : "border-slate-200"}`}>
                                            {!r.custom && (
                                              <button type="button" onClick={() => patchRow(r.id, { parameterId: null })}
                                                className={`w-full text-left px-3 py-1.5 text-[11px] hover:bg-slate-50 cursor-pointer ${!r.parameterId ? "font-semibold text-blue-700" : "text-slate-500"}`}>
                                                {r.keys.length ? "Not linked (matched by name)" : "Not linked"}
                                              </button>
                                            )}
                                            {detail.parameters
                                              .filter((x) => !pSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(pSearch.trim().toLowerCase()))
                                              .map((x) => (
                                                <button key={x.id} type="button" onClick={() => patchRow(r.id, { parameterId: x.id })}
                                                  className={`w-full text-left px-3 py-1.5 text-[12px] hover:bg-blue-50 cursor-pointer flex items-center justify-between gap-2 ${r.parameterId === x.id ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-700"}`}>
                                                  <span className="truncate flex items-center gap-1.5">{r.parameterId === x.id && <Check size={12} />}{formatChem(x.name)}</span>
                                                  {x.unit && <span className="text-[10px] text-slate-400 flex-shrink-0">{formatChem(x.unit, "unit")}</span>}
                                                </button>
                                              ))}
                                            {detail.parameters.length > 0 && !detail.parameters.some((x) => !pSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(pSearch.trim().toLowerCase())) && (
                                              <div className="px-3 py-2 text-[11px] text-slate-500">No parameter matches &quot;{pSearch}&quot;.</div>
                                            )}
                                          </div>
                                          {issue && <span className="mt-1 block text-[11px] text-red-600">{issue}</span>}
                                          {r.idx && <span className="mt-1 block text-[10px] text-slate-500">This row is Tank {r.idx}. You can link the same parameter (e.g. TSS) to both tank rows. The technician chooses Tank 1 or Tank 2 when entering the test.</span>}
                                        </div>
                                      )}
                                      {isAuto(r) && <p className="text-[11px] text-slate-500">This row is matched by unit and name automatically.</p>}
                                      {r.labelCell ? (
                                        <label className="block">
                                          <span className="font-semibold text-slate-700">Label printed in the report</span>
                                          <input className={`${field} mt-1`} value={r.label ?? ""} maxLength={120}
                                            placeholder={p ? `Follows parameter: ${autoLabel(p.name, p.unit)}` : r.templateLabel}
                                            onChange={(e) => patchRow(r.id, { label: e.target.value || null })} />
                                          <span className="block text-[10px] text-slate-500 mt-0.5">Leave empty to use the parameter name + unit. Type S^2- for S²⁻, NO3 for NO₃, m^3 for m³.</span>
                                          <span className="mt-1 block rounded-lg bg-slate-50 border border-slate-200 px-2 py-1 text-[12px] text-slate-700">Prints as: <b>{displayLabel(r) || "—"}</b></span>
                                        </label>
                                      ) : <p className="text-[11px] text-slate-500">The label of this row is fixed by the template.</p>}
                                      <div className="flex justify-end"><button type="button" className={btnPrimary} onClick={() => setEditing(null)}>Done</button></div>
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className={`${tdCell} text-center font-semibold align-middle ${r.idx ? (issue?.startsWith("This is Tank") ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-700") : "bg-white text-slate-300"}`}>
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
                                <button type="button" className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label={r.hidden ? "Show row in report" : "Hide row from report"} title={r.hidden ? "Hidden from the report. Click to show." : "Hide this row from the report"} onClick={() => patchRow(r.id, { hidden: !r.hidden })}>
                                  {r.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                                {r.custom && (
                                  <button type="button" className="p-2 rounded-lg hover:bg-red-50 text-red-500 cursor-pointer" aria-label="Delete row" title="Delete row" onClick={() => removeCustom(r.id)}>
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                      <tr>
                        <td className={`${tdCell} sticky left-0 z-10 bg-slate-50 font-semibold text-slate-700 px-2`}>Additional</td>
                        <td colSpan={8 + (showDays ? DAYS.length : 0)} className={`${tdCell} px-2 py-2`}>
                          <div className="flex flex-wrap items-center gap-3 sticky left-[140px] w-fit max-w-[80vw]">
                            <button type="button" className={btnPrimary} onClick={openAdd}><Plus size={14} /> Add parameter</button>
                            <span className="text-[11px] text-slate-500">Want one more parameter in the report? It prints inside the block of its test unit. Parameters assigned to a unit are added automatically.</span>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={`${glass} rounded-3xl overflow-hidden`}>
                <div className="px-4 sm:px-5 py-2.5 border-b border-white/60 bg-white/30">
                  <p className="text-sm font-bold text-slate-800">Chart standard lines</p>
                  <p className="text-[11px] text-slate-600">The limit values drawn on the report charts.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="text-xs border-separate border-spacing-0">
                    <thead><tr className="bg-slate-100 text-[11px] text-slate-600">
                      {cfg.standards.map((s) => <th key={s.key} className={`${thCell} min-w-[120px]`}>{s.label}</th>)}
                    </tr></thead>
                    <tbody><tr>
                      {cfg.standards.map((s) => (
                        <td key={s.key} className={`${tdCell} p-0`}>
                          <input type="number" step="any" aria-label={s.label} className={`w-full px-2 py-2 text-center focus:outline-none focus:ring-2 focus:ring-blue-500 ${Number.isFinite(s.value) ? "bg-amber-50" : "bg-red-50"}`}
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
                <p className="text-[11px] text-slate-600">Each month is exported with the version that was in force at the end of that month. Restoring copies an old version forward as a new one, so nothing is lost.</p>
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

          {/* ---------------- EXPORT ---------------- */}
          {tab === "export" && (
            <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-4`}>
              <p className="text-xs text-slate-600">Download the workbook with <b>real data</b> to check the layout. The export uses the <b>saved</b> format.</p>
              {dirty && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/80 px-4 py-3 text-xs text-amber-800">
                  <AlertTriangle size={15} className="flex-shrink-0" />
                  <span className="flex-1 min-w-[200px]">You have unsaved changes. They will not appear in this export.</span>
                  <button className={btn} onClick={() => setTab("sheet")}>Go back and save</button>
                </div>
              )}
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
                {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {exporting ? "Preparing file…" : "Export Excel"}
              </button>
            </div>
          )}

          {/* ---------------- ADD PARAMETER DIALOG ---------------- */}
          {addOpen && (
            <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/40 p-3" onClick={closeAdd}
              onKeyDown={(e) => { if (e.key === "Escape") closeAdd(); }}>
              <div role="dialog" aria-modal="true" aria-labelledby="add-title" onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl bg-white shadow-2xl p-5 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 id="add-title" className="text-base font-bold text-slate-800">Add a parameter to the report</h2>
                    <p className="text-xs text-slate-500 mt-0.5">It will be printed inside the block of the chosen test unit.</p>
                  </div>
                  <button type="button" onClick={closeAdd} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X size={16} /></button>
                </div>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">1. Where is the sample taken?</span>
                  <select autoFocus className={`${field} mt-1`} value={addUnit} onChange={(e) => setAddUnit(e.target.value)}>
                    <option value="">Choose a test unit…</option>
                    {types.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>

                <div>
                  <span className="text-xs font-semibold text-slate-700">2. Which parameter?</span>
                  <div className="relative mt-1">
                    <Search size={13} className="absolute z-10 pointer-events-none left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input className={`${field} !pl-9`} placeholder="Search… (e.g. sulfide, COD)" value={addSearch} onChange={(e) => setAddSearch(e.target.value)} aria-label="Search parameters" />
                  </div>
                  <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {(detail?.parameters ?? [])
                      .filter((x) => !addSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(addSearch.trim().toLowerCase()))
                      .map((x) => {
                        const taken = !!addUnit && (cfg?.rows ?? []).some((r) => r.custom && r.locLabel === addUnit && r.parameterId === x.id);
                        return (
                          <button key={x.id} type="button" disabled={taken} onClick={() => setAddParam(x.id)}
                            className={`w-full text-left px-3 py-2 text-[12px] flex items-center justify-between gap-2 ${taken ? "text-slate-300 cursor-not-allowed" : "hover:bg-blue-50 cursor-pointer"} ${addParam === x.id ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-700"}`}>
                            <span className="truncate flex items-center gap-1.5">{addParam === x.id && <Check size={12} />}{formatChem(x.name)}</span>
                            <span className="text-[10px] text-slate-400 flex-shrink-0">{taken ? "already added" : x.unit ? formatChem(x.unit, "unit") : ""}</span>
                          </button>
                        );
                      })}
                    {(detail?.parameters ?? []).length > 0 && !(detail?.parameters ?? []).some((x) => !addSearch.trim() || `${x.name} ${formatChem(x.name)}`.toLowerCase().includes(addSearch.trim().toLowerCase())) && (
                      <div className="px-3 py-3 text-[11px] text-slate-500">No parameter matches &quot;{addSearch}&quot;. Create it first in Parameter Management.</div>
                    )}
                  </div>
                </div>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">3. Name in the report <span className="font-normal text-slate-400">(optional)</span></span>
                  <input className={`${field} mt-1`} value={addLabel} maxLength={120} onChange={(e) => setAddLabel(e.target.value)}
                    placeholder={addParamObj ? autoLabel(addParamObj.name, addParamObj.unit) : "Leave empty to use the parameter name"} />
                  <span className="block text-[10px] text-slate-500 mt-0.5">Type S^2- for S²⁻, NO3 for NO₃, m^3 for m³.</span>
                </label>

                <div className={`rounded-xl border px-3 py-2 text-xs ${addDup ? "border-red-300 bg-red-50 text-red-700" : canAdd ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
                  {addDup ? "This parameter is already added for this test unit." : canAdd ? <>Will print as <b>{addPreview}</b> under <b>{addUnit}</b>.</> : !addUnit ? "Start by choosing a test unit." : "Now choose a parameter."}
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={btn} onClick={closeAdd}>Cancel</button>
                  <button type="button" className={btn} onClick={() => confirmAdd(true)} disabled={!canAdd}>Add and add another</button>
                  <button type="button" className={btnPrimary} onClick={() => confirmAdd(false)} disabled={!canAdd}><Plus size={14} /> Add row</button>
                </div>
              </div>
            </div>
          )}

          {/* ---------------- SAVE BAR ---------------- */}
          {tab === "sheet" && (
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
                    <span><b>Save as a new version</b> (earlier months keep the old layout)</span>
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