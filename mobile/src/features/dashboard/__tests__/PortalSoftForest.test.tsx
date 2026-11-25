/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import { Image, StyleSheet } from "react-native";
import { ThemeProvider } from "@/theme/ThemeContext";
import { PortalDashboardScreen } from "../PortalDashboardScreen";
import { useAuth } from "@/features/auth/AuthProvider";
import { usePortalData } from "../usePortalData";
import { usePortalNotifications } from "../PortalNotifications";

jest.mock("@react-navigation/native", () => ({
  useFocusEffect: jest.fn(),
  useIsFocused: jest.fn(() => true),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: (props: any) => require("react").createElement("Ionicons", props),
}));

jest.mock("@/components/BmnPhotoImage", () => ({
  BmnPhotoImage: (props: any) => require("react").createElement("BmnPhotoImage", props),
}));

jest.mock("@/components/motion/AnimateUi", () => ({
  AnimateUiScreen: ({ children, style }: any) => require("react").createElement("View", { style }, children),
}));

jest.mock("@/features/auth/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("../usePortalData", () => ({
  usePortalData: jest.fn(),
}));

jest.mock("../PortalNotifications", () => ({
  PortalNotifications: () => null,
  usePortalNotifications: jest.fn(),
}));

jest.mock("@/features/profile/ChangePasswordModal", () => ({
  ChangePasswordModal: () => null,
}));

jest.mock("@/features/profile/ProfileSettingsModal", () => ({
  ProfileSettingsModal: () => null,
}));

jest.mock("@/components/PratinjauSuratTugasModal", () => ({
  PratinjauSuratTugasModal: () => null,
}));

jest.mock("@/components/FormulirCutiPrintModal", () => ({
  FormulirCutiPrintModal: () => null,
}));

jest.mock("../FormulirCutiModal", () => ({
  FormulirCutiModal: (props: any) =>
    props.visible ? require("react").createElement("View", { testID: "formulir-cuti-modal-open" }) : null,
}));

jest.mock("../PortalLeaveModals", () => ({
  PortalLeaveCancelModal: () => null,
  PortalLeaveScanModal: () => null,
}));

function collectText(node: any): string {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (node.children) return node.children.map(collectText).join(" ");
  return "";
}

function renderPortal() {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <ThemeProvider>
        <PortalDashboardScreen onNavigateToModule={jest.fn()} />
      </ThemeProvider>
    );
  });
  return tree;
}

describe("Portal Pegawai Mobile — Soft Forest Rounded Workspace", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (usePortalNotifications as jest.Mock).mockReturnValue({
      items: [],
      unread: 2,
      loading: false,
      error: "",
      refresh: jest.fn().mockResolvedValue(undefined),
      markRead: jest.fn().mockResolvedValue(true),
    });
  });

  it("renders Pegawai Personal First Header without logos, 28px Rounded Top Body, grouped metrics, 4 modules, active duty and local overdue alert", () => {
    const employee = {
      id: 10,
      nip: "199508172020121001",
      name: "Dr. Ir. Tegar Anugrah Pratama, S.Kom., M.Si.",
      position: "Pranata Komputer Terampil Subbagian Tata Usaha",
      department: "Subbagian Tata Usaha Balai KSDA Kaltim",
      rank: "Pengatur (II/c)",
      is_active: true,
    };

    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 1,
        name: employee.name,
        username: employee.nip,
        role: "user",
        access_modules: ["kepegawaian", "bmn", "surat", "keuangan"],
        employee,
      },
      employee,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });

    (usePortalData as jest.Mock).mockReturnValue({
      myStList: [
        {
          id: 99,
          status: "approved",
          nomor_surat: "ST.245/K.18/TU/KSA.01.01/B/11/2026",
          maksud_tujuan: "Inventarisasi BMN dan monitoring aset kawasan",
          tanggal_mulai: "2026-11-28",
          tanggal_selesai: "2026-11-30",
          tempat_tujuan: "Berau",
          sumber_dana: "dipa",
        },
      ],
      leaveRequests: [],
      leaveBalance: { sisa_cuti_tersedia: 8, hak_cuti_n: 12 },
      canFetchLeaveBalance: true,
      myAssetsList: [{ id: 1, nama_barang: "Monitor" }],
      activeLoansList: [
        {
          id: 501,
          loan_id: 12,
          nama_barang: "Laptop",
          merk_tipe: "Asus Zenbook Flip 13 OLED",
          nup: "3",
          kode_barang: "3100102002",
          status: "terlambat",
          loan_date: "2026-11-01",
          due_date: "2026-11-07",
        },
      ],
      loanCheckNowTs: new Date("2026-11-24T12:00:00Z").getTime(),
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();
    const header = tree.root.findByProps({ testID: "portal-header" });
    const headerFlat = StyleSheet.flatten(header.props.style);
    expect(headerFlat.backgroundColor).toBe("#B4CDBE");
    expect(headerFlat.borderRadius).toBe(0);
    expect(header.findAllByType(Image)).toHaveLength(0);

    // Compact Personal Header + Integrated Identity Card inside Beranda header
    const welcomeRow = header.findByProps({ testID: "portal-welcome" });
    expect(header.findByProps({ testID: "portal-home-avatar" })).toBeTruthy();
    const identityCard = header.findByProps({ testID: "portal-identity-card" });
    expect(StyleSheet.flatten(identityCard.props.style).backgroundColor).toBe("#EFF5EF");

    const welcomeText = collectText(welcomeRow.children);
    expect(welcomeText).toContain("Dr. Ir. Tegar Anugrah Pratama, S.Kom., M.Si.");
    expect(welcomeText).not.toContain("Dr. Ir. Tegar Anugrah Pratama, S.Kom., M.Si.!");
    expect(welcomeText).not.toContain("Pranata Komputer Terampil Subbagian Tata Usaha");

    const identityText = collectText(identityCard.children);
    expect(identityCard.findByProps({ testID: "portal-identity-profile-icon" })).toBeTruthy();
    expect(identityText).toContain("NIP / Username");
    expect(identityText).toContain("199508172020121001");
    expect(identityText).toContain("Pranata Komputer Terampil Subbagian Tata Usaha");
    expect(identityText).toContain("Pengatur · II/c");

    const fullText = collectText(tree.toJSON());

    expect(fullText).not.toContain("Kementerian Kehutanan");
    expect(fullText).not.toContain("Portal Pegawai");
    expect(fullText).not.toContain("Kalkulator Dinas");
    expect(fullText).not.toContain("Buat Visum SPD");

    const body = tree.root.findByProps({ testID: "portal-body" });
    const bodyFlat = StyleSheet.flatten(body.props.style);
    expect(bodyFlat.backgroundColor).toBe("#EDF3EF");
    expect(bodyFlat.borderTopLeftRadius).toBe(28);
    expect(bodyFlat.borderTopRightRadius).toBe(28);

    const statsCard = tree.root.findByProps({ testID: "portal-quick-stats" });
    const statsText = collectText(tree.toJSON());
    expect(statsText).toContain("Ringkasan saya");
    expect(statsText).toContain("Sisa cuti");
    expect(statsText).toContain("Surat tugas");
    expect(statsText).toContain("Aset saya");
    expect(statsCard).toBeTruthy();

    expect(tree.root.findByProps({ testID: "portal-module-tile-kepegawaian" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-module-tile-bmn" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-module-tile-surat" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-module-tile-keuangan" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "portal-module-tile-drive" })).toHaveLength(0);

    const dutyCard = tree.root.findByProps({ testID: "portal-active-duty-card" });
    expect(dutyCard).toBeTruthy();
    expect(fullText).toContain("Inventarisasi BMN dan monitoring aset kawasan");
    expect(fullText).toContain("ST.245/K.18/TU/KSA.01.01/B/11/2026");

    const loanCard = tree.root.findByProps({ testID: "portal-active-loan-card" });
    expect(StyleSheet.flatten(loanCard.props.style).borderColor).toBe("#D8E3DA");

    const overdueAlert = tree.root.findByProps({ testID: "portal-loan-overdue-alert" });
    const overdueFlat = StyleSheet.flatten(overdueAlert.props.style);
    expect(overdueFlat.backgroundColor).toBe("#FBEEEF");
    expect(fullText).toContain("Pengembalian terlambat");
    expect(fullText).toContain("Segera lakukan pengembalian barang.");

    // Dark mode toggle updates header, identity card, avatar, FAB, and body to Deep Forest Identity
    act(() => {
      tree.root.findByProps({ testID: "portal-theme-toggle" }).props.onPress();
    });
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-header" }).props.style).backgroundColor).toBe("#233F34");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-identity-card" }).props.style).backgroundColor).toBe("#304D40");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-home-avatar" }).props.style).backgroundColor).toBe("#52755E");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-body" }).props.style).backgroundColor).toBe("#141F19");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-nav-fab" }).props.style).backgroundColor).toBe("#A5CFB4");

    // Tapping Beranda Identity Card navigates cleanly to Profil Saya
    act(() => {
      tree.root.findByProps({ testID: "portal-identity-card" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "portal-profile-identity" })).toBeTruthy();

    act(() => tree.unmount());

    // Valid employee photo renders avatar image inside Beranda header without inline upload button and falls back cleanly on error
    const empWithPhoto = { ...employee, photo: "https://dummy.example.test/avatar/tegar.jpg" };
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 1,
        name: empWithPhoto.name,
        username: empWithPhoto.nip,
        role: "user",
        access_modules: ["kepegawaian", "bmn"],
        employee: empWithPhoto,
      },
      employee: empWithPhoto,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });
    const photoTree = renderPortal();
    const homeHeader = photoTree.root.findByProps({ testID: "portal-header" });
    expect(homeHeader.findByProps({ testID: "portal-home-avatar-img" })).toBeTruthy();
    expect(homeHeader.findAllByProps({ testID: "portal-profile-change-photo" })).toHaveLength(0);
    act(() => {
      homeHeader.findByProps({ testID: "portal-home-avatar-img" }).props.onError();
    });
    expect(collectText(photoTree.root.findByProps({ testID: "portal-home-avatar" }).children)).toContain("TA");
    act(() => photoTree.unmount());
  });

  it("renders Super Admin 8 modules as 2-column soft tiles with compact account identity card and without fabricated metrics", () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 2,
        name: "Administrator Utama",
        username: "superadmin",
        role: "super_admin",
        access_modules: [],
        employee: null,
      },
      employee: null,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });

    (usePortalData as jest.Mock).mockReturnValue({
      myStList: [],
      leaveRequests: [],
      leaveBalance: null,
      canFetchLeaveBalance: false,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      stStatus: "ready",
      loansStatus: "ready",
      assetsStatus: "ready",
      leaveRequestsStatus: "ready",
      leaveBalanceStatus: "ready",
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();
    const header = tree.root.findByProps({ testID: "portal-header" });
    const identityCard = header.findByProps({ testID: "portal-identity-card" });
    const cardText = collectText(identityCard.children);
    expect(cardText).toContain("Username");
    expect(cardText).toContain("superadmin");
    expect(cardText).toContain("Super Admin");
    expect(cardText).not.toContain("NIP / Username");

    const text = collectText(tree.toJSON());

    expect(text).toContain("Administrator Utama");
    expect(text).not.toContain("Administrator Utama!");
    expect(text).toContain("Super Admin");
    expect(text).toContain("8 tersedia");
    expect(tree.root.findByProps({ testID: "portal-admin-module-grid" })).toBeTruthy();
    expect(text).toContain("SDM & administrasi");
    expect(text).toContain("Administrasi keuangan");
    expect(text).toContain("Pengelolaan aset");
    expect(text).toContain("Stok & inventaris");
    expect(text).toContain("Pelaporan kegiatan");
    expect(text).toContain("Pengelolaan konten");
    expect(text).toContain("Surat & disposisi");
    expect(text).toContain("Penyimpanan berkas");
    expect(tree.root.findAllByProps({ testID: "portal-quick-stats" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-grouped-activity-empty" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-duty-card" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-duty-empty" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-loan-card" })).toHaveLength(0);

    for (const key of ["kepegawaian", "keuangan", "bmn", "inventory", "dereporting", "cms", "surat", "drive"]) {
      const tile = tree.root.findByProps({ testID: `portal-module-tile-${key}` });
      expect(tile).toBeTruthy();
    }

    act(() => tree.unmount());
  });

  it("handles Adaptive Activity states (Grouped Empty State, partial activity, loading, error)", () => {
    const employee = {
      id: 12,
      nip: "199203032018011003",
      name: "Budi Santoso",
      position: "Pengendali Ekosistem Hutan",
      department: "SKW II",
      rank: "Penata Muda (III/a)",
      is_active: true,
    };

    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 4,
        name: employee.name,
        username: employee.nip,
        role: "user",
        access_modules: ["kepegawaian", "bmn", "surat", "drive"],
        employee,
      },
      employee,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });

    const baseData = {
      myStList: [],
      leaveRequests: [],
      leaveBalance: { sisa_cuti_tersedia: 8, hak_cuti_n: 12 },
      canFetchLeaveBalance: true,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      assetsStatus: "ready" as const,
      leaveRequestsStatus: "ready" as const,
      leaveBalanceStatus: "ready" as const,
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    };

    // Loading state: must NOT claim empty
    (usePortalData as jest.Mock).mockReturnValue({
      ...baseData,
      stStatus: "loading",
      loansStatus: "loading",
    });
    const loadingTree = renderPortal();
    expect(loadingTree.root.findByProps({ testID: "portal-activity-loading" })).toBeTruthy();
    expect(collectText(loadingTree.toJSON())).not.toContain("Tidak ada penugasan aktif");
    expect(collectText(loadingTree.toJSON())).not.toContain("Tidak ada pinjaman berjalan");
    act(() => loadingTree.unmount());

    // Error state: must show error + retry, NOT empty
    (usePortalData as jest.Mock).mockReturnValue({
      ...baseData,
      stStatus: "error",
      loansStatus: "error",
    });
    const errorTree = renderPortal();
    expect(errorTree.root.findByProps({ testID: "portal-activity-error" })).toBeTruthy();
    expect(errorTree.root.findByProps({ testID: "portal-activity-error-retry" })).toBeTruthy();
    expect(collectText(errorTree.toJSON())).not.toContain("Tidak ada penugasan aktif");
    act(() => errorTree.unmount());

    // Case A: Both loaded & empty -> Grouped Empty State ("Aktivitas saya")
    (usePortalData as jest.Mock).mockReturnValue({
      ...baseData,
      stStatus: "ready",
      loansStatus: "ready",
    });
    const emptyTree = renderPortal();
    expect(emptyTree.root.findByProps({ testID: "portal-grouped-activity-empty" })).toBeTruthy();
    expect(emptyTree.root.findByProps({ testID: "portal-active-duty-empty" })).toBeTruthy();
    expect(emptyTree.root.findByProps({ testID: "portal-active-loan-empty" })).toBeTruthy();
    const emptyText = collectText(emptyTree.toJSON());
    expect(emptyText).toContain("Aktivitas saya");
    expect(emptyText).toContain("Tidak ada penugasan aktif");
    expect(emptyText).toContain("Tidak ada pinjaman berjalan");
    act(() => emptyTree.unmount());

    // Case C: Duty empty, loan active -> compact empty duty + full loan card
    (usePortalData as jest.Mock).mockReturnValue({
      ...baseData,
      stStatus: "ready",
      loansStatus: "ready",
      activeLoansList: [
        { id: 77, nama_barang: "GPS Garmin", nup: "1", kode_barang: "305010", status: "dipinjam", loan_date: "2026-11-20", due_date: "2026-11-29" },
      ],
    });
    const loanOnlyTree = renderPortal();
    expect(loanOnlyTree.root.findAllByProps({ testID: "portal-grouped-activity-empty" })).toHaveLength(0);
    expect(loanOnlyTree.root.findByProps({ testID: "portal-active-duty-empty" })).toBeTruthy();
    expect(loanOnlyTree.root.findByProps({ testID: "portal-active-loan-card" })).toBeTruthy();
    act(() => loanOnlyTree.unmount());
  });

  it("applies Soft Sage Rounded Workspace to Tugas/Layanan/Aset/Cuti including Two-Line Segments and Split Identity Profile", () => {
    const employee = {
      id: 11,
      nip: "199001012015031002",
      name: "Siti Rahma",
      position: "Polisi Kehutanan",
      department: "Seksi Konservasi Wilayah I",
      rank: "Penata Muda (III/a)",
      email: "siti@example.test",
      phone: "08123456789",
      is_active: true,
    };

    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 3,
        name: employee.name,
        username: employee.nip,
        role: "user",
        access_modules: ["kepegawaian", "bmn"],
        employee,
      },
      employee,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });

    (usePortalData as jest.Mock).mockReturnValue({
      myStList: [
        {
          id: 91,
          status: "approved",
          nomor_surat: "ST.101/K.18/2026",
          maksud_tujuan: "Patroli kawasan",
          tanggal_mulai: "2026-11-24",
          tanggal_selesai: "2026-11-26",
          tempat_tujuan: "Berau",
          sumber_dana: "dipa",
        },
      ],
      leaveRequests: [
        {
          id: 1,
          jenis_cuti: "Cuti Tahunan",
          status: "PENGAJUAN",
          jumlah_hari: 1,
          tanggal_mulai: "2026-11-19",
          tanggal_selesai: "2026-11-19",
          alasan_cuti: "Keperluan pribadi",
          tanggal_pengajuan: "2026-11-18",
        },
        {
          id: 2,
          jenis_cuti: "Cuti Tahunan",
          status: "DISETUJUI",
          nomor_pengajuan: "SI.607/K.18/2026",
          jumlah_hari: 3,
          tanggal_mulai: "2026-11-11",
          tanggal_selesai: "2026-11-13",
          alasan_cuti: "Keluarga menikah",
          catatan_atasan: "Sisa cuti 8 hari.",
          tanggal_pengajuan: "2026-11-10",
        },
      ],
      leaveBalance: {
        sisa_cuti_tersedia: 8,
        hak_cuti_n: 12,
        hak_n1_diakui: 0,
        cuti_terpakai_n0: 4,
        pending_cuti_tahunan: 1,
      },
      canFetchLeaveBalance: true,
      myAssetsList: [
        {
          id: 201,
          nama_barang: "Sepeda Motor",
          merk_tipe: "Honda Vario 125",
          no_polisi: "KT 6630 BZ",
          kode_barang: "3020104001",
          nup: "27",
          jenis_bmn: "Alat angkutan bermotor",
          kondisi: "Baik",
          kategori: "kendaraan",
        },
      ],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      stStatus: "ready",
      loansStatus: "ready",
      assetsStatus: "ready",
      leaveRequestsStatus: "ready",
      leaveBalanceStatus: "ready",
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();

    // 1. Surat Tugas Saya: Refined Sage header + 28px rounded body + Individual Metric Segments
    act(() => {
      tree.root.findByProps({ testID: "portal-nav-surattugas" }).props.onPress();
    });
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-header" }).props.style).backgroundColor).toBe("#B4CDBE");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-body" }).props.style).borderTopLeftRadius).toBe(28);
    const stSegments = tree.root.findByProps({ testID: "portal-st-segments", accessibilityRole: "tablist" });
    expect(stSegments).toBeTruthy();
    expect(StyleSheet.flatten(stSegments.props.style).backgroundColor).toBeUndefined();
    const allFilterSeg = tree.root.findByProps({ testID: "portal-st-filter-all" });
    const pendingFilterSeg = tree.root.findByProps({ testID: "portal-st-filter-pending" });
    expect(StyleSheet.flatten(allFilterSeg.props.style).backgroundColor).toBe("#214F38");
    expect(StyleSheet.flatten(pendingFilterSeg.props.style).backgroundColor).toBe("#FFFFFF");
    expect(StyleSheet.flatten(pendingFilterSeg.props.style).borderColor).toBe("#D8E3DA");
    expect(collectText(allFilterSeg).trim()).toBe("Semua 1");
    const tugasText = collectText(tree.toJSON());
    expect(tugasText).toContain("Surat Tugas Saya");
    expect(tugasText).toContain("Semua");
    expect(tugasText).toContain("Pengajuan");
    expect(tugasText).toContain("Berjalan");
    expect(tugasText).toContain("Selesai");
    expect(tugasText).not.toContain("Semua (1)");
    expect(tugasText).not.toContain("Kementerian Kehutanan Republik Indonesia");

    // Completed empty state shows filter-specific text
    act(() => {
      tree.root.findByProps({ testID: "portal-st-filter-completed" }).props.onPress();
    });
    expect(collectText(tree.toJSON())).toContain("Belum ada surat tugas selesai");

    // 2. Layanan Terpadu ASN: grouped lists without repetitive badges
    act(() => {
      tree.root.findByProps({ testID: "portal-nav-layanan" }).props.onPress();
    });
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-header" }).props.style).backgroundColor).toBe("#B4CDBE");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-body" }).props.style).borderTopLeftRadius).toBe(28);
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-services-helpdesk" }).props.style).backgroundColor).toBe("#DCE9DF");
    expect(tree.root.findByProps({ testID: "portal-services-assets-group" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-services-admin-group" })).toBeTruthy();
    const layananText = collectText(tree.toJSON());
    expect(layananText).toContain("Aset & inventaris");
    expect(layananText).toContain("Administrasi kedinasan");
    expect(layananText).toContain("1 pengajuan dalam proses");
    expect(layananText).toContain("tu.bksdakaltim@ksdae.go.id");
    expect(layananText).not.toContain("Buka Daftar");
    expect(layananText).not.toContain("Hitung Estimasi (Modal)");
    expect(layananText).not.toContain("Buka Arsip Pertahun");

    // 3. Aset Saya: Two-line segmented control, List View default, toggle Grid works, empty loan message works
    act(() => {
      tree.root.findByProps({ testID: "portal-service-aset" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "portal-header-back" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "bmn-segmented-tabs", accessibilityRole: "tablist" })).toBeTruthy();
    expect(collectText(tree.root.findByProps({ testID: "bmn-segmented-tabs" }).children)).toContain("Aset Tetap");
    expect(collectText(tree.root.findByProps({ testID: "bmn-segmented-tabs" }).children)).toContain("Pinjaman Berjalan");
    expect(tree.root.findByProps({ testID: "bmn-list-container" })).toBeTruthy();
    expect(collectText(tree.toJSON())).toContain("Sepeda Motor");
    act(() => {
      tree.root.findByProps({ testID: "bmn-view-grid" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "bmn-grid-container" })).toBeTruthy();
    act(() => {
      tree.root.findByProps({ testID: "bmn-tab-pinjaman" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "bmn-empty-no-loans" })).toBeTruthy();

    // Navigate back -> menu -> Cuti
    act(() => {
      tree.root.findByProps({ testID: "portal-header-back" }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: "portal-service-cuti" }).props.onPress();
    });
    const quotaPanel = tree.root.findByProps({ testID: "leave-quota-panel" });
    expect(StyleSheet.flatten(quotaPanel.props.style).backgroundColor).toBe("#E5EEE3");
    const leaveYearSegments = tree.root.findByProps({ testID: "leave-year-segments", accessibilityRole: "tablist" });
    expect(leaveYearSegments).toBeTruthy();
    expect(collectText(tree.root.findByProps({ testID: "leave-year-filter-all" })).trim()).toBe("Semua 2");
    expect(collectText(tree.root.findByProps({ testID: "leave-year-filter-2026" })).trim()).toBe("2026 2");
    const progressBar = tree.root.findByProps({ testID: "leave-quota-progress" });
    expect(progressBar.props.accessibilityValue.now).toBe(67);
    const approvedBadge = tree.root.findByProps({ testID: "leave-status-badge-2" });
    expect(StyleSheet.flatten(approvedBadge.props.style).backgroundColor).toBe("#E8F3EA");

    // 4. Profil Saya uses Unified Rounded Workspace with Split Identity Profile (Alternative C)
    act(() => {
      tree.root.findByProps({ testID: "portal-nav-profile" }).props.onPress();
    });
    const profileHeader = tree.root.findByProps({ testID: "portal-header" });
    expect(StyleSheet.flatten(profileHeader.props.style).backgroundColor).toBe("#B4CDBE");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-body" }).props.style).borderTopLeftRadius).toBe(28);
    expect(profileHeader.findByProps({ testID: "portal-profile-identity" })).toBeTruthy();
    expect(profileHeader.findByProps({ testID: "portal-profile-change-photo" })).toBeTruthy();
    expect(profileHeader.findByProps({ testID: "portal-profile-status" })).toBeTruthy();
    const profileHeaderText = collectText(profileHeader.children);
    expect(profileHeaderText).toContain("Profil Saya");
    expect(profileHeaderText).toContain("Siti Rahma");
    expect(profileHeaderText).toContain("NIP 199001012015031002");
    expect(profileHeaderText).toContain("Pegawai aktif");
    expect(profileHeaderText).not.toContain("Ubah foto");
    expect(profileHeaderText).not.toContain("Polisi Kehutanan");
    expect(profileHeaderText).not.toContain("Penata Muda");
    expect(profileHeaderText).not.toContain("Seksi Konservasi Wilayah I");

    expect(tree.root.findAllByProps({ testID: "portal-profile-summary" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "portal-profile-employment-card" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-menu-employment" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-contact" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-history-group" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-settings-group" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-logout" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-institution" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "portal-profile-email-unverified" })).toHaveLength(0);

    const profileText = collectText(tree.toJSON());
    expect(profileText).toContain("Profil Saya");
    expect(profileText).toContain("SR");
    expect(profileText).toContain("Identitas kepegawaian");
    expect(profileText).toContain("Jabatan");
    expect(profileText).toContain("Polisi Kehutanan");
    expect(profileText).toContain("Pangkat / Golongan");
    expect(profileText).toContain("Penata Muda · III/a");
    expect(profileText).toContain("Unit kerja");
    expect(profileText).toContain("Seksi Konservasi Wilayah I");
    expect(profileText).toContain("Lihat detail kepegawaian");
    expect(profileText).not.toContain("Ubah foto");
    expect(profileText).not.toContain("Sisa cuti tahunan");
    expect(profileText).not.toContain("Aset & pinjaman");
    expect(profileText).toContain("Informasi kontak");
    expect(profileText).toContain("Riwayat administrasi");
    expect(profileText).toContain("Riwayat Surat Tugas & SPPD");
    expect(profileText).toContain("Riwayat Pengajuan Cuti Online");
    expect(profileText).not.toContain("Data kepegawaian");
    expect(profileText).toContain("Pengaturan akun");
    expect(profileText).toContain("Keamanan Akun & Ubah Kata Sandi");
    expect(profileText).toContain("Perbarui Data Profil");
    expect(profileText).toContain("Keluar Akun");
    expect(profileText).toContain("Balai Konservasi Sumber Daya Alam Kalimantan Timur");
    expect(profileText).toContain("Kementerian Kehutanan Republik Indonesia");

    // Navigation shortcuts from Riwayat administrasi & Detail kepegawaian work cleanly
    act(() => {
      tree.root.findByProps({ testID: "portal-profile-menu-cuti" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "leave-quota-panel" })).toBeTruthy();
    act(() => {
      tree.root.findByProps({ testID: "portal-nav-profile" }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: "portal-profile-menu-surattugas" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "portal-st-segments" })).toBeTruthy();

    act(() => tree.unmount());

    // Invalid/missing quota denominator must hide progress bar while keeping quota panel + Ajukan Cuti visible even on empty history
    (usePortalData as jest.Mock).mockReturnValue({
      myStList: [],
      leaveRequests: [],
      leaveBalance: null,
      canFetchLeaveBalance: true,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      stStatus: "ready",
      loansStatus: "ready",
      assetsStatus: "ready",
      leaveRequestsStatus: "ready",
      leaveBalanceStatus: "ready",
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });
    const emptyLeaveTree = renderPortal();
    act(() => {
      emptyLeaveTree.root.findByProps({ testID: "portal-nav-layanan" }).props.onPress();
    });
    act(() => {
      emptyLeaveTree.root.findByProps({ testID: "portal-service-cuti" }).props.onPress();
    });
    expect(emptyLeaveTree.root.findByProps({ testID: "leave-quota-panel" })).toBeTruthy();
    expect(emptyLeaveTree.root.findByProps({ testID: "leave-apply-btn" })).toBeTruthy();
    expect(emptyLeaveTree.root.findAllByProps({ testID: "leave-quota-progress" })).toHaveLength(0);
    expect(emptyLeaveTree.root.findByProps({ testID: "leave-list-empty" })).toBeTruthy();
    act(() => emptyLeaveTree.unmount());
  });

  it("renders role-aware Super Admin Split Identity Profile without fictitious employee metrics or personnel groups", () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 99,
        name: "Admin Utama Balai",
        username: "superadmin",
        email: "admin@example.test",
        role: "super_admin",
        is_active: true,
        access_modules: ["kepegawaian", "bmn", "surat", "keuangan"],
        employee: null,
        email_verified_at: null,
      },
      employee: null,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });
    (usePortalData as jest.Mock).mockReturnValue({
      myStList: [],
      leaveRequests: [],
      leaveBalance: null,
      canFetchLeaveBalance: false,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      stStatus: "ready",
      loansStatus: "ready",
      assetsStatus: "ready",
      leaveRequestsStatus: "ready",
      leaveBalanceStatus: "idle",
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();
    act(() => {
      tree.root.findByProps({ testID: "portal-nav-profile" }).props.onPress();
    });

    const header = tree.root.findByProps({ testID: "portal-header" });
    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe("#B4CDBE");
    expect(header.findByProps({ testID: "portal-profile-identity" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "portal-profile-change-photo" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-profile-summary" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-profile-employment-card" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-profile-history-group" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "portal-profile-contact" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-settings-group" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "portal-profile-email-unverified" })).toBeTruthy();

    const text = collectText(tree.toJSON());
    expect(text).toContain("Admin Utama Balai");
    expect(text).toContain("Username: superadmin");
    expect(text).toContain("Super Admin");
    expect(text).toContain("Akun aktif");
    expect(text).toContain("Informasi akun");
    expect(text).not.toContain("Identitas kepegawaian");
    expect(text).not.toContain("Riwayat administrasi");
    expect(text).not.toContain("Data kepegawaian");
    expect(text).not.toContain("Sisa cuti tahunan");
    expect(text).not.toContain("Aset & pinjaman");
    expect(text).not.toContain("0 aset");

    act(() => tree.unmount());
  });

  it("renders Soft Forest Action Sheet with Two Vertical Action Cards, Leave Quota states, permission awareness, and zero Tutup Menu", () => {
    const mockNavigate = jest.fn();
    const { AccessibilityInfo } = require("react-native");
    const reduceSpy = jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);

    const employee = {
      id: 12,
      nip: "199508172020121001",
      name: "Tegar Anugrah",
      position: "Pranata Komputer Terampil",
      department: "Subbagian Tata Usaha",
      rank: "Pengatur (II/c)",
      is_active: true,
    };

    const basePortalData = {
      myStList: [],
      leaveRequests: [],
      leaveBalance: { sisa_cuti_tersedia: 8, hak_cuti_n: 12 },
      canFetchLeaveBalance: true,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      stStatus: "ready",
      loansStatus: "ready",
      assetsStatus: "ready",
      leaveRequestsStatus: "ready",
      leaveBalanceStatus: "ready",
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    };

    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 1,
        name: employee.name,
        username: employee.nip,
        role: "user",
        access_modules: ["kepegawaian"],
        employee,
      },
      employee,
      logout: jest.fn(),
      refreshUser: jest.fn().mockResolvedValue(undefined),
    });
    (usePortalData as jest.Mock).mockReturnValue(basePortalData);

    jest.useFakeTimers();
    let tree!: renderer.ReactTestRenderer;
    try {
      act(() => {
        tree = renderer.create(
          <ThemeProvider>
            <PortalDashboardScreen onNavigateToModule={mockNavigate} />
          </ThemeProvider>
        );
      });

      // Open FAB bottom sheet
      act(() => {
        tree.root.findByProps({ testID: "portal-nav-fab" }).props.onPress();
        jest.advanceTimersByTime(300);
      });

      expect(tree.root.findByProps({ testID: "portal-fab-sheet" })).toBeTruthy();
      expect(tree.root.findByProps({ testID: "portal-fab-sheet-handle" })).toBeTruthy();
      expect(tree.root.findByProps({ testID: "portal-fab-sheet-close" })).toBeTruthy();
      expect(
        StyleSheet.flatten(tree.root.findByProps({ testID: "portal-fab-action-spt" }).props.style)
          .backgroundColor
      ).toBe("#E5EEE3");
      expect(
        StyleSheet.flatten(tree.root.findByProps({ testID: "portal-fab-action-cuti" }).props.style)
          .backgroundColor
      ).toBe("#F3ECDF");

      // Dark mode switches FAB bottom sheet & action cards to Deep Forest Identity tokens
      act(() => {
        tree.root.findByProps({ testID: "portal-theme-toggle" }).props.onPress();
      });
      expect(
        StyleSheet.flatten(tree.root.findByProps({ testID: "portal-fab-sheet" }).props.style)
          .backgroundColor
      ).toBe("#202D25");
      expect(
        StyleSheet.flatten(tree.root.findByProps({ testID: "portal-fab-action-spt" }).props.style)
          .backgroundColor
      ).toBe("#294639");
      expect(
        StyleSheet.flatten(tree.root.findByProps({ testID: "portal-fab-action-cuti" }).props.style)
          .backgroundColor
      ).toBe("#443A29");
      act(() => {
        tree.root.findByProps({ testID: "portal-theme-toggle" }).props.onPress();
      });

      const sheetText = collectText(tree.toJSON());
      expect(sheetText).toContain("Buat Pengajuan Baru");
      expect(sheetText).toContain("Pilih jenis pengajuan kedinasan.");
      expect(sheetText).toContain("Buat Surat Tugas (SPT) Baru");
      expect(sheetText).toContain("Pengajuan Cuti Online");
      expect(sheetText).toContain("Sisa kuota cuti");
      expect(sheetText).toContain("8 Hari Kerja");
      expect(sheetText).not.toContain("Tutup Menu");

      // Loading and error quota states must not display fake 0 Hari Kerja
      (usePortalData as jest.Mock).mockReturnValue({
        ...basePortalData,
        leaveBalance: null,
        leaveBalanceStatus: "loading",
      });
      act(() => {
        tree.update(
          <ThemeProvider>
            <PortalDashboardScreen onNavigateToModule={mockNavigate} />
          </ThemeProvider>
        );
      });
      expect(collectText(tree.toJSON())).toContain("Memuat saldo...");
      expect(collectText(tree.toJSON())).not.toContain("0 Hari Kerja");

      (usePortalData as jest.Mock).mockReturnValue({
        ...basePortalData,
        leaveBalance: null,
        leaveBalanceStatus: "error",
      });
      act(() => {
        tree.update(
          <ThemeProvider>
            <PortalDashboardScreen onNavigateToModule={mockNavigate} />
          </ThemeProvider>
        );
      });
      expect(collectText(tree.toJSON())).toContain("Gagal memuat saldo");

      // Zero quota keeps Pengajuan Cuti Online actionable and triggers FormulirCutiModal cleanly
      (usePortalData as jest.Mock).mockReturnValue({
        ...basePortalData,
        leaveBalance: { sisa_cuti_tersedia: 0, hak_cuti_n: 12 },
        leaveBalanceStatus: "ready",
      });
      act(() => {
        tree.update(
          <ThemeProvider>
            <PortalDashboardScreen onNavigateToModule={mockNavigate} />
          </ThemeProvider>
        );
      });
      expect(collectText(tree.toJSON())).toContain("0 Hari Kerja");

      act(() => {
        const cutiBtn = tree.root.findByProps({ testID: "portal-fab-action-cuti" });
        cutiBtn.props.onPress();
        cutiBtn.props.onPress(); // double-tap guard
        jest.advanceTimersByTime(300);
      });
      expect(tree.root.findAllByProps({ testID: "portal-fab-sheet" })).toHaveLength(0);
      expect(tree.root.findByProps({ testID: "formulir-cuti-modal-open" })).toBeTruthy();

      // Reopen FAB and trigger Buat Surat Tugas (SPT) Baru once (with double-tap lock)
      act(() => {
        tree.root.findByProps({ testID: "portal-nav-fab" }).props.onPress();
        jest.advanceTimersByTime(300);
      });
      act(() => {
        const sptBtn = tree.root.findByProps({ testID: "portal-fab-action-spt" });
        sptBtn.props.onPress();
        sptBtn.props.onPress();
        jest.advanceTimersByTime(300);
      });
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith("buat-surat-tugas");
      expect(tree.root.findAllByProps({ testID: "portal-fab-sheet" })).toHaveLength(0);
      act(() => tree.unmount());

      // Pure Super Admin without linked employee sees only 1 vertical SPT card and zero leave card/quota
      (useAuth as jest.Mock).mockReturnValue({
        user: {
          id: 99,
          name: "Admin Utama Balai",
          username: "superadmin",
          email: "admin@example.test",
          role: "super_admin",
          is_active: true,
          access_modules: ["kepegawaian"],
          employee: null,
        },
        employee: null,
        logout: jest.fn(),
        refreshUser: jest.fn().mockResolvedValue(undefined),
      });
      (usePortalData as jest.Mock).mockReturnValue({
        ...basePortalData,
        leaveBalance: null,
        canFetchLeaveBalance: false,
      });

      act(() => {
        tree = renderer.create(
          <ThemeProvider>
            <PortalDashboardScreen onNavigateToModule={mockNavigate} />
          </ThemeProvider>
        );
      });
      act(() => {
        tree.root.findByProps({ testID: "portal-nav-fab" }).props.onPress();
        jest.advanceTimersByTime(300);
      });
      expect(tree.root.findByProps({ testID: "portal-fab-action-spt" })).toBeTruthy();
      expect(tree.root.findAllByProps({ testID: "portal-fab-action-cuti" })).toHaveLength(0);
      expect(tree.root.findAllByProps({ testID: "portal-fab-leave-quota" })).toHaveLength(0);
      expect(collectText(tree.toJSON())).not.toContain("Sisa kuota cuti");

      act(() => tree.unmount());
    } finally {
      jest.useRealTimers();
      reduceSpy.mockRestore();
    }
  });
});
