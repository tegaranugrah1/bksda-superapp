"use client";

import { useState, useEffect, useRef, useId } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  Users,
  UserPlus,
  Inbox,
  Menu,
  Calendar,
  LayoutDashboard,
  Settings,
  Archive,
  UtensilsCrossed,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/hooks/useAuth";
import { useRole } from "@/hooks/useRole";
import { Badge } from "@/components/ui/badge";
import { LogoutButton } from "@/components/logout-button";
import { ModuleSwitcher } from "@/components/module-switcher";
import { RouteGuard } from "@/components/RouteGuard";
import "./kepegawaian.css";

type SidebarItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  minRole: "user" | "admin" | "super_admin";
  group: "Ringkasan" | "Manajemen SDM" | "Layanan & Persuratan" | "Konfigurasi";
};

const SIDEBAR_ITEMS: SidebarItem[] = [
  { href: "/kepegawaian", label: "Dashboard", icon: LayoutDashboard, minRole: "user", group: "Ringkasan" },
  { href: "/kepegawaian/employees", label: "Daftar Pegawai", icon: Users, minRole: "user", group: "Manajemen SDM" },
  { href: "/kepegawaian/employees/create", label: "Tambah Pegawai", icon: UserPlus, minRole: "admin", group: "Manajemen SDM" },
  { href: "/kepegawaian/surat-tugas/inbox", label: "Inbox Surat Tugas", icon: Inbox, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/cuti", label: "Inbox Surat Cuti", icon: Calendar, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/uang-makan", label: "Hitung Uang Makan", icon: UtensilsCrossed, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/surat-masuk", label: "Arsip Surat Masuk", icon: Archive, minRole: "admin", group: "Layanan & Persuratan" },
  { href: "/kepegawaian/settings", label: "Setting", icon: Settings, minRole: "super_admin", group: "Konfigurasi" },
];

const GROUP_ORDER: SidebarItem["group"][] = [
  "Ringkasan",
  "Manajemen SDM",
  "Layanan & Persuratan",
  "Konfigurasi",
];

export default function KepegawaianLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const reducedMotion = useReducedMotion();
  const indicatorId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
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
  useEffect(() => {
    if (!isOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [isOpen]);
  const { user } = useAuth();
  const { role, canWrite, isSuperAdmin } = useRole("kepegawaian");

  const isRouteForbidden =
    (pathname.startsWith("/kepegawaian/settings") && !isSuperAdmin) ||
    (!canWrite &&
      (pathname.startsWith("/kepegawaian/employees/create") ||
        pathname.startsWith("/kepegawaian/surat-tugas") ||
        pathname.startsWith("/kepegawaian/cuti") ||
        pathname.startsWith("/kepegawaian/uang-makan") ||
        pathname.startsWith("/kepegawaian/surat-masuk")));

  useEffect(() => {
    if (user && isRouteForbidden) {
      router.replace("/kepegawaian");
    }
  }, [user, isRouteForbidden, router]);

  const visibleItems = SIDEBAR_ITEMS.filter((item) => {
    if (item.minRole === "user") return true;
    if (item.minRole === "admin") return canWrite;
    if (item.minRole === "super_admin") return isSuperAdmin;
    return false;
  });

  const isItemActive = (href: string) => {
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
  };

  return (
    <RouteGuard requiredModule="kepegawaian">
      <div data-module="kepegawaian" className="kpg-shell flex h-screen bg-[var(--ds-canvas)] text-[var(--ds-fg)] relative overflow-hidden">
        {/* Layar Gelap (Backdrop) saat laci ditarik di layar HP */}
        {isOpen && (
          <div
            onClick={() => setIsOpen(false)}
            className="md:hidden fixed inset-0 z-30 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
          />
        )}

        <aside
          id="kepegawaian-sidebar"
          data-open={isOpen}
          className={`fixed inset-y-0 left-0 z-40 flex flex-col bg-[var(--ds-surface)] border-r border-slate-200/70 dark:border-zinc-800 transform md:relative md:translate-x-0 ${
            isOpen ? "translate-x-0 w-72" : "-translate-x-full"
          } ${collapsed ? "md:w-20" : "md:w-64 xl:w-72"}`}
        >
          {/* Header */}
          <div className={`border-b border-slate-200/70 dark:border-zinc-800 ${collapsed ? "p-3" : "p-4"}`}>
            <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between"} gap-2`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[var(--ds-accent-on-solid)] shadow-xs">
                  <Users className="w-5 h-5" />
                </div>
                {!collapsed && (
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[var(--ds-fg)] leading-tight truncate">
                      Kepegawaian
                    </p>
                    <p className="text-xs font-bold text-[var(--ds-accent-fg)] uppercase tracking-normal mt-1">
                      SDM &amp; Administrasi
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
                    aria-expanded={!collapsed}
                    aria-controls="kepegawaian-sidebar"
                    title="Ciutkan Sidebar"
                    className="hidden md:flex items-center justify-center min-h-11 min-w-11 p-2 rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] transition-colors cursor-pointer"
                  >
                    <PanelLeftClose aria-hidden="true" className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {collapsed ? (
              <div className="mt-2 hidden md:flex flex-col items-center gap-2">
                <ThemeToggle />
                <button
                  type="button"
                  onClick={() => setCollapsed(false)}
                  aria-label="Perluas Sidebar"
                  aria-expanded={!collapsed}
                  aria-controls="kepegawaian-sidebar"
                  title="Perluas Sidebar"
                  className="flex items-center justify-center min-h-11 min-w-11 p-2 rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] transition-colors cursor-pointer"
                >
                  <PanelLeftOpen aria-hidden="true" className="w-4 h-4" />
                </button>
                <ModuleSwitcher collapsed />
              </div>
            ) : (
              <div className="mt-4">
                <ModuleSwitcher />
              </div>
            )}
          </div>

          {/* Navigation Grouped */}
          <nav className="flex-1 overflow-y-auto p-3 space-y-4 custom-scrollbar">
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
                        onClick={() => setIsOpen(false)}
                        title={collapsed ? item.label : undefined}
                        aria-label={item.label}
                        aria-current={isActive ? "page" : undefined}
                        className={`group relative flex items-center ${
                          collapsed ? "justify-center px-2 py-2" : "gap-3 px-3 py-2"
                        } rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer select-none ${
                          isActive
                            ? "text-[var(--ds-accent-fg)] font-bold"
                            : "text-[var(--ds-fg-secondary)] hover:bg-[var(--ds-surface-muted)] hover:text-[var(--ds-fg)]"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId={`${indicatorId}-sidebar`}
                            className="absolute inset-0 bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] rounded-lg shadow-xs"
                            transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 450, damping: 35 }}
                          />
                        )}
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors relative z-10 ${
                            isActive
                              ? "text-[var(--ds-accent-fg)]"
                              : "text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-fg-secondary)]"
                          }`}
                        />
                        {!collapsed && (
                          <span className="truncate relative z-10 flex-1">{item.label}</span>
                        )}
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

          {/* Footer */}
          <div className="p-4 border-t border-slate-200/70 dark:border-zinc-800 bg-[var(--ds-surface-muted)]">
            <div className={`flex items-center ${collapsed ? "justify-center mb-2" : "gap-3 mb-3"}`}>
              <div
                className="w-9 h-9 shrink-0 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[var(--ds-accent-on-solid)] font-bold text-xs shadow-xs"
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
            <LogoutButton collapsed={collapsed} />
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          <header className="md:hidden flex items-center justify-between px-4 py-3 bg-[var(--ds-surface)] border-b border-slate-200/70 dark:border-zinc-800 z-20 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[var(--ds-accent-solid)] flex items-center justify-center text-[var(--ds-accent-on-solid)] shadow-xs">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-sm text-[var(--ds-fg)] leading-none">Kepegawaian</span>
                <span className="text-xs block font-bold text-[var(--ds-accent-fg)] uppercase tracking-wider">
                  SDM &amp; Administrasi
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <button
                ref={menuButton}
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                aria-label="Toggle Menu Kepegawaian"
                aria-expanded={isOpen}
                aria-controls="kepegawaian-sidebar"
                className="min-h-11 min-w-11 flex items-center justify-center p-2 rounded-lg bg-[var(--ds-surface-muted)] hover:bg-[var(--ds-accent-soft)] text-[var(--ds-fg-secondary)] transition-colors cursor-pointer"
              >
                <Menu aria-hidden="true" className="w-5 h-5" />
              </button>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[var(--ds-canvas)] [scrollbar-gutter:stable]">
            <motion.div
              key={pathname}
              initial={{ opacity: reducedMotion ? 1 : 0, y: reducedMotion ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
              className="w-full min-w-0 max-w-full min-h-full overflow-x-hidden"
            >
              {isRouteForbidden ? null : children}
            </motion.div>
          </main>
        </div>
      </div>
    </RouteGuard>
  );
}
