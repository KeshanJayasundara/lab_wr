"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Edit3, FolderPlus, Microscope, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import {
  api, send, glass, inputClass, btnPrimary, btnGhost, btnDanger,
  GlassDropdown, PageTitle, Tabs, Toast, Spinner, type Notice,
} from "@/components/manager/plant/ui";
import Modal from "@/components/manager/microorganism/Modal";
import MicrobeChart from "@/components/manager/microorganism/MicrobeChart";
import ImportTab from "@/components/manager/microorganism/ImportTab";
import { MICROBE_COLORS, type MicrobeCategoryRow, type Organism } from "@/lib/microbe";

const BASE = "/api/manager/microorganisms";
const field = `${inputClass} !text-base pointer-fine:!text-sm`;
const ghost = `${btnGhost} !min-h-[44px] pointer-fine:!min-h-[36px] justify-center`;
const danger = `${btnDanger} !min-h-[44px] !min-w-[44px] pointer-fine:!min-h-[36px] pointer-fine:!min-w-0 justify-center`;

type Dialog =
  | { kind: "category"; id?: string; name: string }
  | { kind: "assign"; categoryId: string; names: string[] }
  | { kind: "edit"; organism: Organism; name: string; categoryId: string; color: string }
  | null;

export default function ManagerMicroorganismPage() {
  const [tab, setTab] = useState<"manage" | "chart" | "import">("manage");
  const [categories, setCategories] = useState<MicrobeCategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try {
      setCategories(await api<MicrobeCategoryRow[]>(`${BASE}/categories`));
    } catch (e: any) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Runs a save / delete request, shows the result and reloads the list
  const run = async (request: () => Promise<any>, done: string | ((r: any) => string)) => {
    setSaving(true);
    try {
      const r = await request();
      setNotice({ type: "success", text: typeof done === "string" ? done : done(r) });
      setDialog(null);
      await load();
    } catch (e: any) {
      setNotice({ type: "error", text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dialog || saving) return;
    if (dialog.kind === "category") {
      run(() => send(`${BASE}/categories`, dialog.id ? "PUT" : "POST", { id: dialog.id, name: dialog.name }), dialog.id ? "Category updated" : "Category added");
    } else if (dialog.kind === "assign") {
      run(() => send(BASE, "POST", { categoryId: dialog.categoryId, names: dialog.names }), (r) => `${r.added} microorganism(s) added`);
    } else {
      run(() => send(BASE, "PUT", { id: dialog.organism.id, name: dialog.name, categoryId: dialog.categoryId, color: dialog.color }), "Microorganism updated");
    }
  };

  const removeCategory = (c: MicrobeCategoryRow) => {
    if (!confirm(`Delete category "${c.name}"?`)) return;
    run(() => send(`${BASE}/categories?id=${c.id}`, "DELETE"), "Category deleted");
  };

  const removeOrganism = (o: Organism) => {
    const extra = o.records ? `\n\nIt has results in ${o.records} sample(s). Those results are kept, and technicians will no longer see it for new samples.` : "";
    if (!confirm(`Delete "${o.name}"?${extra}`)) return;
    run(() => send(`${BASE}?id=${o.id}`, "DELETE"), (r) => (r.kept ? "Removed. Old results are kept" : "Microorganism deleted"));
  };

  const openAssign = (categoryId = "") => setDialog({ kind: "assign", categoryId: categoryId || (categories.length === 1 ? categories[0].id : ""), names: [""] });
  const categoryOptions = categories.map((c) => ({ id: c.id, label: c.name }));
  const term = search.trim().toLowerCase();
  const visible = categories
    .map((c) => ({ ...c, matches: c.organisms.filter((o) => !term || c.name.toLowerCase().includes(term) || o.name.toLowerCase().includes(term)) }))
    .filter((c) => !term || c.matches.length > 0 || c.name.toLowerCase().includes(term));

  return (
    <div className="w-full space-y-4">
      <div className={`${glass} rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4`}>
        <PageTitle icon={<Microscope size={20} />} title="Microorganism" sub="Categories, microorganisms and their variation over time" tile="from-emerald-500 to-teal-600" />
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex gap-2">
          <button type="button" className={btnPrimary} onClick={() => setDialog({ kind: "category", name: "" })}>
            <FolderPlus size={16} /> Add Category
          </button>
          <button type="button" className={btnPrimary} disabled={categories.length === 0} title={categories.length === 0 ? "Add a category first" : undefined} onClick={() => openAssign()}>
            <Plus size={16} /> Assign Microorganism
          </button>
        </div>
      </div>

      <div className="[&_button]:min-h-[44px] [&_button]:flex-1 sm:[&_button]:flex-none">
        <Tabs tabs={[{ id: "manage", label: "Microorganisms" }, { id: "chart", label: "Analysis Chart" }, { id: "import", label: "Import Past Data" }]} value={tab} onChange={setTab} />
      </div>

      {tab === "chart" ? (
        <MicrobeChart />
      ) : tab === "import" ? (
        <ImportTab onImported={load} />
      ) : loading ? (
        <div className={`${glass} rounded-3xl p-10 flex justify-center text-blue-600`}><Spinner /></div>
      ) : categories.length === 0 ? (
        <div className={`${glass} rounded-3xl p-10 text-center text-sm text-slate-600`}>
          No categories yet. Press <strong>Add Category</strong> to create the first one.
        </div>
      ) : (
        <>
          <div className="relative w-full sm:max-w-sm">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={`${field} !pl-9`} placeholder="Search microorganism or category..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2 items-start">
            {visible.map((c) => (
              <section key={c.id} className={`${glass} rounded-3xl p-4 space-y-3 min-w-0`}>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
                  <h2 className="font-bold text-slate-900 break-words">
                    {c.name} <span className="text-xs font-medium text-slate-500">({c.organisms.filter((o) => o.isActive).length})</span>
                  </h2>
                  <div className="flex gap-1.5">
                    <button type="button" className={`${ghost} flex-1 sm:flex-none`} onClick={() => openAssign(c.id)}><Plus size={14} /> Assign</button>
                    <button type="button" className={`${ghost} !min-w-[44px] pointer-fine:!min-w-0`} aria-label={`Rename category ${c.name}`} onClick={() => setDialog({ kind: "category", id: c.id, name: c.name })}><Edit3 size={14} /></button>
                    <button type="button" className={danger} aria-label={`Delete category ${c.name}`} onClick={() => removeCategory(c)}><Trash2 size={14} /></button>
                  </div>
                </div>
                <ul className="space-y-1.5">
                  {c.matches.map((o) => (
                    <li key={o.id} className="flex items-center gap-2.5 rounded-2xl bg-white/60 border border-white/70 px-3 py-2">
                      <span className="w-3.5 h-3.5 rounded shrink-0" style={{ background: o.color }} />
                      <span className={`flex-1 min-w-0 break-words text-sm font-medium ${o.isActive ? "text-slate-800" : "text-slate-400 line-through"}`}>{o.name}</span>
                      {o.isActive ? (
                        <>
                          <button type="button" className={`${ghost} !min-w-[44px] pointer-fine:!min-w-0`} aria-label={`Edit ${o.name}`} onClick={() => setDialog({ kind: "edit", organism: o, name: o.name, categoryId: o.categoryId, color: o.color })}><Edit3 size={14} /><span className="hidden sm:inline">Edit</span></button>
                          <button type="button" className={danger} aria-label={`Delete ${o.name}`} onClick={() => removeOrganism(o)}><Trash2 size={14} /></button>
                        </>
                      ) : (
                        <button type="button" className={ghost} disabled={saving} onClick={() => run(() => send(BASE, "PUT", { id: o.id, isActive: true }), "Microorganism restored")}><RotateCcw size={14} /> Restore</button>
                      )}
                    </li>
                  ))}
                  {c.matches.length === 0 && <li className="text-xs text-slate-500 py-2 text-center">No microorganisms in this category yet</li>}
                </ul>
              </section>
            ))}
          </div>
          {visible.length === 0 && <p className="text-sm text-slate-600 text-center py-6">Nothing matches your search</p>}
        </>
      )}

      {dialog && (
        <Modal
          title={dialog.kind === "category" ? (dialog.id ? "Rename Category" : "Add Category") : dialog.kind === "assign" ? "Assign Microorganism" : "Edit Microorganism"}
          onClose={() => setDialog(null)}
        >
          <form onSubmit={submit} className="space-y-4">
            {dialog.kind === "category" && (
              <label className="block text-xs font-semibold text-slate-700 space-y-1">
                <span>Category name</span>
                <input autoFocus required maxLength={60} className={field} placeholder="e.g. Protozoa" value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} />
              </label>
            )}

            {dialog.kind !== "category" && (
              <div className="text-xs font-semibold text-slate-700 space-y-1">
                <span>{dialog.kind === "edit" ? "Category (change to move it)" : "Category"}</span>
                <GlassDropdown options={categoryOptions} value={dialog.categoryId} onChange={(categoryId) => setDialog({ ...dialog, categoryId })} placeholder="Select category..." />
              </div>
            )}

            {dialog.kind === "assign" && (
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700">Microorganism name(s)</span>
                {dialog.names.map((n, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      autoFocus={i === dialog.names.length - 1}
                      maxLength={80}
                      className={field}
                      placeholder="e.g. Vorticella"
                      value={n}
                      onChange={(e) => setDialog({ ...dialog, names: dialog.names.map((v, j) => (j === i ? e.target.value : v)) })}
                    />
                    {dialog.names.length > 1 && (
                      <button type="button" className={danger} aria-label="Remove this name" onClick={() => setDialog({ ...dialog, names: dialog.names.filter((_, j) => j !== i) })}><X size={14} /></button>
                    )}
                  </div>
                ))}
                <button type="button" className={ghost} disabled={dialog.names.length >= 50} onClick={() => setDialog({ ...dialog, names: [...dialog.names, ""] })}><Plus size={14} /> Add another</button>
              </div>
            )}

            {dialog.kind === "edit" && (
              <>
                <label className="block text-xs font-semibold text-slate-700 space-y-1">
                  <span>Name</span>
                  <input autoFocus required maxLength={80} className={field} value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} />
                </label>
                <div className="text-xs font-semibold text-slate-700 space-y-1.5">
                  <span>Chart colour</span>
                  <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
                    {MICROBE_COLORS.map((col) => (
                      <button key={col} type="button" aria-label={`Colour ${col}`} aria-pressed={dialog.color === col} onClick={() => setDialog({ ...dialog, color: col })} className={`w-10 h-10 pointer-fine:w-6 pointer-fine:h-6 rounded-lg cursor-pointer ${dialog.color === col ? "ring-2 ring-offset-2 ring-blue-600" : ""}`} style={{ background: col }} />
                    ))}
                    <input type="color" aria-label="Custom colour" value={dialog.color} onChange={(e) => setDialog({ ...dialog, color: e.target.value })} className="w-11 h-10 pointer-fine:w-9 pointer-fine:h-7 cursor-pointer" />
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
              <button type="button" className={ghost} onClick={() => setDialog(null)}>Cancel</button>
              <button
                type="submit"
                className={btnPrimary}
                disabled={saving || (dialog.kind === "assign" ? !dialog.categoryId || !dialog.names.some((n) => n.trim()) : !dialog.name.trim())}
              >
                {saving && <Spinner />} Save
              </button>
            </div>
          </form>
        </Modal>
      )}

      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}