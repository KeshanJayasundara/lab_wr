"use client";

import React, { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, FileSpreadsheet, Upload, XCircle } from "lucide-react";
import { glass, btnPrimary, btnGhost, inputClass, Spinner } from "@/components/manager/plant/ui";

const URL_IMPORT = "/api/manager/microorganisms/import";

type Conflict = "skip" | "merge" | "overwrite";
type Where = "other" | "excel";

type Row = {
  sheet: string; row: number; date: string; point: string; organisms: number; total: number;
  error?: string;
  status?: "new" | "same" | "exists";
  existingTotal?: number; existingOrganisms?: number;
};
type Sheet = { name: string; samples: number; empty: number; template: boolean };
type Org = { key: string; name: string; group: string; sheets: string[]; exists: boolean; category: string; newCategory: boolean; removed: boolean };
type Preview = { tanks: { tank: string; point: string }[]; knownPoints: string[]; sheets: Sheet[]; organisms: Org[]; notes: string[]; rows: Row[] };
type Done = { created: number; overwritten: number; merged: number; skipped: number; newOrganisms: string[]; newCategories: string[]; months: { month: string; count: number }[] };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const field = `${inputClass} !text-base pointer-fine:!text-sm`;
const chip = "px-3 py-1.5 rounded-full border text-xs font-semibold";

export default function ImportTab({ onImported }: { onImported: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [conflict, setConflict] = useState<Conflict>("skip");
  const [where, setWhere] = useState<Where>("other");
  const [points, setPoints] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [onlyExisting, setOnlyExisting] = useState(false);
  const [loading, setLoading] = useState<"" | "preview" | "commit">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState<Done | null>(null);

  const clear = () => { setPreview(null); setConfirmed(false); setError(""); setDone(null); };

  async function call(mode: "preview" | "commit") {
    if (!file) return null;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", mode);
    fd.append("conflict", conflict);
    fd.append("newCategory", where);
    fd.append("points", JSON.stringify(points));
    if (mode === "commit") {
      fd.append("sheets", JSON.stringify(selected));
      fd.append("confirmOverwrite", String(confirmed));
    }
    const res = await fetch(URL_IMPORT, { method: "POST", body: fd, credentials: "same-origin" });
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { throw new Error(`Server returned ${res.status} (not JSON)`); }
    if (!res.ok || !json.success) throw new Error(json?.error || `Error ${res.status}`);
    return json.data;
  }

  async function check() {
    setLoading("preview"); setError(""); setDone(null); setConfirmed(false);
    try {
      const d: Preview = await call("preview");
      if (!d) return;
      setPreview(d);
      setPoints(Object.fromEntries(d.tanks.map((t) => [t.tank, t.point])));
      // keep the tick boxes the user already chose, otherwise every sheet except blank layout sheets
      setSelected((cur) => (cur.length ? cur.filter((n) => d.sheets.some((s) => s.name === n)) : d.sheets.filter((s) => !s.template && s.samples > 0).map((s) => s.name)));
    } catch (e: any) { setPreview(null); setError(e.message); }
    finally { setLoading(""); }
  }

  async function commit() {
    setLoading("commit"); setError("");
    try {
      const d: Done = await call("commit");
      if (!d) return;
      setDone(d); setPreview(null); setSelected([]); setPoints({}); setConfirmed(false); setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      onImported();
    } catch (e: any) { setError(e.message); }
    finally { setLoading(""); }
  }

  const rows = (preview?.rows ?? []).filter((r) => selected.includes(r.sheet));
  const fresh = rows.filter((r) => r.status === "new");
  const same = rows.filter((r) => r.status === "same");
  const exists = rows.filter((r) => r.status === "exists");
  const bad = rows.filter((r) => r.error);
  const touches = conflict !== "skip" ? exists.length : 0;
  const willImport = fresh.length + touches;
  const needsConfirm = conflict === "overwrite" && exists.length > 0;
  const orgs = (preview?.organisms ?? []).filter((o) => o.sheets.some((n) => selected.includes(n)));
  const shown = (onlyExisting ? rows.filter((r) => r.status === "exists" || r.error) : rows).slice(0, 300);

  const radio = (on: boolean) =>
    `flex items-start gap-2.5 rounded-2xl border px-3 py-2.5 text-xs cursor-pointer ${on ? "bg-blue-400/20 border-blue-400/50 text-blue-900" : "bg-white/60 border-white/70 text-slate-700"}`;

  const result = (r: Row) => {
    if (r.error) return <span className="inline-flex items-center gap-1 text-red-700"><XCircle size={13} /> Skipped: {r.error}</span>;
    if (r.status === "new") return <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} /> New sample</span>;
    if (r.status === "same") return <span className="inline-flex items-center gap-1 text-slate-500"><Copy size={13} /> Same as saved, no change</span>;
    const was = `saved total ${r.existingTotal} (${r.existingOrganisms} organisms) → Excel ${r.total} (${r.organisms})`;
    const label = conflict === "skip" ? "Already saved, skipped" : conflict === "merge" ? "Merged into saved sample" : "Replaces saved sample";
    return <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle size={13} /> {label}: {was}</span>;
  };

  return (
    <div className="space-y-4">
      {/* upload + options */}
      <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-4`}>
        <div>
          <h2 className="font-bold text-slate-900">Import Past Data</h2>
          <p className="text-xs text-slate-600 mt-1">
            Upload the Microorganism record Excel (one sheet per month, a block for each aeration tank). Nothing is saved until you press Import.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className={`${btnGhost} !min-h-[44px] pointer-fine:!min-h-[36px]`}>
            <Upload size={14} /> {file ? "Change file" : "Choose .xlsx file"}
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setSelected([]); setPoints({}); clear(); }} />
          </label>
          {file && <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 break-all"><FileSpreadsheet size={14} /> {file.name}</span>}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-700">If the day + sample point already has a saved sample</div>
          <div className="grid gap-2 md:grid-cols-3">
            {([
              ["skip", "Skip (recommended)", "Saved samples are not touched. Only new days are added."],
              ["merge", "Merge", "Excel values update those microorganisms. Other saved counts stay."],
              ["overwrite", "Overwrite", "All saved counts of that sample are replaced by the Excel. Cannot be undone."],
            ] as [Conflict, string, string][]).map(([id, title, text]) => (
              <label key={id} className={radio(conflict === id)}>
                <input type="radio" name="conflict" className="mt-0.5" checked={conflict === id} onChange={() => { setConflict(id); setConfirmed(false); }} />
                <span><b>{title}</b><br />{text}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-700">Microorganisms that are not in the system yet</div>
          <div className="grid gap-2 md:grid-cols-2">
            <label className={radio(where === "other")}>
              <input type="radio" name="where" className="mt-0.5" checked={where === "other"} onChange={() => { setWhere("other"); clear(); }} />
              <span><b>Add to the &quot;Other&quot; category</b><br />You can move them to a category later.</span>
            </label>
            <label className={radio(where === "excel")}>
              <input type="radio" name="where" className="mt-0.5" checked={where === "excel"} onChange={() => { setWhere("excel"); clear(); }} />
              <span><b>Use the group written in the Excel</b><br />For example Protozoa or Metozoa. The category is created if missing.</span>
            </label>
          </div>
        </div>

        <button type="button" className={btnPrimary} disabled={!file || loading !== ""} onClick={check}>
          {loading === "preview" ? <Spinner /> : <CheckCircle2 size={16} />} {preview ? "Check file again" : "Check file"}
        </button>
        {error && <div className="text-xs text-red-700 bg-red-400/20 border border-red-400/40 rounded-2xl px-4 py-2.5">{error}</div>}
      </div>

      {/* done */}
      {done && (
        <div className="rounded-3xl p-4 sm:p-5 bg-emerald-400/20 border border-emerald-400/40 text-emerald-900 text-sm space-y-1">
          <div className="font-bold flex items-center gap-2"><CheckCircle2 size={16} /> Import finished</div>
          <div className="text-xs">
            {done.created} new sample(s)
            {done.overwritten > 0 && `, ${done.overwritten} replaced`}
            {done.merged > 0 && `, ${done.merged} merged`}
            {done.skipped > 0 && `, ${done.skipped} skipped (already saved)`}.
          </div>
          {done.months.length > 0 && <div className="text-xs">{done.months.map((m) => `${monthLabel(m.month)}: ${m.count}`).join("  •  ")}</div>}
          {done.newOrganisms.length > 0 && <div className="text-xs">New microorganisms: {done.newOrganisms.join(", ")}{done.newCategories.length > 0 && ` (new categories: ${done.newCategories.join(", ")})`}</div>}
          <div className="text-xs">Open the <b>Analysis Chart</b> tab to see the imported days.</div>
        </div>
      )}

      {/* preview */}
      {preview && (
        <div className={`${glass} rounded-3xl p-4 sm:p-5 space-y-4`}>
          <div className="flex flex-wrap gap-2">
            <span className={`${chip} bg-emerald-400/20 border-emerald-400/40 text-emerald-800`}>{fresh.length} new days</span>
            <span className={`${chip} bg-amber-400/20 border-amber-400/40 text-amber-800`}>{exists.length} already saved (differ)</span>
            {same.length > 0 && <span className={`${chip} bg-white/60 border-white/70 text-slate-600`}>{same.length} identical</span>}
            {bad.length > 0 && <span className={`${chip} bg-red-400/20 border-red-400/40 text-red-700`}>{bad.length} errors (skipped)</span>}
          </div>

          {/* sheets */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">Sheets to import</div>
            <div className="flex flex-wrap gap-2">
              {preview.sheets.map((sh) => {
                const on = selected.includes(sh.name);
                return (
                  <label key={sh.name} className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs ${sh.samples === 0 ? "opacity-50 cursor-not-allowed" : "cursor-pointer"} ${on ? "bg-blue-400/20 border-blue-400/50 text-blue-800" : "bg-white/60 border-white/70 text-slate-700"}`}>
                    <input type="checkbox" disabled={sh.samples === 0} checked={on} onChange={() => { setConfirmed(false); setSelected((cur) => (cur.includes(sh.name) ? cur.filter((n) => n !== sh.name) : [...cur, sh.name])); }} />
                    {sh.name.trim()}
                    <span className="text-[11px] text-slate-500">{sh.template ? "blank layout" : `${sh.samples} samples`}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* tanks -> sample points */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">Sample point names to save</div>
            <div className="grid gap-2 md:grid-cols-2">
              {preview.tanks.map((t) => (
                <label key={t.tank} className="text-xs text-slate-600 space-y-1 block">
                  <span>Excel: <b>{t.tank}</b></span>
                  <input className={field} list="import-points" maxLength={80} value={points[t.tank] ?? ""} onChange={(e) => { setPoints({ ...points, [t.tank]: e.target.value }); setConfirmed(false); }} />
                </label>
              ))}
            </div>
            <datalist id="import-points">{preview.knownPoints.map((p) => <option key={p} value={p} />)}</datalist>
            <div className="text-[11px] text-slate-500">If you change a name, press <b>Check file again</b> so the saved-day check uses it.</div>
          </div>

          {/* microorganisms */}
          {orgs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">Microorganisms in the file</div>
              <div className="flex flex-wrap gap-2">
                {orgs.map((o) => (
                  <span key={o.key} className={`${chip} ${o.exists ? "bg-white/60 border-white/70 text-slate-700" : "bg-blue-400/15 border-blue-400/40 text-blue-800"}`}>
                    {o.name}
                    <span className="font-normal text-slate-500"> · {o.exists ? o.category : `new → ${o.category}${o.newCategory ? " (new category)" : ""}`}{o.removed ? " · removed earlier, kept removed" : ""}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {preview.notes.length > 0 && (
            <ul className="text-xs text-amber-800 bg-amber-400/15 border border-amber-400/40 rounded-2xl px-4 py-2.5 list-disc pl-8 space-y-1">
              {preview.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          )}

          {/* overwrite / merge warning */}
          {conflict !== "skip" && exists.length > 0 && (
            <div className="text-xs text-amber-900 bg-amber-400/20 border border-amber-400/50 rounded-2xl px-4 py-3 space-y-2">
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                {conflict === "overwrite"
                  ? `${exists.length} saved sample(s) will be replaced. Counts entered by technicians on these days are lost and cannot be restored.`
                  : `${exists.length} saved sample(s) will be changed. The microorganisms in the Excel get the Excel value.`}
              </div>
              <details>
                <summary className="cursor-pointer">Days that change</summary>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5">{exists.map((r, i) => <span key={i}>{r.date}{r.point && ` · ${r.point}`}</span>)}</div>
              </details>
              {needsConfirm && (
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  I understand. Replace these {exists.length} sample(s).
                </label>
              )}
            </div>
          )}
          {conflict === "skip" && exists.length > 0 && (
            <div className="text-xs text-slate-600">{exists.length} day(s) already have a different saved sample. They are skipped and not changed.</div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={onlyExisting} onChange={(e) => setOnlyExisting(e.target.checked)} /> Show only days that already exist and errors
          </label>

          <div className="overflow-x-auto rounded-2xl border border-white/60 bg-white/40">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-600 border-b border-white/60">
                  <th className="px-3 py-2">Sheet / row</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Sample point</th>
                  <th className="px-3 py-2 text-right">Organisms</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={i} className="border-b border-white/40 last:border-0">
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{r.sheet.trim()} · {r.row}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-2">{r.point}</td>
                    <td className="px-3 py-2 text-right">{r.organisms}</td>
                    <td className="px-3 py-2 text-right">{r.total}</td>
                    <td className="px-3 py-2">{result(r)}</td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">Nothing to show</td></tr>}
              </tbody>
            </table>
          </div>
          {(onlyExisting ? exists.length + bad.length : rows.length) > 300 && <div className="text-[11px] text-slate-500">Showing the first 300 rows. Every ready row is imported.</div>}

          <div className="space-y-1.5">
            <button type="button" className={`${btnPrimary} !bg-none !bg-emerald-600 hover:!bg-emerald-700`} disabled={willImport === 0 || loading !== "" || (needsConfirm && !confirmed)} onClick={commit}>
              {loading === "commit" ? <Spinner /> : <Upload size={16} />} Import {willImport} sample(s)
            </button>
            {willImport === 0 && <div className="text-xs text-slate-500">Nothing new to import with these settings.</div>}
          </div>
        </div>
      )}
    </div>
  );
}