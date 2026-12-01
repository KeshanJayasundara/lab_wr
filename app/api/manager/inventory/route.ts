import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { syncExpiryNotifications } from "@/lib/expiryAlerts";

// GET: every category with its items and their expiry batches, plus the recent removals
// (one request fills the whole Inventory Management page)
export async function GET(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  try {
    await syncExpiryNotifications(); // makes sure the expiry alerts exist whenever the manager opens this page

    const [categories, removals] = await Promise.all([
      prisma.inventoryCategory.findMany({
        orderBy: { name: "asc" },
        include: { items: { orderBy: { name: "asc" }, include: { batches: { orderBy: { expiryDate: "asc" } } } } },
      }),
      prisma.inventoryRemoval.findMany({ orderBy: { createdAt: "desc" }, take: 15 }),
    ]);
    return NextResponse.json({ success: true, data: categories, removals }, { status: 200 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to load inventory" }, { status: 500 });
  }
}