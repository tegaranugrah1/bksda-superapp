/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import KepegawaianTabs from "../KepegawaianTabs";
import { KepegawaianDashboardScreen } from "@/features/kepegawaian/KepegawaianDashboardScreen";
import { usePermissions } from "@/lib/permissions";
import { apiClient } from "@/lib/api/client";
import { ThemeProvider } from "@/theme/ThemeContext";

jest.setTimeout(30000);

const capturedTabScreens: Record<string, React.ComponentType<any>> = {};
let capturedTabBar: ((props: any) => React.ReactNode) | null = null;
const mockTabNav = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => false };

jest.mock("@/lib/permissions", () => ({
  usePermissions: jest.fn(),
}));

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("@/hooks/useForegroundRefresh", () => ({
  useForegroundRefresh: jest.fn(),
}));

jest.mock("@/hooks/useReverbRefresh", () => ({
  useReverbRefresh: jest.fn(),
}));

jest.mock("@/components/motion/AnimateUi", () => ({
  AnimateUiScreen: ({ children }: any) => children,
  useAnimateUiProgress: () => 1,
}));

jest.mock("@/components/ui/GlassCard", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { GlassCard: ({ children, ...rest }: any) => React.createElement(View, rest, children) };
});

jest.mock("@react-navigation/bottom-tabs", () => {
  const React = require("react");
  return {
    createBottomTabNavigator: () => ({
      Navigator: ({ children, tabBar }: any) => {
        capturedTabBar = tabBar;
        return React.createElement("TabNavigator", null, children);
      },
      Screen: ({ name, component }: any) => {
        capturedTabScreens[name] = component;
        return React.createElement("TabScreen", { name });
      },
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
    useRoute: () => ({ params: {} }),
  };
});

jest.mock("@/features/kepegawaian/KepegawaianScreen", () => ({ KepegawaianScreen: () => null }));
jest.mock("@/features/kepegawaian/TambahPegawaiScreen", () => ({ TambahPegawaiScreen: () => null }));
jest.mock("@/features/kepegawaian/BuatSuratTugasScreen", () => {
  const React = require("react");
  const { View, Text, TouchableOpacity } = require("react-native");
  return {
    BuatSuratTugasScreen: (props: any) =>
      React.createElement(
        View,
        { testID: "mock-st-builder" },
        React.createElement(Text, null, props.editData?.nomor_surat || ""),
        React.createElement(TouchableOpacity, { testID: "mock-st-builder-back", onPress: props.onBack })
      ),
  };
});
jest.mock("@/features/kepegawaian/screens/InboxSuratCutiScreen", () => ({ InboxSuratCutiScreen: () => null }));

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

describe("KepegawaianTabs & KepegawaianShell", () => {
  const mockParentNav = { navigate: jest.fn() };
  const mockOuterNav = {
    navigate: jest.fn(),
    getParent: () => mockParentNav,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTabBar = null;
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "kepegawaian",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      can: () => false,
      user: { id: 1, role: "admin", access_modules: ["kepegawaian"] },
    });
    (apiClient.get as jest.Mock).mockRejectedValue(new Error("offline"));
  });

  it("blocks access and redirects to Dashboard when kepegawaian module is unauthorized", () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: () => false,
      user: { id: 2, role: "user", access_modules: [] },
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<KepegawaianTabs navigation={mockOuterNav} />);
    });

    expect(mockParentNav.navigate).toHaveBeenCalledWith("Dashboard");
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });

  it("renders Portal-style 5-slot Kepegawaian bottom nav, opens Quick Actions, and hides on form routes", () => {
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianTabs navigation={mockOuterNav} />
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

    expect(navTree.root.findByProps({ testID: "kepegawaian-bottom-nav" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "kepegawaian-tab-Beranda" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "kepegawaian-tab-Pegawai" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "kepegawaian-tab-SuratTugas" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "kepegawaian-tab-Cuti" })).toBeTruthy();

    act(() => {
      navTree.root.findByProps({ testID: "kepegawaian-fab-btn" }).props.onPress();
    });

    const buatStBtn = tree.root.findByProps({ testID: "quick-action-buat-st" });
    const catatSiBtn = tree.root.findByProps({ testID: "quick-action-catat-si" });
    const tambahPegawaiBtn = tree.root.findByProps({ testID: "quick-action-tambah-pegawai" });
    expect(tree.root.findByProps({ testID: "kepegawaian-fab-sheet" })).toBeTruthy();
    expect(buatStBtn).toBeTruthy();
    expect(catatSiBtn).toBeTruthy();
    expect(flattenText(catatSiBtn)).toContain("Catat SI");
    expect(tambahPegawaiBtn).toBeTruthy();
    expect(flattenText(tree.root.findByProps({ testID: "kepegawaian-fab-sheet" }))).not.toContain("Tutup Menu");

    act(() => {
      catatSiBtn.props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Cuti", { openCatatSiAt: expect.any(Number) });

    act(() => {
      navTree.root.findByProps({ testID: "kepegawaian-fab-btn" }).props.onPress();
    });
    act(() => {
      tree.root.findByProps({ testID: "quick-action-tambah-pegawai" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("TambahPegawai");

    let hiddenNavTree: any;
    act(() => {
      hiddenNavTree = renderer.create(
        <ThemeProvider>
          <>
            {capturedTabBar!({
              state: { index: 0, routes: [{ name: "BuatSuratTugas" }] },
              navigation: mockTabNav,
            })}
          </>
        </ThemeProvider>
      );
    });
    expect(hiddenNavTree.root.findAllByProps({ testID: "kepegawaian-bottom-nav" })).toHaveLength(0);

    act(() => {
      hiddenNavTree.unmount();
      navTree.unmount();
      tree.unmount();
    });
  });

  it("renders Kepegawaian blue header + soft canvas (light & dark), without fake preload data, and switches ST segments", async () => {
    let dashTree: any;
    await act(async () => {
      dashTree = renderer.create(
        <ThemeProvider>
          <KepegawaianDashboardScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    const header = dashTree.root.findByProps({ testID: "kepegawaian-header" });
    const body = dashTree.root.findByProps({ testID: "kepegawaian-body" });
    expect(JSON.stringify(header.props.style)).toContain("#B4C7DF");
    expect(JSON.stringify(body.props.style)).toContain("#EDF2F7");
    expect(JSON.stringify(body.props.style)).toContain("\"borderTopLeftRadius\":28");
    expect(dashTree.root.findByProps({ testID: "kepegawaian-portal-btn" })).toBeTruthy();
    expect(dashTree.root.findByProps({ testID: "kepegawaian-hero-bento" })).toBeTruthy();
    expect(dashTree.root.findByProps({ testID: "kepegawaian-card-st" })).toBeTruthy();
    expect(dashTree.root.findByProps({ testID: "kepegawaian-card-cuti" })).toBeTruthy();
    expect(dashTree.root.findByProps({ testID: "kepegawaian-satker-card" })).toBeTruthy();

    act(() => {
      dashTree.root.findByProps({ testID: "kepegawaian-theme-btn" }).props.onPress();
    });
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "kepegawaian-header" }).props.style)).toContain("#263E59");
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "kepegawaian-body" }).props.style)).toContain("#141E2A");

    const text = flattenText(dashTree.toJSON());
    expect(text).toContain("Kepegawaian");
    expect(text).toContain("Pengelolaan SDM & administrasi");
    expect(text).toContain("Total personil");
    expect(text).toContain("Daftar pegawai");
    expect(text).not.toContain("Kepegawaian • BKSDA Kaltim");
    expect(text).not.toContain("Kementerian Kehutanan");
    expect(text).not.toContain("Buat Surat Tugas");
    expect(text).not.toContain("Opname Fisik ATK");
    expect(text).not.toContain("150");

    if (!capturedTabScreens.SuratTugas) {
      let mountTree: any;
      await act(async () => {
        mountTree = renderer.create(
          <ThemeProvider>
            <KepegawaianTabs navigation={mockOuterNav} />
          </ThemeProvider>
        );
      });
      act(() => mountTree.unmount());
    }
    const SuratTugasHub = capturedTabScreens.SuratTugas;
    expect(SuratTugasHub).toBeDefined();

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: [
          {
            id: 501,
            status: "approved",
            nomor_surat: "ST.101/K.18/TU/2026",
            maksud_tujuan:
              "Melaksanakan perjalanan dinas dalam rangka Patroli Karhutla sampai di Berau, selama 3 (tiga) hari terhitung mulai tanggal 10 s/d 12 November 2026; Membuat laporan tertulis paling lambat 7 (tujuh) hari kerja setelah selesainya kegiatan tersebut.",
            tempat_tujuan: "SKW III Balikpapan",
            tanggal_mulai: "2026-11-10",
            tanggal_selesai: "2026-11-12",
            sumber_dana: "dipa",
            has_file: true,
            file_surat_path: "lampiran-501.pdf",
            personel_summary: "Budi Santoso +1 lainnya",
            employees: [
              { nama_lengkap: "Budi Santoso", nip: "1985" },
              { nama_lengkap: "Siti Aminah", nip: "1990" },
            ],
          },
          {
            id: 502,
            status: "pending",
            nomor_surat: "",
            maksud_tujuan: "Melaksanakan kegiatan rapat koordinasi wilayah",
            tempat_tujuan: "Samarinda",
            tanggal_mulai: "2026-11-15",
            tanggal_selesai: "2026-11-15",
            employees: [{ nama_lengkap: "Siti Aminah", nip: "1990" }],
          },
        ],
      },
    });

    let hubTree: any;
    await act(async () => {
      hubTree = renderer.create(
        <ThemeProvider>
          <SuratTugasHub navigation={mockTabNav} route={{}} />
        </ThemeProvider>
      );
    });

    const hubHeaderText = flattenText(hubTree.root.findByProps({ testID: "kepegawaian-header" }));
    expect(hubHeaderText).toContain("Surat Tugas");
    expect(hubHeaderText).not.toContain("Inbox Surat Tugas");
    expect(hubTree.root.findAllByProps({ testID: "st-hub-create-btn" })).toHaveLength(0);
    expect(hubTree.root.findAllByProps({ testID: "inbox-st-create-btn" })).toHaveLength(0);
    expect(hubTree.root.findByProps({ testID: "st-hub-refresh-btn" })).toBeTruthy();
    expect(hubTree.root.findByProps({ placeholder: "Cari surat tugas..." })).toBeTruthy();
    expect(hubTree.root.findAllByProps({ testID: "st-segment-riwayat" })).toHaveLength(0);
    expect(flattenText(hubTree.toJSON())).not.toContain("Riwayat & Sampah");

    const primaryStSegs = hubTree.root.findByProps({ testID: "inbox-st-segments" });
    const secondaryStSegs = hubTree.root.findByProps({ testID: "inbox-st-secondary-segments" });
    expect(
      new Set(
        primaryStSegs
          .findAllByProps({ accessibilityRole: "tab" })
          .map((n: any) => n.props.testID)
          .filter(Boolean)
      ).size
    ).toBe(3);
    expect(
      new Set(
        secondaryStSegs
          .findAllByProps({ accessibilityRole: "tab" })
          .map((n: any) => n.props.testID)
          .filter(Boolean)
      ).size
    ).toBe(3);
    expect(secondaryStSegs.findByProps({ testID: "inbox-st-filter-draft" })).toBeTruthy();
    expect(secondaryStSegs.findByProps({ testID: "inbox-st-filter-rejected" })).toBeTruthy();
    expect(secondaryStSegs.findByProps({ testID: "inbox-st-filter-trashed" })).toBeTruthy();
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-all" }))).toContain("Semua 2");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-pending" }))).toContain("Menunggu 1");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-approved" }))).toContain("Diterbitkan 1");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-draft" }))).toContain("Draf 0");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-rejected" }))).toContain("Ditolak 0");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-trashed" }))).toContain("Sampah 0");
    expect(hubTree.root.findAllByProps({ testID: "inbox-st-list-transition" }).length).toBeGreaterThan(0);

    const runningCardText = flattenText(hubTree.root.findByProps({ testID: "inbox-st-card-501" }));
    expect(runningCardText).toContain("SEDANG DINAS");
    expect(runningCardText).toContain("ST.101/K.18/TU/2026");
    expect(runningCardText).toContain("Patroli Karhutla");
    expect(runningCardText).toContain("10 Nov 2026 – 12 Nov 2026");
    expect(runningCardText).not.toContain("SPPD Aktif");
    expect(runningCardText).toContain("Lihat Surat");

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-filter-approved" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "inbox-st-card-501" })).toBeTruthy();
    expect(hubTree.root.findAllByProps({ testID: "inbox-st-card-502" })).toHaveLength(0);
    expect(flattenText(hubTree.toJSON())).not.toContain("rapat koordinasi");

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-filter-pending" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "inbox-st-card-502" })).toBeTruthy();
    expect(hubTree.root.findAllByProps({ testID: "inbox-st-card-501" })).toHaveLength(0);

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-filter-all" }).props.onPress();
    });

    const initialDetailModal = hubTree.root.findByProps({ testID: "st-detail-modal" });
    expect(initialDetailModal.props.visible).toBe(false);
    expect(initialDetailModal.props.animationType).toBe("slide");

    // Open Detail Surat Tugas view: opens in slide Modal matching Detail Pegawai while keeping hub mounted
    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-card-501" }).props.onPress();
    });
    const openedDetailModal = hubTree.root.findByProps({ testID: "st-detail-modal" });
    expect(openedDetailModal.props.visible).toBe(true);
    expect(openedDetailModal.props.animationType).toBe("slide");
    expect(hubTree.root.findAllByProps({ testID: "st-hub-create-btn" })).toHaveLength(0);
    expect(flattenText(openedDetailModal.findByProps({ testID: "kepegawaian-header" }))).toContain(
      "Detail Surat Tugas"
    );
    expect(flattenText(openedDetailModal.findByProps({ testID: "st-detail-status-badge" }))).toContain("SEDANG DINAS");
    expect(flattenText(openedDetailModal.findByProps({ testID: "st-detail-primary-btn" }))).toContain("Lihat Surat Tugas");
    expect(flattenText(openedDetailModal.findByProps({ testID: "st-detail-download-btn" }))).toContain("Unduh");
    expect(flattenText(openedDetailModal.findByProps({ testID: "st-detail-view-doc-btn" }))).toContain("Lihat");
    expect(flattenText(openedDetailModal.findByProps({ testID: "st-detail-archive-btn" }))).toContain("Hapus");
    const detailText = flattenText(openedDetailModal);
    expect(detailText).toContain("Daftar Personil Ditugaskan");
    expect(detailText).toMatch(/2\s+Personil/);
    expect(detailText).not.toMatch(/2\s+Orang/);
    expect(detailText).toContain("Budi Santoso");
    expect(detailText).toContain("Siti Aminah");
    expect(detailText).not.toContain("+1 lainnya");
    expect(detailText).toContain("Melaksanakan perjalanan dinas dalam rangka Patroli Karhutla sampai di Berau");
    expect(detailText).not.toContain("Membuat laporan");
    expect(detailText).not.toContain("selama 3");
    expect(detailText).toContain("Rincian Penugasan & Dokumen");
    expect(detailText.indexOf("Daftar Personil Ditugaskan")).toBeLessThan(
      detailText.indexOf("Rincian Penugasan & Dokumen")
    );

    // Open ST Builder ("Lihat Surat Tugas" / "Proses Sekarang") in nested slide modal, then Back returns to Detail ST first
    await act(async () => {
      openedDetailModal.findByProps({ testID: "st-detail-primary-btn" }).props.onPress();
    });
    const builderModal = hubTree.root.findByProps({ testID: "st-builder-modal" });
    expect(builderModal.props.visible).toBe(true);
    expect(builderModal.props.animationType).toBe("slide");
    expect(flattenText(builderModal.findByProps({ testID: "mock-st-builder" }))).toContain("ST.101/K.18/TU/2026");
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(true);

    await act(async () => {
      builderModal.findByProps({ testID: "mock-st-builder-back" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "st-builder-modal" }).props.visible).toBe(false);
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(true);

    await act(async () => {
      openedDetailModal.findByProps({ testID: "kepegawaian-back-btn" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(false);
    expect(flattenText(hubTree.root.findByProps({ testID: "kepegawaian-header" }))).toContain("Surat Tugas");

    // Switch to Sampah chip -> fetches ?trashed=true&per_page=50, supports quick Pulihkan & detail Pulihkan / Hapus Permanen
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("trashed=true")) {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 777,
                status: "draft",
                nomor_surat: "ST.777/K.18/TU/2026",
                maksud_tujuan: "Melaksanakan Patroli Sampah",
                tempat_tujuan: "Berau",
                tanggal_mulai: "2026-11-20",
                tanggal_selesai: "2026-11-20",
                deleted_at: "2026-11-20T00:00:00Z",
                employees: [{ nama_lengkap: "Budi Santoso", nip: "1985" }],
              },
            ],
          },
        });
      }
      if (url.includes("/surat-tugas/status-counts")) {
        return Promise.resolve({
          data: { all: 2, pending: 1, approved: 1, draft: 0, rejected: 0, trashed: 1 },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-filter-trashed" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenCalledWith("/surat-tugas?trashed=true&per_page=50");
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-restore-btn-777" }))).toContain("Pulihkan");

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-card-777" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(true);
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-restore-btn" }))).toContain("Pulihkan");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-force-delete-btn" }))).toContain(
      "Hapus Permanen"
    );

    (apiClient.post as jest.Mock).mockResolvedValueOnce({ data: { ok: true } });
    await act(async () => {
      hubTree.root.findByProps({ testID: "st-detail-restore-btn" }).props.onPress();
    });
    await act(async () => {
      hubTree.root.findByProps({ accessibilityLabel: "Pulihkan" }).props.onPress();
    });
    expect(apiClient.post).toHaveBeenCalledWith("/surat-tugas/777/restore");
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(false);

    // Re-open trashed card & test Hapus Permanen (DELETE /surat-tugas/777/force)
    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-card-777" }).props.onPress();
    });
    (apiClient.delete as jest.Mock).mockResolvedValueOnce({ data: { ok: true } });
    await act(async () => {
      hubTree.root.findByProps({ testID: "st-detail-force-delete-btn" }).props.onPress();
    });
    await act(async () => {
      hubTree.root.findByProps({ accessibilityLabel: "Hapus Permanen" }).props.onPress();
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/surat-tugas/777/force");
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(false);

    act(() => {
      hubTree.unmount();
      dashTree.unmount();
    });
  });

  it("hides force-delete action on trashed ST when global admin is viewer in kepegawaian module", async () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "kepegawaian",
      isSuperAdmin: () => false,
      isAdmin: () => true,
      can: () => false,
      user: {
        id: 8,
        role: "admin",
        access_modules: ["kepegawaian"],
        module_roles: { kepegawaian: "viewer" },
      },
    });
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("trashed=true")) {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 888,
                status: "draft",
                nomor_surat: "ST.888/K.18/TU/2026",
                maksud_tujuan: "Patroli",
                tempat_tujuan: "Berau",
                tanggal_mulai: "2026-11-20",
                tanggal_selesai: "2026-11-20",
                deleted_at: "2026-11-20T00:00:00Z",
                employees: [],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    if (!capturedTabScreens.SuratTugas) {
      let mountTree: any;
      await act(async () => {
        mountTree = renderer.create(
          <ThemeProvider>
            <KepegawaianTabs navigation={mockOuterNav} />
          </ThemeProvider>
        );
      });
      act(() => mountTree.unmount());
    }
    const SuratTugasHub = capturedTabScreens.SuratTugas;
    let hubTree: any;
    await act(async () => {
      hubTree = renderer.create(
        <ThemeProvider>
          <SuratTugasHub navigation={mockTabNav} route={{ params: { initialFilter: "trashed" } }} />
        </ThemeProvider>
      );
    });

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-card-888" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "st-detail-modal" }).props.visible).toBe(true);
    expect(hubTree.root.findAllByProps({ testID: "st-detail-force-delete-btn" })).toHaveLength(0);

    act(() => {
      hubTree.unmount();
    });
  });

  it("renders populated Blue Bento Workspace Dashboard without duplicate Buat ST CTA and handles empty activity + satker navigation", async () => {
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          total_employees: 151,
          active_surat_tugas: 4,
          pending_cuti: 2,
          active_rate: "99.3%",
          recent_activities: [],
          satker_breakdown: [
            { code: "balai", name: "Kantor Balai (Samarinda)", count: 34, percentage: 23 },
            { code: "skw1", name: "Seksi KSDA Wilayah I Berau", count: 30, percentage: 20 },
          ],
        },
      },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianDashboardScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    const fullText = flattenText(tree.toJSON()).replace(/\s+/g, " ");
    expect(fullText).toContain("Total personil");
    expect(fullText).toContain("151");
    expect(fullText).toContain("99.3% keaktifan");
    expect(fullText).not.toContain("99.3%%");
    expect(fullText).toContain("Daftar pegawai");
    expect(fullText).toContain("Administrasi SDM");
    expect(fullText).toContain("Surat tugas aktif");
    expect(fullText).toContain("Review cuti");
    expect(fullText).toContain("Aktivitas terkini");
    expect(fullText).toContain("Belum ada aktivitas terbaru");
    expect(fullText).toContain("Sebaran personil");
    expect(fullText).toContain("2 wilayah");
    expect(fullText).toContain("Kantor Balai (Samarinda)");
    expect(fullText).toMatch(/34\s*\(\s*23\s*%\)/);
    expect(fullText).not.toContain("Buat Surat Tugas");

    act(() => {
      tree.root.findByProps({ testID: "kepegawaian-hero-employees-btn" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Pegawai", undefined);

    act(() => {
      tree.root.findByProps({ testID: "kepegawaian-card-st" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("SuratTugas", undefined);

    act(() => {
      tree.root.findByProps({ testID: "kepegawaian-card-cuti" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Cuti", undefined);

    act(() => {
      tree.unmount();
    });
  });

  it("hides admin-only FAB actions Catat SI and Tambah Pegawai for non-admin user", () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "kepegawaian",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      can: () => false,
      user: { id: 3, role: "user", access_modules: ["kepegawaian"] },
    });

    let tree: any;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianTabs navigation={mockOuterNav} />
        </ThemeProvider>
      );
    });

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

    act(() => {
      navTree.root.findByProps({ testID: "kepegawaian-fab-btn" }).props.onPress();
    });

    expect(tree.root.findByProps({ testID: "quick-action-buat-st" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "quick-action-catat-si" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "quick-action-tambah-pegawai" })).toHaveLength(0);

    act(() => {
      navTree.unmount();
      tree.unmount();
    });
  });
});
