// Downloads a chart as a one page A4 landscape PDF (browser only).
// The title, details and legend are drawn on a canvas, so symbols and Sinhala text print correctly.
// Anything marked with data-pdf-ignore (buttons, tooltip) is left out.

type ChartPdf = {
  element: HTMLElement;
  fileName: string;
  title: string;
  lines: string[];
  legend?: { label: string; color: string }[];
};

export async function downloadChartPdf({ element, fileName, title, lines, legend = [] }: ChartPdf) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  const S = 2; // sharpness
  const shot = await html2canvas(element, {
    scale: S,
    backgroundColor: "#ffffff",
    logging: false,
    // Hide, do not remove: removing would resize the chart and the lines would miss the dots
    onclone: (_doc, copy) => {
      copy.querySelectorAll<HTMLElement>("[data-pdf-ignore]").forEach((el) => { el.style.visibility = "hidden"; });
    },
  });

  const width = Math.max(shot.width, 700 * S);
  const page = document.createElement("canvas");
  const ctx = page.getContext("2d");
  if (!ctx) throw new Error("This browser cannot create the PDF");
  const font = (size: number, bold = false) => `${bold ? "bold " : ""}${size * S}px system-ui, sans-serif`;

  // Legend positions (wraps onto new rows)
  ctx.font = font(12);
  let x = 0, row = 0;
  const items = legend.map((item) => {
    const w = ctx.measureText(item.label).width + 34 * S;
    if (x + w > width && x > 0) { x = 0; row++; }
    const placed = { ...item, x, row };
    x += w;
    return placed;
  });

  const headerH = (34 + lines.length * 18 + 8) * S;
  const legendH = items.length ? (row + 1) * 20 * S + 12 * S : 0;
  page.width = width;
  page.height = headerH + shot.height + legendH;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#0f172a";
  ctx.font = font(18, true);
  ctx.fillText(title, 0, 2 * S, width);
  ctx.fillStyle = "#475569";
  ctx.font = font(12);
  lines.forEach((line, i) => ctx.fillText(line, 0, (32 + i * 18) * S, width));
  ctx.drawImage(shot, (width - shot.width) / 2, headerH);

  ctx.font = font(12);
  items.forEach((item) => {
    const top = headerH + shot.height + 12 * S + item.row * 20 * S;
    ctx.fillStyle = item.color;
    ctx.fillRect(item.x, top + S, 10 * S, 10 * S);
    ctx.fillStyle = "#1e293b";
    ctx.fillText(item.label, item.x + 16 * S, top);
  });

  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const margin = 10;
  const maxW = pdf.internal.pageSize.getWidth() - margin * 2;
  const maxH = pdf.internal.pageSize.getHeight() - margin * 2;
  const ratio = Math.min(maxW / page.width, maxH / page.height);
  const w = page.width * ratio;
  pdf.addImage(page.toDataURL("image/png"), "PNG", margin + (maxW - w) / 2, margin, w, page.height * ratio, undefined, "FAST");
  pdf.save(fileName);
}