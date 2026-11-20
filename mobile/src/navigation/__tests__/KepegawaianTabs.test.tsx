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
jest.mock("@/features/kepegawaian/BuatSuratTugasScreen", () => ({ BuatSuratTugasScreen: () => null }));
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
    const tambahPegawaiBtn = tree.root.findByProps({ testID: "quick-action-tambah-pegawai" });
    expect(buatStBtn).toBeTruthy();
    expect(tambahPegawaiBtn).toBeTruthy();

    act(() => {
      tambahPegawaiBtn.props.onPress();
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
    expect(JSON.stringify(header.props.style)).toContain("#1e40af");
    expect(JSON.stringify(body.props.style)).toContain("#eff6ff");
    expect(dashTree.root.findByProps({ testID: "kepegawaian-portal-btn" })).toBeTruthy();

    act(() => {
      dashTree.root.findByProps({ testID: "kepegawaian-theme-btn" }).props.onPress();
    });
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "kepegawaian-body" }).props.style)).toContain("#11161d");

    const text = flattenText(dashTree.toJSON());
    expect(text).toContain("Kepegawaian • BKSDA Kaltim");
    expect(text).not.toContain("Opname Fisik ATK");
    expect(text).not.toContain("150");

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

    const titleCardText = flattenText(hubTree.root.findByProps({ testID: "st-hub-title-card" }));
    expect(titleCardText).toContain("Inbox Surat Tugas");
    expect(titleCardText).toContain("Buat ST");
    expect(hubTree.root.findByProps({ testID: "st-hub-refresh-btn" })).toBeTruthy();
    expect(flattenText(hubTree.root.findByProps({ testID: "inbox-st-filter-running" }))).toContain("Berjalan 1");

    const runningCardText = flattenText(hubTree.root.findByProps({ testID: "inbox-st-card-501" }));
    expect(runningCardText).toContain("SEDANG DINAS");
    expect(runningCardText).toContain("ST.101/K.18/TU/2026");
    expect(runningCardText).toContain("Patroli Karhutla");
    expect(runningCardText).toContain("10 Nov 2026 – 12 Nov 2026");
    expect(runningCardText).not.toContain("SPPD Aktif");
    expect(runningCardText).toContain("Lihat Surat");

    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-filter-running" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "inbox-st-card-501" })).toBeTruthy();
    expect(hubTree.root.findAllByProps({ testID: "inbox-st-card-502" })).toHaveLength(0);
    expect(flattenText(hubTree.toJSON())).not.toContain("rapat koordinasi");

    // Open Detail Surat Tugas view: switches to Detail Pegawai-style header + 3-card left-aligned layout
    await act(async () => {
      hubTree.root.findByProps({ testID: "inbox-st-card-501" }).props.onPress();
    });
    expect(hubTree.root.findAllByProps({ testID: "st-hub-title-card" })).toHaveLength(0);
    expect(flattenText(hubTree.root.findByProps({ testID: "kepegawaian-header" }))).toContain("Detail Surat Tugas");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-status-badge" }))).toContain("SEDANG DINAS");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-primary-btn" }))).toContain("Lihat Surat Tugas");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-download-btn" }))).toContain("Unduh");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-view-doc-btn" }))).toContain("Lihat");
    expect(flattenText(hubTree.root.findByProps({ testID: "st-detail-archive-btn" }))).toContain("Arsipkan");
    const detailText = flattenText(hubTree.toJSON());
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

    await act(async () => {
      hubTree.root.findByProps({ testID: "kepegawaian-back-btn" }).props.onPress();
    });
    expect(hubTree.root.findByProps({ testID: "st-hub-title-card" })).toBeTruthy();

    const riwayatSeg = hubTree.root.findByProps({ testID: "st-segment-riwayat" });
    await act(async () => {
      riwayatSeg.props.onPress();
    });

    const hubText = flattenText(hubTree.toJSON());
    expect(hubText).toContain("Sampah ST");

    act(() => {
      hubTree.unmount();
      dashTree.unmount();
    });
  });
});
