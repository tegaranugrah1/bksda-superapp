"use client";

import { useId, useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Handshake,
  Wrench,
  Trash2,
  FileText,
  Building2,
  FileUp,
  Gavel,
  Settings,
  Layers,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";
import "./assets/assets.css";
import "./bmn-ui.css";

type BmnSidebarGroup =
  | "Ringkasan"
  | "Inventaris & Transaksi"
  | "Penghapusan & Lelang"
  | "Dokumen & Pengaturan";

const BMN_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  { href: "/bmn", label: "Dashboard", icon: LayoutDashboard, permission: "bmn.view", group: "Ringkasan" },
  { href: "/bmn/assets", label: "Data Aset", icon: Package, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/loans", label: "Peminjaman", icon: Handshake, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/maintenances", label: "Pemeliharaan", icon: Wrench, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/import-review", label: "Import Review", icon: FileUp, permission: "bmn.import.review", group: "Inventaris & Transaksi" },
  { href: "/bmn/auction-candidates", label: "Kandidat Rusak Berat", icon: Gavel, permission: "bmn.auction.view", group: "Penghapusan & Lelang" },
  { href: "/bmn/auction-batches", label: "Paket Lelang BMN", icon: Layers, permission: "bmn.auction.view", group: "Penghapusan & Lelang" },
  { href: "/bmn/disposal", label: "Aset Dihapus", icon: Trash2, permission: "bmn.asset.dispose", group: "Penghapusan & Lelang" },
  { href: "/bmn/reports", label: "Dokumen & Laporan", icon: FileText, permission: "bmn.document.history.view", group: "Dokumen & Pengaturan" },
  { href: "/bmn/settings", label: "Pengaturan Master", icon: Settings, permission: "bmn.manage", group: "Dokumen & Pengaturan" },
];

const GROUP_ORDER: BmnSidebarGroup[] = [
  "Ringkasan",
  "Inventaris & Transaksi",
  "Penghapusan & Lelang",
  "Dokumen & Pengaturan",
];

function isBmnItemActive(href: string, pathname: string): boolean {
  if (href === "/bmn") return pathname === "/bmn";
  if (href === "/bmn/assets") {
    return pathname === "/bmn/assets" || pathname.startsWith("/bmn/assets/");
  }
  if (href === "/bmn/auction-batches") {
    return pathname.startsWith("/bmn/auction-batches");
  }
  return pathname === href || pathname.startsWith(href + "/");
}

export default function BmnLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { hasPermission, canWrite, isSuperAdmin } = useRole("bmn");

  const isRouteForbidden =
    (pathname.startsWith("/bmn/settings") && !isSuperAdmin && !hasPermission("bmn.manage")) ||
    (!canWrite &&
      ((pathname.startsWith("/bmn/import-review") && !hasPermission("bmn.import.review")) ||
        ((pathname.startsWith("/bmn/auction-candidates") || pathname.startsWith("/bmn/auction-batches")) &&
          !hasPermission("bmn.auction.view")) ||
        (pathname.startsWith("/bmn/disposal") && !hasPermission("bmn.asset.dispose")) ||
        (pathname.startsWith("/bmn/reports") && !hasPermission("bmn.document.history.view"))));

  useEffect(() => {
    if (typeof document === "undefined") return;
    const subTitle =
      pathname.startsWith("/bmn/loans/create")
        ? "Ajukan Peminjaman"
        : pathname.startsWith("/bmn/assets/") && pathname !== "/bmn/assets"
          ? "Detail Aset"
          : pathname.startsWith("/bmn/import-review/") && pathname !== "/bmn/import-review"
            ? "Detail Import"
            : pathname.startsWith("/bmn/auction-batches/") && pathname !== "/bmn/auction-batches"
              ? "Detail Paket Lelang"
              : BMN_SIDEBAR_ITEMS.find((item) =>
                  item.href === "/bmn" ? pathname === "/bmn" : pathname === item.href || pathname.startsWith(item.href + "/")
                )?.label;
    document.title = subTitle && subTitle !== "Dashboard" ? `${subTitle} - BMN` : "BMN - Barang Milik Negara";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="bmn"
      moduleLabel="BMN"
      moduleSubtitle="Barang Milik Negara"
      moduleIcon={Building2}
      moduleHomeHref="/bmn"
      shellClassName="bmn-shell"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi BMN"
      toggleAriaLabel="Toggle Menu BMN"
      sidebarItems={BMN_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isBmnItemActive}
      isItemVisible={(item) => hasPermission(item.permission ?? "bmn.view")}
      isRouteForbidden={isRouteForbidden}
    >
      {children}
    </OperationalModuleShell>
  );
}
