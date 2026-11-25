/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import { BuatSuratTugasScreen } from "../BuatSuratTugasScreen";
import { AuthContext } from "@/features/auth/AuthProvider";
import { DocumentHtmlView } from "@/components/DocumentHtmlView";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";
import { shareFile } from "@/lib/files/share";
import { generateSuratTugasPdfBlobWeb } from "../stPdfWebExport";
import {
  buildA4PdfBytesFromJpegPages,
  sanitizePdfDomNode,
  sanitizeScopedCss,
} from "../stPdfWebExport.web";
import {
  buildLampiranBedaHariHtml,
  buildOfficialBksdaSuratTugasWordMhtml,
} from "../stBuilderHelpers";

jest.setTimeout(30000);

let mockRouteParams: any = {};

jest.mock("html2canvas-pro", () => jest.fn());

jest.mock("../stPdfWebExport", () => ({
  generateSuratTugasPdfBlobWeb: jest.fn(async () => new Blob(["%PDF-1.4"], { type: "application/pdf" })),
}));

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  EncodingType: { UTF8: "utf8", Base64: "base64" },
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  readAsStringAsync: jest.fn().mockResolvedValue("ZHVtbXk="),
}));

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
  assertFileSession: jest.requireActual("@/lib/files/share").assertFileSession,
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

  it("replaces Cetak / Download with Save and Share supporting both Word (.doc) and PDF (.pdf)", async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
        </ThemeProvider>
      );
    });

    expect(flattenText(tree.root)).not.toContain("Cetak / Download");
    expect(tree.root.findByProps({ testID: "st-action-save-btn" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-action-share-btn" })).toBeTruthy();

    // 1. Save as Word (.doc)
    await act(async () => {
      tree.root.findByProps({ testID: "st-action-save-btn" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-export-word-btn" }).props.onPress();
    });
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringMatching(/\.doc$/),
      expect.stringContaining("SURAT TUGAS"),
      expect.objectContaining({ encoding: "utf8" })
    );
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: expect.stringMatching(/\.doc$/),
        mimeType: "application/msword",
        uti: "com.microsoft.word.doc",
      })
    );

    // 2. Save as PDF (.pdf)
    await act(async () => {
      tree.root.findByProps({ testID: "st-action-save-btn" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-export-pdf-btn" }).props.onPress();
    });
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: expect.stringMatching(/\.pdf$/),
        mimeType: "application/pdf",
        uti: "com.adobe.pdf",
      })
    );

    // 3. Share as Word (.doc)
    await act(async () => {
      tree.root.findByProps({ testID: "st-action-share-btn" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-export-word-btn" }).props.onPress();
    });
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({
        dialogTitle: "Bagikan Surat Tugas Word (.doc)",
        mimeType: "application/msword",
      })
    );

    // 4. Preview Modal mounts DocumentHtmlView & exposes Save & Share (Word / PDF)
    await act(async () => {
      tree.root.findByProps({ testID: "st-action-preview-btn" }).props.onPress();
    });
    expect(tree.root.findByType(DocumentHtmlView)).toBeTruthy();
    expect(tree.root.findByProps({ testID: "st-preview-save-btn" })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: "st-preview-share-btn" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-export-pdf-btn" }).props.onPress();
    });
    expect(shareFile).toHaveBeenCalledWith(
      expect.objectContaining({
        dialogTitle: "Bagikan Surat Tugas PDF (.pdf)",
        mimeType: "application/pdf",
      })
    );

    act(() => {
      tree.unmount();
    });
  });

  it("renders iframe preview and saves/shares Word and PDF blobs directly on web without calling Print.printAsync", async () => {
    const platformDesc = Object.getOwnPropertyDescriptor(Platform, "OS")!;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const origDocument = (globalThis as any).document;
    const origNavigator = (globalThis as any).navigator;
    const origFile = (globalThis as any).File;

    const createdAnchors: { href: string; download: string; clicked: boolean }[] = [];
    const mockShare = jest.fn().mockResolvedValue(undefined);
    const mockCanShare = jest.fn().mockReturnValue(true);

    Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
    URL.createObjectURL = jest.fn(() => `blob:mock-${createdAnchors.length + 1}`);
    URL.revokeObjectURL = jest.fn();
    (globalThis as any).document = {
      createElement: jest.fn(() => {
        const entry = { href: "", download: "", rel: "", clicked: false, click: () => { entry.clicked = true; }, remove: jest.fn() };
        createdAnchors.push(entry);
        return entry;
      }),
      body: { appendChild: jest.fn() },
    };
    (globalThis as any).navigator = { share: mockShare, canShare: mockCanShare };
    if (typeof origFile === "undefined") {
      (globalThis as any).File = class MockFile {
        name: string;
        type: string;
        parts: any[];
        constructor(parts: any[], name: string, opts?: { type?: string }) {
          this.parts = parts;
          this.name = name;
          this.type = opts?.type || "";
        }
      };
    }

    let tree: any;
    try {
      await act(async () => {
        tree = renderer.create(
          <ThemeProvider>
            <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
          </ThemeProvider>
        );
      });

      // Preview renders iframe via DocumentHtmlView
      await act(async () => {
        tree.root.findByProps({ testID: "st-action-preview-btn" }).props.onPress();
      });
      const previewDocView = tree.root.findByType(DocumentHtmlView);
      expect(previewDocView.props.html).toContain("SURAT TUGAS");
      const iframeNode = tree.root.findByType("iframe" as any);
      expect(iframeNode.props.srcDoc).toContain("SURAT TUGAS");

      // Save PDF on web uses generateSuratTugasPdfBlobWeb, NEVER Print.printAsync
      await act(async () => {
        tree.root.findByProps({ testID: "st-preview-save-btn" }).props.onPress();
      });
      await act(async () => {
        tree.root.findByProps({ testID: "st-export-pdf-btn" }).props.onPress();
      });
      expect(generateSuratTugasPdfBlobWeb).toHaveBeenCalledWith(expect.stringContaining("SURAT TUGAS"));
      expect(Print.printAsync).not.toHaveBeenCalled();
      expect(createdAnchors.some((a) => a.download.endsWith(".pdf") && a.clicked)).toBe(true);

      // Save Word on web creates application/msword Blob download (.doc)
      await act(async () => {
        tree.root.findByProps({ testID: "st-preview-save-btn" }).props.onPress();
      });
      await act(async () => {
        tree.root.findByProps({ testID: "st-export-word-btn" }).props.onPress();
      });
      expect(createdAnchors.some((a) => a.download.endsWith(".doc") && a.clicked)).toBe(true);

      // Share Word & PDF on web use navigator.share with .doc and .pdf Files
      await act(async () => {
        tree.root.findByProps({ testID: "st-preview-share-btn" }).props.onPress();
      });
      await act(async () => {
        tree.root.findByProps({ testID: "st-export-word-btn" }).props.onPress();
      });
      expect(mockShare).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: expect.stringMatching(/\.doc$/),
          files: [expect.objectContaining({ name: expect.stringMatching(/\.doc$/), type: "application/msword" })],
        })
      );

      await act(async () => {
        tree.root.findByProps({ testID: "st-preview-share-btn" }).props.onPress();
      });
      await act(async () => {
        tree.root.findByProps({ testID: "st-export-pdf-btn" }).props.onPress();
      });
      expect(mockShare).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: expect.stringMatching(/\.pdf$/),
          files: [expect.objectContaining({ name: expect.stringMatching(/\.pdf$/), type: "application/pdf" })],
        })
      );
      expect(Print.printAsync).not.toHaveBeenCalled();
    } finally {
      if (tree) {
        act(() => {
          tree.unmount();
        });
      }
      Object.defineProperty(Platform, "OS", platformDesc);
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
      (globalThis as any).document = origDocument;
      (globalThis as any).navigator = origNavigator;
      (globalThis as any).File = origFile;
    }
  });

  it("builds a multi-page A4 PDF 1.4 binary without external PDF dependencies", () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdfBytes = buildA4PdfBytesFromJpegPages([
      { jpegBytes: fakeJpeg, widthPx: 1588, heightPx: 2246 },
      { jpegBytes: fakeJpeg, widthPx: 1588, heightPx: 2246 },
    ]);
    const pdfAscii = Array.from(pdfBytes)
      .map((b) => String.fromCharCode(b))
      .join("");

    expect(pdfAscii.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfAscii).toContain("/Count 2");
    expect(pdfAscii).toContain("/Filter /DCTDecode");
    expect(pdfAscii).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(pdfAscii).toContain("xref\n0 9\n");
    expect(pdfAscii).toContain("%%EOF\n");
  });

  it("escapes untrusted HTML in preview/lampiran, applies CSP for native PDF print, and sanitizes CSS/DOM", async () => {
    mockRouteParams = {
      editData: {
        id: 601,
        status: "pending",
        nomor_surat: 'ST.<script>alert(1)</script>/2026',
        template_snapshot: { configuration: { nomor_numbering_type: "naskah_auto" } },
        maksud_tujuan: 'Patroli <img src=x onerror="alert(1)"> kawasan',
        tempat_tujuan: 'Berau',
        tanggal_mulai: "2026-11-10",
        tanggal_selesai: "2026-11-10",
        menimbang: [{ id: "m1", text: 'bahwa <script>alert(1)</script> kegiatan' }],
        employees: [
          { id: 999, nama_lengkap: 'Budi <b onmouseover=alert(1)>Test</b>', nip: "1985", jabatan: "Staf" },
        ],
      },
    };

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
        </ThemeProvider>
      );
    });

    await act(async () => {
      tree.root.findByProps({ testID: "st-action-preview-btn" }).props.onPress();
    });
    const previewHtml = tree.root.findByType(DocumentHtmlView).props.html as string;
    expect(previewHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(previewHtml).toMatch(/&lt;img Src=x Onerror=&quot;alert\(1\)&quot;&gt;/i);
    expect(previewHtml).toContain("&lt;b onmouseover=alert(1)&gt;");
    expect(previewHtml).not.toContain("<script>alert(1)</script>");
    expect(previewHtml).not.toContain('onerror="alert(1)"');
    expect(previewHtml).not.toContain("<b onmouseover=alert(1)>");

    await act(async () => {
      tree.root.findByProps({ testID: "st-preview-save-btn" }).props.onPress();
    });
    await act(async () => {
      tree.root.findByProps({ testID: "st-export-pdf-btn" }).props.onPress();
    });
    const printedHtml = (Print.printToFileAsync as jest.Mock).mock.calls.at(-1)?.[0]?.html as string;
    expect(printedHtml).toContain("default-src 'none'");
    expect(printedHtml).not.toContain("<script>alert(1)</script>");

    const lampiranHtml = buildLampiranBedaHariHtml({
      nomorSurat: "ST.<script>1</script>",
      tanggalDokumen: "2026-11-10",
      judulLampiran: '<img src=x onerror="x">',
      selectedEmployees: [{ id: "1", name: "<svg onload=alert(1)>", nip: "1985", position: "<b>X</b>" }],
      employeeDates: {},
      employeeDepartures: { "1": "<iframe src=x>" },
      showDepartureColumn: true,
      defaultMulai: "2026-11-10",
      defaultSelesai: "2026-11-10",
      defaultKotaAsal: "Samarinda",
      ttdNama: "<b>Kepala</b>",
      ttdNip: "1974<script>",
    });
    expect(lampiranHtml).not.toContain("<script>");
    expect(lampiranHtml).not.toContain("<svg");
    expect(lampiranHtml).not.toContain("<iframe");
    expect(lampiranHtml).toContain("&lt;svg onload=alert(1)&gt;");

    const cleanedCss = sanitizeScopedCss('@import "https://evil.test/x.css"; body { width: expression(alert(1)); background: url("https://evil.test/b.png"); }');
    expect(cleanedCss).not.toContain("@import");
    expect(cleanedCss).not.toContain("expression(");
    expect(cleanedCss).not.toContain("https://evil.test");

    const forbiddenEl = { remove: jest.fn() };
    const removedAttrs: string[] = [];
    const updatedAttrs: Record<string, string> = {};
    const imgNode = {
      tagName: "IMG",
      attributes: [
        { name: "onerror", value: "alert(1)" },
        { name: "src", value: "javascript:alert(1)" },
        { name: "srcset", value: "https://evil.test/x 1x" },
        { name: "style", value: "background:url(https://evil.test/x);color:red" },
      ],
      removeAttribute: (name: string) => removedAttrs.push(name),
      setAttribute: (name: string, val: string) => {
        updatedAttrs[name] = val;
      },
    };
    const safeImgNode = {
      tagName: "IMG",
      attributes: [{ name: "src", value: "data:image/png;base64,iVBORw==" }],
      removeAttribute: jest.fn(),
      setAttribute: jest.fn(),
    };
    sanitizePdfDomNode({
      tagName: "DIV",
      attributes: [],
      removeAttribute: jest.fn(),
      setAttribute: jest.fn(),
      querySelectorAll: (selector: string) => (selector === "*" ? [imgNode, safeImgNode] : [forbiddenEl]),
    } as unknown as HTMLElement);
    expect(forbiddenEl.remove).toHaveBeenCalled();
    expect(removedAttrs).toEqual(["onerror", "src", "srcset"]);
    expect(updatedAttrs.style).not.toContain("url(");
    expect(safeImgNode.removeAttribute).not.toHaveBeenCalled();

    const mhtml = buildOfficialBksdaSuratTugasWordMhtml({
      headerImageDataUrl: "data:image/png;base64,iVBORw==",
      nomorSurat: "ST.01/2026",
      kotaDokumen: "Samarinda",
      tanggalDokumen: "2026-11-10",
      menimbangItems: [
        { id: "m1", text: "------=_NextPart_SuratTugas_BKSDA\nContent-Location: evil" },
      ],
      dasarItems: [{ id: "d1", text: "Dasar 1" }],
      selectedEmployees: [{ id: "1", name: "Budi", nip: "1985", position: "Staf" }],
      untukItems: [{ id: "u1", text: "Tugas 1" }],
      tembusanItems: [],
      ttdNama: "Kepala",
      ttdNip: "1974",
      isBedaHariTemplate: false,
      defaultMulai: "2026-11-10",
      defaultSelesai: "2026-11-10",
    });
    expect(mhtml.match(/------=_NextPart_SuratTugas_BKSDA/g)).toHaveLength(3);
    const bodyPart = mhtml.split('<div class="Section1">')[1]?.split("</div>")[0] ?? "";
    expect(bodyPart).not.toContain("----=_NextPart_SuratTugas_BKSDA");

    act(() => {
      tree.unmount();
    });
  });

  it("auto-locks non-admin Surat Tugas to self identity, hides multi-person controls, and preserves multi-person for delegated operators", async () => {
    mockRouteParams = {};

    // 1. Non-admin with linked employee -> auto-populated, no employee search picker / remove / Buruh PM
    let staffTree: any;
    await act(async () => {
      staffTree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: {
                id: 3,
                name: "Pegawai Mandiri",
                username: "199501012020011003",
                email: "s@b",
                role: "user",
                access_modules: ["kepegawaian"],
                permissions: [],
                is_active: true,
                employee: null,
              },
              employee: {
                id: 1,
                nip: "198501012010011001",
                name: "Budi Santoso",
                position: "Polhut",
                department: "SKW I Berau",
                email: null,
                phone: null,
                photo: null,
                rank: null,
                is_active: true,
              },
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
            <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });

    expect(staffTree.root.findByProps({ testID: "st-self-identity-banner" })).toBeTruthy();
    expect(staffTree.root.findAllByProps({ testID: "st-employee-search-input" })).toHaveLength(0);
    expect(staffTree.root.findAllByProps({ testID: "st-emp-remove-1" })).toHaveLength(0);
    expect(staffTree.root.findAllByProps({ testID: "st-builder-buruh-card" })).toHaveLength(0);
    expect(flattenText(staffTree.root.findByProps({ testID: "st-builder-card-kegiatan" }))).toContain("Budi Santoso");

    (apiClient.post as jest.Mock).mockResolvedValueOnce({ data: { data: { id: 901, status: "pending" } } });
    await act(async () => {
      staffTree.root.findByProps({ testID: "st-submit-btn" }).props.onPress();
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      "/surat-tugas",
      expect.objectContaining({
        status: "pending",
        employees: [expect.objectContaining({ id: 1 })],
        jumlah_buruh: 0,
      })
    );
    act(() => staffTree.unmount());

    // 2. Non-admin WITHOUT employee mapping -> shows clear error & disables draft + submit buttons
    let unmappedTree: any;
    await act(async () => {
      unmappedTree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: {
                id: 8,
                name: "Akun Tanpa Mapping",
                username: "nousermap",
                email: "u@b",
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
            <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });

    expect(unmappedTree.root.findByProps({ testID: "st-unmapped-employee-error" })).toBeTruthy();
    expect(unmappedTree.root.findByProps({ testID: "st-save-draft-btn" }).props.disabled).toBe(true);
    expect(unmappedTree.root.findByProps({ testID: "st-submit-btn" }).props.disabled).toBe(true);
    act(() => unmappedTree.unmount());

    // 3. Delegated operator (permissions: ['surat_tugas.approve']) retains multi-person picker
    let delegatedTree: any;
    await act(async () => {
      delegatedTree = renderer.create(
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              user: {
                id: 5,
                name: "Operator ST",
                username: "opst",
                email: "op@b",
                role: "user",
                access_modules: ["kepegawaian"],
                permissions: ["surat_tugas.approve"],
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
            <BuatSuratTugasScreen navigation={{ navigate: jest.fn(), goBack: jest.fn() }} />
          </AuthContext.Provider>
        </ThemeProvider>
      );
    });
    expect(delegatedTree.root.findByProps({ testID: "st-employee-search-input" })).toBeTruthy();
    expect(delegatedTree.root.findByProps({ testID: "st-builder-buruh-card" })).toBeTruthy();
    act(() => delegatedTree.unmount());
  });
});
