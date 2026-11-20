/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import { StyleSheet } from "react-native";
import renderer, { act } from "react-test-renderer";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";
import { InboxSuratCutiScreen } from "../screens/InboxSuratCutiScreen";

jest.setTimeout(30000);

jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    NavigationContext: React.createContext(null),
    NavigationRouteContext: React.createContext({ name: "InboxSuratCutiTab" }),
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => cb(), [cb]);
    },
  };
});

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    get: jest.fn(),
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

jest.mock("@/components/FormulirCutiPrintModal", () => {
  const React = require("react");
  const { View, Text } = require("react-native");
  return {
    FormulirCutiPrintModal: (props: any) =>
      props.visible
        ? React.createElement(
            View,
            { testID: "mock-formulir-cuti-modal" },
            React.createElement(Text, null, props.data?.employee?.nama_lengkap || "")
          )
        : null,
  };
});

jest.mock("../components/EditCutiModal", () => {
  const React = require("react");
  const { View, Text } = require("react-native");
  return {
    EditCutiModal: (props: any) =>
      props.visible
        ? React.createElement(
            View,
            { testID: "mock-edit-cuti-modal" },
            React.createElement(Text, null, props.data?.employee?.nama_lengkap || "")
          )
        : null,
  };
});

const SAMPLE_REQUESTS = [
  {
    id: 101,
    nomor_pengajuan: null,
    jenis_cuti: "Cuti Tahunan",
    status: "PENGAJUAN",
    tanggal_mulai: "2026-11-19",
    tanggal_selesai: "2026-11-19",
    jumlah_hari: 1,
    alasan_cuti: "Keperluan Keluarga",
    employee: {
      nama_lengkap: "Tegar Anugrah, A.Md.Kom.",
      nip: "199907072025061006",
      jabatan: "Pranata Komputer Terampil",
    },
  },
  {
    id: 102,
    nomor_pengajuan: "SI.325/K.18/TU/PEG.11.01/B/11/2026",
    surat_keluar: {
      id: 22,
      no_surat: "SI.325/K.18/TU/PEG.11.01/B/11/2026",
    },
    jenis_cuti: "Cuti Tahunan",
    status: "DISETUJUI",
    tanggal_mulai: "2026-11-23",
    tanggal_selesai: "2026-12-07",
    jumlah_hari: 11,
    alasan_cuti: "Cuti Tahunan",
    employee: {
      nama_lengkap: "Rara Nieng Zulaikhah",
      nip: "199504082015022001",
      jabatan: "Polisi Kehutanan Terampil",
    },
  },
];

function collectRawText(node: any): string {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectRawText).join("");
  if (node.children) return node.children.map(collectRawText).join(" ");
  return "";
}

function collectText(node: any): string {
  return collectRawText(node).replace(/\s+/g, " ").trim();
}

async function flushPromises() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("InboxSuratCutiScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        data: SAMPLE_REQUESTS,
        current_page: 1,
        last_page: 1,
        total: 2,
      },
    });
    (apiClient.put as jest.Mock).mockResolvedValue({ data: { ok: true } });
  });

  it("renders Kepegawaian palette header, floating title card, search/filters, and toggles dark mode", async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <InboxSuratCutiScreen />
        </ThemeProvider>
      );
    });
    await flushPromises();

    const header = tree!.root.findByProps({ testID: "kepegawaian-header" });
    const body = tree!.root.findByProps({ testID: "kepegawaian-body" });
    const floating = tree!.root.findByProps({ testID: "kepegawaian-floating-header" });
    const titleCard = tree!.root.findByProps({ testID: "inbox-cuti-title-card" });

    const filterSemua = tree!.root.findByProps({ testID: "inbox-cuti-filter-Semua" });
    const pagination = tree!.root.findByProps({ testID: "inbox-cuti-pagination" });

    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe("#1e40af");
    expect(StyleSheet.flatten(body.props.style).backgroundColor).toBe("#eff6ff");
    expect(floating).toBeTruthy();
    expect(collectText(titleCard)).toContain("Inbox Surat Cuti");
    expect(collectText(titleCard)).toContain("Total 2 Pengajuan Cuti");
    expect(collectText(filterSemua)).toBe("Semua 2");
    expect(StyleSheet.flatten(filterSemua.props.style).flex).toBe(1);
    expect(filterSemua.findAllByType("View" as any).length).toBe(1);
    expect(collectText(pagination)).toContain("Hal 1 dari 1");
    expect(collectText(tree!.root)).toContain("11 Hari Kerja");
    expect(collectText(tree!.root)).toContain("SI.325/K.18/TU/PEG.11.01/B/11/2026");
    expect(collectText(tree!.root)).toContain("Belum Ada Nomor Surat Izin");
    expect(collectText(tree!.root)).not.toContain("Polisi Kehutanan Terampil");
    expect(collectText(tree!.root)).not.toContain("Pranata Komputer Terampil");
    expect(collectText(tree!.root)).toContain("Kembalikan");
    expect(collectText(tree!.root)).not.toContain("Kembalikan Pengajuan");

    const themeBtn = tree!.root.findByProps({ testID: "kepegawaian-theme-btn" });
    await act(async () => {
      themeBtn.props.onPress();
    });
    expect(StyleSheet.flatten(body.props.style).backgroundColor).toBe("#11161d");
    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe("#1e40af");
    await act(async () => {
      tree!.unmount();
    });
  });

  it("filters cards by status tab, reads normalized meta pagination (716 total / 72 pages), and triggers search query", async () => {
    (apiClient.get as jest.Mock).mockImplementation((_url: string, config?: any) =>
      Promise.resolve({
        data: {
          data: SAMPLE_REQUESTS,
          meta: {
            current_page: config?.params?.page ?? 1,
            last_page: 72,
            per_page: 10,
            total: 716,
          },
          summary_counts: {
            all: 716,
            PENGAJUAN: 12,
            DISETUJUI: 699,
            DITOLAK: 5,
          },
        },
      })
    );

    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <InboxSuratCutiScreen />
        </ThemeProvider>
      );
    });
    await flushPromises();

    expect(tree!.root.findByProps({ testID: "inbox-cuti-card-101" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-card-102" })).toBeTruthy();
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-filter-Semua" }))).toBe("Semua 716");
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-filter-Pengajuan" }))).toBe("Pengajuan 12");
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-filter-Disetujui" }))).toBe("Disetujui 699");
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-filter-Ditolak" }))).toBe("Ditolak 5");
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-title-card" }))).toContain(
      "Total 716 Pengajuan Cuti"
    );
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-pagination" }))).toContain(
      "Hal 1 dari 72"
    );

    const nextPageBtn = tree!.root.findByProps({ testID: "inbox-cuti-next-page" });
    await act(async () => {
      nextPageBtn.props.onPress();
    });
    await flushPromises();

    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/leave-requests", {
      params: {
        page: 2,
        per_page: 10,
        search: undefined,
      },
    });

    const filterDisetujui = tree!.root.findByProps({ testID: "inbox-cuti-filter-Disetujui" });
    await act(async () => {
      filterDisetujui.props.onPress();
    });
    await flushPromises();
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-card-101" }).length).toBe(0);
    expect(tree!.root.findByProps({ testID: "inbox-cuti-card-102" })).toBeTruthy();

    const searchInput = tree!.root.findByProps({ testID: "inbox-cuti-search-input" });
    await act(async () => {
      searchInput.props.onChangeText("Rara");
    });
    await flushPromises();

    expect(apiClient.get).toHaveBeenLastCalledWith("/kepegawaian/leave-requests", {
      params: {
        page: 1,
        per_page: 10,
        search: "Rara",
        status: "DISETUJUI",
      },
    });
    await act(async () => {
      tree!.unmount();
    });
  });

  it("executes status approval confirmation and opens Form Cuti / Edit modals", async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <InboxSuratCutiScreen />
        </ThemeProvider>
      );
    });
    await flushPromises();

    const pengajuanCard = tree!.root.findByProps({ testID: "inbox-cuti-card-101" });
    const touchables = pengajuanCard.findAll(
      (n) => typeof n.props?.onPress === "function" && String(n.type) !== "View"
    );

    const formBtn = touchables.find((b) => collectText(b).includes("Form Cuti"));
    expect(formBtn).toBeTruthy();
    await act(async () => {
      formBtn!.props.onPress();
    });
    expect(tree!.root.findByProps({ testID: "mock-formulir-cuti-modal" })).toBeTruthy();

    const editBtn = touchables.find((b) => collectText(b).trim() === "Edit");
    expect(editBtn).toBeTruthy();
    await act(async () => {
      editBtn!.props.onPress();
    });
    expect(tree!.root.findByProps({ testID: "mock-edit-cuti-modal" })).toBeTruthy();

    const approveBtn = touchables.find((b) => collectText(b).includes("Setujui"));
    expect(approveBtn).toBeTruthy();
    await act(async () => {
      approveBtn!.props.onPress();
    });
    expect(collectText(tree!.root)).toContain("Konfirmasi Persetujuan Cuti");

    const allTouchables = tree!.root.findAll(
      (n) => typeof n.props?.onPress === "function" && collectText(n).includes("Ya, Lanjutkan")
    );
    await act(async () => {
      allTouchables[0].props.onPress();
    });
    await flushPromises();

    expect(apiClient.put).toHaveBeenCalledWith("/kepegawaian/leave-requests/101/status", {
      status: "DISETUJUI",
    });
    await act(async () => {
      tree!.unmount();
    });
  });
});
