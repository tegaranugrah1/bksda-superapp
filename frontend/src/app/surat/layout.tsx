"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import {
  Mail,
  Inbox,
  Send,
  Plus,
  FileText,
  Settings2,
  Layers,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";
import "../surat-tugas/surat-tugas.css";
import "../kepegawaian/kepegawaian.css";

type SuratSidebarGroup =
  | "Ringkasan"
  | "Penatausahaan Surat"
  | "Tata Naskah & Laporan"
  | "Pengaturan & Konfigurasi";

const SURAT_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  // 1. Ringkasan
  { href: "/surat", label: "Dashboard", icon: Mail, minRole: "user", group: "Ringkasan" },

  // 2. Penatausahaan Surat
  { href: "/surat/masuk", label: "Agenda Surat Masuk", icon: Inbox, minRole: "admin", group: "Penatausahaan Surat" },
  { href: "/surat/masuk/create", label: "Input Surat Masuk & Disposisi", icon: Plus, minRole: "admin", group: "Penatausahaan Surat" },
  { href: "/surat/keluar", label: "Agenda Surat Keluar", icon: Send, minRole: "user", group: "Penatausahaan Surat" },
  { href: "/surat/keluar/create", label: "Input Surat Keluar", icon: Plus, minRole: "user", group: "Penatausahaan Surat" },

  // 3. Tata Naskah & Laporan
  { href: "/surat/keluar/dinas", label: "Tata Naskah Dinas", icon: FileText, minRole: "user", group: "Tata Naskah & Laporan" },
  { href: "/surat/laporan", label: "Rekapitulasi & Laporan", icon: Layers, minRole: "admin", group: "Tata Naskah & Laporan" },

  // 4. Pengaturan & Konfigurasi
  {
    href: "/surat/settings",
    label: "Pengaturan Template",
    icon: Settings2,
    minRole: "super_admin",
    permission: "surat.manage",
    group: "Pengaturan & Konfigurasi",
  },
];

const GROUP_ORDER: SuratSidebarGroup[] = [
  "Ringkasan",
  "Penatausahaan Surat",
  "Tata Naskah & Laporan",
  "Pengaturan & Konfigurasi",
];

function isSuratItemActive(href: string, pathname: string): boolean {
  if (href === "/surat") return pathname === "/surat";
  if (href === "/surat/masuk") {
    return (
      pathname === "/surat/masuk" ||
      (pathname.startsWith("/surat/masuk/") && !pathname.startsWith("/surat/masuk/create"))
    );
  }
  if (href === "/surat/keluar") {
    return (
      pathname === "/surat/keluar" ||
      (pathname.startsWith("/surat/keluar/") &&
        !pathname.startsWith("/surat/keluar/create") &&
        !pathname.startsWith("/surat/keluar/dinas"))
    );
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export default function SuratLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { hasPermission, canWrite, isSuperAdmin } = useRole("surat");

  const isRouteForbidden =
    (pathname.startsWith("/surat/settings") && !isSuperAdmin && !hasPermission("surat.manage")) ||
    (!canWrite && (pathname.startsWith("/surat/masuk") || pathname.startsWith("/surat/laporan")));

  useEffect(() => {
    if (typeof document === "undefined") return;
    const active = SURAT_SIDEBAR_ITEMS.find((item) => isSuratItemActive(item.href, pathname));
    document.title =
      active && active.label !== "Dashboard"
        ? `${active.label} - Persuratan`
        : "Persuratan - Penatausahaan Surat";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="persuratan"
      requiredModule="surat"
      roleScope="surat"
      moduleLabel="Persuratan"
      moduleSubtitle="Surat & Disposisi"
      moduleIcon={Mail}
      moduleHomeHref="/surat"
      shellClassName="psr-shell"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi modul Persuratan"
      toggleAriaLabel="Toggle Menu Persuratan"
      sidebarItems={SURAT_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isSuratItemActive}
      isItemVisible={(item) => {
        if (item.minRole === "user" || !item.minRole) return true;
        if (item.minRole === "admin") return canWrite;
        if (item.minRole === "super_admin") {
          return isSuperAdmin || (item.permission ? hasPermission(item.permission) : false);
        }
        return false;
      }}
      isRouteForbidden={isRouteForbidden}
    >
      {children}
    </OperationalModuleShell>
  );
}
