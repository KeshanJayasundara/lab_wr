import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { syncExpiryNotifications } from "@/lib/expiryAlerts";

// Recent Activity only lists removals from the last 14 days. Older records are NOT deleted, they stay in the database.
// (Keep the same number as ACTIVITY_DAYS in app/dashboard/manager/inventory/page.tsx)
const ACTIVITY_DAYS = 14;

// GET: every category with its items and their expiry batches, plus the recent removals
// (one request fills the whole Inventory Management page)
export async function GET(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  try {
    const since = new Date(Date.now() - ACTIVITY_DAYS * 24 * 60 * 60 * 1000);
    await syncExpiryNotifications(); // makes sure the expiry alerts exist whenever the manager opens this page

    const [categories, removals] = await Promise.all([
      prisma.inventoryCategory.findMany({
        orderBy: { name: "asc" },
        include: { items: { orderBy: [{ name: "asc" }, { model: "asc" }], include: { batches: { orderBy: { expiryDate: "asc" } } } } },
      }),
      prisma.inventoryRemoval.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 200 }),
    ]);
    return NextResponse.json({ success: true, data: categories, removals }, { status: 200 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to load inventory" }, { status: 500 });
  }
}