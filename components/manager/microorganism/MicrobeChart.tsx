"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, Moon, Search, Sliders, Sun } from "lucide-react";
import { api, glass, inputClass, btnGhost, GlassDropdown } from "@/components/manager/plant/ui";
import { downloadChartPdf } from "@/lib/chartPdf";
import { addDays, percent, todayColombo } from "@/lib/microbe";

type Day = { date: string; samples: number; total: number; counts: Record<string, number> };
type Org = { id: string; name: string; color: string; isActive: boolean; category: string };
type Data = { days: Day[]; organisms: Org[]; points: string[] };
type Metric = "percent" | "count";
const field = `${inputClass} !text-base pointer-fine:!text-sm !px-2 sm:!px-3`;
const touchGhost = `${btnGhost} !min-h-[44px] pointer-fine:!min-h-[36px] justify-center flex-1 sm:flex-none`;

const ALL = "__all__";
const NONE = "__none__"; // samples saved without a sample point

const DURATIONS = [
  { id: "7", label: "Past 7 Days" },
  { id: "30", label: "Past 30 Days" },
  { id: "90", label: "Past 90 Days" },
  { id: "365", label: "Past 12 Months" },
  { id: "month", label: "This Month" },
  { id: "custom", label: "Custom Date Range..." },
];

const time = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const shortDay = (d: string) => new Date(time(d)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
const longDay = (d: string) => new Date(time(d)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

// Round axis: 4-5 steps of 1, 2, 2.5 or 5 x 10^n
function axis(maxValue: number, whole: boolean) {
  const raw = (maxValue || 1) / 5;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  if (whole) step = Math.max(1, Math.ceil(step));
  const max = Math.max(step, Math.ceil((maxValue || 1) / step - 1e-9) * step);
  const ticks: number[] = [];
  for (let i = 0; i * step <= max + 1e-9; i++) ticks.push(Number((i * step).toFixed(6)));
  return { max, ticks };
}

// Chart board colours for the two themes
const THEMES = {
  dark: {
    board: "bg-slate-900/85 text-slate-300 border-white/10 ring-white/10 shadow-[0_20px_60px_rgba(15,23,42,0.35)]",
    title: "text-blue-400", count: "text-purple-400", footer: "text-slate-500 border-white/10",
    button: "bg-white/10 text-slate-100 border-white/20 hover:bg-white/20",
    grid: "#fff", gridY: 0.15, gridX: 0.1, yText: "#60a5fa", xText: "#94a3b8", subText: "#64748b",
    guide: "#cbd5e1", over: "#93c5fd", empty: "text-slate-400",
    tip: "bg-slate-800/95 text-white border-white/20", tipHead: "text-slate-100", tipSub: "text-slate-400",
  },
  light: {
    board: "bg-white/90 text-slate-700 border-slate-200 ring-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)]",
    title: "text-blue-700", count: "text-purple-700", footer: "text-slate-500 border-slate-200",
    button: "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200",
    grid: "#0f172a", gridY: 0.12, gridX: 0.07, yText: "#1d4ed8", xText: "#475569", subText: "#64748b",
    guide: "#475569", over: "#1d4ed8", empty: "text-slate-500",
    tip: "bg-white/95 text-slate-800 border-slate-200", tipHead: "text-slate-900", tipSub: "text-slate-500",
  },
};
const THEME_KEY = "microbe-chart-theme";

// Axis typed by the user (Auto off). Invalid values fall back to something drawable
function manualAxis(cfg: { min: string; max: string; step: string }, autoMax: number) {
  let warning = "";
  let min = parseFloat(cfg.min);
  if (!isFinite(min)) { min = 0; warning = "Min must be a number - using 0."; }
  let max = parseFloat(cfg.max);
  if (!isFinite(max) || max <= min) {
    max = autoMax > min ? autoMax : min + 1;
    warning = warning || "Max must be a number greater than Min.";
  }
  let step = parseFloat(cfg.step);
  if (!isFinite(step) || step <= 0 || (max - min) / step > 10 + 1e-9) {
    step = (max - min) / 5;
    warning = warning || "Step must be above 0 with at most 10 intervals - using 5 intervals.";
  }
  const ticks: number[] = [];
  for (let i = 0; min + i * step < max - 1e-9; i++) ticks.push(Number((min + i * step).toFixed(4)));
  ticks.push(max);
  return { min, max, step, ticks, warning };
}

// Smooth line through the points. Monotone cubic: the curve never swings above a peak or below a dip
// (so it cannot go under 0 or invent a rise between two equal values).
function curve(pts: [number, number][]) {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => v.toFixed(1);
  if (n === 1) return `M${f(pts[0][0])},${f(pts[0][1])}`;
  const h: number[] = [], sl: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h[i] = Math.max(pts[i + 1][0] - pts[i][0], 1e-6);
    sl[i] = (pts[i + 1][1] - pts[i][1]) / h[i];
  }
  const t: number[] = new Array(n);
  t[0] = sl[0];
  t[n - 1] = sl[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (sl[i - 1] * sl[i] <= 0) { t[i] = 0; continue; }
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    t[i] = (w1 + w2) / (w1 / sl[i - 1] + w2 / sl[i]);
  }
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const k = h[i] / 3;
    d += ` C${f(pts[i][0] + k)},${f(pts[i][1] + t[i] * k)} ${f(pts[i + 1][0] - k)},${f(pts[i + 1][1] - t[i + 1] * k)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

type XTick = { date: string; label: string; sub?: string };

// X axis labels that follow the selected period:
//   up to ~3 months -> days (every day, every 2nd, 5th, 10th ... whatever fits the width)
//   longer          -> the 1st of each month (every month, or every 2nd / 3rd / 6th when it is crowded), year under January
function xTicks(from: string, to: string, plotW: number, phone: boolean): XTick[] {
  if (!from || !to) return [];
  const days = (time(to) - time(from)) / 86_400_000;
  if (days <= 0) return [{ date: from, label: shortDay(from) }];
  const fit = Math.max(2, Math.floor(plotW / (phone ? 56 : 70)));

  if (days <= 92) {
    const step = [1, 2, 3, 5, 7, 10, 14, 21, 30].find((n) => Math.floor(days / n) + 1 <= fit) ?? 30;
    const out: XTick[] = [];
    for (let i = 0; i * step <= days; i++) {
      const d = addDays(from, i * step);
      out.push({ date: d, label: shortDay(d) });
    }
    return out;
  }

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const all: { date: string; m: number; y: number }[] = [];
  let y = +from.slice(0, 4), m = +from.slice(5, 7) - 1;
  if (+from.slice(8, 10) > 1) { m++; if (m > 11) { m = 0; y++; } }
  for (;;) {
    const date = `${y}-${String(m + 1).padStart(2, "0")}-01`;
    if (date > to) break;
    all.push({ date, m, y });
    if (++m > 11) { m = 0; y++; }
  }
  const monthFit = Math.max(2, Math.floor(plotW / (phone ? 38 : 46)));
  const step = [1, 2, 3, 6, 12].find((n) => Math.ceil(all.length / n) <= monthFit) ?? 12;
  const picked = step === 1 ? all : all.filter((t) => t.m % step === 0);
  return (picked.length ? picked : all.slice(0, 1)).map((t, i) => ({
    date: t.date,
    label: MON[t.m],
    sub: t.m === 0 || i === 0 ? String(t.y) : undefined,
  }));
}

export default function MicrobeChart() {
  const [duration, setDuration] = useState("30");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [point, setPoint] = useState(ALL);
  const [metric, setMetric] = useState<Metric>("percent");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Hidden (not selected) organisms. Storing the hidden ones means new organisms show by default
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null); // tapped / clicked date stays open
  const [yCfg, setYCfg] = useState({ auto: true, min: "0", max: "100", step: "20" });
  const [width, setWidth] = useState(600);
  const [exporting, setExporting] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<keyof typeof THEMES>("dark");
  const c = THEMES[theme];

  // The chosen theme is remembered in this browser
  useEffect(() => {
    try { if (localStorage.getItem(THEME_KEY) === "light") setTheme("light"); } catch {}
  }, []);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch {}
  };
  const observer = useRef<ResizeObserver | null>(null);

  const boxRef = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new ResizeObserver(([entry]) => setWidth(Math.max(220, entry.contentRect.width)));
    observer.current.observe(el);
  }, []);

  const applyDuration = (id: string) => {
    setDuration(id);
    if (id === "custom") return; // keep the current dates and let the user change them
    const today = todayColombo();
    setTo(today);
    setFrom(id === "month" ? `${today.slice(0, 8)}01` : addDays(today, 1 - Number(id)));
  };

  // Dates are read after mount (Next.js cannot prerender the current date)
  useEffect(() => { applyDuration("30"); }, []);

  useEffect(() => {
    if (!from || !to) return;
    let cancelled = false;
    const q = new URLSearchParams({ from, to });
    if (point !== ALL) q.set("point", point === NONE ? "" : point);
    setLoading(true);
    setHover(null);
    setPinned(null);
    api<Data>(`/api/manager/microorganisms/analytics?${q}`)
      .then((d) => { if (!cancelled) { setData(d); setError(""); } })
      .catch((e) => { if (!cancelled) { setData(null); setError(e.message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, point]);

  const phone = width < 520;
  const H = phone ? 280 : 380;
  const PAD = { left: phone ? 38 : 52, right: phone ? 10 : 16, top: 14, bottom: 34 };
  const days = data?.days ?? [];
  const organisms = data?.organisms ?? [];
  const shown = organisms.filter((o) => !hidden.has(o.id));
  // Percentage is always out of ALL organisms in the sample(s), whatever is selected
  const value = (d: Day, id: string) => (metric === "percent" ? percent(d.counts[id] ?? 0, d.total) : d.counts[id] ?? 0);
  const show = (v: number) => (metric === "percent" ? `${v.toFixed(2)}%` : String(v));

  const autoY = axis(Math.max(0, ...days.flatMap((d) => shown.map((o) => value(d, o.id)))), metric === "count");
  const y = yCfg.auto
    ? { min: 0, max: autoY.max, step: autoY.ticks[1] - autoY.ticks[0], ticks: autoY.ticks, warning: "" }
    : manualAxis(yCfg, autoY.max);
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const span = from && to ? time(to) - time(from) : 0;
  const xOf = (d: string) => PAD.left + (span > 0 ? ((time(d) - time(from)) / span) * plotW : plotW / 2);
  const yOf = (v: number) => PAD.top + plotH - ((v - y.min) / (y.max - y.min)) * plotH;

  const xLabels = xTicks(from, to, plotW, phone);

  const nearest = (e: React.MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    days.forEach((d, i) => { if (Math.abs(xOf(d.date) - px) < Math.abs(xOf(days[best].date) - px)) best = i; });
    return best;
  };

  const activeIndex = hover ?? pinned;
  const active = activeIndex !== null ? days[activeIndex] ?? null : null;
  // The tooltip slides with the date, so it always stays inside the chart
  const activeLeft = active ? (xOf(active.date) / width) * 100 : 0;

  const toggle = (ids: string[], visible: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (visible ? next.delete(id) : next.add(id)));
      return next;
    });

  const canExport = !loading && !error && days.length > 0 && shown.length > 0;
  const downloadPdf = async () => {
    if (!boardRef.current) return;
    setExporting(true);
    try {
      await downloadChartPdf({
        element: boardRef.current,
        fileName: `microorganism-chart_${from}_to_${to}.pdf`,
        title: "Microorganism Analysis Chart",
        lines: [
          `Period: ${longDay(from)} – ${longDay(to)}`,
          `Sample point: ${point === ALL ? "All sample points" : point === NONE ? "(No sample point)" : point}`,
          `Shown as: ${metric === "percent" ? "Percentage of each day's total count" : "Count per day"}`,
        ],
        legend: shown.map((o) => ({ label: o.name, color: o.color })),
      });
    } catch (e) {
      console.error(e);
      alert("Could not create the PDF. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const term = search.trim().toLowerCase();
  const listed = organisms.filter((o) => !term || o.name.toLowerCase().includes(term) || o.category.toLowerCase().includes(term));
  const categories = [...new Set(listed.map((o) => o.category))].sort();

  return (
    <div className="space-y-4">
      <div className={`${glass} rounded-2xl p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end relative z-20`}>
        <label className="text-xs font-semibold text-slate-700 space-y-1">
          <span>Time duration</span>
          <GlassDropdown options={DURATIONS} value={duration} onChange={applyDuration} />
        </label>
        <label className="text-xs font-semibold text-slate-700 space-y-1">
          <span>Sample point</span>
          <GlassDropdown
            options={[{ id: ALL, label: "All sample points" }, ...(data?.points ?? []).map((p) => ({ id: p || NONE, label: p || "(No sample point)" }))]}
            value={point}
            onChange={setPoint}
          />
        </label>
        <label className="text-xs font-semibold text-slate-700 space-y-1">
          <span>Show as</span>
          <GlassDropdown options={[{ id: "percent", label: "Percentage (%)" }, { id: "count", label: "Count" }]} value={metric} onChange={(v) => { setMetric(v as Metric); setYCfg((c) => ({ ...c, auto: true })); }} />
        </label>
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-slate-700 space-y-1 min-w-0">
            <span>From</span>
            <input type="date" className={field} value={from} max={to} disabled={duration !== "custom"} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          </label>
          <label className="text-xs font-semibold text-slate-700 space-y-1 min-w-0">
            <span>To</span>
            <input type="date" className={field} value={to} min={from} disabled={duration !== "custom"} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 flex flex-col gap-3">
          {/* Y axis controls (same as Analytics & Trends) */}
          <div className={`${glass} rounded-2xl p-3 flex flex-wrap items-center gap-2 sm:gap-3`}>
            <div className="flex items-center gap-2 text-xs font-bold text-blue-700">
              <Sliders size={14} />
              <span>Y axis</span>
            </div>
            <button
              type="button"
              aria-pressed={yCfg.auto}
              onClick={() => setYCfg(yCfg.auto ? { auto: false, min: String(y.min), max: String(y.max), step: String(y.step) } : { ...yCfg, auto: true })}
              className={`px-4 min-h-[44px] pointer-fine:min-h-[32px] rounded-full border text-xs font-semibold cursor-pointer transition-all hover:-translate-y-0.5 ${
                yCfg.auto
                  ? "bg-gradient-to-r from-blue-500 to-blue-600 text-white border-white/30 shadow-md shadow-blue-500/30"
                  : "bg-white/60 text-slate-700 border-white/70 hover:bg-white/90"
              }`}
            >
              Auto
            </button>
            {(["min", "max", "step"] as const).map((k) => (
              <label key={k} className="flex items-center gap-1.5 text-xs font-medium text-slate-600 capitalize">
                {k}
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  disabled={yCfg.auto}
                  value={yCfg.auto ? String(y[k]) : yCfg[k]}
                  onChange={(e) => setYCfg({ ...yCfg, [k]: e.target.value })}
                  className={`${field} !w-24 sm:!w-20 !min-h-[44px] pointer-fine:!min-h-[32px] disabled:opacity-50`}
                />
              </label>
            ))}
            {y.warning && <p className="w-full text-[11px] font-medium text-amber-700">{y.warning}</p>}
          </div>

          {/* Dark chart board */}
          <div ref={boardRef} className={`flex-1 min-w-0 backdrop-blur-2xl rounded-3xl p-3 sm:p-6 flex flex-col justify-between gap-2 border ring-1 ring-inset transition-colors ${c.board}`}>
            <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] sm:text-[11px] font-mono px-1">
              <span className={`font-bold break-words ${c.title}`}>
                Y: {metric === "percent" ? "Percentage of each day's total count" : "Count per day"}
              </span>
              <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                <span className={`font-bold ${c.count}`}>{shown.length} microorganism(s) shown</span>
                <button
                  type="button"
                  data-pdf-ignore
                  onClick={downloadPdf}
                  disabled={!canExport || exporting}
                  className={`flex items-center gap-1.5 px-3 min-h-[44px] pointer-fine:min-h-[30px] rounded-full border font-sans text-xs font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${c.button}`}
                >
                  <Download size={14} />
                  {exporting ? "Preparing..." : "PDF"}
                </button>
                <button
                  type="button"
                  data-pdf-ignore
                  onClick={toggleTheme}
                  aria-label={`Switch chart to ${theme === "dark" ? "light" : "dark"} theme`}
                  className={`flex items-center gap-1.5 px-3 min-h-[44px] pointer-fine:min-h-[30px] rounded-full border font-sans text-xs font-semibold cursor-pointer transition-colors ${c.button}`}
                >
                  {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                  {theme === "dark" ? "Light" : "Dark"}
                </button>
              </div>
            </div>

            <div ref={boxRef} className="relative w-full">
              <svg
                width={width}
                height={H}
                role="img"
                aria-label="Microorganism variation chart"
                fontFamily="ui-monospace, Menlo, Consolas, monospace"
                onPointerMove={(e) => days.length && setHover(nearest(e))}
                onPointerLeave={() => setHover(null)}
                onClick={(e) => {
                  if (!days.length) return;
                  const i = nearest(e);
                  setPinned((prev) => (prev === i ? null : i));
                }}
                className="block max-w-full touch-pan-y cursor-crosshair font-mono overflow-visible"
              >
                <defs>
                  <clipPath id="microbe-plot">
                    <rect x={PAD.left - 9} y={PAD.top - 9} width={Math.max(0, plotW + 18)} height={plotH + 18} />
                  </clipPath>
                </defs>
                {y.ticks.map((t) => (
                  <g key={t}>
                    <line x1={PAD.left} x2={width - PAD.right} y1={yOf(t)} y2={yOf(t)} stroke={c.grid} strokeOpacity={c.gridY} />
                    <line x1={PAD.left - 6} x2={PAD.left} y1={yOf(t)} y2={yOf(t)} stroke={c.yText} strokeOpacity="0.7" />
                    <text x={PAD.left - 9} y={yOf(t) + 3} textAnchor="end" fontSize="10" fill={c.yText}>{metric === "percent" ? `${t}%` : t}</text>
                  </g>
                ))}
                {xLabels.map((t) => (
                  <g key={t.date}>
                    <line x1={xOf(t.date)} x2={xOf(t.date)} y1={PAD.top} y2={PAD.top + plotH} stroke={c.grid} strokeOpacity={c.gridX} />
                    <text x={xOf(t.date)} y={PAD.top + plotH + (t.sub ? 15 : 19)} fontSize="10" fill={c.xText} textAnchor="middle">{t.label}</text>
                    {t.sub && <text x={xOf(t.date)} y={PAD.top + plotH + 27} fontSize="9" fill={c.subText} textAnchor="middle">{t.sub}</text>}
                  </g>
                ))}
                {active && <line data-pdf-ignore x1={xOf(active.date)} x2={xOf(active.date)} y1={PAD.top} y2={PAD.top + plotH} stroke={c.guide} strokeOpacity="0.6" strokeDasharray="4 3" />}
                <g clipPath="url(#microbe-plot)">
                  {shown.map((o) => (
                    <g key={o.id}>
                      <path d={curve(days.map((d): [number, number] => [xOf(d.date), yOf(value(d, o.id))]))} fill="none" stroke={o.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                      {days.map((d, i) => (
                        (days.length <= 45 || i === activeIndex) && (
                          <circle
                            key={d.date}
                            cx={xOf(d.date)}
                            cy={yOf(value(d, o.id))}
                            r={i === activeIndex ? 7 : days.length > 15 ? 4.5 : 6}
                            fill={o.color}
                            stroke="#fff"
                            strokeWidth="2"
                          />
                        )
                      ))}
                    </g>
                  ))}
                </g>
                {/* ▲ marks values above a manual Max */}
                {days.map((d) =>
                  shown.some((o) => value(d, o.id) > y.max) ? (
                    <text key={d.date} x={xOf(d.date)} y={PAD.top - 4} textAnchor="middle" fontSize="9" fill={c.over}>▲</text>
                  ) : null
                )}
              </svg>

              {(error || (!loading && days.length === 0) || (days.length > 0 && shown.length === 0)) && (
                <div style={{ height: H }} className={`absolute inset-x-0 top-0 flex items-center justify-center text-center px-6 text-sm font-medium pointer-events-none ${c.empty}`}>
                  {error || (days.length === 0 ? "No samples recorded in this period" : "Select microorganisms from the list to show them")}
                </div>
              )}

              {active && shown.length > 0 && (
                <div
                  data-pdf-ignore
                  className={phone ? "mt-2" : "absolute top-0 z-10 pointer-events-none"}
                  style={phone ? undefined : { left: `${activeLeft}%`, transform: `translateX(-${activeLeft}%)` }}
                >
                  <div className={`${phone ? "w-full text-xs" : "w-60 text-[11px]"} backdrop-blur-xl border rounded-xl shadow-xl px-3 py-2 space-y-1 ${c.tip}`}>
                    <p className={`font-bold ${c.tipHead}`}>{longDay(active.date)}</p>
                    <p className={c.tipSub}>{active.samples} sample(s) · total count {active.total}</p>
                    {[...shown].sort((a, b) => value(active, b.id) - value(active, a.id)).slice(0, 12).map((o) => (
                      <p key={o.id} className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0 ring-1 ring-white/60" style={{ background: o.color }} />
                        <span className="truncate flex-1">{o.name}</span>
                        <span className="font-semibold">{show(value(active, o.id))}</span>
                      </p>
                    ))}
                    {shown.length > 12 && <p className={c.tipSub}>+ {shown.length - 12} more</p>}
                  </div>
                </div>
              )}
            </div>

            <div className={`flex flex-wrap justify-between items-center gap-x-4 gap-y-1 text-[10px] font-mono pt-3 border-t px-1 ${c.footer}`}>
              <span>Timeline: {from && to ? `${longDay(from)} → ${longDay(to)}` : "Not selected"}</span>
              <span data-pdf-ignore className={`font-bold ${c.title}`}>Touch / hover a date for details</span>
              <span data-pdf-ignore>{loading ? "Loading..." : data ? "Live data" : ""}</span>
            </div>
          </div>
        </div>

        {/* Legend + selection */}
        <div className={`${glass} rounded-3xl p-3 flex flex-col gap-2 min-w-0 max-h-[26rem] sm:max-h-[28rem]`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">Microorganisms ({shown.length}/{organisms.length})</h3>
          </div>
          <div className="flex gap-2">
            <button type="button" className={touchGhost} onClick={() => toggle(organisms.map((o) => o.id), true)}>Select all</button>
            <button type="button" className={touchGhost} onClick={() => toggle(organisms.map((o) => o.id), false)}>Clear all</button>
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={`${field} !min-h-[44px] pointer-fine:!h-9 pointer-fine:!min-h-0 !pl-9 sm:!pl-9`} placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="glass-scroll overflow-y-auto overscroll-contain min-h-0 space-y-3 pr-1">
            {categories.map((cat) => {
              const items = listed.filter((o) => o.category === cat);
              const all = items.every((o) => !hidden.has(o.id));
              return (
                <div key={cat}>
                  <label className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 cursor-pointer mb-1 min-h-[44px] pointer-fine:min-h-0">
                    <input type="checkbox" className="w-5 h-5 pointer-fine:w-3.5 pointer-fine:h-3.5 shrink-0" checked={all} onChange={() => toggle(items.map((o) => o.id), !all)} />
                    {cat}
                  </label>
                  {items.map((o) => (
                    <label key={o.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 min-h-[44px] pointer-fine:min-h-0 text-sm pointer-fine:text-xs text-slate-800 cursor-pointer hover:bg-white/70">
                      <input type="checkbox" className="w-5 h-5 pointer-fine:w-3.5 pointer-fine:h-3.5 shrink-0" checked={!hidden.has(o.id)} onChange={() => toggle([o.id], hidden.has(o.id))} style={{ accentColor: o.color }} />
                      <span className="w-3.5 h-3.5 rounded shrink-0" style={{ background: o.color }} />
                      <span className="flex-1 min-w-0 break-words">{o.name}{!o.isActive && <em className="text-slate-400"> (removed)</em>}</span>
                      <span className="text-[10px] text-slate-500" title="Total count in this period">{days.reduce((a, d) => a + (d.counts[o.id] ?? 0), 0)}</span>
                    </label>
                  ))}
                </div>
              );
            })}
            {!loading && listed.length === 0 && <p className="text-xs text-slate-500 text-center py-4">No microorganisms found</p>}
          </div>
        </div>
      </div>
    </div>
  );
}