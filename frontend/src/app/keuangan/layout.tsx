"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import {
  Banknote,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  PlusCircle,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";

const KEUANGAN_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  {
    href: "/keuangan",
    label: "Dashboard",
    icon: LayoutDashboard,
    minRole: "user",
    group: "Ringkasan",
  },
  {
    href: "/keuangan/visum",
    label: "Visum SPD",
    icon: FileSpreadsheet,
    minRole: "user",
    group: "Penatausahaan Keuangan",
  },
  {
    href: "/keuangan/spj",
    label: "SPJ",
    icon: FileText,
    minRole: "user",
    group: "Penatausahaan Keuangan",
  },
  {
    href: "/keuangan/spj/create",
    label: "Buat SPJ",
    icon: PlusCircle,
    minRole: "admin",
    group: "Penatausahaan Keuangan",
  },
];

const GROUP_ORDER = ["Ringkasan", "Penatausahaan Keuangan"] as const;

function isKeuanganItemActive(href: string, pathname: string): boolean {
  if (href === "/keuangan") return pathname === "/keuangan";
  if (href === "/keuangan/spj") {
    return (
      pathname === "/keuangan/spj" ||
      (pathname.startsWith("/keuangan/spj/") && !pathname.startsWith("/keuangan/spj/create"))
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function KeuanganLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { canWrite } = useRole();

  useEffect(() => {
    if (typeof document === "undefined") return;
    const active = KEUANGAN_SIDEBAR_ITEMS.find((item) => isKeuanganItemActive(item.href, pathname));
    document.title =
      active && active.label !== "Dashboard"
        ? `${active.label} - Keuangan`
        : "Keuangan - SPJ & Pembayaran";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="keuangan"
      requiredModule="keuangan"
      moduleLabel="Keuangan"
      moduleSubtitle="SPJ & Pembayaran"
      moduleIcon={Banknote}
      moduleHomeHref="/keuangan"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi modul Keuangan"
      toggleAriaLabel="Toggle Menu Keuangan"
      sidebarItems={KEUANGAN_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isKeuanganItemActive}
      isItemVisible={(item) => (item.minRole === "admin" ? canWrite : true)}
    >
      {children}
    </OperationalModuleShell>
  );
}
