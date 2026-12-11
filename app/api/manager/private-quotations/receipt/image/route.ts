import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";

// GET ?id=<bill id> -> the photo of the receipt that the customer uploaded on the Track page (manager login needed).
export async function GET(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return new NextResponse("Unauthorized", { status: 401 });

  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return new NextResponse("Bill id is missing", { status: 400 });

  try {
    const up = await prisma.privateReceiptUpload.findUnique({ where: { quotationId: id }, select: { imageMime: true, imageData: true } });
    if (!up) return new NextResponse("No receipt photo", { status: 404 });
    return new NextResponse(new Uint8Array(up.imageData) as unknown as BodyInit, {
      headers: {
        "Content-Type": up.imageMime,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        // the photo is shown as a picture only; nothing inside it can run
        "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; sandbox",
      },
    });
  } catch (e) {
    console.error("GET /api/manager/private-quotations/receipt/image failed:", (e as { code?: string })?.code, e);
    return new NextResponse("Could not load the photo", { status: 500 });
  }
}