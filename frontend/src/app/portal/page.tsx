"use client";

import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Loader2, LogOut, Users, Package,
  Boxes, FileText, LayoutGrid, Mail, Banknote, Cloud, ShieldCheck, Menu, X,
  ArrowUpRight, ChevronDown, User as UserIcon, Key,
} from "lucide-react";
import { RouteGuard } from "@/components/RouteGuard";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { api, clearGetCache } from "@/lib/api";
import { cn } from "@/lib/utils";
import { authStore } from "@/lib/auth-store";
import { useAuth } from "@/hooks/useAuth";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import dynamic from "next/dynamic";
import type { LeaveRequestPrintData } from "./_components/FormulirCutiPrint";
import type { SuratTugasPreviewData } from "@/components/SuratTugasLetterPreview";
import { SuratTugasTab } from "./_components/SuratTugasTab";
import { MyAssetsTab, AssetItem } from "./_components/MyAssetsTab";
import { MyLeaveTab } from "./_components/MyLeaveTab";
import { ActiveLoansTab, BorrowedAssetItem } from "./_components/ActiveLoansTab";
import { PortalProfileSidebar, getPortalPhotoUrl } from "./_components/PortalProfileSidebar";
import { PortalProfileView } from "./_components/PortalProfileView";
import { PortalHeaderBanner } from "./_components/PortalHeaderBanner";
import { PortalQuickStats } from "./_components/PortalQuickStats";
import { PortalInfoSidebar } from "./_components/PortalInfoSidebar";
import { NotificationBell, type PortalNotificationItem } from "./_components/NotificationBell";
import { EmailConnectDialog } from "./_components/EmailConnectDialog";
import { ChangePasswordModal, MandatoryChangePasswordModal, TwoFactorSetupModal } from "./_components/SecurityModals";

const VALID_PORTAL_TABS = ["dashboard", "pinjaman", "aset", "surat_tugas", "cuti", "visum", "kalkulator_dinas", "profil"];

const renderTabLoading = (color = "text-[var(--ds-accent-fg)]") => function TabLoading() {
  return (
    <div role="status" className="flex flex-col h-64 items-center justify-center gap-2 text-[var(--ds-fg-muted)]">
      <Loader2 aria-hidden="true" className={cn("h-6 w-6 animate-spin", color)} />
      <span className="text-xs">Memuat tampilan...</span>
    </div>
  );
};

// Lazy-loaded heavy components for optimal initial bundle performance
const VisumSpdTab = dynamic(
  () => import("@/app/keuangan/_components/VisumSpdTab").then((mod) => mod.VisumSpdTab),
  { loading: renderTabLoading("text-amber-600") }
);

const KalkulatorDinasTab = dynamic(
  () => import("./_components/KalkulatorDinasTab").then((mod) => mod.KalkulatorDinasTab),
  { loading: renderTabLoading() }
);

const SmartPatrolInlineForm = dynamic(
  () => import("./_components/SmartPatrolInlineForm").then((mod) => mod.SmartPatrolInlineForm),
  { loading: renderTabLoading() }
);

const GeneralReportInlineForm = dynamic(
  () => import("./_components/GeneralReportInlineForm").then((mod) => mod.GeneralReportInlineForm),
  { loading: renderTabLoading() }
);

const LeaveRequestDialog = dynamic(
  () => import("./_components/LeaveRequestDialog").then((mod) => mod.LeaveRequestDialog),
  { ssr: false }
);


const FormulirCutiPrint = dynamic(
  () => import("./_components/FormulirCutiPrint").then((mod) => mod.FormulirCutiPrint),
  { ssr: false }
);

const SuratTugasLetterPreview = dynamic(
  () => import("@/components/SuratTugasLetterPreview"),
  { ssr: false }
);

interface DashboardData {
  user: {
    name: string;
    username: string;
    email: string | null;
    role: string;
    access_modules: string[];
    email_verified_at?: string | null;
    email_cooldown_remaining?: number;
  };
  employee: { id: number; nip: string; name: string; position: string; department: string; email: string | null; phone: string | null; photo: string | null; rank: string | null; rank_level: number; is_active: boolean } | null;
  my_assets: Array<{ id: number | string; [key: string]: unknown }> | BorrowedAssetItem[];
}

interface SuratTugasItem {
  id: string;
  nomor_surat: string | null;
  maksud_tujuan: string;
  tempat_tujuan?: string | null;
  sumber_dana?: string | null;
  sumber_dana_other?: string | null;
  sumber_dana_label?: string | null;
  sumber_dana_short_label?: string | null;
  tanggal_mulai: string;
  tanggal_selesai: string;
  status: string;
  file_surat_path: string | null;
}

type SuratTugasDetail = SuratTugasPreviewData;




function PortalSkeleton() {
  return (
    <MotionConfig reducedMotion="user">
      <div data-module="portal" className="portal-shell bg-[var(--color-background)]">
        <header className="sticky top-0 z-50 w-full h-16 bg-[var(--ds-surface)] border-b border-[var(--ds-border-subtle)] overflow-x-clip">
          <div className="max-w-[1720px] mx-auto w-full px-2.5 sm:px-6 h-full flex items-center justify-between gap-1.5 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
              <Image src="/kemenhutlogo.png" alt="Logo Kementerian Kehutanan" width={36} height={36} className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0" />
              <Image src="/logo_bksda.png" alt="Logo BKSDA Kalimantan Timur" width={30} height={30} className="hidden sm:block w-[30px] h-[30px] object-contain shrink-0" />
              <div className="min-w-0 flex-1 w-0">
                <span className="text-sm font-semibold text-[var(--ds-fg)] leading-tight block truncate">BKSDA Kaltim</span>
                <span className="text-xs text-[var(--ds-fg-muted)] leading-tight block truncate">Portal Pegawai · Kementerian Kehutanan</span>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--ds-surface-muted)] animate-pulse" />
            </div>
          </div>
        </header>

        <div className="portal-body w-full max-w-[1720px] mx-auto flex">
          <div className="portal-sidebar-col hidden lg:flex shrink-0 bg-[var(--color-sidebar)] border-r border-[var(--ds-border-subtle)]">
            <div className="sticky top-[var(--portal-header-h)] self-start max-h-[calc(100dvh-var(--portal-header-h))] w-full p-4 flex flex-col gap-3.5">
            <div className="bg-[var(--color-soft-accent)] border border-[var(--ds-accent-soft-border)] rounded-[var(--radius-lg)] p-3 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-[var(--ds-surface)] animate-pulse shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <div className="w-28 h-3.5 bg-[var(--ds-surface)] rounded-sm animate-pulse" />
                  <div className="w-20 h-3 bg-[var(--ds-surface)] rounded-sm animate-pulse" />
                </div>
              </div>
              <div className="w-full h-9 bg-[var(--ds-surface)] rounded-[var(--radius-md)] animate-pulse" />
            </div>
            <div className="space-y-1.5">
              <div className="w-full h-9 bg-[var(--ds-surface-muted)] rounded-[var(--radius-md)] animate-pulse" />
              <div className="w-full h-9 bg-[var(--ds-surface-muted)] rounded-[var(--radius-md)] animate-pulse" />
              <div className="w-full h-9 bg-[var(--ds-surface-muted)] rounded-[var(--radius-md)] animate-pulse" />
              <div className="w-full h-9 bg-[var(--ds-surface-muted)] rounded-[var(--radius-md)] animate-pulse" />
            </div>
            </div>
          </div>

          <div className="flex-1 min-w-0 p-4 sm:p-5 lg:p-6 flex flex-col xl:flex-row gap-5 items-start">
            <main className="portal-main-container flex-1 min-w-0 w-full space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="w-36 h-7 bg-[var(--ds-surface-muted)] rounded-sm animate-pulse" />
                <div className="w-40 h-4 bg-[var(--ds-surface-muted)] rounded-sm animate-pulse" />
              </div>

              <div className="rounded-[var(--radius-xl)] bg-[var(--color-soft-sage)] border border-[var(--ds-accent-soft-border)] p-5 space-y-2.5 animate-pulse">
                <div className="w-28 h-4 bg-[var(--ds-surface)]/70 rounded-sm" />
                <div className="w-56 h-7 bg-[var(--ds-surface)]/80 rounded-sm" />
                <div className="w-80 max-w-full h-4 bg-[var(--ds-surface)]/60 rounded-sm" />
              </div>

              <div className="portal-summary-grid">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-4 h-[100px] animate-pulse" />
                ))}
              </div>

              <div className="portal-module-grid">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-3.5 h-[96px] animate-pulse" />
                ))}
              </div>
            </main>

            <div className="hidden xl:block w-[280px] 2xl:w-[292px] shrink-0 space-y-3.5">
              <div className="bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-4 h-44 animate-pulse" />
              <div className="bg-[var(--color-soft-accent)] rounded-[var(--radius-lg)] border border-[var(--ds-accent-soft-border)] p-4 h-32 animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    </MotionConfig>
  );
}

const ALL_MODULE_CARDS = [
  { key: "kepegawaian", href: "/kepegawaian", label: "Kepegawaian", desc: "Surat Tugas & SDM", icon: Users },
  { key: "keuangan", href: "/keuangan", label: "Keuangan", desc: "SPJ & Visum SPD", icon: Banknote },
  { key: "bmn", href: "/bmn", label: "BMN", desc: "Barang Milik Negara", icon: Package },
  { key: "inventory", href: "/inventory", label: "Persediaan", desc: "Stok ATK & Logistik", icon: Boxes },
  { key: "dereporting", href: "/dereporting", label: "DeReporting", desc: "Laporan & Patroli", icon: FileText },
  { key: "cms", href: "/cms", label: "CMS Portal", desc: "Manajemen Konten", icon: LayoutGrid },
  { key: "surat", href: "/surat", label: "Persuratan", desc: "Naskah Dinas & Disposisi", icon: Mail },
  { key: "drive", href: "/drive", label: "BKSDA Drive", desc: "Cloud & Arsip Dokumen", icon: Cloud },
] as const;

function PortalContent() {
  const router = useRouter();
  const { user: authUser } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [activeNavTab, setActiveNavTab] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const savedTab = localStorage.getItem("bksda_portal_nav_tab");
      if (savedTab && VALID_PORTAL_TABS.includes(savedTab)) {
        return savedTab;
      }
    }
    return "dashboard";
  });

  const [suratTugas, setSuratTugas] = useState<SuratTugasItem[]>([]);
  const [stLoading, setStLoading] = useState(false);
  const [stError, setStError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const [myAssets, setMyAssets] = useState<AssetItem[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [assetViewMode, setAssetViewMode] = useState<"list" | "grid">("grid");
  const [assetViewToggled, setAssetViewToggled] = useState(false);
  const [loanViewMode, setLoanViewMode] = useState<"list" | "grid">("grid");
  const [loanViewToggled, setLoanViewToggled] = useState(false);

  // Surat Tugas inline preview state
  const [stPreviewOpen, setStPreviewOpen] = useState(false);
  const [stDetail, setStDetail] = useState<SuratTugasDetail | null>(null);
  const [stDetailLoading, setStDetailLoading] = useState(false);
  const stDetailRequestRef = useRef(0);

  // General Report Builder state
  const [inlineFormType, setInlineFormType] = useState<"general" | "smart_patrol" | null>(null);
  const [activeKalkulatorStId, setActiveKalkulatorStId] = useState<string>("");

  const prevNavKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window !== "undefined" && activeNavTab) {
      localStorage.setItem("bksda_portal_nav_tab", activeNavTab);
    }
    const navKey = `${activeNavTab}:${inlineFormType ?? ""}`;
    if (prevNavKeyRef.current !== null && prevNavKeyRef.current !== navKey) {
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    }
    prevNavKeyRef.current = navKey;
  }, [activeNavTab, inlineFormType]);

  const filteredMyAssets = useMemo(() => {
    if (!data?.my_assets) return myAssets;
    const borrowedIds = new Set(data.my_assets.map(a => String(a.id)));
    return myAssets.filter(a => !borrowedIds.has(String(a.id)));
  }, [myAssets, data]);

  // Auto default view mode: "grid" jika <= 4 aset, "list" jika > 4 aset
  useEffect(() => {
    if (!assetViewToggled && !assetsLoading) {
      setAssetViewMode(filteredMyAssets.length <= 4 ? "grid" : "list");
    }
  }, [filteredMyAssets.length, assetsLoading, assetViewToggled]);

  useEffect(() => {
    if (!loanViewToggled && data?.my_assets) {
      setLoanViewMode(data.my_assets.length <= 4 ? "grid" : "list");
    }
  }, [data?.my_assets?.length, loanViewToggled]);

  const employeeId = data?.employee?.id;
  const isMmp = Boolean(data?.employee?.nip && data.employee.nip.toUpperCase().startsWith("MMP-"));

  const [forcePasswordChangeOpen, setForcePasswordChangeOpen] = useState(false);
  const [setup2FaOpen, setSetup2FaOpen] = useState(false);
  const [securityGateReason, setSecurityGateReason] = useState<
    "must_change_password" | "must_setup_2fa" | null
  >(null);

  const fetchDashboard = useCallback(async () => {
    setFetchError(null);
    try {
      const response = await api.get("/me/dashboard");
      const resData = response.data?.data || response.data;
      if (resData?.user?.username) {
        setData(resData);
        setSecurityGateReason(null);
        setForcePasswordChangeOpen(false);
        if (typeof window !== "undefined" && window.location.search.includes("force_password_change")) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        try {
          localStorage.setItem(
            "bksda_portal_dashboard_cache",
            JSON.stringify({
              uid: resData.user.id ?? null,
              username: resData.user.username,
              payload: resData,
            })
          );
        } catch {}
      }
    } catch (error: unknown) {
      const err = error as { response?: { status?: number; data?: { reason?: string } } };
      const status = err.response?.status;
      if (status === 401) {
        try {
          localStorage.removeItem("bksda_portal_dashboard_cache");
        } catch {}
        setData(null);
        router.push("/login");
      } else if (status === 423) {
        try {
          localStorage.removeItem("bksda_portal_dashboard_cache");
        } catch {}
        setData(null);
        setFetchError(null);
        const reason = err.response?.data?.reason;
        if (reason === "must_change_password") {
          setSecurityGateReason("must_change_password");
          setForcePasswordChangeOpen(true);
          setSetup2FaOpen(false);
        } else if (reason === "must_setup_2fa") {
          setSecurityGateReason("must_setup_2fa");
          setSetup2FaOpen(true);
          setForcePasswordChangeOpen(false);
        }
      } else {
        setFetchError("Gagal memuat data dashboard.");
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  const fetchSuratTugas = useCallback(async (targetEmpId?: number) => {
    const empId = targetEmpId ?? employeeId;
    if (!empId) {
      setSuratTugas([]);
      setStError(null);
      return;
    }
    setStError(null);
    try {
      const resp = await api.get("/surat-tugas/my", { 
        params: { per_page: 20 } 
      });
      setSuratTugas(resp.data.data || []);
    } catch {
      setStError("Gagal memuat daftar surat tugas.");
    } finally {
      setStLoading(false);
    }
  }, [employeeId]);

  const fetchAssets = useCallback(async () => {
    setAssetsLoading(true);
    setAssetsError(null);
    try {
      const respMy = await api.get("/me/assets");
      const list = respMy.data?.data ?? (Array.isArray(respMy.data) ? respMy.data : []);
      setMyAssets(list);
    } catch {
      setAssetsError("Gagal memuat daftar aset.");
    } finally {
      setAssetsLoading(false);
    }
  }, []);

  // Fetch assets whenever navigating to the 'aset' tab
  useEffect(() => {
    if (activeNavTab === "aset") {
      fetchAssets();
    }
  }, [activeNavTab, fetchAssets]);

  const fetchSTDetail = useCallback(async (id: string) => {
    const request = ++stDetailRequestRef.current;
    clearGetCache();
    setStDetail(null);
    setStPreviewOpen(false);
    setStDetailLoading(true);
    try {
      const resp = await api.get(`/surat-tugas/my/${encodeURIComponent(id)}`);
      if (request !== stDetailRequestRef.current) return;
      setStDetail(resp.data.data || resp.data);
      setStPreviewOpen(true);
    } catch (error) {
      if (request !== stDetailRequestRef.current) return;
      const status = (error as { response?: { status?: number } })?.response?.status;
      toast.error(status === 403 || status === 404
        ? "Surat tugas tidak tersedia atau tidak dapat diakses."
        : "Gagal memuat detail surat tugas.");
    } finally {
      if (request === stDetailRequestRef.current) setStDetailLoading(false);
    }
  }, []);

  const [activeLeaveId, setActiveLeaveId] = useState<string | number | null>(null);
  const consumeActiveLeave = useCallback(() => setActiveLeaveId(null), []);
  const [highlightedAssetId, setHighlightedAssetId] = useState<string | null>(null);
  const [highlightedLoanId, setHighlightedLoanId] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightedAssetId && !highlightedLoanId) return;
    const timer = setTimeout(() => {
      setHighlightedAssetId(null);
      setHighlightedLoanId(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [highlightedAssetId, highlightedLoanId]);

  const handleNotificationNavigate = useCallback((tabKey: string, referenceId?: string | null) => {
    if (tabKey === "cuti" && !employeeId && data?.user?.role === "super_admin") {
      router.push("/kepegawaian/cuti");
      return;
    }

    const targetTab = VALID_PORTAL_TABS.includes(tabKey) ? tabKey : "dashboard";
    setActiveNavTab(targetTab);

    if (targetTab === "surat_tugas" && referenceId) {
      fetchSTDetail(referenceId);
    } else if (targetTab === "cuti" && referenceId) {
      setActiveLeaveId(referenceId);
    } else if (targetTab === "aset") {
      setHighlightedAssetId(referenceId ? String(referenceId) : null);
    } else if (targetTab === "pinjaman") {
      setHighlightedLoanId(referenceId ? String(referenceId) : null);
    }
  }, [fetchSTDetail, employeeId, data?.user?.role, router]);

  const currentYear = new Date().getFullYear();
  const [myLeaveBalance, setMyLeaveBalance] = useState<{ sisa_cuti_tersedia: number; total_hak_cuti: number } | null>(null);
  const [leaveBalanceUnavailable, setLeaveBalanceUnavailable] = useState(false);

  const [myLeaveRequests, setMyLeaveRequests] = useState<LeaveRequestPrintData[]>([]);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [pwDialogOpen, setPwDialogOpen] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [printLeaveData, setPrintLeaveData] = useState<LeaveRequestPrintData | null>(null);
  const leavePrintRequestRef = useRef(0);

  const fetchMyLeaveRequests = useCallback(async () => {
    if (isMmp) {
      setMyLeaveRequests([]);
      setMyLeaveBalance(null);
      setLeaveBalanceUnavailable(false);
      setLeaveError(null);
      return;
    }
    try {
      setLeaveError(null);
      const res = await api.get("/me/leave-requests");
      const list: LeaveRequestPrintData[] = res.data.data || [];
      setMyLeaveRequests(list);
    } catch {
      setLeaveError("Gagal memuat riwayat cuti.");
    }
    try {
      const balRes = await api.get(`/me/leave-balance?year=${currentYear}`);
      setMyLeaveBalance(balRes.data.data);
      setLeaveBalanceUnavailable(false);
    } catch {
      setMyLeaveBalance(null);
      setLeaveBalanceUnavailable(true);
    }
  }, [currentYear, isMmp]);

  const handleLeaveUnavailable = useCallback(() => {
    clearGetCache();
    void fetchMyLeaveRequests();
  }, [fetchMyLeaveRequests]);

  const handlePrintLeave = useCallback(async (item: LeaveRequestPrintData) => {
    const request = ++leavePrintRequestRef.current;
    setPrintLeaveData(null);
    if (item.id == null) {
      toast.error("Permohonan cuti tidak tersedia atau tidak dapat diakses.");
      return;
    }
    clearGetCache();
    try {
      const response = await api.get(`/me/leave-requests/${encodeURIComponent(item.id)}`);
      if (request !== leavePrintRequestRef.current) return;
      setPrintLeaveData(response.data.data);
      setTimeout(() => { if (request === leavePrintRequestRef.current) window.print(); }, 300);
    } catch (error: unknown) {
      if (request !== leavePrintRequestRef.current) return;
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 404) {
        handleLeaveUnavailable();
        toast.info("Permohonan cuti ini sudah dihapus atau tidak lagi tersedia.");
      } else {
        toast.error("Permohonan cuti tidak tersedia atau tidak dapat diakses.");
      }
    }
  }, [handleLeaveUnavailable]);

  useEffect(() => {
    if (!printLeaveData) return;
    const handleAfterPrint = () => {
      setPrintLeaveData(null);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [printLeaveData]);

  const handleNotificationChange = useCallback((item: PortalNotificationItem) => {
    if (item.type === "surat_tugas") {
      void fetchSuratTugas();
      if (stPreviewOpen && item.reference_id === String(stDetail?.id)) {
        void fetchSTDetail(item.reference_id);
      }
    } else if (item.type === "cuti") {
      clearGetCache();
      leavePrintRequestRef.current++;
      setPrintLeaveData(null);
      void fetchMyLeaveRequests();
    } else if (item.type === "bmn") {
      clearGetCache();
      void fetchAssets();
      void fetchDashboard();
    }
  }, [fetchSuratTugas, fetchSTDetail, fetchAssets, fetchDashboard, fetchMyLeaveRequests, stDetail?.id, stPreviewOpen]);

  const handleNotificationRefresh = useCallback(() => {
    if (stPreviewOpen && stDetail?.id) void fetchSTDetail(String(stDetail.id));
    if (activeNavTab === "cuti") void fetchMyLeaveRequests();
    if (activeNavTab === "aset" || activeNavTab === "pinjaman") {
      clearGetCache();
      void fetchAssets();
      void fetchDashboard();
    }
  }, [stPreviewOpen, stDetail, fetchSTDetail, activeNavTab, fetchMyLeaveRequests, fetchAssets, fetchDashboard]);

    // Initial dashboard load with fast cache populate (strictly validated to active user session)
  const initialFetchDoneRef = useRef(false);
  useEffect(() => {
    if (initialFetchDoneRef.current) return;
    initialFetchDoneRef.current = true;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const requestedTab = params.get("tab");
      if (requestedTab && VALID_PORTAL_TABS.includes(requestedTab)) {
        setActiveNavTab(requestedTab);
      }
      if (params.get("email_verified") === "1") {
        toast.success("Selamat! Alamat email Anda berhasil diverifikasi. Notifikasi resmi dan pemulihan kata sandi kini aktif.");
        try { localStorage.removeItem("bksda_portal_dashboard_cache"); } catch {}
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      if (params.get("force_password_change") === "1") {
        setForcePasswordChangeOpen(true);
      } else if (params.get("force_setup_2fa") === "1") {
        setSetup2FaOpen(true);
      }
    }

    // Never hydrate cached dashboard data before backend validates identity and account security state (HTTP 200 vs 423).
    fetchDashboard();
  }, [fetchDashboard]);

  // Show welcome toast only once right after logging in to portal
  useEffect(() => {
    if (typeof window !== "undefined") {
      const justLoggedIn = sessionStorage.getItem("just_logged_in");
      if (justLoggedIn === "true") {
        sessionStorage.removeItem("just_logged_in");
        const userName = data?.employee?.name || data?.user?.name || "Pegawai";
        toast.success(`Selamat datang kembali, ${userName}!`, {
          id: "welcome-toast",
        });
      }
    }
  }, [data?.user]);

  // Load details when employeeId becomes available
  useEffect(() => {
    if (employeeId) {
      fetchSuratTugas(employeeId);
      fetchAssets();
      fetchMyLeaveRequests();
    }
  }, [employeeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Consolidated background polling & visibility synchronization
  const fetchAllRef = useRef<() => void>(() => {});
  const lastFetchTimeRef = useRef<number>(0);

  useEffect(() => {
    fetchAllRef.current = () => {
      if (securityGateReason !== null) return;
      lastFetchTimeRef.current = Date.now();
      fetchDashboard();
      if (employeeId) {
        fetchSuratTugas(employeeId);
        fetchAssets();
        fetchMyLeaveRequests();
      }
    };
  }, [fetchDashboard, fetchSuratTugas, fetchAssets, fetchMyLeaveRequests, employeeId, securityGateReason]);

  // Cek apakah ada pengajuan cuti yang masih menunggu persetujuan (status: Pengajuan)
  const hasPendingLeave = useMemo(() => {
    return myLeaveRequests.some(
      (r) => (r.status || "").toUpperCase() === "PENGAJUAN"
    );
  }, [myLeaveRequests]);

  useEffect(() => {
    if (isMmp && activeNavTab === "cuti") {
      setActiveNavTab("dashboard");
    }
  }, [isMmp, activeNavTab]);

  // Smart Polling (15s saat ada pengajuan cuti pending, 60s default)
  useEffect(() => {
    const pollInterval = hasPendingLeave ? 15000 : 60000;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchAllRef.current();
      }
    }, pollInterval);

    const handleSync = () => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastFetchTimeRef.current >= 20000) {
        fetchAllRef.current();
      }
    };

    window.addEventListener("focus", handleSync);
    document.addEventListener("visibilitychange", handleSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleSync);
      document.removeEventListener("visibilitychange", handleSync);
    };
  }, [hasPendingLeave]);

  // Instant Cross-Tab Sync via BroadcastChannel (0ms latency, 0 beban server)
  useEffect(() => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;

    const channel = new BroadcastChannel("bksda_leave_sync");
    channel.onmessage = (event) => {
      if (event.data?.type === "LEAVE_STATUS_CHANGED") {
        fetchMyLeaveRequests();
        fetchDashboard();
      }
    };

    return () => {
      channel.close();
    };
  }, [fetchMyLeaveRequests, fetchDashboard]);

  const handleLogout = async () => {
    try {
      await api.post("/logout").catch(() => {});
    } finally {
      authStore.logout();
      window.location.href = "/login";
    }
  };

  const liveAccessKey = authUser
    ? `${authUser.username}|${authUser.role}|${(authUser.access_modules || []).join(",")}`
    : "";
  const prevAccessKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!liveAccessKey) return;
    if (prevAccessKeyRef.current === null) {
      prevAccessKeyRef.current = liveAccessKey;
      return;
    }
    if (prevAccessKeyRef.current !== liveAccessKey) {
      prevAccessKeyRef.current = liveAccessKey;
      clearGetCache();
      fetchDashboard();
    }
  }, [liveAccessKey, fetchDashboard]);

  const modules = useMemo(() => {
    if (!data) return [];
    const sameUser = authUser && authUser.username === data.user.username;
    const role = sameUser ? authUser.role : data.user.role;
    const accessModules = sameUser
      ? authUser.access_modules
      : data.user.access_modules;
    return role === "super_admin" || accessModules?.includes("*")
      ? ["kepegawaian", "keuangan", "bmn", "inventory", "dereporting", "cms", "surat", "drive"]
      : Array.from(new Set([...(accessModules || []), "drive"]));
  }, [data, authUser]);

  const moduleCards = useMemo(
    () => ALL_MODULE_CARDS.filter((m) => modules.includes(m.key)),
    [modules]
  );

  const formattedToday = useMemo(
    () =>
      new Date().toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    []
  );

  const isSecurityGateActive =
    securityGateReason !== null ||
    (!loading && !data && forcePasswordChangeOpen) ||
    (!loading && !data && setup2FaOpen);
  const isMandatory2Fa = securityGateReason === "must_setup_2fa" || (!loading && !data);

  if (loading && !data && securityGateReason === null) {
    return <PortalSkeleton />;
  }

  if (isSecurityGateActive && !data) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          data-module="portal"
          className="flex min-h-screen w-full flex-col items-center justify-center bg-[var(--ds-canvas)] p-4 text-center"
        >
          <div className="max-w-sm space-y-2">
            <p className="text-sm font-semibold text-[var(--ds-fg)]">
              Verifikasi Keamanan Akun Diperlukan
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)]">
              Selesaikan kewajiban keamanan akun untuk mengakses dasbor Portal BKSDA Kaltim.
            </p>
          </div>

          <MandatoryChangePasswordModal
            open={forcePasswordChangeOpen}
            onLogout={handleLogout}
            onSuccess={() => {
              setForcePasswordChangeOpen(false);
              setSecurityGateReason(null);
              clearGetCache();
            }}
          />
          <TwoFactorSetupModal
            open={setup2FaOpen}
            isMandatory={isMandatory2Fa}
            onLogout={handleLogout}
            onOpenChange={(nextOpen) => {
              if (isMandatory2Fa && !nextOpen) return;
              setSetup2FaOpen(nextOpen);
            }}
            onSuccess={() => {
              setSetup2FaOpen(false);
              setSecurityGateReason(null);
              setLoading(true);
              clearGetCache();
              window.history.replaceState({}, document.title, window.location.pathname);
              fetchDashboard();
            }}
          />
        </div>
      </MotionConfig>
    );
  }

  if (!data) {
    return (
      <MotionConfig reducedMotion="user">
        <div data-module="portal" className="flex min-h-screen w-full flex-col items-center justify-center bg-[var(--ds-canvas)] p-4">
          <p className="text-[var(--ds-fg)] font-semibold mb-3">{fetchError || "Gagal memuat data"}</p>
          <Button type="button" onClick={fetchDashboard} className="min-h-11 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-[var(--radius-md)] cursor-pointer">
            Coba Lagi
          </Button>
        </div>
      </MotionConfig>
    );
  }

  const displayName = data.employee?.name || data.user.name;
  const displayPositionOrRole =
    data.employee?.position ||
    (data.user.role === "super_admin" ? "Super Administrator" : data.user.role);
  const headerPhotoSrc = getPortalPhotoUrl(data.employee?.photo, photoVersion);
  const isSuperAdminMode =
    data.user.role === "super_admin" &&
    (!data.employee || (!data.employee.rank && (leaveBalanceUnavailable || !myLeaveBalance)));
  const showRightPanel =
    !inlineFormType &&
    activeNavTab !== "visum" &&
    activeNavTab !== "kalkulator_dinas" &&
    activeNavTab !== "profil";

  return (
    <MotionConfig reducedMotion="user">
      <div data-module="portal" className="portal-shell bg-[var(--color-background)] text-[var(--ds-fg)] print:block print:min-h-0 print:bg-transparent">
        <header className="sticky top-0 z-50 w-full h-16 bg-[var(--ds-surface)] border-b border-[var(--ds-border-subtle)] overflow-x-clip print:hidden">
          <div className="max-w-[1720px] mx-auto w-full px-2.5 sm:px-6 h-full flex items-center justify-between gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setInlineFormType(null);
                setActiveNavTab("dashboard");
              }}
              className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden text-left rounded-[var(--radius-md)] focus-visible:outline-2 focus-visible:outline-[var(--ds-accent-fg)] cursor-pointer"
            >
              <div className="flex items-center gap-1.5 shrink-0">
                <Image
                  src="/kemenhutlogo.png"
                  alt="Logo Kementerian Kehutanan"
                  width={36}
                  height={36}
                  className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0"
                />
                <Image
                  src="/logo_bksda.png"
                  alt="Logo BKSDA Kalimantan Timur"
                  width={30}
                  height={30}
                  className="hidden sm:block w-[30px] h-[30px] object-contain shrink-0"
                />
              </div>
              <div className="min-w-0 flex-1 w-0">
                <span className="text-[13px] sm:text-sm font-semibold text-[var(--ds-fg)] leading-tight block truncate">
                  BKSDA Kaltim
                </span>
                <span className="text-xs text-[var(--ds-fg-muted)] leading-tight block truncate">
                  Portal Pegawai · Kementerian Kehutanan
                </span>
              </div>
            </button>

            <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
              <Button
                ref={mobileMenuBtnRef}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-expanded={mobileMenuOpen}
                aria-controls="portal-mobile-nav"
                aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
                className="lg:hidden min-h-11 min-w-11 sm:px-3 gap-2 rounded-[var(--radius-md)] border-[var(--ds-border-subtle)] text-xs font-semibold cursor-pointer"
              >
                {mobileMenuOpen ? <X aria-hidden="true" className="h-4 w-4" /> : <Menu aria-hidden="true" className="h-4 w-4" />}
                <span className="hidden sm:inline">Menu</span>
              </Button>

              <ThemeToggle className="min-h-11 min-w-11 rounded-[var(--radius-md)] border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] hover:border-[var(--ds-accent-fg)]/45 shadow-none" />
              <NotificationBell onSelectTab={handleNotificationNavigate} onNotification={handleNotificationChange} onRefresh={handleNotificationRefresh} />

              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="Menu akun pengguna"
                  className="min-h-11 min-w-11 inline-flex items-center justify-center sm:justify-start gap-2.5 px-1 sm:pl-1.5 sm:pr-2 py-1 rounded-[var(--radius-md)] border border-transparent hover:border-[var(--ds-border-subtle)] hover:bg-[var(--color-sidebar)] transition-colors duration-150 cursor-pointer shrink-0"
                >
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-[var(--ds-accent-solid)] flex items-center justify-center text-[var(--ds-accent-on-solid)] font-semibold text-xs shrink-0">
                    {headerPhotoSrc ? (
                      <Image
                        src={headerPhotoSrc}
                        alt={`Avatar ${displayName}`}
                        width={32}
                        height={32}
                        className="w-full h-full object-cover"
                        unoptimized
                      />
                    ) : (
                      <span aria-hidden="true">{displayName.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="hidden sm:block text-left min-w-0">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] leading-tight truncate max-w-44">
                      {displayName}
                    </p>
                    <p className="text-xs text-[var(--ds-fg-muted)] leading-tight truncate max-w-44">
                      {displayPositionOrRole}
                    </p>
                  </div>
                  <ChevronDown aria-hidden="true" className="hidden sm:block w-4 h-4 text-[var(--ds-fg-muted)] shrink-0" />
                </DropdownMenuTrigger>

                <DropdownMenuContent
                  data-module="portal"
                  align="end"
                  sideOffset={6}
                  className="w-60 p-1.5 rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] shadow-md"
                >
                  <DropdownMenuLabel className="px-2.5 py-2 font-normal">
                    <p className="text-[13px] font-semibold text-[var(--ds-fg)] truncate">{displayName}</p>
                    <p className="text-xs font-sans text-[var(--ds-fg-muted)] truncate tabular-nums">
                      {data.employee?.nip || data.user.username}
                    </p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="bg-[var(--color-divider)]" />
                  <DropdownMenuItem
                    onClick={() => {
                      setInlineFormType(null);
                      setActiveNavTab("profil");
                    }}
                    className="min-h-10 px-2.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-medium text-[var(--ds-fg)] hover:bg-[var(--color-soft-accent)] focus:bg-[var(--color-soft-accent)] cursor-pointer gap-2.5"
                  >
                    <UserIcon aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
                    <span>Profil Saya</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setPwDialogOpen(true)}
                    className="min-h-10 px-2.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-medium text-[var(--ds-fg)] hover:bg-[var(--color-soft-accent)] focus:bg-[var(--color-soft-accent)] cursor-pointer gap-2.5"
                  >
                    <Key aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)]" />
                    <span>Ganti Password</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-[var(--color-divider)]" />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={handleLogout}
                    className="min-h-10 px-2.5 py-2 rounded-[var(--radius-sm)] text-[13px] font-semibold text-[var(--color-error)] hover:bg-[var(--color-error-bg)] focus:bg-[var(--color-error-bg)] cursor-pointer gap-2.5"
                  >
                    <LogOut aria-hidden="true" className="w-4 h-4" />
                    <span>Keluar dari Portal</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <div className={cn("portal-body w-full max-w-[1720px] mx-auto flex flex-col lg:flex-row print:p-0 print:m-0 print:block print:max-w-none", printLeaveData && "print:hidden")}>
          {mobileMenuOpen && (
            <div id="portal-mobile-nav" className="lg:hidden bg-[var(--color-sidebar)] border-b border-[var(--ds-border-subtle)] p-4 print:hidden">
              <PortalProfileSidebar
                user={data.user}
                employee={data.employee}
                activeNavTab={activeNavTab}
                onSelectNavTab={(navTab) => {
                  setInlineFormType(null);
                  setActiveNavTab(navTab);
                  setMobileMenuOpen(false);
                }}
                pinjamanCount={data.my_assets.length}
                assetCount={filteredMyAssets.length}
                suratTugasCount={suratTugas.length}
                leaveCount={myLeaveRequests.length}
                onOpenInlineReport={(type) => {
                  setInlineFormType(type);
                  setMobileMenuOpen(false);
                }}
                isInlineReportOpen={inlineFormType !== null}
                photoVersion={photoVersion}
              />
            </div>
          )}

          <div className="portal-sidebar-col hidden lg:flex shrink-0 bg-[var(--color-sidebar)] border-r border-[var(--ds-border-subtle)] print:hidden">
            <div className="portal-sidebar-sticky sticky top-[var(--portal-header-h)] self-start max-h-[calc(100dvh-var(--portal-header-h))] w-full p-4 flex flex-col min-h-0">
              <PortalProfileSidebar
                user={data.user}
                employee={data.employee}
                activeNavTab={activeNavTab}
                onSelectNavTab={(navTab) => {
                  setInlineFormType(null);
                  setActiveNavTab(navTab);
                }}
                pinjamanCount={data.my_assets.length}
                assetCount={filteredMyAssets.length}
                suratTugasCount={suratTugas.length}
                leaveCount={myLeaveRequests.length}
                onOpenInlineReport={(type) => setInlineFormType(type)}
                isInlineReportOpen={inlineFormType !== null}
                photoVersion={photoVersion}
                className="flex-1 min-h-0"
              />
            </div>
          </div>

          <div className="flex-1 min-w-0 p-4 sm:p-5 lg:p-6 flex flex-col xl:flex-row items-start gap-5 print:p-0 print:m-0 print:block">
            <main className="portal-main-container flex-1 min-w-0 w-full space-y-4 sm:space-y-5 print:m-0 print:p-0 print:space-y-0 print:block">
              <EmailConnectDialog
                currentEmail={data.user.email}
                isVerified={Boolean(data.user.email_verified_at)}
                initialCooldown={data.user.email_cooldown_remaining || 0}
                onSuccess={fetchDashboard}
                open={emailDialogOpen}
                onOpenChange={setEmailDialogOpen}
                showBanner={activeNavTab === "dashboard" && !inlineFormType}
              />
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={inlineFormType ? `inline-${inlineFormType}` : `tab-${activeNavTab}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full space-y-4 sm:space-y-5"
                >
                  {inlineFormType === "general" ? (
                    <GeneralReportInlineForm
                      onBack={() => {
                        setInlineFormType(null);
                        setActiveNavTab("dashboard");
                      }}
                    />
                  ) : inlineFormType === "smart_patrol" ? (
                    <SmartPatrolInlineForm
                      onBack={() => {
                        setInlineFormType(null);
                        setActiveNavTab("dashboard");
                      }}
                    />
                  ) : activeNavTab === "dashboard" ? (
                    <div className="space-y-4 sm:space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
                        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--ds-fg)] leading-tight">
                          Dashboard
                        </h1>
                        <p className="text-[13px] text-[var(--ds-fg-muted)] tabular-nums">
                          {formattedToday}
                        </p>
                      </div>

                      <PortalHeaderBanner
                        displayName={displayName}
                        onOpenVisum={() => {
                          setInlineFormType(null);
                          setActiveNavTab("visum");
                        }}
                        onOpenKalkulator={() => {
                          setInlineFormType(null);
                          setActiveNavTab("kalkulator_dinas");
                        }}
                      />

                      <PortalQuickStats
                        rank={data.employee?.rank}
                        activeSuratTugasCount={suratTugas.length}
                        myAssetsCount={filteredMyAssets.length}
                        leaveBalance={myLeaveBalance}
                        leaveBalanceUnavailable={leaveBalanceUnavailable}
                        year={currentYear}
                        onSelectTab={(t) => setActiveNavTab(t)}
                        isMmp={isMmp}
                        isSuperAdminMode={isSuperAdminMode}
                        authorizedModuleCount={moduleCards.length}
                        roleLabel="Super Admin"
                      />

                      {moduleCards.length > 0 && (
                        <section aria-labelledby="portal-modules-heading">
                          <div className="flex items-center justify-between gap-3 mb-3">
                            <h2 id="portal-modules-heading" className="text-base font-semibold text-[var(--ds-fg)]">
                              Modul sistem
                            </h2>
                            <span className="text-xs font-medium text-[var(--ds-fg-muted)] tabular-nums">
                              {moduleCards.length} modul aktif
                            </span>
                          </div>

                          {moduleCards.length >= 4 ? (
                            <div className="portal-module-grid items-stretch">
                              {moduleCards.map((mod) => (
                                <Link
                                  key={mod.key}
                                  href={mod.href}
                                  className="group bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-3.5 min-h-[96px] shadow-[var(--shadow-sm)] hover:border-[var(--ds-accent-fg)]/45 hover:bg-[var(--color-sidebar)] transition-colors duration-150 flex flex-col justify-between gap-2.5 h-full cursor-pointer"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--color-soft-accent)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                                      <mod.icon aria-hidden="true" className="w-[18px] h-[18px]" />
                                    </div>
                                    <ArrowUpRight
                                      aria-hidden="true"
                                      className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors duration-150 shrink-0"
                                    />
                                  </div>
                                  <div className="space-y-0.5 min-w-0">
                                    <p className="text-sm font-semibold text-[var(--ds-fg)] group-hover:text-[var(--ds-accent-fg)] transition-colors leading-snug truncate">
                                      {mod.label}
                                    </p>
                                    <p className="text-xs text-[var(--ds-fg-muted)] leading-snug truncate">
                                      {mod.desc}
                                    </p>
                                  </div>
                                </Link>
                              ))}
                            </div>
                          ) : (
                            <div className="space-y-3.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                {moduleCards.map((mod) => (
                                  <Link
                                    key={mod.key}
                                    href={mod.href}
                                    className="group bg-[var(--ds-surface)] rounded-[var(--radius-lg)] border border-[var(--ds-border-subtle)] p-3.5 min-h-[92px] shadow-[var(--shadow-sm)] hover:border-[var(--ds-accent-fg)]/45 hover:bg-[var(--color-sidebar)] transition-colors duration-150 flex items-center gap-3 cursor-pointer"
                                  >
                                    <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--color-soft-accent)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                                      <mod.icon aria-hidden="true" className="w-[18px] h-[18px]" />
                                    </div>
                                    <div className="space-y-0.5 min-w-0 flex-1">
                                      <p className="text-sm font-semibold text-[var(--ds-fg)] group-hover:text-[var(--ds-accent-fg)] transition-colors leading-snug">
                                        {mod.label}
                                      </p>
                                      <p className="text-xs text-[var(--ds-fg-muted)] leading-snug">
                                        {mod.desc}
                                      </p>
                                    </div>
                                    <ArrowUpRight
                                      aria-hidden="true"
                                      className="w-4 h-4 text-[var(--color-text-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors duration-150 shrink-0"
                                    />
                                  </Link>
                                ))}
                              </div>

                              <div className="rounded-[var(--radius-lg)] border border-[var(--ds-accent-soft-border)] bg-[var(--color-soft-accent)] p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                                <div className="flex items-start gap-3">
                                  <div className="p-2 rounded-[var(--radius-sm)] bg-[var(--ds-surface)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)] shrink-0 mt-0.5">
                                    <ShieldCheck aria-hidden="true" className="w-4 h-4" />
                                  </div>
                                  <div>
                                    <p className="text-[13px] font-semibold text-[var(--ds-fg)]">
                                      Butuh hak akses ke modul lain?
                                    </p>
                                    <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5 max-w-md leading-relaxed">
                                      Hak akses aplikasi Keuangan, BMN, atau Persuratan dikelola berbasis penugasan staf. Ajukan izin ke Subbag Tata Usaha.
                                    </p>
                                  </div>
                                </div>
                                <a
                                  href="mailto:tu.bksdakaltim@ksdae.go.id?subject=Permohonan%20Akses%20Modul%20SuperApp"
                                  className="shrink-0 h-9 min-h-9 inline-flex items-center gap-2 px-3.5 rounded-[var(--radius-md)] text-[13px] font-semibold bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] shadow-[var(--shadow-sm)] transition-colors duration-150"
                                >
                                  <Mail aria-hidden="true" className="w-4 h-4" />
                                  <span>Ajukan ke TU</span>
                                </a>
                              </div>
                            </div>
                          )}
                        </section>
                      )}
                    </div>
                  ) : activeNavTab === "profil" ? (
                    <PortalProfileView
                      user={data.user}
                      employee={data.employee}
                      photoVersion={photoVersion}
                      onPhotoUpdated={() => setPhotoVersion((v) => v + 1)}
                      onRefreshDashboard={fetchDashboard}
                      onOpenChangePassword={() => setPwDialogOpen(true)}
                      onOpenEmailVerification={() => setEmailDialogOpen(true)}
                      onLogout={handleLogout}
                    />
                  ) : activeNavTab === "pinjaman" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)]">
                      <ActiveLoansTab
                        assets={data.my_assets as BorrowedAssetItem[]}
                        highlightedId={highlightedLoanId}
                        viewMode={loanViewMode}
                        setViewMode={(mode) => {
                          setLoanViewToggled(true);
                          setLoanViewMode(mode);
                        }}
                      />
                    </div>
                  ) : activeNavTab === "aset" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)]">
                      <MyAssetsTab
                        assetsLoading={assetsLoading}
                        error={assetsError}
                        onRetry={fetchAssets}
                        filteredMyAssets={filteredMyAssets as AssetItem[]}
                        highlightedId={highlightedAssetId}
                        assetViewMode={assetViewMode}
                        setAssetViewMode={(mode) => {
                          setAssetViewToggled(true);
                          setAssetViewMode(mode);
                        }}
                      />
                    </div>
                  ) : activeNavTab === "surat_tugas" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)]">
                      <SuratTugasTab
                        stLoading={stLoading}
                        error={stError}
                        onRetry={() => fetchSuratTugas()}
                        suratTugas={suratTugas}
                        fetchSTDetail={fetchSTDetail}
                        stDetailLoading={stDetailLoading}
                        onOpenReportModal={(type) => setInlineFormType(type)}
                        onOpenKalkulator={(stId) => {
                          setInlineFormType(null);
                          setActiveKalkulatorStId(stId);
                          setActiveNavTab("kalkulator_dinas");
                        }}
                      />
                    </div>
                  ) : activeNavTab === "cuti" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)]">
                      <MyLeaveTab
                        myLeaveRequests={myLeaveRequests}
                        error={leaveError}
                        onRetry={fetchMyLeaveRequests}
                        activeLeaveId={activeLeaveId}
                        onOpenLeaveDialog={() => setLeaveDialogOpen(true)}
                        onCancelLeave={async (id) => {
                          if (!confirm("Apakah Anda yakin ingin membatalkan permohonan cuti ini?")) return;
                          try {
                            await api.delete(`/me/leave-requests/${id}`);
                            toast.success("Permohonan cuti berhasil dibatalkan.");
                            fetchMyLeaveRequests();
                          } catch (error: unknown) {
                            const err = error as { response?: { data?: { message?: string } } };
                            toast.error(err.response?.data?.message || "Gagal membatalkan permohonan cuti.");
                          }
                        }}
                        onPrintLeave={handlePrintLeave}
                        onConsumeActiveLeave={consumeActiveLeave}
                        onLeaveUnavailable={handleLeaveUnavailable}
                      />
                    </div>
                  ) : activeNavTab === "visum" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)] p-4 md:p-6">
                      <VisumSpdTab isPortal={true} suratTugasList={suratTugas} />
                    </div>
                  ) : activeNavTab === "kalkulator_dinas" ? (
                    <div className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] overflow-hidden shadow-[var(--shadow-sm)] p-4 md:p-6 print:p-0 print:border-none print:shadow-none print:bg-transparent print:rounded-none">
                      <KalkulatorDinasTab
                        suratTugasList={suratTugas}
                        currentUserName={displayName}
                        initialSelectedStId={activeKalkulatorStId}
                      />
                    </div>
                  ) : null}
                </motion.div>
              </AnimatePresence>
            </main>

            {showRightPanel && (
              <div className="w-full xl:w-[280px] 2xl:w-[292px] shrink-0 print:hidden">
                <PortalInfoSidebar onOpenReport={() => setInlineFormType("general")} />
              </div>
            )}
          </div>
        </div>

        <footer className="border-t border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] py-3 px-4 sm:px-6 print:hidden">
          <div className="max-w-[1720px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--ds-fg-muted)]">
            <span className="tabular-nums">© {currentYear} Balai Konservasi Sumber Daya Alam Kalimantan Timur</span>
            <span>Kementerian Kehutanan Republik Indonesia</span>
          </div>
        </footer>

        <ChangePasswordModal
          open={pwDialogOpen}
          onClose={() => setPwDialogOpen(false)}
        />

        <LeaveRequestDialog
          open={leaveDialogOpen}
          onClose={() => setLeaveDialogOpen(false)}
          onSuccess={() => fetchMyLeaveRequests()}
        />

        {printLeaveData && (
          <div className="hidden print:block">
            <FormulirCutiPrint data={printLeaveData} />
          </div>
        )}

        {stPreviewOpen && stDetail && (
          <SuratTugasLetterPreview
            data={stDetail}
            onClose={() => setStPreviewOpen(false)}
          />
        )}

        <MandatoryChangePasswordModal
          open={forcePasswordChangeOpen}
          onLogout={handleLogout}
          onSuccess={() => {
            setForcePasswordChangeOpen(false);
            setSecurityGateReason(null);
            clearGetCache();
          }}
        />
        <TwoFactorSetupModal
          open={setup2FaOpen}
          isMandatory={securityGateReason === "must_setup_2fa"}
          onLogout={handleLogout}
          onOpenChange={(nextOpen) => {
            if (securityGateReason === "must_setup_2fa" && !nextOpen) return;
            setSetup2FaOpen(nextOpen);
          }}
          onSuccess={() => {
            setSetup2FaOpen(false);
            setSecurityGateReason(null);
            setLoading(true);
            clearGetCache();
            window.history.replaceState({}, document.title, window.location.pathname);
            fetchDashboard();
          }}
        />
      </div>
    </MotionConfig>
  );
}

export default function PersonalDashboard() {
  const { user } = useAuth();
  return (
    <RouteGuard>
      <PortalContent key={user?.id ?? "guest"} />
    </RouteGuard>
  );
}
