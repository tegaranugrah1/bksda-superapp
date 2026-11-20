/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import { BuatSuratTugasScreen } from "../BuatSuratTugasScreen";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";

jest.setTimeout(30000);

let mockRouteParams: any = {};

jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    NavigationContext: React.createContext(null),
    useRoute: () => ({ params: mockRouteParams }),
  };
});

jest.mock("expo-print", () => ({
  printToFileAsync: jest.fn().mockResolvedValue({ uri: "file:///cache/st.pdf" }),
  printAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { WebView: (props: any) => React.createElement(View, props) };
});

jest.mock("@/lib/files/download", () => ({
  downloadAssignmentFile: jest.fn(),
}));

jest.mock("@/lib/files/share", () => ({
  openFile: jest.fn(),
  shareFile: jest.fn(),
}));

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

describe("BuatSuratTugasScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {
      editData: {
        id: 501,
        status: "pending",
        has_file: true,
        file_surat_path: "surat_dasar/501.pdf",
        maksud_tujuan:
          "Melaksanakan Perjalanan Dinas dari Samarinda ke Berau dalam rangka Patroli Karhutla, selama 3 hari; Membuat laporan tertulis paling lambat 7 (tujuh) hari kerja setelah selesainya kegiatan tersebut.",
        tempat_tujuan: "Berau",
        sumber_dana: "dipa",
        employees: [{ id: 1, nama_lengkap: "Budi Santoso", nip: "198501012010011001" }],
      },
    };

    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url.includes("/employees/select")) {
        return Promise.resolve({
          data: {
            data: [
              { id: 1, name: "Budi Santoso", nip: "198501012010011001", position: "Polhut" },
              {
                id: 202,
                name: "Siti Aminah, S.Hut.",
                nip: "198002022005012002",
                position: "Plh. Kepala Balai",
              },
            ],
          },
        });
      }
      if (url === "/surat-tugas/501") {
        return Promise.resolve({
          data: {
            data: {
              id: 501,
              status: "pending",
              has_file: true,
              file_surat_path: "surat_dasar/501.pdf",
              maksud_tujuan:
                "Melaksanakan Perjalanan Dinas dari Samarinda ke Berau dalam rangka Patroli Karhutla, selama 3 hari",
              tempat_tujuan: "Berau",
              sumber_dana: "dipa",
              tanggal_mulai: "2026-11-10",
              tanggal_selesai: "2026-11-12",
              menimbang: [{ id: "m-0", text: "bahwa dalam rangka patroli, perlu menugaskan staf;" }],
              dasar: [{ id: "d-0", text: "Permenhut Nomor 4 Tahun 2025;" }],
              untuk: [
                { id: "u-0", text: "Melaksanakan Perjalanan Dinas..." },
                { id: "u-k", text: "Membuat laporan tertulis paling lambat 7 (tujuh) hari kerja setelah selesainya kegiatan tersebut." },
              ],
              tembusan: [],
            },
          },
        });
      }
      if (url.includes("/surat-tugas/501/download")) {
        return Promise.resolve({
          data: {
            file_name: "Dasar_501.png",
            mime_type: "image/png",
            data_url: "data:image/png;base64,iVBORw0KGgo=",
          },
        });
      }
      if (url.includes("/kepegawaian/st-task-types/public")) {
        return Promise.resolve({
          data: {
            data: [
              { id: 1, nama: "Perjalanan Dinas Luar Wilayah", kode: "luar_wilayah", mode_lokasi: "luar_wilayah", aturan_durasi: "bebas" },
              { id: 2, nama: "Perjalanan Dinas Dalam Kawasan / Wilayah", kode: "dalam_kawasan", mode_lokasi: "dalam_kawasan", aturan_durasi: "bebas" },
              { id: 5, nama: "Pengawasan / Pemeriksaan Pekerjaan", kode: "jenis_kegiatan", mode_lokasi: "luar_wilayah", aturan_durasi: "bebas" },
              { id: 3, nama: "Melaksanakan Kegiatan (1 Hari)", kode: "kegiatan_1_hari", mode_lokasi: "tempat_saja", aturan_durasi: "wajib_1_hari" },
              { id: 4, nama: "Menugaskan Staf", kode: "menugaskan_staf", mode_lokasi: "tempat_saja", aturan_durasi: "bebas" },
            ],
          },
        });
      }
      if (url.includes("/kepegawaian/st-templates")) {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 91,
                name: "Patroli Folu Server",
                type: "regular",
                configuration: { sumber_dana: "folu" },
              },
            ],
          },
        });
      }
      if (url.includes("/kepegawaian/st-expense-templates")) {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 10,
                code: "dipa",
                name: "DIPA",
                dasar_text: "Surat Pengesahan DIPA Tahun Anggaran {tahun}.",
                biaya_text: "Segala biaya yang timbul dibebankan pada DIPA Tahun Anggaran {tahun};",
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
  });

  it("renders 6 accordion cards and supports quick-input helpers for Menimbang, Dasar, Untuk, Tembusan, and Penandatangan", async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
        </ThemeProvider>
      );
    });

    // 1. All 6 accordion cards present & toggleable
    expect(tree.root.findByProps({ testID: "st-builder-card-nomor" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-builder-card-menimbang" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-builder-card-dasar" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-builder-card-kegiatan" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-builder-card-untuk" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-builder-card-tembusan_ttd" })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-accordion-menimbang" }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: "st-menimbang-autofill-btn" })).toHaveLength(0);

    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-accordion-menimbang" }).props.onPress();
    });

    // 1b. Switch Nomor Surat mode between Pola ST and Otomatis (${nomor_naskah})
    expect(tree.root.findByProps({ testID: "st-nomor-urut-input" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-nomor-klasifikasi-input" })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: "st-nomor-mode-auto" }).props.onPress();
    });
    const autoInput = tree.root.findByProps({ testID: "st-nomor-naskah-input" });
    expect(autoInput.props.value).toBe("${nomor_naskah}");
    await act(async () => {
      autoInput.props.onChangeText("B.12/BKSDA/2026");
    });
    expect(tree.root.findByProps({ testID: "st-nomor-naskah-input" }).props.value).toBe("B.12/BKSDA/2026");
    await act(async () => {
      tree.root.findByProps({ testID: "st-nomor-naskah-reset-btn" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-nomor-naskah-input" }).props.value).toBe("${nomor_naskah}");
    await act(async () => {
      tree.root.findByProps({ testID: "st-nomor-mode-pattern" }).props.onPress();
    });

    // 2. Menimbang 1-tap auto-fill from Dalam Rangka
    await act(async () => {
      tree.root.findByProps({ testID: "st-menimbang-autofill-btn" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-menimbang-input-0" }).props.value).toContain("Patroli Karhutla");

    // 3. Dasar: add Surat Rujukan template + preview base document
    await act(async () => {
      tree.root.findByProps({ testID: "st-dasar-add-rujukan-btn" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-dasar-input-1" }).props.value).toContain("Surat ... Nomor:");

    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-view-base-doc-btn" }).props.onPress();
    });
    expect(apiClient.get).toHaveBeenCalledWith("/surat-tugas/501/download", { params: { preview: 1 } });

    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-base-doc-close" }).props.onPress();
    });

    // 4. Untuk: Butir 1 live preview, Biaya preview, and Laporan switch
    expect(flattenText(tree.root.findByProps({ testID: "st-untuk-butir1-preview" }))).toContain(
      "Melaksanakan Perjalanan Dinas"
    );
    expect(flattenText(tree.root.findByProps({ testID: "st-untuk-biaya-preview" }))).toContain("DIPA");
    const laporanSwitch = tree.root.findByProps({ testID: "st-untuk-laporan-switch" });
    expect(laporanSwitch.props.value).toBe(true);
    await act(async () => {
      laporanSwitch.props.onValueChange(false);
    });
    expect(tree.root.findByProps({ testID: "st-untuk-laporan-switch" }).props.value).toBe(false);

    // 5. Tembusan preset chip & active Penandatangan employee search
    await act(async () => {
      tree.root.findByProps({ testID: "st-tembusan-preset-0" }).props.onPress();
    });
    expect(flattenText(tree.root.findByProps({ testID: "st-builder-card-tembusan_ttd" }))).toContain("1 Tembusan");

    await act(async () => {
      tree.root.findByProps({ testID: "st-ttd-search-input" }).props.onChangeText("Siti");
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-ttd-option-202" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-ttd-name-input" }).props.value).toBe("Siti Aminah, S.Hut.");
    expect(tree.root.findByProps({ testID: "st-ttd-nip-input" }).props.value).toBe("198002022005012002");

    await act(async () => {
      tree.root.findByProps({ testID: "st-ttd-reset-btn" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-ttd-name-input" }).props.value).toBe("M. Ari Wibawanto, S.Hut., M.Sc.");

    act(() => {
      tree.unmount();
    });
  });

  it("supports Web ST Builder task types, PM buruh counter, and Beda Hari lampiran mode", async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
        </ThemeProvider>
      );
    });

    // 1. Open JENIS TUGAS dropdown & verify all 5 Web task types + DB option rendering
    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-jenis-tugas-btn" }).props.onPress();
    });
    expect(flattenText(tree.root.findByProps({ testID: "st-jenis-tugas-option-1" }))).toContain(
      "Perjalanan Dinas Luar Wilayah"
    );
    expect(flattenText(tree.root.findByProps({ testID: "st-jenis-tugas-option-2" }))).toContain(
      "Perjalanan Dinas Dalam Kawasan / Wilayah"
    );
    expect(flattenText(tree.root.findByProps({ testID: "st-jenis-tugas-option-5" }))).toContain(
      "Pengawasan / Pemeriksaan Pekerjaan"
    );
    expect(flattenText(tree.root.findByProps({ testID: "st-jenis-tugas-option-3" }))).toContain(
      "Melaksanakan Kegiatan (1 Hari)"
    );
    expect(flattenText(tree.root.findByProps({ testID: "st-jenis-tugas-option-4" }))).toContain(
      "Menugaskan Staf"
    );

    await act(async () => {
      tree.root.findByProps({ testID: "st-jenis-tugas-option-5" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-untuk-kegiatan-input" })).toBeTruthy();

    // 2. Toggle PM (Buruh Lapangan) ON & increment counter
    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-buruh-switch" }).props.onValueChange(true);
    });
    expect(tree.root.findByProps({ testID: "st-builder-buruh-input" }).props.value).toBe("1");
    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-buruh-plus" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-builder-buruh-input" }).props.value).toBe("2");
    expect(flattenText(tree.root.findByProps({ testID: "st-builder-card-kegiatan" }))).toContain(
      "PM (Buruh Lapangan)"
    );

    // 3. Switch template to Beda Hari (Daftar Lampiran) & toggle departure column
    await act(async () => {
      tree.root.findByProps({ testID: "st-builder-template-btn" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-template-option-plh" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-template-option-db_91" })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ testID: "st-template-option-beda-hari" }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: "st-beda-hari-judul-input" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-emp-date-mulai-1" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-emp-date-selesai-1" })).toBeTruthy();

    await act(async () => {
      tree.root.findByProps({ testID: "st-beda-hari-departure-switch" }).props.onValueChange(true);
    });
    expect(tree.root.findByProps({ testID: "st-emp-departure-1" })).toBeTruthy();

    act(() => {
      tree.unmount();
    });
  });
});
