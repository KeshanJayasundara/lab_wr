import { NextResponse } from "next/server";
import { verifyManagerUser } from "@/lib/managerAuth";
import { sendQuotationEmail } from "@/lib/mailer";
import { QUOTATION_REF_PATTERN } from "@/lib/quotationRef";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/; // no spaces / line breaks, so nothing can be injected into the mail headers
const MAX_BASE64 = 6_000_000; // about 4.5 MB of PDF

// POST { to, customerName, refNo, pdfBase64 }: e-mails the quotation PDF to the customer
export async function POST(request: Request) {
  const user = await verifyManagerUser(request);
  if (!user) return fail("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request", 400);
  }

  const to = String(body?.to ?? "").trim();
  if (!to || to.length > 254 || !EMAIL.test(to)) return fail("Enter a valid e-mail address", 400);

  const refNo = String(body?.refNo ?? "").trim();
  if (!QUOTATION_REF_PATTERN.test(refNo)) return fail("The quotation reference number is not valid", 400);

  const customerName = String(body?.customerName ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 120);

  const b64 = typeof body?.pdfBase64 === "string" ? body.pdfBase64 : "";
  if (!b64) return fail("The PDF is missing", 400);
  if (b64.length > MAX_BASE64) return fail("The PDF is too large to send by e-mail. Download it instead.", 413);
  const pdf = Buffer.from(b64, "base64");
  if (pdf.length < 100 || pdf.subarray(0, 5).toString("latin1") !== "%PDF-") return fail("The file is not a valid PDF", 400);

  try {
    const result = await sendQuotationEmail({ to, customerName, refNo, pdf });
    return NextResponse.json({ success: true, simulated: result.simulated });
  } catch {
    return fail("Could not send the e-mail. Please check the e-mail (SMTP) settings and try again.", 500);
  }
}