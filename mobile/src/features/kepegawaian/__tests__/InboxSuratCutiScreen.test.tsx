/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import { StyleSheet } from "react-native";
import renderer, { act } from "react-test-renderer";
import * as DocumentPicker from "expo-document-picker";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";
import { AuthContext } from "@/features/auth/AuthProvider";
import { NavigationRouteContext } from "@react-navigation/native";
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
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock("@/hooks/useForegroundRefresh", () => ({
  useForegroundRefresh: jest.fn(),
}));

jest.mock("@/hooks/useReverbRefresh", () => ({
  useReverbRefresh: jest.fn(),
}));

const mockFormulirModalSpy = jest.fn();
jest.mock("@/components/FormulirCutiPrintModal", () => {
  const React = require("react");
  const { View, Text } = require("react-native");
  return {
    calculateMasaKerja: () => "1 Tahun 0 Bulan",
    FormulirCutiPrintModal: (props: any) => {
      mockFormulirModalSpy(props);
      return props.visible
        ? React.createElement(
            View,
            { testID: "mock-formulir-cuti-modal" },
            React.createElement(Text, null, `${props.mode || "formulir"}:${props.data?.employee?.nama_lengkap || ""}`)
          )
        : null;
    },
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

const mockLeaveScanSpy = jest.fn();
jest.mock("@/features/dashboard/PortalLeaveModals", () => {
  const React = require("react");
  const { View, Text } = require("react-native");
  return {
    PortalLeaveScanModal: (props: any) => {
      mockLeaveScanSpy(props);
      return props.leaveScanModal?.visible
        ? React.createElement(
            View,
            { testID: "mock-leave-scan-modal" },
            React.createElement(Text, null, props.leaveScanModal?.fileName || props.leaveScanModal?.title || "")
          )
        : null;
    },
  };
});

const SAMPLE_REQUESTS = [
  {
    id: 101,
    nomor_pengajuan: null,
    jenis_cuti: "Cuti Tahunan",
    status: "PENGAJUAN",
    tanggal_mulai: "2026-11-11",
    tanggal_selesai: "2026-11-13",
    jumlah_hari: 3,
    alasan_cuti: "Keperluan Keluarga",
    sisa_n0: 12,
    sisa_n1: 0,
    sisa_n2: 0,
    employee: {
      nama_lengkap: "Tegar Anugrah, A.Md.Kom.",
      nip: "199907072025061006",
      jabatan: "Pranata Komputer Terampil",
    },
  },
  {
    id: 102,
    nomor_pengajuan: "SI.325/K.18/TU/PEG.11.01/B/11/2026",
    surat_keluar_id: 22,
    surat_keluar: {
      id: 22,
      no_surat: "SI.325/K.18/TU/PEG.11.01/B/11/2026",
    },
    scan_formulir_path: "cuti_scans/formulir/form.pdf",
    scan_formulir_nama: "form-cuti-102.pdf",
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function installDefaultGetMock(overrideList?: { data: any; meta?: any; summary_counts?: any }) {
  (apiClient.get as jest.Mock).mockImplementation((url: string, config?: any) => {
    if (url === "/kepegawaian/leave-requests") {
      if (overrideList) {
        return Promise.resolve({
          data: {
            ...overrideList,
            meta: overrideList.meta
              ? { ...overrideList.meta, current_page: config?.params?.page ?? 1 }
              : undefined,
          },
        });
      }
      return Promise.resolve({
        data: {
          data: SAMPLE_REQUESTS,
          current_page: 1,
          last_page: 1,
          total: 2,
        },
      });
    }
    if (url.endsWith("/preview-surat-izin")) {
      return Promise.resolve({
        data: {
          suggested_tanggal_surat: "2026-11-20",
          default_catatan: "Sisa Cuti = 9 Hari",
          components: {
            nomor_urut: "326",
            kode_unit: "/K.18/TU/",
            klasifikasi: "PEG.11.01",
            bulan_tahun: "/B/11/2026",
          },
          default_components: {
            nomor_urut: "326",
            kode_unit: "/K.18/TU/",
            klasifikasi: "PEG.11.01",
            bulan_tahun: "/B/11/2026",
          },
        },
      });
    }
    if (url.includes("/scan-formulir") || url.includes("/scan-surat-izin")) {
      return Promise.resolve({
        data: {
          mime_type: "image/png",
          file_name: "form-cuti-102.png",
          data_url: "data:image/png;base64,AA==",
        },
      });
    }
    if (url === "/kepegawaian/employees") {
      return Promise.resolve({
        data: {
          data: [
            {
              id: 55,
              nama_lengkap: "Budi Santoso",
              nip: "199001012020011001",
              jenis_pegawai: "PNS",
              satuan_kerja: "Balai KSDA Kaltim",
            },
          ],
        },
      });
    }
    if (url === "/kepegawaian/leave-types") {
      return Promise.resolve({
        data: {
          data: [
            { id: 1, nama: "Cuti Tahunan", kode: "CT", hitung_hari: "hari_kerja", potong_kuota_tahunan: true, maks_hari: null },
          ],
          holiday_dates: ["2026-12-25"],
        },
      });
    }
    if (url === "/kepegawaian/employees/55/leaves") {
      return Promise.resolve({
        data: { data: { sisa_cuti_tersedia: 12 } },
      });
    }
    return Promise.resolve({ data: {} });
  });
}

describe("InboxSuratCutiScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installDefaultGetMock();
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { data: {} } });
    (apiClient.put as jest.Mock).mockResolvedValue({ data: { ok: true } });
    (apiClient.delete as jest.Mock).mockResolvedValue({ data: { data: {} } });
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: [] });
  });

  it("renders Indonesian dates (11 Nov 2026 s/d 13 Nov 2026), header palette, and toggles dark mode", async () => {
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
    const segmentsBar = tree!.root.findByProps({ testID: "inbox-cuti-segments" });

    const filterSemua = tree!.root.findByProps({ testID: "inbox-cuti-filter-Semua" });
    const pagination = tree!.root.findByProps({ testID: "inbox-cuti-pagination" });
    const fullText = collectText(tree!.root);

    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe("#B4C7DF");
    expect(StyleSheet.flatten(body.props.style).backgroundColor).toBe("#EDF2F7");
    expect(StyleSheet.flatten(body.props.style).borderTopLeftRadius).toBe(28);
    expect(tree!.root.findAllByProps({ testID: "kepegawaian-floating-header" })).toHaveLength(0);
    expect(collectText(header)).toContain("Pengajuan Cuti");
    expect(collectText(header)).toContain("Total 2 permohonan cuti");
    expect(StyleSheet.flatten(segmentsBar.props.style).backgroundColor).toBeUndefined();
    expect(collectText(filterSemua)).toBe("Semua 2");
    expect(StyleSheet.flatten(filterSemua.props.style).flex).toBe(1);
    expect(StyleSheet.flatten(filterSemua.props.style).borderRadius).toBe(10);
    expect(collectText(pagination)).toContain("Hal 1 dari 1");
    expect(fullText).toContain("11 Nov 2026 s/d 13 Nov 2026");
    expect(fullText).toContain("23 Nov 2026 s/d 7 Des 2026");
    expect(fullText).toContain("11 Hari Kerja");
    expect(fullText).toContain("SI.325/K.18/TU/PEG.11.01/B/11/2026");
    expect(fullText).toContain("Belum Ada Nomor Surat Izin");
    expect(fullText).not.toContain("Polisi Kehutanan Terampil");
    expect(fullText).not.toContain("Pranata Komputer Terampil");
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-catat-btn" })).toHaveLength(0);
    expect(collectText(tree!.root.findByProps({ testID: "inbox-cuti-filter-label" }))).toContain("Filter permohonan");
    expect(tree!.root.findByProps({ placeholder: "Cari pengajuan cuti..." })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-year-trigger" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-refresh-btn" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-approve-btn-101" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-reject-btn-101" })).toBeTruthy();
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-approve-btn-102" }).length).toBe(0);
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-reject-btn-102" }).length).toBe(0);
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-berkas-btn-101" }).length).toBe(0);
    expect(tree!.root.findByProps({ testID: "inbox-cuti-berkas-btn-102" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-more-btn-101" })).toBeTruthy();
    expect(tree!.root.findByProps({ testID: "inbox-cuti-more-btn-102" })).toBeTruthy();

    const themeBtn = tree!.root.findByProps({ testID: "kepegawaian-theme-btn" });
    await act(async () => {
      themeBtn.props.onPress();
    });
    expect(StyleSheet.flatten(body.props.style).backgroundColor).toBe("#141E2A");
    expect(StyleSheet.flatten(header.props.style).backgroundColor).toBe("#263E59");
    await act(async () => {
      tree!.unmount();
    });
  });

  it("filters cards by status tab and year, reads meta pagination (716 total / 72 pages), and triggers search", async () => {
    installDefaultGetMock({
      data: SAMPLE_REQUESTS,
      meta: {
        current_page: 1,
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
    });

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
    expect(collectText(tree!.root.findByProps({ testID: "kepegawaian-header" }))).toContain(
      "Total 716 permohonan cuti"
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

    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-year-trigger" }).props.onPress();
    });
    const year2026Btn = tree!.root.findByProps({ testID: "inbox-cuti-year-2026" });
    await act(async () => {
      year2026Btn.props.onPress();
    });
    await flushPromises();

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
        year: "2026",
      },
    });
    await act(async () => {
      tree!.unmount();
    });
  });

  it("supports web-parity actions: Approve & Generate SI, Reject, Revert, Delete, Edit, Form Cuti", async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <InboxSuratCutiScreen />
        </ThemeProvider>
      );
    });
    await flushPromises();

    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-form-btn-101" }).props.onPress();
    });
    expect(tree!.root.findByProps({ testID: "mock-formulir-cuti-modal" })).toBeTruthy();
    expect(collectText(tree!.root.findByProps({ testID: "mock-formulir-cuti-modal" }))).toContain("formulir:Tegar Anugrah");

    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-more-btn-101" }).props.onPress();
    });
    const moreModal101 = tree!.root.findByProps({ testID: "inbox-cuti-more-modal" });
    expect(collectText(moreModal101)).toContain("Setujui & Terbitkan Surat");
    await act(async () => {
      tree!.root.findByProps({ testID: "more-action-edit" }).props.onPress();
    });
    expect(tree!.root.findByProps({ testID: "mock-edit-cuti-modal" })).toBeTruthy();

    // Approve & Generate Surat Izin
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-approve-btn-101" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.get).toHaveBeenCalledWith("/kepegawaian/leave-requests/101/preview-surat-izin");
    expect(collectText(tree!.root)).toContain("SI.326/K.18/TU/PEG.11.01/B/11/2026");

    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-approve-submit" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.post).toHaveBeenCalledWith("/kepegawaian/leave-requests/101/generate-surat-izin", {
      nomor_surat: "SI.326/K.18/TU/PEG.11.01/B/11/2026",
      catatan_atasan: "Sisa Cuti = 9 Hari",
      tanggal_surat: "2026-11-20",
    });

    // Reject 101
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-reject-btn-101" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-confirm-proceed" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.put).toHaveBeenCalledWith("/kepegawaian/leave-requests/101/status", {
      status: "DITOLAK",
    });

    // Revert 102 via ••• menu
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-more-btn-102" }).props.onPress();
    });
    const moreModal102 = tree!.root.findByProps({ testID: "inbox-cuti-more-modal" });
    const moreText102 = collectText(moreModal102);
    expect(moreText102).toContain("Generate Ulang Surat");
    expect(moreText102).toContain("Kembalikan ke Pengajuan");
    await act(async () => {
      tree!.root.findByProps({ testID: "more-action-revert" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-confirm-proceed" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.put).toHaveBeenCalledWith("/kepegawaian/leave-requests/102/status", {
      status: "PENGAJUAN",
    });

    // Delete 101 via ••• menu
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-more-btn-101" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "more-action-delete" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-confirm-proceed" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.delete).toHaveBeenCalledWith("/kepegawaian/leave-requests/101");

    await act(async () => {
      tree!.unmount();
    });
  });

  it("handles Berkas modal (Digital TTE preview, Scan Formulir, Delete Scan) and Catat Surat Izin", async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <InboxSuratCutiScreen />
        </ThemeProvider>
      );
    });
    await flushPromises();

    // Open Berkas on 102 -> open Digital TTE preview
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-berkas-btn-102" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "berkas-action-digital-tte" }).props.onPress();
    });
    expect(collectText(tree!.root.findByProps({ testID: "mock-formulir-cuti-modal" }))).toContain("surat_izin:Rara Nieng Zulaikhah");

    // Open Berkas on 102 -> open Scan Formulir via usePortalLeaveActions
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-berkas-btn-102" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "berkas-action-scan-formulir" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.get).toHaveBeenCalledWith("/kepegawaian/leave-requests/102/scan-formulir", {
      params: { preview: 1 },
    });
    expect(tree!.root.findByProps({ testID: "mock-leave-scan-modal" })).toBeTruthy();

    // Open Berkas on 102 -> delete scan formulir
    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-berkas-btn-102" }).props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({ testID: "berkas-delete-formulir" }).props.onPress();
    });
    await flushPromises();
    expect(apiClient.delete).toHaveBeenCalledWith("/kepegawaian/leave-requests/102/scan", {
      params: { type: "formulir" },
    });

    // Trigger Catat SI via FAB route param -> Step 1 search & select employee -> Lanjutkan -> Step 2 form & submit
    await act(async () => {
      tree!.update(
        <ThemeProvider>
          <NavigationRouteContext.Provider value={{ key: "Cuti-1", name: "Cuti", params: { openCatatSiAt: 1700000001 } } as any}>
            <InboxSuratCutiScreen />
          </NavigationRouteContext.Provider>
        </ThemeProvider>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    await flushPromises();

    // Lanjutkan must be disabled before valid employee selection
    expect(tree!.root.findByProps({ testID: "catat-emp-continue-btn" }).props.disabled).toBe(true);
    expect(tree!.root.findAllByProps({ testID: "catat-nomor-input" })).toHaveLength(0);

    await act(async () => {
      tree!.root.findByProps({ testID: "catat-emp-item-55" }).props.onPress();
    });
    expect(tree!.root.findByProps({ testID: "catat-emp-continue-btn" }).props.disabled).toBe(false);

    await act(async () => {
      tree!.root.findByProps({ testID: "catat-emp-continue-btn" }).props.onPress();
    });
    await flushPromises();

    // Step 2 displays selected employee card + balance without duplicate search picker
    expect(collectText(tree!.root.findByProps({ testID: "catat-selected-emp-card" }))).toContain("Budi Santoso");
    expect(collectText(tree!.root.findByProps({ testID: "catat-balance-banner" }))).toContain("12 Hari");
    expect(tree!.root.findAllByProps({ testID: "catat-emp-search" })).toHaveLength(0);
    expect(apiClient.get).toHaveBeenCalledWith("/kepegawaian/employees/55/leaves", {
      params: { year: expect.any(Number) },
    });

    await act(async () => {
      tree!.root.findByProps({ testID: "catat-nomor-input" }).props.onChangeText("SI.99/K.18/TU/PEG.11.01/B/11/2026");
      tree!.root.findByProps({ testID: "catat-mulai-input" }).props.onChangeText("2026-11-11");
      tree!.root.findByProps({ testID: "catat-selesai-input" }).props.onChangeText("2026-11-13");
    });

    await act(async () => {
      tree!.root.findByProps({ testID: "inbox-cuti-catat-submit" }).props.onPress();
    });
    await flushPromises();

    expect(apiClient.post).toHaveBeenCalledWith(
      "/kepegawaian/employees/55/leave-records",
      expect.any(FormData),
      { headers: { "Content-Type": "multipart/form-data" } }
    );

    await act(async () => {
      tree!.unmount();
    });
  });

  it("blocks MMP employees from Step 1 selection and routes non-admin Cuti tab to /me/leave-requests", async () => {
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === "/kepegawaian/employees") {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 55,
                nama_lengkap: "Budi Santoso",
                nip: "199001012020011001",
                jabatan: "Polhut",
                jenis_pegawai: "PNS",
                satuan_kerja: "Balai KSDA Kaltim",
              },
              {
                id: 77,
                nama_lengkap: "Personil Mitra",
                nip: "MMP-007",
                jabatan: "MMP",
                jenis_pegawai: "MMP",
                satuan_kerja: "SKW I Berau",
              },
            ],
          },
        });
      }
      if (url === "/me/leave-requests") {
        return Promise.resolve({ data: { data: [SAMPLE_REQUESTS[0]] } });
      }
      if (url === "/kepegawaian/employees/55/leaves") {
        return Promise.resolve({ data: { data: { sisa_cuti_tersedia: 9 } } });
      }
      return Promise.resolve({ data: { data: [] } });
    });

    // 1. Admin Catat SI blocks MMP selection and allows Ganti back to Step 1
    let adminTree: renderer.ReactTestRenderer;
    await act(async () => {
      adminTree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: {
                id: 1,
                name: "Admin SDM",
                username: "198001012005011009",
                email: "a@b",
                role: "admin",
                access_modules: ["kepegawaian"],
                permissions: [],
                is_active: true,
                employee: null,
              },
              employee: null,
              token: "tok",
              isLoading: false,
              twoFactorChallenge: null,
              securityRequirement: null,
              verifyTwoFactor: jest.fn(),
              cancelTwoFactor: jest.fn(),
              login: jest.fn(),
              logout: jest.fn(),
              refreshUser: jest.fn(),
            }}
          >
            <NavigationRouteContext.Provider value={{ key: "Cuti-mmp", name: "Cuti", params: { openCatatSiAt: 1700000099 } } as any}>
              <InboxSuratCutiScreen />
            </NavigationRouteContext.Provider>
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    await flushPromises();

    const mmpRow = adminTree!.root.findByProps({ testID: "catat-emp-item-77" });
    expect(mmpRow.props.disabled).toBe(true);
    expect(collectText(mmpRow)).toContain("MMP • Tidak berhak cuti");
    expect(adminTree!.root.findByProps({ testID: "catat-emp-continue-btn" }).props.disabled).toBe(true);

    await act(async () => {
      adminTree!.root.findByProps({ testID: "catat-emp-item-55" }).props.onPress();
    });
    await act(async () => {
      adminTree!.root.findByProps({ testID: "catat-emp-continue-btn" }).props.onPress();
    });
    await flushPromises();
    expect(collectText(adminTree!.root.findByProps({ testID: "catat-balance-banner" }))).toContain("9 Hari");
    await act(async () => {
      adminTree!.root.findByProps({ testID: "catat-change-emp-btn" }).props.onPress();
    });
    expect(adminTree!.root.findByProps({ testID: "catat-emp-search" })).toBeTruthy();

    await act(async () => {
      adminTree!.unmount();
    });

    // 2. Non-admin with kepegawaian access reads self /me/leave-requests and cannot trigger Catat SI
    let staffTree: renderer.ReactTestRenderer;
    await act(async () => {
      staffTree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: {
                id: 12,
                name: "Pegawai Biasa",
                username: "199907072025061006",
                email: "p@b",
                role: "user",
                access_modules: ["kepegawaian"],
                permissions: [],
                is_active: true,
                employee: null,
              },
              employee: null,
              token: "tok",
              isLoading: false,
              twoFactorChallenge: null,
              securityRequirement: null,
              verifyTwoFactor: jest.fn(),
              cancelTwoFactor: jest.fn(),
              login: jest.fn(),
              logout: jest.fn(),
              refreshUser: jest.fn(),
            }}
          >
            <NavigationRouteContext.Provider value={{ key: "Cuti-staff", name: "Cuti", params: { openCatatSiAt: 1700000100 } } as any}>
              <InboxSuratCutiScreen />
            </NavigationRouteContext.Provider>
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });
    await flushPromises();
    expect(apiClient.get).toHaveBeenCalledWith("/me/leave-requests", expect.any(Object));
    expect(staffTree!.root.findAllByProps({ testID: "catat-si-modal" })).toHaveLength(0);

    await act(async () => {
      staffTree!.unmount();
    });
  });

  it("fails closed on admin write controls and FAB Catat SI route param when AuthContext provides a null user", async () => {
    installDefaultGetMock();
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: null,
              employee: null,
              token: null,
              isLoading: false,
              twoFactorChallenge: null,
              securityRequirement: null,
              verifyTwoFactor: jest.fn(),
              cancelTwoFactor: jest.fn(),
              login: jest.fn(),
              logout: jest.fn(),
              refreshUser: jest.fn(),
            }}
          >
            <NavigationRouteContext.Provider value={{ key: "Cuti-unauth", name: "Cuti", params: { openCatatSiAt: 1700000002 } } as any}>
              <InboxSuratCutiScreen />
            </NavigationRouteContext.Provider>
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });
    await flushPromises();

    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-catat-btn" })).toHaveLength(0);
    expect(tree!.root.findAllByProps({ testID: "catat-nomor-input" })).toHaveLength(0);
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-approve-btn-101" })).toHaveLength(0);
    expect(tree!.root.findAllByProps({ testID: "inbox-cuti-reject-btn-101" })).toHaveLength(0);

    await act(async () => {
      tree!.unmount();
    });
  });
});
