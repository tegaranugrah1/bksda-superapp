"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Building2,
  History,
  LayoutDashboard,
  PackageSearch,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";

const INVENTORY_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  {
    href: "/inventory",
    label: "Dashboard",
    icon: LayoutDashboard,
    minRole: "user",
    group: "Ringkasan",
  },
  {
    href: "/inventory/items",
    label: "Katalog Barang",
    icon: PackageSearch,
    minRole: "user",
    group: "Katalog & Lokasi",
  },
  {
    href: "/inventory/offices",
    label: "Jaringan Kantor",
    icon: Building2,
    minRole: "admin",
    group: "Katalog & Lokasi",
  },
  {
    href: "/inventory/stock-in",
    label: "Stok Masuk",
    icon: ArrowDownToLine,
    minRole: "admin",
    group: "Mutasi Stok",
  },
  {
    href: "/inventory/stock-out",
    label: "Distribusi Keluar",
    icon: ArrowUpFromLine,
    minRole: "admin",
    group: "Mutasi Stok",
  },
  {
    href: "/inventory/transactions",
    label: "Riwayat Mutasi",
    icon: History,
    minRole: "user",
    group: "Mutasi Stok",
  },
];

const GROUP_ORDER = ["Ringkasan", "Katalog & Lokasi", "Mutasi Stok"] as const;

function isInventoryItemActive(href: string, pathname: string): boolean {
  if (href === "/inventory") return pathname === "/inventory";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { canWrite } = useRole();

  useEffect(() => {
    if (typeof document === "undefined") return;
    const active = INVENTORY_SIDEBAR_ITEMS.find((item) => isInventoryItemActive(item.href, pathname));
    document.title =
      active && active.label !== "Dashboard"
        ? `${active.label} - Persediaan`
        : "Persediaan - Inventaris & Stok";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="inventory"
      requiredModule="inventory"
      moduleLabel="Persediaan"
      moduleSubtitle="Inventaris & Stok"
      moduleIcon={PackageSearch}
      moduleHomeHref="/inventory"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi modul Persediaan"
      toggleAriaLabel="Toggle Menu Persediaan"
      sidebarItems={INVENTORY_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isInventoryItemActive}
      isItemVisible={(item) => (item.minRole === "admin" ? canWrite : true)}
    >
      {children}
    </OperationalModuleShell>
  );
}
