import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { DocumentHtmlView } from "@/components/DocumentHtmlView";
import { escapeDocumentData } from "@/lib/files/documentHtml";
import { Ionicons } from "@expo/vector-icons";
import { printDocument } from "@/lib/files/documentHtml";
import { HEADER_NEW_BASE64 } from "@/assets/headerNewBase64";

export interface LeaveRequestPrintData {
  id?: number | string;
  surat_keluar_id?: number | null;
  nomor_pengajuan?: string | null;
  surat_keluar?: {
    id?: number;
    no_surat?: string | null;
    document_payload?: any;
  } | null;
  tanggal_pengajuan?: string;
  jenis_cuti: string;
  hitung_hari?: "hari_kerja" | "hari_kalender";
  alasan_cuti: string;
  jumlah_hari: number;
  tanggal_mulai: string;
  tanggal_selesai: string;
  alamat_menjalankan_cuti: string;
  telepon?: string;
  masa_kerja?: string;
  status?: string;
  sisa_n2?: number;
  sisa_n1?: number;
  sisa_n0?: number;
  status_pertimbangan_atasan?: string;
  status_pertimbangan_pejabat?: string;
  catatan_atasan?: string;
  kasubbag_nama?: string;
  kasubbag_nip?: string;
  kepala_balai_nama?: string;
  kepala_balai_nip?: string;
  scan_surat_path?: string | null;
  scan_surat_nama?: string | null;
  scan_formulir_path?: string | null;
  scan_formulir_nama?: string | null;
  scan_surat_izin_path?: string | null;
  scan_surat_izin_nama?: string | null;
  employee?: {
    id?: number | string;
    nama_lengkap?: string;
    nip?: string;
    jabatan?: string;
    satuan_kerja?: string;
    resor?: string | null;
    pangkat_golongan?: string;
    masa_kerja?: string | null;
    is_pppk?: boolean;
    nip_label?: string;
  };
}

interface FormulirCutiPrintModalProps {
  visible: boolean;
  data: LeaveRequestPrintData | null;
  mode?: "formulir" | "surat_izin";
  onRegenerate?: (item: LeaveRequestPrintData) => void;
  onClose: () => void;
}

function formatDateIndo(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const months = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  const isoMatch = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (monthIdx >= 0 && monthIdx < 12) return `${day} ${months[monthIdx]} ${year}`;
  }
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return dateStr;
  }
}

function strMatch(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return a.toLowerCase().includes(b.toLowerCase());
}

export function calculateMasaKerja(nip?: string | null, namaLengkap?: string | null): string {
  if (!nip) return "0 Tahun 0 Bulan";
  const cleanNip = nip.replace(/\D/g, "");
  if (cleanNip.length < 12) return "0 Tahun 0 Bulan";

  const yearAdmitted = parseInt(cleanNip.substring(8, 12), 10);
  if (isNaN(yearAdmitted) || yearAdmitted < 1950 || yearAdmitted > 2099) {
    return "0 Tahun 0 Bulan";
  }

  const now = new Date();
  const currentYear = now.getFullYear();
  let totalMonths = Math.max(0, (currentYear - yearAdmitted) * 12);

  const nama = (namaLengkap || "").toLowerCase();
  if (nama.includes("a.md") || nama.includes("amd")) {
    totalMonths += 36;
  }

  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  return `${years} Tahun ${months} Bulan`;
}

function getKotaAtasanFromSatuanKerja(satuanKerja?: string, resor?: string | null) {
  const combined = `${resor || ""} ${satuanKerja || ""}`.toLowerCase();
  let kota = "Samarinda";
  let atasanTitle = "Kasubbag Tata Usaha";
  let atasanNama = "DHENY MARDIONO, S.Hut., M.Sc.";
  let atasanNip = "19750314 199903 1 004";

  if (
    /resor[_\s-]*0?(10|11|12|13|14)\b/.test(combined) ||
    /\b(wilayah|wil|skw)[\s_-]*(iii|3)\b/.test(combined) ||
    combined.includes("balikpapan")
  ) {
    kota = "Balikpapan";
    atasanTitle = "Kepala Seksi KSDA Wilayah III Balikpapan";
    atasanNama = "BAMBANG HARI TRIMARSITO, S.Si., M.P.";
    atasanNip = "19740626 200112 1 004";
  } else if (
    /resor[_\s-]*0?[5-9]\b/.test(combined) ||
    /\b(wilayah|wil|skw)[\s_-]*(ii|2)\b/.test(combined) ||
    combined.includes("tenggarong")
  ) {
    kota = "Tenggarong";
    atasanTitle = "Kepala Seksi KSDA Wilayah II Tenggarong";
    atasanNama = "SURIAWATI HALIM, S.Hut., M.P.";
    atasanNip = "19751127 200003 2 001";
  } else if (
    /resor[_\s-]*0?[1-4]\b/.test(combined) ||
    /\b(wilayah|wil|skw)[\s_-]*(i|1)\b/.test(combined) ||
    combined.includes("berau")
  ) {
    kota = "Tanjung Redeb";
    atasanTitle = "Kepala Seksi KSDA Wilayah I Berau";
    atasanNama = "YULIAN SADONO, S.Hut., M.T.";
    atasanNip = "19800707 200604 1 003";
  }

  return { kota, atasanTitle, atasanNama, atasanNip };
}

function isPppkEmp(emp?: LeaveRequestPrintData["employee"] | string | null): boolean {
  if (!emp) return false;
  if (typeof emp === "string") {
    const clean = emp.replace(/\s+/g, "");
    return clean.length >= 14 && clean.slice(12, 14) === "21";
  }
  if (typeof emp.is_pppk === "boolean") return emp.is_pppk;
  if (typeof emp.nip_label === "string" && emp.nip_label.toUpperCase().includes("PPPK")) return true;
  const clean = (emp.nip || "").replace(/\s+/g, "");
  return clean.length >= 14 && clean.slice(12, 14) === "21";
}

function formatNipLabel(emp?: LeaveRequestPrintData["employee"] | string | null, withDot = false): string {
  const label = isPppkEmp(emp) ? "NIPPPK" : "NIP";
  return withDot ? `${label}.` : label;
}

function buildResponsiveA4ZoomCss(scale?: number): string {
  return `
    @media screen and (max-width: 820px) { .page-card { zoom: 0.92; } }
    @media screen and (max-width: 740px) { .page-card { zoom: 0.82; } }
    @media screen and (max-width: 640px) { .page-card { zoom: 0.72; } }
    @media screen and (max-width: 560px) { .page-card { zoom: 0.62; } }
    @media screen and (max-width: 480px) { .page-card { zoom: 0.53; } }
    @media screen and (max-width: 430px) { .page-card { zoom: 0.48; } }
    @media screen and (max-width: 390px) { .page-card { zoom: 0.44; } }
    @media screen and (max-width: 350px) { .page-card { zoom: 0.39; } }
    ${scale && scale < 1 ? `@media screen { .page-card { zoom: ${scale}; } }` : ""}
  `;
}

function buildFormulirCutiHtml(data: LeaveRequestPrintData, scale?: number): string {
  data = escapeDocumentData(data);
  const emp: NonNullable<LeaveRequestPrintData["employee"]> = data.employee || {
    nama_lengkap: "( .................................................... )",
    nip: "-",
    jabatan: "-",
    satuan_kerja: "Balai KSDA Kalimantan Timur",
  };

  const { kota: kotaTujuan, atasanTitle, atasanNama, atasanNip } = getKotaAtasanFromSatuanKerja(emp.satuan_kerja, emp.resor);

  const isDefaultDheny = !data.kasubbag_nama || data.kasubbag_nama.includes("DHENY");
  const finalAtasanNama = (isDefaultDheny && atasanNama !== "DHENY MARDIONO, S.Hut., M.Sc.") ? atasanNama : (data.kasubbag_nama || atasanNama);
  const finalAtasanNip = (isDefaultDheny && atasanNip !== "19750314 199903 1 004") ? atasanNip : (data.kasubbag_nip || atasanNip);

  const isTahunan = strMatch(data.jenis_cuti, "tahunan");
  const isBesar = strMatch(data.jenis_cuti, "besar");
  const isSakit = strMatch(data.jenis_cuti, "sakit");
  const isMelahirkan = strMatch(data.jenis_cuti, "melahirkan");
  const isPenting = strMatch(data.jenis_cuti, "penting");
  const isLuarTanggungan = strMatch(data.jenis_cuti, "luar");

  const yearMatch = String(data.tanggal_mulai || "").match(/^(\d{4})/);
  const currentYear = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

  const kepalaNama = data.kepala_balai_nama || "M. ARI WIBOWANTO, S.Hut.,M.Sc.";
  const kepalaNip = data.kepala_balai_nip || "19740514 199903 1 001";

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.5, maximum-scale=3.0, user-scalable=yes">
      <style>
        * { box-sizing: border-box; }
        html, body {
          margin: 0;
          padding: 0;
          background-color: #0f172a;
          width: 100%;
          min-height: 100%;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          font-family: Calibri, 'Segoe UI', Arial, sans-serif;
        }
        .page-wrapper {
          padding: 12px;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          width: 100%;
        }
        .page-card {
          width: 794px;
          min-height: 1122px;
          background: #ffffff;
          padding: 28px 36px;
          border-radius: 4px;
          box-shadow: 0 10px 25px rgba(0,0,0,0.5);
          color: #000000;
          font-size: 10.5px;
          line-height: 1.35;
          position: relative;
        }
        .header-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; font-size: 10.5px; line-height: 1.25; }
        .header-top-left { text-align: left; }
        .doc-title { text-align: center; margin-bottom: 12px; }
        .doc-title h1 { font-size: 12px; font-weight: bold; margin: 0; text-transform: uppercase; letter-spacing: 0.4px; }

        table { width: 100%; border-collapse: collapse; margin-bottom: 0; font-size: 10.5px; }
        table.join-top { margin-top: -1px; }
        table, th, td { border: 1px solid #000000; }
        th.sec-hd { background-color: #f3f4f6; text-align: left; padding: 3px 10px; font-weight: bold; text-transform: uppercase; font-size: 10.5px; }
        td { padding: 3px 10px; vertical-align: middle; }
        td.label { font-weight: 600; width: 96px; }

        .check-box { text-align: center; font-weight: bold; font-size: 12px; width: 44px; height: 22px; padding: 2px 4px; }
        .sig-box { text-align: center; width: 280px; height: 80px; display: flex; flex-direction: column; justify-content: space-between; }
        .sig-spacer { height: 24px; }
        .sig-title { font-size: 10px; font-weight: 600; margin: 0; }
        .sig-name { font-weight: bold; font-size: 10.5px; text-transform: uppercase; margin: 0; }
        .sig-nip { font-size: 10px; margin: 0; }
        .catatan-atasan-wrap { text-align: left; font-size: 10px; max-width: 50%; }
        .footer-note { padding: 8px 10px; color: #1f2937; font-size: 9.5px; line-height: 1.35; }
        .footer-note p { margin: 1px 0; }

        ${buildResponsiveA4ZoomCss(scale)}

        @media print {
          @page { size: A4 portrait; margin: 7mm 12mm 7mm 12mm; }
          html, body { height: 100% !important; margin: 0 !important; padding: 0 !important; background: #ffffff !important; display: block !important; }
          .page-wrapper { padding: 0 !important; display: block !important; }
          .page-card { zoom: 1 !important; width: 100% !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; border-radius: 0 !important; box-shadow: none !important; page-break-inside: avoid !important; break-inside: avoid !important; }
        }
      </style>
    </head>
    <body>
      <div class="page-wrapper">
        <div class="page-card">
          <!-- Header Surat Top Left -->
          <div class="header-top">
            <div class="header-top-left">
              <div>${kotaTujuan}, ${formatDateIndo(data.tanggal_pengajuan)}</div>
              <div>Kepada</div>
              <div style="font-weight: bold;">Kepala Balai KSDA Kaltim</div>
              <div>di -</div>
              <div style="padding-left: 16px;">Samarinda</div>
            </div>
            <div></div>
          </div>

          <!-- Judul Formulir -->
          <div class="doc-title">
            <h1>FORMULIR PERMINTAAN DAN PEMBERIAN CUTI</h1>
          </div>

          <!-- I. DATA PEGAWAI -->
          <table>
            <thead>
              <tr>
                <th colSpan="4" class="sec-hd">I. DATA PEGAWAI</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="label">Nama</td>
                <td style="width: 42%; text-transform: uppercase;">${emp.nama_lengkap}</td>
                <td class="label" style="width: 72px;">${formatNipLabel(emp)}</td>
                <td>${emp.nip || "-"}</td>
              </tr>
              <tr>
                <td class="label">Jabatan</td>
                <td style="text-transform: uppercase;">${emp.jabatan || "-"}</td>
                <td class="label">Masa Kerja</td>
                <td>${data.masa_kerja || emp.masa_kerja || calculateMasaKerja(emp.nip, emp.nama_lengkap)}</td>
              </tr>
              <tr>
                <td class="label">Unit Kerja</td>
                <td colSpan="3" style="text-transform: uppercase;">${emp.satuan_kerja || "Balai KSDA Kalimantan Timur"}</td>
              </tr>
            </tbody>
          </table>

          <!-- II. JENIS CUTI YANG DIAMBIL -->
          <table class="join-top">
            <thead>
              <tr>
                <th colSpan="4" class="sec-hd">II. JENIS CUTI YANG DIAMBIL**</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="width: 40%;">1. Cuti Tahunan</td>
                <td class="check-box">${isTahunan ? "✓" : ""}</td>
                <td style="width: 40%;">2. Cuti Besar</td>
                <td class="check-box">${isBesar ? "✓" : ""}</td>
              </tr>
              <tr>
                <td>3. Cuti Sakit</td>
                <td class="check-box">${isSakit ? "✓" : ""}</td>
                <td>4. Cuti Melahirkan</td>
                <td class="check-box">${isMelahirkan ? "✓" : ""}</td>
              </tr>
              <tr>
                <td>5. Cuti Karena Alasan Penting</td>
                <td class="check-box">${isPenting ? "✓" : ""}</td>
                <td>6. Cuti di Luar Tanggungan Negara</td>
                <td class="check-box">${isLuarTanggungan ? "✓" : ""}</td>
              </tr>
            </tbody>
          </table>

          <!-- III. ALASAN CUTI -->
          <table class="join-top">
            <thead>
              <tr>
                <th class="sec-hd">III. ALASAN CUTI</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="padding: 8px; min-height: 38px; line-height: 1.25;">${data.alasan_cuti || "-"}</td>
              </tr>
            </tbody>
          </table>

          <!-- IV. LAMANYA CUTI -->
          <table class="join-top iv-table">
            <thead>
              <tr>
                <th colSpan="6" class="sec-hd">IV. LAMANYA CUTI</th>
              </tr>
            </thead>
            <tbody>
              <tr style="text-align: center;">
                <td style="padding: 4px 6px; font-weight: 600; width: 76px;">SELAMA</td>
                <td style="padding: 4px 6px; font-weight: bold; width: 76px;">${data.jumlah_hari} HARI</td>
                <td style="padding: 4px 6px; font-weight: 600; width: 108px;">MULAI TANGGAL</td>
                <td style="padding: 4px 6px; font-weight: bold;">${formatDateIndo(data.tanggal_mulai)}</td>
                <td style="padding: 4px 6px; font-weight: 600; width: 44px;">S.D</td>
                <td style="padding: 4px 6px; font-weight: bold;">${formatDateIndo(data.tanggal_selesai)}</td>
              </tr>
            </tbody>
          </table>

          <!-- V. CATATAN CUTI (FLAT 5-COLUMN TABLE MATCHING WEB) -->
          <table class="join-top">
            <thead>
              <tr>
                <th colSpan="5" class="sec-hd">V. CATATAN CUTI ***</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan="3" style="font-weight: 600; width: 50%;">1. CUTI TAHUNAN</td>
                <td>2. Cuti Besar</td>
                <td class="check-box">${isBesar ? "✓" : ""}</td>
              </tr>
              <tr class="v-row-sub" style="font-size: 9px;">
                <td class="sub-hd-cell" style="width: 58px; text-align: center; font-weight: 600; background-color: #f9fafb;">TAHUN</td>
                <td class="sub-hd-cell" style="width: 48px; text-align: center; font-weight: 600; background-color: #f9fafb;">SISA</td>
                <td class="sub-hd-cell" style="text-align: left; font-weight: 600; background-color: #f9fafb;">KETERANGAN</td>
                <td style="font-size: 9.5px;">3. Cuti Sakit</td>
                <td class="check-box">${isSakit ? "✓" : ""}</td>
              </tr>
              <tr class="v-row-sub" style="font-size: 9px;">
                <td style="text-align: center;">N - 2</td>
                <td style="text-align: center; font-weight: bold;">${data.sisa_n2 ?? "-"}</td>
                <td style="text-align: left;">Tahun ${currentYear - 2}</td>
                <td style="font-size: 9.5px;">4. Cuti Melahirkan</td>
                <td class="check-box">${isMelahirkan ? "✓" : ""}</td>
              </tr>
              <tr class="v-row-sub" style="font-size: 9px;">
                <td style="text-align: center;">N - 1</td>
                <td style="text-align: center; font-weight: bold;">${data.sisa_n1 ?? "-"}</td>
                <td style="text-align: left;">Tahun ${currentYear - 1}</td>
                <td style="font-size: 9.5px;">5. Cuti Karena Alasan Penting</td>
                <td class="check-box">${isPenting ? "✓" : ""}</td>
              </tr>
              <tr class="v-row-sub" style="font-size: 9px;">
                <td style="text-align: center;">N</td>
                <td style="text-align: center; font-weight: bold; font-size: 9.5px;">${data.sisa_n0 ?? "-"}</td>
                <td style="text-align: left;">Tahun ${currentYear}</td>
                <td style="font-size: 9.5px;">6. Cuti di Luar Tanggungan Negara</td>
                <td class="check-box">${isLuarTanggungan ? "✓" : ""}</td>
              </tr>
            </tbody>
          </table>

          <!-- VI. ALAMAT SELAMA MENJALANKAN CUTI -->
          <table class="join-top">
            <thead>
              <tr>
                <th colSpan="2" class="sec-hd">VI. ALAMAT SELAMA MENJALANKAN CUTI</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="vertical-align: top; padding: 0;">
                  <div style="padding: 8px; min-height: 40px; line-height: 1.25;">${data.alamat_menjalankan_cuti || "-"}</div>
                  <div style="padding: 4px 8px; border-top: 1px solid #000000;">
                    <span style="font-weight: 600;">TELPON: </span>
                    <span>${data.telepon || "-"}</span>
                  </div>
                </td>
                <td class="sig-td" style="width: 280px; padding: 8px; text-align: center; vertical-align: bottom;">
                  <div class="sig-box" style="width: auto;">
                    <p style="font-size: 9px; margin: 0;">Hormat Saya,</p>
                    <div class="sig-spacer"></div>
                    <div>
                      <p class="sig-name">${emp.nama_lengkap}</p>
                      <p class="sig-nip">${formatNipLabel(emp, true)} ${emp.nip || "-"}</p>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- VII. PERTIMBANGAN ATASAN LANGSUNG** -->
          <table class="join-top">
            <thead>
              <tr>
                <th colSpan="4" class="sec-hd">VII. PERTIMBANGAN ATASAN LANGSUNG**</th>
              </tr>
              <tr style="text-align: center; font-size: 9px; font-weight: 600;">
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">DISETUJUI</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">PERUBAHAN****</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">DITANGGUHKAN****</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">TIDAK DISETUJUI****</th>
              </tr>
            </thead>
            <tbody>
              <tr style="text-align: center; height: 28px;">
                <td></td><td></td><td></td><td></td>
              </tr>
              <tr>
                <td colSpan="4" style="padding: 8px;">
                  <div style="display: flex; justify-content: space-between; align-items: flex-end;">
                    <div class="catatan-atasan-wrap">
                      ${data.catatan_atasan ? `<p style="margin: 0; font-style: italic; color: #374151;">Catatan: ${data.catatan_atasan}</p>` : ""}
                    </div>
                    <div class="sig-box">
                      <p class="sig-title">${atasanTitle},</p>
                      <div class="sig-spacer"></div>
                      <div>
                        <p class="sig-name">${finalAtasanNama}</p>
                        <p class="sig-nip">${formatNipLabel(finalAtasanNip, true)} ${finalAtasanNip}</p>
                      </div>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- VIII. PERTIMBANGAN PEJABAT YANG BERWENANG MEMBERIKAN CUTI** -->
          <table class="join-top">
            <thead>
              <tr>
                <th colSpan="4" class="sec-hd">VIII. PERTIMBANGAN PEJABAT YANG BERWENANG MEMBERIKAN CUTI**</th>
              </tr>
              <tr style="text-align: center; font-size: 9px; font-weight: 600;">
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">DISETUJUI</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">PERUBAHAN****</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">DITANGGUHKAN****</th>
                <th style="width: 25%; text-align: center; padding: 2px 4px; font-weight: 600;">TIDAK DISETUJUI****</th>
              </tr>
            </thead>
            <tbody>
              <tr style="text-align: center; height: 28px;">
                <td></td><td></td><td></td><td></td>
              </tr>
              <tr>
                <td colSpan="4" style="padding: 8px;">
                  <div style="display: flex; justify-content: flex-end;">
                    <div class="sig-box">
                      <p class="sig-title">Kepala Balai,</p>
                      <div class="sig-spacer"></div>
                      <div>
                        <p class="sig-name">${kepalaNama}</p>
                        <p class="sig-nip">${formatNipLabel(kepalaNip, true)} ${kepalaNip}</p>
                      </div>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- Catatan Kaki -->
          <table class="join-top">
            <tbody>
              <tr>
                <td class="footer-note">
                  <p style="font-weight: bold;">Catatan :</p>
                  <p>* Coret yang tidak perlu</p>
                  <p>** Pilih salah satu dengan memberi tanda centang ( ✓ )</p>
                  <p>*** Diisi oleh pejabat yang menangani bidang kepegawaian sebelum PNS mengajukan cuti</p>
                  <p>**** Diberi tanda centang dan alasannya</p>
                  <p>N = Cuti tahun berjalan</p>
                  <p>N-1 = Sisa Cuti 1 Tahun Sebelumnya</p>
                  <p>N-2 = Sisa Cuti Tahunan Sebelumnya</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </body>
    </html>
  `;
}

function terbilangId(angka: number): string {
  const n = Math.max(0, Math.floor(angka));
  const bilang = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
  if (n === 0) return "nol";
  if (n < 12) return bilang[n];
  if (n < 20) return `${terbilangId(n - 10)} belas`;
  if (n < 100) return `${terbilangId(Math.floor(n / 10))} puluh${n % 10 ? ` ${terbilangId(n % 10)}` : ""}`;
  if (n < 200) return `seratus${n - 100 ? ` ${terbilangId(n - 100)}` : ""}`;
  if (n < 1000) return `${terbilangId(Math.floor(n / 100))} ratus${n % 100 ? ` ${terbilangId(n % 100)}` : ""}`;
  return String(n);
}

function buildSuratIzinCutiHtml(rawData: LeaveRequestPrintData, scale?: number): string {
  const data = escapeDocumentData(rawData);
  const payload = data.surat_keluar?.document_payload;
  const emp = data.employee || {};
  const nomorSurat = data.nomor_pengajuan || data.surat_keluar?.no_surat || payload?.nomor || "SI..../K.18/TU/PEG.11.01/B/...";
  const jenisCutiRaw = payload?.jenisCuti || data.jenis_cuti || "Cuti Tahunan";
  const jenisCutiClean = jenisCutiRaw.replace(/^Cuti\s+/i, "");
  const isTahunan = jenisCutiClean.toLowerCase().includes("tahunan");
  const isBersama = jenisCutiClean.toLowerCase().includes("bersama");
  const hitungHari = payload?.hitungHari || data.hitung_hari;
  const isHariKerja = hitungHari === "hari_kerja" ? true : hitungHari === "hari_kalender" ? false : isTahunan || isBersama;
  const tipeHari = isHariKerja ? "hari kerja" : "hari kalender";

  let tahunCutiText = payload?.tahunCutiText ? String(payload.tahunCutiText).trim() : "";
  if (!tahunCutiText && isTahunan) {
    const yearMatch = String(data.tanggal_mulai || payload?.tanggalMulai || data.tanggal_pengajuan || "").match(/(?:19|20)\d{2}/);
    const curYear = yearMatch ? Number(yearMatch[0]) : new Date().getFullYear();
    const years: string[] = [];
    if ((data.sisa_n2 || 0) > 0) years.push(`tahun ${curYear - 2}`);
    if ((data.sisa_n1 || 0) > 0) years.push(`tahun ${curYear - 1}`);
    years.push(`tahun ${curYear}`);
    tahunCutiText = years.length === 1
      ? `untuk ${years[0]}`
      : years.length === 2
      ? `untuk ${years[0]} dan ${years[1]}`
      : `untuk ${years.slice(0, -1).join(", ")} dan ${years[years.length - 1]}`;
  }

  const jumlahHari = Number(payload?.jumlahHari ?? data.jumlah_hari ?? 0);
  const terbilangHari = payload?.terbilangHari || terbilangId(jumlahHari);
  const normStart = formatDateIndo(payload?.tanggalMulai || data.tanggal_mulai);
  const normEnd = formatDateIndo(payload?.tanggalSelesai || data.tanggal_selesai);
  const isSingleDay = jumlahHari === 1 || !normEnd || normEnd === "-" || normEnd === normStart;

  const pegawaiNama = payload?.pegawai?.nama || emp.nama_lengkap || "-";
  const pegawaiNip = payload?.pegawai?.nip || emp.nip || "-";
  const pegawaiPangkat = payload?.pegawai?.pangkatGol || emp.pangkat_golongan || "-";
  const pegawaiJabatan = payload?.pegawai?.jabatan || emp.jabatan || "-";
  const pegawaiSatker = payload?.pegawai?.satuanKerja || "Balai Konservasi Sumber Daya Alam Kalimantan Timur";
  const pegawaiIsPppk = isPppkEmp(emp) || isPppkEmp(pegawaiNip);

  const kotaTanggalRaw = payload?.kotaTanggal || `Samarinda, ${formatDateIndo(data.tanggal_pengajuan || data.tanggal_mulai)}`;
  const kotaTanggal = kotaTanggalRaw.startsWith("Samarinda") ? kotaTanggalRaw : `Samarinda, ${kotaTanggalRaw}`;
  const jabatanTtd = payload?.jabatanPenandatangan || "Kepala Balai,";
  const namaTtd = payload?.namaPenandatangan || data.kepala_balai_nama || "M. ARI WIBAWANTO, S.Hut., M.Sc.";
  const nipTtd = payload?.nipPenandatangan || data.kepala_balai_nip || "19740514 199903 1 001";

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.5, maximum-scale=3.0, user-scalable=yes">
      <style>
        * { box-sizing: border-box; }
        html, body {
          margin: 0; padding: 0; background-color: #0f172a;
          width: 100%; min-height: 100%; display: flex; justify-content: center; align-items: flex-start;
          font-family: Arial, Helvetica, sans-serif;
        }
        .page-wrapper { padding: 12px; display: flex; justify-content: center; align-items: flex-start; width: 100%; }
        .page-card {
          width: 794px; min-height: 1122px; background: #ffffff;
          padding: 45px 58px 65px 75px; border-radius: 4px; box-shadow: 0 10px 25px rgba(0,0,0,0.5);
          color: #000000; font-size: 11pt; line-height: 1.5; position: relative;
        }
        .kop { width: 100%; text-align: center; margin-bottom: 14px; }
        .kop img { width: 188mm; max-width: 100%; height: auto; display: block; margin: 0 auto; }
        .doc-header { text-align: center; margin: 16px 0 22px; }
        .doc-title { font-size: 12pt; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; margin: 0; }
        .doc-number { font-size: 11pt; margin: 4px 0 0; white-space: pre-wrap; }
        .body-p { margin: 0 0 14px; text-align: justify; }
        table.info { width: calc(100% - 24px); margin: 0 0 14px 24px; border-collapse: collapse; }
        table.info td { padding: 3px 0; vertical-align: top; font-size: 11pt; line-height: 1.45; }
        td.lbl { width: 175px; white-space: nowrap; }
        td.col { width: 18px; text-align: center; }
        table.sub { width: calc(100% - 24px); margin: 6px 0 14px 24px; border-collapse: collapse; }
        table.sub td { padding: 3px 0; vertical-align: top; font-size: 11pt; line-height: 1.45; text-align: justify; }
        td.bul { width: 22px; }
        .ttd-wrap { width: 280px; margin: 24px 0 0 auto; text-align: left; }
        .ttd-wrap p { margin: 0; line-height: 1.3; }
        .ttd-space { height: 92px; display: flex; align-items: center; padding-left: 36px; color: #94a3b8; font-size: 9pt; }
        .bsre-note { margin-top: 36px; padding-top: 8px; border-top: 1px solid #cbd5e1; font-size: 8pt; color: #64748b; font-style: italic; text-align: center; line-height: 1.35; }

        ${buildResponsiveA4ZoomCss(scale)}

        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { background: #ffffff !important; margin: 0 !important; padding: 0 !important; display: block !important; }
          .page-wrapper { padding: 0 !important; display: block !important; }
          .page-card { zoom: 1 !important; width: 210mm; min-height: 297mm; padding: 12mm 15.5mm 18mm 20mm; border-radius: 0 !important; box-shadow: none !important; }
        }
      </style>
    </head>
    <body>
      <div class="page-wrapper">
        <div class="page-card">
          <div class="kop"><img src="${HEADER_NEW_BASE64}" alt="Kop Surat" /></div>
          <div class="doc-header">
            <h2 class="doc-title">SURAT IZIN CUTI ${jenisCutiClean.toUpperCase()}</h2>
            <p class="doc-number">Nomor : ${nomorSurat}</p>
          </div>
          <p class="body-p">1. Diberikan Cuti ${jenisCutiClean}${isTahunan && tahunCutiText ? ` ${tahunCutiText}` : ""} kepada ${pegawaiIsPppk ? "Pegawai Pemerintah dengan Perjanjian Kerja" : "Pegawai Negeri Sipil"} :</p>
          <table class="info">
            <tbody>
              <tr><td class="lbl">Nama</td><td class="col">:</td><td style="font-weight:bold;">${pegawaiNama}</td></tr>
              <tr><td class="lbl">${pegawaiIsPppk ? "NIPPPK" : "NIP"}</td><td class="col">:</td><td>${pegawaiNip}</td></tr>
              <tr><td class="lbl">Pangkat /Gol. Ruang</td><td class="col">:</td><td>${pegawaiPangkat}</td></tr>
              <tr><td class="lbl">Jabatan</td><td class="col">:</td><td>${pegawaiJabatan}</td></tr>
              <tr><td class="lbl">Satuan Kerja</td><td class="col">:</td><td>${pegawaiSatker}</td></tr>
            </tbody>
          </table>
          <p class="body-p">Selama ${jumlahHari} (${terbilangHari}) ${tipeHari} terhitung mulai tanggal ${normStart}${isSingleDay ? "" : ` s.d ${normEnd}`}, dengan ketentuan sebagai berikut :</p>
          <table class="sub">
            <tbody>
              <tr><td class="bul">a.</td><td>Selama menjalankan Cuti ${jenisCutiClean} wajib menyerahkan pekerjaan pada atasan langsungnya atau pejabat lain yang ditunjuk.</td></tr>
              <tr><td class="bul">b.</td><td>Setelah selesai menjalankan Cuti ${jenisCutiClean} wajib melaporkan diri kepada atasan langsungnya dan bekerja kembali sebagaimana biasa.</td></tr>
            </tbody>
          </table>
          <p class="body-p">2. Demikian Surat Izin Cuti ${jenisCutiClean} ini dibuat untuk dapat dipergunakan sebagaimana mestinya.</p>
          <div class="ttd-wrap">
            <p style="margin-bottom: 4px;">${kotaTanggal}</p>
            <p>${jabatanTtd}</p>
            <div class="ttd-space">\${ttd_pengirim}</div>
            <p style="font-weight: bold;">${namaTtd}</p>
            <p>${isPppkEmp(nipTtd) ? "NIPPPK." : "NIP."} ${nipTtd}</p>
          </div>
          <div class="bsre-note">
            <p style="margin:0;">Dokumen ini telah ditandatangani secara elektronik menggunakan sertifikat elektronik</p>
            <p style="margin:0;">yang diterbitkan oleh Balai Besar Sertifikasi Elektronik (BSrE), Badan Siber dan Sandi Negara (BSSN).</p>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
}

export const FormulirCutiPrintModal: React.FC<FormulirCutiPrintModalProps> = ({
  visible,
  data,
  mode = "formulir",
  onRegenerate,
  onClose,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = React.useState(0);
  const [isPrinting, setIsPrinting] = React.useState(false);
  const [printError, setPrintError] = React.useState('');
  const printLock = React.useRef(false);

  if (!data) return null;

  const isSuratIzinMode = mode === "surat_izin";
  const nomorPengajuan = isSuratIzinMode
    ? (data.nomor_pengajuan || data.surat_keluar?.no_surat || "SI..../K.18/TU/PEG.11.01/B/...")
    : (data.nomor_pengajuan || "Belum bernomor");

  const effectiveWidth = containerWidth > 0 ? containerWidth : windowWidth;
  const previewScale =
    effectiveWidth > 0 && effectiveWidth < 818
      ? Number(Math.max(0.32, (effectiveWidth - 24) / 794).toFixed(4))
      : undefined;

  const previewHtmlContent = isSuratIzinMode
    ? buildSuratIzinCutiHtml(data, previewScale)
    : buildFormulirCutiHtml(data, previewScale);
  const printHtmlContent = isSuratIzinMode
    ? buildSuratIzinCutiHtml(data, 1)
    : buildFormulirCutiHtml(data, 1);

  const handlePrint = async () => {
    if (printLock.current) return;
    printLock.current = true; setIsPrinting(true); setPrintError('');
    try {
      await printDocument(printHtmlContent);
    } catch (failure) {
      setPrintError((failure as Error).message || "Formulir cuti belum dapat dicetak.");
    } finally {
      printLock.current = false; setIsPrinting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Sticky Header Bar */}
        <View style={styles.toolbar}>
          <View style={styles.toolbarTitleCol}>
            <Text style={styles.toolbarTag}>
              {isSuratIzinMode ? "SURAT IZIN CUTI RESMI (TTE)" : "FORMULIR CUTI RESMI BKSDA"}
            </Text>
            <Text style={styles.toolbarNomor} numberOfLines={1}>{nomorPengajuan}</Text>
          </View>

          <View style={styles.toolbarActionsRow}>
            {isSuratIzinMode && onRegenerate && (
              <TouchableOpacity
                testID="digital-surat-regenerate-btn"
                style={styles.regenBtn}
                onPress={() => {
                  onClose();
                  onRegenerate(data);
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="refresh-outline" size={15} color="#fde68a" style={{ marginRight: 5 }} />
                <Text style={styles.regenBtnText}>Generate Ulang</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.printBtn}
              onPress={handlePrint}
              disabled={isPrinting}
              activeOpacity={0.8}
            >
              {isPrinting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Ionicons name="share-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                  <Text style={styles.printBtnText}>Cetak / Share (WA)</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
              <Ionicons name="close" size={22} color="#94a3b8" />
            </TouchableOpacity>
          </View>
        </View>

        {/* WebView Form Content */}
        {!!printError && <Text accessibilityRole="alert" style={{ color: "#ffffff", padding: 12 }}>{printError}</Text>}
        <View
          style={styles.webViewContainer}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== containerWidth) setContainerWidth(w);
          }}
        >
          <DocumentHtmlView html={previewHtmlContent} style={styles.webView} />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0f172a",
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 14,
    backgroundColor: "#0f172a",
    borderBottomWidth: 1,
    borderBottomColor: "#1e293b",
    zIndex: 10,
  },
  toolbarTitleCol: {
    flex: 1,
    marginRight: 10,
  },
  toolbarTag: {
    color: "#94a3b8",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  toolbarNomor: {
    color: "#10b981",
    fontSize: 13,
    fontWeight: "800",
    marginTop: 2,
  },
  toolbarActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  regenBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#334155",
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  regenBtnText: {
    color: "#fde68a",
    fontSize: 12,
    fontWeight: "700",
  },
  printBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#2563eb",
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  printBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
  },
  webViewContainer: {
    flex: 1,
    backgroundColor: "#0f172a",
  },
  webView: {
    flex: 1,
    backgroundColor: "#0f172a",
  },
});
