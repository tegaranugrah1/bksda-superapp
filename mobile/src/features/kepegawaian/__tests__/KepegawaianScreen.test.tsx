/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import { Alert, Animated, StyleSheet } from "react-native";
import { KepegawaianScreen } from "../KepegawaianScreen";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/features/auth/AuthProvider";

jest.setTimeout(30000);

let mockDetailProps: any = null;
let mockAccessProps: any = null;

jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    NavigationContext: React.createContext(null),
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
  };
});

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("@/features/auth/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/features/kepegawaian/EmployeeDetailModal", () => ({
  EmployeeDetailModal: (props: any) => {
    mockDetailProps = props;
    return null;
  },
}));

jest.mock("@/features/kepegawaian/EmployeeAccessModal", () => ({
  EmployeeAccessModal: (props: any) => {
    mockAccessProps = props;
    return null;
  },
}));

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

const SAMPLE_EMPLOYEES = [
  {
    id: 101,
    nama_lengkap: "Dr. H. Muhammad Ardiansyah Rahman, S.Hut., M.Si.",
    nip: "198504122010011008",
    jenis_pegawai: "PNS",
    jabatan: "Pengendali Ekosistem Hutan Ahli Madya",
    location: { name: "Kantor Balai KSDA Kalimantan Timur" },
    user: { role: "admin", access_modules: ["kepegawaian"] },
  },
  {
    id: 102,
    nama_lengkap: "Siti Nurhaliza Kusumawardhani, S.Hut.",
    nip: "199208152024212011",
    jabatan: "Polisi Kehutanan Ahli Pertama",
    pangkat_golongan: "Golongan IX",
    location: { name: "Resor Balikpapan", parent: { name: "SKW III Balikpapan" } },
    user: { role: "user", access_modules: [] },
  },
  {
    id: 103,
    nama_lengkap: "Budi Hartono",
    nip: "MMP-007",
    jabatan: "Mitra Polhut",
    location: { name: "SKW I Berau" },
    user: { role: "user", access_modules: [] },
  },
];

const SAMPLE_COUNTS = {
  total: 12,
  active: 12,
  pns: 7,
  pppk: 3,
  mmp: 2,
  inactive: 4,
  trashed: 2,
};

describe("KepegawaianScreen employee card list & filters", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockDetailProps = null;
    mockAccessProps = null;
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        data: SAMPLE_EMPLOYEES,
        meta: { current_page: 1, last_page: 2, total: 12, counts: SAMPLE_COUNTS },
      },
    });
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { message: "OK" } });
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: { message: "OK" } });
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 1, role: "user" } });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows PNS/PPPK/MMP corner badges without NIP heading, hides Terhapus for user, and sends server filters", async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianScreen />
        </ThemeProvider>
      );
    });

    const renderedText = flattenText(tree.toJSON());
    const headerText = flattenText(tree.root.findByProps({ testID: "kepegawaian-header" })).replace(/\s+/g, " ");
    expect(headerText).toContain("Daftar Pegawai");
    expect(headerText).toContain("Total 12 personil terdaftar");
    expect(headerText).not.toContain("Kementerian Kehutanan");
    expect(tree.root.findAllByProps({ testID: "pegawai-tambah-btn" })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: "pegawai-refresh-btn" })).toBeTruthy();
    expect(renderedText).toContain("Dr. H. Muhammad Ardiansyah Rahman, S.Hut., M.Si.");
    expect(renderedText).toContain("198504122010011008");
    expect(renderedText).toContain("Kantor Balai KSDA Kalimantan Timur");
    expect(renderedText).toContain("Detail");

    expect(flattenText(tree.root.findByProps({ testID: "employee-category-badge-101" }))).toContain("PNS");
    expect(flattenText(tree.root.findByProps({ testID: "employee-category-badge-102" }))).toContain("PPPK");
    expect(flattenText(tree.root.findByProps({ testID: "employee-category-badge-103" }))).toContain("MMP");
    expect(flattenText(tree.root.findByProps({ testID: "employee-card-footer-102" }))).toContain("SKW III Balikpapan");
    expect(flattenText(tree.root.findByProps({ testID: "employee-resor-102" }))).toBe("Resor Balikpapan");

    // No static "NIP" label above the tabular NIP inside cards
    expect(flattenText(tree.root.findByProps({ testID: "employee-card-body-101" }))).not.toContain("NIP");

    // Filter pills visible (4 primary + Purna Tugas secondary; Terhapus hidden for user)
    const primarySegments = tree.root.findByProps({ testID: "employee-filter-segments" });
    const secondarySegments = tree.root.findByProps({ testID: "employee-secondary-filter-segments" });
    expect(
      new Set(
        primarySegments
          .findAllByProps({ accessibilityRole: "tab" })
          .map((n: any) => n.props.testID)
          .filter(Boolean)
      ).size
    ).toBe(4);
    expect(
      new Set(
        secondarySegments
          .findAllByProps({ accessibilityRole: "tab" })
          .map((n: any) => n.props.testID)
          .filter(Boolean)
      ).size
    ).toBe(1);
    expect(primarySegments.findAllByProps({ testID: "employee-filter-inactive" })).toHaveLength(0);
    expect(secondarySegments.findByProps({ testID: "employee-filter-inactive" })).toBeTruthy();
    const allFilter = tree.root.findByProps({ testID: "employee-filter-all" });
    expect(allFilter.props.accessibilityRole).toBe("tab");
    expect(allFilter.props.accessibilityLabel).toBe("Semua Pegawai, 12");
    expect(flattenText(allFilter)).toContain("Semua 12");
    expect(flattenText(tree.root.findByProps({ testID: "employee-filter-pns" }))).toContain("PNS 7");
    expect(flattenText(tree.root.findByProps({ testID: "employee-filter-pppk" }))).toContain("PPPK 3");
    expect(flattenText(tree.root.findByProps({ testID: "employee-filter-mmp" }))).toContain("MMP 2");
    expect(flattenText(tree.root.findByProps({ testID: "employee-filter-inactive" }))).toContain("Purna Tugas 4");
    expect(tree.root.findAllByProps({ testID: "employee-filter-trashed" })).toHaveLength(0);

    // Search icon only in search box, never in employee cards
    const searchIcons = tree.root
      .findAllByType("Ionicons" as any)
      .filter((node: any) => node.props.name === "search-outline");
    expect(searchIcons).toHaveLength(1);

    // Transition view exists and plays tab animation (300ms) + settles opacity to 1
    expect(tree.root.findAllByProps({ testID: "employee-list-transition" }).length).toBeGreaterThan(0);
    const timingSpy = jest.spyOn(Animated, "timing");

    // Switch filter to PPPK -> sends jenis_pegawai=PPPK & status=active
    await act(async () => {
      tree.root.findByProps({ testID: "employee-filter-pppk" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/employees", {
      params: { page: 1, per_page: 10, status: "active", jenis_pegawai: "PPPK" },
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(timingSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ duration: 300, toValue: 1 })
    );
    const listWrapNode = tree.root
      .findAllByProps({ testID: "employee-list-transition" })
      .find((node: any) => Boolean(node.props?.style));
    expect(listWrapNode).toBeTruthy();
    const listWrapOpacity = StyleSheet.flatten(listWrapNode.props.style)?.opacity;
    expect(typeof listWrapOpacity === "number" ? listWrapOpacity : listWrapOpacity?.__getValue?.()).toBe(1);
    timingSpy.mockRestore();

    // Switch filter to Purna Tugas -> sends status=inactive
    await act(async () => {
      tree.root.findByProps({ testID: "employee-filter-inactive" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/employees", {
      params: { page: 1, per_page: 10, status: "inactive" },
    });

    // Debounced search query triggers backend search param
    const searchInput = tree.root.findByProps({ placeholder: "Cari pegawai..." });
    act(() => {
      searchInput.props.onChangeText("Balikpapan");
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
    });
    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/employees", {
      params: { page: 1, per_page: 10, status: "inactive", search: "Balikpapan" },
    });

    // Tapping identity opens Detail modal
    act(() => {
      tree.root.findByProps({ testID: "employee-card-body-101" }).props.onPress();
    });
    expect(mockDetailProps?.visible).toBe(true);
    expect(mockDetailProps?.employee?.id).toBe(101);

    act(() => tree.unmount());
  });

  it("supports Terhapus filter with Pulihkan and Hapus Permanen for super_admin", async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 9, role: "super_admin" } });
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianScreen />
        </ThemeProvider>
      );
    });

    const secondarySegments = tree.root.findByProps({ testID: "employee-secondary-filter-segments" });
    expect(tree.root.findByProps({ testID: "pegawai-tambah-btn" })).toBeTruthy();
    expect(
      new Set(
        secondarySegments
          .findAllByProps({ accessibilityRole: "tab" })
          .map((n: any) => n.props.testID)
          .filter(Boolean)
      ).size
    ).toBe(2);
    const trashedFilter = secondarySegments.findByProps({ testID: "employee-filter-trashed" });
    expect(flattenText(trashedFilter)).toContain("Terhapus 2");

    // Non-trashed super_admin buttons don't open detail modal
    act(() => {
      tree.root.findByProps({ testID: "employee-access-btn-101" }).props.onPress();
    });
    expect(mockAccessProps?.visible).toBe(true);
    expect(mockDetailProps?.visible).toBe(false);

    // Switch to Terhapus view
    await act(async () => {
      trashedFilter.props.onPress();
    });
    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/employees", {
      params: { page: 1, per_page: 10, status: "trashed" },
    });
    expect(flattenText(tree.toJSON())).toContain("Data Pegawai Terhapus (Soft Delete)");

    // Tapping card body in Terhapus stays disabled; Pulihkan & Hapus Permanen confirm and call API
    expect(tree.root.findByProps({ testID: "employee-card-body-101" }).props.disabled).toBe(true);

    act(() => {
      tree.root.findByProps({ testID: "employee-restore-btn-101" }).props.onPress();
    });
    const restoreButtons = alertSpy.mock.calls[0][2] as any[];
    await act(async () => {
      await restoreButtons[1].onPress();
    });
    expect(apiClient.post).toHaveBeenCalledWith("/kepegawaian/employees/101/restore");

    act(() => {
      tree.root.findByProps({ testID: "employee-force-delete-btn-101" }).props.onPress();
    });
    const forceButtons = alertSpy.mock.calls[2][2] as any[];
    await act(async () => {
      await forceButtons[1].onPress();
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/kepegawaian/employees/101/force");

    alertSpy.mockRestore();
    act(() => tree.unmount());
  });

  it("hides Terhapus filter when global admin is scoped to viewer in kepegawaian module", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 10, role: "admin", module_roles: { kepegawaian: "viewer" } },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <KepegawaianScreen />
        </ThemeProvider>
      );
    });

    expect(tree.root.findAllByProps({ testID: "employee-filter-trashed" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "pegawai-tambah-btn" })).toHaveLength(0);
    act(() => tree.unmount());
  });
});
