"use client";

import { useEffect, useId } from "react";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  Camera,
  FileImage,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Link as LinkIcon,
  MapPin,
  Newspaper,
  Scale,
  Settings,
  Tag,
  TreePine,
  UserCircle,
  Video,
} from "lucide-react";
import { useRole } from "@/hooks/useRole";
import {
  OperationalModuleShell,
  type OperationalSidebarItem,
} from "@/components/layout/operational-module-shell";

const CMS_SIDEBAR_ITEMS: OperationalSidebarItem[] = [
  {
    href: "/cms",
    label: "Dashboard",
    icon: LayoutDashboard,
    minRole: "user",
    group: "Umum",
  },
  {
    href: "/cms/informasi",
    label: "Berita",
    icon: Newspaper,
    minRole: "user",
    group: "Umum",
  },
  {
    href: "/cms/categories",
    label: "Kategori",
    icon: Tag,
    minRole: "admin",
    group: "Umum",
  },
  {
    href: "/cms/pesan",
    label: "Pesan Masuk",
    icon: Inbox,
    minRole: "user",
    group: "Umum",
  },
  {
    href: "/cms/profil",
    label: "Profil",
    icon: Building2,
    minRole: "admin",
    group: "Institusi",
  },
  {
    href: "/cms/kawasan",
    label: "Kawasan",
    icon: MapPin,
    minRole: "user",
    group: "Institusi",
  },
  {
    href: "/cms/tsl",
    label: "TSL",
    icon: TreePine,
    minRole: "user",
    group: "Institusi",
  },
  {
    href: "/cms/kepala",
    label: "Kepala Kantor",
    icon: UserCircle,
    minRole: "admin",
    group: "Institusi",
  },
  {
    href: "/cms/photos",
    label: "Galeri Foto",
    icon: Camera,
    minRole: "user",
    group: "Media",
  },
  {
    href: "/cms/videos",
    label: "Galeri Video",
    icon: Video,
    minRole: "user",
    group: "Media",
  },
  {
    href: "/cms/links",
    label: "Link Terkait",
    icon: LinkIcon,
    minRole: "admin",
    group: "Media",
  },
  {
    href: "/cms/buku",
    label: "Buku",
    icon: BookOpen,
    minRole: "user",
    group: "Publikasi",
  },
  {
    href: "/cms/leaflet",
    label: "Leaflet",
    icon: FileImage,
    minRole: "user",
    group: "Publikasi",
  },
  {
    href: "/cms/poster",
    label: "Poster",
    icon: ImageIcon,
    minRole: "user",
    group: "Publikasi",
  },
  {
    href: "/cms/regulasi",
    label: "Regulasi",
    icon: Scale,
    minRole: "user",
    group: "Publikasi",
  },
];

const GROUP_ORDER = ["Umum", "Institusi", "Media", "Publikasi"] as const;

function isCmsItemActive(href: string, pathname: string): boolean {
  if (href === "/cms") return pathname === "/cms";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function CMSLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const sidebarId = useId();
  const { canWrite } = useRole();

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (pathname.startsWith("/cms/website")) {
      document.title = "Pengaturan Website - CMS Portal";
      return;
    }
    if (pathname.startsWith("/cms/menus")) {
      document.title = "Menu Navigasi - CMS Portal";
      return;
    }
    const active = CMS_SIDEBAR_ITEMS.find((item) =>
      isCmsItemActive(item.href, pathname)
    );
    document.title =
      active && active.label !== "Dashboard"
        ? `${active.label} - CMS Portal`
        : "CMS Portal - Konten Website Publik";
  }, [pathname]);

  return (
    <OperationalModuleShell
      moduleKey="cms"
      requiredModule="cms"
      moduleLabel="CMS Portal"
      moduleSubtitle="Konten Website Publik"
      moduleIcon={Settings}
      moduleHomeHref="/cms"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi modul CMS Portal"
      toggleAriaLabel="Toggle Menu CMS Portal"
      sidebarItems={CMS_SIDEBAR_ITEMS}
      groupOrder={GROUP_ORDER}
      isItemActive={isCmsItemActive}
      isItemVisible={(item) => (item.minRole === "admin" ? canWrite : true)}
    >
      {children}
    </OperationalModuleShell>
  );
}
