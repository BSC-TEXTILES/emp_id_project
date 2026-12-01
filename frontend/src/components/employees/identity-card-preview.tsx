"use client";

import { useState, useEffect } from "react";
import {
  Barcode,
  Building2,
  Check,
  Cpu,
  Download,
  Headset,
  IdCard,
  Layers,
  LifeBuoy,
  Lightbulb,
  MapPin,
  Phone,
  Printer,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  User,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/brand/brand-logo";

export type CardEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string;
  department?: string;
  team?: string | null;
  section?: string | null;
  location: string;
  photoPath: string | null;
  mobile?: string;
  bloodGroup?: string | null;
  emergencyContactPhone?: string | null;
  permanentAddress?: string | null;
  storePhone?: string | null;
  storeAddress?: string | null;
  validity?: string | null;
};

const LANYARD_OPTIONS = [
  { id: "navy", name: "Lanyard 1", label: "Classic Navy", bg: "#082c4c", text: "#ffffff", accent: "#cc0404" },
  { id: "white", name: "Lanyard 2", label: "White Minimal", bg: "#f8fafc", text: "#082c4c", accent: "#cc0404" },
  { id: "black", name: "Lanyard 3", label: "Premium Black", bg: "#0f172a", text: "#ffffff", accent: "#ef4444" },
] as const;

const TAG_PRESETS = [
  { id: "common", label: "Common Tag", subtext: "For all IT staff", tag: "BSC TECH TEAM" },
  { id: "dev", label: "Developer", subtext: "Core Engineering", tag: "SOFTWARE DEVELOPER" },
  { id: "data", label: "Data Analyst", subtext: "Analytics & BI", tag: "DATA ANALYST" },
  { id: "support", label: "IT Support", subtext: "Infrastructure", tag: "IT SUPPORT" },
  { id: "crm", label: "CRM Manager", subtext: "Customer Systems", tag: "CRM MANAGER" },
  { id: "systems", label: "Systems & CRM", subtext: "Enterprise Apps", tag: "SYSTEMS & CRM" },
  { id: "manager", label: "Tech Manager", subtext: "Leadership", tag: "TECH MANAGER" },
] as const;

export function IdentityCardPreview({
  employee,
  qr,
  company,
}: {
  employee: CardEmployee;
  qr: string;
  company: string;
}) {
  const [selectedLanyard, setSelectedLanyard] = useState<string>("navy");
  const [selectedTag, setSelectedTag] = useState<string>(
    employee.department ? `BSC ${employee.department.toUpperCase()}` : "BSC TECH TEAM"
  );
  const [photoTime, setPhotoTime] = useState(Date.now());

  useEffect(() => {
    function onRealtime(e: Event) {
      const custom = e as CustomEvent<{ type: string; payload: { id?: number; timestamp?: number } }>;
      if (custom.detail?.type === "EMPLOYEE_PHOTO_UPDATED" && custom.detail?.payload?.id === employee.id) {
        setPhotoTime(custom.detail.payload.timestamp ?? Date.now());
      }
    }
    window.addEventListener("bsc:realtime", onRealtime);
    return () => window.removeEventListener("bsc:realtime", onRealtime);
  }, [employee.id]);

  const activeLanyard = LANYARD_OPTIONS.find((l) => l.id === selectedLanyard) ?? LANYARD_OPTIONS[0];

  return (
    <div className="space-y-10">
      {/* Top Banner & Quick Controls */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">BSC Textiles Identity Card Studio</h2>
            <p className="text-xs text-slate-500">
              Interactive preview matching official BSC Textiles ID specification (CR80 standard 54mm × 85.6mm).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/employees/${employee.id}/qr-card?download=1&side=both`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-600 transition"
            >
              <Download className="h-3.5 w-3.5" /> Complete ID Card (PDF)
            </a>
            <a
              href={`/api/employees/${employee.id}/qr-card?download=1&side=front`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <Download className="h-3.5 w-3.5" /> Front Side
            </a>
            <a
              href={`/api/employees/${employee.id}/qr-card?download=1&side=back`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <Download className="h-3.5 w-3.5" /> Back Side
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 mr-1">Lanyard Option:</span>
            {LANYARD_OPTIONS.map((lanyard) => (
              <button
                key={lanyard.id}
                type="button"
                onClick={() => setSelectedLanyard(lanyard.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  selectedLanyard === lanyard.id
                    ? "bg-brand-900 text-white shadow-sm ring-2 ring-brand-700"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {lanyard.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Preview: Front Side + Back Side + Lanyards Column */}
      <div className="flex flex-col items-center justify-center gap-10 xl:flex-row xl:items-start">
        {/* FRONT SIDE */}
        <div className="flex flex-col items-center">
          <div className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-slate-500">
            FRONT SIDE
          </div>
          <div
            id="id-card-front"
            style={{
              width: "54mm",
              height: "85.6mm",
              minWidth: "54mm",
              minHeight: "85.6mm",
            }}
            className="relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-xl print:border-none print:shadow-none"
          >
            {/* Top-left curved geometric accent (Navy & Red) */}
            <div className="pointer-events-none absolute left-0 top-0 h-20 w-24">
              <svg viewBox="0 0 100 100" className="h-full w-full" preserveAspectRatio="none">
                <path d="M 0 0 L 80 0 L 0 80 Z" fill="#082c4c" />
                <path d="M 0 52 L 52 0 L 62 0 L 0 62 Z" fill="#cc0404" />
              </svg>
            </div>

            {/* Bottom-right curved geometric accent (Navy & Red) */}
            <div className="pointer-events-none absolute bottom-0 right-0 h-16 w-20">
              <svg viewBox="0 0 100 100" className="h-full w-full" preserveAspectRatio="none">
                <path d="M 100 100 L 20 100 L 100 20 Z" fill="#082c4c" />
                <path d="M 100 48 L 48 100 L 38 100 L 100 38 Z" fill="#cc0404" />
              </svg>
            </div>

            {/* Top Header Content */}
            <div className="relative z-10 pt-3 text-center">
              {/* Official BSC logo */}
              <div className="flex flex-col items-center">
                <BrandLogo className="h-[13mm]" priority />
              </div>
            </div>

            {/* Employee Portrait Photo */}
            <div className="relative z-10 my-0.5">
              <div className="relative h-[26mm] w-[22.5mm] overflow-hidden rounded-xl border-2 border-[#082c4c] bg-slate-100 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/employees/${employee.id}/photo?t=${photoTime}`}
                  alt={employee.fullName}
                  className="h-full w-full object-cover object-top"
                />
              </div>
            </div>

            {/* Employee Name (Navy Pill) & Official Designation */}
            <div className="relative z-10 w-full px-3 text-center">
              <div className="mx-auto rounded-md bg-[#082c4c] px-2.5 py-1 shadow-xs">
                <h1 className="truncate text-[10.5px] font-bold tracking-tight text-white">
                  {employee.fullName}
                </h1>
              </div>
              <p className="mt-1 truncate text-[8px] font-bold text-slate-600">
                {employee.designation || "Staff Member"}
              </p>

              {/* Red Divider Accent */}
              <div className="mx-auto mt-1 h-[1.5px] w-14 bg-[#cc0404]" />
            </div>

            {/* Bottom Metadata: ID, Team, Section, Location (kept separate) */}
            <div className="relative z-10 w-full px-3 pb-2.5 text-[7.2px] text-slate-700">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <IdCard className="h-2.5 w-2.5 shrink-0 text-[#082c4c]" />
                  <span className="font-bold text-[#082c4c] w-11 shrink-0">ID</span>
                  <span className="font-bold text-[#082c4c]">: {employee.employeeCode}</span>
                </div>
                <div className="flex items-center gap-1.5 truncate">
                  <Users className="h-2.5 w-2.5 shrink-0 text-[#082c4c]" />
                  <span className="font-semibold text-[#082c4c] w-11 shrink-0">Team</span>
                  <span className="font-medium text-slate-800 truncate">: {employee.team || employee.department || "—"}</span>
                </div>
                <div className="flex items-center gap-1.5 truncate">
                  <Layers className="h-2.5 w-2.5 shrink-0 text-[#082c4c]" />
                  <span className="font-semibold text-[#082c4c] w-11 shrink-0">Section</span>
                  <span className="font-medium text-slate-800 truncate">: {employee.section || "—"}</span>
                </div>
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="h-2.5 w-2.5 shrink-0 text-[#082c4c]" />
                  <span className="font-semibold text-[#082c4c] w-11 shrink-0">Location</span>
                  <span className="font-medium text-slate-800 truncate">: {employee.location || "Davanagere"}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BACK SIDE */}
        <div className="flex flex-col items-center">
          <div className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-slate-500">
            BACK SIDE
          </div>
          <div
            id="id-card-back"
            style={{
              width: "54mm",
              height: "85.6mm",
              minWidth: "54mm",
              minHeight: "85.6mm",
            }}
            className="relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-xl print:border-none print:shadow-none"
          >
            {/* Top-left curved geometric accent (Navy & Red) */}
            <div className="pointer-events-none absolute left-0 top-0 h-16 w-20">
              <svg viewBox="0 0 100 100" className="h-full w-full" preserveAspectRatio="none">
                <path d="M 0 0 L 80 0 L 0 80 Z" fill="#082c4c" />
                <path d="M 0 52 L 52 0 L 62 0 L 0 62 Z" fill="#cc0404" />
              </svg>
            </div>

            {/* Top Logo Content */}
            <div className="relative z-10 pt-2.5 text-center w-full">
              <div className="flex flex-col items-center">
                <BrandLogo className="h-[10mm]" priority />
              </div>
            </div>

            {/* Phone & Address ABOVE QR code (no horizontal red line) */}
            <div className="relative z-10 w-full space-y-0.5 text-center px-3">
              <p className="text-[6.5px] font-bold text-[#082c4c]">
                Employee Phone: {employee.mobile || "-"}
              </p>
              <p className="text-[5.8px] leading-tight text-[#082c4c] line-clamp-2">
                Employee Address: {employee.permanentAddress || "-"}
              </p>
              {employee.emergencyContactPhone ? (
                <p className="text-[5.8px] font-bold text-[#cc0404]">
                  Emergency: {employee.emergencyContactPhone}
                </p>
              ) : null}
            </div>

            {/* QR Code + BSC Store Locations */}
            <div className="relative z-10 flex flex-col items-center gap-1">
              <div className="rounded-md border border-slate-200 bg-white p-1 shadow-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qr}
                  alt={`Verification QR for ${employee.employeeCode}`}
                  className="h-[13mm] w-[13mm] object-contain"
                />
              </div>
              <div className="text-center">
                <p className="text-[6.5px] font-black text-[#082c4c]">BSC</p>
                <p className="text-[5.2px] font-semibold text-slate-600 flex items-center justify-center gap-0.5">
                  <MapPin className="h-2 w-2 text-[#082c4c]" /> Davanagere | Shivamogga | Belagavi
                </p>
              </div>
            </div>

            {/* Bottom Navy Blue Banner with Red Diagonal Corner Accent */}
            <div className="relative z-10 w-full bg-[#082c4c] px-2 py-2 text-center text-white">
              <div className="pointer-events-none absolute -top-2 right-0 h-3 w-5">
                <svg viewBox="0 0 100 100" className="h-full w-full" preserveAspectRatio="none">
                  <path d="M 100 100 L 0 100 L 100 0 Z" fill="#cc0404" />
                </svg>
              </div>
              <p className="text-[6px] font-bold leading-tight">
                BSC The Complete Family Store
              </p>
              <p className="text-[5.5px] font-semibold text-slate-200">
                Since 1938
              </p>
            </div>
          </div>
        </div>

        {/* LANYARD DESIGNS COLUMN */}
        <div className="no-print flex flex-col items-center">
          <div className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-slate-500">
            LANYARD DESIGNS
          </div>
          <div className="flex gap-4">
            {LANYARD_OPTIONS.map((lanyard) => (
              <div
                key={lanyard.id}
                onClick={() => setSelectedLanyard(lanyard.id)}
                className={`group cursor-pointer flex flex-col items-center rounded-2xl border p-3 transition ${
                  selectedLanyard === lanyard.id
                    ? "border-brand-600 bg-brand-50/50 shadow-md ring-2 ring-brand-500"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
                }`}
              >
                {/* Lanyard Strap Graphic */}
                <div
                  style={{
                    backgroundColor: lanyard.bg,
                    color: lanyard.text,
                  }}
                  className="relative flex h-52 w-10 flex-col items-center justify-between rounded-t-full border border-slate-300 shadow-inner overflow-hidden py-3"
                >
                  {/* Top Red Accent Stripe */}
                  <div className="h-1.5 w-full bg-[#cc0404]" />

                  {/* Logo Mini */}
                  <BrandLogo className="h-auto w-8" />

                  {/* Vertical Text */}
                  <div
                    style={{ writingMode: "vertical-rl" }}
                    className="rotate-180 text-[8px] font-extrabold tracking-widest select-none uppercase opacity-90"
                  >
                    BSC TECH TEAM
                  </div>

                  {/* Bottom Red Accent Stripe */}
                  <div className="h-1.5 w-full bg-[#cc0404]" />
                </div>

                {/* Metal Clip Graphic */}
                <div className="-mt-1 flex flex-col items-center">
                  <div className="h-3 w-4 rounded-b-md border border-slate-400 bg-gradient-to-b from-slate-200 to-slate-400 shadow-sm" />
                  <div className="h-4 w-2.5 rounded-b-full border border-slate-400 bg-gradient-to-b from-slate-300 to-slate-500 shadow-sm" />
                </div>

                {/* Lanyard Label */}
                <div className="mt-3 text-center">
                  <div className="text-[10px] font-bold text-slate-900">{lanyard.name}</div>
                  <div className="text-[9px] text-slate-500">{lanyard.label}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* DEPARTMENT TAG OPTIONS (Under Name) */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-slate-900">DEPARTMENT TAG OPTIONS (Under Name)</h3>
          <p className="text-xs text-slate-500">
            Click any department badge to dynamically apply it directly beneath the employee&apos;s name on the identity card.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {TAG_PRESETS.map((preset) => {
            const isSelected = selectedTag === preset.tag;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSelectedTag(preset.tag)}
                className={`relative flex flex-col items-center justify-between rounded-xl border p-3 text-center transition ${
                  isSelected
                    ? "border-brand-700 bg-brand-50/70 shadow ring-2 ring-brand-700"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-white"
                }`}
              >
                {/* Mini BSC Logo Badge */}
                <BrandLogo className="h-6" />

                {/* Tag Pill Preview */}
                <div className="my-2 rounded bg-[#082c4c] px-2 py-0.5 text-[7px] font-bold uppercase tracking-wider text-white">
                  {preset.tag}
                </div>

                {/* Label & Description */}
                <div>
                  <div className="text-[9px] font-semibold text-slate-800">{preset.label}</div>
                  <div className="text-[7.5px] text-slate-500">{preset.subtext}</div>
                </div>

                {isSelected ? (
                  <div className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand-700 text-white">
                    <Check className="h-2.5 w-2.5" />
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
