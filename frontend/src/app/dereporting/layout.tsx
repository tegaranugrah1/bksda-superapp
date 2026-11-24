"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  FileText,
  FolderOpen,
  Gem,
  Globe,
  Handshake,
  LayoutDashboard,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";

const DEREPORTING_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  {
    href: "/dereporting",
    label: "Dashboard",
    icon: LayoutDashboard,
    minRole: "user",
    group: "Ringkasan",
  },
  {
    href: "/dereporting/internal",
    label: "Laporan Internal",
    icon: FileText,
    minRole: "user",
    group: "Laporan & Formulir",
  },
  {
    href: "/dereporting/eksternal",
    label: "Laporan Publik",
    icon: Globe,
    minRole: "user",
    group: "Laporan & Formulir",
  },
  {
    href: "/dereporting/forms",
    label: "Form Builder",
    icon: ClipboardList,
    minRole: "user",
    group: "Laporan & Formulir",
  },
  {
    href: "/dereporting/operator",
    label: "Operator",
    icon: Users,
    minRole: "admin",
    group: "Laporan & Formulir",
  },
  {
    href: "/dereporting/bernilai",
    label: "Data Bernilai",
    icon: Gem,
    minRole: "user",
    group: "Kategori Laporan",
  },
  {
    href: "/dereporting/kerjasama",
    label: "Kerjasama",
    icon: Handshake,
    minRole: "user",
    group: "Kategori Laporan",
  },
  {
    href: "/dereporting/pemegang-izin",
    label: "Pemegang Izin",
    icon: ShieldCheck,
    minRole: "user",
    group: "Kategori Laporan",
  },
  {
    href: "/dereporting/lain",
    label: "Lainnya",
    icon: FolderOpen,
    minRole: "user",
    group: "Kategori Laporan",
  },
];

const GROUP_ORDER = [
  "Ringkasan",
  "Laporan & Formulir",
  "Kategori Laporan",
] as const;

function isDeReportingItemActive(href: string, pathname: string): boolean {
  if (href === "/dereporting") return pathname === "/dereporting";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function DeReportingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { canWrite } = useRole();

  useEffect(() => {
    if (typeof document === "undefined") return;
    const active = DEREPORTING_SIDEBAR_ITEMS.find((item) =>
      isDeReportingItemActive(item.href, pathname)
    );
    document.title =
      active && active.label !== "Dashboard"
        ? `${active.label} - DeReporting`
        : "DeReporting - Pelaporan & Data";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="dereporting"
      requiredModule="dereporting"
      moduleLabel="DeReporting"
      moduleSubtitle="Pelaporan & Data"
      moduleIcon={BarChart3}
      moduleHomeHref="/dereporting"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi modul DeReporting"
      toggleAriaLabel="Toggle Menu DeReporting"
      sidebarItems={DEREPORTING_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isDeReportingItemActive}
      isItemVisible={(item) => (item.minRole === "admin" ? canWrite : true)}
    >
      {children}
    </OperationalModuleShell>
  );
}
