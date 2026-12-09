"use client";

import React from "react";
import type { MonthPreview, PreviewChars, PreviewTank } from "@/lib/microbeReport";

type CharKey = keyof PreviewChars;
const DECIMALS: Record<CharKey, number> = { sv30: 0, mlss: 0, mlvss: 0, svi: 1, fm: 2, sl: 2, flow: 0, bod5: 0 };
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const num = (v: number | null | undefined, d: number) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(d));
const dayLabel = (iso: string) =>
  new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const th = "px-2.5 py-2 text-[11px] font-bold text-slate-700 border border-white/70 bg-white/60 text-center whitespace-nowrap";
const thGroup = "px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 border border-white/70 bg-sky-100/60 text-center whitespace-nowrap";
const td = "px-2.5 py-1.5 text-xs text-slate-700 border border-white/60 text-center whitespace-nowrap tabular-nums";
const stickyDate = "sticky left-0 z-[1] bg-white/90 font-semibold text-slate-900 text-left";

/** neighbouring columns of the same category -> one header cell ("Protozoa", "Metozoa" ...) */
function groupColumns(cols: MonthPreview["columns"]) {
  const out: { category: string; span: number }[] = [];
  for (const c of cols) {
    const last = out[out.length - 1];
    if (last && last.category === c.category) last.span++;
    else out.push({ category: c.category, span: 1 });
  }
  return out;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-white/70 bg-white/50 backdrop-blur-xl px-3.5 py-2.5 min-w-[130px]">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-base font-semibold text-slate-900 leading-tight mt-0.5">{value}</p>
      {hint && <p className="text-[10px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

/** a few numbers a person can read at a glance, before the big table */
function TankSummary({ tank, m }: { tank: PreviewTank; m: MonthPreview }) {
  const sampleDays = tank.days.filter((d) => d.counts).length;
  const a = tank.average;
  let dominant = "–", share = "";
  if (a && a.total) {
    let best = -1;
    a.counts.forEach((c, i) => { if (c !== null && (best < 0 || c > (a.counts[best] ?? -1))) best = i; });
    if (best >= 0 && (a.counts[best] ?? 0) > 0) {
      dominant = m.columns[best].label;
      share = a.pct[best] !== null ? `${num(a.pct[best], 0)}% of the count` : "";
    }
  }
  return (
    <div className="flex flex-wrap gap-2.5">
      <Stat label="Sample days" value={String(sampleDays)} hint={`of ${tank.days.length} days in the sheet`} />
      <Stat label="Average total count" value={num(a?.total, 0)} />
      <Stat label="Most common organism" value={dominant} hint={share} />
      {m.shownChars.some((c) => c.key === "svi") && <Stat label="Average SVI" value={num(a?.chars.svi, 1)} />}
      {m.shownChars.some((c) => c.key === "fm") && <Stat label="Average F/M" value={num(a?.chars.fm, 2)} />}
    </div>
  );
}

function RecordTable({ tank, m }: { tank: PreviewTank; m: MonthPreview }) {
  const groups = groupColumns(m.columns);
  const nChars = m.shownChars.length;
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/60 bg-white/30 backdrop-blur-xl">
      <table className="border-collapse min-w-full">
        <thead>
          <tr>
            <th rowSpan={2} className={`${th} sticky left-0 z-[2]`}>Date</th>
            {groups.map((g, i) => <th key={i} colSpan={g.span} className={thGroup}>{g.category}</th>)}
            <th rowSpan={2} className={th}>Total</th>
            {nChars > 0 && <th colSpan={nChars} className={thGroup}>Other characteristics</th>}
          </tr>
          <tr>
            {m.columns.map((c) => <th key={c.id} className={th}>{c.label}</th>)}
            {m.shownChars.map((c) => <th key={c.key} className={th}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {tank.days.map((d) => (
            <tr key={d.date} className={d.counts ? "hover:bg-white/55" : "opacity-60"}>
              <td className={`${td} ${stickyDate}`}>{dayLabel(d.date)}</td>
              {m.columns.map((c, k) => (
                <td key={c.id} className={td}>
                  {d.counts ? (
                    <>
                      <span className="font-semibold text-slate-900">{d.counts[k]}</span>
                      {m.showPercent && <span className="block text-[10px] text-slate-500 italic">{d.pct![k] !== null ? `${num(d.pct![k], 0)}%` : "–"}</span>}
                    </>
                  ) : "–"}
                </td>
              ))}
              <td className={`${td} font-bold text-slate-900`}>{d.counts ? d.total : "–"}</td>
              {m.shownChars.map((c) => <td key={c.key} className={td}>{num(d.chars[c.key], DECIMALS[c.key])}</td>)}
            </tr>
          ))}
          {m.showAverage && tank.average && (
            <tr className="bg-amber-50/80 font-semibold">
              <td className={`${td} sticky left-0 z-[1] bg-amber-50 text-left text-slate-900`}>Average</td>
              {m.columns.map((c, k) => (
                <td key={c.id} className={td}>
                  {num(tank.average!.counts[k], 1)}
                  {m.showPercent && <span className="block text-[10px] text-slate-500 italic font-normal">{tank.average!.pct[k] !== null ? `${num(tank.average!.pct[k], 0)}%` : "–"}</span>}
                </td>
              ))}
              <td className={td}>{num(tank.average.total, 1)}</td>
              {m.shownChars.map((c) => <td key={c.key} className={td}>{num(tank.average!.chars[c.key], Math.max(1, DECIMALS[c.key]))}</td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function MicrobeReportPreview({ months }: { months: MonthPreview[] }) {
  return (
    <div className="space-y-6">
      {months.map((m) => (
        <section key={m.sheet} className="space-y-3">
          <h3 className="text-sm sm:text-base font-semibold text-slate-900">{MONTH_NAMES[m.month - 1]} {m.year}</h3>
          {m.tanks.map((t, i) => (
            <div key={i} className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-700">{t.title}</h4>
              <TankSummary tank={t} m={m} />
              <RecordTable tank={t} m={m} />
            </div>
          ))}
        </section>
      ))}
      <p className="text-[11px] text-slate-500">
        Each cell shows the count
        {months[0]?.showPercent ? ", with its share of the day's total below it" : ""}. A dash (–) means nothing was recorded.
      </p>
    </div>
  );
}