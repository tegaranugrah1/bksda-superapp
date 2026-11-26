/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import SuratTabs from "../SuratTabs";
import {
  SURAT_MASUK_SIFAT_FILTERS,
  SuratMasukHistoryScreen,
  buildSuratMasukQuickPatchPayload,
  extractForwardingRecipients,
  normalizeSifatList,
  resolveSifatBadgeTokens,
} from "@/features/surat/SuratMasukHistoryScreen";
import { SuratMasukInputScreen } from "@/features/surat/SuratMasukInputScreen";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {
  SuratDashboardScreen,
  SuratKeluarScreen,
  SuratMoreScreen,
  SuratNaskahDinasScreen,
  formatSuratKeluarNomorDisplay,
  resolveOutgoingDocTypeLabel,
} from "@/features/surat/SuratScreens";
import { SURAT_SURFACES, resolveSuratCapabilities } from "@/features/surat/SuratShell";
import { usePermissions, isModuleAdmin } from "@/lib/permissions";
import { apiClient } from "@/lib/api/client";
import { ThemeProvider } from "@/theme/ThemeContext";

jest.setTimeout(30000);

let capturedTabBar: ((props: any) => React.ReactNode) | null = null;
const mockTabNav = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => false };

jest.mock("@/lib/permissions", () => {
  const actual = jest.requireActual("@/lib/permissions");
  return {
    ...actual,
    usePermissions: jest.fn(),
  };
});

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("@/lib/auth/tokenStorage", () => ({
  getSessionVersion: () => 1,
}));

jest.mock("@/hooks/useForegroundRefresh", () => ({
  useForegroundRefresh: jest.fn(),
}));

jest.mock("@/components/motion/AnimateUi", () => ({
  AnimateUiScreen: ({ children }: any) => children,
  useAnimateUiProgress: () => 1,
}));

jest.mock("@/components/ui/GlassCard", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    GlassCard: ({ children, ...rest }: any) => React.createElement(View, rest, children),
  };
});

jest.mock("expo-print", () => ({
  printToFileAsync: jest.fn(async () => ({ uri: "file:///mock/disposisi.pdf" })),
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  documentDirectory: "file:///docs/",
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  getInfoAsync: jest.fn(async () => ({ exists: true, isDirectory: false, size: 1024 })),
  makeDirectoryAsync: jest.fn(async () => undefined),
  copyAsync: jest.fn(async () => undefined),
  writeAsStringAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
}));

jest.mock("@/features/surat-tugas/screens/logoBksdaBase64", () => ({
  logoBksdaBase64: "data:image/png;base64,AAAA",
}));

jest.mock("@/components/DocumentHtmlView", () => {
  const React = require("react");
  return {
    DocumentHtmlView: (props: any) => React.createElement("DocHtml", props),
  };
});

jest.mock("@/assets/headerNewBase64", () => ({
  HEADER_NEW_BASE64: "data:image/png;base64,KOP",
  KOP_BKSDA_ALAMAT_BASE64: "data:image/png;base64,KOP_BKSDA_ALAMAT",
}));

jest.mock("@react-navigation/bottom-tabs", () => {
  const React = require("react");
  return {
    createBottomTabNavigator: () => ({
      Navigator: ({ children, tabBar }: any) => {
        capturedTabBar = tabBar;
        return React.createElement("TabNavigator", null, children);
      },
      Screen: ({ name }: any) => React.createElement("TabScreen", { name }),
    }),
  };
});

jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    NavigationContext: React.createContext(null),
    NavigationRouteContext: React.createContext(null),
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
    useNavigation: () => mockTabNav,
    useRoute: () => ({ params: {} }),
  };
});

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

describe("SuratTabs & Modul Persuratan Mobile", () => {
  const mockParentNav = { navigate: jest.fn() };
  const mockOuterNav = {
    navigate: jest.fn(),
    getParent: () => mockParentNav,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTabBar = null;
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      isModuleAdmin: (mod: string) => mod === "surat",
      can: () => false,
      user: {
        id: 1,
        role: "admin",
        access_modules: ["surat"],
        module_roles: { surat: "admin" },
      },
    });
    (apiClient.get as jest.Mock).mockRejectedValue(new Error("offline"));
  });

  it("verifies module-scoped admin helper honors module_roles and super_admin", () => {
    expect(
      isModuleAdmin(
        { id: 1, name: "A", username: "u", email: "a@b", role: "user", access_modules: ["surat"], module_roles: { surat: "admin" }, permissions: [], is_active: true, employee: null },
        "surat"
      )
    ).toBe(true);
    expect(
      isModuleAdmin(
        { id: 2, name: "B", username: "u2", email: "b@b", role: "admin", access_modules: ["surat", "bmn"], module_roles: { surat: "user", bmn: "admin" }, permissions: [], is_active: true, employee: null },
        "surat"
      )
    ).toBe(false);
    expect(
      isModuleAdmin(
        { id: 3, name: "C", username: "u3", email: "c@b", role: "super_admin", access_modules: [], permissions: [], is_active: true, employee: null },
        "surat"
      )
    ).toBe(true);
  });

  it("redirects to Dashboard when surat module permission is missing", () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
      user: { id: 2, role: "user", access_modules: [] },
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<SuratTabs navigation={mockOuterNav} />);
    });

    expect(mockParentNav.navigate).toHaveBeenCalledWith("Dashboard");
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });

  it("renders 5-slot Portal Forest Green bottom nav and opens Quick Actions for Admin vs User", () => {
    // 1. Admin mode: 3 quick actions in '+' modal
    let adminTree: any;
    act(() => {
      adminTree = renderer.create(
        <ThemeProvider>
          <SuratTabs navigation={mockOuterNav} />
        </ThemeProvider>
      );
    });

    expect(capturedTabBar).not.toBeNull();

    let navTree: any;
    act(() => {
      navTree = renderer.create(
        <ThemeProvider>
          <>
            {capturedTabBar!({
              state: { index: 0, routes: [{ name: "Beranda" }] },
              navigation: mockTabNav,
            })}
          </>
        </ThemeProvider>
      );
    });

    expect(navTree.root.findByProps({ testID: "surat-bottom-nav" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "surat-tab-Beranda" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "surat-tab-Masuk" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "surat-tab-Keluar" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "surat-tab-Lainnya" })).toBeTruthy();

    const fab = navTree.root.findByProps({ testID: "surat-fab-btn" });
    expect(JSON.stringify(fab.props.style)).toContain(SURAT_SURFACES.light.accentSolid);

    // Open quick action modal from '+' FAB
    act(() => {
      fab.props.onPress();
    });

    const modalText = flattenText(adminTree.root.findByProps({ testID: "surat-quick-actions-modal" }));
    expect(modalText.indexOf("Input Surat Masuk")).toBeLessThan(modalText.indexOf("Input Surat Keluar"));
    expect(modalText.indexOf("Input Surat Keluar")).toBeLessThan(modalText.indexOf("Buat Naskah Dinas"));
    expect(adminTree.root.findByProps({ testID: "quick-action-surat-masuk" })).toBeTruthy();
    expect(adminTree.root.findByProps({ testID: "quick-action-surat-keluar" })).toBeTruthy();
    expect(adminTree.root.findByProps({ testID: "quick-action-tata-naskah" })).toBeTruthy();

    act(() => {
      adminTree.root.findByProps({ testID: "quick-action-tata-naskah" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratNaskahForm");

    // Bottom bar hidden on detail/form routes
    for (const hiddenRoute of ["SuratMasukForm", "SuratKeluarForm", "SuratNaskahForm", "SuratLaporan"]) {
      let hiddenNavTree: any;
      act(() => {
        hiddenNavTree = renderer.create(
          <ThemeProvider>
            <>
              {capturedTabBar!({
                state: { index: 0, routes: [{ name: hiddenRoute }] },
                navigation: mockTabNav,
              })}
            </>
          </ThemeProvider>
        );
      });
      expect(hiddenNavTree.root.findAllByProps({ testID: "surat-bottom-nav" })).toHaveLength(0);
      act(() => hiddenNavTree.unmount());
    }

    act(() => {
      navTree.unmount();
      adminTree.unmount();
    });

    // 2. Regular user mode: only 2 quick actions (Surat Masuk hidden)
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
      can: () => false,
      user: {
        id: 2,
        role: "user",
        access_modules: ["surat"],
        module_roles: { surat: "user" },
      },
    });

    let userTree: any;
    act(() => {
      userTree = renderer.create(
        <ThemeProvider>
          <SuratTabs navigation={mockOuterNav} />
        </ThemeProvider>
      );
    });

    let userNavTree: any;
    act(() => {
      userNavTree = renderer.create(
        <ThemeProvider>
          <>
            {capturedTabBar!({
              state: { index: 0, routes: [{ name: "Beranda" }] },
              navigation: mockTabNav,
            })}
          </>
        </ThemeProvider>
      );
    });

    act(() => {
      userNavTree.root.findByProps({ testID: "surat-fab-btn" }).props.onPress();
    });

    expect(userTree.root.findByProps({ testID: "quick-action-tata-naskah" })).toBeTruthy();
    expect(userTree.root.findByProps({ testID: "quick-action-surat-keluar" })).toBeTruthy();
    expect(userTree.root.findAllByProps({ testID: "quick-action-surat-masuk" })).toHaveLength(0);

    act(() => {
      userNavTree.unmount();
      userTree.unmount();
    });
  });

  it("shows restricted state on Masuk tab for regular users and full CRUD + Disposisi for admin", async () => {
    // 1. Regular user view
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
    });

    let userScreen: any;
    await act(async () => {
      userScreen = renderer.create(
        <ThemeProvider>
          <SuratMasukHistoryScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(userScreen.root.findByProps({ testID: "surat-masuk-restricted-card" })).toBeTruthy();
    expect(flattenText(userScreen.toJSON())).toContain("Akses Khusus Admin Persuratan");
    act(() => {
      userScreen.root.findByProps({ testID: "surat-masuk-go-keluar-btn" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Keluar");
    act(() => userScreen.unmount());

    // 2. Admin view with records
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      isModuleAdmin: () => true,
    });
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        data: [
          {
            id: 12,
            no_agenda: "102",
            no_surat: "S.12/K.18/2026",
            tanggal_agenda: "2026-11-21",
            asal_surat: "Dinas Kehutanan",
            isi_ringkas: "Koordinasi Pengamanan Hutan",
            sifat_json: ["Penting"],
            disposisi: { diteruskan_json: ["1. Ka Sub Bag TU"], instruksi_json: ["Tindak Lanjuti"] },
          },
        ],
        meta: { total: 1 },
      },
    });
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: { message: "Deleted" } });

    let adminScreen: any;
    await act(async () => {
      adminScreen = renderer.create(
        <ThemeProvider>
          <SuratMasukHistoryScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(adminScreen.root.findByProps({ testID: "surat-masuk-card-12" })).toBeTruthy();
    expect(adminScreen.root.findAllByProps({ testID: "surat-masuk-title-card" })).toHaveLength(0);
    expect(adminScreen.root.findAllByProps({ testID: "surat-masuk-create-btn" })).toHaveLength(0);

    // Single integrated header displays Agenda Surat Masuk and count
    const header = adminScreen.root.findByProps({ testID: "surat-header" });
    expect(flattenText(header)).toContain("Agenda Surat Masuk");
    expect(flattenText(header)).toContain("1 surat masuk");

    // Before checking any letter, batch print button is disabled
    const batchBtnBefore = adminScreen.root.findByProps({ testID: "surat-masuk-batch-print-btn" });
    expect(batchBtnBefore.props.disabled).toBe(true);

    // Tick checkbox for item #12, then press batch print
    act(() => {
      adminScreen.root.findByProps({ testID: "surat-masuk-check-12" }).props.onPress();
    });
    const batchBtnAfter = adminScreen.root.findByProps({ testID: "surat-masuk-batch-print-btn" });
    expect(batchBtnAfter.props.disabled).toBe(false);
    expect(flattenText(batchBtnAfter)).toMatch(/Cetak disposisi \(\s*1\s*\)/i);

    act(() => {
      batchBtnAfter.props.onPress();
    });
    const previewModal = adminScreen.root.findByProps({ testID: "disposisi-print-preview-modal" });
    const docHtmlNode = previewModal.findByType("DocHtml" as any);
    const previewHtml: string = docHtmlNode.props.html;
    expect(previewHtml).toContain("LEMBAR DISPOSISI");
    expect(previewHtml).toContain("BKSDA KALTIM");
    expect(previewHtml).toContain("Logo Kemenhut");
    expect(previewHtml).toContain("Logo BKSDA");
    expect(previewHtml).toContain("DITERUSKAN KEPADA YTH");
    expect(previewHtml).toContain("Untuk Diselesaikan");
    expect(previewHtml).toContain("Harap Saran/Pertimbangan");
    expect(previewHtml).toContain("Untuk Diketahui/dipergunakan seperlunya");
    expect(previewHtml).toContain("Bahas dengan saya");
    expect(previewHtml).toContain("Ka Sub Bag TU");
    expect(previewHtml).toContain("Kepala Balai");
    expect(previewHtml).not.toContain("Ahmad Subagja");
    expect(previewHtml).toContain("102");
    expect(previewHtml).toContain("Sisi Kanan Kosong");

    // Toggle position from Kiri -> Kanan for odd/single surat
    act(() => {
      adminScreen.root.findByProps({ testID: "disposisi-pos-kanan" }).props.onPress();
    });
    const kananHtml: string = adminScreen.root
      .findByProps({ testID: "disposisi-print-preview-modal" })
      .findByType("DocHtml" as any).props.html;
    expect(kananHtml).toContain("Sisi Kiri Kosong");
    expect(kananHtml).toContain("right-scaled");

    await act(async () => {
      adminScreen.root.findByProps({ testID: "disposisi-print-execute-btn" }).props.onPress();
    });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html: expect.stringContaining("LEMBAR DISPOSISI"),
    });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html: expect.stringContaining("Logo Kemenhut"),
    });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html: expect.stringContaining("right-scaled"),
    });

    act(() => {
      adminScreen.root.findByProps({ testID: "disposisi-preview-close-btn" }).props.onPress();
    });

    // Contextual Menu -> Edit surat
    act(() => {
      adminScreen.root.findByProps({ testID: "surat-masuk-menu-btn-12" }).props.onPress();
    });
    act(() => {
      adminScreen.root.findByProps({ testID: "surat-masuk-menu-edit" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratMasukForm", {
      item: expect.objectContaining({ id: 12 }),
    });

    // Contextual Menu -> Hapus surat -> ConfirmModal
    act(() => {
      adminScreen.root.findByProps({ testID: "surat-masuk-menu-btn-12" }).props.onPress();
    });
    act(() => {
      adminScreen.root.findByProps({ testID: "surat-masuk-menu-delete" }).props.onPress();
    });
    await act(async () => {
      adminScreen.root.findByProps({ accessibilityLabel: "Ya, Hapus" }).props.onPress();
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/surat-masuk/12");

    act(() => adminScreen.unmount());
  });

  it("supports single-entry Web-matching SuratMasukInputScreen with Simpan & Input Lagi workflow and no Print button", async () => {
    (apiClient.get as jest.Mock)
      .mockResolvedValueOnce({ data: { data: { next_agenda: "1004" } } })
      .mockResolvedValueOnce({ data: { data: { next_agenda: "1005" } } });
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { data: { id: 901 } } });

    let inputTree: any;
    await act(async () => {
      inputTree = renderer.create(
        <ThemeProvider>
          <SuratMasukInputScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    const bodyText = flattenText(inputTree.toJSON());
    expect(bodyText).toContain("1. IDENTITAS AGENDA (ATAS)");
    expect(bodyText).toContain("2. INFORMASI NASKAH SURAT");
    expect(bodyText).toContain("3. DAFTAR PENERUS (DITERUSKAN KEPADA YTH)");
    expect(inputTree.root.findByProps({ testID: "surat-masuk-input-agenda" }).props.value).toBe("1004");
    expect(inputTree.root.findByProps({ testID: "surat-masuk-recipient-0" }).props.value).toBe("1. Ka Sub Bag TU");
    expect(inputTree.root.findByProps({ testID: "surat-masuk-recipient-8" }).props.value).toBe("9. PPK FOLU NC 2030");
    // No Print button on input screen (printing is on Masuk tab after checking)
    expect(inputTree.root.findAllByProps({ testID: "surat-masuk-preview-btn" })).toHaveLength(0);

    // Fill letter fields and press Simpan & Input Lagi
    act(() => {
      inputTree.root.findByProps({ testID: "surat-masuk-input-nosurat" }).props.onChangeText("36/APEKLI/VII/2026");
      inputTree.root.findByProps({ testID: "surat-masuk-input-perihal" }).props.onChangeText("Permohonan Evaluasi");
      inputTree.root.findByProps({ testID: "surat-masuk-input-asal" }).props.onChangeText("Apekli");
      inputTree.root.findByProps({ testID: "surat-masuk-input-lampiran" }).props.onChangeText("1 Berkas");
    });

    await act(async () => {
      inputTree.root.findByProps({ testID: "surat-masuk-save-again-btn" }).props.onPress();
    });

    expect(apiClient.post).toHaveBeenCalledWith(
      "/surat-masuk",
      expect.objectContaining({
        no_agenda: "1004",
        no_surat: "36/APEKLI/VII/2026",
        isi_ringkas: "Permohonan Evaluasi",
        asal_surat: "Apekli",
        lampiran: "1 Berkas",
      })
    );
    expect(mockTabNav.navigate).not.toHaveBeenCalledWith("Masuk");
    expect(inputTree.root.findByProps({ testID: "surat-masuk-save-success-banner" })).toBeTruthy();
    expect(inputTree.root.findByProps({ testID: "surat-masuk-input-agenda" }).props.value).toBe("1005");
    expect(inputTree.root.findByProps({ testID: "surat-masuk-input-nosurat" }).props.value).toBe("");

    act(() => inputTree.unmount());
  });

  it("supports filtering, preview, edit, and delete on SuratKeluarScreen and exposes Lainnya menus", async () => {
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        data: [
          {
            id: 21,
            no_surat: "ND.10/K.18/TU/PEG.09.01/B/11/2026",
            tanggal_surat: "2026-11-21",
            tujuan_surat: "Kepala Seksi Wilayah I",
            perihal: "Rapat Evaluasi",
            template_type: "nota_dinas",
            status: "draft",
            document_payload: { templateType: "nota_dinas", paragraf: ["Isi nota dinas"] },
          },
        ],
        meta: { total: 1 },
      },
    });
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: { message: "Deleted" } });

    let keluarTree: any;
    await act(async () => {
      keluarTree = renderer.create(
        <ThemeProvider>
          <SuratKeluarScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(keluarTree.root.findByProps({ testID: "surat-keluar-card-21" })).toBeTruthy();

    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-preview-21" }).props.onPress();
    });
    const keluarPreview = keluarTree.root.findByProps({ testID: "surat-keluar-preview-modal" });
    const keluarDocHtml = keluarPreview.findByType("DocHtml" as any);
    expect(keluarDocHtml.props.html).toContain("NOTA DINAS");
    expect(keluarDocHtml.props.html).toContain("Isi nota dinas");
    expect(keluarDocHtml.props.html).toContain("data:image/png;base64,KOP_BKSDA_ALAMAT");
    await act(async () => {
      keluarTree.root.findByProps({ testID: "surat-keluar-print-btn" }).props.onPress();
    });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html: expect.stringContaining("Isi nota dinas"),
    });
    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-preview-close-btn" }).props.onPress();
    });

    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-menu-21" }).props.onPress();
    });
    expect(keluarTree.root.findByProps({ testID: "surat-keluar-action-menu-modal" })).toBeTruthy();
    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-menu-edit" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratNaskahForm", {
      item: expect.objectContaining({ id: 21 }),
    });

    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-menu-21" }).props.onPress();
    });
    act(() => {
      keluarTree.root.findByProps({ testID: "surat-keluar-menu-delete" }).props.onPress();
    });
    await act(async () => {
      keluarTree.root.findByProps({ accessibilityLabel: "Ya, Hapus" }).props.onPress();
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/surat/surat-keluar/21");

    act(() => keluarTree.unmount());

    let moreTree: any;
    act(() => {
      moreTree = renderer.create(
        <ThemeProvider>
          <SuratMoreScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });
    expect(moreTree.root.findByProps({ testID: "surat-more-laporan" })).toBeTruthy();
    expect(moreTree.root.findByProps({ testID: "surat-more-naskah" })).toBeTruthy();
    expect(moreTree.root.findByProps({ testID: "surat-more-settings" })).toBeTruthy();
    act(() => {
      moreTree.root.findByProps({ testID: "surat-more-laporan" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratLaporan");
    act(() => moreTree.unmount());
  });

  it("renders 3 favorite Permen 1/2025 templates in SuratNaskahDinasScreen and submits template_type & document_payload", async () => {
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { data: { id: 88 } } });

    let naskahTree: any;
    await act(async () => {
      naskahTree = renderer.create(
        <ThemeProvider>
          <SuratNaskahDinasScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    // Verify + Paragraf inserts before Penutup (Bawah) on Naskah Utama so closing paragraph stays last
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-add-paragraph-btn" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-paragraph-1" }).props.value).toBe("");
    expect(naskahTree.root.findByProps({ testID: "naskah-paragraph-2" }).props.value).toBe(
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih."
    );

    // Open template picker modal and verify all 3 favorite templates inside
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-open-tpl-modal-btn" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-tpl-surat_dinas" })).toBeTruthy();
    expect(naskahTree.root.findByProps({ testID: "naskah-tpl-nota_dinas" })).toBeTruthy();
    expect(naskahTree.root.findByProps({ testID: "naskah-tpl-memorandum" })).toBeTruthy();

    // Switch to Memorandum
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-tpl-memorandum" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-input-nomor" }).props.value).toContain("M.105/");

    // Re-open template modal and switch to Nota Dinas, test ${nomor_naskah} toggle, then fill fields
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-open-tpl-modal-btn" }).props.onPress();
    });
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-tpl-nota_dinas" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-input-nomor" }).props.value).toContain("ND.246/");

    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-nomor-mode-srikandi" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-input-nomor" }).props.value).toBe("${nomor_naskah}");

    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-nomor-mode-baku" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-input-nomor" }).props.value).toContain("ND.246/");

    expect(naskahTree.root.findByProps({ testID: "naskah-input-nama-ttd" }).props.value).toBe(
      "M. ARI WIBAWANTO, S.Hut., M.Sc."
    );
    expect(naskahTree.root.findByProps({ testID: "naskah-input-nip-ttd" }).props.value).toBe(
      "19740514 199903 1 001"
    );

    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-input-yth" }).props.onChangeText("Kepala Subbagian TU");
      naskahTree.root.findByProps({ testID: "naskah-input-perihal" }).props.onChangeText("Usulan Cuti Pegawai");
    });

    // Load Smart Paste 31-butir Simata BKN sample on Batang Tubuh
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-smart-paste-toggle" }).props.onPress();
    });
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-load-simata-btn" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "naskah-paragraph-1" }).props.value).toContain(
      "Sesuai Keputusan Kepala BKN"
    );

    // Switch to Lampiran tab, enable landscape attachment with title and table
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-tab-lampiran" }).props.onPress();
    });
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-lampiran-add-btn" }).props.onPress();
    });
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-lampiran-ori-landscape" }).props.onPress();
      naskahTree.root
        .findByProps({ testID: "naskah-lampiran-body-title" })
        .props.onChangeText("DAFTAR PESERTA RAPAT");
      naskahTree.root.findByProps({ testID: "lampiran-add-table-btn" }).props.onPress();
    });
    act(() => {
      naskahTree.root.findByProps({ testID: "lampiran-table-expand-1" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "lampiran-table-modal" })).toBeTruthy();
    act(() => {
      naskahTree.root.findByProps({ testID: "lampiran-table-add-row-btn" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "lampiran-table-row-del-0" })).toBeTruthy();
    act(() => {
      naskahTree.root.findByProps({ testID: "lampiran-table-merge-0-1" }).props.onPress();
    });
    expect(naskahTree.root.findByProps({ testID: "lampiran-table-split-0-1" })).toBeTruthy();
    act(() => {
      naskahTree.root.findByProps({ testID: "lampiran-table-modal-done" }).props.onPress();
    });

    // Open live Web A4 preview modal & trigger print + Share PDF + Share Word
    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-preview-open-btn" }).props.onPress();
    });
    const naskahPreview = naskahTree.root.findByProps({ testID: "naskah-preview-modal" });
    const naskahDocHtml = naskahPreview.findByType("DocHtml" as any);
    expect(naskahDocHtml.props.html).toContain("NOTA DINAS");
    expect(naskahDocHtml.props.html).toContain("Kepala Subbagian TU");
    expect(naskahDocHtml.props.html).toContain("Usulan Cuti Pegawai");
    expect(naskahDocHtml.props.html).toContain("M. ARI WIBAWANTO, S.Hut., M.Sc.");
    expect(naskahDocHtml.props.html).toContain("19740514 199903 1 001");
    expect(naskahDocHtml.props.html).toContain("Sesuai Keputusan Kepala BKN");
    expect(naskahDocHtml.props.html).toContain("data:image/png;base64,KOP_BKSDA_ALAMAT");
    expect(naskahDocHtml.props.html).toContain("pkpknl-page");
    expect(naskahDocHtml.props.html).toContain("LAMPIRAN NOTA DINAS");
    expect(naskahDocHtml.props.html).toContain("DAFTAR PESERTA RAPAT");
    expect(naskahDocHtml.props.html).toContain("pkpknl-lampiran-landscape");
    expect(naskahDocHtml.props.html).toContain('colspan="2"');

    await act(async () => {
      naskahTree.root.findByProps({ testID: "naskah-print-btn" }).props.onPress();
    });
    expect(Print.printToFileAsync).toHaveBeenCalledWith({
      html: expect.stringContaining("Usulan Cuti Pegawai"),
    });

    await act(async () => {
      naskahTree.root.findByProps({ testID: "naskah-share-pdf-btn" }).props.onPress();
    });
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringContaining(".pdf"),
      expect.objectContaining({ mimeType: "application/pdf" })
    );

    await act(async () => {
      naskahTree.root.findByProps({ testID: "naskah-share-word-btn" }).props.onPress();
    });
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".doc"),
      expect.stringContaining("DAFTAR PESERTA RAPAT"),
      expect.any(Object)
    );
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".doc"),
      expect.stringContaining("data:image/png;base64,KOP_BKSDA_ALAMAT"),
      expect.any(Object)
    );
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      expect.stringContaining(".doc"),
      expect.objectContaining({ mimeType: "application/msword" })
    );

    act(() => {
      naskahTree.root.findByProps({ testID: "naskah-preview-close-btn" }).props.onPress();
    });

    await act(async () => {
      naskahTree.root.findByProps({ testID: "naskah-save-draft-btn" }).props.onPress();
    });

    expect(apiClient.post).toHaveBeenCalledWith(
      "/surat/surat-keluar",
      expect.objectContaining({
        template_type: "nota_dinas",
        status: "draft",
        tujuan_surat:
          "1. Kepala Subbagian TU\n2. Kepala Seksi KSDA Wilayah II Tenggarong\n3. Kepala Seksi KSDA Wilayah III Balikpapan",
        perihal: "Usulan Cuti Pegawai",
        document_payload: expect.objectContaining({
          templateType: "nota_dinas",
          yth: "1. Kepala Subbagian TU\n2. Kepala Seksi KSDA Wilayah II Tenggarong\n3. Kepala Seksi KSDA Wilayah III Balikpapan",
          perihal: "Usulan Cuti Pegawai",
          namaPenandatangan: "M. ARI WIBAWANTO, S.Hut., M.Sc.",
          nipPenandatangan: "19740514 199903 1 001",
          lampiranPage: expect.objectContaining({
            enabled: true,
            orientation: "landscape",
            bodyTitle: "DAFTAR PESERTA RAPAT",
          }),
        }),
      })
    );
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Keluar");

    act(() => naskahTree.unmount());
  });

  it("enforces fail-closed resolveSuratCapabilities and Refined/Deep Teal Correspondence Bento Workspace on SuratDashboardScreen", async () => {
    const adminCaps = resolveSuratCapabilities({
      user: { role: "admin", is_active: true, module_roles: { surat: "admin" } },
    });
    expect(adminCaps).toEqual({
      isSuratAdmin: true,
      canViewSuratMasuk: true,
      canCreateSuratMasuk: true,
      canUpdateSuratMasuk: true,
      canDeleteSuratMasuk: true,
      canCreateSuratKeluar: true,
      canUpdateSuratKeluar: true,
      canDeleteSuratKeluar: true,
      canCreateNaskahDinas: true,
      canViewTemplates: true,
      canViewRekapitulasi: true,
    });

    const regularUserCaps = resolveSuratCapabilities({
      user: { role: "user", is_active: true, access_modules: ["surat"] },
    });
    expect(regularUserCaps.canCreateSuratKeluar).toBe(true);
    expect(regularUserCaps.canUpdateSuratKeluar).toBe(true);
    expect(regularUserCaps.canDeleteSuratKeluar).toBe(true);
    expect(regularUserCaps.canViewSuratMasuk).toBe(false);

    const viewerCaps = resolveSuratCapabilities({
      user: { role: "user", is_active: true, permissions: ["surat.view"] },
      can: (p) => p === "surat.view",
    });
    expect(viewerCaps.canViewTemplates).toBe(true);
    expect(viewerCaps.canCreateSuratKeluar).toBe(false);
    expect(viewerCaps.canUpdateSuratKeluar).toBe(false);
    expect(viewerCaps.canDeleteSuratKeluar).toBe(false);
    expect(viewerCaps.canCreateNaskahDinas).toBe(false);
    expect(viewerCaps.canViewSuratMasuk).toBe(false);

    const inactiveCaps = resolveSuratCapabilities({
      user: { role: "super_admin", is_active: false },
    });
    expect(inactiveCaps.canCreateSuratMasuk).toBe(false);
    expect(inactiveCaps.canUpdateSuratKeluar).toBe(false);
    expect(inactiveCaps.canDeleteSuratKeluar).toBe(false);
    expect(inactiveCaps.canViewTemplates).toBe(false);

    // 1. Admin Dashboard: initial loading does NOT show zero counts
    let resolveMasuk: ((v: any) => void) | null = null;
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === "/surat-masuk") {
        return new Promise((r) => {
          resolveMasuk = r;
        });
      }
      if (url === "/surat/surat-keluar") {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 501,
                no_surat: "SI.316/K.18/TU/PEG.11.01/B/10/2026",
                tanggal_surat: "2026-11-17",
                tujuan_surat: "Suriawati Halim, S.Hut., M.P.",
                perihal: "Surat Izin Cuti Tahunan",
                status: "ditandatangani",
              },
              {
                id: 502,
                no_surat: "${nomor_naskah}",
                tanggal_surat: "2026-11-16",
                tujuan_surat: "Kepala Kepolisian Resor Kutai Barat di Barong Tongkok",
                perihal: "Laporan Kegiatan Penambangan Emas Tanpa Izin",
                status: "draft",
              },
            ],
            meta: { total: 10 },
          },
        });
      }
      return Promise.resolve({ data: { data: new Array(20).fill({ id: 1 }) } });
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratDashboardScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(flattenText(tree.root.findByProps({ testID: "surat-hero-terdaftar" }))).toContain("— terdaftar");
    expect(flattenText(tree.root.findByProps({ testID: "surat-hero-draft" }))).toContain("— draf naskah");

    await act(async () => {
      resolveMasuk!({
        data: {
          data: [
            {
              id: 71,
              no_agenda: "1529",
              no_surat: "SP.1364/K.18/SKSDAWIII/11/2026",
              tanggal_agenda: "2026-11-02",
              asal_surat: "SKW III BPP",
              isi_ringkas: "Surat Pengantar - copy dokumen SATSDN, PNBP, ijin masuk KK",
            },
          ],
          meta: { total: 528 },
        },
      });
    });

    // Header uses Persuratan + Refined Teal, NOT BMN & Aset or Eucalyptus hexes
    const header = tree.root.findByProps({ testID: "surat-header" });
    const surface = tree.root.findByProps({ testID: "surat-surface" });
    const hero = tree.root.findByProps({ testID: "surat-hero-bento" });
    const body = tree.root.findByProps({ testID: "surat-body" });
    expect(JSON.stringify(surface.props.style)).toContain(SURAT_SURFACES.light.headerBg);
    expect(JSON.stringify(header.props.style)).toContain(SURAT_SURFACES.light.headerBg);
    expect(JSON.stringify(hero.props.style)).toContain(SURAT_SURFACES.light.heroSurface);
    expect(JSON.stringify(body.props.style)).toContain(SURAT_SURFACES.light.bgDark);
    expect(flattenText(header)).toContain("Persuratan");
    expect(flattenText(header)).toContain("Agenda surat & tata naskah dinas");
    expect(flattenText(header)).not.toContain("BMN & Aset");

    // Hero is inside scrollable container (ScrollView wraps hero + body)
    expect(tree.root.findByProps({ testID: "surat-dashboard-scroll" })).toBeTruthy();
    expect(flattenText(hero)).toContain("528");
    expect(flattenText(hero)).toContain("10");
    expect(flattenText(tree.root.findByProps({ testID: "surat-hero-terdaftar" }))).toContain("1 terdaftar");
    expect(flattenText(tree.root.findByProps({ testID: "surat-hero-draft" }))).toContain("1 draf naskah");

    // Alternatif A Two-column service cards without redundant Lihat Semua or Aksi Cepat
    const fullText = flattenText(tree.toJSON());
    expect(fullText).toContain("Layanan persuratan");
    expect(fullText).toContain("Tata Naskah Dinas");
    expect(fullText).toContain("20 format naskah");
    expect(fullText).toContain("Rekapitulasi");
    expect(fullText).not.toContain("Lihat Semua");
    expect(fullText).not.toContain("Aksi Cepat");
    expect(tree.root.findAllByProps({ testID: "surat-dash-shortcut-masuk" })).toHaveLength(0);

    // Separated Agenda & complete No. surat (without ellipsis/cutting)
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-agenda-71" }))).toBe("Agenda #1529");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-nosurat-71" }))).toBe(
      "No. surat: SP.1364/K.18/SKSDAWIII/11/2026"
    );

    // Surat Keluar statuses & Nomor belum final only for placeholder draft number
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-nosurat-501" }))).toBe(
      "No. surat: SI.316/K.18/TU/PEG.11.01/B/10/2026"
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-status-501" }))).toBe("Ditandatangani");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-nosurat-502" }))).toBe(
      "No. surat: Nomor belum final"
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-status-502" }))).toBe("Draf");

    // Dark Mode toggle switches to Deep Teal Workspace
    act(() => {
      tree.root.findByProps({ testID: "surat-theme-btn" }).props.onPress();
    });
    expect(JSON.stringify(tree.root.findByProps({ testID: "surat-header" }).props.style)).toContain(
      SURAT_SURFACES.dark.headerBg
    );
    expect(JSON.stringify(tree.root.findByProps({ testID: "surat-hero-bento" }).props.style)).toContain(
      SURAT_SURFACES.dark.heroSurface
    );

    // Service card navigations work
    act(() => {
      tree.root.findByProps({ testID: "surat-service-naskah" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratNaskahForm");
    act(() => {
      tree.root.findByProps({ testID: "surat-service-rekap" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratLaporan");

    act(() => tree.unmount());
  });

  it("validates sifat_json mapping helpers, semantic badge colors, and quick-patch payload without overwriting null sifat", () => {
    expect(SURAT_MASUK_SIFAT_FILTERS).toEqual([
      "Semua",
      "Biasa",
      "Penting",
      "Sangat Penting",
      "Rahasia",
    ]);

    expect(
      normalizeSifatList({ id: 1, no_agenda: "1", no_surat: "S.1", sifat_json: ["Penting"] })
    ).toEqual(["Penting"]);
    expect(
      normalizeSifatList({ id: 2, no_agenda: "2", no_surat: "S.2", sifat_json: '["Rahasia"]' })
    ).toEqual(["Rahasia"]);
    expect(
      normalizeSifatList({ id: 3, no_agenda: "3", no_surat: "S.3", sifat_json: ["Segera"] })
    ).toEqual(["Segera"]);
    expect(
      normalizeSifatList({ id: 4, no_agenda: "4", no_surat: "S.4", sifat_json: null })
    ).toEqual(["Biasa"]);

    const light = SURAT_SURFACES.light;
    expect(resolveSifatBadgeTokens("Biasa", light)).toMatchObject({ fg: light.accentFg, bg: light.softAccent });
    expect(resolveSifatBadgeTokens("Penting", light)).toMatchObject({ fg: light.warningFg, bg: light.warningBg });
    expect(resolveSifatBadgeTokens("Sangat Penting", light)).toMatchObject({ fg: light.dangerFg, bg: light.dangerBg });
    expect(resolveSifatBadgeTokens("Rahasia", light)).toMatchObject({ fg: light.infoFg, bg: light.infoBg });

    expect(
      extractForwardingRecipients(["1. Ka Sub Bag TU", "2. Urusan Teknis", "Ka Sub Bag TU", "Tegar"])
    ).toEqual(["Ka Sub Bag TU", "Tegar"]);

    const patchWithoutSifat = buildSuratMasukQuickPatchPayload(
      {
        id: 1529,
        no_agenda: "1529",
        no_surat: "SP.1364/K.18/SKSDAWIII/11/2026",
        tanggal_agenda: "2026-11-02",
        tanggal_surat: "2026-10-29",
        sifat_json: null,
        disposisi: { diteruskan_json: ["1. Ka Sub Bag TU"] },
      },
      ["Urusan Teknis"]
    );
    expect(patchWithoutSifat).not.toHaveProperty("sifat_json");
    expect(patchWithoutSifat.disposisi.diteruskan_json).toEqual(["1. Ka Sub Bag TU", "Urusan Teknis"]);
  });

  it("renders Compact Correspondence Card with single Grouped Date Panel, 5 sifat filters, Pilih penerus save, and read-only permission gating", async () => {
    const mockPut = apiClient.put as jest.Mock;
    mockPut.mockResolvedValueOnce({
      data: {
        data: {
          id: 1528,
          no_agenda: "1528",
          no_surat: "B-305/SDA.SETDAKAB/500.18.6.3/10/2026",
          tanggal_surat: "2026-10-29",
          tanggal_agenda: "2026-11-02",
          asal_surat: "SEKDA KUKAR",
          lampiran: "1 lembar",
          isi_ringkas: "Undangan Rapat",
          sifat_json: ["Penting"],
          disposisi: { diteruskan_json: ["1. Ka Sub Bag TU", "Urusan Teknis"] },
        },
      },
    });

    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      isModuleAdmin: () => true,
      can: (p: string) => ["surat.view", "surat.update", "surat.delete"].includes(p),
      user: {
        role: "admin",
        is_active: true,
        permissions: ["surat.view", "surat.update", "surat.delete"],
      },
    });

    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === "/surat-masuk") {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 1528,
                no_agenda: "1528",
                no_surat: "B-305/SDA.SETDAKAB/500.18.6.3/10/2026",
                tanggal_surat: "2026-10-29",
                tanggal_agenda: "2026-11-02",
                asal_surat: "SEKDA KUKAR",
                lampiran: "1 lembar",
                isi_ringkas: "Undangan Rapat",
                sifat_json: ["Penting"],
                disposisi: { diteruskan_json: ["1. Ka Sub Bag TU"] },
              },
              {
                id: 1529,
                no_agenda: "1529",
                no_surat: "SP.1364/K.18/SKSDAWIII/11/2026",
                tanggal_surat: "2026-11-02",
                tanggal_agenda: "2026-11-02",
                asal_surat: "SKW III BPP",
                lampiran: "5 berkas",
                isi_ringkas: "Surat Pengantar",
                sifat_json: ["Biasa"],
                disposisi: null,
              },
            ],
            meta: { total: 50 },
          },
        });
      }
      if (url === "/surat-masuk/locations") {
        return Promise.resolve({
          data: {
            data: [
              { id: 1, name: "Ka Sub Bag TU", unit_kerja: "Balai KSDA Kaltim" },
              { id: 2, name: "Urusan Teknis", unit_kerja: "Balai KSDA Kaltim" },
            ],
          },
        });
      }
      if (url === "/kepegawaian/employees/select") {
        return Promise.resolve({
          data: { data: [{ id: 10, nama_lengkap: "Tegar Anugrah", jabatan: "Pranata Komputer", satuan_kerja: "Balai KSDA" }] },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratMasukHistoryScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    const card1528 = tree.root.findByProps({ testID: "surat-masuk-card-1528" });
    const card1528Text = flattenText(card1528);
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-agenda-1528" }))).toBe("Agenda #1528");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-nosurat-1528" }))).toBe(
      "B-305/SDA.SETDAKAB/500.18.6.3/10/2026"
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-asal-1528" }))).toBe("Dari: SEKDA KUKAR");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-lampiran-1528" }))).toBe("1 lembar");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-tgl-surat-1528" }))).toBe("29 Okt 2026");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-tgl-agenda-1528" }))).toBe("2 Nov 2026");
    // Tanggal agenda appears exactly once in the card (inside Grouped Date Panel)
    expect(card1528Text.match(/2 Nov 2026/g)?.length ?? 0).toBe(1);

    // 3 + 2 Priority Metric Filters (Kepegawaian style)
    const primarySeg = tree.root.findByProps({ testID: "surat-masuk-filter-primary" });
    const secondarySeg = tree.root.findByProps({ testID: "surat-masuk-filter-secondary" });
    expect(flattenText(primarySeg)).toContain("Semua");
    expect(flattenText(primarySeg)).toContain("50");
    expect(flattenText(primarySeg)).toContain("Biasa");
    expect(flattenText(primarySeg)).toContain("Penting");
    expect(flattenText(primarySeg)).toContain("—");
    expect(flattenText(secondarySeg)).toContain("Sangat Penting");
    expect(flattenText(secondarySeg)).toContain("Rahasia");
    expect(flattenText(secondarySeg)).toContain("—");

    // Filter segments work accurately (Penting hides #1529 Biasa)
    await act(async () => {
      tree.root.findByProps({ testID: "surat-masuk-filter-Penting" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "surat-masuk-card-1528" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "surat-masuk-card-1529" })).toHaveLength(0);

    // Open Pilih penerus -> select Urusan Teknis -> Simpan -> PUT /surat-masuk/1528
    await act(async () => {
      tree.root.findByProps({ testID: "surat-masuk-penerus-btn-1528" }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: "surat-masuk-penerus-option-loc-2" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "surat-masuk-penerus-save-btn" }).props.onPress();
    });
    expect(mockPut).toHaveBeenCalledWith(
      "/surat-masuk/1528",
      expect.objectContaining({
        disposisi: expect.objectContaining({
          diteruskan_json: ["1. Ka Sub Bag TU", "Urusan Teknis"],
        }),
      })
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-diteruskan-1528" }))).toBe("Urusan Teknis");
    act(() => tree.unmount());

    // Read-only admin (surat.view only): hides Pilih penerus & contextual 3-dot menu
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      isModuleAdmin: () => true,
      can: (p: string) => p === "surat.view",
      user: {
        role: "admin",
        is_active: true,
        permissions: ["surat.view"],
      },
    });
    let viewerTree: any;
    await act(async () => {
      viewerTree = renderer.create(
        <ThemeProvider>
          <SuratMasukHistoryScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });
    expect(viewerTree.root.findByProps({ testID: "surat-masuk-card-1528" })).toBeTruthy();
    expect(viewerTree.root.findAllByProps({ testID: "surat-masuk-penerus-btn-1528" })).toHaveLength(0);
    expect(viewerTree.root.findAllByProps({ testID: "surat-masuk-menu-btn-1528" })).toHaveLength(0);
    expect(viewerTree.root.findByProps({ testID: "surat-masuk-batch-print-btn" })).toBeTruthy();
    act(() => viewerTree.unmount());
  });

  it("supports server-side pagination (10/page), cross-page bulk selection, and page reset on sifat filter", async () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      isModuleAdmin: () => true,
      can: () => true,
      user: { role: "admin", is_active: true, permissions: ["surat.view", "surat.update"] },
    });

    const page1Rows = Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i,
      no_agenda: String(100 + i),
      no_surat: `S.${100 + i}/K.18/2026`,
      tanggal_agenda: "2026-11-02",
      tanggal_surat: "2026-11-01",
      isi_ringkas: `Surat Halaman 1 Item ${i + 1}`,
      sifat_json: ["Biasa"],
    }));
    const page2Rows = [
      {
        id: 201,
        no_agenda: "201",
        no_surat: "S.201/K.18/2026",
        tanggal_agenda: "2026-11-03",
        tanggal_surat: "2026-11-02",
        isi_ringkas: "Surat Halaman 2 Item 1",
        sifat_json: ["Rahasia"],
      },
    ];

    (apiClient.get as jest.Mock).mockImplementation((url: string, opts?: any) => {
      if (url !== "/surat-masuk") return Promise.resolve({ data: { data: [] } });
      const pageNum = opts?.params?.page ?? 1;
      const sifatParam = opts?.params?.sifat;
      if (sifatParam === "Rahasia") {
        return Promise.resolve({
          data: {
            data: page2Rows,
            meta: { current_page: 1, last_page: 1, per_page: 10, total: 1 },
          },
        });
      }
      if (pageNum === 2) {
        return Promise.resolve({
          data: {
            data: page2Rows,
            meta: { current_page: 2, last_page: 3, per_page: 10, total: 25 },
          },
        });
      }
      return Promise.resolve({
        data: {
          data: page1Rows,
          meta: { current_page: 1, last_page: 3, per_page: 10, total: 25 },
        },
      });
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratMasukHistoryScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(apiClient.get).toHaveBeenCalledWith("/surat-masuk", {
      params: { page: 1, per_page: 10 },
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-page-info" }))).toBe("Hal 1 / 3");
    expect(tree.root.findByProps({ testID: "surat-masuk-prev-page" }).props.disabled).toBe(true);
    expect(tree.root.findByProps({ testID: "surat-masuk-next-page" }).props.disabled).toBe(false);

    // Check 1 item on Page 1
    act(() => {
      tree.root.findByProps({ testID: "surat-masuk-check-100" }).props.onPress();
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-batch-print-btn" }))).toMatch(
      /Cetak disposisi \(\s*1\s*\)/i
    );

    // Go to Page 2
    await act(async () => {
      tree.root.findByProps({ testID: "surat-masuk-next-page" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenCalledWith("/surat-masuk", {
      params: { page: 2, per_page: 10 },
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-page-info" }))).toBe("Hal 2 / 3");
    expect(tree.root.findByProps({ testID: "surat-masuk-card-201" })).toBeTruthy();

    // Check 1 item on Page 2 -> cross-page total becomes 2
    act(() => {
      tree.root.findByProps({ testID: "surat-masuk-check-201" }).props.onPress();
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-batch-print-btn" }))).toMatch(
      /Cetak disposisi \(\s*2\s*\)/i
    );

    // Switch filter to Rahasia -> resets page to 1 with sifat param & preserves overall Semua total (25)
    await act(async () => {
      tree.root.findByProps({ testID: "surat-masuk-filter-Rahasia" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenCalledWith("/surat-masuk", {
      params: { page: 1, per_page: 10, sifat: "Rahasia" },
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-page-info" }))).toBe("Hal 1 / 1");
    expect(flattenText(tree.root.findByProps({ testID: "surat-masuk-filter-Semua" }))).toContain("25");

    act(() => tree.unmount());
  });

  it("enforces Soft Forest Outgoing Correspondence Workspace Alternatif A, Search Toolbar B, Individual Metric Segments, text-only Tujuan, bare nomor, and RBAC on SuratKeluarScreen", async () => {
    expect(
      resolveOutgoingDocTypeLabel({ template_type: "surat_izin_cuti", status: "terdaftar" })
    ).toBe("Surat Izin Cuti");
    expect(resolveOutgoingDocTypeLabel({ template_type: null, status: "draft" })).toBe(
      "Naskah Dinas"
    );
    expect(
      resolveOutgoingDocTypeLabel({ template_type: "custom_unknown_key", status: "terdaftar" })
    ).toBe("custom_unknown_key");
    expect(formatSuratKeluarNomorDisplay("${nomor_naskah}")).toBe("Nomor belum final");
    expect(formatSuratKeluarNomorDisplay("S.${nomor_naskah}/K.18/2026")).toBe("Nomor belum final");
    expect(formatSuratKeluarNomorDisplay("-")).toBe("Nomor belum final");

    let resolveInitial: ((v: any) => void) | null = null;
    (apiClient.get as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInitial = resolve;
        })
    );

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratKeluarScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    // Loading state shows skeletons and "—" segment counts instead of zero
    expect(tree.root.findAllByProps({ testID: "surat-keluar-skeleton" }).length).toBeGreaterThanOrEqual(3);
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-all" }))).toContain("—");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-draft" }))).toContain("Draf");
    expect(tree.root.findAllByProps({ testID: "surat-keluar-title-card" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "surat-keluar-naskah-btn" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "surat-keluar-manual-btn" })).toHaveLength(0);

    const keluarPayload = {
      data: {
        data: [
          {
            id: 101,
            no_surat: "SI.316/K.18/TU/PEG.11.01/B/10/2026",
            tanggal_surat: "2026-11-17",
            tujuan_surat: "Suriawati Halim, S.Hut., M.P.",
            perihal: "Surat Izin Cuti Tahunan",
            template_type: "surat_izin_cuti",
            status: "terdaftar",
          },
          {
            id: 102,
            no_surat: "SI.610/K.18/TU/PEG.11.01/B/11/2026",
            tanggal_surat: "2026-11-16",
            tujuan_surat: "Tegar Anugrah, A.Md.Kom.",
            perihal: "Surat Izin Cuti Tahunan",
            template_type: "surat_izin_cuti",
            status: "terdaftar",
          },
          {
            id: 103,
            no_surat: "${nomor_naskah}",
            tanggal_surat: "2026-11-16",
            tujuan_surat: "Kepala Kepolisian Resor Kutai Barat di Barong Tongkok",
            perihal:
              "Laporan Kegiatan Penambangan Emas Tanpa Izin (PETI) Di Dalam Kawasan Konservasi Suaka Margasatwa Kelian",
            template_type: null,
            status: "draft",
          },
        ],
        meta: { total: 3 },
      },
    };

    await act(async () => {
      resolveInitial!(keluarPayload);
    });

    // Single header + Alternative B search box colors
    const header = tree.root.findByProps({ testID: "surat-header" });
    expect(flattenText(header)).toContain("Agenda Surat Keluar");
    expect(flattenText(header)).toContain("3 surat keluar");
    const searchBox = tree.root.findByProps({ testID: "surat-keluar-search-box" });
    expect(JSON.stringify(searchBox.props.style)).toContain(SURAT_SURFACES.light.cardBg);
    expect(tree.root.findByProps({ testID: "surat-keluar-search-input" }).props.placeholder).toBe(
      "Cari surat atau tujuan..."
    );

    // Three-column Individual Metric Segments with "Draf" label and actual counts
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-all" }))).toContain("3");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-terdaftar" }))).toContain("2");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-draft" }))).toContain("Draf");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-tab-draft" }))).toContain("1");

    // Human-readable label, status casing, bare nomor, text-only tujuan (zero icons), single date panel
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-type-101" }))).toBe("Surat Izin Cuti");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-status-101" }))).toBe("Terdaftar");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-nosurat-101" }))).toBe(
      "SI.316/K.18/TU/PEG.11.01/B/10/2026"
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-card-101" }))).not.toContain(
      "No. surat:"
    );
    const tujuanSection101 = tree.root.findByProps({ testID: "surat-keluar-tujuan-section-101" });
    expect(flattenText(tujuanSection101)).toContain("Tujuan surat");
    expect(flattenText(tujuanSection101)).toContain("Suriawati Halim, S.Hut., M.P.");
    expect(
      tujuanSection101.findAll((node: any) => typeof node.props?.name === "string")
    ).toHaveLength(0);
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-date-101" }))).toBe("17 Nov 2026");

    // Draft card shows Naskah Dinas + Draf + Nomor belum final
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-type-103" }))).toBe("Naskah Dinas");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-status-103" }))).toBe("Draf");
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-nosurat-103" }))).toBe(
      "Nomor belum final"
    );

    // Filter to Draf and verify Refresh preserves filter state
    act(() => {
      tree.root.findByProps({ testID: "surat-keluar-tab-draft" }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "surat-keluar-card-101" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "surat-keluar-card-103" })).toBeTruthy();

    (apiClient.get as jest.Mock).mockResolvedValueOnce(keluarPayload);
    await act(async () => {
      tree.root.findByProps({ testID: "surat-keluar-refresh-btn" }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "surat-keluar-card-101" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "surat-keluar-card-103" })).toBeTruthy();

    // Search no-match empty state
    act(() => {
      tree.root.findByProps({ testID: "surat-keluar-search-input" }).props.onChangeText("ZZZ_TIDAK_ADA");
    });
    expect(flattenText(tree.root.findByProps({ testID: "surat-keluar-empty" }))).toContain(
      "Tidak ada hasil pencarian"
    );
    act(() => {
      tree.root.findByProps({ testID: "surat-keluar-search-clear-btn" }).props.onPress();
    });
    act(() => tree.unmount());

    // Read-only viewer hides contextual action menu trigger completely
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "surat",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
      can: (p: string) => p === "surat.view",
      user: {
        id: 99,
        role: "user",
        is_active: true,
        access_modules: ["surat"],
        module_roles: { surat: "viewer" },
        permissions: ["surat.view"],
      },
    });
    (apiClient.get as jest.Mock).mockResolvedValueOnce(keluarPayload);
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratKeluarScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });
    expect(tree.root.findAllByProps({ testID: "surat-keluar-menu-101" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "surat-keluar-preview-101" })).toBeTruthy();
    act(() => tree.unmount());

    // Error state renders distinctly when initial load fails
    (apiClient.get as jest.Mock).mockRejectedValueOnce(new Error("Server error 500"));
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratKeluarScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });
    expect(tree.root.findByProps({ testID: "surat-keluar-error" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "surat-keluar-retry-btn" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "surat-keluar-empty" })).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("enforces Soft Forest Correspondence Service Directory Alternatif A, single header, no redundant badges, dynamic template count, info panel, and fail-closed RBAC on SuratMoreScreen", async () => {
    const { Alert } = require("react-native");
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        status: "success",
        data: Array.from({ length: 22 }, (_, i) => ({
          id: i + 1,
          key: `tpl_${i + 1}`,
          nama: `Format ${i + 1}`,
        })),
      },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratMoreScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    // Single compact header matching Agenda Surat Masuk & Keluar (no floating title card or duplicate title)
    const header = tree.root.findByProps({ testID: "surat-header" });
    expect(flattenText(header)).toContain("Lainnya");
    expect(flattenText(header)).toContain("Layanan & pengaturan persuratan");
    expect(flattenText(header)).not.toContain("Persuratan");
    expect(tree.root.findAllByProps({ testID: "surat-more-title-card" })).toHaveLength(0);

    // Grouped sections without redundant AKTIF / PORTAL WEB badges
    expect(flattenText(tree.root.findByProps({ testID: "surat-more-section-persuratan" }))).toBe(
      "Layanan persuratan"
    );
    expect(flattenText(tree.root.findByProps({ testID: "surat-more-section-portal" }))).toBe(
      "Layanan Portal Web"
    );
    expect(tree.root.findByProps({ testID: "surat-more-persuratan-divider" })).toBeTruthy();

    const fullText = flattenText(tree.toJSON());
    expect(fullText).not.toContain("AKTIF");
    expect(fullText).not.toContain("PORTAL WEB");
    expect(fullText).toContain("Rekapitulasi & Laporan");
    expect(fullText).toContain("Buku agenda dan statistik surat");
    expect(fullText).toContain("Tata Naskah Dinas");
    expect(fullText).not.toContain("Tata Naskah Dinas (3 Favorit)");
    expect(fullText).toContain("Surat Dinas, Nota Dinas dan Memorandum");
    expect(flattenText(tree.root.findByProps({ testID: "surat-more-settings-desc" }))).toBe(
      "22 format naskah dinas dan editor dokumen A4"
    );

    // Portal Web row uses honest Alert info behavior without misleading external-link icon
    const settingsRow = tree.root.findByProps({ testID: "surat-more-settings" });
    const iconNames = settingsRow
      .findAll((node: any) => typeof node.props?.name === "string")
      .map((node: any) => node.props.name);
    expect(iconNames).not.toContain("open-outline");
    expect(iconNames).toContain("information-circle-outline");

    act(() => {
      settingsRow.props.onPress();
    });
    expect(alertSpy).toHaveBeenCalledWith(
      "Katalog & Pengaturan Template",
      expect.stringContaining("22 format")
    );

    // Existing routes preserved
    act(() => {
      tree.root.findByProps({ testID: "surat-more-laporan" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratLaporan");

    act(() => {
      tree.root.findByProps({ testID: "surat-more-naskah" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratNaskahForm");

    // Information panel uses soft teal text without warning/error copy
    const infoPanel = tree.root.findByProps({ testID: "surat-more-info-panel" });
    expect(flattenText(infoPanel)).toContain("Informasi layanan");
    expect(flattenText(infoPanel)).toContain(
      "Katalog lengkap dan konfigurasi template naskah dinas tersedia melalui Portal Web."
    );
    act(() => tree.unmount());

    // Inactive / unpermitted account hides empty headings/cards and renders safe empty card
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: () => false,
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
      can: () => false,
      user: { id: 88, role: "user", is_active: false, access_modules: [] },
    });
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <SuratMoreScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });
    expect(tree.root.findAllByProps({ testID: "surat-more-section-persuratan" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "surat-more-section-portal" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "surat-more-info-panel" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "surat-more-empty" })).toBeTruthy();

    alertSpy.mockRestore();
    act(() => tree.unmount());
  });
});
