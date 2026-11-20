/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import renderer, { act } from "react-test-renderer";
import { Alert } from "react-native";
import { EmployeeDetailModal } from "../EmployeeDetailModal";
import { ThemeProvider } from "@/theme/ThemeContext";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/features/auth/AuthProvider";

jest.setTimeout(30000);

jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    NavigationContext: React.createContext(null),
  };
});

jest.mock("@/lib/api/client", () => ({
  apiClient: {
    defaults: { baseURL: "https://example.test/api" },
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock("@/features/auth/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/features/kepegawaian/EmployeeAccessModal", () => ({
  EmployeeAccessModal: () => null,
}));

jest.mock("@/components/ui/GlassCard", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { GlassCard: ({ children, ...rest }: any) => React.createElement(View, rest, children) };
});

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

const SAMPLE_PNS = {
  id: 201,
  name: "Dr. Rina Kusuma",
  nip: "invalid-nip",
  category: "PNS" as const,
  position: "Analis Kepegawaian",
  workUnit: "SKW III Balikpapan",
  resorUnit: "Resor Balikpapan",
};

describe("EmployeeDetailModal web-parity mobile redesign", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 1, role: "user", username: "199999999999999999", access_modules: ["kepegawaian"] },
    });
    (apiClient.get as jest.Mock).mockImplementation((url: string) => {
      if (url === "/kepegawaian/employees/201") {
        return Promise.resolve({
          data: {
            data: {
              id: 201,
              nama_lengkap: "Dr. Rina Kusuma",
              nip: "invalid-nip",
              jenis_pegawai: "PNS",
              is_active: true,
              jabatan: "Analis Kepegawaian",
              location: { name: "Resor Balikpapan", parent: { name: "SKW III Balikpapan" } },
              pangkat_golongan: "Penata (III/c)",
              email: "rina@example.test",
            },
          },
        });
      }
      if (url.includes("/assignment-letters")) {
        return Promise.resolve({
          data: {
            data: [
              {
                id: 1,
                nomor_surat: "ST.99/TEST/2026",
                status: "approved",
                maksud_tujuan: "Monitoring satwa liar resmi",
                tanggal_mulai: "2026-08-01",
                tanggal_selesai: "2026-08-03",
                tempat_tujuan: "Kutai Timur",
              },
            ],
            meta: { total: 1 },
          },
        });
      }
      if (url.includes("/leaves")) {
        return Promise.resolve({
          data: {
            data: { total_hak_cuti: 14, cuti_terpakai_n0: 3, sisa_cuti_tersedia: 11 },
            requests: [
              {
                id: 55,
                jenis_cuti: "Cuti Tahunan",
                status: "APPROVED",
                tanggal_mulai: "2026-06-10",
                tanggal_selesai: "2026-06-12",
                jumlah_hari: 3,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { data: [] } });
    });
  });

  it("renders KepegawaianShell with Biodata default, no fake ST/leave data, and blocks admin actions for regular user viewing peer", async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <EmployeeDetailModal visible onClose={jest.fn()} employee={SAMPLE_PNS} />
        </ThemeProvider>
      );
    });

    const header = tree.root.findByProps({ testID: "kepegawaian-header" });
    expect(JSON.stringify(header.props.style)).toContain("#1e40af");

    const text = flattenText(tree.toJSON());
    expect(text).toContain("Detail Pegawai");
    expect(text).toContain("Dr. Rina Kusuma");
    expect(text).toContain("SKW III Balikpapan");
    expect(text).toContain("Resor Balikpapan");
    expect(text).not.toContain("ST.12/K.18");
    expect(text).not.toContain("2 Tahun 0 Bulan");
    expect(text).not.toContain("12 Hari");

    // Non-admin viewing peer: no admin buttons and no unauthorized assignment/leave calls
    expect(tree.root.findAllByProps({ testID: "detail-edit-btn" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "detail-access-btn" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "detail-reset-pw-btn" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "detail-tab-penugasan" })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: "detail-tab-cuti" })).toHaveLength(0);
    expect(apiClient.get).toHaveBeenCalledTimes(1);

    act(() => tree.unmount());
  });

  it("loads live ST & leave tabs for super_admin, shows temporary password cleanly, and reports real edit error", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 9, role: "super_admin", username: "superadmin", access_modules: ["kepegawaian"] },
    });
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: { message: "Password berhasil direset.", temporary_password: "TempPass#2026" },
    });
    (apiClient.put as jest.Mock).mockRejectedValueOnce({
      response: { data: { message: "NIP sudah terdaftar pada pegawai lain." } },
    });
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <EmployeeDetailModal visible onClose={jest.fn()} employee={SAMPLE_PNS} />
        </ThemeProvider>
      );
    });

    expect(tree.root.findByProps({ testID: "detail-edit-btn" })).toBeTruthy();
    expect(tree.root.findByProps({ testID: "detail-access-btn" })).toBeTruthy();

    // Switch to Penugasan tab -> sees live assignment card
    act(() => {
      tree.root.findByProps({ testID: "detail-tab-penugasan" }).props.onPress();
    });
    expect(flattenText(tree.toJSON())).toContain("ST.99/TEST/2026");
    expect(flattenText(tree.toJSON())).toContain("Monitoring satwa liar resmi");

    // Switch to Cuti tab -> sees live quota & leave request
    act(() => {
      tree.root.findByProps({ testID: "detail-tab-cuti" }).props.onPress();
    });
    const cutiText = flattenText(tree.toJSON());
    expect(cutiText).toContain("14 Hari");
    expect(cutiText).toContain("11 Hari");

    // Trigger Reset Password -> displays real temporary_password
    act(() => {
      tree.root.findByProps({ testID: "detail-reset-pw-btn" }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: "Ya, Reset Password" }).props.onPress();
    });
    expect(alertSpy).toHaveBeenCalledWith(
      "Kata Sandi Direset",
      expect.stringContaining("TempPass#2026")
    );

    // Edit save error must alert server error, NOT fake success
    act(() => {
      tree.root.findByProps({ testID: "detail-edit-btn" }).props.onPress();
    });
    await act(async () => {
      await tree.root.findByProps({ testID: "detail-save-edit-btn" }).props.onPress();
    });
    expect(alertSpy).toHaveBeenCalledWith(
      "Gagal Menyimpan",
      "NIP sudah terdaftar pada pegawai lain."
    );

    alertSpy.mockRestore();
    act(() => tree.unmount());
  });

  it("omits Cuti tab and uses Username prefix for MMP employee", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 9, role: "super_admin", username: "superadmin" },
    });
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: {
        data: {
          id: 301,
          nama_lengkap: "Budi MMP",
          nip: "MMP-007",
          jenis_pegawai: "MMP",
          is_active: true,
        },
      },
    });

    let tree: any;
    await act(async () => {
      tree = renderer.create(
        <ThemeProvider>
          <EmployeeDetailModal
            visible
            onClose={jest.fn()}
            employee={{ id: 301, name: "Budi MMP", nip: "MMP-007", category: "MMP" }}
          />
        </ThemeProvider>
      );
    });

    const text = flattenText(tree.toJSON());
    expect(text).toContain("Username: MMP-007");
    expect(tree.root.findAllByProps({ testID: "detail-tab-cuti" })).toHaveLength(0);
    expect(apiClient.get).not.toHaveBeenCalledWith(expect.stringContaining("/leaves"));

    act(() => tree.unmount());
  });
});
