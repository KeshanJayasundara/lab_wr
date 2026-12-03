"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { X, Download, Printer, Loader2, AlertTriangle } from "lucide-react";

export type QrBatch = {
  id: string; // batch id (random UUID), the public /scan page finds the batch with it
  serialCode: string; // CHM-00012
  chemical: string; // chemical name
  expiryText: string; // 15 Mar 2027
  kind?: "chemical" | "equipment"; // default "chemical". Equipment: `chemical` holds the item name, no expiry date
  model?: string; // equipment only (optional)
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

// QR code for one chemical batch or one equipment item. Scanning it opens a page with its details.
export default function BatchQrModal({ batch, onClose }: { batch: QrBatch; onClose: () => void }) {
  const [src, setSrc] = useState("");
  const isEquipment = batch.kind === "equipment";
  // Second line of the label: expiry date (chemical) or model (equipment, only when there is one)
  const line2 = isEquipment ? (batch.model?.trim() ? `Model: ${batch.model.trim()}` : "") : `Expiry: ${batch.expiryText}`;

  const link = buildQrLink(batch);
  const localOnly = isLocalOnly(link);
  const problem = !batch.id
    ? "Batch id is missing, so the QR code cannot be created."
    : isBad(batch.chemical)
    ? `${isEquipment ? "Item" : "Chemical"} name is missing, so the QR code cannot be created.`
    : !isEquipment && isBad(batch.expiryText)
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

  // Downloads a label image: QR + chemical name + expiry + serial (so the picture itself is readable too)
  const download = () => {
    if (!ready) return;
    const img = new Image();
    img.onload = () => {
      const W = 520;
      const H = 660;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, 20, 20, 480, 480);
      ctx.fillStyle = "#111111";
      ctx.textAlign = "center";

      fitText(ctx, batch.chemical, W - 40, 32, "bold");
      ctx.fillText(batch.chemical, W / 2, 545);

      if (line2) {
        fitText(ctx, line2, W - 40, 26, "normal");
        ctx.fillText(line2, W / 2, 590);
      }

      fitText(ctx, batch.serialCode, W - 40, 28, "bold");
      ctx.fillText(batch.serialCode, W / 2, 633);

      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `${batch.serialCode}.png`;
      a.click();
    };
    img.src = src;
  };

  // Printable label: QR + chemical + expiry + serial
  const print = () => {
    if (!ready) return;
    const w = window.open("", "_blank", "width=420,height=560");
    if (!w) return;
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    w.document.write(`<!doctype html><html><head><title>${esc(batch.serialCode)}</title>
      <style>
        body{font-family:Arial,sans-serif;text-align:center;padding:24px}
        .label{display:inline-block;border:2px solid #111;border-radius:12px;padding:18px 22px}
        img{width:240px;height:240px}
        h1{font-size:20px;margin:10px 0 4px}
        p{margin:3px 0;font-size:15px}
        .serial{font-weight:bold;font-size:17px;letter-spacing:1px}
      </style></head><body>
      <div class="label">
        <img src="${src}" />
        <h1>${esc(batch.chemical)}</h1>
        ${line2 ? `<p>${esc(line2)}</p>` : ""}
        <p class="serial">${esc(batch.serialCode)}</p>
      </div>
      <script>window.onload=function(){window.print()}<\/script>
      </body></html>`);
    w.document.close();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm max-h-[92vh] overflow-y-auto rounded-3xl bg-white/95 backdrop-blur-2xl border border-white shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900">{isEquipment ? "Equipment QR Code" : "Batch QR Code"}</h3>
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
            <img src={src} alt={`QR code ${batch.serialCode}`} className="w-60 h-60 rounded-2xl border border-slate-200 bg-white" />
          ) : (
            <div className="w-60 h-60 flex items-center justify-center">
              <Loader2 className="animate-spin text-blue-600" size={28} />
            </div>
          )}
        </div>

        <div className="text-center space-y-0.5">
          <p className="text-sm font-bold text-slate-900">{batch.chemical}</p>
          {line2 && (
            <p className="text-xs text-slate-600">
              {isEquipment ? "Model: " : "Expiry: "}
              <span className="font-semibold text-slate-800">{isEquipment ? batch.model?.trim() : batch.expiryText}</span>
            </p>
          )}
          <p className="text-xs font-bold tracking-wider text-blue-700">{batch.serialCode}</p>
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