"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { X, Download, Printer, Loader2, AlertTriangle } from "lucide-react";
import { formatChem } from "@/lib/chemFormat";

export type QrBatch = {
  id: string; // batch id (chemical) or item id (equipment), random UUID: the public /scan page finds the record with it
  serialCode: string; // CHM-00012 (chemical only)
  chemical: string; // chemical name, or the equipment name
  expiryText: string; // 15 Mar 2027 (chemical only)
  noExpiry?: boolean; // chemical batch without an expiry date
  kind?: "chemical" | "equipment"; // default: chemical
  model?: string; // equipment model (optional)
};

// Base address of the site. Set NEXT_PUBLIC_APP_URL in .env (e.g. https://your-app.vercel.app or http://192.168.1.10:3000)
// so phones can open the link. Without it, the address of the current browser tab is used.
const baseUrl = () => {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  const base = env && env.trim() ? env.trim() : typeof window !== "undefined" ? window.location.origin : "";
  return base.replace(/\/+$/, "");
};

// What is stored INSIDE the QR code: a short link to the public /scan page.
// A link is the one format that every phone camera and scanner app opens, on iPhone and on Android.
// The page shows the chemical name, expiry date and serial code straight from the database (always up to date).
export const buildQrLink = (b: QrBatch) => `${baseUrl()}/scan/${encodeURIComponent(b.id)}`;

// Catches empty values and "Invalid Date" so a QR with missing data is never shown
const isBad = (t: string) => !t || !t.trim() || /invalid/i.test(t);

// A phone cannot open "localhost" (that is the computer itself)
const isLocalOnly = (link: string) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(link);

// Shrinks the font until the text fits the given width (used for the downloaded label image)
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, weight: string) {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px Arial, sans-serif`;
    size -= 2;
  } while (ctx.measureText(text).width > maxWidth && size > 12);
}

// Colour of the chemical name on the downloaded / printed label (change this one value to recolour it)
const NAME_COLOR = "#1d4ed8";

// Splits a name into at most `maxLines` lines that fit the width (font shrinks only if it still does not fit)
function wrapName(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, maxLines: number) {
  for (let size = startSize; size >= 16; size -= 2) {
    ctx.font = `bold ${size}px Arial, sans-serif`;
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    if (line) lines.push(line);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { lines, size };
  }
  return { lines: [text], size: 16 };
}

// QR code for one chemical batch. Scanning it opens a page with the chemical name, expiry date and serial code.
export default function BatchQrModal({ batch, onClose }: { batch: QrBatch; onClose: () => void }) {
  const [src, setSrc] = useState("");

  const equipment = batch.kind === "equipment";
  const modelText = (batch.model ?? "").trim();
  // chemical names are shown in the standard chemical format (H2SO4 -> H₂SO₄), same as on the scan page
  const shownName = equipment ? batch.chemical : formatChem(batch.chemical);
  const link = buildQrLink(batch);
  const localOnly = isLocalOnly(link);
  const problem = !batch.id
    ? equipment
      ? "Item id is missing, so the QR code cannot be created."
      : "Batch id is missing, so the QR code cannot be created."
    : isBad(batch.chemical)
    ? `${equipment ? "Equipment" : "Chemical"} name is missing, so the QR code cannot be created.`
    : !equipment && !batch.noExpiry && isBad(batch.expiryText)
    ? "Expiry date is missing or invalid, so the QR code cannot be created."
    : "";

  useEffect(() => {
    if (problem) return;
    let cancelled = false;
    // margin 4 = the standard quiet zone, so every phone scanner can read it
    QRCode.toDataURL(link, {
      width: 480,
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc("");
      });
    return () => {
      cancelled = true;
    };
  }, [link, problem]);

  const ready = !problem && !!src;

  // Downloads a label image. Chemical: only the QR + the chemical name (the batch details come up when it is scanned).
  // Equipment: QR + name + model.
  const download = () => {
    if (!ready) return;
    const img = new Image();
    img.onload = () => {
      const W = 520;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      canvas.width = W;

      if (equipment) {
        const H = 660;
        canvas.height = H;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 20, 20, 480, 480);
        ctx.fillStyle = "#111111";
        ctx.textAlign = "center";
        fitText(ctx, batch.chemical, W - 40, 32, "bold");
        ctx.fillText(batch.chemical, W / 2, 545);
        if (modelText) {
          fitText(ctx, `Model: ${modelText}`, W - 40, 26, "normal");
          ctx.fillText(`Model: ${modelText}`, W / 2, 590);
        }
        fitText(ctx, "EQUIPMENT", W - 40, 28, "bold");
        ctx.fillText("EQUIPMENT", W / 2, 633);
      } else {
        // the height follows the number of name lines (a long name can use 2 lines)
        const { lines, size } = wrapName(ctx, shownName, W - 40, 34, 2);
        const lineH = Math.round(size * 1.25);
        const H = 500 + 14 + lines.length * lineH + 26;
        canvas.height = H;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 20, 20, 480, 480);
        ctx.fillStyle = NAME_COLOR;
        ctx.textAlign = "center";
        ctx.font = `bold ${size}px Arial, sans-serif`;
        lines.forEach((l, i) => ctx.fillText(l, W / 2, 500 + 14 + size + i * lineH));
      }

      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = equipment
        ? `${`${batch.chemical}-${modelText}`.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "equipment"}.png`
        : `${batch.serialCode}.png`;
      a.click();
    };
    img.src = src;
  };

  // Printable label: chemical = QR + chemical name, equipment = QR + name + model
  const print = () => {
    if (!ready) return;
    const w = window.open("", "_blank", "width=420,height=560");
    if (!w) return;
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const printTitle = equipment ? batch.chemical : batch.serialCode;
    w.document.write(`<!doctype html><html><head><title>${esc(printTitle)}</title>
      <style>
        body{font-family:Arial,sans-serif;text-align:center;padding:24px}
        .label{display:inline-block;border:2px solid #111;border-radius:12px;padding:18px 22px}
        img{width:240px;height:240px}
        h1{font-size:20px;margin:10px 0 4px;max-width:300px;color:${equipment ? "#111" : NAME_COLOR}}
        p{margin:3px 0;font-size:15px}
        .serial{font-weight:bold;font-size:17px;letter-spacing:1px}
      </style></head><body>
      <div class="label">
        <img src="${src}" />
        <h1>${esc(shownName)}</h1>
        ${equipment ? `${modelText ? `<p>Model: <b>${esc(modelText)}</b></p>` : ""}<p class="serial">EQUIPMENT</p>` : ""}
      </div>
      <script>window.onload=function(){window.print()}<\/script>
      </body></html>`);
    w.document.close();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm max-h-[92vh] overflow-y-auto rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900">{equipment ? "Equipment QR Code" : "Batch QR Code"}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X size={20} />
          </button>
        </div>

        <div className="flex justify-center">
          {problem ? (
            <div className="w-60 h-60 flex flex-col items-center justify-center gap-2 text-center px-4 rounded-2xl border border-amber-200 bg-amber-50">
              <AlertTriangle className="text-amber-600" size={28} />
              <p className="text-xs font-semibold text-amber-800">{problem}</p>
            </div>
          ) : src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={`QR code ${shownName}`} className="w-60 h-60 rounded-2xl border border-slate-200 bg-white" />
          ) : (
            <div className="w-60 h-60 flex items-center justify-center">
              <Loader2 className="animate-spin text-blue-600" size={28} />
            </div>
          )}
        </div>

        <div className="text-center space-y-0.5">
          <p className="text-sm font-bold break-words" style={{ color: equipment ? "#0f172a" : NAME_COLOR }}>{shownName}</p>
          {equipment ? (
            <>
              {modelText && (
                <p className="text-xs text-slate-600">
                  Model: <span className="font-semibold text-slate-800">{modelText}</span>
                </p>
              )}
              <p className="text-xs font-bold tracking-wider text-blue-700">EQUIPMENT</p>
            </>
          ) : (
            // only for the manager's eyes: the downloaded / printed label has just the QR and the name
            <p className="text-[11px] text-slate-400">
              {batch.serialCode} · {batch.noExpiry ? "No expiry date" : `Expiry ${batch.expiryText}`}
            </p>
          )}
        </div>

        {/* Warning: a localhost link cannot be opened from a phone */}
        {!problem && localOnly && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2 flex gap-2">
            <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={16} />
            <p className="text-[11px] leading-snug text-amber-800">
              This QR points to <b>localhost</b>, which a phone cannot open. Set <b>NEXT_PUBLIC_APP_URL</b> in <b>.env</b> to the
              deployed website link (or your PC&apos;s Wi-Fi address like http://192.168.1.10:3000), restart the app, then create the QR again.
            </p>
          </div>
        )}

        {/* The link stored inside the QR (what the phone opens after scanning) */}
        {!problem && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Link inside this QR</p>
            <p className="text-[11px] leading-snug text-slate-700 break-all font-mono">{link}</p>
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={download}
            disabled={!ready}
            className="flex-1 flex items-center justify-center gap-2 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Download size={15} /> Download
          </button>
          <button
            onClick={print}
            disabled={!ready}
            className="flex-1 flex items-center justify-center gap-2 h-10 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shadow-lg disabled:opacity-50"
          >
            <Printer size={15} /> Print label
          </button>
        </div>
      </div>
    </div>
  );
}