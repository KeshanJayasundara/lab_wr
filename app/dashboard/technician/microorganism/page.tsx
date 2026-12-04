"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Microscope, Save, Trash2, Edit3, Plus, Minus, Search, ChevronDown, Eraser, Keyboard, X } from "lucide-react";
import { api, send, glass, inputClass, btnPrimary, btnGhost, btnDanger, PageTitle, Toast, Spinner, type Notice } from "@/components/manager/plant/ui";
import { MAX_COUNT, OTHER_CATEGORY, addDays, percent, todayColombo, type MicrobeCategoryRow, type Organism } from "@/lib/microbe";

const URL_BASE = "/api/technician/microorganisms";
const field = `${inputClass} !text-base pointer-fine:!text-sm`;
const ghost = `${btnGhost} !min-h-[44px] pointer-fine:!min-h-[36px] justify-center`;
const danger = `${btnDanger} !min-h-[44px] !min-w-[44px] pointer-fine:!min-h-[36px] pointer-fine:!min-w-0 justify-center`;

type Recent = { id: string; date: string; samplePoint: string; recordedBy: string; organisms: number; total: number };
type Data = {
  categories: MicrobeCategoryRow[];
  sample: { id: string; note: string; recordedBy: string; counts: Record<string, number> } | null;
  recent: Recent[];
  points: string[];
};

export default function TechnicianMicroorganismPage() {
  const [today, setToday] = useState("");
  const [date, setDate] = useState("");
  const [point, setPoint] = useState("");
  // The sample point is applied when the field is left, so typing does not reload on every letter
  const [appliedPoint, setAppliedPoint] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [countedOnly, setCountedOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const formRef = useRef<HTMLFormElement>(null);
  const latest = useRef(0);

  useEffect(() => {
    const t = todayColombo();
    setToday(t);
    setDate(t);
  }, []);

  const load = useCallback(async () => {
    if (!date) return;
    const request = ++latest.current;
    setLoading(true);
    try {
      const d = await api<Data>(`${URL_BASE}?${new URLSearchParams({ date, point: appliedPoint })}`);
      if (request !== latest.current) return;
      setData(d);
      setCounts(Object.fromEntries(Object.entries(d.sample?.counts ?? {}).map(([id, n]) => [id, String(n)])));
      setNote(d.sample?.note ?? "");
      setDirty(false);
    } catch (e: any) {
      if (request !== latest.current) return;
      setData(null);
      setNotice({ type: "error", text: e.message });
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [date, appliedPoint]);

  useEffect(() => { load(); }, [load]);

  // Browser warning when the tab is closed or refreshed with unsaved counts
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const canLeave = () => !dirty || confirm("The counts you typed are not saved. Discard them?");

  const open = (nextDate: string, nextPoint: string) => {
    if (nextDate === date && nextPoint.trim().toLowerCase() === appliedPoint.toLowerCase()) { setPoint(nextPoint); return; }
    if (!canLeave()) { setPoint(appliedPoint); return; }
    setDirty(false);
    setPoint(nextPoint);
    setLoading(true);
    setDate(nextDate);
    setAppliedPoint(nextPoint.trim().replace(/\s+/g, " "));
  };

  const organisms = data?.categories.flatMap((c) => c.organisms) ?? [];
  // "Other" is always shown, and always last
  const isOtherName = (n: string) => n.toLowerCase() === OTHER_CATEGORY.toLowerCase();
  const others = data?.categories.find((c) => isOtherName(c.name)) ?? { id: "other", name: OTHER_CATEGORY, organisms: [] };
  const sections = [...(data?.categories.filter((c) => !isOtherName(c.name)) ?? []), others];
  const numberOf = (id: string) => Number(counts[id] || 0);
  const total = organisms.reduce((a, o) => a + numberOf(o.id), 0);
  const pointPending = point.trim().replace(/\s+/g, " ").toLowerCase() !== appliedPoint.toLowerCase();

  const counted = organisms.filter((o) => numberOf(o.id) > 0).sort((a, b) => numberOf(b.id) - numberOf(a.id));
  const term = search.trim().toLowerCase();
  const filtering = !!term || countedOnly;
  const visible = sections
    .map((c) => ({ ...c, shown: c.organisms.filter((o) => (!term || o.name.toLowerCase().includes(term)) && (!countedOnly || numberOf(o.id) > 0)) }))
    .filter((c) => !filtering || c.shown.length > 0);
  const yesterday = today ? addDays(today, -1) : "";

  const setCount = (id: string, v: string) => {
    if (v !== "" && (!/^\d+$/.test(v) || Number(v) > MAX_COUNT)) return; // whole numbers only
    setCounts((prev) => ({ ...prev, [id]: v }));
    setDirty(true);
  };

  const step = (id: string, by: number) => {
    setCounts((prev) => {
      const n = Math.max(0, Math.min(MAX_COUNT, Number(prev[id] || 0) + by));
      return { ...prev, [id]: n === 0 ? "" : String(n) };
    });
    setDirty(true);
  };

  // Enter / Down = next microorganism, Up = previous, Ctrl + Enter = save
  const onCountKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { formRef.current?.requestSubmit(); return; }
    const inputs = Array.from(formRef.current?.querySelectorAll<HTMLInputElement>("input[data-count]") ?? []);
    inputs[inputs.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
  };

  const clearCounts = () => {
    if (!confirm("Clear all counts on this screen? (A saved sample does not change until you press Update)")) return;
    setCounts({});
    setDirty(true);
  };

  const toggleSection = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Adds a new microorganism to "Other". The list is updated in place, so typed counts are not lost
  const addOther = async (typed: string = newName) => {
    const name = typed.trim();
    if (!name || adding) return;
    setAdding(true);
    try {
      const r = (await send(URL_BASE, "PATCH", { name })) as { category: { id: string; name: string }; organism: Organism };
      setData((prev) => {
        if (!prev || prev.categories.some((c) => c.organisms.some((o) => o.id === r.organism.id))) return prev;
        const exists = prev.categories.some((c) => c.id === r.category.id);
        const list = exists ? prev.categories : [...prev.categories, { ...r.category, organisms: [] }];
        return { ...prev, categories: list.map((c) => (c.id === r.category.id ? { ...c, organisms: [...c.organisms, r.organism] } : c)) };
      });
      setNewName("");
      setSearch("");
      setCountedOnly(false);
      setCollapsed((prev) => { const next = new Set(prev); next.delete(r.category.id); next.delete("other"); return next; });
      // jump straight to the count box of the new one
      setTimeout(() => document.getElementById(`count-${r.organism.id}`)?.focus(), 100);
      setNotice({ type: "success", text: `"${r.organism.name}" added to ${r.category.name}. Now enter its count` });
    } catch (err: any) {
      setNotice({ type: "error", text: err.message });
    } finally {
      setAdding(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || loading || pointPending || total === 0) return;
    setSaving(true);
    try {
      const r = await send(URL_BASE, "POST", {
        date, point: appliedPoint, note,
        counts: Object.fromEntries(organisms.map((o) => [o.id, numberOf(o.id)])),
      }) as { updated: boolean };
      setNotice({ type: "success", text: r.updated ? "Sample updated" : "Sample saved" });
      await load();
    } catch (err: any) {
      setNotice({ type: "error", text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (s: Recent) => {
    if (!confirm(`Delete the sample of ${s.date}${s.samplePoint ? ` (${s.samplePoint})` : ""}?`)) return;
    try {
      await send(`${URL_BASE}?id=${s.id}`, "DELETE");
      setNotice({ type: "success", text: "Sample deleted" });
      await load();
    } catch (err: any) {
      setNotice({ type: "error", text: err.message });
    }
  };

  const chip = (on: boolean) =>
    `min-h-[44px] pointer-fine:min-h-[36px] max-w-full break-words px-4 sm:px-3 rounded-full border text-xs font-semibold cursor-pointer transition ${on ? "bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-500/30" : "bg-white/70 border-white/70 text-slate-700 hover:bg-white"}`;
  const stepButton =
    "w-11 h-11 shrink-0 rounded-xl flex items-center justify-center cursor-pointer select-none touch-manipulation transition active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed";

  return (
    <div className="w-full space-y-4">
      <div className={`${glass} rounded-3xl p-4 sm:p-5`}>
        <PageTitle icon={<Microscope size={20} />} title="Microorganism" sub="1. Choose the sample  2. Count each microorganism  3. Save. Percentages are calculated automatically" tile="from-emerald-500 to-teal-600" />
      </div>

      <form ref={formRef} onSubmit={save} className="space-y-4">
        <div className={`${glass} rounded-3xl p-4 grid gap-4 md:grid-cols-2 items-start`}>
          <div className="space-y-2 min-w-0">
            <label htmlFor="sample-date" className="block text-xs font-bold text-slate-700">Sample date</label>
            <input id="sample-date" type="date" required className={field} value={date} max={today} onChange={(e) => e.target.value && open(e.target.value, point)} />
            <div className="flex gap-2">
              <button type="button" className={`${chip(!!date && date === today)} flex-1 sm:flex-none`} onClick={() => open(today, point)}>Today</button>
              <button type="button" className={`${chip(!!date && date === yesterday)} flex-1 sm:flex-none`} onClick={() => open(yesterday, point)}>Yesterday</button>
            </div>
          </div>
          <div className="space-y-2 min-w-0">
            <label htmlFor="sample-point" className="block text-xs font-bold text-slate-700">Sample point (optional)</label>
            <input
              id="sample-point"
              list="microbe-points"
              maxLength={80}
              className={field}
              placeholder="Type or choose, e.g. Aeration Tank 01"
              value={point}
              onChange={(e) => setPoint(e.target.value)}
              onBlur={() => open(date, point)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); open(date, point); } }}
            />
            <datalist id="microbe-points">{data?.points.map((p) => <option key={p} value={p} />)}</datalist>
            {!!data?.recent.some((s) => s.samplePoint) && (
              <div className="flex flex-wrap gap-2">
                {[...new Set(data.recent.map((s) => s.samplePoint).filter(Boolean))].slice(0, 4).map((p) => {
                  const on = p.toLowerCase() === appliedPoint.toLowerCase();
                  return <button key={p} type="button" className={chip(on)} onClick={() => open(date, on ? "" : p)}>{p}</button>;
                })}
              </div>
            )}
          </div>
          {data?.sample && !loading && (
            <p className="md:col-span-2 text-xs font-semibold text-amber-700 bg-amber-500/10 border border-amber-400/40 rounded-xl px-3 py-2">
              A sample is already saved for this date and sample point (by {data.sample.recordedBy}). You are editing it.
            </p>
          )}
        </div>

        {loading ? (
          <div className={`${glass} rounded-3xl p-10 flex justify-center text-blue-600`}><Spinner /></div>
        ) : !data ? (
          <div className={`${glass} rounded-3xl p-10 text-center text-sm text-slate-600`}>Could not load the list. Refresh the page.</div>
        ) : (
          <>
            <div className={`${glass} rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center gap-2`}>
              <div className="relative flex-1 min-w-0">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  aria-label="Search microorganism"
                  className={`${field} !pl-9 !pr-11`}
                  placeholder="Search microorganism..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    formRef.current?.querySelector<HTMLInputElement>("input[data-count]")?.focus();
                  }}
                />
                {search && (
                  <button type="button" aria-label="Clear search" className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-slate-500 cursor-pointer" onClick={() => setSearch("")}><X size={15} /></button>
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" className={`${chip(!countedOnly)} flex-1 sm:flex-none`} onClick={() => setCountedOnly(false)}>All ({organisms.length})</button>
                <button type="button" className={`${chip(countedOnly)} flex-1 sm:flex-none`} onClick={() => setCountedOnly(true)}>Counted ({counted.length})</button>
              </div>
            </div>
            <p className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-600 px-2">
              <Keyboard size={13} /> Enter or ↓ = next · ↑ = previous · Ctrl + Enter = save
            </p>

            {visible.map((c) => {
              const isOther = isOtherName(c.name);
              const subtotal = c.organisms.reduce((a, o) => a + numberOf(o.id), 0);
              const isOpen = filtering || !collapsed.has(c.id);
              return (
                <section key={c.id} className={`${glass} rounded-3xl p-3 sm:p-4 space-y-3`}>
                  <button type="button" aria-expanded={isOpen} onClick={() => toggleSection(c.id)} className="w-full min-h-[44px] pointer-fine:min-h-0 flex items-center justify-between gap-2 px-1 text-left cursor-pointer">
                    <span className="flex items-center gap-2 min-w-0">
                      <ChevronDown size={18} className={`shrink-0 text-blue-600 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                      <span className="font-bold text-slate-900 break-words">{c.name}</span>
                      <span className="text-xs text-slate-500">({c.organisms.length})</span>
                    </span>
                    <span className="text-xs font-bold text-slate-700 bg-white/70 rounded-full px-3 py-1 shrink-0 tabular-nums">{subtotal} · {percent(subtotal, total).toFixed(1)}%</span>
                  </button>

                  {isOpen && (
                    <>
                      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3">
                        {c.shown.map((o) => {
                          const n = numberOf(o.id);
                          const share = percent(n, total);
                          return (
                            <div key={o.id} className={`rounded-2xl border p-3 space-y-2 transition ${n > 0 ? "bg-white/90 border-blue-300 shadow-sm" : "bg-white/55 border-white/70"}`}>
                              <div className="flex items-center justify-between gap-2">
                                <label htmlFor={`count-${o.id}`} className="flex items-center gap-2 min-w-0 text-sm font-semibold text-slate-800">
                                  <span className="w-3.5 h-3.5 rounded shrink-0" style={{ background: o.color }} />
                                  <span className="break-words min-w-0">{o.name}</span>
                                </label>
                                <span className={`text-sm font-bold tabular-nums shrink-0 ${n > 0 ? "text-slate-900" : "text-slate-400"}`}>{share.toFixed(2)}%</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button type="button" tabIndex={-1} aria-label={`Decrease ${o.name}`} disabled={n === 0} onClick={() => step(o.id, -1)} className={`${stepButton} bg-white border border-slate-200 text-slate-600 hover:bg-slate-100`}><Minus size={18} /></button>
                                <input
                                  id={`count-${o.id}`}
                                  data-count
                                  inputMode="numeric"
                                  enterKeyHint="next"
                                  autoComplete="off"
                                  className={`${inputClass} !text-lg text-center font-bold !px-1 min-w-0`}
                                  placeholder="0"
                                  value={counts[o.id] ?? ""}
                                  onFocus={(e) => e.target.select()}
                                  onKeyDown={onCountKey}
                                  onChange={(e) => setCount(o.id, e.target.value)}
                                />
                                <button type="button" tabIndex={-1} aria-label={`Increase ${o.name}`} onClick={() => step(o.id, 1)} className={`${stepButton} bg-blue-600 text-white shadow-md shadow-blue-500/30 hover:bg-blue-700`}><Plus size={20} /></button>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                                <div className="h-full rounded-full transition-all" style={{ width: `${share}%`, background: o.color }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {isOther && !filtering && (
                        <div className="rounded-2xl border border-dashed border-blue-400/60 bg-blue-500/5 p-3 space-y-2">
                          <label htmlFor="new-organism" className="block text-xs font-semibold text-slate-700">Found a microorganism that is not in the list? Type its name and add it</label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="new-organism"
                              maxLength={80}
                              autoComplete="off"
                              className={field}
                              placeholder="New microorganism name"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addOther(); } }}
                            />
                            <button type="button" className={`${btnPrimary} shrink-0`} disabled={adding || !newName.trim()} onClick={() => addOther()}>
                              {adding ? <Spinner /> : <Plus size={16} />} Add
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              );
            })}

            {filtering && visible.length === 0 && (
              <div className={`${glass} rounded-3xl p-6 text-center space-y-3`}>
                <p className="text-sm text-slate-700">{term ? `No microorganism matches "${search.trim()}"` : "Nothing counted yet"}</p>
                {term && !organisms.some((o) => o.name.toLowerCase().includes(term)) && (
                  <button type="button" className={btnPrimary} disabled={adding} onClick={() => addOther(search)}>
                    {adding ? <Spinner /> : <Plus size={16} />} Add &quot;{search.trim()}&quot; to {OTHER_CATEGORY}
                  </button>
                )}
              </div>
            )}

            <label className={`${glass} rounded-2xl p-4 block text-xs font-bold text-slate-700 space-y-2`}>
              <span>Note (optional)</span>
              <input maxLength={500} className={field} placeholder="Anything special about this sample" value={note} onChange={(e) => { setNote(e.target.value); setDirty(true); }} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            </label>

            {/* Always visible while scrolling */}
            <div className="sticky bottom-0 z-20 rounded-2xl sm:rounded-3xl bg-white/95 backdrop-blur-xl border border-white shadow-[0_-4px_32px_rgba(15,23,42,0.18)] p-2.5 sm:p-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] space-y-2">
              <div className="flex h-2 sm:h-3 rounded-full overflow-hidden bg-slate-200" aria-hidden>
                {counted.map((o) => (
                  <div key={o.id} className="h-full transition-all" title={`${o.name}: ${percent(numberOf(o.id), total).toFixed(2)}%`} style={{ width: `${percent(numberOf(o.id), total)}%`, background: o.color }} />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900 truncate"><span className="hidden sm:inline">Total count:</span><span className="sm:hidden">Total:</span> <span className="text-lg tabular-nums">{total}</span></p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {dirty ? <span className="font-bold text-amber-600">Not saved yet</span> : `${counted.length} counted`}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button type="button" aria-label="Clear all counts" className={`${btnGhost} !min-h-[44px] !min-w-[44px] justify-center`} disabled={total === 0} onClick={clearCounts}><Eraser size={15} /><span className="hidden sm:inline">Clear</span></button>
                  <button type="submit" className={btnPrimary} disabled={saving || pointPending || total === 0}>
                    {saving ? <Spinner /> : <Save size={16} />} {data.sample ? "Update" : "Save"}<span className="hidden sm:inline"> Sample</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </form>

      {!!data?.recent.length && (
        <div className={`${glass} rounded-3xl p-4 space-y-2`}>
          <h2 className="font-bold text-slate-900">Recent samples</h2>
          {data.recent.map((s) => (
            <div key={s.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 ${s.id === data.sample?.id ? "bg-blue-500/10 border-blue-400" : "bg-white/60 border-white/70"}`}>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 break-words">{s.date}{s.samplePoint ? ` · ${s.samplePoint}` : ""}</p>
                <p className="text-[11px] text-slate-500">{s.organisms} organism(s) · total count {s.total} · {s.recordedBy}</p>
              </div>
              <div className="flex gap-1.5 w-full sm:w-auto">
                <button type="button" className={`${ghost} flex-1 sm:flex-none`} onClick={() => { open(s.date, s.samplePoint); document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); }}><Edit3 size={14} /> Edit</button>
                <button type="button" className={danger} aria-label={`Delete sample of ${s.date}`} onClick={() => remove(s)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}