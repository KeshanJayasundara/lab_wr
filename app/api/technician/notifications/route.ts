import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyTechnicianUser } from "@/lib/technicianAuth";
import { syncExpiryNotifications } from "@/lib/expiryAlerts";

const unauthorized = () => NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

// GET: the technician's notifications (chemical expiry alerts) + unread count for the bell badge
export async function GET(request: Request) {
  const technician = await verifyTechnicianUser(request);
  if (!technician) return unauthorized();

  try {
    await syncExpiryNotifications();

    const [items, unreadCount] = await Promise.all([
      prisma.managerNotification.findMany({ where: { audience: "TECHNICIAN" }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.managerNotification.count({ where: { audience: "TECHNICIAN", isRead: false } }),
    ]);
    return NextResponse.json({ success: true, data: { items, unreadCount } }, { status: 200 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to load notifications" }, { status: 500 });
  }
}

// PATCH: mark one ({ id }) or all ({ all: true }) as read
export async function PATCH(request: Request) {
  const technician = await verifyTechnicianUser(request);
  if (!technician) return unauthorized();

  try {
    const body = await request.json();
    if (body?.all === true) {
      await prisma.managerNotification.updateMany({ where: { audience: "TECHNICIAN", isRead: false }, data: { isRead: true } });
    } else if (typeof body?.id === "string") {
      await prisma.managerNotification.updateMany({ where: { id: body.id, audience: "TECHNICIAN" }, data: { isRead: true } });
    } else {
      return NextResponse.json({ success: false, error: "id or all is required" }, { status: 400 });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return NextResponse.json({ success: false, error: "Failed to update notification" }, { status: 500 });
  }
}