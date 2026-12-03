"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, X } from "lucide-react";
import { daysUntil, formatDateOnly } from "@/lib/inventory";

// Expiry date section for chemicals. Bottles print the expiry in different ways: a full date, only a month and
// a year, or only a year. For the last two the chemical is good until the END of that month / year, so the last
// day of it is stored. The parent only ever sees one value: "YYYY-MM-DD" (or "" when nothing is chosen).

type Mode = "date" | "month" | "year";
type State = { mode: Mode; date: string; month: string; my: string; yy: string };

const MODES: { id: Mode; label: string; example: string }[] = [
  { id: "date", label: "Exact date", example: "15 Mar 2027" },
  { id: "month", label: "Month & year", example: "Mar 2027" },
  { id: "year", label: "Year only", example: "2027" },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const pad = (n: number) => String(n).padStart(2, "0");

// Last day of a month: Date.UTC(y, m, 0) with a 1-based month m
const endOfMonth = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

// "In 12 days" / "in about 4 months" / "in about 2 years"
const timeLeft = (value: string) => {
  const d = daysUntil(value);
  if (d <= 0) return d === 0 ? "today" : "already passed";
  if (d <= 60) return `in ${d} ${d === 1 ? "day" : "days"}`;
  if (d < 730) return `in about ${Math.round(d / 30.4)} months`;
  return `in about ${Math.round(d / 365)} years`;
};

export default function ExpiryInput({
  value,
  onChange,
  className,
}: {
  value: string; // resolved "YYYY-MM-DD" or ""
  onChange: (resolved: string) => void;
  className: string; // the page's input style
}) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth() + 1;
  const today = `${thisYear}-${pad(thisMonth)}-${pad(now.getDate())}`;

  const [s, setS] = useState<State>({ mode: "date", date: value, month: "", my: "", yy: "" });

  // The parent cleared the form (after saving): clear what is chosen here too
  useEffect(() => {
    if (value === "") setS((cur) => ({ ...cur, date: "", month: "", my: "", yy: "" }));
  }, [value]);

  const resolve = (x: State) => {
    if (x.mode === "date") return x.date;
    if (x.mode === "month") {
      if (!x.month || !x.my) return "";
      const y = Number(x.my);
      const m = Number(x.month);
      return y < thisYear || (y === thisYear && m < thisMonth) ? "" : endOfMonth(y, m);
    }
    return x.yy ? `${x.yy}-12-31` : "";
  };

  const set = (patch: Partial<State>) => {
    const next = { ...s, ...patch };
    setS(next);
    onChange(resolve(next));
  };

  const clear = () => {
    setS({ ...s, date: "", month: "", my: "", yy: "" });
    onChange("");
  };

  const years = Array.from({ length: 31 }, (_, i) => thisYear + i);
  const chipYears = years.slice(0, 8);
  const monthPassed = s.mode === "month" && !!s.month && !!s.my && !value;
  const monthIncomplete = s.mode === "month" && (!!s.month !== !!s.my);

  return (
    <div className="rounded-2xl border border-white/70 bg-white/40 p-3.5 space-y-3">
      {/* Title */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <CalendarDays size={14} className="text-blue-600" /> Expiry date
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">How is the expiry written on the bottle or label?</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
          Optional
        </span>
      </div>

      {/* Three ways to enter it */}
      <div className="grid grid-cols-3 gap-1.5">
        {MODES.map((m) => {
          const on = s.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                if (m.id === s.mode) return;
                const next = { ...s, mode: m.id, date: "", month: "", my: "", yy: "" };
                setS(next);
                onChange("");
              }}
              className={`rounded-xl px-2 py-2 text-center border transition-all cursor-pointer ${
                on ? "bg-blue-600 border-blue-600 text-white shadow-md" : "bg-white/70 border-white text-slate-700 hover:bg-white"
              }`}
            >
              <span className="block text-[11px] font-bold leading-tight">{m.label}</span>
              <span className={`block text-[10px] mt-0.5 ${on ? "text-blue-100" : "text-slate-400"}`}>{m.example}</span>
            </button>
          );
        })}
      </div>

      {/* The input for the chosen way */}
      {s.mode === "date" && (
        <input type="date" min={today} value={s.date} onChange={(e) => set({ date: e.target.value })} className={className} aria-label="Expiry date" />
      )}

      {s.mode === "month" && (
        <div className="grid grid-cols-2 gap-2">
          <select value={s.month} onChange={(e) => set({ month: e.target.value })} className={className} aria-label="Expiry month">
            <option value="">Month</option>
            {MONTHS.map((name, i) => (
              <option key={name} value={String(i + 1)} disabled={s.my === String(thisYear) && i + 1 < thisMonth}>
                {name}
              </option>
            ))}
          </select>
          <select value={s.my} onChange={(e) => set({ my: e.target.value })} className={className} aria-label="Expiry year">
            <option value="">Year</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>
      )}

      {s.mode === "year" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {chipYears.map((y) => {
              const on = s.yy === String(y);
              return (
                <button
                  key={y}
                  type="button"
                  onClick={() => set({ yy: on ? "" : String(y) })}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    on ? "bg-blue-600 border-blue-600 text-white shadow-md" : "bg-white/70 border-white text-slate-700 hover:bg-white"
                  }`}
                >
                  {y}
                </button>
              );
            })}
          </div>
          <select
            value={s.yy && Number(s.yy) > chipYears[chipYears.length - 1] ? s.yy : ""}
            onChange={(e) => set({ yy: e.target.value })}
            className={className}
            aria-label="Later expiry year"
          >
            <option value="">Later year...</option>
            {years.slice(8).map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* What will be saved */}
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-900">
              Expires on {formatDateOnly(value)} <span className="font-semibold text-emerald-700">· {timeLeft(value)}</span>
            </p>
            {s.mode !== "date" && (
              <p className="text-[11px] text-emerald-700 mt-0.5">
                Counted as the last day of the {s.mode === "month" ? "month" : "year"}, so the chemical is good until then.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={clear}
            className="shrink-0 p-1.5 rounded-lg text-emerald-800 hover:bg-emerald-500/15 cursor-pointer"
            title="Remove the expiry date"
          >
            <X size={15} />
          </button>
        </div>
      ) : monthPassed ? (
        <p className="text-[11px] font-semibold text-red-600">That month has already passed. Pick this month or a later one.</p>
      ) : monthIncomplete ? (
        <p className="text-[11px] font-semibold text-amber-700">Choose both the month and the year.</p>
      ) : (
        <p className="text-[11px] text-slate-500">No expiry date chosen. You can leave this empty.</p>
      )}
    </div>
  );
}