"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import {
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  User as UserIcon,
  LayoutGrid,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/hooks/useAuth";
import { useRole } from "@/hooks/useRole";
import { LogoutButton } from "@/components/logout-button";
import { ModuleSwitcher } from "@/components/module-switcher";
import { RouteGuard } from "@/components/RouteGuard";
import { NotificationBell } from "@/app/portal/_components/NotificationBell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface OperationalSidebarItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  minRole?: "user" | "admin" | "super_admin";
  permission?: string;
  group: string;
}

interface OperationalModuleShellProps {
  moduleKey:
    | "kepegawaian"
    | "bmn"
    | "persuratan"
    | "keuangan"
    | "inventory"
    | "dereporting"
    | "cms"
    | "drive";
  requiredModule?: string | null;
  roleScope?: string;
  moduleLabel: string;
  moduleSubtitle: string;
  moduleIcon: React.ComponentType<{ className?: string }>;
  moduleHomeHref: string;
  shellClassName?: string;
  sidebarId: string;
  sidebarAriaLabel: string;
  toggleAriaLabel: string;
  sidebarItems: OperationalSidebarItem[];
  groupOrder: readonly string[];
  isItemActive: (href: string, pathname: string) => boolean;
  isItemVisible?: (item: OperationalSidebarItem) => boolean;
  customSidebarContent?:
    | React.ReactNode
    | ((ctx: { collapsed: boolean; closeMobile: () => void }) => React.ReactNode);
  isRouteForbidden?: boolean;
  children: React.ReactNode;
}

function getRoleDisplayLabel(role?: string | null, moduleLabel?: string): string {
  if (!role) return "Pegawai";
  if (role === "super_admin") return "Super Admin";
  if (role === "admin") return moduleLabel ? `Admin ${moduleLabel}` : "Admin";
  return role;
}

/**
 * Full-width edge-to-edge Operational Module Shell (Soft Forest Workspace).
 * Keeps ModuleSwitcher & Account Identity / Profil Saya in the full-width global header,
 * while anchoring the left sidebar with Module Identity at the top.
 */
export function OperationalModuleShell({
  moduleKey,
  requiredModule,
  roleScope,
  moduleLabel,
  moduleSubtitle,
  moduleIcon: ModuleIcon,
  moduleHomeHref,
  shellClassName = "kpg-shell",
  sidebarId,
  sidebarAriaLabel,
  toggleAriaLabel,
  sidebarItems,
  groupOrder,
  isItemActive,
  isItemVisible,
  customSidebarContent,
  isRouteForbidden = false,
  children,
}: OperationalModuleShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const reducedMotion = useReducedMotion();
  const menuButton = useRef<HTMLButtonElement>(null);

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
  const resolvedRoleScope = roleScope ?? (requiredModule === null ? moduleKey : requiredModule ?? moduleKey);
  const { role, canWrite, isSuperAdmin } = useRole(resolvedRoleScope);

  useEffect(() => {
    if (user && isRouteForbidden) {
      router.replace(moduleHomeHref);
    }
  }, [user, isRouteForbidden, router, moduleHomeHref]);

  const visibleItems = sidebarItems.filter((item) => {
    if (isItemVisible) return isItemVisible(item);
    const minRole = item.minRole ?? "user";
    if (minRole === "user") return true;
    if (minRole === "admin") return canWrite;
    if (minRole === "super_admin") return isSuperAdmin;
    return false;
  });

  const displayName = user?.name || user?.nama_lengkap || "Pegawai BKSDA";
  const displayRoleRaw = role || "Pegawai";
  const displayRole = getRoleDisplayLabel(role, moduleLabel);

  const openPortalTab = (tab: string) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("bksda_portal_nav_tab", tab);
    }
    setIsOpen(false);
    router.push("/portal");
  };

  return (
    <RouteGuard requiredModule={requiredModule === null ? undefined : requiredModule ?? moduleKey}>
      <MotionConfig reducedMotion="user">
        <div
          data-module={moduleKey}
          data-shell="operational"
          className={cn(
            shellClassName,
            "kpg-op-shell w-full bg-[var(--color-background)] text-[var(--ds-fg)] print:block print:min-h-0 print:bg-transparent"
          )}
        >
          {/* Full-width Sticky Global Header */}
          <header className="sticky top-0 z-50 w-full h-16 bg-[var(--ds-surface)] border-b border-[var(--ds-border-subtle)] overflow-x-clip print:hidden">
            <div className="w-full px-2.5 sm:px-6 h-full flex items-center justify-between gap-1.5 sm:gap-3">
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
                <button
                  ref={menuButton}
                  type="button"
                  onClick={() => setIsOpen((v) => !v)}
                  aria-label={toggleAriaLabel}
                  aria-expanded={isOpen}
                  aria-controls={sidebarId}
                  className="md:hidden min-h-11 min-w-11 flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] text-[var(--ds-fg-secondary)] shrink-0"
                >
                  {isOpen ? (
                    <X aria-hidden="true" className="w-5 h-5" />
                  ) : (
                    <Menu aria-hidden="true" className="w-5 h-5" />
                  )}
                </button>

                <Link
                  href={moduleHomeHref}
                  className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden text-left rounded-[var(--radius-md)]"
                >
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Image
                      src="/kemenhutlogo.png"
                      alt="Logo Kementerian Kehutanan"
                      width={34}
                      height={34}
                      className="w-7 h-7 sm:w-[34px] sm:h-[34px] object-contain shrink-0"
                    />
                    <Image
                      src="/logo_bksda.png"
                      alt="Logo BKSDA Kalimantan Timur"
                      width={28}
                      height={28}
                      className="hidden sm:block w-7 h-7 object-contain shrink-0"
                    />
                  </div>
                  <div className="min-w-0 flex-1 w-0">
                    <span className="text-[13px] sm:text-sm font-semibold text-[var(--ds-fg)] leading-tight block truncate">
                      BKSDA Kaltim
                    </span>
                    <span className="hidden min-[380px]:block text-xs text-[var(--ds-fg-muted)] leading-tight truncate">
                      Kementerian Kehutanan
                    </span>
                  </div>
                </Link>
              </div>

              <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
                <div className="hidden md:block md:w-[180px] lg:w-[215px] xl:w-[235px]">
                  <ModuleSwitcher />
                </div>

                <ThemeToggle className="min-h-11 min-w-11 rounded-[var(--radius-md)] border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] hover:border-[var(--module-primary)]/45 shadow-none" />

                <NotificationBell onSelectTab={(tab) => openPortalTab(tab)} />

                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label="Menu akun pengguna"
                    className="min-h-11 min-w-11 inline-flex items-center justify-center lg:justify-start gap-2 px-1 lg:pl-1.5 lg:pr-2 py-1 rounded-[var(--radius-md)] border border-transparent hover:border-[var(--ds-border-subtle)] hover:bg-[var(--color-sidebar)] transition-colors duration-150 cursor-pointer shrink-0"
                  >
                    <div className="w-8 h-8 rounded-full bg-[var(--module-primary)] flex items-center justify-center text-[var(--ds-accent-on-solid)] font-semibold text-xs shrink-0">
                      <span aria-hidden="true">{displayName.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="hidden lg:block text-left min-w-0">
                      <p className="text-[13px] font-semibold text-[var(--ds-fg)] leading-tight truncate max-w-36 xl:max-w-44">
                        {displayName}
                      </p>
                      <p className="text-xs text-[var(--ds-fg-muted)] leading-tight truncate max-w-36 xl:max-w-44">
                        {displayRole}
                      </p>
                    </div>
                    <ChevronDown aria-hidden="true" className="hidden lg:block w-4 h-4 text-[var(--ds-fg-muted)] shrink-0" />
                  </DropdownMenuTrigger>

                  <DropdownMenuContent
                    data-module={moduleKey}
                    align="end"
                    sideOffset={6}
                    className="w-60 p-1.5 rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] shadow-md"
                  >
                    <DropdownMenuLabel className="px-2.5 py-2 font-normal">
                      <p className="text-[13px] font-semibold text-[var(--ds-fg)] whitespace-normal [overflow-wrap:anywhere]">
                        {displayName}
                      </p>
                      <p className="text-xs font-sans text-[var(--ds-fg-muted)] tabular-nums mt-0.5">
                        {user?.username || displayRole}
                      </p>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className="bg-[var(--color-divider)]" />
                    <DropdownMenuItem
                      onClick={() => openPortalTab("profil")}
                      className="min-h-10 px-2.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-medium text-[var(--ds-fg)] hover:bg-[var(--module-soft)] focus:bg-[var(--module-soft)] cursor-pointer gap-2.5"
                    >
                      <UserIcon aria-hidden="true" className="w-4 h-4 text-[var(--module-primary)]" />
                      <span>Profil Saya</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => openPortalTab("dashboard")}
                      className="min-h-10 px-2.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-medium text-[var(--ds-fg)] hover:bg-[var(--module-soft)] focus:bg-[var(--module-soft)] cursor-pointer gap-2.5"
                    >
                      <LayoutGrid aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)]" />
                      <span>Portal Pegawai</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </header>

          {/* Full-width Edge-to-Edge Body */}
          <div
            data-collapsed={collapsed}
            className="kpg-op-body w-full print:block"
          >
            {isOpen && (
              <div
                onClick={() => setIsOpen(false)}
                className="md:hidden fixed inset-0 z-40 bg-black/45"
                aria-hidden="true"
              />
            )}

            <aside
              id={sidebarId}
              data-open={isOpen}
              data-collapsed={collapsed}
              onKeyDown={(event) => {
                if (event.key === "Escape" && isOpen) {
                  setIsOpen(false);
                  menuButton.current?.focus();
                }
              }}
              className={cn(
                "kpg-op-sidebar fixed inset-y-0 left-0 z-50 w-[280px] md:w-full flex flex-col bg-[var(--color-sidebar)] border-r border-[var(--ds-border-subtle)] md:relative md:z-10 md:translate-x-0 print:hidden",
                isOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
              )}
            >
              <div
                className={cn(
                  "md:sticky md:top-[var(--op-header-h,var(--kpg-header-h,64px))] md:self-start md:h-[calc(100dvh-var(--op-header-h,var(--kpg-header-h,64px)))] w-full h-full flex flex-col min-h-0 gap-3",
                  collapsed ? "p-2.5" : "p-3.5"
                )}
              >
                {/* Mobile drawer controls + compact module switcher */}
                <div className="md:hidden space-y-2.5 pb-2 border-b border-[var(--color-divider)] shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--module-heading)]">
                      {moduleLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        menuButton.current?.focus();
                      }}
                      aria-label={`Tutup Menu ${moduleLabel}`}
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-[var(--radius-md)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
                    >
                      <X aria-hidden="true" className="w-5 h-5" />
                    </button>
                  </div>
                  <ModuleSwitcher />
                </div>

                {/* Module Identity Header at Top of Sidebar */}
                {collapsed ? (
                  <div className="hidden md:flex flex-col items-center gap-2 shrink-0 pb-2 border-b border-[var(--color-divider)]">
                    <Link
                      href={moduleHomeHref}
                      title={moduleLabel}
                      aria-label={moduleLabel}
                      className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--module-primary)] text-[var(--ds-accent-on-solid)] flex items-center justify-center"
                    >
                      <ModuleIcon aria-hidden="true" className="w-5 h-5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setCollapsed(false)}
                      aria-label="Perluas Sidebar"
                      aria-expanded={!collapsed}
                      aria-controls={sidebarId}
                      title="Perluas Sidebar"
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-[var(--radius-md)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
                    >
                      <PanelLeftOpen aria-hidden="true" className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="shrink-0 bg-[var(--module-soft)] border border-[var(--ds-accent-soft-border)] rounded-[var(--radius-lg)] p-2.5 flex items-center justify-between gap-2">
                    <Link
                      href={moduleHomeHref}
                      onClick={() => setIsOpen(false)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 rounded-[var(--radius-sm)]"
                    >
                      <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--module-primary)] flex items-center justify-center text-[var(--ds-accent-on-solid)] shrink-0">
                        <ModuleIcon aria-hidden="true" className="w-[18px] h-[18px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--module-heading)] leading-tight whitespace-normal [overflow-wrap:anywhere]">
                          {moduleLabel}
                        </p>
                        <p className="text-xs text-[var(--ds-fg-secondary)] leading-tight mt-0.5 whitespace-normal [overflow-wrap:anywhere]">
                          {moduleSubtitle}
                        </p>
                      </div>
                    </Link>

                    <button
                      type="button"
                      onClick={() => setCollapsed(true)}
                      aria-label="Ciutkan Sidebar"
                      aria-expanded={!collapsed}
                      aria-controls={sidebarId}
                      title="Ciutkan Sidebar"
                      className="hidden md:flex items-center justify-center min-h-11 min-w-11 -mr-1 rounded-[var(--radius-md)] text-[var(--module-heading)]/75 hover:text-[var(--module-heading)] hover:bg-[var(--ds-surface)]/70 shrink-0"
                    >
                      <PanelLeftClose aria-hidden="true" className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {customSidebarContent ? (
                  <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overscroll-contain pr-0.5 custom-scrollbar">
                    {typeof customSidebarContent === "function"
                      ? customSidebarContent({
                          collapsed,
                          closeMobile: () => setIsOpen(false),
                        })
                      : customSidebarContent}
                  </div>
                ) : (
                /* Grouped Navigation */
                <nav
                  aria-label={sidebarAriaLabel}
                  className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-0.5 custom-scrollbar"
                >
                  {groupOrder.map((groupName) => {
                    const groupItems = visibleItems.filter((i) => i.group === groupName);
                    if (groupItems.length === 0) return null;

                    return (
                      <div key={groupName} className="space-y-0.5">
                        {!collapsed && (
                          <p className="px-2.5 pb-1 text-xs font-medium text-[var(--ds-fg-muted)]">
                            {groupName}
                          </p>
                        )}
                        {groupItems.map((item) => {
                          const Icon = item.icon;
                          const isActive = isItemActive(item.href, pathname);

                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setIsOpen(false)}
                              title={collapsed ? item.label : undefined}
                              aria-label={item.label}
                              aria-current={isActive ? "page" : undefined}
                              className={cn(
                                "group relative flex items-center min-h-11 rounded-[var(--radius-md)] text-[13px] transition-colors duration-150 select-none cursor-pointer",
                                collapsed ? "justify-center px-2 py-2" : "gap-2.5 px-2.5 py-2",
                                isActive
                                  ? "bg-[var(--module-accent)] text-[var(--module-heading)] font-semibold"
                                  : "text-[var(--ds-fg-secondary)] font-medium hover:bg-[var(--module-soft)]/70 hover:text-[var(--ds-fg)]"
                              )}
                            >
                              <Icon
                                aria-hidden="true"
                                className={cn(
                                  "w-[18px] h-[18px] shrink-0 transition-colors",
                                  isActive
                                    ? "text-[var(--module-primary)]"
                                    : "text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-fg-secondary)]"
                                )}
                              />
                              {!collapsed && (
                                <span className="leading-snug flex-1">{item.label}</span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    );
                  })}
                </nav>
                )}

                {/* Compact Session Footer + Logout */}
                <div className="shrink-0 pt-2.5 border-t border-[var(--color-divider)] space-y-1.5">
                  {!collapsed && (
                    <div className="px-2.5 py-1 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--ds-fg-secondary)] font-medium truncate">
                        {displayName}
                      </span>
                      <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--ds-surface-muted)] text-[var(--ds-fg-muted)] font-medium shrink-0">
                        {displayRoleRaw}
                      </span>
                    </div>
                  )}
                  <LogoutButton collapsed={collapsed} />
                </div>
              </div>
            </aside>

            {/* Right Column: Full-Width & Full-Height Main Workspace (No institutional footer) */}
            <main className="kpg-main-container kpg-op-content-col flex-1 min-w-0 w-full overflow-x-clip bg-[var(--color-background)] print:bg-transparent print:overflow-visible">
              <motion.div
                key={pathname}
                initial={{ opacity: reducedMotion ? 1 : 0, y: reducedMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
                className="w-full min-w-0 max-w-full"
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
