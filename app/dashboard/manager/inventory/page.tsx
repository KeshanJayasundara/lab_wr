"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Package,
  Loader2,
  Search,
  Trash2,
  Edit3,
  X,
  CheckCircle2,
  AlertCircle,
  FolderPlus,
  PackagePlus,
  Layers,
  ChevronDown,
  ChevronRight,
  Check,
  Folder,
  Plus,
  LayoutGrid,
  List as ListIcon,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatChem, formatUnit } from "@/lib/chemFormat";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";

const glassField =
  "w-full px-3.5 py-2.5 rounded-2xl border border-white/70 bg-white/60 backdrop-blur-xl text-sm font-medium text-slate-800 placeholder:text-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/60";

// Units offered in the dropdown. "Other" lets the manager type any other unit.
const UNIT_OPTIONS = ["kg", "g", "mg", "L", "mL", "pcs", "Tablet", "Box", "Bottle", "Pack", "Set"];
const OTHER = "Other";

type Item = { id: string; name: string; quantity: number; unit: string; categoryId: string; lowStockLevel: number; updatedAt: string };
type Category = { id: string; name: string; items: Item[] };
type ItemForm = { name: string; categoryId: string; quantity: string; unit: string; customUnit: string; lowStockLevel: string };

const emptyForm = (categoryId = ""): ItemForm => ({ name: "", categoryId, quantity: "", unit: "", customUnit: "", lowStockLevel: "" });

const toForm = (item: Item): ItemForm => {
  const known = item.unit === "" || UNIT_OPTIONS.includes(item.unit);
  return {
    name: item.name,
    categoryId: item.categoryId,
    quantity: String(item.quantity),
    unit: known ? item.unit : OTHER,
    customUnit: known ? "" : item.unit,
    lowStockLevel: String(item.lowStockLevel ?? 0),
  };
};

// Stock state of an item: "out" (0 left), "low" (at or below its low stock level) or "ok"
type StockInfo = { name: string; quantity: number; unit: string; lowStockLevel: number };
const stockState = (i: Pick<StockInfo, "quantity" | "lowStockLevel">): "out" | "low" | "ok" =>
  i.quantity <= 0 ? "out" : i.lowStockLevel > 0 && i.quantity <= i.lowStockLevel ? "low" : "ok";

const unitText = (u: string) => (u ? ` ${formatUnit(u)}` : "");

// Warning sentence for a low / empty item ("" when the stock is fine)
const lowMessage = (i: StockInfo) => {
  const st = stockState(i);
  if (st === "out") return `${formatChem(i.name)} is out of stock!`;
  if (st === "low") return `Low stock warning: ${formatChem(i.name)} is at ${fmtQty(i.quantity)}${unitText(i.unit)} (low level ${fmtQty(i.lowStockLevel)}${unitText(i.unit)}).`;
  return "";
};

const finalUnit = (f: ItemForm) => (f.unit === OTHER ? f.customUnit.trim() : f.unit);

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

// Each category gets its own accent colour (stable, based on its position in the list)
const CAT_COLORS = [
  "from-blue-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-fuchsia-500 to-pink-600",
  "from-sky-500 to-cyan-600",
  "from-violet-500 to-purple-600",
];

const plural = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const fmtQty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });

// Glass-effect dropdown (same look as the dropdowns on the Chemical Catalog page)
function GlassSelect({
  value,
  options,
  onChange,
  placeholder = "Select...",
  formatLabel,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  placeholder?: string;
  formatLabel?: (label: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const fmt = formatLabel ?? ((l: string) => l);
  const selected = value ? options.find((o) => o.value === value) : undefined;

  return (
    <div ref={ref} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`${glassField} cursor-pointer flex items-center justify-between gap-2 text-left`}
      >
        <span className={`truncate ${selected ? "text-slate-800 font-semibold" : "text-slate-400"}`}>
          {selected ? fmt(selected.label) : placeholder}
        </span>
        <ChevronDown size={16} className={`flex-shrink-0 text-slate-500 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <ul className="absolute z-50 mt-2 w-full origin-top rounded-2xl p-1.5 space-y-0.5 bg-white/95 backdrop-blur-2xl border border-white/80 shadow-2xl max-h-48 overflow-y-auto">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li
                key={opt.value || "__none"}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                  isSelected ? "bg-blue-500 text-white font-semibold" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>{fmt(opt.label)}</span>
                {isSelected && <Check size={14} className="flex-shrink-0" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Name / category / quantity / unit fields (used by the "Add Item" card and the edit pop-up)
function ItemFields({
  form,
  setForm,
  categories,
  mode,
}: {
  form: ItemForm;
  setForm: (f: ItemForm) => void;
  categories: Category[];
  mode: "add" | "edit";
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-bold text-slate-700 mb-1.5">Category *</label>
        <GlassSelect
          value={form.categoryId}
          onChange={(v) => setForm({ ...form, categoryId: v })}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          placeholder="Select a category..."
        />
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-700 mb-1.5">Item name *</label>
        <input
          type="text"
          value={form.name}
          maxLength={100}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. Sodium Hydroxide NaOH"
          className={glassField}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Quantity *</label>
          <input
            type="number"
            min="0"
            step="any"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            placeholder="0"
            className={glassField}
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Unit <span className="font-medium text-slate-400">(optional)</span>
          </label>
          <GlassSelect
            value={form.unit}
            onChange={(v) => setForm({ ...form, unit: v })}
            options={[
              { value: "", label: "No unit" },
              ...UNIT_OPTIONS.map((u) => ({ value: u, label: u })),
              { value: OTHER, label: "Other..." },
            ]}
            placeholder="Select unit..."
            formatLabel={formatUnit}
          />
        </div>
      </div>

      {form.unit === OTHER && (
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Custom unit</label>
          <input
            type="text"
            value={form.customUnit}
            maxLength={20}
            onChange={(e) => setForm({ ...form, customUnit: e.target.value })}
            placeholder="e.g. Cylinder"
            className={glassField}
          />
        </div>
      )}

      {mode === "add" ? (
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Low stock level <span className="font-medium text-slate-400">(optional)</span>
          </label>
          <input
            type="number"
            min="0"
            step="any"
            value={form.lowStockLevel}
            onChange={(e) => setForm({ ...form, lowStockLevel: e.target.value })}
            placeholder="e.g. 10"
            className={glassField}
          />
          <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
            You get a warning when the stock falls to this level or below. It can only be set now, when the item is first added.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-amber-50/80 border border-amber-200/70 px-3.5 py-2.5 text-xs text-slate-600">
          <span className="font-bold text-slate-800">Low stock level: </span>
          {Number(form.lowStockLevel) > 0 ? `${fmtQty(Number(form.lowStockLevel))}${unitText(finalUnit(form))}` : "Not set"}
          <span className="text-slate-400"> (fixed when the item was added)</span>
        </div>
      )}
    </div>
  );
}

export default function InventoryManagementPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "warning" } | null>(null);

  // Step 1: add category
  const [catName, setCatName] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  // Step 2: add item
  const [itemForm, setItemForm] = useState<ItemForm>(emptyForm());
  const [savingItem, setSavingItem] = useState(false);

  // Pop-ups
  const [editItem, setEditItem] = useState<{ id: string; form: ItemForm } | null>(null);
  const [renameCat, setRenameCat] = useState<{ id: string; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: "item" | "category"; id: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // "Add stock" pop-up: new stock is ADDED to the current quantity (fromAdd = opened because the item already exists)
  const [restock, setRestock] = useState<{ item: Item; amount: string; fromAdd: boolean } | null>(null);

  // Collapsed categories (everything is open by default) + the Add Item form (for the per-category shortcut)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const itemFormRef = useRef<HTMLFormElement>(null);

  // Category cards: side by side (2 columns on wide screens) or one under another
  const [layout, setLayout] = useState<"grid" | "list">("grid");

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const load = async () => {
    try {
      const res = await fetch("/api/manager/inventory", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load inventory");
      setCategories(json.data);
      setLoadError("");
    } catch (e) {
      setLoadError(errMsg(e, "Failed to load inventory"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Small helper for every create / update / delete call
  const call = async (url: string, method: string, body?: object) => {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json.error || "Something went wrong");
    return json;
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return setToast({ message: "Please enter a category name", type: "error" });
    setSavingCat(true);
    try {
      const json = await call("/api/manager/inventory/categories", "POST", { name: catName });
      setCatName("");
      setItemForm((f) => (f.categoryId ? f : { ...f, categoryId: json.data.id })); // preselect the first category
      setToast({ message: `Category "${json.data.name}" added`, type: "success" });
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
    } finally {
      setSavingCat(false);
    }
  };

  const validateItem = (f: ItemForm) => {
    if (!f.categoryId) return "Please select a category";
    if (!f.name.trim()) return "Please enter the item name";
    if (f.quantity === "" || isNaN(Number(f.quantity)) || Number(f.quantity) < 0) return "Please enter a valid quantity";
    if (f.lowStockLevel !== "" && (isNaN(Number(f.lowStockLevel)) || Number(f.lowStockLevel) < 0)) return "Low stock level must be a valid number";
    return "";
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateItem(itemForm);
    if (problem) return setToast({ message: problem, type: "error" });

    // Same item already in this category? Then the quantity is added to the stock it already has
    const typed = itemForm.name.trim().replace(/\s+/g, " ").toLowerCase();
    const existing = categories.find((c) => c.id === itemForm.categoryId)?.items.find((i) => i.name.toLowerCase() === typed);
    if (existing) {
      setRestock({ item: existing, amount: itemForm.quantity, fromAdd: true });
      return;
    }

    setSavingItem(true);
    try {
      const json = await call("/api/manager/inventory/items", "POST", {
        name: itemForm.name,
        categoryId: itemForm.categoryId,
        quantity: itemForm.quantity,
        unit: finalUnit(itemForm),
        lowStockLevel: itemForm.lowStockLevel,
      });
      setItemForm(emptyForm(itemForm.categoryId)); // keep the category selected for quick multiple entries
      const warn = lowMessage(json.data as Item);
      setToast(warn ? { message: `Item added. ${warn}`, type: "warning" } : { message: "Item added successfully", type: "success" });
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
    } finally {
      setSavingItem(false);
    }
  };

  const saveEdit = async () => {
    if (!editItem) return;
    const problem = validateItem(editItem.form);
    if (problem) return setToast({ message: problem, type: "error" });

    setBusy(true);
    try {
      const json = await call("/api/manager/inventory/items", "PUT", {
        id: editItem.id,
        name: editItem.form.name,
        categoryId: editItem.form.categoryId,
        quantity: editItem.form.quantity,
        unit: finalUnit(editItem.form),
      });
      setEditItem(null);
      const warn = lowMessage(json.data as Item);
      setToast(warn ? { message: `Item updated. ${warn}`, type: "warning" } : { message: "Item updated successfully", type: "success" });
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const saveRestock = async () => {
    if (!restock) return;
    const amount = Number(restock.amount);
    if (restock.amount === "" || !Number.isFinite(amount) || amount <= 0) {
      return setToast({ message: "Enter a quantity greater than 0", type: "error" });
    }

    setBusy(true);
    try {
      const json = await call("/api/manager/inventory/items", "PATCH", { id: restock.item.id, addQuantity: restock.amount });
      const updated = json.data as Item;
      if (restock.fromAdd) setItemForm(emptyForm(restock.item.categoryId));
      setRestock(null);
      const warn = lowMessage(updated);
      setToast({
        message: `Added ${fmtQty(amount)}${unitText(updated.unit)}. New stock: ${fmtQty(updated.quantity)}${unitText(updated.unit)}.${warn ? " " + warn : ""}`,
        type: warn ? "warning" : "success",
      });
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async () => {
    if (!renameCat) return;
    setBusy(true);
    try {
      await call("/api/manager/inventory/categories", "PUT", renameCat);
      setRenameCat(null);
      setToast({ message: "Category renamed", type: "success" });
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!confirmDel) return;
    setBusy(true);
    try {
      const path = confirmDel.kind === "item" ? "items" : "categories";
      await call(`/api/manager/inventory/${path}?id=${encodeURIComponent(confirmDel.id)}`, "DELETE");
      setToast({ message: `${confirmDel.kind === "item" ? "Item" : "Category"} deleted`, type: "success" });
      setConfirmDel(null);
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
      setConfirmDel(null);
    } finally {
      setBusy(false);
    }
  };

  const toggleCategory = (id: string) => setCollapsed((c) => ({ ...c, [id]: !c[id] }));
  const setAllCollapsed = (value: boolean) => setCollapsed(Object.fromEntries(categories.map((c) => [c.id, value])));

  // "Add item" button on a category: select that category in the form and jump to it
  const addItemTo = (categoryId: string) => {
    setItemForm((f) => ({ ...f, categoryId }));
    itemFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  // Search filters the items; a category stays visible while its name matches
  const q = search.trim().toLowerCase();
  const visible = useMemo(
    () =>
      categories
        .map((c) => {
          const catMatches = c.name.toLowerCase().includes(q);
          const items = q ? (catMatches ? c.items : c.items.filter((i) => i.name.toLowerCase().includes(q) || i.unit.toLowerCase().includes(q))) : c.items;
          return { ...c, items, show: !q || catMatches || items.length > 0 };
        })
        .filter((c) => c.show),
    [categories, q]
  );

  const totalItems = categories.reduce((sum, c) => sum + c.items.length, 0);
  const lowItems = categories.flatMap((c) => c.items.filter((i) => stockState(i) !== "ok").map((i) => ({ ...i, categoryName: c.name })));

  return (
    <div className="w-full space-y-6 p-4 sm:p-6 relative">
      {/* Header */}
      <div className={`${glass} flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4 p-6 rounded-3xl`}>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-3">
            <span className="p-2.5 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg">
              <Package size={22} />
            </span>
            Inventory Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            First create a category, then add the lab items (chemicals, glassware ...) with their quantity and unit.
          </p>
        </div>
        <div className="flex gap-3 flex-shrink-0">
          <span className="text-xs font-bold text-blue-700 bg-blue-500/10 px-4 py-2 rounded-full">{categories.length} categories</span>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-500/10 px-4 py-2 rounded-full">{totalItems} items</span>
          {lowItems.length > 0 && (
            <span className="text-xs font-bold text-amber-800 bg-amber-400/20 border border-amber-400/40 px-4 py-2 rounded-full flex items-center gap-1.5">
              <AlertTriangle size={13} /> {lowItems.length} low stock
            </span>
          )}
        </div>
      </div>

      {/* Low stock warning */}
      {lowItems.length > 0 && (
        <div className="rounded-3xl bg-amber-100/70 backdrop-blur-2xl border border-amber-300/60 shadow-[0_8px_32px_rgba(180,83,9,0.12)] p-5">
          <h3 className="font-bold text-sm text-amber-900 flex items-center gap-2">
            <AlertTriangle size={18} /> Low stock warning: {lowItems.length} {lowItems.length === 1 ? "item needs" : "items need"} restocking
          </h3>
          <ul className="mt-3 grid grid-cols-1 xl:grid-cols-2 gap-2">
            {lowItems.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 bg-white/70 border border-white rounded-2xl px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">
                    {formatChem(i.name)} <span className="text-[11px] font-medium text-slate-500">· {i.categoryName}</span>
                  </p>
                  <p className={`text-[11px] font-semibold ${stockState(i) === "out" ? "text-red-600" : "text-amber-700"}`}>
                    {stockState(i) === "out" ? "Out of stock" : `Only ${fmtQty(i.quantity)}${unitText(i.unit)} left`}
                    {i.lowStockLevel > 0 && <span className="font-medium text-slate-500"> (low level {fmtQty(i.lowStockLevel)}{unitText(i.unit)})</span>}
                  </p>
                </div>
                <button
                  onClick={() => setRestock({ item: i, amount: "", fromAdd: false })}
                  className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 shadow cursor-pointer"
                >
                  <Plus size={13} /> Add stock
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Step 1 + Step 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Step 1: category */}
        <form onSubmit={addCategory} className={`${glass} p-6 rounded-3xl space-y-4`}>
          <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Add Category
          </h3>
          <p className="text-xs text-slate-600">e.g. Chemicals, Glassware, Equipment, Safety Items</p>
          <div className="flex gap-3">
            <input
              type="text"
              value={catName}
              maxLength={60}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category name"
              className={glassField}
            />
            <Button
              type="submit"
              disabled={savingCat}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-11 px-5 font-semibold shadow-lg cursor-pointer flex items-center gap-2 flex-shrink-0"
            >
              {savingCat ? <Loader2 size={16} className="animate-spin" /> : <FolderPlus size={16} />} Add
            </Button>
          </div>
        </form>

        {/* Step 2: item */}
        <form ref={itemFormRef} onSubmit={addItem} className={`${glass} relative z-20 p-6 rounded-3xl space-y-4`}>
          <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            Add Item
          </h3>
          {categories.length === 0 ? (
            <p className="text-xs font-semibold text-amber-700 bg-amber-100/70 rounded-2xl px-4 py-3">
              Add a category first (step 1), then you can add items to it.
            </p>
          ) : (
            <>
              <ItemFields mode="add" form={itemForm} setForm={setItemForm} categories={categories} />
              <Button
                type="submit"
                disabled={savingItem}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl h-11 font-semibold shadow-lg cursor-pointer flex items-center justify-center gap-2"
              >
                {savingItem ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />} Add Item
              </Button>
            </>
          )}
        </form>
      </div>

      {/* Items, grouped by category */}
      <div className={`${glass} p-6 rounded-3xl space-y-5`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/60 pb-3">
          <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
            <Layers size={18} className="text-blue-600" /> Inventory by Category
          </h3>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {categories.length > 1 && !q && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                <button type="button" onClick={() => setAllCollapsed(false)} className="px-2.5 py-1 rounded-full hover:bg-blue-500/10 cursor-pointer">
                  Expand all
                </button>
                <span className="text-slate-300">|</span>
                <button type="button" onClick={() => setAllCollapsed(true)} className="px-2.5 py-1 rounded-full hover:bg-blue-500/10 cursor-pointer">
                  Collapse all
                </button>
              </div>
            )}
            <div className="hidden xl:flex items-center gap-1 p-1 rounded-full bg-white/60 border border-white/70">
              <button
                type="button"
                onClick={() => setLayout("grid")}
                title="Show categories in 2 columns"
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${layout === "grid" ? "bg-blue-600 text-white shadow" : "text-slate-500 hover:bg-white"}`}
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                onClick={() => setLayout("list")}
                title="Show categories one under another"
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${layout === "list" ? "bg-blue-600 text-white shadow" : "text-slate-500 hover:bg-white"}`}
              >
                <ListIcon size={15} />
              </button>
            </div>
            <div className="relative w-full sm:w-72">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, unit or category..."
                className={`${glassField} pl-9`}
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="animate-spin text-blue-600" size={28} />
          </div>
        ) : loadError ? (
          <p className="py-10 text-center text-sm font-semibold text-red-600">{loadError}</p>
        ) : categories.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No categories yet. Add your first category above.</p>
        ) : visible.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">Nothing matches your search.</p>
        ) : (
          <div className={layout === "grid" ? "grid grid-cols-1 xl:grid-cols-2 gap-4 items-start" : "space-y-4"}>
            {visible.map((cat) => {
              const total = categories.find((c) => c.id === cat.id)?.items.length ?? 0;
              const isOpen = q ? true : !collapsed[cat.id]; // searching always shows the matches
              const color = CAT_COLORS[Math.max(0, categories.findIndex((c) => c.id === cat.id)) % CAT_COLORS.length];

              return (
                <section key={cat.id} className="rounded-2xl bg-white/50 border border-white/70 overflow-hidden">
                  {/* Category header */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3 bg-white/60">
                    <button
                      type="button"
                      onClick={() => !q && toggleCategory(cat.id)}
                      aria-expanded={isOpen}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <ChevronRight size={16} className={`shrink-0 text-slate-500 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} />
                      <span className={`p-2 rounded-xl bg-gradient-to-br ${color} text-white shadow shrink-0`}>
                        <Folder size={15} />
                      </span>
                      <span className="font-bold text-sm text-slate-900 truncate">{cat.name}</span>
                      <span className="text-[11px] font-bold text-blue-700 bg-blue-500/10 px-2.5 py-0.5 rounded-full shrink-0">
                        {q && cat.items.length !== total ? `${cat.items.length} of ${total} items` : plural(total)}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => addItemTo(cat.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/10 transition-all cursor-pointer"
                        title={`Add an item to ${cat.name}`}
                      >
                        <Plus size={14} /> <span className="hidden sm:inline">Add item</span>
                      </button>
                      <button
                        onClick={() => setRenameCat({ id: cat.id, name: cat.name })}
                        className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-500/10 transition-all cursor-pointer"
                        title="Rename category"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        onClick={() => setConfirmDel({ kind: "category", id: cat.id, label: cat.name })}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
                        title="Delete category"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Items */}
                  {isOpen &&
                    (cat.items.length === 0 ? (
                      <div className="px-4 py-6 text-center border-t border-white/70">
                        <p className="text-xs text-slate-500">No items in this category yet.</p>
                        <button onClick={() => addItemTo(cat.id)} className="mt-2 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer">
                          + Add the first item
                        </button>
                      </div>
                    ) : (
                      <>
                        <ul className="divide-y divide-white/70 border-t border-white/70">
                          {cat.items.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/60 transition-colors">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-800 break-words flex flex-wrap items-center gap-2">
                                  {formatChem(item.name)}
                                  {stockState(item) === "out" && (
                                    <span className="text-[10px] font-bold text-red-700 bg-red-500/10 border border-red-400/30 px-2 py-0.5 rounded-full">Out of stock</span>
                                  )}
                                  {stockState(item) === "low" && (
                                    <span className="text-[10px] font-bold text-amber-800 bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                                      <AlertTriangle size={10} /> Low stock
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Updated {fmtDate(item.updatedAt)}
                                  {item.lowStockLevel > 0 && <span> · Low level {fmtQty(item.lowStockLevel)}{unitText(item.unit)}</span>}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-sm font-bold tabular-nums whitespace-nowrap px-3 py-1 rounded-xl border ${
                                    stockState(item) === "out"
                                      ? "text-red-700 bg-red-500/10 border-red-400/30"
                                      : stockState(item) === "low"
                                      ? "text-amber-800 bg-amber-400/20 border-amber-400/40"
                                      : "text-slate-900 bg-white/70 border-white"
                                  }`}
                                >
                                  {fmtQty(item.quantity)}
                                  {item.unit && <span className="text-slate-500 font-semibold"> {formatUnit(item.unit)}</span>}
                                </span>
                                <button
                                  onClick={() => setRestock({ item, amount: "", fromAdd: false })}
                                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 transition-all cursor-pointer"
                                  title="Add stock (new stock arrived)"
                                >
                                  <PackagePlus size={15} />
                                </button>
                                <button
                                  onClick={() => setEditItem({ id: item.id, form: toForm(item) })}
                                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-500/10 transition-all cursor-pointer"
                                  title="Edit item"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={() => setConfirmDel({ kind: "item", id: item.id, label: item.name })}
                                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
                                  title="Delete item"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </>
                    ))}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit item pop-up */}
      {editItem && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setEditItem(null)}>
         <div className="flex min-h-full items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">Edit Item</h3>
              <button onClick={() => setEditItem(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={20} />
              </button>
            </div>
            <ItemFields mode="edit" form={editItem.form} setForm={(f) => setEditItem({ ...editItem, form: f })} categories={categories} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setEditItem(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                Cancel
              </Button>
              <Button onClick={saveEdit} disabled={busy} className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                {busy && <Loader2 size={14} className="animate-spin" />} Save Changes
              </Button>
            </div>
          </div>
         </div>
        </div>
      )}

      {/* Add stock pop-up */}
      {restock && (() => {
        const amt = Number(restock.amount);
        const valid = restock.amount !== "" && Number.isFinite(amt) && amt > 0;
        const after = restock.item.quantity + (valid ? amt : 0);
        const afterState = stockState({ quantity: after, lowStockLevel: restock.item.lowStockLevel });
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setRestock(null)}>
            <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
                    <PackagePlus size={16} />
                  </span>
                  Add Stock
                </h3>
                <button onClick={() => setRestock(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X size={20} />
                </button>
              </div>

              {restock.fromAdd && (
                <p className="text-[11px] font-semibold text-blue-800 bg-blue-100/70 rounded-2xl px-3.5 py-2.5 leading-relaxed">
                  This item already exists in this category, so the quantity will be added to its current stock (no duplicate is created).
                </p>
              )}

              <div className="rounded-2xl bg-slate-50/90 border border-slate-200/70 px-4 py-3 space-y-1">
                <p className="text-sm font-bold text-slate-900">{formatChem(restock.item.name)}</p>
                <p className="text-xs text-slate-600">
                  Current stock: <span className="font-bold text-slate-800">{fmtQty(restock.item.quantity)}{unitText(restock.item.unit)}</span>
                </p>
                {restock.item.lowStockLevel > 0 && (
                  <p className="text-[11px] text-slate-500">Low stock level: {fmtQty(restock.item.lowStockLevel)}{unitText(restock.item.unit)}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Quantity received{restock.item.unit ? ` (${formatUnit(restock.item.unit)})` : ""} *
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  autoFocus
                  value={restock.amount}
                  onChange={(e) => setRestock({ ...restock, amount: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && saveRestock()}
                  placeholder="e.g. 20"
                  className={glassField}
                />
              </div>

              {valid && (
                <p className={`text-xs font-semibold rounded-2xl px-3.5 py-2.5 ${afterState === "ok" ? "text-emerald-800 bg-emerald-100/70" : "text-amber-800 bg-amber-100/80"}`}>
                  New stock will be {fmtQty(after)}{unitText(restock.item.unit)}
                  {afterState !== "ok" && " (still at or below the low stock level)"}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button onClick={() => setRestock(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                  Cancel
                </Button>
                <Button onClick={saveRestock} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                  {busy && <Loader2 size={14} className="animate-spin" />} Add Stock
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Rename category pop-up */}
      {renameCat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setRenameCat(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">Rename Category</h3>
              <button onClick={() => setRenameCat(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={20} />
              </button>
            </div>
            <input
              type="text"
              value={renameCat.name}
              maxLength={60}
              autoFocus
              onChange={(e) => setRenameCat({ ...renameCat, name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && saveRename()}
              className={glassField}
            />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setRenameCat(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                Cancel
              </Button>
              <Button onClick={saveRename} disabled={busy} className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                {busy && <Loader2 size={14} className="animate-spin" />} Save
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {confirmDel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setConfirmDel(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-bold text-base text-slate-900">Delete {confirmDel.kind}?</h3>
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-slate-800">{formatChem(confirmDel.label)}</span> will be permanently deleted.
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmDel(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                Cancel
              </Button>
              <Button onClick={doDelete} disabled={busy} className="bg-red-600 hover:bg-red-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                {busy && <Loader2 size={14} className="animate-spin" />} Delete
              </Button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-[60] max-w-[calc(100vw-3rem)] sm:max-w-md flex items-center gap-3 px-4 py-3 rounded-2xl bg-white/90 backdrop-blur-2xl border border-white shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-300">
          {toast.type === "success" ? (
            <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0" />
          ) : toast.type === "warning" ? (
            <AlertTriangle size={18} className="text-amber-600 flex-shrink-0" />
          ) : (
            <AlertCircle size={18} className="text-red-600 flex-shrink-0" />
          )}
          <span className="text-xs font-semibold text-slate-800">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}