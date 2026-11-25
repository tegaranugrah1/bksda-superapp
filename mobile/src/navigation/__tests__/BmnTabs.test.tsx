/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import BmnTabs from "../BmnTabs";
import { BmnDashboardScreen } from "@/features/bmn/screens/BmnDashboardScreen";
import BmnLoansScreen from "@/features/bmn/screens/BmnLoansScreen";
import BmnMoreScreen from "@/features/bmn/screens/BmnMoreScreen";
import BmnMaintenanceScreen from "@/features/bmn/screens/BmnMaintenanceScreen";
import { BMN_SURFACES, resolveCanManageBmnDisposal } from "@/features/bmn/BmnShell";
import { computeAssetConditionSummary } from "@/features/bmn/components/ConditionDistributionRing";
import { usePermissions } from "@/lib/permissions";
import { apiClient } from "@/lib/api/client";
import { ThemeProvider } from "@/theme/ThemeContext";

jest.setTimeout(30000);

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

jest.mock("@/lib/auth/tokenStorage", () => ({
  getSessionVersion: () => 1,
}));

jest.mock("@/hooks/useForegroundRefresh", () => ({
  useForegroundRefresh: jest.fn(),
}));

jest.mock("@/components/motion/AnimateUi", () => ({
  AnimateUiScreen: ({ children }: any) => children,
  useAnimateUiProgress: () => ({
    interpolate: jest.fn(() => "50%"),
  }),
}));

jest.mock("@/components/ui/GlassCard", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    GlassCard: ({ children, ...rest }: any) => React.createElement(View, rest, children),
  };
});

jest.mock("@/components/ui/FabMenu", () => ({
  FabMenu: () => null,
}));

jest.mock("@/components/ui/ConfirmModal", () => ({
  ConfirmModal: () => null,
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

jest.mock("@/features/bmn/screens/BmnListScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/features/bmn/screens/BmnDetailScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/features/bmn/screens/BmnFormScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/features/bmn/screens/BmnPhotoCaptureScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/features/bmn/screens/BmnLoanCreateScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/features/bmn/screens/BmnLoanScreen", () => ({
  __esModule: true,
  default: () => null,
}));

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

function buildRichStatsPayload() {
  return {
    data: {
      data: {
        total_asset: 1650,
        total_asset_value: 65_133_380_619,
        active_loans_count: 2,
        overdue_loans: [
          {
            id: 401,
            borrower: "Tegar Anugrah, A.Md.Kom.",
            asset: "Lap Top",
            asset_id: 901,
            due_date: "2026-11-07",
          },
          {
            id: 402,
            borrower: "Bahari Tao Hutabarat, S.Hut.",
            asset: "GPS Receiver",
            asset_id: 902,
            due_date: "2026-11-24",
          },
        ],
        asset_by_condition: {
          Baik: 1167,
          "Rusak Ringan": 399,
          "Rusak Berat": 84,
        },
        asset_by_jenis: [
          { jenis_bmn: "Mesin peralatan non TIK", total: 1085, total_nilai: 7_770_000_000 },
          { jenis_bmn: "Mesin peralatan khusus TIK", total: 243, total_nilai: 2_980_000_000 },
          { jenis_bmn: "Alat besar", total: 157, total_nilai: 1_990_000_000 },
          { jenis_bmn: "Alat angkutan bermotor", total: 94, total_nilai: 17_040_000_000 },
          { jenis_bmn: "Alat laboratorium", total: 42, total_nilai: 450_000_000 },
        ],
        asset_by_lokasi: [
          { lokasi_ruang: "Tanpa Lokasi", total: 427 },
          { lokasi_ruang: "05 - Umum", total: 167 },
          { lokasi_ruang: "04 - Rapat Besar", total: 115 },
          { lokasi_ruang: "01 - Kepala Seksi", total: 88 },
          { lokasi_ruang: "02 - Tata Usaha", total: 45 },
        ],
        recent_transactions: [
          { id: 10, type: "loan", asset: "GPS Receiver", borrower: "Bahari Tao Hutabarat, S.Hut.", date: "2026-11-17" },
          { id: 11, type: "loan", asset: "Lap Top", borrower: "Tegar Anugrah, A.Md.Kom.", date: "2026-11-06" },
        ],
        stnk_alerts: {
          expired: [],
          expiring_soon: [],
          plat_expired: [],
          plat_expiring_soon: [],
        },
      },
    },
  };
}

describe("BmnTabs & BMN Mobile Asset Health Bento Workspace Redesign", () => {
  const mockParentNav = { navigate: jest.fn() };
  const mockOuterNav = {
    navigate: jest.fn(),
    getParent: () => mockParentNav,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTabBar = null;
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "bmn",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      can: (perm: string) => perm === "bmn.auction.view" || perm === "bmn.view",
      user: {
        id: 1,
        role: "user",
        access_modules: ["bmn"],
        module_roles: { bmn: "admin" },
        permissions: ["bmn.view", "bmn.auction.view"],
      },
    });
    (apiClient.get as jest.Mock).mockRejectedValue(new Error("offline"));
  });

  it("computes consistent AssetConditionSummary for normal, empty, and unclassified edge cases", () => {
    const empty = computeAssetConditionSummary(0, {});
    expect(empty.isEmpty).toBe(true);
    expect(empty.baikPct).toBe(0);
    expect(empty.baikPctLabel).toBe("0%");
    expect(empty.segments.every((s) => s.fraction === 0)).toBe(true);

    // Unclassified / total_asset mismatch must keep totalAsset in denominator without inflating partial sum to 100%
    const partial = computeAssetConditionSummary(10, {
      Baik: 7,
      "Rusak Ringan": 2,
      Lainnya: 1,
    });
    expect(partial.isEmpty).toBe(false);
    expect(partial.denominator).toBe(10);
    expect(partial.baikPct).toBeCloseTo(70, 5);
    expect(partial.baikPctLabel).toBe("70%");
    expect(partial.hasUnclassified).toBe(true);
    expect(partial.unclassifiedCount).toBe(1);
    expect(Number.isFinite(partial.segments[0].fraction)).toBe(true);

    const exact = computeAssetConditionSummary(1650, {
      Baik: 1167,
      "Rusak Ringan": 399,
      "Rusak Berat": 84,
    });
    expect(exact.baikPctLabel).toBe("70,7%");
    expect(exact.hasUnclassified).toBe(false);
  });

  it("gates disposal management by actual permissions rather than generic bmn module access", () => {
    expect(resolveCanManageBmnDisposal({ user: { role: "super_admin" } })).toBe(true);
    expect(resolveCanManageBmnDisposal({ user: { role: "admin" } })).toBe(true);
    expect(resolveCanManageBmnDisposal({ user: { role: "user", module_roles: { bmn: "admin" } } })).toBe(true);
    expect(resolveCanManageBmnDisposal({ can: (p) => p === "bmn.auction.view" })).toBe(true);
    expect(resolveCanManageBmnDisposal({ can: (p) => p === "bmn.asset.dispose" })).toBe(true);
    expect(
      resolveCanManageBmnDisposal({
        user: { role: "user", permissions: ["bmn.view"] },
        can: () => false,
      })
    ).toBe(false);
  });

  it("redirects to Dashboard when bmn module permission is missing", () => {
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: () => false,
      user: { id: 2, role: "user", access_modules: [] },
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnTabs navigation={mockOuterNav} />);
    });

    expect(mockParentNav.navigate).toHaveBeenCalledWith("Dashboard");
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });

  it("renders 5-slot Refined Eucalyptus bottom nav with direct '+' to BmnLoanCreate and hides on nested routes", () => {
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <BmnTabs navigation={mockOuterNav} />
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

    const bottomNav = navTree.root.findByProps({ testID: "bmn-bottom-nav" });
    expect(bottomNav).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "bmn-tab-Beranda" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "bmn-tab-Aset" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "bmn-tab-Peminjaman" })).toBeTruthy();
    expect(navTree.root.findByProps({ testID: "bmn-tab-Lainnya" })).toBeTruthy();

    const fab = navTree.root.findByProps({ testID: "bmn-fab-btn" });
    expect(JSON.stringify(fab.props.style)).toContain(BMN_SURFACES.light.accentSolid);

    act(() => {
      fab.props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("BmnLoanCreate");

    for (const hiddenRoute of [
      "BmnDetail",
      "BmnForm",
      "BmnLoanCreate",
      "BmnLoan",
      "BmnMaintenance",
      "BmnPhotoCapture",
    ]) {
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
      expect(hiddenNavTree.root.findAllByProps({ testID: "bmn-bottom-nav" })).toHaveLength(0);
      act(() => hiddenNavTree.unmount());
    }

    act(() => {
      navTree.unmount();
      tree.unmount();
    });
  });

  it("applies Refined & Deep Eucalyptus palettes without Kemenhut branding and renders error state on offline API", async () => {
    let dashTree: any;
    await act(async () => {
      dashTree = renderer.create(
        <ThemeProvider>
          <BmnDashboardScreen />
        </ThemeProvider>
      );
    });

    const header = dashTree.root.findByProps({ testID: "bmn-header" });
    const body = dashTree.root.findByProps({ testID: "bmn-body" });
    const hero = dashTree.root.findByProps({ testID: "bmn-hero-card" });

    expect(JSON.stringify(header.props.style)).toContain(BMN_SURFACES.light.headerBg);
    expect(JSON.stringify(body.props.style)).toContain(BMN_SURFACES.light.bgDark);
    expect(JSON.stringify(hero.props.style)).toContain(BMN_SURFACES.light.heroSurface);
    expect(dashTree.root.findByProps({ testID: "bmn-portal-btn" })).toBeTruthy();

    const offlineText = flattenText(dashTree.toJSON());
    expect(offlineText).toContain("BMN & Aset");
    expect(offlineText).toContain("Pengelolaan barang milik negara");
    expect(offlineText).not.toContain("Kementerian Kehutanan");
    expect(offlineText).not.toContain("1613");
    expect(offlineText).not.toContain("1.613");
    expect(offlineText).toContain("Gagal memuat statistik BMN");

    act(() => {
      dashTree.root.findByProps({ testID: "bmn-theme-btn" }).props.onPress();
    });

    expect(JSON.stringify(dashTree.root.findByProps({ testID: "bmn-header" }).props.style)).toContain(
      BMN_SURFACES.dark.headerBg
    );
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "bmn-body" }).props.style)).toContain(
      BMN_SURFACES.dark.bgDark
    );
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "bmn-hero-card" }).props.style)).toContain(
      BMN_SURFACES.dark.heroSurface
    );

    act(() => dashTree.unmount());
  });

  it("renders Asset Health Bento Workspace sections cleanly, gates disposal card, and expands jenis/lokasi lists", async () => {
    (apiClient.get as jest.Mock).mockResolvedValueOnce(buildRichStatsPayload());

    let liveTree: any;
    await act(async () => {
      liveTree = renderer.create(
        <ThemeProvider>
          <BmnDashboardScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    const liveText = flattenText(liveTree.toJSON());
    expect(liveText).toContain("Total aset BMN");
    expect(liveText).toContain("1.650");
    expect(liveText).toContain("Unit aset");
    expect(liveText).toContain("5 kategori");
    expect(liveText).toContain("70,7%");
    expect(liveText).toContain("Kondisi baik");
    expect(liveText).toContain("65.133.380.619");
    expect(liveText).toContain("Ringkasan operasional");
    expect(liveText).toContain("Sedang dipinjam");
    expect(liveText).toContain("Penghapusan BMN");
    expect(liveText).toContain("Perlu perhatian");
    expect(liveText).toContain("2 terlambat");
    expect(liveText).toContain("Lap Top");
    expect(liveText).toContain("Tegar Anugrah, A.Md.Kom.");
    expect(liveText).toContain("Peringatan kendaraan");
    expect(liveText).toContain("Tidak ada peringatan saat ini.");
    expect(liveText).toContain("Distribusi jenis BMN");
    expect(liveText).toContain("Top lokasi aset");
    expect(liveText).toContain("Tanpa Lokasi");
    const lokasiRow0 = liveTree.root.findByProps({ testID: "bmn-lokasi-row-0" });
    expect(
      lokasiRow0.findAll((n: any) =>
        JSON.stringify(n.props?.style ?? {}).includes(BMN_SURFACES.light.warningFg)
      ).length
    ).toBeGreaterThan(0);
    expect(liveText).toContain("Aktivitas terbaru");
    // No duplicate standalone Kondisi Aset section in workspace
    expect(liveText).not.toContain("Kondisi Aset");

    // Hero Daftar aset navigates to Aset
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-hero-daftar-aset" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("Aset", undefined);

    // Sedang dipinjam navigates to Peminjaman
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-card-active-loans" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith(
      "Peminjaman",
      expect.objectContaining({ initialFilter: "all" })
    );

    // Kelola Penghapusan BMN navigates read-only to Aset with Rusak Berat filter
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-card-disposal" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith(
      "Aset",
      expect.objectContaining({ initialKondisi: "Rusak Berat" })
    );

    // Tinjau navigates to Peminjaman with terlambat filter
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-overdue-review-btn" }).props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith(
      "Peminjaman",
      expect.objectContaining({ initialFilter: "terlambat" })
    );

    // Jenis expand reveals 5th item + row tap reveals full value
    expect(liveTree.root.findAllByProps({ testID: "bmn-jenis-row-4" })).toHaveLength(0);
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-jenis-expand-btn" }).props.onPress();
    });
    expect(liveTree.root.findAllByProps({ testID: "bmn-jenis-row-4" }).length).toBeGreaterThan(0);

    // Tap first jenis row toggles full Rupiah currency
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-jenis-row-0" }).props.onPress();
    });
    expect(flattenText(liveTree.root.findByProps({ testID: "bmn-jenis-row-0" }))).toContain(
      "7.770.000.000"
    );

    // Lokasi expand uses Lihat top 5 -> Ringkas
    expect(liveTree.root.findAllByProps({ testID: "bmn-lokasi-row-4" })).toHaveLength(0);
    expect(flattenText(liveTree.root.findByProps({ testID: "bmn-lokasi-expand-btn" }))).toContain(
      "Lihat top 5"
    );
    act(() => {
      liveTree.root.findByProps({ testID: "bmn-lokasi-expand-btn" }).props.onPress();
    });
    expect(liveTree.root.findAllByProps({ testID: "bmn-lokasi-row-4" }).length).toBeGreaterThan(0);
    expect(flattenText(liveTree.root.findByProps({ testID: "bmn-lokasi-expand-btn" }))).toContain(
      "Ringkas"
    );

    act(() => liveTree.unmount());

    // Verify read-only user without disposal permissions hides Kelola Penghapusan BMN and renders vehicle alerts across arrays
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "bmn",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      can: () => false,
      user: { id: 9, role: "user", permissions: ["bmn.view"] },
    });
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          ...buildRichStatsPayload().data.data,
          overdue_loans: [],
          stnk_alerts: {
            expired: [{ id: 55, nama_barang: "KLX Patroli", no_polisi: "KT 1234 XY", tanggal_pajak_stnk: "2026-10-01" }],
            expiring_soon: [],
            plat_expired: [],
            plat_expiring_soon: [{ id: 56, nama_barang: "Hilux Rescue", no_polisi: "KT 9988 AB", tanggal_ganti_plat: "2026-12-05" }],
          },
        },
      },
    });

    let viewerTree: any;
    await act(async () => {
      viewerTree = renderer.create(
        <ThemeProvider>
          <BmnDashboardScreen navigation={mockTabNav} />
        </ThemeProvider>
      );
    });

    expect(viewerTree.root.findAllByProps({ testID: "bmn-card-disposal" })).toHaveLength(0);
    expect(viewerTree.root.findByProps({ testID: "bmn-overdue-empty" })).toBeTruthy();
    expect(viewerTree.root.findByProps({ testID: "bmn-vehicle-alert-55" })).toBeTruthy();
    expect(viewerTree.root.findByProps({ testID: "bmn-vehicle-alert-56" })).toBeTruthy();

    act(() => viewerTree.unmount());
  });

  it("renders BmnMoreScreen 4-entry hub and navigates to BmnMaintenanceScreen", () => {
    const nav = { navigate: jest.fn(), getParent: () => mockParentNav };
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <BmnMoreScreen navigation={nav} />
        </ThemeProvider>
      );
    });

    expect(tree.root.findByProps({ testID: "bmn-more-maintenance" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "bmn-more-documents" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "bmn-more-auction" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "bmn-more-disposal" })).toBeTruthy();

    act(() => {
      tree.root.findByProps({ testID: "bmn-more-maintenance" }).props.onPress();
    });
    expect(nav.navigate).toHaveBeenCalledWith("BmnMaintenance");

    act(() => tree.unmount());
  });

  it("loads live GET /bmn/maintenances in BmnMaintenanceScreen, filters by search, and navigates to BmnDetail", async () => {
    const nav = { navigate: jest.fn(), goBack: jest.fn() };
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: [
          {
            id: 11,
            asset_id: 77,
            tanggal_service: "2026-11-05",
            biaya: 450000,
            deskripsi: "Ganti oli & servis berkala",
            asset: { id: 77, kode_barang: "3020102", nama_barang: "Hilux Patroli" },
          },
          {
            id: 12,
            asset_id: 88,
            tanggal_service: "2026-11-08",
            biaya: 250000,
            deskripsi: "Pembersihan printer kantor",
            asset: { id: 88, kode_barang: "3100101", nama_barang: "Printer Epson" },
          },
        ],
      },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BmnMaintenanceScreen navigation={nav} />
        </ThemeProvider>
      );
    });

    expect(apiClient.get).toHaveBeenCalledWith("/bmn/maintenances", {
      params: { page: 1, per_page: 20 },
    });
    expect(tree.root.findAllByProps({ testID: "bmn-maintenance-card-11" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-maintenance-card-12" }).length).toBeGreaterThan(0);

    act(() => {
      tree.root.findByProps({ testID: "bmn-maintenance-search-input" }).props.onChangeText("Hilux");
    });
    expect(tree.root.findAllByProps({ testID: "bmn-maintenance-card-11" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-maintenance-card-12" })).toHaveLength(0);

    act(() => {
      tree.root.findAllByProps({ testID: "bmn-maintenance-card-11" })[0].props.onPress();
    });
    expect(nav.navigate).toHaveBeenCalledWith("BmnDetail", { id: 77 });

    act(() => tree.unmount());
  });

  it("renders Individual Metric Segments (PortalSegmentedControl) and search on BmnLoansScreen", async () => {
    const nav = { navigate: jest.fn(), goBack: jest.fn() };
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: [
          {
            id: "loan-1",
            status: "dipinjam",
            loan_date: "2026-11-01",
            due_date: "2026-11-10",
            asset: { nama_barang: "Kamera Trap", kode_barang: "30601", nup: 1 },
            borrower: { name: "Andi", nip: "1990" },
          },
          {
            id: "loan-2",
            status: "terlambat",
            loan_date: "2026-10-01",
            due_date: "2026-10-10",
            late_days: 4,
            asset: { nama_barang: "Drone Survey", kode_barang: "30602", nup: 2 },
            borrower: { name: "Budi", nip: "1991" },
          },
          {
            id: "loan-3",
            status: "dikembalikan",
            loan_date: "2026-09-01",
            return_date: "2026-09-05",
            asset: { nama_barang: "GPS Garmin", kode_barang: "30603", nup: 3 },
            borrower: { name: "Citra", nip: "1992" },
          },
        ],
      },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BmnLoansScreen navigation={nav} />
        </ThemeProvider>
      );
    });

    expect(tree.root.findByProps({ testID: "bmn-loan-filter-strip" })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-2" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-3" }).length).toBeGreaterThan(0);

    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loan-filter-terlambat" })[0].props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-2" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-3" })).toHaveLength(0);

    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loan-filter-all" })[0].props.onPress();
      tree.root.findByProps({ testID: "bmn-loans-search-input" }).props.onChangeText("Garmin");
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-3" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" })).toHaveLength(0);

    act(() => tree.unmount());
  });
});
