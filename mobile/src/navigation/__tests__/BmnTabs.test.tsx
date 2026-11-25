/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import BmnTabs from "../BmnTabs";
import { BmnDashboardScreen } from "@/features/bmn/screens/BmnDashboardScreen";
import BmnLoansScreen, {
  resolveCanDeleteBmnLoan,
  resolveLoanAssetCategoryIcon,
} from "@/features/bmn/screens/BmnLoansScreen";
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
    defaults: { baseURL: "https://dummy.example.test/api" },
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

jest.mock("@/components/ui/ConfirmModal", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    ConfirmModal: (props: any) =>
      props.visible
        ? React.createElement(View, {
            testID: "bmn-confirm-modal",
            title: props.title,
            onConfirm: props.onConfirm,
            onCancel: props.onCancel,
          })
        : null,
  };
});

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

  it("enforces Compact Asset Transactions, direct FAB-first toolbar, thumbnails, Indonesian date panel, and permission-gated contextual menu on BmnLoansScreen", async () => {
    expect(resolveCanDeleteBmnLoan({ user: { role: "super_admin" } })).toBe(true);
    expect(resolveCanDeleteBmnLoan({ can: (p) => p === "bmn.asset.update" })).toBe(true);
    expect(
      resolveCanDeleteBmnLoan({
        user: { role: "user", module_roles: { bmn: "admin" } },
        can: () => false,
      })
    ).toBe(true);
    expect(
      resolveCanDeleteBmnLoan({
        user: { role: "user", permissions: ["bmn.view"] },
        can: () => false,
      })
    ).toBe(false);
    expect(
      resolveCanDeleteBmnLoan({
        user: { role: "super_admin", is_active: false },
      })
    ).toBe(false);

    expect(resolveLoanAssetCategoryIcon({ nama_barang: "GPS Receiver Garmin 79S" })).toBe("location-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Lap Top", merk_tipe: "Asus Zenbook" })).toBe("laptop-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Mobil Dinas", no_polisi: "KT 8123 BZ" })).toBe("car-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Camera Trap Bushnell" })).toBe("camera-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Printer Laserjet" })).toBe("print-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Genset Portable" })).toBe("construct-outline");
    expect(resolveLoanAssetCategoryIcon({ nama_barang: "Lemari Arsip" })).toBe("cube-outline");

    // 1. Admin with bmn.asset.update sees initial skeleton without fake zero counts
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "bmn",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: (mod: string) => mod === "bmn",
      can: (perm: string) => perm === "bmn.view" || perm === "bmn.asset.update",
      user: {
        id: 1,
        role: "user",
        access_modules: ["bmn"],
        module_roles: { bmn: "admin" },
        permissions: ["bmn.view", "bmn.asset.update"],
      },
    });

    let resolveInitialFetch: ((val: any) => void) | null = null;
    (apiClient.get as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInitialFetch = resolve;
        })
    );

    const nav = { navigate: jest.fn(), goBack: jest.fn() };
    let tree: any;
    act(() => {
      tree = renderer.create(
        <ThemeProvider>
          <BmnLoansScreen navigation={nav} />
        </ThemeProvider>
      );
    });

    expect(tree.root.findByProps({ testID: "bmn-loans-skeleton" })).toBeTruthy();
    const loadingStripText = flattenText(tree.root.findByProps({ testID: "bmn-loan-filter-strip" }));
    expect(loadingStripText).toContain("—");
    expect(tree.root.findAllByProps({ testID: "bmn-loans-create-btn" })).toHaveLength(0);

    // 2. Resolve loans payload with photo, category fallback, Indonesian dates, overdue & returned rows
    await act(async () => {
      resolveInitialFetch!({
        data: {
          data: [
            {
              id: "loan-1",
              status: "terlambat",
              loan_date: "2026-11-17",
              due_date: "2026-11-24",
              purpose: "Perjalanan Dinas",
              asset: {
                id: "asset-1",
                nama_barang: "GPS Receiver",
                merk_tipe: "Garmin 79S",
                kode_barang: "3060105038",
                nup: 2,
                lokasi_ruang: "05 - Umum",
                foto_depan_url: "/storage/bmn/gps-79s.jpg",
              },
              borrower: { name: "Bahari Tao Hutabarat, S.Hut.", nip: "1990" },
            },
            {
              id: "loan-2",
              status: "dipinjam",
              loan_date: "2026-11-06",
              due_date: "2026-11-18",
              purpose: "Monitoring perangkat lapangan",
              asset: {
                id: "asset-2",
                nama_barang: "Lap Top",
                merk_tipe: "Asus Zenbook Flip 13 OLED",
                kode_barang: "3100102002",
                nup: 3,
                lokasi_ruang: "01 - Kepala Balai",
              },
              borrower: { name: "Tegar Anugrah, A.Md.Kom.", nip: "1991" },
            },
            {
              id: "loan-3",
              status: "dikembalikan",
              loan_date: "2026-10-10",
              due_date: "2026-10-11",
              return_date: "2026-10-12",
              purpose: "Dukungan operasional seksi",
              asset: {
                id: "asset-3",
                nama_barang: "Lap Top",
                merk_tipe: "Asus Zenbook Flip 13 OLED",
                kode_barang: "3100102002",
                nup: 2,
                lokasi_ruang: "02 - Kepala Sub Bagian Tata Usaha",
              },
              borrower: { name: "Taufik Rahman", nip: "1992" },
            },
          ],
        },
      });
    });

    const fullText = flattenText(tree.toJSON());
    expect(fullText).toContain("Total 3 peminjaman aset");
    expect(fullText).not.toContain("Foto tidak dapat dimuat");
    expect(tree.root.findAllByProps({ testID: "bmn-loans-search-input" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loans-refresh-btn" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loans-create-btn" })).toHaveLength(0);

    // Photo renders when URL present, falls back cleanly on onError without error box
    expect(tree.root.findAllByProps({ testID: "bmn-loan-thumb-img-loan-1" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-thumb-fallback-loan-2" }).length).toBeGreaterThan(0);
    await act(async () => {
      tree.root.findAllByProps({ testID: "bmn-loan-thumb-img-loan-1" })[0].props.onError();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-thumb-fallback-loan-1" }).length).toBeGreaterThan(0);
    expect(flattenText(tree.toJSON())).not.toContain("Foto tidak dapat dimuat");

    // Two-column date panel formatting & overdue semantic error ONLY on terlambat (never on dikembalikan)
    expect(
      flattenText(tree.root.findAllByProps({ testID: "bmn-loan-pinjam-value-loan-1" })[0])
    ).toContain("17 Nov 2026");
    const dueLoan1 = tree.root.findAllByProps({ testID: "bmn-loan-due-value-loan-1" })[0];
    expect(flattenText(dueLoan1)).toContain("24 Nov 2026");
    expect(JSON.stringify(dueLoan1.props.style)).toContain(BMN_SURFACES.light.dangerFg);
    expect(
      flattenText(tree.root.findAllByProps({ testID: "bmn-loan-pinjam-value-loan-3" })[0])
    ).toContain("10 Okt 2026");
    const dueLoan3 = tree.root.findAllByProps({ testID: "bmn-loan-due-value-loan-3" })[0];
    expect(flattenText(dueLoan3)).toContain("11 Okt 2026");
    expect(JSON.stringify(dueLoan3.props.style)).not.toContain(BMN_SURFACES.light.dangerFg);

    // Filter segments & search filtering
    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loan-filter-terlambat" })[0].props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-2" })).toHaveLength(0);

    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loan-filter-all" })[0].props.onPress();
      tree.root.findAllByProps({ testID: "bmn-loans-search-input" })[0].props.onChangeText("Zenbook");
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-2" }).length).toBeGreaterThan(0);

    // Clear search and test contextual action menu -> ConfirmModal -> DELETE
    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loans-search-clear" })[0].props.onPress();
      tree.root.findAllByProps({ testID: "bmn-loan-menu-btn-loan-2" })[0].props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loan-action-menu" }).length).toBeGreaterThan(0);
    expect(apiClient.delete).not.toHaveBeenCalled();

    act(() => {
      tree.root.findAllByProps({ testID: "bmn-loan-menu-delete" })[0].props.onPress();
    });
    const confirmModal = tree.root.findByProps({ testID: "bmn-confirm-modal" });
    expect(confirmModal).toBeTruthy();
    expect(apiClient.delete).not.toHaveBeenCalled();

    // Refresh error while records exist shows inline error without discarding existing cards
    (apiClient.get as jest.Mock).mockRejectedValueOnce(new Error("refresh fail"));
    await act(async () => {
      await tree.root.findAllByProps({ testID: "bmn-loans-refresh-btn" })[0].props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loans-inline-error" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "bmn-loan-card-loan-1" }).length).toBeGreaterThan(0);

    (apiClient.delete as jest.Mock).mockResolvedValueOnce({ data: { message: "deleted" } });
    (apiClient.get as jest.Mock).mockResolvedValueOnce({ data: { data: [] } });
    await act(async () => {
      await confirmModal.props.onConfirm();
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/bmn/loans/loan-2");

    // Empty state on filter and no Pinjam Aset duplicate button
    expect(flattenText(tree.root.findAllByProps({ testID: "bmn-loans-empty" })[0])).toContain(
      "Belum ada data peminjaman"
    );
    expect(flattenText(tree.root.findAllByProps({ testID: "bmn-loans-empty" })[0])).not.toContain(
      "Pinjam Aset"
    );

    // Error state retry when empty shows full error card
    (apiClient.get as jest.Mock).mockRejectedValueOnce(new Error("network fail"));
    await act(async () => {
      await tree.root.findAllByProps({ testID: "bmn-loans-refresh-btn" })[0].props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "bmn-loans-error" }).length).toBeGreaterThan(0);

    act(() => tree.unmount());

    // 3. Read-only bmn.view user hides contextual action menu trigger completely (no empty menu)
    (usePermissions as jest.Mock).mockReturnValue({
      hasModule: (mod: string) => mod === "bmn",
      isSuperAdmin: () => false,
      isAdmin: () => false,
      isModuleAdmin: () => false,
      can: (perm: string) => perm === "bmn.view",
      user: { id: 8, role: "user", access_modules: ["bmn"], permissions: ["bmn.view"] },
    });
    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: [
          {
            id: "loan-ro-1",
            status: "dipinjam",
            loan_date: "2026-11-17",
            due_date: "2026-11-24",
            asset: { nama_barang: "GPS Receiver", kode_barang: "3060105038", nup: 2 },
            borrower: { name: "Tegar", nip: "1991" },
          },
        ],
      },
    });

    let roTree: any;
    await act(async () => {
      roTree = renderer.create(
        <ThemeProvider>
          <BmnLoansScreen navigation={nav} />
        </ThemeProvider>
      );
    });
    expect(roTree.root.findAllByProps({ testID: "bmn-loan-card-loan-ro-1" }).length).toBeGreaterThan(0);
    expect(roTree.root.findAllByProps({ testID: "bmn-loan-menu-btn-loan-ro-1" })).toHaveLength(0);

    act(() => roTree.unmount());
  });
});
