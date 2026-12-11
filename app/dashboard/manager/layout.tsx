"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { 
  LayoutDashboard, 
  CheckSquare, 
  FileSpreadsheet, 
  ShieldAlert, 
  FlaskConical, 
  BarChart3, 
  Layers, 
  TestTube2, 
  FolderTree, 
  LogOut, 
  Sliders,
  Upload,
  Droplets,
  HardHat,
  Package,
  Microscope,
  Gauge,
  UserCog,
  X, 
  Menu 
} from "lucide-react";
import ProfileModal, { ManagerProfile } from "@/components/manager/ProfileModal";
import NotificationBell from "@/components/manager/NotificationBell";

export default function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();

  const [profileOpen, setProfileOpen] = useState(false);
  // Logged-in user's real name + email (from the database)
  const [profile, setProfile] = useState<ManagerProfile | null>(null);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    let inFlight = false;
    let failures = 0;
    let cancelled = false;

    const loadProfile = async () => {
      // Skip when tab is hidden or the previous request is still running
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const res = await fetch("/api/manager/profile", { cache: "no-store", credentials: "same-origin" });
        const json = await res.json();
        if (cancelled) return;
        // Account deleted / deactivated by the admin (or session gone) -> sign out automatically
        if (res.status === 401 || res.status === 403) {
          window.location.replace(`/login?reason=${json?.code || "session"}`);
          return;
        }
        if (res.ok && json.success) {
          failures = 0;
          setProfile((prev) =>
            prev && prev.name === json.data.name && prev.email === json.data.email
              ? prev
              : { name: json.data.name, email: json.data.email }
          );
          setProfileError("");
        } else {
          failures++;
          // Transient server/DB error: only show it after 2 failures in a row
          if (failures >= 2) setProfileError(json?.error || `Error ${res.status}`);
        }
      } catch {
        // Network blip / dev server compiling: stay quiet, retry on the next tick
        failures++;
        if (failures >= 2 && !cancelled) setProfileError("Could not load profile");
      } finally {
        inFlight = false;
      }
    };

    loadProfile();
    // Account check every 60 seconds (was 5s) + when the tab regains focus
    const timer = setInterval(loadProfile, 60000);
    window.addEventListener("focus", loadProfile);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", loadProfile);
    };
  }, []);

  const initials = profile
    ? profile.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join("") || "MG"
    : "";

  // Updated Lab Manager Navigation Items including Parameter Dosages
  const navItems = [
    { name: "Dashboard", href: "/dashboard/manager", icon: LayoutDashboard },
    { name: "Test Verification Queue", href: "/dashboard/manager/verify", icon: CheckSquare },
    { name: "Technician Portal", href: "/dashboard/manager/technician", icon: UserCog },
    { name: "Reports & Exports", href: "/dashboard/manager/reports", icon: FileSpreadsheet },
    { name: "Manage Report Formats", href: "/dashboard/manager/report-formats", icon: Layers },
    { name: "Import Past Data", href: "/dashboard/manager/import", icon: Upload },
    { name: "Analytics & Trends", href: "/dashboard/manager/analytics", icon: BarChart3 },
    { name: "Test Categories & Units", href: "/dashboard/manager/categories", icon: FolderTree },
    { name: "Parameter Management", href: "/dashboard/manager/mappings", icon: TestTube2 },
    { name: "Parameter Assign & Add Ranges", href: "/dashboard/manager/ranges", icon: Sliders },
    { name: "Parameter Dosages", href: "/dashboard/manager/parameter-dosages", icon: FlaskConical },
    { name: "Microorganism", href: "/dashboard/manager/microorganism", icon: Microscope },
    { name: "Private Samples", href: "/dashboard/manager/private-samples", icon: Droplets },
    { name: "Plant Operator", href: "/dashboard/manager/plant-operator", icon: HardHat },
    { name: "Inventory Management", href: "/dashboard/manager/inventory", icon: Package },
    { name: "Calibration Schedule", href: "/dashboard/manager/calibration", icon: Gauge },
    { name: "Breakage Monitoring", href: "/dashboard/manager/breakages", icon: ShieldAlert },
  ];

  return (
    // Colourful backdrop for the glass to blur
    <div className="fixed inset-0 isolate flex overflow-clip bg-gradient-to-br from-sky-100 via-indigo-100 to-fuchsia-100">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-clip">
        <div className="absolute -top-24 -left-16 h-96 w-96 rounded-full bg-blue-400/40 blur-3xl" />
        <div className="absolute top-1/3 -right-24 h-[28rem] w-[28rem] rounded-full bg-fuchsia-400/30 blur-3xl" />
        <div className="absolute -bottom-28 left-1/3 h-96 w-96 rounded-full bg-cyan-300/40 blur-3xl" />
      </div>

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm z-40 lg:hidden animate-in fade-in duration-200"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Floating glass sidebar */}
      <aside
        className={`
          fixed inset-y-3 left-3 z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-3xl flex flex-col overflow-hidden flex-shrink-0
          bg-white/40 backdrop-blur-2xl border border-white/60 ring-1 ring-inset ring-white/40
          shadow-[0_8px_32px_rgba(15,23,42,0.12)]
          transition-transform duration-300 ease-in-out
          lg:static lg:m-3 lg:translate-x-0
          ${sidebarOpen ? "translate-x-0" : "-translate-x-[110%]" }
        `}
      >
        <div className="h-16 flex items-center justify-between px-5 border-b border-white/50 flex-shrink-0">
          <div className="flex items-center gap-3 group">
            <div className="w-9 h-9 bg-white/80 rounded-xl p-1 flex items-center justify-center shadow-sm ring-1 ring-inset ring-white/70 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
              <Image
                src="/logo.png"
                alt="NWSDB Logo"
                width={32}
                height={32}
                quality={100}
                unoptimized
                className="object-contain"
              />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 tracking-wide">NWSDB</h1>
              <p className="text-[10px] text-blue-600 font-medium">Manager Executive Portal</p>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-500 hover:text-slate-900 cursor-pointer transition-transform hover:rotate-90"
          >
            <X size={20} />
          </button>
        </div>

        <nav className="glass-scroll flex-1 min-h-0 overscroll-contain px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.href === "/dashboard/manager" ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? "bg-gradient-to-r from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-500/30 ring-1 ring-inset ring-white/30 font-semibold"
                    : "text-slate-700 hover:bg-white/60 hover:text-blue-700 hover:translate-x-1 hover:shadow-sm"
                }`}
              >
                <Icon
                  size={18}
                  className="transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6"
                />
                {item.name}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/50 flex-shrink-0">
          <Link
            href="/login"
            className="group flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-red-600 hover:bg-red-500/10 hover:text-red-700 hover:translate-x-1 transition-all duration-200"
          >
            <LogOut size={18} className="transition-transform duration-200 group-hover:-translate-x-0.5 group-hover:scale-110" />
            Sign Out
          </Link>
        </div>
      </aside>

      <div className="flex-1 flex flex-col h-full min-h-0 overflow-clip min-w-0">
        {/* Glass header */}
        <header className="h-16 mx-3 mt-3 lg:ml-0 rounded-2xl bg-white/40 backdrop-blur-2xl border border-white/60 ring-1 ring-inset ring-white/40 shadow-[0_8px_32px_rgba(15,23,42,0.08)] flex items-center justify-between gap-2 px-3 sm:px-6 relative z-30 flex-shrink-0">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden text-slate-600 hover:text-slate-900 p-1 rounded-lg hover:bg-white/60 cursor-pointer transition-all"
            >
              <Menu size={22} />
            </button>
            <h2 className="text-base sm:text-lg font-semibold text-slate-800 tracking-tight truncate">
              Kurunegala Water Treatment Plant - Executive Quality Control
            </h2>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 flex-shrink-0">
            <NotificationBell />

            {/* Profile pill: click to edit name / email / password */}
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              title="Edit profile"
              className="flex items-center gap-3 pl-2 sm:pl-3 border-l border-white/60 cursor-pointer rounded-xl py-1 pr-2 transition-all hover:bg-white/60"
            >
              <div className="w-9 h-9 bg-gradient-to-br from-sky-400 to-blue-600 text-white rounded-full flex items-center justify-center font-bold text-sm shadow-md shadow-blue-500/30 ring-1 ring-inset ring-white/40">
                {initials}
              </div>
              <div className="hidden sm:block text-left">
                {profile ? (
                  <>
                    <p className="text-xs font-bold text-slate-800">{profile.name}</p>
                    <p className="text-[10px] text-slate-600">{profile.email}</p>
                  </>
                ) : profileError ? (
                  <p className="text-xs font-semibold text-red-600">{profileError}</p>
                ) : (
                  <>
                    <div className="h-3 w-28 rounded bg-white/60 animate-pulse" />
                    <div className="mt-1.5 h-2.5 w-36 rounded bg-white/50 animate-pulse" />
                  </>
                )}
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 min-w-0 overscroll-contain overflow-y-auto p-3 sm:p-6 bg-transparent">
          {children}
        </main>
      </div>

      {/* Rendered outside <header> so the header's blur doesn't trap the fixed popup */}
      {profile && (
        <ProfileModal
          open={profileOpen}
          profile={profile}
          onClose={() => setProfileOpen(false)}
          onUpdated={setProfile}
        />
      )}
    </div>
  );
}