import Link from "next/link";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";
import TrackReport from "@/components/public/TrackReport";

export const metadata = {
  title: "Track Your Report | NWSDB Water Reclamation - Kurunegala",
  description: "Check the live status of your private-sample laboratory report with your reference number.",
};

// Stand-alone public page: /track  (no login needed)
export default function TrackPage() {
  return (
    <div className="relative isolate min-h-screen flex flex-col items-center bg-gradient-to-br from-sky-100 via-indigo-100 to-fuchsia-100 px-4 py-8 sm:py-14">
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute -top-24 -left-16 h-96 w-96 rounded-full bg-blue-400/40 blur-3xl" />
        <div className="absolute top-1/3 -right-24 h-[28rem] w-[28rem] rounded-full bg-fuchsia-400/30 blur-3xl" />
        <div className="absolute -bottom-28 left-1/3 h-96 w-96 rounded-full bg-cyan-300/40 blur-3xl" />
      </div>

      <div className="w-full max-w-2xl">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700 mb-6 transition">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <div className="flex items-center gap-3 mb-6">
          <div className="bg-white/80 rounded-xl p-1 shadow-sm ring-1 ring-inset ring-white/70">
            <Image src="/logo.png" alt="NWSDB Logo" width={44} height={44} unoptimized className="object-contain" priority />
          </div>
          <div>
            <p className="text-xl font-extrabold text-slate-900 leading-none">NWSDB</p>
            <p className="text-sm font-semibold text-slate-600 mt-1">Water Reclamation • Kurunegala</p>
          </div>
        </div>
        <TrackReport embedded />
      </div>
    </div>
  );
}