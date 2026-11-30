import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";

// GET: every category with its items (one request fills the whole Inventory Management page)
export async function GET(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  try {
    const categories = await prisma.inventoryCategory.findMany({
      orderBy: { name: "asc" },
      include: { items: { orderBy: { name: "asc" } } },
    });
    return NextResponse.json({ success: true, data: categories }, { status: 200 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to load inventory" }, { status: 500 });
  }
}