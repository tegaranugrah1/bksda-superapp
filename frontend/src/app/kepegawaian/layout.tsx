"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  Users,
  UserPlus,
  Inbox,
  Calendar,
  LayoutDashboard,
  Settings,
  Archive,
  UtensilsCrossed,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";
import "./kepegawaian.css";

const SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  { href: "/kepegawaian", label: "Dashboard", icon: LayoutDashboard, minRole: "user", group: "Ringkasan" },
  { href: "/kepegawaian/employees", label: "Daftar Pegawai", icon: Users, minRole: "user", group: "Manajemen SDM" },
  { href: "/kepegawaian/employees/create", label: "Tambah Pegawai", icon: UserPlus, minRole: "admin", group: "Manajemen SDM" },
  { href: "/kepegawaian/surat-tugas/inbox", label: "Inbox Surat Tugas", icon: Inbox, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/cuti", label: "Inbox Surat Cuti", icon: Calendar, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/uang-makan", label: "Hitung Uang Makan", icon: UtensilsCrossed, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/surat-masuk", label: "Arsip Surat Masuk", icon: Archive, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/settings", label: "Setting", icon: Settings, minRole: "super_admin", group: "Konfigurasi" },
];

const GROUP_ORDER = [
  "Ringkasan",
  "Manajemen SDM",
  "Layanan & Persuratan",
  "Konfigurasi",
] as const;

function isKepegawaianItemActive(href: string, pathname: string): boolean {
  if (href === "/kepegawaian") return pathname === "/kepegawaian";
  if (href === "/kepegawaian/surat-tugas/inbox") {
    return (
      pathname === "/kepegawaian/surat-tugas/inbox" ||
      pathname === "/kepegawaian/surat-tugas/create" ||
      pathname.startsWith("/kepegawaian/surat-tugas/builder")
    );
  }
  if (href === "/kepegawaian/employees") {
    return (
      pathname === "/kepegawaian/employees" ||
      (pathname.startsWith("/kepegawaian/employees/") &&
        !pathname.startsWith("/kepegawaian/employees/create"))
    );
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export default function KepegawaianLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { canWrite, isSuperAdmin } = useRole("kepegawaian");

  useEffect(() => {
    const cleanPath = pathname.replace(/\/$/, "");
    let pageTitle = "Dashboard Kepegawaian";
    if (cleanPath === "/kepegawaian/employees/create") pageTitle = "Tambah Pegawai";
    else if (cleanPath.startsWith("/kepegawaian/employees/")) pageTitle = "Detail Pegawai";
    else if (cleanPath === "/kepegawaian/employees") pageTitle = "Daftar Pegawai";
    else if (cleanPath === "/kepegawaian/surat-tugas/inbox") pageTitle = "Inbox Surat Tugas";
    else if (cleanPath.startsWith("/kepegawaian/surat-tugas")) pageTitle = "Surat Tugas";
    else if (cleanPath === "/kepegawaian/cuti") pageTitle = "Inbox Surat Cuti";
    else if (cleanPath === "/kepegawaian/uang-makan") pageTitle = "Hitung Uang Makan";
    else if (cleanPath === "/kepegawaian/surat-masuk") pageTitle = "Arsip Surat Masuk";
    else if (cleanPath.startsWith("/kepegawaian/settings")) pageTitle = "Setting Kepegawaian";
    document.title = `${pageTitle} | BKSDA KALTIM`;
  }, [pathname]);

  const isRouteForbidden =
    (pathname.startsWith("/kepegawaian/settings") && !isSuperAdmin) ||
    (!canWrite &&
      (pathname.startsWith("/kepegawaian/employees/create") ||
        pathname.startsWith("/kepegawaian/surat-tugas") ||
        pathname.startsWith("/kepegawaian/cuti") ||
        pathname.startsWith("/kepegawaian/uang-makan") ||
        pathname.startsWith("/kepegawaian/surat-masuk")));

  return (
    <OperationalModuleShell
      moduleKey="kepegawaian"
      moduleLabel="Kepegawaian"
      moduleSubtitle="SDM & Administrasi"
      moduleIcon={Users}
      moduleHomeHref="/kepegawaian"
      shellClassName="kpg-shell"
      sidebarId="kepegawaian-sidebar"
      sidebarAriaLabel="Navigasi Kepegawaian"
      toggleAriaLabel="Toggle Menu Kepegawaian"
      sidebarItems={SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isKepegawaianItemActive}
      isRouteForbidden={isRouteForbidden}
    >
      {children}
    </OperationalModuleShell>
  );
}
