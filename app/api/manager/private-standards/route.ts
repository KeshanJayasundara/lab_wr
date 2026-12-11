import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { jwtVerify } from "jose";
import { MAX_STANDARD_NAME_LENGTH } from "@/lib/privateStandards";

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || "nwsdb_lims_super_secret_key_2026"
);

async function verifyManager(request: Request) {
  try {
    const cookieHeader = request.headers.get("cookie");
    const tokenCookie = cookieHeader
      ?.split("; ")
      .find((row) => row.startsWith("token="))
      ?.split("=")[1];

    if (!tokenCookie) return null;
    const verified = await jwtVerify(tokenCookie, JWT_SECRET);
    const payload = verified.payload as any;
    if (payload.role !== "MANAGER" && payload.role !== "ADMIN") return null;
    return payload;
  } catch {
    return null;
  }
}

const unauthorized = () => NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

/**
 * Standard columns of the Private Samples price list
 * (e.g. "Inland Surface Waters", "Agriculture purposes").
 * The Manager can add, rename and delete them.
 */

const select = { id: true, name: true };

function readName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return null;
  return name.slice(0, MAX_STANDARD_NAME_LENGTH);
}

// GET: all standards in column order
export async function GET(request: Request) {
  if (!(await verifyManager(request))) return unauthorized();
  try {
    const data = await prisma.privateStandard.findMany({ select, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch {
    return fail("Failed to load standards", 500);
  }
}

// POST: { name } – new standard (goes to the end)
export async function POST(request: Request) {
  if (!(await verifyManager(request))) return unauthorized();

  try {
    const body = await request.json();
    const name = readName(body.name);
    if (!name) return fail("Name is required", 400);

    const dup = await prisma.privateStandard.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
    if (dup) return fail("A standard with this name already exists", 409);

    const last = await prisma.privateStandard.aggregate({ _max: { sortOrder: true } });
    const created = await prisma.privateStandard.create({
      data: { name, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select,
    });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (error: any) {
    if (error?.code === "P2002") return fail("A standard with this name already exists", 409);
    return fail(error.message || "Failed to save", 500);
  }
}

// PUT: { id, name } – rename (every price row keeps its limit, because rows point to the id)
export async function PUT(request: Request) {
  if (!(await verifyManager(request))) return unauthorized();

  try {
    const body = await request.json();
    const name = readName(body.name);
    if (!body.id) return fail("ID required", 400);
    if (!name) return fail("Name is required", 400);

    const dup = await prisma.privateStandard.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, NOT: { id: body.id } },
    });
    if (dup) return fail("A standard with this name already exists", 409);

    const updated = await prisma.privateStandard.update({ where: { id: body.id }, data: { name }, select });
    return NextResponse.json({ success: true, data: updated }, { status: 200 });
  } catch (error: any) {
    if (error?.code === "P2002") return fail("A standard with this name already exists", 409);
    if (error?.code === "P2025") return fail("Not found", 404);
    return fail(error.message || "Failed to update", 500);
  }
}

// DELETE: ?id=...  – removes the standard and every limit typed under it
export async function DELETE(request: Request) {
  if (!(await verifyManager(request))) return unauthorized();

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return fail("ID required", 400);

  try {
    await prisma.privateStandard.delete({ where: { id } });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    if (error?.code === "P2025") return fail("Not found", 404);
    return fail("Failed to delete", 500);
  }
}