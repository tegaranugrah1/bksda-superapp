/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import BmnTabs from "../BmnTabs";
import { BmnDashboardScreen } from "@/features/bmn/screens/BmnDashboardScreen";
import BmnLoansScreen from "@/features/bmn/screens/BmnLoansScreen";
import BmnMoreScreen from "@/features/bmn/screens/BmnMoreScreen";
import BmnMaintenanceScreen from "@/features/bmn/screens/BmnMaintenanceScreen";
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

describe("BmnTabs & BMN Mobile Portal Forest Green Redesign", () => {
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
      can: () => false,
      user: { id: 1, role: "admin", access_modules: ["bmn"] },
    });
    (apiClient.get as jest.Mock).mockRejectedValue(new Error("offline"));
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

  it("renders 5-slot Portal Forest Green bottom nav with direct '+' to BmnLoanCreate and hides on detail/form routes", () => {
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
    expect(JSON.stringify(fab.props.style)).toContain("#1e5433");

    act(() => {
      fab.props.onPress();
    });
    expect(mockTabNav.navigate).toHaveBeenCalledWith("BmnLoanCreate");

    for (const hiddenRoute of ["BmnDetail", "BmnForm", "BmnLoanCreate", "BmnLoan", "BmnMaintenance"]) {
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

  it("applies Portal Forest Green palette in light and dark modes and never falls back to dummy 1613 stats", async () => {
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
    expect(JSON.stringify(header.props.style)).toContain("#1e5433");
    expect(JSON.stringify(body.props.style)).toContain("#f1f6f0");
    expect(dashTree.root.findByProps({ testID: "bmn-portal-btn" })).toBeTruthy();

    const offlineText = flattenText(dashTree.toJSON());
    expect(offlineText).not.toContain("1613");
    expect(offlineText).not.toContain("1.613");
    expect(offlineText).toContain("Gagal memuat statistik BMN");

    act(() => {
      dashTree.root.findByProps({ testID: "bmn-theme-btn" }).props.onPress();
    });
    expect(JSON.stringify(dashTree.root.findByProps({ testID: "bmn-body" }).props.style)).toContain("#101813");

    act(() => dashTree.unmount());

    (apiClient.get as jest.Mock).mockResolvedValueOnce({
      data: {
        data: {
          total_asset: 420,
          total_asset_value: 2_500_000_000,
          asset_by_condition: { Baik: 390, "Rusak Berat": 5 },
          asset_by_jenis: [{ jenis_bmn: "ALAT BESAR", total: 10, total_nilai: 500_000_000 }],
          asset_by_lokasi: [{ lokasi_ruang: "Ruang Arsip", total: 20 }],
          recent_transactions: [],
          stnk_alerts: { expired: [], expiring_soon: [], plat_expired: [] },
        },
      },
    });

    let liveTree: any;
    await act(async () => {
      liveTree = renderer.create(
        <ThemeProvider>
          <BmnDashboardScreen />
        </ThemeProvider>
      );
    });

    const liveText = flattenText(liveTree.toJSON());
    expect(liveText).toContain("420");
    expect(liveText).toContain("390 kondisi baik");

    act(() => liveTree.unmount());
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

  it("renders status card-tab filters and search on BmnLoansScreen", async () => {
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
