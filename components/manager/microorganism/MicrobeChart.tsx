"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { api, glass, inputClass, btnGhost, GlassDropdown, Spinner } from "@/components/manager/plant/ui";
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
  const [width, setWidth] = useState(600);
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

  const y = axis(Math.max(0, ...days.flatMap((d) => shown.map((o) => value(d, o.id)))), metric === "count");
  const plotW = width - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const span = from && to ? time(to) - time(from) : 0;
  const xOf = (d: string) => PAD.left + (span > 0 ? ((time(d) - time(from)) / span) * plotW : plotW / 2);
  const yOf = (v: number) => PAD.top + plotH - (v / y.max) * plotH;

  const xLabels = xTicks(from, to, plotW, phone);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!days.length) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    days.forEach((d, i) => { if (Math.abs(xOf(d.date) - px) < Math.abs(xOf(days[best].date) - px)) best = i; });
    setHover(best);
  };

  const active = hover !== null ? days[hover] : null;

  const toggle = (ids: string[], visible: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (visible ? next.delete(id) : next.add(id)));
      return next;
    });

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
          <GlassDropdown options={[{ id: "percent", label: "Percentage (%)" }, { id: "count", label: "Count" }]} value={metric} onChange={(v) => setMetric(v as Metric)} />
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
        <div className={`${glass} rounded-3xl p-3 sm:p-4 min-w-0`}>
          <div className="flex items-center justify-between gap-2 mb-2 text-xs text-slate-600">
            <span className="font-semibold">
              {metric === "percent" ? "Percentage of each day's total count" : "Count per day"}
              {from && to ? ` · ${longDay(from)} – ${longDay(to)}` : ""}
            </span>
            {loading && <Spinner />}
          </div>
          <div ref={boxRef} className="relative w-full rounded-2xl bg-white/85">
            <svg width={width} height={H} role="img" aria-label="Microorganism variation chart" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }} className="block max-w-full touch-pan-y">
              {y.ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={yOf(t)} y2={yOf(t)} stroke="#e2e8f0" />
                  <text x={PAD.left - 6} y={yOf(t) + 3} textAnchor="end" fontSize="10" fill="#64748b">{metric === "percent" ? `${t}%` : t}</text>
                </g>
              ))}
              {xLabels.map((t) => (
                <g key={t.date}>
                  <line x1={xOf(t.date)} x2={xOf(t.date)} y1={PAD.top} y2={PAD.top + plotH} stroke="#f1f5f9" />
                  <line x1={xOf(t.date)} x2={xOf(t.date)} y1={PAD.top + plotH} y2={PAD.top + plotH + 4} stroke="#94a3b8" />
                  <text x={xOf(t.date)} y={PAD.top + plotH + (t.sub ? 15 : 19)} fontSize="10" fill="#64748b" textAnchor="middle">{t.label}</text>
                  {t.sub && <text x={xOf(t.date)} y={PAD.top + plotH + 27} fontSize="9" fill="#94a3b8" textAnchor="middle">{t.sub}</text>}
                </g>
              ))}
              {active && <line x1={xOf(active.date)} x2={xOf(active.date)} y1={PAD.top} y2={PAD.top + plotH} stroke="#94a3b8" strokeDasharray="4 3" />}
              {shown.map((o) => (
                <g key={o.id}>
                  <path d={curve(days.map((d): [number, number] => [xOf(d.date), yOf(value(d, o.id))]))} fill="none" stroke={o.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  {days.map((d, i) => (
                    (days.length <= 45 || i === hover) && <circle key={d.date} cx={xOf(d.date)} cy={yOf(value(d, o.id))} r={i === hover ? 4.5 : 3} fill={o.color} stroke="#fff" />
                  ))}
                </g>
              ))}
            </svg>

            {(error || (!loading && days.length === 0) || (days.length > 0 && shown.length === 0)) && (
              <div style={{ height: H }} className="absolute inset-x-0 top-0 flex items-center justify-center text-center px-6 text-sm font-medium text-slate-500 pointer-events-none">
                {error || (days.length === 0 ? "No samples recorded in this period" : "Select microorganisms from the list to show them")}
              </div>
            )}

            {active && shown.length > 0 && (
              <div
                className={`rounded-xl bg-slate-900/90 text-white p-2.5 shadow-xl ${phone ? "mx-2 mb-2 text-xs" : "absolute top-2 z-10 w-56 max-w-[70%] text-[11px] pointer-events-none"}`}
                style={phone ? undefined : xOf(active.date) > width / 2 ? { left: PAD.left + 4 } : { right: PAD.right + 4 }}
              >
                <p className="font-bold">{longDay(active.date)}</p>
                <p className="text-slate-300 mb-1">{active.samples} sample(s) · total count {active.total}</p>
                {[...shown].sort((a, b) => value(active, b.id) - value(active, a.id)).slice(0, 12).map((o) => (
                  <p key={o.id} className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0 ring-1 ring-white/60" style={{ background: o.color }} />
                    <span className="truncate flex-1">{o.name}</span>
                    <span className="font-semibold">{show(value(active, o.id))}</span>
                  </p>
                ))}
                {shown.length > 12 && <p className="text-slate-400">+ {shown.length - 12} more</p>}
              </div>
            )}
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
            <input className={`${field} !min-h-[44px] pointer-fine:!h-9 pointer-fine:!min-h-0 !pl-8`} placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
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