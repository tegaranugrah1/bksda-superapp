"use client";

import { useState, useId, useRef, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  LayoutDashboard,
  Package,
  Handshake,
  Wrench,
  Trash2,
  FileText,
  Building2,
  FileUp,
  Menu,
  Gavel,
  Settings,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { ModuleSwitcher } from "@/components/module-switcher";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/hooks/useAuth";
import { useRole } from "@/hooks/useRole";
import { Badge } from "@/components/ui/badge";
import { RouteGuard } from "@/components/RouteGuard";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import "./assets/assets.css";
import "./bmn-ui.css";

type BmnSidebarGroup =
  | "Ringkasan"
  | "Inventaris & Transaksi"
  | "Penghapusan & Lelang"
  | "Dokumen & Pengaturan";

type BmnSidebarItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: string;
  group: BmnSidebarGroup;
};

const BMN_SIDEBAR_ITEMS: BmnSidebarItem[] = [
  // 1. Ringkasan
  { href: "/bmn", label: "Dashboard", icon: LayoutDashboard, permission: "bmn.view", group: "Ringkasan" },

  // 2. Inventaris & Transaksi
  { href: "/bmn/assets", label: "Data Aset", icon: Package, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/loans", label: "Peminjaman", icon: Handshake, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/maintenances", label: "Pemeliharaan", icon: Wrench, permission: "bmn.view", group: "Inventaris & Transaksi" },
  { href: "/bmn/import-review", label: "Import Review", icon: FileUp, permission: "bmn.import.review", group: "Inventaris & Transaksi" },

  // 3. Penghapusan & Lelang
  { href: "/bmn/auction-candidates", label: "Kandidat Rusak Berat", icon: Gavel, permission: "bmn.auction.view", group: "Penghapusan & Lelang" },
  { href: "/bmn/auction-batches", label: "Paket Lelang BMN", icon: Layers, permission: "bmn.auction.view", group: "Penghapusan & Lelang" },
  { href: "/bmn/disposal", label: "Aset Dihapus", icon: Trash2, permission: "bmn.asset.dispose", group: "Penghapusan & Lelang" },

  // 4. Dokumen & Pengaturan
  { href: "/bmn/reports", label: "Dokumen & Laporan", icon: FileText, permission: "bmn.document.history.view", group: "Dokumen & Pengaturan" },
  { href: "/bmn/settings", label: "Pengaturan Master", icon: Settings, permission: "bmn.manage", group: "Dokumen & Pengaturan" },
];

const GROUP_ORDER: BmnSidebarGroup[] = [
  "Ringkasan",
  "Inventaris & Transaksi",
  "Penghapusan & Lelang",
  "Dokumen & Pengaturan",
];

export default function BmnLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const sidebarId = useId();
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const reduced = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { user } = useAuth();
  const { role, hasPermission, canWrite, isSuperAdmin } = useRole("bmn");

  const isRouteForbidden =
    (pathname.startsWith("/bmn/settings") && !isSuperAdmin && !hasPermission("bmn.manage")) ||
    (!canWrite &&
      (pathname.startsWith("/bmn/import-review") && !hasPermission("bmn.import.review") ||
        (pathname.startsWith("/bmn/auction-candidates") || pathname.startsWith("/bmn/auction-batches")) && !hasPermission("bmn.auction.view") ||
        pathname.startsWith("/bmn/disposal") && !hasPermission("bmn.asset.dispose") ||
        pathname.startsWith("/bmn/reports") && !hasPermission("bmn.document.history.view")));

  useEffect(() => {
    if (user && isRouteForbidden) {
      router.replace("/bmn");
    }
  }, [user, isRouteForbidden, router]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const subTitle =
      pathname.startsWith("/bmn/loans/create") ? "Ajukan Peminjaman" :
      pathname.startsWith("/bmn/assets/") && pathname !== "/bmn/assets" ? "Detail Aset" :
      pathname.startsWith("/bmn/import-review/") && pathname !== "/bmn/import-review" ? "Detail Import" :
      pathname.startsWith("/bmn/auction-batches/") && pathname !== "/bmn/auction-batches" ? "Detail Paket Lelang" :
      BMN_SIDEBAR_ITEMS.find((item) => item.href === "/bmn" ? pathname === "/bmn" : pathname === item.href || pathname.startsWith(item.href + "/"))?.label;
    document.title = subTitle && subTitle !== "Dashboard" ? `${subTitle} - BMN` : "BMN - Barang Milik Negara";
  }, [pathname]);

  useEffect(() => {
    if (!isOpen || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        menuTrigger.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const visibleItems = BMN_SIDEBAR_ITEMS.filter((item) => {
    return hasPermission(item.permission);
  });

  const isItemActive = (href: string) => {
    if (href === "/bmn") return pathname === "/bmn";
    if (href === "/bmn/assets") {
      return (
        pathname === "/bmn/assets" ||
        pathname.startsWith("/bmn/assets/")
      );
    }
    if (href === "/bmn/auction-batches") {
      return pathname.startsWith("/bmn/auction-batches");
    }
    return pathname === href || pathname.startsWith(href + "/");
  };

  return (
    <RouteGuard requiredModule="bmn">
      <MotionConfig reducedMotion="user">
      <div data-module="bmn" className="bmn-shell flex h-screen bg-[var(--ds-canvas)] text-[var(--ds-fg)] relative overflow-hidden">
        {/* Backdrop saat laci ditarik di layar HP */}
        {isOpen && (
          <div
            onClick={() => setIsOpen(false)}
            className="md:hidden fixed inset-0 z-30 bg-black/50 animate-in fade-in duration-150"
          />
        )}

        {/* Sidebar Navigasi Responsif */}
        <aside
          id={sidebarId}
          onKeyDown={(event) => { if (event.key === "Escape" && isOpen) { setIsOpen(false); menuTrigger.current?.focus(); } }}
          className={`fixed inset-y-0 left-0 z-40 flex flex-col bg-[var(--ds-surface)] border-r border-slate-200/70 dark:border-zinc-800 transform transition-[transform,width,visibility] duration-150 ease-out md:relative md:translate-x-0 ${
            isOpen ? "translate-x-0 w-72" : "-translate-x-full invisible md:visible"
          } ${collapsed ? "md:w-20" : "md:w-72"}`}
        >
          {/* Header Sidebar */}
          <div className={`border-b border-slate-200/70 dark:border-zinc-800 ${collapsed ? "p-3" : "p-4"}`}>
            <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between"} gap-2`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[color:var(--ds-accent-on-solid)] shadow-xs">
                  <Building2 className="w-5 h-5" />
                </div>
                {!collapsed && (
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[var(--ds-fg)] leading-tight">
                      BMN
                    </p>
                    <p className="text-xs font-semibold text-[var(--ds-accent-fg)] leading-tight mt-0.5">
                      Barang Milik Negara
                    </p>
                  </div>
                )}
              </div>

              {!collapsed && (
                <div className="flex items-center gap-1 shrink-0">
                  <ThemeToggle />
                  <button
                    type="button"
                    onClick={() => setCollapsed(true)}
                    aria-label="Ciutkan Sidebar"
                    title="Ciutkan Sidebar"
                    className="hidden md:flex min-h-11 min-w-11 items-center justify-center p-2 rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] transition-colors cursor-pointer"
                  >
                    <PanelLeftClose className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {collapsed ? (
              <div className="mt-2 hidden md:flex flex-col items-center gap-2">
                <ThemeToggle />
                <ModuleSwitcher collapsed />
                <button
                  type="button"
                  onClick={() => setCollapsed(false)}
                  aria-label="Perluas Sidebar"
                  title="Perluas Sidebar"
                  className="min-h-11 min-w-11 flex items-center justify-center p-2 rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] transition-colors cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="mt-4">
                <ModuleSwitcher />
              </div>
            )}
          </div>

          {/* Navigasi Terkelompok */}
          <nav className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-4 custom-scrollbar">
            {GROUP_ORDER.map((groupName) => {
              const groupItems = visibleItems.filter((i) => i.group === groupName);
              if (groupItems.length === 0) return null;

              return (
                <div key={groupName} className="space-y-1">
                  {!collapsed && (
                    <p className="px-3 pb-1 text-xs font-bold uppercase tracking-widest text-[var(--ds-fg-secondary)]">
                      {groupName}
                    </p>
                  )}
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = isItemActive(item.href);

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-label={item.label}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => setIsOpen(false)}
                        title={collapsed ? item.label : undefined}
                        className={`group relative flex items-center ${
                          collapsed ? "justify-center px-2 py-2" : "gap-3 px-3 py-2"
                        } rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                          isActive
                            ? "text-[var(--ds-accent-fg)] font-bold"
                            : "text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)]"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="activeBmnNavIndicator"
                            className="absolute inset-0 bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] rounded-lg shadow-xs"
                            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 450, damping: 35 }}
                          />
                        )}
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors relative z-10 ${
                            isActive
                              ? "text-[var(--ds-accent-fg)]"
                              : "text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-fg-secondary)]"
                          }`}
                        />
                        {!collapsed && <span className="truncate relative z-10 flex-1">{item.label}</span>}
                        {!collapsed && isActive && (
                          <span className="w-2 h-2 rounded-full bg-[var(--ds-accent-solid)] shrink-0 relative z-10" />
                        )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Footer User Profile */}
          <div className="p-4 border-t border-slate-200/70 dark:border-zinc-800 bg-[var(--ds-surface-muted)]">
            <div className={`flex items-center ${collapsed ? "justify-center mb-2" : "gap-3 mb-3"}`}>
              <div
                className="w-9 h-9 shrink-0 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[color:var(--ds-accent-on-solid)] font-bold text-xs shadow-xs"
                title={user?.name || user?.nama_lengkap || "User"}
              >
                {(user?.name || user?.nama_lengkap || "U").charAt(0)}
              </div>
              {!collapsed && (
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-[var(--ds-fg)] leading-tight truncate">
                    {user?.name || user?.nama_lengkap || "User"}
                  </p>
                  <div className="mt-1">
                    <Badge variant="secondary" className="text-xs px-2 py-0 font-bold uppercase">
                      {role || "Pegawai"}
                    </Badge>
                  </div>
                </div>
              )}
            </div>
            {<LogoutButton collapsed={collapsed} />}
          </div>
        </aside>

        {/* Area Utama Konten */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {/* Header Mobile Bersih (Pengganti FAB Melayang yang Menabrak Pagination) */}
          <header className="md:hidden flex items-center justify-between px-4 py-3 bg-[var(--ds-surface)] border-b border-slate-200/70 dark:border-zinc-800 z-20 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[var(--ds-accent-on-solid)] shadow-xs">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-sm text-[var(--ds-fg)] leading-none">BMN</span>
                <span className="text-xs block font-semibold text-[var(--ds-accent-fg)]">
                  Barang Milik Negara
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                ref={menuTrigger}
                aria-label="Toggle Menu BMN"
                aria-expanded={isOpen}
                aria-controls={sidebarId}
                className="min-h-11 min-w-11 flex items-center justify-center p-2 rounded-lg bg-[var(--ds-surface-muted)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] transition-colors cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </header>

          <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden bg-[var(--ds-canvas)]">
            <motion.div
              key={pathname}
              initial={false}
              animate={{ opacity: 1 }}
              transition={{ duration: reduced ? 0 : 0.12, ease: "easeOut" }}
              className="min-h-full w-full min-w-0 max-w-full overflow-x-hidden"
            >
              {isRouteForbidden ? null : children}
            </motion.div>
          </main>
        </div>
      </div>
      </MotionConfig>
    </RouteGuard>
  );
}
