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
  FormulirCutiModal: () => null,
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
    expect(headerFlat.backgroundColor).toBe("#DCE9DF");
    expect(headerFlat.borderRadius).toBe(0);
    expect(header.findAllByType(Image)).toHaveLength(0);

    const fullText = collectText(tree.toJSON());

    expect(fullText).toContain("Dr. Ir. Tegar Anugrah Pratama, S.Kom., M.Si.!");
    expect(fullText).toContain("Pranata Komputer Terampil Subbagian Tata Usaha");
    expect(fullText).toContain("Pengatur · II/c");
    expect(fullText).not.toContain("199508172020121001");
    expect(fullText).not.toContain("Kementerian Kehutanan");
    expect(fullText).not.toContain("Portal Pegawai");
    expect(fullText).not.toContain("Kalkulator Dinas");
    expect(fullText).not.toContain("Buat Visum SPD");

    const body = tree.root.findByProps({ testID: "portal-body" });
    const bodyFlat = StyleSheet.flatten(body.props.style);
    expect(bodyFlat.backgroundColor).toBe("#F5F7F4");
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
    expect(StyleSheet.flatten(loanCard.props.style).borderColor).toBe("#E0E6DE");

    const overdueAlert = tree.root.findByProps({ testID: "portal-loan-overdue-alert" });
    const overdueFlat = StyleSheet.flatten(overdueAlert.props.style);
    expect(overdueFlat.backgroundColor).toBe("#FBEEEF");
    expect(fullText).toContain("Pengembalian terlambat");
    expect(fullText).toContain("Segera lakukan pengembalian barang.");

    // Dark mode toggle updates header & body semantic tokens cleanly
    act(() => {
      tree.root.findByProps({ testID: "portal-theme-toggle" }).props.onPress();
    });
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-header" }).props.style).backgroundColor).toBe("#182920");
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: "portal-body" }).props.style).backgroundColor).toBe("#0F1512");

    act(() => tree.unmount());
  });

  it("renders Super Admin 8 modules without fabricated pangkat, summary metrics, or empty duty/loan cards", () => {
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
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();
    const text = collectText(tree.toJSON());

    expect(text).toContain("Administrator Utama!");
    expect(text).toContain("Super Admin");
    expect(text).toContain("8 tersedia");
    expect(tree.root.findAllByProps({ testID: "portal-quick-stats" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-duty-card" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-duty-empty" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "portal-active-loan-card" })).toHaveLength(0);

    for (const key of ["kepegawaian", "keuangan", "bmn", "inventory", "dereporting", "cms", "surat", "drive"]) {
      expect(tree.root.findByProps({ testID: `portal-module-tile-${key}` })).toBeTruthy();
    }

    act(() => tree.unmount());
  });

  it("navigates across Minimal Functional Headers and shows institutional identity only inside Profil Saya", () => {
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
      myStList: [],
      leaveRequests: [],
      leaveBalance: null,
      canFetchLeaveBalance: true,
      myAssetsList: [],
      activeLoansList: [],
      loanCheckNowTs: Date.now(),
      fetchMyLeaveRequests: jest.fn(),
      fetchMyLeaveBalance: jest.fn(),
      refreshAllPortalData: jest.fn(),
    });

    const tree = renderPortal();
    expect(tree.root.findByProps({ testID: "portal-active-duty-empty" })).toBeTruthy();

    act(() => {
      tree.root.findByProps({ testID: "portal-nav-surattugas" }).props.onPress();
    });
    const tugasText = collectText(tree.toJSON());
    expect(tugasText).toContain("Surat Tugas Saya");
    expect(tugasText).not.toContain("Kementerian Kehutanan Republik Indonesia");

    act(() => {
      tree.root.findByProps({ testID: "portal-nav-layanan" }).props.onPress();
    });
    const layananText = collectText(tree.toJSON());
    expect(layananText).toContain("Layanan Terpadu ASN");
    expect(layananText).not.toContain("Kementerian Kehutanan Republik Indonesia");

    act(() => {
      tree.root.findByProps({ testID: "portal-nav-profile" }).props.onPress();
    });
    const profileInstitution = tree.root.findByProps({ testID: "portal-profile-institution" });
    expect(profileInstitution).toBeTruthy();
    const profileText = collectText(tree.toJSON());
    expect(profileText).toContain("Profil Saya");
    expect(profileText).toContain("NIP 199001012015031002");
    expect(profileText).toContain("Balai Konservasi Sumber Daya Alam Kalimantan Timur");
    expect(profileText).toContain("Kementerian Kehutanan Republik Indonesia");

    act(() => tree.unmount());
  });
});
