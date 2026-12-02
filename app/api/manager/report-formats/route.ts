import { NextResponse, connection } from "next/server";
import { verifyManagerUser } from "@/lib/managerAuth";
import {
  DAILY_KEY, getFormatDetail, listFormats, resetFormat, restoreVersion, saveFormat, SavePatch,
} from "@/lib/reportFormatStore";

// GET  /api/manager/report-formats               -> list of report formats
// GET  /api/manager/report-formats?key=daily-testing -> one format (latest version, version history, parameter list)
// PUT  /api/manager/report-formats?key=...        -> save changes (body: SavePatch)
// POST /api/manager/report-formats?key=...        -> { action: "reset" | "restore", versionId?, effectiveFrom? }

export async function GET(request: Request) {
  await connection();
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  try {
    const key = new URL(request.url).searchParams.get("key");
    if (!key) return NextResponse.json({ success: true, data: await listFormats() });
    const detail = await getFormatDetail(key);
    if (!detail) return NextResponse.json({ success: false, error: "Report format not found" }, { status: 404 });
    return NextResponse.json({ success: true, data: detail }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    console.error("Report formats GET error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to load report formats" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  try {
    const key = new URL(request.url).searchParams.get("key") || DAILY_KEY;
    const patch = (await request.json()) as SavePatch;
    const res = await saveFormat(key, patch, manager.name);
    if (!res.ok) return NextResponse.json({ success: false, error: res.error }, { status: res.status });
    return NextResponse.json({ success: true, version: res.version });
  } catch (error: any) {
    console.error("Report formats PUT error:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to save the report format" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const manager = await verifyManagerUser(request);
  if (!manager) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  try {
    const key = new URL(request.url).searchParams.get("key") || DAILY_KEY;
    const body = await request.json();
    let version: number | null = null;
    if (body.action === "reset") version = await resetFormat(key, manager.name, body.effectiveFrom);
    else if (body.action === "restore" && typeof body.versionId === "string") version = await restoreVersion(key, body.versionId, manager.name);
    else return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
    if (version === null) return NextResponse.json({ success: false, error: "Report format / version not found" }, { status: 404 });
    return NextResponse.json({ success: true, version });
  } catch (error: any) {
    console.error("Report formats POST error:", error);
    return NextResponse.json({ success: false, error: error.message || "Action failed" }, { status: 500 });
  }
}