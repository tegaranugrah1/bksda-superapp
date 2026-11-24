"use client";

import {
  ChevronDown,
  LayoutGrid,
  Users,
  Box,
  Archive,
  FileText,
  Settings,
  Mail,
  Banknote,
  Send,
  HardDrive,
} from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";

// Module definitions aligned with DESIGN.md Soft Forest Workspace accent palette
const moduleDefinitions = [
  {
    name: "Portal Utama",
    slug: "portal",
    icon: LayoutGrid,
    href: "/portal",
    color: "bg-[#DCE9DF] text-[#183E2C] dark:bg-[#182D22] dark:text-[#86EFAC]",
    solidColor: "bg-[#214F38] text-white dark:bg-[#86EFAC] dark:text-[#0F1A14]",
  },
  {
    name: "Kepegawaian",
    slug: "kepegawaian",
    icon: Users,
    href: "/kepegawaian",
    color: "bg-[#E8EEF7] text-[#263D59] dark:bg-[#182536] dark:text-[#93B8E8]",
    solidColor: "bg-[#3D6599] text-white dark:bg-[#84ADE3] dark:text-[#0F1411]",
  },
  {
    name: "BMN & Aset",
    slug: "bmn",
    icon: Box,
    href: "/bmn",
    color: "bg-[#E5EEE7] text-[#1F4A37] dark:bg-[#132B21] dark:text-[#80CCA9]",
    solidColor: "bg-[#36745B] text-white dark:bg-[#6EC29C] dark:text-[#0F1411]",
  },
  {
    name: "Keuangan",
    slug: "keuangan",
    icon: Banknote,
    href: "/keuangan",
    color: "bg-[#F3ECDF] text-[#5A401E] dark:bg-[#2B2114] dark:text-[#DFBA84]",
    solidColor: "bg-[#926B35] text-white dark:bg-[#D6AD72] dark:text-[#0F1411]",
  },
  {
    name: "Surat Tugas",
    slug: "surat-tugas",
    icon: Send,
    href: "/surat-tugas",
    color: "bg-[#E8EEF7] text-[#263D59] dark:bg-[#182536] dark:text-[#93B8E8]",
    solidColor: "bg-[#3D6599] text-white dark:bg-[#84ADE3] dark:text-[#0F1411]",
  },
  {
    name: "Persuratan",
    slug: "surat",
    icon: Mail,
    href: "/surat",
    color: "bg-[#E4EEF0] text-[#1E464D] dark:bg-[#13282C] dark:text-[#7FC4CD]",
    solidColor: "bg-[#326F78] text-white dark:bg-[#6EB8C2] dark:text-[#0F1411]",
  },
  {
    name: "D-Reporting",
    slug: "dereporting",
    icon: FileText,
    href: "/dereporting",
    color: "bg-[#EEE9F4] text-[#45365C] dark:bg-[#221B2E] dark:text-[#C1B0DE]",
    solidColor: "bg-[#725E91] text-white dark:bg-[#B4A1D4] dark:text-[#0F1411]",
  },
  {
    name: "Inventory",
    slug: "inventory",
    icon: Archive,
    href: "/inventory",
    color: "bg-[#EFECE3] text-[#4A3F2B] dark:bg-[#262218] dark:text-[#CFC0A0]",
    solidColor: "bg-[#776747] text-white dark:bg-[#C2B28F] dark:text-[#0F1411]",
  },
  {
    name: "CMS Panel",
    slug: "cms",
    icon: Settings,
    href: "/cms",
    color: "bg-[#E8EDF2] text-[#313F4C] dark:bg-[#1A232B] dark:text-[#A9C0D4]",
    solidColor: "bg-[#536779] text-white dark:bg-[#99B2C9] dark:text-[#0F1411]",
  },
  {
    name: "BKSDA Drive",
    slug: "drive",
    icon: HardDrive,
    href: "/drive",
    color: "bg-[#E7EFF2] text-[#304B56] dark:bg-[#16252B] dark:text-[#9ECADB]",
    solidColor: "bg-[#527A89] text-white dark:bg-[#8EC0D2] dark:text-[#0F1411]",
  },
];

// Get module by pathname
function getActiveModule(pathname: string) {
  const cleanPath = pathname.replace(/\/$/, "");
  const segment = cleanPath.split("/")[1] || "portal";
  const foundModule = moduleDefinitions.find((m) => m.slug === segment);
  return foundModule || moduleDefinitions[0];
}

export function ModuleSwitcher({ collapsed = false }: { collapsed?: boolean } = {}) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const { user } = useAuth();
  const activeModule = getActiveModule(pathname);

  // Filter modules based on user access
  const visibleModules = moduleDefinitions.filter((mod) => {
    if (mod.slug === "portal") return true;
    if (user?.role === "super_admin") return true;
    return user?.access_modules?.includes(mod.slug);
  });

  useEffect(() => {
    const close = () => setIsOpen(false);

    window.addEventListener("pageshow", close);
    window.addEventListener("popstate", close);

    return () => {
      window.removeEventListener("pageshow", close);
      window.removeEventListener("popstate", close);
    };
  }, []);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label={`Modul Aktif: ${activeModule.name}`}
        aria-expanded={isOpen}
        title={collapsed ? `Modul Aktif: ${activeModule.name}` : undefined}
        className={
          collapsed
            ? "mx-auto flex items-center justify-center min-h-11 min-w-11 p-1.5 rounded-[var(--radius-md)] bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--ds-border-control)] transition-colors group cursor-pointer"
            : "w-full min-h-11 flex items-center gap-2.5 px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--ds-border-control)] transition-colors group cursor-pointer"
        }
      >
        <div
          className={`w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center font-semibold shrink-0 ${activeModule.solidColor || activeModule.color}`}
        >
          <activeModule.icon aria-hidden="true" className="w-4 h-4" />
        </div>
        {!collapsed && (
          <>
            <div className="text-left flex-1 min-w-0">
              <p className="text-[11px] font-medium text-[var(--ds-fg-muted)] leading-none mb-1">
                Modul Aktif
              </p>
              <p className="text-[13px] font-semibold text-[var(--ds-fg)] leading-none truncate">
                {activeModule.name}
              </p>
            </div>
            <ChevronDown
              aria-hidden="true"
              className={`w-4 h-4 text-[var(--ds-fg-muted)] transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
            />
          </>
        )}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute top-full left-0 mt-2 w-full min-w-[240px] max-h-[calc(100dvh-160px)] overflow-y-auto overscroll-contain bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-[var(--radius-xl)] shadow-md p-2 z-50 animate-in fade-in zoom-in-95 duration-150 space-y-1">
            {visibleModules.map((mod) => {
              const isCurrent = activeModule.slug === mod.slug;
              return (
                <Link
                  key={mod.slug}
                  href={mod.href}
                  onClick={() => setIsOpen(false)}
                  className={`flex items-center gap-3 p-2 min-h-11 rounded-[var(--radius-md)] hover:bg-[var(--ds-surface-muted)] transition-colors group ${
                    isCurrent
                      ? "bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)]"
                      : "border border-transparent"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-[var(--radius-md)] ${mod.color} flex items-center justify-center shrink-0`}
                  >
                    <mod.icon aria-hidden="true" className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-xs font-semibold truncate ${isCurrent ? "text-[var(--ds-fg)]" : "text-[var(--ds-fg-secondary)]"}`}>
                      {mod.name}
                    </p>
                    <p className="text-[11px] text-[var(--ds-fg-muted)] truncate">
                      {isCurrent ? "Sedang aktif" : "Buka modul"}
                    </p>
                  </div>
                  {isCurrent && (
                    <div className="w-2 h-2 rounded-full bg-[var(--ds-accent-solid)] shrink-0" />
                  )}
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
