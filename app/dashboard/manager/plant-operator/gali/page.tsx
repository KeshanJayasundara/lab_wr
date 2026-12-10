// >>> SAVE AS: app/dashboard/manager/plant-operator/gali/page.tsx   (UPDATED - replace the whole file) - delete this line after saving <<<
"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FileDown, MapPin, PlusCircle, Save, Trash2, Truck } from "lucide-react";
import {
  api, btnDanger, btnGhost, btnPrimary, colomboToday, downloadFile, glass, GlassDropdown, inputClass,
  NoticeBox, PageTitle, send, Spinner, Tabs, type Notice,
} from "@/components/manager/plant/ui";

type Param = { id: string; name: string; unit: string | null; min: number; max: number };
type Check = { id: string; esValue: number; phValue: number; decision: string; checkedBy: string; createdAt: string; vehicle: { vehicleNumber: string } };
type Tab = "parameters" | "daily" | "report";
type Loc = { id: string; name: string; code: string; checks: number };
type Mode = "month" | "range";

// "2026-12-09" minus n days (plain calendar maths, no time zones involved)
const minusDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export default function ManagerGali() {
  const [tab, setTab] = useState<Tab>("parameters");
  const [notice, setNotice] = useState<Notice>(null);
  const fail = (e: any) => setNotice({ type: "error", text: e.message });
  const ok = (text: string) => setNotice({ type: "success", text });

  // ---- parameters ----
  const [params, setParams] = useState<Param[]>([]);
  const [form, setForm] = useState({ name: "", unit: "", min: "", max: "" });
  const [editId, setEditId] = useState<string | null>(null);
  const loadParams = useCallback(async () => { try { setParams(await api("/api/manager/plant/gali/parameters")); } catch (e) { fail(e); } }, []);

  // ---- daily ----
  const [date, setDate] = useState("");
  const [daily, setDaily] = useState<Check[] | null>(null);
  const loadDaily = useCallback(async (d: string) => {
    try { setDaily((await api<{ rows: Check[] }>(`/api/manager/plant/gali/daily?date=${d}`)).rows); } catch (e) { fail(e); }
  }, []);

  // ---- report ----
  const [mode, setMode] = useState<Mode>("month");
  const [month, setMonth] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [locations, setLocations] = useState<Loc[]>([]);
  const [locationId, setLocationId] = useState(""); // "" = all locations
  const [locError, setLocError] = useState("");
  const [locLoading, setLocLoading] = useState(false);
  // Every location the operators have entered so far (reloaded each time the Report tab opens)
  const loadLocations = useCallback(async () => {
    setLocLoading(true); setLocError("");
    try { setLocations(await api<Loc[]>("/api/manager/plant/gali/report?locations=1")); }
    catch (e: any) { setLocError(e?.message || "Could not load the locations"); }
    finally { setLocLoading(false); }
  }, []);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const today = colomboToday();
    setDate(today); setMonth(today.slice(0, 7));
    setTo(today); setFrom(minusDays(today, 6));
    loadParams(); loadDaily(today);
  }, [loadParams, loadDaily]);

  useEffect(() => { if (tab === "report") loadLocations(); }, [tab, loadLocations]);

  const saveParam = async (e: React.FormEvent) => {
    e.preventDefault(); setNotice(null);
    try {
      await send("/api/manager/plant/gali/parameters", editId ? "PUT" : "POST", { ...form, id: editId });
      setForm({ name: "", unit: "", min: "", max: "" }); setEditId(null);
      ok(editId ? "Parameter updated." : "Parameter added."); loadParams();
    } catch (err) { fail(err); }
  };
  const delParam = async (p: Param) => {
    if (!confirm(`Delete parameter ${p.name}?`)) return;
    try { await send(`/api/manager/plant/gali/parameters?id=${p.id}`, "DELETE"); loadParams(); } catch (err) { fail(err); }
  };

  const rangeBad = mode === "range" && (!from || !to || from > to);
  const canDownload = mode === "month" ? !!month : !rangeBad;
  const download = async () => {
    setDownloading(true); setNotice(null);
    try {
      const period = mode === "month" ? `month=${month}` : `from=${from}&to=${to}`;
      const loc = locationId ? `&locationId=${encodeURIComponent(locationId)}` : "";
      await downloadFile(`/api/manager/plant/gali/report?${period}${loc}`, `Vacuum-Check-Report.pdf`);
    } catch (err) { fail(err); }
    finally { setDownloading(false); }
  };
  const preset = (days: number) => { const t = colomboToday(); setMode("range"); setTo(t); setFrom(minusDays(t, days - 1)); };

  const approved = daily?.filter((c) => c.decision === "APPROVED").length ?? 0;

  return (
    <div className="w-full min-w-0 space-y-4 sm:space-y-6">
      <Link href="/dashboard/manager/plant-operator" className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"><ArrowLeft size={14} /> Plant Operator</Link>
      <PageTitle icon={<Truck size={20} />} title="Gully Operator" sub="ES / PH ranges, daily data and the Vacuum Check Report." tile="from-emerald-400 to-teal-500 shadow-emerald-500/30" />
      <Tabs<Tab> value={tab} onChange={(t) => { setTab(t); setNotice(null); }} tabs={[
        { id: "parameters", label: "Parameters & Ranges" },
        { id: "daily", label: "Daily Data" }, { id: "report", label: "Report" },
      ]} />
      <NoticeBox notice={notice} />

      {tab === "parameters" && (
        <section className={`${glass} rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-4`}>
          <p className="text-xs text-slate-600">The Gully operator&apos;s Approval / Reject uses the <b>ES</b> and <b>PH</b> ranges below. Other parameters are listed for reference.</p>
          <form onSubmit={saveParam} className="grid grid-cols-2 lg:grid-cols-[1fr_120px_120px_120px_auto] gap-3 items-end">
            <div className="col-span-2 lg:col-span-1"><label className="block text-xs font-semibold text-slate-700 mb-1.5">Parameter</label>
              <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. ES" maxLength={40} /></div>
            <div><label className="block text-xs font-semibold text-slate-700 mb-1.5">Unit</label>
              <input className={inputClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="optional" /></div>
            <div><label className="block text-xs font-semibold text-slate-700 mb-1.5">Min</label>
              <input className={inputClass} type="number" step="any" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} /></div>
            <div><label className="block text-xs font-semibold text-slate-700 mb-1.5">Max</label>
              <input className={inputClass} type="number" step="any" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} /></div>
            <div className="col-span-2 lg:col-span-1 flex gap-2">
              <button type="submit" disabled={!form.name.trim() || form.min === "" || form.max === ""} className={btnPrimary}>{editId ? <Save size={16} /> : <PlusCircle size={16} />} {editId ? "Save" : "Add"}</button>
              {editId && <button type="button" className={btnGhost} onClick={() => { setEditId(null); setForm({ name: "", unit: "", min: "", max: "" }); }}>Cancel</button>}
            </div>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[480px]">
              <thead><tr className="text-left text-xs text-slate-600 border-b border-white/60">
                <th className="py-2 pr-3">Parameter</th><th className="py-2 pr-3">Unit</th><th className="py-2 pr-3">Min</th><th className="py-2 pr-3">Max</th><th className="py-2" /></tr></thead>
              <tbody>
                {params.map((p) => (
                  <tr key={p.id} className="border-b border-white/40 last:border-0 text-slate-700">
                    <td className="py-2 pr-3 font-semibold">{p.name}</td><td className="py-2 pr-3">{p.unit || "-"}</td>
                    <td className="py-2 pr-3">{p.min}</td><td className="py-2 pr-3">{p.max}</td>
                    <td className="py-2 flex gap-2 justify-end">
                      <button type="button" className={btnGhost} onClick={() => { setEditId(p.id); setForm({ name: p.name, unit: p.unit || "", min: String(p.min), max: String(p.max) }); }}>Edit</button>
                      <button type="button" className={btnDanger} onClick={() => delParam(p)}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "daily" && (
        <section className={`${glass} rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-4`}>
          <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <div className="sm:w-60"><label className="block text-xs font-semibold text-slate-700 mb-1.5">Date</label>
              <input type="date" className={inputClass} value={date} max={colomboToday()} onChange={(e) => { setDate(e.target.value); setDaily(null); if (e.target.value) loadDaily(e.target.value); }} /></div>
            {daily && <p className="text-sm text-slate-700 pb-2.5">{daily.length} checks - <span className="text-emerald-700 font-semibold">{approved} approved</span>, <span className="text-red-700 font-semibold">{daily.length - approved} rejected</span></p>}
          </div>
          {!daily ? <div className="h-16 rounded bg-white/50 animate-pulse" /> : daily.length === 0 ? <p className="text-sm text-slate-500">No checks on this day.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead><tr className="text-left text-xs text-slate-600 border-b border-white/60">
                  <th className="py-2 pr-3">Time</th><th className="py-2 pr-3">Vehicle</th><th className="py-2 pr-3">ES</th><th className="py-2 pr-3">PH</th><th className="py-2 pr-3">Decision</th><th className="py-2">By</th></tr></thead>
                <tbody>
                  {daily.map((c) => (
                    <tr key={c.id} className="border-b border-white/40 last:border-0 text-slate-700">
                      <td className="py-2 pr-3 whitespace-nowrap">{new Date(c.createdAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" })}</td>
                      <td className="py-2 pr-3 font-semibold">{c.vehicle.vehicleNumber}</td><td className="py-2 pr-3">{c.esValue}</td><td className="py-2 pr-3">{c.phValue}</td>
                      <td className="py-2 pr-3"><span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${c.decision === "APPROVED" ? "bg-emerald-400/20 text-emerald-700 border-emerald-400/40" : "bg-red-400/20 text-red-700 border-red-400/40"}`}>{c.decision === "APPROVED" ? "Approved" : "Rejected"}</span></td>
                      <td className="py-2">{c.checkedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "report" && (
        <section className={`${glass} rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-4`}>
          <p className="text-xs text-slate-600">Download the Vacuum Check Report (same layout as the Plant Operator report). Choose a whole month or any date range, and all locations or one location.</p>

          <div className="inline-flex rounded-xl bg-white/60 border border-white/70 p-1 text-xs font-semibold">
            {([["month", "Month"], ["range", "Date range"]] as [Mode, string][]).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setMode(id)}
                className={`px-4 py-1.5 rounded-lg cursor-pointer transition ${mode === id ? "bg-blue-600 text-white shadow" : "text-slate-600 hover:bg-white"}`}>{label}</button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:items-end">
            {mode === "month" ? (
              <div className="sm:w-52"><label className="block text-xs font-semibold text-slate-700 mb-1.5">Month</label>
                <input type="month" className={inputClass} value={month} max={colomboToday().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} /></div>
            ) : (
              <>
                <div className="sm:w-44"><label className="block text-xs font-semibold text-slate-700 mb-1.5">From</label>
                  <input type="date" className={inputClass} value={from} max={to || colomboToday()} onChange={(e) => setFrom(e.target.value)} /></div>
                <div className="sm:w-44"><label className="block text-xs font-semibold text-slate-700 mb-1.5">To</label>
                  <input type="date" className={inputClass} value={to} min={from || undefined} max={colomboToday()} onChange={(e) => setTo(e.target.value)} /></div>
              </>
            )}
            <div className="sm:w-64"><label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
              <GlassDropdown
                value={locationId}
                onChange={setLocationId}
                icon={MapPin}
                disabled={locLoading}
                placeholder={locLoading ? "Loading locations..." : "All locations"}
                options={[{ id: "", label: "All locations" }, ...locations.map((l) => ({ id: l.id, label: l.name, sub: `${l.code} - ${l.checks} check${l.checks === 1 ? "" : "s"}` }))]}
              />
            </div>
            <button type="button" onClick={download} disabled={!canDownload || downloading} className={btnPrimary}>{downloading ? <Spinner /> : <FileDown size={16} />} Download PDF</button>
          </div>

          {locError ? (
                <p className="text-[11px] text-red-600">{locError} <button type="button" onClick={loadLocations} className="underline font-semibold cursor-pointer">Retry</button></p>
              ) : !locLoading && locations.length === 0 ? (
                <p className="text-[11px] text-slate-500">No locations recorded yet. They appear here once operators enter a location in a Gully check.</p>
              ) : null}
          {mode === "range" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Quick:</span>
              {([["Today", 1], ["Last 7 days", 7], ["Last 30 days", 30], ["Last 90 days", 90]] as [string, number][]).map(([label, days]) => {
                const today = colomboToday();
                const active = to === today && from === minusDays(today, days - 1);
                return (
                  <button key={days} type="button" onClick={() => preset(days)} aria-pressed={active}
                    className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center transition ${active ? "bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-500/30" : "bg-white/70 border-white/70 text-slate-700 hover:bg-white"}`}>{label}</button>
                );
              })}
            </div>
          )}
          {rangeBad && from && to && <p className="text-xs text-red-600">The From date must be on or before the To date.</p>}
          {mode === "range" && <p className="text-[11px] text-slate-500">A period can be up to 366 days.</p>}
        </section>
      )}
    </div>
  );
}