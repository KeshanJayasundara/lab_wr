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
  ChevronLeft,
  ChevronRight,
  Check,
  Folder,
  Plus,
  LayoutGrid,
  List as ListIcon,
  AlertTriangle,
  QrCode,
  CalendarDays,
  CalendarRange,
  CalendarClock,
  PackageMinus,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatChem, formatUnit } from "@/lib/chemFormat";
import { isChemicalCategory, isEquipmentCategory, normalizeExpiryInput, serialCode, expiryState, expiryText, formatDateOnly, EXPIRY_WARN_DAYS } from "@/lib/inventory";
import BatchQrModal, { QrBatch } from "@/components/manager/BatchQrModal";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";

const glassField =
  "w-full px-3.5 py-2.5 rounded-2xl border border-white/70 bg-white/60 backdrop-blur-xl text-sm font-medium text-slate-800 placeholder:text-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500/60";

// Units offered in the dropdown. "Other" lets the manager type any other unit.
const UNIT_OPTIONS = ["kg", "g", "mg", "L", "mL", "pcs", "Tablet", "Box", "Bottle", "Pack", "Set"];
const OTHER = "Other";

// Dropdown units = the built-in list + every custom unit already saved on an item, so a unit typed once
// under "Other..." is offered in the dropdown from then on.
const unitChoices = (categories: Category[]): string[] => {
  const seen = new Set(UNIT_OPTIONS.map((u) => u.toLowerCase()));
  const extra: string[] = [];
  for (const c of categories) {
    for (const i of c.items) {
      const u = (i.unit ?? "").trim();
      if (u && !seen.has(u.toLowerCase())) {
        seen.add(u.toLowerCase());
        extra.push(u);
      }
    }
  }
  return [...UNIT_OPTIONS, ...extra.sort((a, b) => a.localeCompare(b))];
};

// A typed custom unit that matches a known unit (any capitalisation) uses the known spelling, so "KG" never makes a second "kg".
const matchUnit = (typed: string, choices: string[]) => choices.find((u) => u.toLowerCase() === typed.toLowerCase()) ?? typed;

// Quick-pick chemical names for the Add Item form (same list as the Chemical Catalog page).
// They are typed in plain text; formatChem() shows them in the standard format (H2SO4 -> H₂SO₄).
const COMMON_CHEMICALS = [
  "Aluminum Sulfate (Alum)",
  "Chlorine Cl2",
  "Sodium Hydroxide NaOH",
  "Calcium Hydroxide Ca(OH)2",
  "Sulfuric Acid H2SO4",
  "Hydrochloric Acid HCl",
  "Ferric Chloride FeCl3",
  "Ammonia NH3",
  "Poly Aluminium Chloride (PAC)",
  "Sodium Hypochlorite NaOCl",
];

type Batch = { id: string; serialNo: number; expiryDate: string | null; quantity: number }; // expiryDate null = no expiry date
type Item = {
  id: string;
  name: string;
  model: string;
  quantity: number;
  unit: string;
  categoryId: string;
  lowStockLevel: number;
  updatedAt: string;
  batches: Batch[]; // Chemical category only
};
type Removal = {
  id: string;
  itemName: string;
  itemModel?: string; // model of the removed item (older records have none)
  categoryName: string;
  quantity: number;
  unit: string;
  reason: string;
  note: string;
  serialNo: number | null;
  removedBy: string;
  createdAt: string;
};
type Category = { id: string; name: string; items: Item[] };
type ItemForm = { name: string; model: string; categoryId: string; quantity: string; unit: string; customUnit: string; lowStockLevel: string; expiryDate: string };

const emptyForm = (categoryId = ""): ItemForm => ({ name: "", model: "", categoryId, quantity: "", unit: "", customUnit: "", lowStockLevel: "", expiryDate: "" });

const toForm = (item: Item, choices: string[] = UNIT_OPTIONS): ItemForm => {
  const known = item.unit === "" || choices.includes(item.unit);
  return {
    name: item.name,
    model: item.model ?? "",
    categoryId: item.categoryId,
    quantity: String(item.quantity),
    unit: known ? item.unit : OTHER,
    customUnit: known ? "" : item.unit,
    lowStockLevel: String(item.lowStockLevel ?? 0),
    expiryDate: "",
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

// Why stock was taken out (Recent Activity)
const REASON_STYLE: Record<string, { label: string; cls: string }> = {
  BROKEN: { label: "Broken", cls: "text-red-700 bg-red-500/10 border-red-400/30" },
  DISMISSED: { label: "Dismissed", cls: "text-orange-700 bg-orange-500/10 border-orange-400/30" },
  OTHER: { label: "Other", cls: "text-slate-700 bg-slate-500/10 border-slate-400/30" },
  EXPIRED: { label: "Expired", cls: "text-purple-700 bg-purple-500/10 border-purple-400/30" },
  EXPIRING_SOON: { label: "Expiring soon", cls: "text-amber-800 bg-amber-400/20 border-amber-400/40" },
  BATCH_REMOVED: { label: "Batch removed", cls: "text-rose-700 bg-rose-500/10 border-rose-400/30" },
};

// Today as "YYYY-MM-DD" in the browser's time zone (earliest date the date picker allows)
const todayInput = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const finalUnit = (f: ItemForm, choices: string[] = UNIT_OPTIONS) => (f.unit === OTHER ? matchUnit(f.customUnit.trim(), choices) : f.unit);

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

// Items shown per page inside each category
const PAGE_SIZE = 5;
// Recent Activity: records are shown for this many days after the removal, then hidden automatically
// (they are NOT deleted from the database). Keep the same number in app/api/manager/inventory/route.ts
const ACTIVITY_DAYS = 14;
// Recent Activity rows shown before "Show more"
const ACTIVITY_PAGE = 8;

// "Today", "Yesterday" or "Monday, 30 Nov" (used to group Recent Activity by day)
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(new Date()) - startOf(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
};

// Lower-case, single-spaced text (to compare names / models)
const norm = (t?: string | null) => (t ?? "").trim().replace(/\s+/g, " ").toLowerCase();

// Items of one category grouped by name: the same name with different models becomes ONE entry
// (shown as a single row that opens to list its models).
type ItemGroup = { key: string; name: string; items: Item[] };
const groupByName = (items: Item[]): ItemGroup[] => {
  const map = new Map<string, ItemGroup>();
  for (const it of items) {
    const key = norm(it.name);
    const g = map.get(key);
    if (g) g.items.push(it);
    else map.set(key, { key, name: it.name, items: [it] });
  }
  return Array.from(map.values());
};

// Page buttons under a category (only shown when the category has more than one page of items)
function Pager({
  page,
  pageCount,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
}) {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const start = Math.max(1, Math.min(page - 2, pageCount - 4));
  const nums = Array.from({ length: Math.min(5, pageCount) }, (_, i) => start + i);
  const btn = "min-w-8 h-8 px-2 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center";
  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-2.5 border-t border-white/70 bg-white/40">
      <p className="text-[11px] font-medium text-slate-500">
        Showing {from}–{to} of {total} items
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
          className={`${btn} text-slate-600 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed`}
        >
          <ChevronLeft size={15} />
        </button>
        {nums.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onPage(n)}
            aria-current={n === page ? "page" : undefined}
            className={`${btn} ${n === page ? "bg-blue-600 text-white shadow" : "text-slate-600 hover:bg-white"}`}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          aria-label="Next page"
          className={`${btn} text-slate-600 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed`}
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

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
// ---------------------------------------------------------------
// Expiry input. Some chemicals print the full date, some only month + year, some only the year.
//   Full date     -> that exact day
//   Month & year  -> valid until the END of that month (stored as its last day)
//   Year only     -> valid until the END of that year (31 Dec)
// The value stays a plain string: "2027-03-15", "2027-03" or "2027" (the API understands all three).
// ---------------------------------------------------------------
type ExpiryMode = "day" | "month" | "year";
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function ExpiryInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [mode, setMode] = useState<ExpiryMode>("day");
  const [yy = "", mm = ""] = value.split("-"); // month / year modes only; a half-filled value like "2027-" is allowed while typing
  const full = normalizeExpiryInput(value);

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const yearChips = Array.from({ length: 8 }, (_, i) => String(curYear + i));

  const switchMode = (m: ExpiryMode) => {
    setMode(m);
    onChange("");
  };
  const setYear = (raw: string) => {
    const y = raw.replace(/\D/g, "").slice(0, 4);
    onChange(mode === "year" ? y : y || mm ? `${y}-${mm}` : "");
  };
  const setMonth = (m: string) => onChange(yy || m ? `${yy}-${m}` : "");

  const options: { m: ExpiryMode; title: string; example: string; icon: React.ReactNode }[] = [
    { m: "day", title: "Full date", example: "15 Mar 2027", icon: <CalendarDays size={16} /> },
    { m: "month", title: "Month & year", example: "Mar 2027", icon: <CalendarRange size={16} /> },
    { m: "year", title: "Year only", example: "2027", icon: <CalendarClock size={16} /> },
  ];

  // The year picker (tap a year, or type another one) is shared by "Month & year" and "Year only"
  const yearPicker = (
    <div>
      <p className="text-[11px] font-bold text-slate-600 mb-1.5">Year</p>
      <div className="flex flex-wrap gap-1.5">
        {yearChips.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => setYear(yy === y ? "" : y)}
            className={`h-8 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
              yy === y ? "bg-blue-600 border-blue-600 text-white shadow-sm" : "bg-white/70 border-white text-slate-700 hover:border-blue-300"
            }`}
          >
            {y}
          </button>
        ))}
        <input
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={yearChips.includes(yy) ? "" : yy}
          onChange={(e) => setYear(e.target.value)}
          placeholder="Other"
          aria-label="Type another year"
          className="h-8 w-20 rounded-lg border border-white bg-white/70 px-2 text-center text-xs font-bold text-slate-700 placeholder:font-medium placeholder:text-slate-400 outline-none focus:border-blue-400"
        />
      </div>
    </div>
  );

  const hasValue = value !== "" && value !== "-";
  const summary =
    mode === "month" && full
      ? `End of ${MONTH_NAMES[Number(mm) - 1]} ${yy}`
      : mode === "year" && full
      ? `End of ${yy}`
      : mode === "day" && full
      ? "Exact date"
      : "";

  return (
    <div className="rounded-2xl border border-white bg-white/50 p-3 space-y-3">
      <div>
        <p className="text-[11px] font-semibold text-slate-600 mb-1.5">How is the expiry written on the bottle?</p>
        <div className="grid grid-cols-3 gap-2">
          {options.map((o) => (
            <button
              key={o.m}
              type="button"
              onClick={() => mode !== o.m && switchMode(o.m)}
              aria-pressed={mode === o.m}
              className={`rounded-xl border px-2 py-2 text-left transition-all cursor-pointer ${
                mode === o.m ? "bg-blue-50 border-blue-500 ring-2 ring-blue-200" : "bg-white/70 border-white hover:border-blue-300"
              }`}
            >
              <span className={`flex items-center gap-1.5 text-[11px] font-bold ${mode === o.m ? "text-blue-700" : "text-slate-700"}`}>
                {o.icon}
                {o.title}
              </span>
              <span className="block mt-0.5 text-[10px] text-slate-500">e.g. {o.example}</span>
            </button>
          ))}
        </div>
      </div>

      {mode === "day" && <input type="date" min={todayInput()} value={value} onChange={(e) => onChange(e.target.value)} className={glassField} />}

      {mode === "month" && (
        <div className="space-y-3">
          {yearPicker}
          <div>
            <p className="text-[11px] font-bold text-slate-600 mb-1.5">Month</p>
            <div className="grid grid-cols-4 gap-1.5">
              {MONTH_NAMES.map((n, i) => {
                const m = String(i + 1).padStart(2, "0");
                const past = yy === String(curYear) && i + 1 < curMonth; // this month is still fine (valid until its last day)
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={past}
                    onClick={() => setMonth(mm === m ? "" : m)}
                    className={`h-8 rounded-lg text-xs font-bold border transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      mm === m ? "bg-blue-600 border-blue-600 text-white shadow-sm" : "bg-white/70 border-white text-slate-700 hover:border-blue-300"
                    }`}
                  >
                    {n.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {mode === "year" && yearPicker}

      {/* Result: exactly what will be saved */}
      {full ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
              <Check size={14} className="shrink-0" /> Expires on {formatDateOnly(full)}
            </p>
            {summary && <p className="text-[10px] text-emerald-700/80 mt-0.5">{summary}: valid until that day, expired the day after.</p>}
          </div>
          <button type="button" onClick={() => onChange("")} className="shrink-0 text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer">
            Clear
          </button>
        </div>
      ) : mode !== "day" ? (
        <p className="text-[11px] text-slate-500">
          {mode === "month" ? "Choose the year and the month." : "Choose the year."}
          {hasValue && (
            <button type="button" onClick={() => onChange("")} className="ml-2 font-semibold text-blue-600 hover:underline cursor-pointer">
              Clear
            </button>
          )}
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">Leave empty if the chemical has no expiry date (the QR code is still created).</p>
      )}
    </div>
  );
}

function ItemFields({
  form,
  setForm,
  categories,
  mode,
  chemical,
  lockQuantity = false,
}: {
  form: ItemForm;
  setForm: (f: ItemForm) => void;
  categories: Category[];
  mode: "add" | "edit";
  chemical: boolean; // the selected category is the Chemical category (expiry dates apply)
  lockQuantity?: boolean; // chemical with expiry batches: quantity only changes through batches
}) {
  // Edit pop-up: the low stock level stays read-only until the manager presses "Change"
  const [changeLow, setChangeLow] = useState(false);
  const unitList = useMemo(() => unitChoices(categories), [categories]);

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
        {/* Chemical category: show the name in the standard chemical format while typing (the saved text stays plain) */}
        {chemical &&
          (form.name.trim() ? (
            <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
              <span className="text-slate-500">Preview:</span>
              <span className="font-bold text-emerald-900 text-sm break-words">{formatChem(form.name)}</span>
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
              Tip: type <b>NH3</b> → NH₃, <b>H2SO4</b> → H₂SO₄. For charges use ^ (e.g. <b>NH4^+</b> → NH₄⁺).
            </p>
          ))}
        {chemical && mode === "add" && !form.name.trim() && (
          <div className="pt-2 space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-600">Quick pick:</p>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_CHEMICALS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setForm({ ...form, name: n })}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-emerald-800 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 transition-all cursor-pointer"
                >
                  {formatChem(n)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <label className="block text-xs font-bold text-slate-700 mb-1.5">
          Model <span className="font-medium text-slate-400">(optional)</span>
        </label>
        <input
          type="text"
          value={form.model}
          maxLength={100}
          onChange={(e) => setForm({ ...form, model: e.target.value })}
          placeholder="e.g. Model number or brand"
          className={glassField}
        />
        {mode === "add" && (
          <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
            Same name with a different model is kept under the same item (click the item to see its models). Quantity is counted per model and totalled on the item.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Quantity *</label>
          <input
            type="number"
            min="0"
            step="any"
            value={form.quantity}
            disabled={lockQuantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            placeholder="0"
            className={`${glassField} ${lockQuantity ? "opacity-60 cursor-not-allowed" : ""}`}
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
              ...unitList.map((u) => ({ value: u, label: u })),
              { value: OTHER, label: "Other..." },
            ]}
            placeholder="Select unit..."
            formatLabel={formatUnit}
          />
        </div>
      </div>

      {lockQuantity && (
        <p className="text-[11px] text-slate-500 leading-relaxed -mt-2">
          This chemical is stored in expiry batches, so its quantity changes only with <b>Add stock</b> or when an expired batch is removed.
        </p>
      )}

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

      {mode === "add" && chemical && (
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Expiry date <span className="font-medium text-slate-400">(optional)</span>
          </label>
          <ExpiryInput value={form.expiryDate} onChange={(v) => setForm({ ...form, expiryDate: v })} />
          <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
            Chemicals are stored in batches. Each expiry date gets its own serial code and QR code.
          </p>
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
            You get a warning when the stock falls to this level or below. You can change it later from Edit.
          </p>
        </div>
      ) : changeLow ? (
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Low stock level <span className="font-medium text-slate-400">(0 = no warning)</span>
          </label>
          <input
            type="number"
            min="0"
            step="any"
            autoFocus
            value={form.lowStockLevel}
            onChange={(e) => setForm({ ...form, lowStockLevel: e.target.value })}
            placeholder="e.g. 10"
            className={glassField}
          />
          <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">The warning shows when the stock is at or below this level.</p>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50/80 border border-amber-200/70 px-3.5 py-2.5 text-xs text-slate-600">
          <span>
            <span className="font-bold text-slate-800">Low stock level: </span>
            {Number(form.lowStockLevel) > 0 ? `${fmtQty(Number(form.lowStockLevel))}${unitText(finalUnit(form))}` : "Not set"}
          </span>
          <button type="button" onClick={() => setChangeLow(true)} className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer shrink-0">
            Change
          </button>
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
  const [editItem, setEditItem] = useState<{ id: string; form: ItemForm; hasBatches: boolean } | null>(null);
  const [renameCat, setRenameCat] = useState<{ id: string; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: "item" | "category" | "batch"; id: string; label: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // "Add stock" pop-up: new stock is ADDED to the current quantity (fromAdd = opened because the item already exists)
  const [restock, setRestock] = useState<{ item: Item; amount: string; expiryDate: string; fromAdd: boolean } | null>(null);

  // Remove stock (non-chemical: broken / dismissed ...), QR code pop-up, Recent Activity, open batch lists
  const [removeStock, setRemoveStock] = useState<{ item: Item; quantity: string; reason: string; note: string } | null>(null);
  const [qr, setQr] = useState<QrBatch | null>(null);
  const [removals, setRemovals] = useState<Removal[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedModel, setSelectedModel] = useState<string | null>(null); // model row picked inside an opened item

  // Open categories (everything is closed when the page loads, click a category to see its items) + the Add Item form (for the per-category shortcut)
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});
  const itemFormRef = useRef<HTMLFormElement>(null);

  // Category cards: side by side (2 columns on wide screens) or one under another
  const [layout, setLayout] = useState<"grid" | "list">("grid");

  // Current page of each category (5 items per page) + Recent Activity filter / "show more"
  const [pages, setPages] = useState<Record<string, number>>({});
  const [activityFilter, setActivityFilter] = useState("ALL");
  const [activityShown, setActivityShown] = useState(ACTIVITY_PAGE);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const load = async () => {
    try {
      const res = await fetch("/api/manager/inventory", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to load inventory");
      setCategories(json.data);
      setRemovals(json.removals ?? []);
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

  const units = useMemo(() => unitChoices(categories), [categories]);

  const isChemicalId = (categoryId: string) => isChemicalCategory(categories.find((c) => c.id === categoryId)?.name ?? "");

  const isEquipmentId = (categoryId: string) => isEquipmentCategory(categories.find((c) => c.id === categoryId)?.name ?? "");

  // Equipment: one QR code per item (scanning it shows the equipment name + model)
  const openEquipmentQr = (item: { id: string; name: string; model?: string }) =>
    setQr({ kind: "equipment", id: item.id, chemical: item.name, model: item.model ?? "", serialCode: "", expiryText: "" });

  const openQr = (b: { id: string; serialNo: number; expiryDate: string | null }, chemicalName: string) =>
    setQr({ id: b.id, serialCode: serialCode(b.serialNo), chemical: chemicalName, expiryText: b.expiryDate ? formatDateOnly(b.expiryDate) : "", noExpiry: !b.expiryDate });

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
    if (f.unit === OTHER && !f.customUnit.trim()) return "Please type the custom unit (or choose a unit from the list)";
    if (f.lowStockLevel !== "" && (isNaN(Number(f.lowStockLevel)) || Number(f.lowStockLevel) < 0)) return "Low stock level must be a valid number";
    if (f.expiryDate && !normalizeExpiryInput(f.expiryDate)) return "Please complete the expiry date (choose the month and type a 4-digit year)";
    return "";
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateItem(itemForm);
    if (problem) return setToast({ message: problem, type: "error" });

    // Same item already in this category (same name AND same model)? Then the quantity is added straight to the stock it
    // already has (no pop-up). A chemical with a new expiry date gets a new batch; the same expiry date joins that batch.
    // Same name with a different model is a separate item.
    const existing = categories
      .find((c) => c.id === itemForm.categoryId)
      ?.items.find((i) => norm(i.name) === norm(itemForm.name) && norm(i.model) === norm(itemForm.model));
    if (existing) {
      // The quantity is added to the existing stock, so it must be in the unit that stock already uses
      const typedUnit = finalUnit(itemForm, units);
      if (typedUnit && typedUnit.toLowerCase() !== existing.unit.toLowerCase()) {
        return setToast({
          message: `${formatChem(existing.name)} is already stored in ${existing.unit ? formatUnit(existing.unit) : "no unit"}. Enter the quantity in the same unit, or change the unit with Edit first.`,
          type: "error",
        });
      }
      setSavingItem(true);
      try {
        await addStockTo(existing, itemForm.quantity, isChemicalId(itemForm.categoryId) ? itemForm.expiryDate : "", true);
      } finally {
        setSavingItem(false);
      }
      return;
    }

    setSavingItem(true);
    try {
      const json = await call("/api/manager/inventory/items", "POST", {
        name: itemForm.name,
        model: itemForm.model,
        categoryId: itemForm.categoryId,
        quantity: itemForm.quantity,
        unit: finalUnit(itemForm, units),
        lowStockLevel: itemForm.lowStockLevel,
        expiryDate: isChemicalId(itemForm.categoryId) ? itemForm.expiryDate : "",
      });
      setItemForm(emptyForm(itemForm.categoryId)); // keep the category selected for quick multiple entries
      setOpenCats((o) => ({ ...o, [itemForm.categoryId]: true })); // show the new item
      const warn = lowMessage(json.data as Item);
      const equipmentAdded = isEquipmentId(itemForm.categoryId);
      const batchText = json.batch ? ` Batch ${serialCode(json.batch.serialNo)} created (QR code ready).` : equipmentAdded ? " QR code ready." : "";
      setToast(
        warn
          ? { message: `Item added.${batchText} ${warn}`, type: "warning" }
          : { message: `Item added successfully.${batchText}`, type: "success" }
      );
      if (json.batch) openQr(json.batch, itemForm.name.trim());
      else if (equipmentAdded) openEquipmentQr({ id: (json.data as Item).id, name: itemForm.name.trim(), model: itemForm.model.trim() });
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
        model: editItem.form.model,
        categoryId: editItem.form.categoryId,
        quantity: editItem.form.quantity,
        unit: finalUnit(editItem.form, units),
        lowStockLevel: editItem.form.lowStockLevel,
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

  // Adds new stock to an existing item (one PATCH). Used by the "Add Stock" pop-up and directly by the "Add Item" button
  // when the item already exists. Returns true when the stock was added.
  const addStockTo = async (item: Item, amountText: string, expiryDate: string, fromAdd: boolean): Promise<boolean> => {
    const amount = Number(amountText);
    if (amountText === "" || !Number.isFinite(amount) || amount <= 0) {
      setToast({ message: "Enter a quantity greater than 0", type: "error" });
      return false;
    }
    if (isChemicalId(item.categoryId) && expiryDate && !normalizeExpiryInput(expiryDate)) {
      setToast({ message: "Please complete the expiry date (choose the month and type a 4-digit year)", type: "error" });
      return false;
    }

    try {
      const chemicalItem = isChemicalId(item.categoryId);
      const json = await call("/api/manager/inventory/items", "PATCH", {
        id: item.id,
        addQuantity: amountText,
        expiryDate: chemicalItem ? expiryDate : "",
      });
      const updated = json.data as Item;
      if (fromAdd) {
        setItemForm(emptyForm(item.categoryId));
        setOpenCats((o) => ({ ...o, [item.categoryId]: true }));
      }
      setRestock(null);
      const warn = lowMessage(updated);
      const batchText = json.batch
        ? json.batch.isNew
          ? ` New batch ${serialCode(json.batch.serialNo)} created (QR code ready).`
          : ` Added to existing batch ${serialCode(json.batch.serialNo)} (${json.batch.expiryDate ? "same expiry date" : "no expiry date"}).`
        : "";
      setToast({
        message: `Added ${fmtQty(amount)}${unitText(updated.unit)} to ${formatChem(updated.name)}. New stock: ${fmtQty(updated.quantity)}${unitText(updated.unit)}.${batchText}${warn ? " " + warn : ""}`,
        type: warn ? "warning" : "success",
      });
      if (json.batch?.isNew) openQr(json.batch, item.name);
      await load();
      return true;
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
      return false;
    }
  };

  const saveRestock = async () => {
    if (!restock) return;
    setBusy(true);
    try {
      await addStockTo(restock.item, restock.amount, restock.expiryDate, restock.fromAdd);
    } finally {
      setBusy(false);
    }
  };

  // Non-chemical items: take stock out (broken / dismissed ...). The reason is saved in Recent Activity.
  const saveRemoveStock = async () => {
    if (!removeStock) return;
    const qty = Number(removeStock.quantity);
    if (removeStock.quantity === "" || !Number.isFinite(qty) || qty <= 0) return setToast({ message: "Enter a quantity greater than 0", type: "error" });
    if (qty > removeStock.item.quantity) return setToast({ message: `Only ${fmtQty(removeStock.item.quantity)}${unitText(removeStock.item.unit)} in stock`, type: "error" });
    if (!removeStock.reason) return setToast({ message: "Please select a reason", type: "error" });
    if (removeStock.reason === "OTHER" && !removeStock.note.trim()) return setToast({ message: "Please add a short note for the reason", type: "error" });

    setBusy(true);
    try {
      await call("/api/manager/inventory/removals", "POST", {
        itemId: removeStock.item.id,
        quantity: removeStock.quantity,
        reason: removeStock.reason,
        note: removeStock.note,
      });
      const left = { ...removeStock.item, quantity: removeStock.item.quantity - qty };
      setRemoveStock(null);
      const warn = lowMessage(left);
      setToast({
        message: `Removed ${fmtQty(qty)}${unitText(left.unit)} of ${formatChem(left.name)}. It is saved in Recent Activity.${warn ? " " + warn : ""}`,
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
      const path = confirmDel.kind === "item" ? "items" : confirmDel.kind === "batch" ? "batches" : "categories";
      await call(`/api/manager/inventory/${path}?id=${encodeURIComponent(confirmDel.id)}`, "DELETE");
      setToast({ message: confirmDel.kind === "batch" ? "Batch removed from the inventory. It is saved in Recent Activity." : `${confirmDel.kind === "item" ? "Item" : "Category"} deleted`, type: "success" });
      setConfirmDel(null);
      await load();
    } catch (err) {
      setToast({ message: errMsg(err, "Something went wrong"), type: "error" });
      setConfirmDel(null);
    } finally {
      setBusy(false);
    }
  };

  const toggleCategory = (id: string) => setOpenCats((o) => ({ ...o, [id]: !o[id] }));
  const setAllCollapsed = (value: boolean) => setOpenCats(Object.fromEntries(categories.map((c) => [c.id, !value])));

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
          const items = q ? (catMatches ? c.items : c.items.filter((i) => i.name.toLowerCase().includes(q) || i.unit.toLowerCase().includes(q) || (i.model ?? "").toLowerCase().includes(q))) : c.items;
          return { ...c, items, show: !q || catMatches || items.length > 0 };
        })
        .filter((c) => c.show),
    [categories, q]
  );

  const totalItems = categories.reduce((sum, c) => sum + c.items.length, 0);

  // Recent Activity: filter chips, rows and day groups
  const reasonCounts = removals.reduce<Record<string, number>>((m, r) => {
    m[r.reason] = (m[r.reason] ?? 0) + 1;
    return m;
  }, {});
  const activeFilter = activityFilter === "ALL" || reasonCounts[activityFilter] ? activityFilter : "ALL";
  const activityTabs = [
    { key: "ALL", label: "All", count: removals.length },
    ...Object.keys(REASON_STYLE)
      .filter((k) => reasonCounts[k])
      .map((k) => ({ key: k, label: REASON_STYLE[k].label, count: reasonCounts[k] })),
  ];
  const filteredRemovals = activeFilter === "ALL" ? removals : removals.filter((r) => r.reason === activeFilter);
  const removalGroups = filteredRemovals.slice(0, activityShown).reduce<{ label: string; rows: Removal[] }[]>((groups, r) => {
    const label = dayLabel(r.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.rows.push(r);
    else groups.push({ label, rows: [r] });
    return groups;
  }, []);
  // Chemical batches that are expired or expire within EXPIRY_WARN_DAYS days (earliest first)
  const expiryAlerts = categories
    .flatMap((c) =>
      c.items.flatMap((i) =>
        i.batches.filter((b) => b.quantity > 0 && expiryState(b.expiryDate) !== "ok").map((b) => ({ item: i, batch: b, categoryName: c.name }))
      )
    )
    .sort((a, b) => (a.batch.expiryDate ?? "").localeCompare(b.batch.expiryDate ?? ""));

  const askRemoveBatch = (item: Item, b: Batch) =>
    setConfirmDel({
      kind: "batch",
      id: b.id,
      label: `${item.name} (${serialCode(b.serialNo)})`,
      detail: `${fmtQty(b.quantity)}${unitText(item.unit)} (${b.expiryDate ? `expiry ${formatDateOnly(b.expiryDate)}` : "no expiry date"}) will be taken out of the stock. The other batches are not touched.`,
    });

  // The batches of a chemical, earliest expiry first
  const renderBatches = (item: Item) => {
    const firstValid = item.batches.find((b) => b.expiryDate && expiryState(b.expiryDate) !== "expired"); // only dated batches are "used first"
    return (
      <div className="px-3 sm:px-4 pb-3">
        <div className="rounded-2xl bg-white/60 border border-white/80 overflow-hidden">
          <p className="px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-white/50">Batches · earliest expiry is used first</p>
          <ul className="divide-y divide-white/80">
            {item.batches.map((b) => {
              const st = expiryState(b.expiryDate);
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 flex flex-wrap items-center gap-2">
                      {serialCode(b.serialNo)}
                      {firstValid?.id === b.id && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-500/10 border border-emerald-400/30 px-2 py-0.5 rounded-full">Use first</span>
                      )}
                    </p>
                    <p className={`text-[11px] font-medium mt-0.5 ${st === "expired" ? "text-red-600" : st === "soon" ? "text-amber-700" : "text-slate-500"}`}>
                      {b.expiryDate ? `Expiry ${formatDateOnly(b.expiryDate)} · ${expiryText(b.expiryDate)}` : "No expiry date"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold tabular-nums whitespace-nowrap px-2.5 py-1 rounded-xl bg-white/80 border border-white text-slate-900">
                      {fmtQty(b.quantity)}
                      {item.unit && <span className="text-slate-500 font-semibold"> {formatUnit(item.unit)}</span>}
                    </span>
                    <button
                      onClick={() => openQr(b, item.name)}
                      className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-500/10 transition-all cursor-pointer"
                      title="QR code"
                    >
                      <QrCode size={15} />
                    </button>
                    <button
                      onClick={() => askRemoveBatch(item, b)}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
                      title="Delete this batch"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  };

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
          {expiryAlerts.length > 0 && (
            <span className="text-xs font-bold text-red-700 bg-red-400/20 border border-red-400/40 px-4 py-2 rounded-full flex items-center gap-1.5">
              <AlertTriangle size={13} /> {expiryAlerts.length} expiry {expiryAlerts.length === 1 ? "alert" : "alerts"}
            </span>
          )}
        </div>
      </div>

      {/* Chemical expiry alert */}
      {expiryAlerts.length > 0 && (
        <div className="rounded-3xl bg-red-100/60 backdrop-blur-2xl border border-red-300/60 shadow-[0_8px_32px_rgba(185,28,28,0.12)] p-5">
          <h3 className="font-bold text-sm text-red-900 flex items-center gap-2">
            <AlertTriangle size={18} /> Expiry alert: {expiryAlerts.length} chemical {expiryAlerts.length === 1 ? "batch is" : "batches are"} expired or expire within {EXPIRY_WARN_DAYS} days
          </h3>
          <ul className="mt-3 grid grid-cols-1 xl:grid-cols-2 gap-2">
            {expiryAlerts.map(({ item, batch, categoryName }) => {
              const st = expiryState(batch.expiryDate);
              return (
                <li key={batch.id} className="flex items-center justify-between gap-3 bg-white/70 border border-white rounded-2xl px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800 truncate">
                      {formatChem(item.name)} <span className="text-[11px] font-medium text-slate-500">· {serialCode(batch.serialNo)} · {categoryName}</span>
                    </p>
                    <p className={`text-[11px] font-semibold ${st === "expired" ? "text-red-600" : "text-amber-700"}`}>
                      {expiryText(batch.expiryDate)} ({formatDateOnly(batch.expiryDate)})
                      <span className="font-medium text-slate-500"> · {fmtQty(batch.quantity)}{unitText(item.unit)} in this batch</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => openQr(batch, item.name)} className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-500/10 cursor-pointer" title="QR code">
                      <QrCode size={15} />
                    </button>
                    <button
                      onClick={() => askRemoveBatch(item, batch)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 shadow cursor-pointer"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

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
                  onClick={() => setRestock({ item: i, amount: "", expiryDate: "", fromAdd: false })}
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
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Items in a category with &quot;Chemical&quot; in its name also get an expiry date, batches, serial codes and QR codes.
          </p>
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
              <ItemFields mode="add" form={itemForm} setForm={setItemForm} categories={categories} chemical={isChemicalId(itemForm.categoryId)} />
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
      <div className={`${glass} p-3.5 sm:p-6 rounded-3xl space-y-4 sm:space-y-5`}>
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
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPages({});
                }}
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
              const total = groupByName(categories.find((c) => c.id === cat.id)?.items ?? []).length;
              const isOpen = q ? true : !!openCats[cat.id]; // searching always shows the matches
              const color = CAT_COLORS[Math.max(0, categories.findIndex((c) => c.id === cat.id)) % CAT_COLORS.length];
              const allItems = categories.find((c) => c.id === cat.id)?.items ?? [];
              // Same name + different models = one entry. 5 entries per page (the page number is kept per category)
              const groups = groupByName(cat.items);
              const totalGroups = groupByName(allItems).length;
              const pageCount = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
              const page = Math.min(pages[cat.id] ?? 1, pageCount);
              const pageGroups = groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

              const renderItemRow = (item: Item, child: boolean, dim = false) => (
                <li key={item.id} className={child ? "relative pl-6 sm:pl-9 pr-2 sm:pr-3 py-1.5" : "hover:bg-white/60 transition-colors"}>
                {child && (
                  <>
                    <span className="absolute left-3 sm:left-5 top-0 bottom-0 w-px bg-indigo-300/70" aria-hidden />
                    <span className="absolute left-3 sm:left-5 top-1/2 w-3 h-px bg-indigo-300/70" aria-hidden />
                  </>
                )}
                <div
                  className={
                    child
                      ? `rounded-xl border transition-all duration-200 ${
                          selectedModel === item.id
                            ? "bg-white border-indigo-500 ring-2 ring-indigo-300/70 shadow-md"
                            : `bg-white/60 border-white hover:border-indigo-300 hover:bg-white ${dim ? "opacity-50" : ""}`
                        }`
                      : ""
                  }
                >
                            <div
                              onClick={child ? () => setSelectedModel((cur) => (cur === item.id ? null : item.id)) : undefined}
                              className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 py-3 pr-3 sm:pr-4 pl-3 sm:pl-4 ${child ? "cursor-pointer" : ""}`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-800 break-words flex flex-wrap items-center gap-2">
                                  {child ? (
                                    <span className="flex items-center gap-2">
                                      <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-500">Model</span>
                                      <span className="text-sm font-bold text-slate-900">{item.model || "No model"}</span>
                                    </span>
                                  ) : (
                                    <>
                                      {formatChem(item.name)}
                                      {item.model && (
                                        <span className="text-[10px] font-bold text-indigo-700 bg-indigo-500/10 border border-indigo-400/30 px-2 py-0.5 rounded-full">
                                          Model: {item.model}
                                        </span>
                                      )}
                                    </>
                                  )}
                                  {child && selectedModel === item.id && (
                                    <span className="text-[10px] font-bold text-white bg-indigo-600 px-2 py-0.5 rounded-full">Selected</span>
                                  )}
                                  {stockState(item) === "out" && (
                                    <span className="text-[10px] font-bold text-red-700 bg-red-500/10 border border-red-400/30 px-2 py-0.5 rounded-full">Out of stock</span>
                                  )}
                                  {stockState(item) === "low" && (
                                    <span className="text-[10px] font-bold text-amber-800 bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                                      <AlertTriangle size={10} /> Low stock
                                    </span>
                                  )}
                                  {item.batches.some((b) => b.quantity > 0 && expiryState(b.expiryDate) === "expired") ? (
                                    <span className="text-[10px] font-bold text-red-700 bg-red-500/10 border border-red-400/30 px-2 py-0.5 rounded-full">Batch expired</span>
                                  ) : (
                                    item.batches.some((b) => b.quantity > 0 && expiryState(b.expiryDate) === "soon") && (
                                      <span className="text-[10px] font-bold text-amber-800 bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 rounded-full">Expiring soon</span>
                                    )
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Updated {fmtDate(item.updatedAt)}
                                  {item.lowStockLevel > 0 && <span> · Low level {fmtQty(item.lowStockLevel)}{unitText(item.unit)}</span>}
                                </p>
                                {item.batches.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      setExpanded((e) => ({ ...e, [item.id]: !e[item.id] }));
                                    }}
                                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                                  >
                                    <ChevronRight size={12} className={`transition-transform ${expanded[item.id] ? "rotate-90" : ""}`} />
                                    {item.batches.length} {item.batches.length === 1 ? "batch" : "batches"}{item.batches.some((b) => b.expiryDate) ? " (expiry dates)" : " · QR code"}
                                  </button>
                                )}
                              </div>

                              <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2 sm:shrink-0" onClick={(e) => e.stopPropagation()}>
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
                                <div className="flex items-center gap-0.5 sm:gap-1">
                                <button
                                  onClick={() => setRestock({ item, amount: "", expiryDate: "", fromAdd: false })}
                                  className="p-2 sm:p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 transition-all cursor-pointer"
                                  title="Add stock (new stock arrived)"
                                >
                                  <PackagePlus size={15} />
                                </button>
                                {!isChemicalId(item.categoryId) && (
                                  <button
                                    onClick={() => setRemoveStock({ item, quantity: "", reason: "", note: "" })}
                                    disabled={item.quantity <= 0}
                                    className="p-2 sm:p-1.5 rounded-lg text-orange-600 hover:bg-orange-500/10 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                    title="Remove stock (broken, dismissed ...)"
                                  >
                                    <PackageMinus size={15} />
                                  </button>
                                )}
                                {isEquipmentId(item.categoryId) && (
                                  <button
                                    onClick={() => openEquipmentQr(item)}
                                    className="p-2 sm:p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-500/10 transition-all cursor-pointer"
                                    title="Show QR code"
                                  >
                                    <QrCode size={15} />
                                  </button>
                                )}
                                <button
                                  onClick={() => setEditItem({ id: item.id, form: toForm(item, units), hasBatches: item.batches.some((b) => b.expiryDate !== null) })}
                                  className="p-2 sm:p-1.5 rounded-lg text-blue-600 hover:bg-blue-500/10 transition-all cursor-pointer"
                                  title="Edit item"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={() => setConfirmDel({ kind: "item", id: item.id, label: item.name, detail: item.model ? `Model: ${item.model}` : undefined })}
                                  className="p-2 sm:p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
                                  title="Delete item"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                              </div>
                            </div>
                              {child && selectedModel === item.id && (
                                <div className="mx-3 sm:mx-4 mb-3 pt-3 border-t border-indigo-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  {[
                                    ["Quantity", `${fmtQty(item.quantity)}${unitText(item.unit)}`],
                                    ["Low stock level", item.lowStockLevel > 0 ? `${fmtQty(item.lowStockLevel)}${unitText(item.unit)}` : "Not set"],
                                    ["Last updated", fmtDate(item.updatedAt)],
                                    ["Status", stockState(item) === "out" ? "Out of stock" : stockState(item) === "low" ? "Low stock" : "In stock"],
                                  ].map(([label, value]) => (
                                    <div key={label} className="rounded-lg bg-indigo-50/70 px-3 py-2">
                                      <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-500">{label}</p>
                                      <p className="text-xs font-bold text-slate-800 mt-0.5">{value}</p>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {item.batches.length > 0 && expanded[item.id] && renderBatches(item)}
                              </div>
                            </li>
              );

              return (
                <section key={cat.id} className="rounded-2xl bg-white/50 border border-white/70 overflow-hidden">
                  {/* Category header */}
                  <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-3 bg-white/60">
                    <button
                      type="button"
                      onClick={() => !q && toggleCategory(cat.id)}
                      aria-expanded={isOpen}
                      className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <ChevronRight size={16} className={`shrink-0 text-slate-500 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} />
                      <span className={`hidden sm:inline-flex p-2 rounded-xl bg-gradient-to-br ${color} text-white shadow shrink-0`}>
                        <Folder size={15} />
                      </span>
                      <span className="font-bold text-sm text-slate-900 truncate">{cat.name}</span>
                      <span className="text-[11px] font-bold text-blue-700 bg-blue-500/10 px-2.5 py-0.5 rounded-full shrink-0">
                        {q && groups.length !== total ? `${groups.length} of ${total} items` : plural(total)}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => addItemTo(cat.id)}
                        className="flex items-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-xl text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/10 transition-all cursor-pointer"
                        title={`Add an item to ${cat.name}`}
                      >
                        <Plus size={14} /> <span className="hidden sm:inline">Add item</span>
                      </button>
                      <button
                        onClick={() => setRenameCat({ id: cat.id, name: cat.name })}
                        className="p-2 sm:p-1.5 rounded-lg text-blue-600 hover:bg-blue-500/10 transition-all cursor-pointer"
                        title="Rename category"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        onClick={() => setConfirmDel({ kind: "category", id: cat.id, label: cat.name })}
                        className="p-2 sm:p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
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
                          {pageGroups.map((g) => {
                            if (g.items.length === 1) return renderItemRow(g.items[0], false);
                            const gKey = `grp:${cat.id}:${g.key}`;
                            const gOpen = q ? true : !!expanded[gKey];
                            const sameUnit = g.items.every((i) => i.unit === g.items[0].unit);
                            const gTotal = g.items.reduce((sum, i) => sum + i.quantity, 0);
                            const outCount = g.items.filter((i) => stockState(i) === "out").length;
                            const lowCount = g.items.filter((i) => stockState(i) === "low").length;
                            return (
                              <li key={gKey} className={`transition-colors border-l-4 ${gOpen ? "border-indigo-500 bg-indigo-50/50" : "border-transparent"}`}>
                                <div
                                  role="button"
                                  tabIndex={0}
                                  aria-expanded={gOpen}
                                  onClick={() => !q && setExpanded((e) => ({ ...e, [gKey]: !e[gKey] }))}
                                  onKeyDown={(e) => {
                                    if (!q && (e.key === "Enter" || e.key === " ")) {
                                      e.preventDefault();
                                      setExpanded((x) => ({ ...x, [gKey]: !x[gKey] }));
                                    }
                                  }}
                                  className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-3 hover:bg-white/60 cursor-pointer"
                                >
                                  <div className="min-w-0 flex items-start gap-2">
                                    <ChevronRight size={15} className={`mt-0.5 shrink-0 text-slate-500 transition-transform duration-200 ${gOpen ? "rotate-90" : ""}`} />
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-slate-800 break-words flex flex-wrap items-center gap-2">
                                        {formatChem(g.name)}
                                        <span className="text-[10px] font-bold text-indigo-700 bg-indigo-500/10 border border-indigo-400/30 px-2 py-0.5 rounded-full">
                                          {g.items.length} models
                                        </span>
                                        {outCount > 0 && (
                                          <span className="text-[10px] font-bold text-red-700 bg-red-500/10 border border-red-400/30 px-2 py-0.5 rounded-full">
                                            {outCount} out of stock
                                          </span>
                                        )}
                                        {lowCount > 0 && (
                                          <span className="text-[10px] font-bold text-amber-800 bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                                            <AlertTriangle size={10} /> {lowCount} low stock
                                          </span>
                                        )}
                                      </p>
                                      <p className="text-[11px] text-slate-500 mt-0.5">{gOpen ? "Tap a model below to highlight it" : "Click to see the models"}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {sameUnit ? (
                                      <span className="text-sm font-bold tabular-nums whitespace-nowrap px-3 py-1 rounded-xl border text-slate-900 bg-white/70 border-white">
                                        {fmtQty(gTotal)}
                                        {g.items[0].unit && <span className="text-slate-500 font-semibold"> {formatUnit(g.items[0].unit)}</span>}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-semibold text-slate-500">Mixed units</span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setItemForm((f) => ({ ...f, categoryId: cat.id, name: g.name }));
                                        itemFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                                      }}
                                      className="p-2 sm:p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10 transition-all cursor-pointer"
                                      title="Add another model of this item"
                                    >
                                      <Plus size={15} />
                                    </button>
                                  </div>
                                </div>
                                {gOpen && <ul className="border-t border-indigo-100 pb-1.5">{g.items.map((it) => renderItemRow(it, true, g.items.some((x) => x.id === selectedModel) && it.id !== selectedModel))}</ul>}
                              </li>
                            );
                          })}
                        </ul>
                        <Pager
                          page={page}
                          pageCount={pageCount}
                          total={groups.length}
                          pageSize={PAGE_SIZE}
                          onPage={(p) => setPages((prev) => ({ ...prev, [cat.id]: p }))}
                        />
                      </>
                    ))}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent activity: stock taken out of the inventory (last ACTIVITY_DAYS days) */}
      <div className={`${glass} p-3.5 sm:p-6 rounded-3xl space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-white/60 pb-3">
          <h3 className="font-semibold text-base text-slate-900 flex items-center gap-2">
            <History size={18} className="text-blue-600" /> Recent Activity
            {removals.length > 0 && (
              <span className="text-[11px] font-bold text-blue-700 bg-blue-500/10 px-2.5 py-0.5 rounded-full">{removals.length}</span>
            )}
          </h3>
          <p className="text-xs font-medium text-slate-500">Stock removed in the last {ACTIVITY_DAYS} days</p>
        </div>

        {removals.length === 0 ? (
          <div className="py-8 flex flex-col items-center gap-2 text-center">
            <span className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-600">
              <CheckCircle2 size={22} />
            </span>
            <p className="text-sm font-semibold text-slate-700">No stock removed in the last {ACTIVITY_DAYS} days</p>
            <p className="text-xs text-slate-500">Broken, dismissed, expired or expiring stock will appear here.</p>
          </div>
        ) : (
          <>
            {/* Filter by reason */}
            {activityTabs.length > 2 && (
              <div className="flex flex-wrap gap-1.5">
                {activityTabs.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setActivityFilter(t.key);
                      setActivityShown(ACTIVITY_PAGE);
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      activeFilter === t.key ? "bg-blue-600 text-white border-blue-600 shadow" : "bg-white/60 text-slate-600 border-white/80 hover:bg-white"
                    }`}
                  >
                    {t.label} <span className={activeFilter === t.key ? "text-blue-100" : "text-slate-400"}>{t.count}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Grouped by day */}
            <div className="space-y-4">
              {removalGroups.map((g) => (
                <div key={g.label}>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{g.label}</p>
                  <ul className="rounded-2xl bg-white/50 border border-white/70 divide-y divide-white/70 overflow-hidden">
                    {g.rows.map((r) => {
                      const reason = REASON_STYLE[r.reason] ?? REASON_STYLE.OTHER;
                      return (
                        <li key={r.id} className="flex items-start gap-2.5 sm:gap-3 px-3 sm:px-3.5 py-3">
                          <span className={`p-2 rounded-xl border shrink-0 ${reason.cls}`}>
                            <PackageMinus size={15} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-800 flex flex-wrap items-center gap-x-2 gap-y-1">
                              {formatChem(r.itemName)}
                              {r.itemModel && (
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-500/10 border border-indigo-400/30 px-2 py-0.5 rounded-full">
                                  Model: {r.itemModel}
                                </span>
                              )}
                              <span className="text-slate-500 font-semibold">
                                · {fmtQty(r.quantity)}
                                {unitText(r.unit)}
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${reason.cls}`}>{reason.label}</span>
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                              {r.categoryName}
                              {r.serialNo !== null && ` · ${serialCode(r.serialNo)}`}
                              {r.note && r.serialNo === null && ` · ${r.note}`}
                            </p>
                            <p className="sm:hidden text-[11px] text-slate-400 mt-0.5">
                              {new Date(r.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} · {r.removedBy}
                            </p>
                          </div>
                          <div className="hidden sm:block text-right shrink-0">
                            <p className="text-[11px] font-semibold text-slate-600">
                              {new Date(r.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                            </p>
                            <p className="text-[11px] text-slate-400">{r.removedBy}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            {filteredRemovals.length > ACTIVITY_PAGE && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setActivityShown((n) => (n < filteredRemovals.length ? n + ACTIVITY_PAGE : ACTIVITY_PAGE))}
                  className="px-4 py-1.5 rounded-full text-xs font-semibold text-blue-700 hover:bg-blue-500/10 cursor-pointer"
                >
                  {activityShown < filteredRemovals.length ? `Show more (${filteredRemovals.length - activityShown} more)` : "Show less"}
                </button>
              </div>
            )}
          </>
        )}

        <p className="text-[11px] text-slate-400 text-center">
          Each record is shown for {ACTIVITY_DAYS} days after the removal, then it is hidden automatically. Nothing is deleted from the database.
        </p>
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
            <ItemFields
              mode="edit"
              form={editItem.form}
              setForm={(f) => setEditItem({ ...editItem, form: f })}
              categories={categories}
              chemical={isChemicalId(editItem.form.categoryId)}
              lockQuantity={editItem.hasBatches}
            />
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
        const chemicalRestock = isChemicalId(restock.item.categoryId);
        const afterState = stockState({ quantity: after, lowStockLevel: restock.item.lowStockLevel });
        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setRestock(null)}>
           <div className="flex min-h-full items-center justify-center p-4">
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
                  This item (same name and model) already exists in this category, so the quantity will be added to its current stock (no duplicate is created).
                </p>
              )}

              <div className="rounded-2xl bg-slate-50/90 border border-slate-200/70 px-4 py-3 space-y-1">
                <p className="text-sm font-bold text-slate-900">{formatChem(restock.item.name)}</p>
                {restock.item.model && <p className="text-[11px] font-semibold text-indigo-700">Model: {restock.item.model}</p>}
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

              {chemicalRestock && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Expiry date <span className="font-medium text-slate-400">(optional)</span>
                  </label>
                  <ExpiryInput value={restock.expiryDate} onChange={(v) => setRestock({ ...restock, expiryDate: v })} />
                  <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                    {restock.item.batches.length > 0 && (
                      <span className="block font-semibold text-slate-600">
                        Existing: {restock.item.batches.map((b) => `${formatDateOnly(b.expiryDate)} (${serialCode(b.serialNo)})`).join(", ")}
                      </span>
                    )}
                    Same expiry date as an existing batch: the quantity is added to that batch. A different date creates a new batch with its own serial code and QR code. No expiry date: the quantity goes to the chemical&apos;s no-expiry batch (a QR code is made the first time).
                  </p>
                </div>
              )}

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
          </div>
        );
      })()}

      {/* Remove stock pop-up (non-chemical items) */}
      {removeStock && (() => {
        const qty = Number(removeStock.quantity);
        const valid = removeStock.quantity !== "" && Number.isFinite(qty) && qty > 0 && qty <= removeStock.item.quantity;
        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-sm" onClick={() => !busy && setRemoveStock(null)}>
            <div className="flex min-h-full items-center justify-center p-4">
              <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                    <span className="p-2 rounded-xl bg-orange-100 text-orange-700">
                      <PackageMinus size={16} />
                    </span>
                    Remove Stock
                  </h3>
                  <button onClick={() => setRemoveStock(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                    <X size={20} />
                  </button>
                </div>

                <div className="rounded-2xl bg-slate-50/90 border border-slate-200/70 px-4 py-3 space-y-1">
                  <p className="text-sm font-bold text-slate-900">{formatChem(removeStock.item.name)}</p>
                  {removeStock.item.model && <p className="text-[11px] font-semibold text-indigo-700">Model: {removeStock.item.model}</p>}
                  <p className="text-xs text-slate-600">
                    Current stock: <span className="font-bold text-slate-800">{fmtQty(removeStock.item.quantity)}{unitText(removeStock.item.unit)}</span>
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Quantity to remove *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    autoFocus
                    value={removeStock.quantity}
                    onChange={(e) => setRemoveStock({ ...removeStock, quantity: e.target.value })}
                    placeholder="e.g. 2"
                    className={glassField}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Reason *</label>
                  <GlassSelect
                    value={removeStock.reason}
                    onChange={(v) => setRemoveStock({ ...removeStock, reason: v })}
                    options={[
                      { value: "BROKEN", label: "Broken" },
                      { value: "DISMISSED", label: "Dismissed" },
                      { value: "OTHER", label: "Other" },
                    ]}
                    placeholder="Select a reason..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Note {removeStock.reason === "OTHER" ? "*" : <span className="font-medium text-slate-400">(optional)</span>}
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={removeStock.note}
                    onChange={(e) => setRemoveStock({ ...removeStock, note: e.target.value })}
                    placeholder="e.g. Dropped in the lab"
                    className={glassField}
                  />
                </div>

                {valid && (
                  <p className="text-xs font-semibold text-slate-700 bg-slate-100/80 rounded-2xl px-3.5 py-2.5">
                    Stock after removal: {fmtQty(removeStock.item.quantity - qty)}{unitText(removeStock.item.unit)}. This is saved in Recent Activity.
                  </p>
                )}

                <div className="flex justify-end gap-2">
                  <Button onClick={() => setRemoveStock(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                    Cancel
                  </Button>
                  <Button onClick={saveRemoveStock} disabled={busy} className="bg-orange-600 hover:bg-orange-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                    {busy && <Loader2 size={14} className="animate-spin" />} Remove Stock
                  </Button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* QR code of a chemical batch */}
      {qr && <BatchQrModal batch={qr} onClose={() => setQr(null)} />}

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
            <h3 className="font-bold text-base text-slate-900">{confirmDel.kind === "batch" ? "Remove this batch?" : `Delete ${confirmDel.kind}?`}</h3>
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-slate-800">{formatChem(confirmDel.label)}</span>{" "}
              {confirmDel.kind === "batch" ? (confirmDel.detail ?? "will be removed from the inventory.") : "will be permanently deleted."}
            </p>
            {confirmDel.kind === "item" && confirmDel.detail && (
              <p className="text-xs font-semibold text-indigo-700 bg-indigo-500/10 rounded-xl px-3 py-2">{confirmDel.detail}</p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmDel(null)} disabled={busy} className="bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl h-10 px-5 font-semibold cursor-pointer">
                Cancel
              </Button>
              <Button onClick={doDelete} disabled={busy} className="bg-red-600 hover:bg-red-700 text-white rounded-2xl h-10 px-5 font-semibold cursor-pointer flex items-center gap-2">
                {busy && <Loader2 size={14} className="animate-spin" />} {confirmDel.kind === "batch" ? "Remove" : "Delete"}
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