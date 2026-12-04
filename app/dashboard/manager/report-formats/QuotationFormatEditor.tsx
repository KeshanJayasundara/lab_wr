"use client";

/**
 * Manage Report Formats > "Private Sample" tab.
 * Edits the stored quotation format (letterhead, fixed sentences, footer, default SSCL / VAT) with a live A4 preview.
 * Saved in the database through /api/manager/report-formats?key=private-quotation (same versioning as Daily Testing).
 * The bill wizard (Private Samples > New bill) prints with the version that is in force, as PDF and as an editable Word file.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Download, FileText, History, Loader2, Pencil, RotateCcw, Save, Undo2, X } from "lucide-react";
import QuotationDoc, { A4_H, A4_W, type QuotationData } from "../private-samples/QuotationDoc";
import { QUOTATION_KEY, validateQuotationFormat, type QuotationFormat } from "@/lib/quotationFormat";
import { fetchLogoBytes, makeQuotationDocx } from "@/lib/quotationDocx";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";
const field =
  "w-full px-3 py-2 min-h-[40px] rounded-xl border border-white/70 bg-white/60 backdrop-blur-xl text-base sm:text-xs text-slate-800 shadow-sm transition-all hover:bg-white/85 hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:bg-white/90 disabled:opacity-60";
const btn =
  "inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full text-xs font-semibold border border-white/70 bg-white/60 text-slate-700 hover:bg-white/90 shadow-sm transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[40px] rounded-full text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed";

type Version = { id: string; version: number; effectiveFrom: string; note: string | null; createdBy: string | null; createdAt: string };
type Detail = { key: string; name: string; description: string | null; version: number; effectiveFrom: string; note: string | null; config: QuotationFormat; versions: Version[] };

const fmtDate = (s: string) => new Date(s).toISOString().slice(0, 10);
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// made-up bill so the manager can see how the format prints
const SAMPLE: QuotationData = {
  customer: { name: "Sample Customer", address: "No. 1, Sample Road,\nKurunegala", phone: "077 123 4567" },
  date: "2027-01-15", categoryName: "Drinking Water", samples: 2,
  lines: [{ name: "pH", cost: 400 }, { name: "Turbidity", cost: 600 }, { name: "Chloride", cost: 900 }],
  transport: 1500, refNo: "2027/NW/WR/001", subtotal: 3400, sscl: 87.18, vatRate: 18, vat: 627.69, total: 4114.87,
};

type TextKey = "boardSi" | "board" | "sectionSi" | "section" | "telephone" | "fax" | "managerPhone" | "email" | "titleText" | "feeLabel" | "intro" | "payNote" | "signTitle" | "footerMinistry" | "footerMotto";
const GROUPS: { title: string; hint?: string; fields: { key: TextKey; label: string; area?: boolean; help?: string }[] }[] = [
  { title: "Letterhead", fields: [
    { key: "boardSi", label: "Board name (Sinhala)" }, { key: "board", label: "Board name (English)" },
    { key: "sectionSi", label: "Section name (Sinhala)" }, { key: "section", label: "Section name (English)" },
  ] },
  { title: "Contact details", hint: "Printed under the letterhead.", fields: [
    { key: "telephone", label: "Telephone" }, { key: "fax", label: "Fax" },
    { key: "managerPhone", label: "Manager (Water Reclamation) phone" }, { key: "email", label: "E-mail" },
  ] },
  { title: "Wording", hint: "Use {category} where the category name (e.g. Drinking Water) must appear.", fields: [
    { key: "titleText", label: "Heading above the table", help: "e.g. Quotation for {category} Quality Testing" },
    { key: "feeLabel", label: "First column of the table", help: "e.g. Analysis fee for {category} sample" },
    { key: "intro", label: "Introduction sentence", area: true },
    { key: "payNote", label: "Payment note (below the table)", area: true },
    { key: "signTitle", label: "Signature title" },
  ] },
  { title: "Footer", hint: "Printed at the bottom of every page.", fields: [
    { key: "footerMinistry", label: "Ministry line" }, { key: "footerMotto", label: "Motto" },
  ] },
];

export default function QuotationFormatEditor({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [cfg, setCfg] = useState<QuotationFormat | null>(null);
  const [tab, setTab] = useState<"edit" | "versions">("edit");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [asNewVersion, setAsNewVersion] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [note, setNote] = useState("");
  const [wordBusy, setWordBusy] = useState(false);

  const url = `/api/manager/report-formats?key=${QUOTATION_KEY}`;

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const res = await fetch(url, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "Could not load the quotation format. Refresh the page and try again.");
      setDetail(j.data); setCfg(j.data.config); setDirty(false); setNote("");
    } catch (e: any) {
      setError(e.message || "Could not load the quotation format.");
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

  const patch = (p: Partial<QuotationFormat>) => { setCfg((c) => (c ? { ...c, ...p } : c)); setDirty(true); };

  const blockers = (() => {
    if (!cfg) return [];
    const b = validateQuotationFormat(cfg);
    if (!Number.isFinite(cfg.defaultSsclRate) || cfg.defaultSsclRate < 0 || cfg.defaultSsclRate >= 100) b.push("SSCL rate must be 0 – 99.9");
    if (!Number.isFinite(cfg.defaultVatRate) || cfg.defaultVatRate < 0 || cfg.defaultVatRate > 100) b.push("VAT rate must be 0 – 100");
    return b;
  })();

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
    if (!window.confirm("Reset the quotation to the built-in text?\n\nA NEW version is created. Your earlier versions stay in the history." + (dirty ? "\n\nYour unsaved changes will be lost." : ""))) return;
    post({ action: "reset", effectiveFrom }, "Reset to default");
  };

  // sample Word file made from what is on the screen (also unsaved changes), to check the Word layout
  const sampleWord = async () => {
    if (!cfg) return;
    setWordBusy(true); setError("");
    try {
      const blob = await makeQuotationDocx(SAMPLE, { fmt: cfg, logo: await fetchLogoBytes() });
      const u = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = u; a.download = "Quotation-sample.docx"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 5000);
    } catch {
      setError("Couldn't create the sample Word file. Try again.");
    } finally {
      setWordBusy(false);
    }
  };

  // live A4 preview, scaled to the width of its box
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 2) / A4_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, tab]);

  const addrText = cfg?.addressLines.join("\n") ?? "";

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
          <Loader2 className="animate-spin" size={18} /> Loading quotation format…
        </div>
      )}

      {!loading && detail && cfg && (
        <>
          <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="text-sm font-bold text-slate-800">{detail.name}</p>
              <p className="text-[11px] text-slate-600 mt-0.5 max-w-2xl">
                Version {detail.version} · in use from {fmtDate(detail.effectiveFrom)}{detail.note ? ` · ${detail.note}` : ""}. A new bill (Private Samples) is printed with this format as a PDF and as an editable Word file.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={btn} onClick={sampleWord} disabled={wordBusy} title="Download a sample Word file made with the text on this screen">
                {wordBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Sample Word file
              </button>
              <button className={btn} onClick={resetDefault} disabled={saving} title="Creates a new version from the built-in text"><RotateCcw size={14} /> Reset to default</button>
            </div>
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
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(320px,44%)] items-start">
              <div className="space-y-4">
                {GROUPS.map((g) => (
                  <div key={g.title} className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                    <div>
                      <p className="text-sm font-bold text-slate-800">{g.title}</p>
                      {g.hint && <p className="text-[11px] text-slate-600">{g.hint}</p>}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {g.fields.map((f) => (
                        <label key={f.key} className={`block ${f.area || f.key === "titleText" || f.key === "feeLabel" ? "sm:col-span-2" : ""}`}>
                          <span className="text-[11px] font-semibold text-slate-700">{f.label}</span>
                          {f.area ? (
                            <textarea className={`${field} mt-0.5 min-h-[72px]`} rows={3} value={cfg[f.key]} onChange={(e) => patch({ [f.key]: e.target.value } as Partial<QuotationFormat>)} />
                          ) : (
                            <input className={`${field} mt-0.5`} value={cfg[f.key]} onChange={(e) => patch({ [f.key]: e.target.value } as Partial<QuotationFormat>)} />
                          )}
                          {f.help && <span className="text-[10px] text-slate-500">{f.help}</span>}
                        </label>
                      ))}
                      {g.title === "Contact details" && (
                        <label className="block sm:col-span-2">
                          <span className="text-[11px] font-semibold text-slate-700">Address (one line per row)</span>
                          <textarea className={`${field} mt-0.5 min-h-[64px]`} rows={2} value={addrText} onChange={(e) => patch({ addressLines: e.target.value.split("\n") })} />
                        </label>
                      )}
                    </div>
                  </div>
                ))}

                <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-3`}>
                  <div>
                    <p className="text-sm font-bold text-slate-800">Default rates</p>
                    <p className="text-[11px] text-slate-600">The bill starts with these. The clerk can still change them for one bill.</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {([["defaultSsclRate", "SSCL rate (%)"], ["defaultVatRate", "VAT rate (%)"]] as const).map(([k, label]) => (
                      <label key={k} className="block">
                        <span className="text-[11px] font-semibold text-slate-700">{label}</span>
                        <input type="number" step="any" className={`${field} mt-0.5 ${Number.isFinite(cfg[k]) ? "" : "!border-red-400 !bg-red-50"}`}
                          value={Number.isFinite(cfg[k]) ? cfg[k] : ""} onChange={(e) => patch({ [k]: e.target.value === "" ? NaN : Number(e.target.value) } as Partial<QuotationFormat>)} />
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className={`${glass} rounded-3xl p-4 sm:p-5 md:sticky md:top-3 md:self-start md:max-h-[calc(100vh-1.5rem)] md:overflow-y-auto`}>
                <p className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><FileText size={15} className="text-blue-600" /> Live preview <span className="ml-1 h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" /></p>
                <p className="text-[11px] text-slate-600 mb-3">Updates as you type. Sample bill; the Word file has the same content.</p>
                <div ref={wrap} className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div style={{ width: A4_W * scale, height: A4_H * scale }}>
                    <div style={{ width: A4_W, transform: `scale(${scale})`, transformOrigin: "top left" }}>
                      <QuotationDoc data={SAMPLE} fmt={cfg} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "versions" && (
            <div className={`${glass} rounded-3xl overflow-hidden`}>
              <div className="px-4 sm:px-5 py-3 border-b border-white/60 bg-white/30">
                <p className="text-sm font-bold text-slate-800">Version history</p>
                <p className="text-[11px] text-slate-600">A new bill is printed with the newest version whose &quot;use from&quot; date has arrived. Restoring copies an old version forward as a new one, so nothing is lost.</p>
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
                    <span><b>Save as a new version</b> (bills before that date keep the old text)</span>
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