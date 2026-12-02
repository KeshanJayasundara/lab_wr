"use client";

import React from "react";

type Props = {
  value: string; // "a:b" (or "" / partial like "1:")
  onChange: (value: string) => void;
  className?: string; // style applied to each of the two number boxes
  required?: boolean;
};

const split = (v: string): [string, string] => {
  const i = (v || "").indexOf(":");
  return i === -1 ? [v || "", ""] : [v.slice(0, i), v.slice(i + 1)];
};

/**
 * Ratio entry: two number boxes with a fixed ":" between them, so the user only types the numbers
 * (e.g. 1 and 2) and the value is reported as "1:2". Empty boxes report "".
 */
export function RatioInput({ value, onChange, className, required }: Props) {
  const [a, b] = split(value);
  const emit = (na: string, nb: string) => onChange(na === "" && nb === "" ? "" : `${na}:${nb}`);

  return (
    <div className="flex items-center gap-2 w-full">
      <input
        type="number"
        inputMode="decimal"
        step="any"
        min="0"
        placeholder="1"
        value={a}
        required={required}
        onChange={(e) => emit(e.target.value, b)}
        className={className}
        aria-label="Ratio first value"
      />
      <span className="text-base font-bold text-slate-600 select-none">:</span>
      <input
        type="number"
        inputMode="decimal"
        step="any"
        min="0"
        placeholder="2"
        value={b}
        required={required}
        onChange={(e) => emit(a, e.target.value)}
        className={className}
        aria-label="Ratio second value"
      />
    </div>
  );
}