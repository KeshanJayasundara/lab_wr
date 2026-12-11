"use client";

import React, { useState } from "react";
import { ClipboardList, Bug, UserCog } from "lucide-react";
import TestDataEntry from "@/components/manager/technician/TestDataEntry";
import MicrobeEntry from "@/components/manager/technician/MicrobeEntry";

const glass =
  "bg-white/40 backdrop-blur-2xl border border-white/60 shadow-[0_8px_32px_rgba(15,23,42,0.10)] ring-1 ring-inset ring-white/40";

const TABS = [
  { id: "testing", label: "Test Data Entry", icon: ClipboardList },
  { id: "microorganism", label: "Microorganism Entry", icon: Bug },
] as const;

type TabId = (typeof TABS)[number]["id"];

// Manager > Technician Portal: the technician's data-entry screens in one place.
// Both tabs stay mounted (just hidden) so numbers typed in one are not lost when switching to the other.
export default function ManagerTechnicianPortalPage() {
  const [tab, setTab] = useState<TabId>("testing");

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className={`${glass} p-4 sm:p-6 rounded-3xl space-y-4`}>
        <div>
          <h1 className="text-lg sm:text-2xl font-semibold tracking-tight text-slate-900 flex items-start sm:items-center gap-3 leading-tight">
            <span className="p-2 rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-600 text-white shadow-lg shadow-blue-500/30 ring-1 ring-inset ring-white/40 shrink-0">
              <UserCog size={22} />
            </span>
            <span className="mt-1 sm:mt-0">Technician Portal</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-2">
            Enter lab data on behalf of the technicians. Test results you add here are saved as already verified.
          </p>
        </div>

        <div role="tablist" className="flex flex-wrap gap-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-4 min-h-[44px] sm:min-h-[38px] rounded-full text-xs font-semibold cursor-pointer transition-all ${
                  on
                    ? "bg-gradient-to-r from-blue-500 to-blue-600 text-white shadow-md shadow-blue-500/30 ring-1 ring-inset ring-white/30"
                    : "bg-white/60 text-slate-700 border border-white/70 hover:bg-white/90"
                }`}
              >
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className={tab === "testing" ? "" : "hidden"}><TestDataEntry /></div>
      <div className={tab === "microorganism" ? "" : "hidden"}><MicrobeEntry /></div>
    </div>
  );
}