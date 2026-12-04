import { Suspense } from "react";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { expiryState, expiryText, serialCode, isEquipmentCategory } from "@/lib/inventory";
import { formatChem } from "@/lib/chemFormat";

// Public page opened when a chemical batch QR code is scanned (any phone, any scanner app).
// Not inside /dashboard, so no login is needed. The QR holds the batch's random id (UUID, cannot be guessed),
// and this page reads the CURRENT data from the database, so the status is always up to date.
// Only the chemical name, expiry date, serial code and expiry status are shown (never quantities or anything else).
//
// next.config.ts has cacheComponents: true, so the request data (params) and the database read live in
// <BatchDetails />, which is wrapped in <Suspense>. (No `export const dynamic` here: it is not allowed with cacheComponents.)

export const metadata: Metadata = {
  title: "Inventory Item | NWSDB",
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const formatDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function loadBatch(id: string) {
  if (!UUID.test(id)) return { status: "notfound" as const };
  try {
    // 1) a chemical batch QR code
    const batch = await prisma.inventoryBatch.findUnique({
      where: { id },
      select: { serialNo: true, expiryDate: true, item: { select: { name: true } } },
    });
    if (batch) return { status: "ok" as const, kind: "chemical" as const, batch };

    // 2) an equipment item QR code (name + model only, never quantities)
    const item = await prisma.inventoryStockItem.findUnique({
      where: { id },
      select: { name: true, model: true, category: { select: { name: true } } },
    });
    if (item && isEquipmentCategory(item.category.name)) return { status: "ok" as const, kind: "equipment" as const, item };

    return { status: "notfound" as const };
  } catch {
    return { status: "error" as const };
  }
}

const BADGE = {
  expired: { label: "EXPIRED", cls: "bg-red-100 text-red-700 border-red-200" },
  soon: { label: "EXPIRING SOON", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  ok: { label: "NOT EXPIRED", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" },
} as const;

// The part that needs request data + the database
async function BatchDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await loadBatch(id);

  if (result.status === "ok" && result.kind === "equipment") {
    const { item } = result;
    return (
      <div className="p-6 space-y-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Equipment</p>
          <p className="text-3xl font-extrabold text-slate-900 break-words">{item.name}</p>
        </div>

        {item.model && (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Model</p>
            <p className="text-2xl font-bold text-slate-900 break-words">{item.model}</p>
          </div>
        )}

        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Category</p>
          <p className="inline-block mt-1 rounded-xl bg-blue-50 px-3 py-1 text-base font-bold tracking-wider text-blue-700">
            {item.category.name}
          </p>
        </div>
      </div>
    );
  }

  if (result.status === "ok") {
    const { batch } = result;
    const expiry = batch.expiryDate; // null = this chemical has no expiry date
    const state = expiryState(expiry);
    const badge = BADGE[state];
    return (
      <div className="p-6 space-y-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Chemical</p>
          <p className="text-3xl font-extrabold text-slate-900 break-words">{formatChem(batch.item.name)}</p>
        </div>

        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Expiry date</p>
          {expiry ? (
            <>
              <p className="text-2xl font-bold text-slate-900">{formatDate(expiry)}</p>
              <span className={`inline-block mt-2 rounded-full border px-3 py-1 text-xs font-bold ${badge.cls}`}>
                {badge.label} · {expiryText(expiry)}
              </span>
            </>
          ) : (
            // no expiry date: the place of the date is left empty
            <p className="text-2xl font-bold text-slate-900 min-h-[2rem]" aria-label="No expiry date">
              &nbsp;
            </p>
          )}
        </div>

        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Serial code</p>
          <p className="inline-block mt-1 rounded-xl bg-blue-50 px-3 py-1 text-base font-bold tracking-wider text-blue-700">
            {serialCode(batch.serialNo)}
          </p>
        </div>
      </div>
    );
  }

  if (result.status === "notfound") {
    return (
      <div className="p-6 text-center space-y-2">
        <p className="text-lg font-bold text-slate-900">Item not found</p>
        <p className="text-sm text-slate-500">
          This item is no longer in the inventory (it may have been removed), or the QR code is not valid.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 text-center space-y-2">
      <p className="text-lg font-bold text-slate-900">Could not load details</p>
      <p className="text-sm text-slate-500">Please try scanning again in a moment.</p>
    </div>
  );
}

export default function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="min-h-screen flex items-center justify-center p-5 bg-gradient-to-br from-slate-100 via-blue-50 to-slate-200">
      <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-blue-700 px-6 py-4 text-white">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-blue-100">NWSDB · Water Reclamation</p>
          <p className="text-sm font-bold">Inventory Item Details</p>
        </div>

        <Suspense
          fallback={
            <div className="p-6 text-center">
              <p className="text-sm text-slate-500">Loading details...</p>
            </div>
          }
        >
          <BatchDetails params={params} />
        </Suspense>
      </div>
    </main>
  );
}