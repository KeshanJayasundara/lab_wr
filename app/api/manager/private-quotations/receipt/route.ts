import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyManagerUser } from "@/lib/managerAuth";
import { RECEIPT_INCLUDE, toRecord } from "@/lib/quotationRecord";
import { RECEIPT_REJECT_REASONS, REJECT_MESSAGE_MAX, isRejectReason } from "@/lib/receiptUpload";
import { sendReceiptRejectedEmail } from "@/lib/mailer";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

// POST { id, reason, message? }  (Bill Status > Customer's receipt > "Send to customer")
// The manager checked the receipt the customer sent on the Track page and it is not right:
//   reason UNCLEAR_IMAGE  "Not clear image, resend"
//          NOT_MATCH      "Not match, recheck"
//          OTHER          "Others"  (message is required: the manager types what is wrong)
// The customer is told in two ways: the Track page shows the message and asks for a new receipt, and an e-mail
// is sent when the bill has the customer's e-mail address. Only a bill that is still Processing can be sent back.
export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request", 400);
  }
  const id = typeof body?.id === "string" ? body.id : "";
  const reason = body?.reason;
  if (!id) return fail("Bill id is missing", 400);
  if (!isRejectReason(reason)) return fail("Choose why the receipt is not accepted", 400);

  let message: string = RECEIPT_REJECT_REASONS.find((r) => r.key === reason)!.message;
  if (reason === "OTHER") {
    message = typeof body?.message === "string" ? body.message.trim().replace(/\s+/g, " ") : "";
    if (!message) return fail("Type the message for the customer", 400);
    if (message.length > REJECT_MESSAGE_MAX) return fail(`The message is too long (max ${REJECT_MESSAGE_MAX} characters)`, 400);
  }

  try {
    const bill = await prisma.privateQuotation.findUnique({
      where: { id },
      select: { id: true, refNo: true, status: true, customerName: true, customerEmail: true, receiptUpload: { select: { id: true } } },
    });
    if (!bill) return fail("Bill not found", 404);
    if (bill.status !== "PROCESSING") return fail("This bill has already been started, so its receipt cannot be sent back.", 409);
    if (!bill.receiptUpload) return fail("The customer has not sent a receipt for this bill.", 409);

    await prisma.privateReceiptUpload.update({
      where: { quotationId: id },
      data: { rejectReason: reason, rejectMessage: message, rejectedAt: new Date(), rejectedBy: user.name, notifiedAt: null },
    });

    // e-mail the customer (the Track page shows the message either way)
    let email: "sent" | "simulated" | "no-email" | "failed" = "no-email";
    const to = (bill.customerEmail ?? "").trim();
    if (to) {
      try {
        const r = await sendReceiptRejectedEmail({ to, customerName: bill.customerName, refNo: bill.refNo, message, trackUrl: `${new URL(request.url).origin}/track` });
        email = r.simulated ? "simulated" : "sent";
        if (!r.simulated) await prisma.privateReceiptUpload.update({ where: { quotationId: id }, data: { notifiedAt: new Date() } });
      } catch (e) {
        email = "failed";
        console.error("Receipt e-mail failed:", e instanceof Error ? e.message : e);
      }
    }

    const fresh = await prisma.privateQuotation.findUnique({ where: { id }, include: RECEIPT_INCLUDE });
    return NextResponse.json({ success: true, data: fresh ? toRecord(fresh) : null, email });
  } catch (e) {
    console.error("POST /api/manager/private-quotations/receipt failed:", (e as { code?: string })?.code, e);
    return fail("Could not send the receipt back to the customer", 500);
  }
}