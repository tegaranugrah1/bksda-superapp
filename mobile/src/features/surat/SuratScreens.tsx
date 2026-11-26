import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import {
  SURAT_FONT_FAMILY,
  SuratShell,
  resolveSuratCapabilities,
  useSuratTheme,
} from "./SuratShell";
import { PortalSegmentedControl } from "../dashboard/PortalSegmentedControl";
import { formatDateIndo } from "../dashboard/portalHelpers";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { DocumentHtmlView } from "../../components/DocumentHtmlView";
import { KOP_BKSDA_ALAMAT_BASE64 } from "../../assets/headerNewBase64";
import {
  escapeHtml,
  printDocument,
  protectDocumentHtml,
  sanitizeDocumentFilename,
} from "../../lib/files/documentHtml";
import { assertFileSession, shareFile } from "../../lib/files/share";
import { usePermissions } from "../../lib/permissions";
import { apiClient } from "../../lib/api/client";
import { normalizeError } from "../../lib/api/errors";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import type { SuratMasukRecord } from "./SuratMasukHistoryScreen";

export type FavoriteTemplateId = "surat_dinas" | "nota_dinas" | "memorandum";
export type SuratKeluarStatusFilter = "all" | "terdaftar" | "draft";

export interface SuratKeluarRecord {
  id: number | string;
  no_surat: string;
  kode_klasifikasi?: string | null;
  tanggal_surat?: string | null;
  tujuan_surat?: string | null;
  perihal?: string | null;
  sifat?: string | null;
  lampiran?: string | null;
  template_type?: string | null;
  status?: string | null;
  document_payload?: Record<string, any> | null;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);
const SIFAT_OPTIONS = ["Biasa", "Penting", "Rahasia", "Segera", "Sangat Segera"] as const;
const YTH_PRESETS = [
  "Kepala Seksi KSDA Wilayah I Berau",
  "Kepala Seksi KSDA Wilayah II Tenggarong",
  "Kepala Seksi KSDA Wilayah III Balikpapan",
  "Kepala Subbagian Tata Usaha",
  "Kepala Balai KSDA Kalimantan Timur",
] as const;
const RINCIAN_PRESET_LABELS = [
  "Hari/Tanggal",
  "Waktu",
  "Tempat",
  "Agenda",
  "Pakaian",
  "Narahubung",
] as const;

export const DEFAULT_KEPALA_BALAI = {
  jabatan: "Kepala Balai,",
  nama: "M. ARI WIBAWANTO, S.Hut., M.Sc.",
  nip: "19740514 199903 1 001",
} as const;

const KNOWN_RINCIAN_LABEL_RE =
  /^(?:hari\s*\/\s*tanggal|hari\s*,\s*tanggal|hari|tanggal|waktu|pukul|tempat|lokasi|agenda|acara|kegiatan|pakaian|dress\s*code|narahubung|contact\s*person|link|tautan|meeting\s*id|passcode|catatan|keterangan)$/i;

const SAMPLE_SIMATA_BKN_TEXT = `Menindaklanjuti Nota Dinas Sekretaris Direktorat Jenderal KSDAE Nomor: ND.1148/SKSDAE/KSDMOTL/PEG.05.02/B/06/2026 tanggal 18 Juni 2026 Hal seperti pokok surat di atas, disampaikan hal-hal sebagai berikut :
1. Sesuai Keputusan Kepala BKN Nomor 411 Tahun 2025, Kementerian Kehutanan berkomitmen untuk menggunakan Simata BKN (Sistem Informasi Manajemen Talenta BKN) pada tahun 2026, untuk itu perlu dilakukan percepatan kesediaan data yang diperlukan dalam proses talent pool SIMATA. Adapun parameter dan bobot penilaian manajemen talenta sesuai Keputusan Kepala BKN Nomor 411 Tahun 2025 terdiri dari:
a. Kinerja (sumbu Y), antara lain:
i. Kinerja utama, dengan data pendukung berupa penilaian kinerja (hasil evaluasi SKP dan perilaku kerja);
ii. Kinerja penguat, dengan data pendukung berupa sertifikat penghargaan, keputusan penugasan pegawai dalam tim kerja, dan hasil umpan balik kinerja 360 derajat.
b. Potensial (sumbu X), antara lain:
i. Kompetensi, dengan data pendukung berupa hasil penilaian kompetensi, riwayat pengembangan kompetensi, dan riwayat pengalaman jabatan;
ii. Potensi, dengan data pendukung berupa hasil penilaian potensi;
iii. Kualifikasi, dengan data pendukung berupa tingkat pendidikan formal terakhir dan kesesuaian bidang ilmu;
iv. Integritas dan moralitas, dengan data pendukung berupa riwayat hukuman disiplin.
2. Pemenuhan parameter penilaian kompetensi dan potensi sebagaimana sumbu Y dilakukan melalui kegiatan CACT atau ProASN dan Pemenuhan data umpan balik kinerja 360 derajat telah dilakukan melalui Simpeg Kementerian Kehutanan
3. Data pendukung sebagaimana poin 1 berupa:
a. Penilaian Kinerja diunggah melalui SIMPEG;
b. Penghargaan diunggah melalui MyASN ataupun SIASN BKN;
c. Keputusan/surat tugas terkait penugasan tim kerja diunggah melalui SIMPEG Kementerian Kehutanan untuk selanjutnya dilakukan validasi dan dipadankan pada Simata BKN;
d. Penilaian umpan balik 360 derajat yang telah dilakukan akan dilakukan pemadanan pada Simata BKN secara bertahap;
e. Riwayat pengembangan kompetensi berupa sertifikat pelatihan/sertifikasi/ diklat fungsional diunggah melalui MyASN ataupun SIASN BKN;
f. Riwayat pengalaman jabatan berupa surat tugas sebagai pelaksana harian/pelaksana tugas diunggah melalui Simpeg Kementerian Kehutanan dan dilakukan pemadanan data melalui API dengan SIASN BKN;
g. Riwayat pendidikan formal diunggah melalui SIMPEG.
4. Sehubungan dengan hal tersebut, agar Saudara(i) menyampaikan kepada seluruh ASN diwilayah kerja masing-masing untuk :
a. Mengunggah dan/atau memperbarui data-data sebagaimana Poin 3 di atas, berupa:
1) Riwayat penilaian SKP dan perilaku kerja;
2) Riwayat pemberian penghargaan ASN selama lima (5) tahun terakhir;
3) Riwayat penugasan dalam tim kerja selama kurun waktu dua (2) tahun terakhir;
4) Riwayat pelatihan dan pengembangan kompetensi dibuktikan dengan sertifikat kepesertaan dan/atau sertifikat kompetensi selama tiga (3) tahun terakhir;
5) Riwayat Pelaksana Tugas (Plt.), Pelaksana Harian (Plh.), dan Penjabat (Pj.);
6) Riwayat pendidikan formal yang telah ditetapkan pencantuman gelarnya;
7) Riwayat keputusan pengenaan sanksi disiplin selama lima tahun terakhir.
b. ASN yang belum melakukan penilaian 360 derajat agar segera melakukan penilaian 360 derajat.
5. Batas waktu pengisian data di atas sampai dengan tanggal 31 Juli 2026 pukul 16.30 WIB.
Demikian kami sampaikan, atas perhatiannya diucapkan terima kasih`;

const INDO_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

interface FavoriteTemplateMeta {
  id: FavoriteTemplateId;
  name: string;
  halLabel: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  prefixCode: string;
  defaultKlasifikasi: string;
  defaultLampiran: string;
  defaultTujuanKepada: string;
  defaultTujuanDi: string;
  defaultYthList: string[];
  defaultDari: string;
  defaultPerihal: string;
  defaultParagraf: string[];
  defaultTembusan: string[];
}

export const FAVORITE_TEMPLATES: FavoriteTemplateMeta[] = [
  {
    id: "surat_dinas",
    name: "Surat Dinas",
    halLabel: "Hal. 50 • Eksternal",
    description: "Naskah dinas resmi keluar ke instansi eksternal, Pemda, kementerian, atau mitra kerja.",
    icon: "mail-outline",
    prefixCode: "S.888",
    defaultKlasifikasi: "KSA.01.05",
    defaultLampiran: "-",
    defaultTujuanKepada: "Direktur PT. Hutan Lindung Kelian Lestari",
    defaultTujuanDi: "Kutai Barat",
    defaultYthList: [""],
    defaultDari: "",
    defaultPerihal: "Pemberitahuan Kegiatan Pembangunan Fasilitas Pengelolaan Konservasi di Suaka Margasatwa Kelian",
    defaultParagraf: [
      "Berdasarkan Surat Perjanjian Kerjasama (Kontrak) Nomor : PKS.71/K.18/TU/FOLU.NC-23/KAP.02.06/B/09/2026 dan Surat Perintah Mulai Kerja (SPMK) Nomor : S.737/K.18/TU/FOLU.NC-23/KAP.02.06/B/09/2026, dalam rangka penambahan fasilitas pengelolaan konservasi Badak Kalimantan, kami sampaikan bahwa Balai KSDA Kalimantan Timur akan melakukan Kegiatan Pembangunan Umum, Management Office/Kantor, Pembangunan Dapur dan Ruang Makan dan Pekerjaan Elektrikal Ruang Panel di Suaka Margasatwa Kelian. Pembangunan akan dimulai sejak tanggal 22 September 2026 s.d. 22 Desember 2026. Berkaitan dengan hal tersebut agar Saudara dapat memberikan akses melintas di pos jaga 235.",
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.",
    ],
    defaultTembusan: [
      "Kepala Seksi KSDA Wilayah II di Tenggarong;",
      "Direktur Aliansi Lestari Rimba Terpadu (ALeRT) di Bogor",
    ],
  },
  {
    id: "nota_dinas",
    name: "Nota Dinas",
    halLabel: "Hal. 39 • Internal",
    description: "Komunikasi kedinasan internal vertikal/struktural antar pejabat/unit kerja BKSDA Kaltim.",
    icon: "document-text-outline",
    prefixCode: "ND.246",
    defaultKlasifikasi: "PEG.09.01",
    defaultLampiran: "1 (satu) lembar",
    defaultTujuanKepada: "",
    defaultTujuanDi: "Samarinda",
    defaultYthList: [
      "Kepala Seksi KSDA Wilayah I Berau",
      "Kepala Seksi KSDA Wilayah II Tenggarong",
      "Kepala Seksi KSDA Wilayah III Balikpapan",
    ],
    defaultDari: "Kepala Balai KSDA Kalimantan Timur",
    defaultPerihal: "Kartu Istri/Kartu Suami Aparatur Sipil Negara Virtual",
    defaultParagraf: [
      "Menindaklanjuti Nota Dinas Sekretaris Direktorat Jenderal KSDAE Nomor ND.70/SETKSDAE/KKOTL/PEG.10.1/B/01/2025 tanggal 21 Januari 2025 perihal Edaran Kartu Istri/Kartu Suami Aparatur Sipil Negara Virtual, bersama ini disampaikan hal-hal sebagai berikut:",
      "1. Layanan Kartu Istri/Kartu Suami Aparatur Sipil Negara (KARIS/KARSU) dilaksanakan secara digital melalui aplikasi MyASN BKN.",
      "2. Aparatur Sipil Negara (ASN) yang belum pernah memiliki KARIS/KARSU agar melakukan pengajuan penambahan pasangan melalui riwayat keluarga pada aplikasi MyASN BKN.",
      "3. KARIS/KARSU virtual akan terbit secara otomatis pada aplikasi MyASN setelah pengajuan disetujui oleh Biro Kepegawaian.",
      "4. Sehubungan dengan hal tersebut, diminta kepada Saudara/i untuk menyampaikan informasi ini kepada seluruh ASN (PNS dan PPPK) di lingkungan kerja masing-masing, serta memastikan ASN melakukan pembaruan data keluarga pada aplikasi MyASN.",
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.",
    ],
    defaultTembusan: ["Sekretaris Direktorat Jenderal KSDAE di Jakarta"],
  },
  {
    id: "memorandum",
    name: "Memorandum",
    halLabel: "Hal. 42 • Horizontal",
    description: "Komunikasi kedinasan internal horizontal antar pejabat setingkat di lingkungan instansi.",
    icon: "reader-outline",
    prefixCode: "M.105",
    defaultKlasifikasi: "KSA.01.05",
    defaultLampiran: "-",
    defaultTujuanKepada: "",
    defaultTujuanDi: "Samarinda",
    defaultYthList: ["Kepala Subbagian Tata Usaha"],
    defaultDari: "Kepala Balai Konservasi Sumber Daya Alam Kalimantan Timur",
    defaultPerihal: "Permohonan Data Realisasi Anggaran dan Fisik Pengadaan Sarana Konservasi Triwulan III",
    defaultParagraf: [
      "Guna keperluan sinkronisasi penyusunan laporan capaian kinerja triwulanan dan evaluasi program prioritas penanganan keanekaragaman hayati, kami mohon bantuan data rekonsiliasi realisasi anggaran serta bukti fisik pengadaan sarpras SMART patrol.",
      "Data dimaksud kiranya dapat disampaikan kepada kami paling lambat hari Jumat tanggal 02 Oktober 2026 melalui surat elektronik resmi BKSDA.",
      "Demikian memorandum ini kami sampaikan, atas bantuan dan kerjasamanya diucapkan terima kasih.",
    ],
    defaultTembusan: ["Kepala Seksi KSDA Wilayah I Berau"],
  },
];

const TEMPLATE_LABELS: Record<string, string> = {
  surat_dinas: "Surat Dinas",
  nota_dinas: "Nota Dinas",
  memorandum: "Memorandum",
  undangan: "Surat Undangan",
  surat_pengantar: "Surat Pengantar",
  surat_keterangan: "Surat Keterangan",
  berita_acara: "Berita Acara",
  pengumuman: "Pengumuman",
  surat_pernyataan: "Surat Pernyataan",
  surat_kuasa: "Surat Kuasa",
  surat_izin: "Surat Izin",
  surat_panggilan: "Surat Panggilan",
  surat_edaran: "Surat Edaran",
  instruksi: "Instruksi",
  keputusan: "Keputusan",
  telaah_staf: "Telaah Staf",
  laporan: "Laporan",
  perjanjian: "Perjanjian Kerja Sama",
  piagam: "Piagam",
  sertifikat: "Sertifikat",
};

function todayIsoDate(): string {
  return new Date().toISOString().split("T")[0];
}

function getTodayIndoDate(date = new Date()): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = INDO_MONTHS[date.getMonth()] || INDO_MONTHS[0];
  return `${day} ${month} ${date.getFullYear()}`;
}

function formatIsoDateToIndo(iso?: string | null): string {
  if (!iso) return getTodayIndoDate();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return iso;
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const day = match[3];
  return `${day} ${INDO_MONTHS[monthIdx]} ${year}`;
}

function parseIndoDateToIso(raw?: string | null): string {
  if (!raw) return todayIsoDate();
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const clean = trimmed.includes(",") ? trimmed.split(",").pop()!.trim() : trimmed;
  const parts = clean.split(/\s+/);
  if (parts.length >= 3) {
    const day = parts[0].replace(/\D/g, "").padStart(2, "0");
    const monthName = parts[1].toLowerCase();
    const monthIdx = INDO_MONTHS.findIndex((m) => m.toLowerCase() === monthName);
    const year = parts[2].replace(/\D/g, "");
    if (day && monthIdx >= 0 && year.length === 4) {
      return `${year}-${String(monthIdx + 1).padStart(2, "0")}-${day}`;
    }
  }
  return todayIsoDate();
}

function buildDefaultNomor(meta: FavoriteTemplateMeta, date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${meta.prefixCode}/K.18/TU/${meta.defaultKlasifikasi}/B/${mm}/${yyyy}`;
}

function extractKodeKlasifikasi(nomor: string, fallback = "KSA.01.05"): string {
  const parts = nomor.split("/").map((p) => p.trim());
  return parts.length >= 4 && parts[3] ? parts[3] : fallback;
}

function normalizeStatus(status?: string | null): "terdaftar" | "draft" {
  return (status || "").trim().toLowerCase() === "draft" ? "draft" : "terdaftar";
}

const EXTRA_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  surat_izin_cuti: "Surat Izin Cuti",
};

function getTemplateLabel(templateType?: string | null): string {
  const clean = String(templateType || "").trim();
  if (!clean) return "Manual / Umum";
  const normalized = clean.toLowerCase();
  return (
    TEMPLATE_LABELS[clean] ||
    TEMPLATE_LABELS[normalized] ||
    EXTRA_DOCUMENT_TYPE_LABELS[clean] ||
    EXTRA_DOCUMENT_TYPE_LABELS[normalized] ||
    clean
  );
}

/** Maps a Surat Keluar record to a human-readable document type label without mutating technical identifiers. */
export function resolveOutgoingDocTypeLabel(
  item: Pick<SuratKeluarRecord, "template_type" | "status" | "document_payload">
): string {
  const rawType = String(item.template_type || item.document_payload?.templateType || "").trim();
  if (rawType) {
    return getTemplateLabel(rawType);
  }
  return normalizeStatus(item.status) === "draft" || Boolean(item.document_payload)
    ? "Naskah Dinas"
    : "Manual / Umum";
}

function isFavoriteTemplateId(val?: string | null): val is FavoriteTemplateId {
  return val === "surat_dinas" || val === "nota_dinas" || val === "memorandum";
}

function extractList<T>(res: any): { rows: T[]; total: number } {
  const payload = res?.data;
  const rows = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload)
    ? payload
    : [];
  const metaTotal = payload?.meta?.total;
  return {
    rows: rows as T[],
    total: typeof metaTotal === "number" ? metaTotal : rows.length,
  };
}

// =============================================================================
// Shared Web A4 Template Renderer (Ported from SuratDinasDocument.tsx)
// =============================================================================

export interface ParagrafRincianItem {
  id?: string;
  label: string;
  value: string;
}

export interface ParagrafRincianBlock {
  id?: string;
  type: "rincian";
  items: ParagrafRincianItem[];
}

export interface ParagrafTableSectionRow {
  kind: "section";
  text: string;
}

export interface ParagrafTableMergedRow {
  kind?: "data";
  cells: string[];
  spans?: number[];
}

export type ParagrafTableRow = string[] | ParagrafTableSectionRow | ParagrafTableMergedRow;

export interface ParagrafTableBlock {
  id?: string;
  type: "table";
  headers: string[];
  rows: ParagrafTableRow[];
  columnWidths?: number[];
  colWidths?: number[];
  showColumnNumbers?: boolean;
}

export type ParagrafItem = string | ParagrafRincianBlock | ParagrafTableBlock;

function isNoColumnHeader(hdr?: string | null): boolean {
  return /^\s*no\.?\s*$/i.test((hdr || "").trim());
}

function isTableSectionRow(row: ParagrafTableRow | unknown): row is ParagrafTableSectionRow {
  return (
    typeof row === "object" &&
    row !== null &&
    !Array.isArray(row) &&
    (row as ParagrafTableSectionRow).kind === "section"
  );
}

function getTableRowCellsAndSpans(
  row: ParagrafTableRow,
  colCount: number
): { cells: string[]; spans: number[] } {
  const rawCells = Array.isArray(row)
    ? row
    : isTableSectionRow(row)
    ? [row.text]
    : Array.isArray(row.cells)
    ? row.cells
    : [];
  const cells = Array.from({ length: colCount }, (_, c) => rawCells[c] ?? "");
  const rawSpans =
    !Array.isArray(row) && !isTableSectionRow(row) && Array.isArray(row.spans) ? row.spans : null;

  const spans = Array.from({ length: colCount }, () => 1);
  if (!rawSpans) return { cells, spans };

  let c = 0;
  while (c < colCount) {
    const req = Number(rawSpans[c]);
    if (Number.isFinite(req) && req >= 2) {
      const span = Math.min(Math.floor(req), colCount - c);
      spans[c] = span;
      for (let k = c + 1; k < c + span; k++) spans[k] = 0;
      c += span;
    } else {
      spans[c] = 1;
      c += 1;
    }
  }
  return { cells, spans };
}

function packTableDataRow(cells: string[], spans: number[]): ParagrafTableRow {
  return spans.every((s) => s === 1) ? [...cells] : { kind: "data", cells: [...cells], spans: [...spans] };
}

function updateTableDataCell(
  row: ParagrafTableRow,
  colCount: number,
  colIndex: number,
  val: string
): ParagrafTableRow {
  if (isTableSectionRow(row)) return row;
  const { cells, spans } = getTableRowCellsAndSpans(row, colCount);
  if (colIndex < 0 || colIndex >= colCount) return row;
  cells[colIndex] = val;
  return packTableDataRow(cells, spans);
}

function mergeTableCellRight(
  block: ParagrafTableBlock,
  rowIndex: number,
  colIndex: number
): ParagrafTableBlock {
  const row = block.rows[rowIndex];
  if (!row || isTableSectionRow(row)) return block;
  const colCount = block.headers.length;
  const { cells, spans } = getTableRowCellsAndSpans(row, colCount);
  const curSpan = spans[colIndex] || 0;
  if (curSpan <= 0) return block;
  const nextCol = colIndex + curSpan;
  if (nextCol >= colCount) return block;
  const addSpan = Math.max(1, spans[nextCol] || 1);
  const combined = [cells[colIndex], cells[nextCol]]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ");
  cells[colIndex] = combined || cells[colIndex];
  cells[nextCol] = "";
  spans[colIndex] = curSpan + addSpan;
  for (let k = colIndex + 1; k < colIndex + spans[colIndex]; k++) spans[k] = 0;
  return {
    ...block,
    rows: block.rows.map((r, i) => (i === rowIndex ? packTableDataRow(cells, spans) : r)),
  };
}

function splitTableCell(
  block: ParagrafTableBlock,
  rowIndex: number,
  colIndex: number
): ParagrafTableBlock {
  const row = block.rows[rowIndex];
  if (!row || isTableSectionRow(row)) return block;
  const colCount = block.headers.length;
  const { cells, spans } = getTableRowCellsAndSpans(row, colCount);
  const curSpan = spans[colIndex] || 1;
  if (curSpan <= 1) return block;
  for (let k = colIndex; k < Math.min(colCount, colIndex + curSpan); k++) spans[k] = 1;
  return {
    ...block,
    rows: block.rows.map((r, i) => (i === rowIndex ? packTableDataRow(cells, spans) : r)),
  };
}

function addTableColumnToRow(row: ParagrafTableRow, colCountBefore: number): ParagrafTableRow {
  if (isTableSectionRow(row)) return row;
  const { cells, spans } = getTableRowCellsAndSpans(row, colCountBefore);
  return packTableDataRow([...cells, ""], [...spans, 1]);
}

function removeTableColumnFromRow(
  row: ParagrafTableRow,
  colIndex: number,
  colCountBefore: number
): ParagrafTableRow {
  if (isTableSectionRow(row)) return row;
  const { cells, spans } = getTableRowCellsAndSpans(row, colCountBefore);
  const nextSpans = [...spans];
  const nextCells = [...cells];

  if (nextSpans[colIndex] === 0) {
    for (let owner = colIndex - 1; owner >= 0; owner--) {
      if (nextSpans[owner] > 1 && owner + nextSpans[owner] > colIndex) {
        nextSpans[owner] -= 1;
        break;
      }
    }
  } else if (nextSpans[colIndex] > 1 && colIndex + 1 < colCountBefore) {
    nextSpans[colIndex + 1] = nextSpans[colIndex] - 1;
    if (!nextCells[colIndex + 1] && nextCells[colIndex]) {
      nextCells[colIndex + 1] = nextCells[colIndex];
    }
  }

  return packTableDataRow(
    nextCells.filter((_, i) => i !== colIndex),
    nextSpans.filter((_, i) => i !== colIndex)
  );
}

const roundWidth1 = (n: number) => Math.round(n * 10) / 10;

function normalizeWidthPercents(raw: number[]): number[] {
  if (raw.length === 0) return [];
  const positive = raw.map((n) => (Number.isFinite(n) && n > 0 ? n : 1));
  const total = positive.reduce((s, n) => s + n, 0);
  if (total <= 0) return positive.map(() => roundWidth1(100 / positive.length));
  const scaled = positive.map((n) => roundWidth1((n / total) * 100));
  const sumExceptLast = scaled.slice(0, -1).reduce((s, n) => s + n, 0);
  scaled[scaled.length - 1] = Math.max(0.1, roundWidth1(100 - sumExceptLast));
  return scaled;
}

function getDefaultTableColWidths(headers: string[]): number[] {
  if (headers.length === 0) return [];
  if (headers.length === 1) return [100];
  if (isNoColumnHeader(headers[0] || "")) {
    const noWidth = Math.min(20, Math.max(16, Math.round((100 / headers.length) * 0.55)));
    const rest = (100 - noWidth) / (headers.length - 1);
    return normalizeWidthPercents([noWidth, ...Array.from({ length: headers.length - 1 }, () => rest)]);
  }
  return normalizeWidthPercents(Array.from({ length: headers.length }, () => 100 / headers.length));
}

function getNormalizedTableColWidths(
  block: Pick<ParagrafTableBlock, "headers" | "colWidths" | "columnWidths">
): number[] {
  const raw = block.colWidths ?? block.columnWidths;
  if (!raw || raw.length !== block.headers.length) {
    return getDefaultTableColWidths(block.headers);
  }
  return normalizeWidthPercents(raw);
}

function resizeAdjacentTableCols(
  widths: number[],
  colIndex: number,
  deltaPercent: number,
  headers: string[]
): number[] {
  if (colIndex < 0 || colIndex >= widths.length - 1) return widths;
  const pairTotal = widths[colIndex] + widths[colIndex + 1];
  const minCol = (idx: number) =>
    Math.min(idx === 0 && isNoColumnHeader(headers[idx] || "") ? 16 : 18, pairTotal * 0.45);
  const nextLeft = Math.min(
    pairTotal - minCol(colIndex + 1),
    Math.max(minCol(colIndex), widths[colIndex] + deltaPercent)
  );
  const updated = [...widths];
  updated[colIndex] = nextLeft;
  updated[colIndex + 1] = pairTotal - nextLeft;
  return normalizeWidthPercents(updated);
}

function rebalanceColWidthsOnAdd(
  widths: number[] | undefined,
  prevHeaders: string[]
): number[] | undefined {
  if (!widths || widths.length !== prevHeaders.length) return undefined;
  const newShare = Math.max(10, roundWidth1(100 / (prevHeaders.length + 1)));
  const factor = (100 - newShare) / 100;
  return normalizeWidthPercents([...widths.map((w) => w * factor), newShare]);
}

export interface LampiranPageData {
  enabled: boolean;
  orientation: "portrait" | "landscape";
  headerTitle?: string;
  bodyTitle?: string;
  paragraf: ParagrafItem[];
  showSignature?: boolean;
}

export interface EmployeeSelectOption {
  id: number | string;
  name?: string | null;
  full_name?: string | null;
  nama?: string | null;
  nip?: string | null;
  position?: string | null;
  jabatan?: string | null;
  unit_kerja?: string | null;
}

export interface SuratDinasHtmlInput {
  templateType?: string | null;
  nomor?: string | null;
  kotaTanggal?: string | null;
  sifat?: string | null;
  lampiran?: string | null;
  perihal?: string | null;
  tujuanKepada?: string | null;
  tujuanDi?: string | null;
  yth?: string | null;
  ythList?: string[] | null;
  dari?: string | null;
  paragraf?: unknown[];
  jabatanPenandatangan?: string | null;
  namaPenandatangan?: string | null;
  nipPenandatangan?: string | null;
  tembusan?: { id?: string; text?: string }[] | string[];
  lampiranPage?: LampiranPageData | null;
}

export type PointSwitchStyle =
  | "plain"
  | "roman_upper"
  | "alpha_upper"
  | "num"
  | "alpha"
  | "roman_lower"
  | "num_paren";

function getDefaultLampiranHeaderTitle(tpl?: string | null): string {
  if (tpl === "nota_dinas") return "LAMPIRAN NOTA DINAS";
  if (tpl === "memorandum") return "LAMPIRAN MEMORANDUM";
  return "LAMPIRAN SURAT DINAS";
}

function createDefaultLampiranPage(tpl?: string | null): LampiranPageData {
  return {
    enabled: true,
    orientation: "portrait",
    headerTitle: getDefaultLampiranHeaderTitle(tpl),
    bodyTitle: "",
    paragraf: [""],
    showSignature: true,
  };
}

function decomposeNomorSegments(
  nomor: string,
  tplId: FavoriteTemplateId
): { mode: "baku" | "srikandi"; prefix: string; klasifikasi: string } {
  const meta = FAVORITE_TEMPLATES.find((t) => t.id === tplId) || FAVORITE_TEMPLATES[0];
  const trimmed = nomor.trim();
  if (trimmed === "${nomor_naskah}") {
    return { mode: "srikandi", prefix: meta.prefixCode, klasifikasi: meta.defaultKlasifikasi };
  }
  const parts = trimmed.split("/").map((p) => p.trim());
  return {
    mode: "baku",
    prefix: parts[0] || meta.prefixCode,
    klasifikasi: parts.length >= 4 && parts[3] ? parts[3] : meta.defaultKlasifikasi,
  };
}

function buildNomorFromSegments(prefix: string, klasifikasi: string, date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${prefix.trim() || "S.888"}/K.18/TU/${klasifikasi.trim() || "KSA.01.05"}/B/${mm}/${yyyy}`;
}

function formatYthListValue(list: string[]): string {
  const clean = list.map((s) => s.trim()).filter(Boolean);
  if (clean.length <= 1) return clean[0] || "";
  return clean.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
}

function parseYthToList(yth?: string | null, ythList?: unknown): string[] {
  if (Array.isArray(ythList)) {
    const cleaned = ythList.map((s) => String(s || "").trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (yth && yth.trim()) {
    const lines = yth
      .split("\n")
      .map((line) => line.replace(/^\d+\.\s*/, "").trim())
      .filter(Boolean);
    if (lines.length > 0) return lines;
  }
  return [""];
}

const FORMATTED_TEXT_TOKEN_RE =
  /(\*\*\*(?!\s)[^\r\n]*?(?<!\s)\*\*\*|\*\*(?!\s)(?:[^\r\n*]|\*(?!\*))*?(?<!\s)\*\*|\*(?!\s)[^*\r\n]+?(?<!\s)\*|__(?!\s)[^\r\n_]+?(?<!\s)__)/g;

function renderFormattedHtmlText(raw?: string | null): string {
  if (!raw) return "";
  const text = String(raw);
  const parts = text.split(FORMATTED_TEXT_TOKEN_RE);
  if (parts.length === 1) return escapeHtml(text);
  return parts
    .map((part) => {
      if (part.startsWith("***") && part.endsWith("***") && part.length > 6) {
        return `<strong style="font-weight:bold;font-style:italic;">${escapeHtml(part.slice(3, -3))}</strong>`;
      }
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return `<strong style="font-weight:bold;">${renderFormattedHtmlText(part.slice(2, -2))}</strong>`;
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return `<em style="font-style:italic;">${escapeHtml(part.slice(1, -1))}</em>`;
      }
      if (part.startsWith("__") && part.endsWith("__") && part.length > 4) {
        return `<u style="text-decoration:underline;">${renderFormattedHtmlText(part.slice(2, -2))}</u>`;
      }
      return escapeHtml(part);
    })
    .join("");
}

function formatWebNipLabel(nip?: string | null): string {
  const clean = String(nip || "").replace(/\s+/g, "");
  return clean.length >= 14 && clean.slice(12, 14) === "21" ? "NIPPPK." : "NIP.";
}

const UPPER_ROMANS = [
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
  "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX",
] as const;
const UPPER_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER_ALPHABET = "abcdefghijklmnopqrstuvwxyz";
const LOWER_ROMANS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"] as const;

function detectWebPointLevel(text: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  if (/^(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))\.(?:\s|$)/.test(trimmed)) return 5;
  if (/^[A-Z]\.(?:\s|$)/.test(trimmed)) return 6;
  if (/^[a-z]\)(?:\s|$)/i.test(trimmed)) return 4;
  if (/^(?:i{1,3}|iv|v|vi{0,3}|ix|x)\.(?:\s|$)/.test(trimmed) || /^[0-9]+\)(?:\s|$)/.test(trimmed)) {
    return 3;
  }
  if (/^[a-z]\.(?:\s|$)/.test(trimmed)) return 2;
  if (/^[0-9]+\.(?:\s|$)/.test(trimmed)) return 1;
  return 0;
}

function isAmbiguousUpperLetter(text: string, expectedUpperLetterIdx: number): boolean {
  const trimmed = text.trim();
  return (
    (trimmed.startsWith("I.") && expectedUpperLetterIdx === 8) ||
    (trimmed.startsWith("V.") && expectedUpperLetterIdx === 21) ||
    (trimmed.startsWith("X.") && expectedUpperLetterIdx === 23)
  );
}

function walkTorContext(
  list: unknown[],
  idx: number
): { hasUpperRoman: boolean; hasUpperLetter: boolean; targetLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6 } {
  let hasUpperRoman = false;
  let hasUpperLetter = false;
  let upperLetterCount = 0;
  const resolveAt = (text: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 => {
    const raw = detectWebPointLevel(text);
    return raw === 5 && isAmbiguousUpperLetter(text, upperLetterCount) ? 6 : raw;
  };
  for (let i = 0; i < idx; i += 1) {
    const item = list[i];
    if (typeof item !== "string") continue;
    const lvl = resolveAt(item);
    if (lvl === 5) {
      hasUpperRoman = true;
      hasUpperLetter = false;
      upperLetterCount = 0;
    } else if (lvl === 6) {
      hasUpperLetter = true;
      upperLetterCount += 1;
    }
  }
  const target = list[idx];
  const targetLevel = typeof target === "string" ? resolveAt(target) : 0;
  return { hasUpperRoman, hasUpperLetter, targetLevel };
}

function splitPointMarker(text: string): { marker: string; content: string } | null {
  const trimmed = text.trim();
  const match =
    /^([IVX]{1,4}\.|[A-Z]\.|[a-z]\)|i{1,3}\.|iv\.|v\.|vi{0,3}\.|ix\.|x\.|\d+\)|\d+\.|[a-z]\.)\s*(.*)$/.exec(
      trimmed
    );
  if (!match) return null;
  return { marker: match[1], content: match[2] };
}

function getNextMarkerForSection(
  items: ParagrafItem[],
  insertIndex: number,
  targetLevel: 1 | 2 | 3 | 4 | 5 | 6,
  preferParen = false
): string {
  const preceding = items.slice(0, Math.min(insertIndex, items.length));
  const findLastIdxOf = (lvls: number[]): number => {
    for (let i = preceding.length - 1; i >= 0; i -= 1) {
      if (typeof preceding[i] === "string" && lvls.includes(walkTorContext(preceding, i).targetLevel)) {
        return i;
      }
    }
    return -1;
  };

  if (targetLevel === 5) {
    let count = 0;
    for (let i = 0; i < preceding.length; i += 1) {
      if (typeof preceding[i] === "string" && walkTorContext(preceding, i).targetLevel === 5) count += 1;
    }
    return `${UPPER_ROMANS[count] || "I"}.`;
  }

  if (targetLevel === 6) {
    const scope = preceding.slice(findLastIdxOf([5]) + 1);
    let count = 0;
    for (const p of scope) {
      if (typeof p !== "string") continue;
      const lvl = detectWebPointLevel(p);
      if (lvl === 6 || (lvl === 5 && isAmbiguousUpperLetter(p, count))) count += 1;
    }
    return `${UPPER_ALPHABET[count] || "A"}.`;
  }

  if (targetLevel === 1) {
    const scope = preceding.slice(findLastIdxOf([5, 6]) + 1);
    let maxNum = 0;
    for (const p of scope) {
      if (typeof p !== "string") continue;
      const m = p.trim().match(/^([0-9]+)\.(?:\s|$)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `${maxNum + 1}.`;
  }

  if (targetLevel === 2) {
    const scope = preceding.slice(findLastIdxOf([1, 5, 6]) + 1);
    let count = 0;
    for (const p of scope) {
      if (typeof p === "string" && detectWebPointLevel(p) === 2) count += 1;
    }
    return `${LOWER_ALPHABET[count] || "a"}.`;
  }

  if (targetLevel === 3) {
    const scope = preceding.slice(findLastIdxOf([1, 2, 5, 6]) + 1);
    let count = 0;
    const re = preferParen ? /^[0-9]+\)(?:\s|$)/ : /^(?:i{1,3}|iv|v|vi{0,3}|ix|x)\.(?:\s|$)/;
    for (const p of scope) {
      if (typeof p === "string" && re.test(p.trim())) count += 1;
    }
    return preferParen ? `${count + 1})` : `${LOWER_ROMANS[count] || "i"}.`;
  }

  const scope = preceding.slice(findLastIdxOf([1, 2, 3, 5, 6]) + 1);
  let count = 0;
  for (const p of scope) {
    if (typeof p === "string" && detectWebPointLevel(p) === 4) count += 1;
  }
  return `${LOWER_ALPHABET[count] || "a"})`;
}

function reindexParagraphMarkers(items: ParagrafItem[]): ParagrafItem[] {
  let currentRomanUpperIdx = 0;
  let currentLetterUpperIdx = 0;
  let currentNum = 0;
  let currentLetterIdx = 0;
  let currentRomanIdx = 0;
  let currentBracketIdx = 0;
  let currentLevel4Idx = 0;

  return items.map((p) => {
    if (typeof p !== "string") return p;
    let lvl = detectWebPointLevel(p);
    if (lvl === 0) return p;
    if (lvl === 5 && isAmbiguousUpperLetter(p, currentLetterUpperIdx)) lvl = 6;

    const parsed = splitPointMarker(p);
    if (!parsed) return p;
    const { content, marker } = parsed;

    const resetFrom = (level: number) => {
      if (level <= 5) currentLetterUpperIdx = 0;
      if (level <= 6) currentNum = 0;
      if (level <= 1) currentLetterIdx = 0;
      if (level <= 2) {
        currentRomanIdx = 0;
        currentBracketIdx = 0;
      }
      if (level <= 3) currentLevel4Idx = 0;
    };

    let nextMarker = marker;
    if (lvl === 5) {
      nextMarker = `${UPPER_ROMANS[currentRomanUpperIdx] || "I"}.`;
      currentRomanUpperIdx += 1;
      resetFrom(5);
    } else if (lvl === 6) {
      nextMarker = `${UPPER_ALPHABET[currentLetterUpperIdx] || "A"}.`;
      currentLetterUpperIdx += 1;
      resetFrom(6);
    } else if (lvl === 1) {
      currentNum += 1;
      nextMarker = `${currentNum}.`;
      resetFrom(1);
    } else if (lvl === 2) {
      nextMarker = `${LOWER_ALPHABET[currentLetterIdx] || "a"}.`;
      currentLetterIdx += 1;
      resetFrom(2);
    } else if (lvl === 3) {
      resetFrom(3);
      if (/^[0-9]+\)/.test(p.trim())) {
        currentBracketIdx += 1;
        nextMarker = `${currentBracketIdx})`;
      } else {
        nextMarker = `${LOWER_ROMANS[currentRomanIdx] || "i"}.`;
        currentRomanIdx += 1;
      }
    } else if (lvl === 4) {
      nextMarker = `${LOWER_ALPHABET[currentLevel4Idx] || "a"})`;
      currentLevel4Idx += 1;
    }

    return content ? `${nextMarker} ${content}` : `${nextMarker} `;
  });
}

function switchParagraphItemStyle(
  items: ParagrafItem[],
  idx: number,
  style: PointSwitchStyle
): ParagrafItem[] {
  const current = items[idx];
  if (typeof current !== "string") return items;
  const parsed = splitPointMarker(current);
  const body = parsed ? parsed.content : current.trim();
  const nextItems = [...items];
  if (style === "plain") {
    nextItems[idx] = body;
    return reindexParagraphMarkers(nextItems);
  }
  const styleToLevel: Record<Exclude<PointSwitchStyle, "plain">, { lvl: 1 | 2 | 3 | 4 | 5 | 6; paren?: boolean }> = {
    roman_upper: { lvl: 5 },
    alpha_upper: { lvl: 6 },
    num: { lvl: 1 },
    alpha: { lvl: 2 },
    roman_lower: { lvl: 3, paren: false },
    num_paren: { lvl: 3, paren: true },
  };
  const cfg = styleToLevel[style];
  const marker = getNextMarkerForSection(nextItems, idx, cfg.lvl, Boolean(cfg.paren));
  nextItems[idx] = body ? `${marker} ${body}` : `${marker} `;
  return reindexParagraphMarkers(nextItems);
}

function splitTableRowCells(line: string): { cells: string[]; isSeparator: boolean } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.includes("\t")) {
    const cells = trimmed.split("\t").map((c) => c.trim());
    return cells.length >= 2 ? { cells, isSeparator: false } : null;
  }
  if (/^\|.+\|$/.test(trimmed)) {
    const cells = trimmed.slice(1, -1).split("|").map((c) => c.trim());
    if (cells.length >= 2) {
      const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
      return { cells, isSeparator };
    }
  }
  return null;
}

function parseDelimitedTableText(raw: string, firstRowIsHeader = true): ParagrafTableBlock | null {
  if (!raw || !raw.trim()) return null;
  const parsedRows: string[][] = [];
  for (const line of raw.split(/\r?\n/)) {
    const row = splitTableRowCells(line);
    if (row && !row.isSeparator) parsedRows.push(row.cells);
  }
  if (parsedRows.length === 0) return null;
  const colCount = Math.max(...parsedRows.map((r) => r.length));
  const normalizeRow = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? "");
  if (!firstRowIsHeader) {
    const headers = Array.from({ length: colCount }, (_, i) => `Kolom ${i + 1}`);
    return {
      id: `table-${Date.now()}`,
      type: "table",
      headers,
      rows: parsedRows.map(normalizeRow),
    };
  }
  const headers = normalizeRow(parsedRows[0]).map((h, i) => h || `Kolom ${i + 1}`);
  const bodyRows = parsedRows.slice(1).map(normalizeRow);
  return {
    id: `table-${Date.now()}`,
    type: "table",
    headers,
    rows: bodyRows.length > 0 ? bodyRows : [Array.from({ length: colCount }, () => "")],
  };
}

function getPrevTextPointLevel(list: unknown[], idx: number): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  for (let i = idx - 1; i >= 0; i -= 1) {
    const item = list[i];
    if (typeof item === "string") return walkTorContext(list, i).targetLevel;
  }
  return 0;
}

function parseRawDocumentText(rawText: string): ParagrafItem[] {
  if (!rawText || !rawText.trim()) return [];
  const rawLines = rawText.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim());
  const paragraphs: ParagrafItem[] = [];
  let currentBuffer = "";
  let rincianBuffer: ParagrafRincianItem[] = [];
  let tableBuffer: string[][] = [];

  const flushText = () => {
    if (currentBuffer) {
      paragraphs.push(currentBuffer.trim());
      currentBuffer = "";
    }
  };

  const flushRincian = () => {
    if (rincianBuffer.length > 0) {
      const prev = paragraphs[paragraphs.length - 1];
      if (prev && typeof prev === "object" && prev.type === "rincian") {
        prev.items.push(...rincianBuffer);
      } else {
        paragraphs.push({ id: `rincian-${Date.now()}-${paragraphs.length}`, type: "rincian", items: rincianBuffer });
      }
      rincianBuffer = [];
    }
  };

  const flushTable = () => {
    if (tableBuffer.length >= 2) {
      const colCount = Math.max(...tableBuffer.map((r) => r.length));
      const norm = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? "");
      const headers = norm(tableBuffer[0]).map((h, i) => h || `Kolom ${i + 1}`);
      const rows = tableBuffer.slice(1).map(norm);
      paragraphs.push({
        id: `table-${Date.now()}-${paragraphs.length}`,
        type: "table",
        headers,
        rows,
      });
    } else if (tableBuffer.length === 1) {
      paragraphs.push(tableBuffer[0].join(" "));
    }
    tableBuffer = [];
  };

  for (let i = 0; i < rawLines.length; i += 1) {
    let line = rawLines[i];
    if (!line) {
      flushText();
      flushRincian();
      flushTable();
      continue;
    }

    const tableRow = splitTableRowCells(line);
    if (tableRow) {
      flushText();
      flushRincian();
      if (!tableRow.isSeparator) tableBuffer.push(tableRow.cells);
      continue;
    }

    flushTable();

    const nextLine = rawLines[i + 1];
    if (
      nextLine &&
      nextLine.startsWith(":") &&
      line.length <= 28 &&
      !/[.!?;:]/.test(line) &&
      line.split(/\s+/).length <= 4
    ) {
      line = `${line} ${nextLine}`;
      i += 1;
    }

    const cleanLine = line.replace(/^(?:[•●▪◦-]|\*(?!\*))\s+/, "");
    const isNewPoint =
      detectWebPointLevel(cleanLine) > 0 ||
      cleanLine !== line ||
      /^(?:Demikian|Atas perhatian|Wassalamu|Hormat kami)\b/i.test(cleanLine);

    if (isNewPoint) {
      flushRincian();
      flushText();
      currentBuffer = cleanLine;
      continue;
    }

    const kvMatch = line.match(/^([^:\r\n]{2,28}?)\s*:\s*(.*)$/);
    if (kvMatch) {
      const label = kvMatch[1].trim();
      const value = kvMatch[2].trim();
      const isShortLabel =
        label.split(/\s+/).length <= 4 &&
        !/[.!?;]/.test(label) &&
        !/^(?:nomor|hal|perihal|sifat|lampiran)$/i.test(label);

      if (KNOWN_RINCIAN_LABEL_RE.test(label) || (rincianBuffer.length > 0 && isShortLabel)) {
        flushText();
        rincianBuffer.push({ id: `r-${Date.now()}-${i}`, label, value });
        continue;
      }
    }

    if (rincianBuffer.length > 0) {
      const lastRow = rincianBuffer[rincianBuffer.length - 1];
      lastRow.value = lastRow.value ? `${lastRow.value}\n${line}` : line;
    } else if (currentBuffer) {
      if (detectWebPointLevel(currentBuffer) >= 5) {
        flushText();
        currentBuffer = line;
      } else {
        currentBuffer += ` ${line}`;
      }
    } else {
      currentBuffer = line;
    }
  }

  flushText();
  flushRincian();
  flushTable();

  return paragraphs;
}

function renderSingleParagrafHtml(item: unknown, idx = 0, list: unknown[] = [item]): string {
  const torCtx = walkTorContext(list, idx);
  const torBaseRem = (torCtx.hasUpperRoman ? 1.65 : 0) + (torCtx.hasUpperLetter ? 1.25 : 0);
  const subIndentRem = [0, 1.35, 2.45, 3.55, 4.65];

  if (item && typeof item === "object") {
    const obj = item as Record<string, any>;
    if (obj.type === "rincian" && Array.isArray(obj.items)) {
      const prevLvl = getPrevTextPointLevel(list, idx);
      const rincianMarginLeft =
        prevLvl === 5 || prevLvl === 6
          ? `${torBaseRem}rem`
          : prevLvl >= 1 && prevLvl <= 4 && torBaseRem > 0
          ? `${subIndentRem[prevLvl] + torBaseRem}rem`
          : prevLvl === 0 && torCtx.hasUpperRoman
          ? "calc(1.65rem + 2.5em)"
          : "";
      const rowsHtml = obj.items
        .map(
          (row: any) =>
            `<tr><td class="pkpknl-rincian-label">${renderFormattedHtmlText(
              row?.label || ""
            )}</td><td class="pkpknl-rincian-colon">:</td><td class="pkpknl-rincian-value">${renderFormattedHtmlText(
              row?.value || ""
            )}</td></tr>`
        )
        .join("");
      return `<div class="pkpknl-rincian-wrap${
        prevLvl >= 1 && prevLvl <= 4 ? ` rincian-indent-${prevLvl}` : ""
      }"${rincianMarginLeft ? ` style="margin-left:${rincianMarginLeft};"` : ""}><table class="pkpknl-rincian-table"><tbody>${rowsHtml}</tbody></table></div>`;
    }
    if (obj.type === "table" && Array.isArray(obj.headers) && Array.isArray(obj.rows)) {
      const tbl = obj as ParagrafTableBlock;
      const prevLvl = getPrevTextPointLevel(list, idx);
      const tableMarginLeft =
        prevLvl === 5 || prevLvl === 6
          ? `${torBaseRem}rem`
          : prevLvl >= 1 && prevLvl <= 4 && torBaseRem > 0
          ? `${subIndentRem[prevLvl] + torBaseRem}rem`
          : prevLvl === 0 && torCtx.hasUpperRoman
          ? "1.65rem"
          : "";
      const colWidths = getNormalizedTableColWidths(tbl);
      const colgroupHtml = `<colgroup>${colWidths.map((w) => `<col style="width:${w}%;" />`).join("")}</colgroup>`;
      const thHtml = tbl.headers
        .map(
          (h, ci) =>
            `<th${ci === 0 && isNoColumnHeader(h) ? ' class="pkpknl-table-col-no"' : ""}>${renderFormattedHtmlText(
              String(h || "")
            )}</th>`
        )
        .join("");
      const colNumsHtml = tbl.showColumnNumbers
        ? `<tr class="pkpknl-table-col-numbers">${tbl.headers
            .map(
              (h, ci) =>
                `<th class="pkpknl-table-col-num${
                  ci === 0 && isNoColumnHeader(h) ? " pkpknl-table-col-no" : ""
                }">${ci + 1}</th>`
            )
            .join("")}</tr>`
        : "";
      const trHtml = tbl.rows
        .map((r) => {
          if (isTableSectionRow(r)) {
            return `<tr><td colspan="${tbl.headers.length}" class="pkpknl-table-section-cell">${renderFormattedHtmlText(
              String(r.text || "")
            )}</td></tr>`;
          }
          const { cells, spans } = getTableRowCellsAndSpans(r, tbl.headers.length);
          return `<tr>${tbl.headers
            .map((h, ci) => {
              const span = spans[ci] ?? 1;
              if (span <= 0) return "";
              const colspanAttr = span > 1 ? ` colspan="${span}"` : "";
              const noClass = ci === 0 && isNoColumnHeader(h) && span === 1 ? ' class="pkpknl-table-col-no"' : "";
              return `<td${colspanAttr}${noClass}>${renderFormattedHtmlText(String(cells[ci] ?? ""))}</td>`;
            })
            .join("")}</tr>`;
        })
        .join("");
      return `<div class="pkpknl-table-wrap${
        prevLvl >= 1 && prevLvl <= 4 ? ` table-indent-${prevLvl}` : ""
      }"${tableMarginLeft ? ` style="margin-left:${tableMarginLeft};"` : ""}><table class="pkpknl-body-table">${colgroupHtml}<thead><tr>${thHtml}</tr>${colNumsHtml}</thead><tbody>${trHtml}</tbody></table></div>`;
    }
    return "";
  }

  const pText = typeof item === "string" ? item : "";
  const lvl = torCtx.targetLevel;
  if (lvl > 0) {
    const parsed = splitPointMarker(pText);
    if (parsed) {
      const poinMarginLeft =
        lvl === 5
          ? ""
          : lvl === 6
          ? torCtx.hasUpperRoman
            ? "1.65rem"
            : ""
          : torBaseRem > 0
          ? `${subIndentRem[lvl - 1] + torBaseRem}rem`
          : "";
      return `<p class="poin-item poin-level-${lvl}"${
        poinMarginLeft ? ` style="margin-left:${poinMarginLeft};"` : ""
      }><span class="poin-marker">${escapeHtml(
        parsed.marker
      )}</span><span class="poin-content">${renderFormattedHtmlText(parsed.content)}</span></p>`;
    }
  }
  return `<p${torCtx.hasUpperRoman ? ' style="margin-left:1.65rem;"' : ""}>${renderFormattedHtmlText(pText)}</p>`;
}

export function recordToSuratDinasHtmlInput(record: SuratKeluarRecord): SuratDinasHtmlInput {
  const payload = record.document_payload || {};
  const tpl = String(payload.templateType || record.template_type || "surat_dinas");
  return {
    templateType: tpl,
    nomor: String(payload.nomor || record.no_surat || "-"),
    kotaTanggal: String(payload.kotaTanggal || formatIsoDateToIndo(record.tanggal_surat)),
    sifat: String(payload.sifat || record.sifat || "Biasa"),
    lampiran: String(payload.lampiran || record.lampiran || "-"),
    perihal: String(payload.perihal || record.perihal || "-"),
    tujuanKepada: String(payload.tujuanKepada || record.tujuan_surat || "-"),
    tujuanDi: String(payload.tujuanDi || "Samarinda"),
    yth: String(payload.yth || record.tujuan_surat || "-"),
    ythList: Array.isArray(payload.ythList) ? payload.ythList : undefined,
    dari: String(payload.dari || "Kepala Balai KSDA Kalimantan Timur"),
    paragraf: Array.isArray(payload.paragraf) ? payload.paragraf : [],
    jabatanPenandatangan: payload.jabatanPenandatangan
      ? String(payload.jabatanPenandatangan)
      : DEFAULT_KEPALA_BALAI.jabatan,
    namaPenandatangan: payload.namaPenandatangan
      ? String(payload.namaPenandatangan)
      : DEFAULT_KEPALA_BALAI.nama,
    nipPenandatangan:
      payload.nipPenandatangan !== undefined && payload.nipPenandatangan !== null
        ? String(payload.nipPenandatangan)
        : DEFAULT_KEPALA_BALAI.nip,
    tembusan: Array.isArray(payload.tembusan) ? payload.tembusan : [],
    lampiranPage:
      payload.lampiranPage && typeof payload.lampiranPage === "object"
        ? (payload.lampiranPage as LampiranPageData)
        : null,
  };
}

export function buildSuratDinasFilename(
  data: Pick<SuratDinasHtmlInput, "nomor" | "templateType" | "perihal">,
  ext: "pdf" | "doc"
): string {
  const tplLabel = getTemplateLabel(data.templateType || "surat_dinas");
  const rawNomor = (data.nomor || "").trim();
  const cleanNomor = rawNomor && rawNomor !== "${nomor_naskah}" ? rawNomor : "Nomor_Srikandi";
  const shortHal = (data.perihal || "").trim().slice(0, 48);
  const rawName = [tplLabel, cleanNomor, shortHal].filter(Boolean).join("_") + `.${ext}`;
  return sanitizeDocumentFilename(rawName, `naskah_dinas.${ext}`, "_");
}

function filterPrintableParagraf(raw?: unknown[]): unknown[] {
  return Array.isArray(raw)
    ? raw.filter((p) => (typeof p === "string" ? p.trim().length > 0 : Boolean(p)))
    : [];
}

export function buildSuratDinasWebHtml(data: SuratDinasHtmlInput, scale?: number): string {
  const tpl = data.templateType || "surat_dinas";
  const isInternalDoc = tpl === "nota_dinas" || tpl === "memorandum";
  const nomorText = (data.nomor || "-").trim() || "-";
  const nomorClass =
    nomorText.length > 52
      ? "pkpknl-meta-nomor-extra-long"
      : nomorText.length > 40
      ? "pkpknl-meta-nomor-long"
      : "";
  const kotaTanggal = (data.kotaTanggal || getTodayIndoDate()).trim();
  const sifat = (data.sifat || "Biasa").trim();
  const lampiran = (data.lampiran || "-").trim() || "-";
  const perihal = (data.perihal || "-").trim() || "-";
  const cleanTujuanDi = (data.tujuanDi || "Samarinda").replace(/^di\s*[-–—]?\s*/i, "") || "Samarinda";
  const ythListFormatted =
    Array.isArray(data.ythList) && data.ythList.length > 0 ? formatYthListValue(data.ythList) : "";
  const ythValue = (data.yth || ythListFormatted || "-").trim();
  const dariValue = (data.dari || "Kepala Balai KSDA Kalimantan Timur").trim();

  const rawParagraf = filterPrintableParagraf(data.paragraf);
  const bodyParagrafHtml =
    rawParagraf.length > 1
      ? rawParagraf
          .slice(0, -1)
          .map((item, idx) => renderSingleParagrafHtml(item, idx, rawParagraf))
          .join("")
      : rawParagraf.length === 0
      ? `<p class="empty-note">Ketik isi naskah dinas di formulir...</p>`
      : "";
  const closingParagrafHtml =
    rawParagraf.length > 0
      ? `<div class="pkpknl-body">${renderSingleParagrafHtml(
          rawParagraf[rawParagraf.length - 1],
          rawParagraf.length - 1,
          rawParagraf
        )}</div>`
      : "";

  const tembusanItems = Array.isArray(data.tembusan)
    ? data.tembusan
        .map((t) => (typeof t === "string" ? t.trim() : String(t?.text || "").trim()))
        .filter(Boolean)
    : [];
  const tembusanHtml =
    tembusanItems.length > 0
      ? `<div class="pkpknl-tembusan"><p class="pkpknl-tembusan-title">Tembusan:</p>${tembusanItems
          .map(
            (text, idx) =>
              `<div class="pkpknl-tembusan-item${
                tembusanItems.length === 1 ? " single-item" : ""
              }">${tembusanItems.length > 1 ? `<span>${idx + 1}.</span>` : ""}<span>${renderFormattedHtmlText(
                text
              )}</span></div>`
          )
          .join("")}</div>`
      : "";

  const namaTtd = (data.namaPenandatangan || DEFAULT_KEPALA_BALAI.nama).trim();
  const nipTtd =
    data.nipPenandatangan !== undefined && data.nipPenandatangan !== null
      ? String(data.nipPenandatangan).trim()
      : DEFAULT_KEPALA_BALAI.nip;
  const jabatanTtd = (data.jabatanPenandatangan || DEFAULT_KEPALA_BALAI.jabatan).trim();

  const renderTtdBlockHtml = (extraClass = "") => `
    <div class="pkpknl-ttd${extraClass ? ` ${extraClass}` : ""}">
      ${!isInternalDoc ? `<p>${escapeHtml(jabatanTtd)}</p>` : ""}
      <div class="pkpknl-ttd-placeholder">\${ttd_pengirim}</div>
      <p class="pkpknl-ttd-name">${escapeHtml(namaTtd || DEFAULT_KEPALA_BALAI.nama)}</p>
      ${nipTtd ? `<p>${escapeHtml(formatWebNipLabel(nipTtd))} ${escapeHtml(nipTtd)}</p>` : ""}
    </div>
  `;

  const headerMetaHtml = isInternalDoc
    ? `
      <div class="nota-dinas-wrap">
        <div class="nota-dinas-title-block">
          <h2 class="nota-dinas-title">${tpl === "nota_dinas" ? "NOTA DINAS" : "MEMORANDUM"}</h2>
          <p class="nota-dinas-nomor-p">
            <span class="nota-dinas-nomor-wrapper">${
              tpl === "nota_dinas" ? "Nomor: " : "NOMOR : "
            }${escapeHtml(nomorText)}</span>
          </p>
        </div>
        <div class="nota-dinas-meta">
          <div class="nd-row nd-row-top">
            <span class="nd-lbl">Yth.</span>
            <span class="nd-col">:</span>
            <span class="nd-val-pre">${renderFormattedHtmlText(ythValue)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Dari</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(dariValue)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Hal</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${renderFormattedHtmlText(perihal)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Lampiran</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(lampiran)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Tanggal</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(kotaTanggal)}</span>
          </div>
        </div>
      </div>
    `
    : `
      <div class="pkpknl-meta-container">
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Nomor</span>
            <span class="pkpknl-meta-colon">:</span>
            <span class="pkpknl-meta-nomor ${nomorClass}">${escapeHtml(nomorText)}</span>
          </div>
          <div class="pkpknl-meta-tanggal">${escapeHtml(kotaTanggal)}</div>
        </div>
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Sifat</span>
            <span class="pkpknl-meta-colon">:</span>
            <span>${escapeHtml(sifat)}</span>
          </div>
        </div>
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Lampiran</span>
            <span class="pkpknl-meta-colon">:</span>
            <span>${escapeHtml(lampiran)}</span>
          </div>
        </div>
      </div>
      <div class="pkpknl-perihal-full">
        <span class="pkpknl-meta-label">Perihal</span>
        <span class="pkpknl-meta-colon">:</span>
        <span class="pkpknl-perihal-content">${renderFormattedHtmlText(perihal)}</span>
      </div>
      <div class="pkpknl-yth">
        <p>Yth. ${renderFormattedHtmlText(data.tujuanKepada || "-")}</p>
        <p>Di -</p>
        <p class="pkpknl-yth-tempat">${renderFormattedHtmlText(cleanTujuanDi)}</p>
      </div>
    `;

  const lampiranPage = data.lampiranPage;
  const lampiranItems = filterPrintableParagraf(lampiranPage?.paragraf);
  const isLampiranLandscape = lampiranPage?.orientation === "landscape";
  const lampiranHtml = lampiranPage?.enabled
    ? `
      <div class="surat-dinas-print-root pkpknl-lampiran-page ${
        isLampiranLandscape ? "pkpknl-lampiran-landscape" : "pkpknl-lampiran-portrait"
      }" data-orientation="${isLampiranLandscape ? "landscape" : "portrait"}">
        <div class="pkpknl-lampiran-meta-wrap">
          <div class="pkpknl-lampiran-meta">
            <p class="pkpknl-lampiran-header-title">${renderFormattedHtmlText(
              (lampiranPage.headerTitle || "").trim() || getDefaultLampiranHeaderTitle(tpl)
            )}</p>
            <table class="pkpknl-lampiran-meta-table">
              <tbody>
                <tr>
                  <td class="pkpknl-lampiran-meta-label">Nomor</td>
                  <td class="pkpknl-lampiran-meta-colon">:</td>
                  <td class="pkpknl-lampiran-meta-val">${escapeHtml(nomorText)}</td>
                </tr>
                <tr>
                  <td class="pkpknl-lampiran-meta-label">Tanggal</td>
                  <td class="pkpknl-lampiran-meta-colon">:</td>
                  <td class="pkpknl-lampiran-meta-val">${escapeHtml(kotaTanggal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        ${
          lampiranPage.bodyTitle?.trim()
            ? `<p class="pkpknl-lampiran-title">${renderFormattedHtmlText(lampiranPage.bodyTitle.trim())}</p>`
            : ""
        }
        <div class="pkpknl-body">
          ${
            lampiranItems.length > 0
              ? lampiranItems.map((item, idx) => renderSingleParagrafHtml(item, idx, lampiranItems)).join("")
              : `<p class="empty-note">Ketik isi lampiran di tab Lampiran...</p>`
          }
        </div>
        ${
          lampiranPage.showSignature
            ? `<div style="display:block;break-inside:avoid;page-break-inside:avoid;">${renderTtdBlockHtml(
                "pkpknl-lampiran-ttd"
              )}</div>`
            : ""
        }
      </div>
    `
    : "";

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.35, maximum-scale=3.0, user-scalable=yes" />
  <title>Naskah Dinas Resmi Permen Kehutanan</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    @page :first { margin: 0; }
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
      font-family: Arial, Helvetica, sans-serif;
    }
    .page-wrapper {
      padding: 12px 6px 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      width: 100%;
    }
    .surat-dinas-print-root {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11pt;
      line-height: 1.35;
      color: #000000;
      text-align: justify;
    }
    .surat-dinas-print-root p, .surat-dinas-print-root h2 { margin: 0; padding: 0; }
    .surat-dinas-print-root table { width: 100%; border-collapse: collapse; }
    .pkpknl-page {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      padding: 0 0 1.5cm 0;
      background: #ffffff;
      box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    }
    .pkpknl-lampiran-page {
      margin: 0 auto;
      padding: 2.0cm 1.55cm 2.0cm 2.0cm;
      background: #ffffff;
      box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    }
    .pkpknl-lampiran-portrait { width: 210mm; min-height: 297mm; }
    .pkpknl-lampiran-landscape { width: 297mm; min-height: 210mm; }
    .pkpknl-lampiran-meta-wrap { width: 100%; display: flex; justify-content: flex-end; margin-bottom: 14px; }
    .pkpknl-lampiran-meta { min-width: 8.8cm; max-width: 11.5cm; text-align: left; font-size: 11pt; line-height: 1.35; }
    .pkpknl-lampiran-header-title { margin: 0 0 2px 0; font-weight: normal; text-align: left; }
    .pkpknl-lampiran-meta-table { width: auto !important; border-collapse: collapse; table-layout: auto; }
    .pkpknl-lampiran-meta-table td { padding: 1px 0; vertical-align: top; font-size: 11pt; line-height: 1.35; border: none; text-align: left; }
    .pkpknl-lampiran-meta-label { width: 20mm; white-space: nowrap; }
    .pkpknl-lampiran-meta-colon { width: 4mm; text-align: center !important; }
    .pkpknl-lampiran-meta-val { padding-left: 3px !important; white-space: pre-wrap; }
    .pkpknl-lampiran-title { text-align: center !important; font-weight: bold !important; font-size: 11.5pt; line-height: 1.35; margin: 10px 0 12px 0 !important; }
    .kop-surat, .pkpknl-kop {
      width: 210mm !important;
      margin: 2.5mm auto 4mm auto !important;
      text-align: center !important;
    }
    .kop-surat img, .pkpknl-kop img {
      width: 188mm !important;
      max-width: 188mm !important;
      height: auto !important;
      display: block !important;
      margin: 0 auto !important;
    }
    .surat-content {
      width: 210mm !important;
      margin: 0 auto !important;
      padding: 0 1.55cm 0 2.0cm !important;
      box-sizing: border-box !important;
    }
    .pkpknl-main-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-main-table > thead { display: none; }
    .pkpknl-main-table > thead td { height: 0; padding: 0; border: none; }
    .pkpknl-main-table > tfoot { display: table-footer-group; height: 25mm; }
    .pkpknl-main-table > tfoot td { height: 25mm; vertical-align: bottom; border: none; padding: 0 1.55cm 4mm 2.0cm; }
    .pkpknl-footer-bsre {
      margin-top: 2rem;
      padding-top: 0.5rem;
      border-top: 1px solid #cbd5e1;
      font-size: 7.5pt;
      color: #64748b;
      font-style: italic;
      line-height: 1.35;
      text-align: center;
    }

    /* Header Nota Dinas & Memorandum */
    .nota-dinas-wrap { width: 100%; margin-top: 16px; }
    .nota-dinas-title-block { text-align: center; margin-bottom: 12px; }
    .nota-dinas-title {
      font-weight: bold;
      font-size: 12pt;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      line-height: 1.35;
      text-align: center;
    }
    .nota-dinas-nomor-p { font-size: 11pt; font-weight: normal; line-height: 1.35; margin-top: 2px; text-align: center; }
    .nota-dinas-nomor-wrapper { display: inline-block; min-width: 78mm; text-align: left; }
    .nota-dinas-meta { width: 100%; margin: 8px 0 8px; padding-bottom: 4px; font-size: 11pt; line-height: 1.35 !important; }
    .nd-row { display: flex; align-items: baseline; margin-bottom: 2px; line-height: 1.35; }
    .nd-row-top { align-items: flex-start; }
    .nd-lbl { width: 24mm; flex-shrink: 0; font-weight: normal; }
    .nd-col { width: 4mm; text-align: center; flex-shrink: 0; }
    .nd-val { flex: 1; }
    .nd-val-pre { flex: 1; white-space: pre-line; line-height: 1.5; }

    /* Header Surat Dinas */
    .pkpknl-meta-container { width: 100%; margin: 14px 0 0; line-height: 1.25; }
    .pkpknl-meta-row { width: 100%; margin: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 6mm; line-height: 1.25; }
    .pkpknl-meta-field { display: flex; align-items: baseline; min-width: 0; line-height: 1.25; }
    .pkpknl-meta-label { width: 21mm; flex-shrink: 0; }
    .pkpknl-meta-colon { width: 4mm; text-align: center; flex-shrink: 0; }
    .pkpknl-meta-nomor { white-space: pre !important; }
    .pkpknl-meta-nomor-long { font-size: 10pt !important; letter-spacing: -0.2px; }
    .pkpknl-meta-nomor-extra-long { font-size: 9.5pt !important; letter-spacing: -0.3px; }
    .pkpknl-meta-tanggal { text-align: right; white-space: nowrap; flex-shrink: 0; margin-left: auto; line-height: 1.25; }
    .pkpknl-perihal-full { width: 100%; margin: 0; display: flex; align-items: baseline; line-height: 1.25; }
    .pkpknl-perihal-content { flex: 1; min-width: 0; text-align: justify; text-justify: inter-word; line-height: 1.25; }
    .pkpknl-yth { width: 100%; margin: 18px 0 0; line-height: 1.4; }
    .pkpknl-yth-tempat { padding-left: 1.25rem; }

    /* Body Paragraf */
    .pkpknl-body { width: 100%; margin: 10px 0 0; text-align: justify; text-justify: inter-word; }
    .pkpknl-body p { margin-bottom: 0.4rem; text-indent: 2.5em; line-height: 1.35; }
    .pkpknl-body p.empty-note { color: #94a3b8; font-style: italic; text-indent: 0; }
    .pkpknl-body p.poin-item {
      display: flex !important;
      align-items: flex-start !important;
      margin-bottom: 0.25rem !important;
      line-height: 1.35 !important;
      text-align: justify !important;
      text-indent: 0 !important;
    }
    .pkpknl-body p.poin-item .poin-marker { display: inline-block; flex-shrink: 0; text-align: left; line-height: 1.35; }
    .pkpknl-body p.poin-item .poin-content { flex: 1 1 0%; min-width: 0; text-align: justify; text-justify: inter-word; line-height: 1.35; }
    .pkpknl-body p.poin-level-1 { margin-left: 0; margin-bottom: 0.35rem !important; }
    .pkpknl-body p.poin-level-1 .poin-marker { width: 1.35rem !important; }
    .pkpknl-body p.poin-level-2 { margin-left: 1.35rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-2 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-3 { margin-left: 2.45rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-3 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-4 { margin-left: 3.55rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-4 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-5 { margin-left: 0; margin-top: 0.45rem; margin-bottom: 0.2rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-5:first-child { margin-top: 0; }
    .pkpknl-body p.poin-level-5 .poin-marker { width: 1.65rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-5 .poin-content { font-weight: bold !important; }
    .pkpknl-body p.poin-level-6 { margin-left: 0; margin-top: 0.25rem; margin-bottom: 0.15rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-6 .poin-marker { width: 1.25rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-6 .poin-content { font-weight: bold !important; }

    .pkpknl-rincian-wrap { margin: 0.25rem 0 0.55rem 2.5em; }
    .pkpknl-rincian-wrap.rincian-indent-1 { margin-left: 1.35rem; }
    .pkpknl-rincian-wrap.rincian-indent-2 { margin-left: 2.45rem; }
    .pkpknl-rincian-wrap.rincian-indent-3 { margin-left: 3.55rem; }
    .pkpknl-rincian-wrap.rincian-indent-4 { margin-left: 4.65rem; }
    .pkpknl-rincian-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-rincian-table td { vertical-align: top; padding: 1.5px 0; font-size: 11pt; line-height: 1.35; text-align: left; }
    .pkpknl-rincian-label { width: 28mm; padding-right: 4px !important; white-space: nowrap; }
    .pkpknl-rincian-colon { width: 4mm; text-align: center !important; }
    .pkpknl-rincian-value { padding-left: 4px !important; white-space: pre-line; word-break: break-word; }

    .pkpknl-table-wrap { margin: 0.45rem 0 0.65rem 0; }
    .pkpknl-table-wrap.table-indent-1 { margin-left: 1.35rem; }
    .pkpknl-table-wrap.table-indent-2 { margin-left: 2.45rem; }
    .pkpknl-table-wrap.table-indent-3 { margin-left: 3.55rem; }
    .pkpknl-table-wrap.table-indent-4 { margin-left: 4.65rem; }
    .pkpknl-body-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-body-table th, .pkpknl-body-table td {
      border: 1px solid #000000 !important;
      padding: 5px 7px !important;
      font-size: 11pt;
      line-height: 1.35;
      color: #000000;
      vertical-align: top;
      word-break: break-word;
    }
    .pkpknl-body-table th { background-color: #f3f4f6 !important; font-weight: bold; text-align: center; vertical-align: middle; }
    .pkpknl-body-table tr.pkpknl-table-col-numbers th { background-color: #f8fafc !important; font-weight: normal; font-size: 9.5pt; padding: 2px 6px !important; }
    .pkpknl-body-table td.pkpknl-table-section-cell { background-color: #f3f4f6 !important; text-align: center !important; }
    .pkpknl-body-table th.pkpknl-table-col-no, .pkpknl-body-table td.pkpknl-table-col-no { text-align: center !important; }

    /* Signature & Tembusan */
    .penutup-ttd-group { display: block !important; break-inside: avoid !important; page-break-inside: avoid !important; margin-top: 1rem; }
    .pkpknl-ttd { width: 20rem; margin: 1rem 0 0 auto; text-align: left; break-inside: avoid; page-break-inside: avoid; }
    .pkpknl-ttd p { margin: 0; padding: 0; line-height: 1.25; }
    .pkpknl-ttd .pkpknl-ttd-placeholder {
      box-sizing: border-box;
      height: 105px;
      display: flex;
      align-items: flex-start;
      text-align: left;
      padding-top: 34px;
      padding-left: 1.35cm;
      margin-top: 14px;
      margin-bottom: 0;
      color: #94a3b8;
      font-size: 9pt;
    }
    .pkpknl-ttd .pkpknl-ttd-name { font-weight: bold; }
    .pkpknl-tembusan { width: 100%; margin: 0.8rem 0 0; font-size: 11pt; line-height: 1.35; }
    .pkpknl-tembusan-title { font-weight: normal; margin-bottom: 0.2rem; }
    .pkpknl-tembusan-item { display: grid; grid-template-columns: 7mm minmax(0, 1fr); line-height: 1.4; }
    .pkpknl-tembusan-item.single-item { display: block; }

    @media screen and (max-width: 820px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.92; } .pkpknl-lampiran-landscape { zoom: 0.65; } }
    @media screen and (max-width: 740px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.82; } .pkpknl-lampiran-landscape { zoom: 0.58; } }
    @media screen and (max-width: 640px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.72; } .pkpknl-lampiran-landscape { zoom: 0.51; } }
    @media screen and (max-width: 560px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.62; } .pkpknl-lampiran-landscape { zoom: 0.44; } }
    @media screen and (max-width: 480px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.53; } .pkpknl-lampiran-landscape { zoom: 0.37; } }
    @media screen and (max-width: 430px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.48; } .pkpknl-lampiran-landscape { zoom: 0.34; } }
    @media screen and (max-width: 390px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.44; } .pkpknl-lampiran-landscape { zoom: 0.31; } }
    @media screen and (max-width: 350px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.39; } .pkpknl-lampiran-landscape { zoom: 0.27; } }
    ${
      scale && scale < 1
        ? `@media screen {
            .pkpknl-page, .pkpknl-lampiran-portrait { zoom: ${scale}; }
            .pkpknl-lampiran-landscape { zoom: ${Number(Math.max(0.24, scale * (210 / 297)).toFixed(4))}; }
          }`
        : ""
    }

    @media print {
      @page { size: A4 portrait; margin: 0; }
      @page :first { margin: 0; }
      @page lampiranPortrait { size: A4 portrait; margin: 20mm 15.5mm 20mm 20mm; }
      @page lampiranLandscape { size: A4 landscape; margin: 18mm 15.5mm 18mm 20mm; }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        display: block !important;
      }
      .page-wrapper { padding: 0 !important; display: block !important; }
      .pkpknl-page {
        zoom: 1 !important;
        box-shadow: none !important;
        border: none !important;
        margin: 0 auto !important;
        min-height: auto !important;
        padding: 0 !important;
      }
      .pkpknl-lampiran-page {
        zoom: 1 !important;
        box-shadow: none !important;
        border: none !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        min-height: auto !important;
        break-before: page !important;
        page-break-before: always !important;
      }
      .pkpknl-lampiran-portrait { page: lampiranPortrait; }
      .pkpknl-lampiran-landscape { page: lampiranLandscape; }
      .kop-surat, .pkpknl-kop {
        width: 210mm !important;
        margin: -7.5mm auto 4mm auto !important;
        text-align: center !important;
      }
      .pkpknl-main-table > thead { display: table-header-group !important; }
      .pkpknl-main-table > thead td { height: 10mm !important; padding: 0 !important; border: none !important; }
      .pkpknl-main-table > tfoot { display: table-footer-group !important; height: 10mm !important; }
      .pkpknl-main-table > tfoot td { height: 10mm !important; padding: 0 !important; border: none !important; }
      .pkpknl-footer-bsre { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="page-wrapper">
    <div class="surat-dinas-print-root pkpknl-page">
      <table class="pkpknl-main-table">
        <colgroup><col style="width: 100%;" /></colgroup>
        <thead><tr><td></td></tr></thead>
        <tfoot>
          <tr>
            <td>
              <div class="pkpknl-footer-bsre">
                <p>Dokumen ini telah ditandatangani secara elektronik menggunakan sertifikat elektronik</p>
                <p>yang diterbitkan oleh Balai Besar Sertifikasi Elektronik (BSrE), Badan Siber dan Sandi Negara (BSSN).</p>
              </div>
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td style="vertical-align: top;">
              <div class="kop-surat pkpknl-kop">
                <img src="${KOP_BKSDA_ALAMAT_BASE64}" alt="Kop Surat" />
              </div>
              <div class="surat-content">
                ${headerMetaHtml}
                ${
                  bodyParagrafHtml
                    ? `<div class="pkpknl-body">${bodyParagrafHtml}</div>`
                    : ""
                }
                <div class="penutup-ttd-group">
                  ${closingParagrafHtml}
                  ${renderTtdBlockHtml()}
                  ${tembusanHtml}
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    ${lampiranHtml}
  </div>
</body>
</html>`;
}

// ponytail: direct table-layout MS Word MHTML generator (no DOM parser in React Native; swap to OOXML builder if native .docx is ever required).
function renderWordParagrafHtml(item: unknown, idx = 0, list: unknown[] = [item]): string {
  const torCtx = walkTorContext(list, idx);
  const torBasePt = (torCtx.hasUpperRoman ? 20 : 0) + (torCtx.hasUpperLetter ? 15 : 0);
  const subIndentPt = [0, 16, 30, 44, 58];

  if (item && typeof item === "object") {
    const obj = item as Record<string, any>;
    if (obj.type === "rincian" && Array.isArray(obj.items)) {
      const prevLvl = getPrevTextPointLevel(list, idx);
      const rincianLeftPt =
        prevLvl === 5 || prevLvl === 6
          ? torBasePt
          : prevLvl >= 1 && prevLvl <= 4
          ? subIndentPt[prevLvl] + torBasePt
          : torCtx.hasUpperRoman
          ? 48
          : 28;
      const rows = obj.items
        .map(
          (row: any) =>
            `<tr>
              <td style="width:28mm;vertical-align:top;padding:1pt 4pt 1pt 0;">${renderFormattedHtmlText(row?.label || "")}</td>
              <td style="width:4mm;vertical-align:top;text-align:center;padding:1pt 0;">:</td>
              <td style="vertical-align:top;padding:1pt 0 1pt 4pt;">${renderFormattedHtmlText(row?.value || "").replace(/\n/g, "<br/>")}</td>
            </tr>`
        )
        .join("");
      return `<table style="width:auto;border-collapse:collapse;margin:3pt 0 6pt ${rincianLeftPt}pt;"><tbody>${rows}</tbody></table>`;
    }
    if (obj.type === "table" && Array.isArray(obj.headers) && Array.isArray(obj.rows)) {
      const tbl = obj as ParagrafTableBlock;
      const prevLvl = getPrevTextPointLevel(list, idx);
      const tableLeftPt =
        prevLvl === 5 || prevLvl === 6
          ? torBasePt
          : prevLvl >= 1 && prevLvl <= 4
          ? subIndentPt[prevLvl] + torBasePt
          : torCtx.hasUpperRoman
          ? 20
          : 0;
      const colWidths = getNormalizedTableColWidths(tbl);
      const colgroup = `<colgroup>${colWidths.map((w) => `<col style="width:${w}%;" />`).join("")}</colgroup>`;
      const ths = tbl.headers
        .map(
          (h) =>
            `<th style="border:1px solid #000000;background:#f3f4f6;padding:4pt 6pt;text-align:center;font-weight:bold;vertical-align:middle;">${renderFormattedHtmlText(
              String(h || "")
            )}</th>`
        )
        .join("");
      const colNums = tbl.showColumnNumbers
        ? `<tr>${tbl.headers
            .map(
              (_, ci) =>
                `<th style="border:1px solid #000000;background:#f8fafc;padding:2pt 6pt;text-align:center;font-weight:normal;font-size:9.5pt;">${
                  ci + 1
                }</th>`
            )
            .join("")}</tr>`
        : "";
      const trs = tbl.rows
        .map((r) => {
          if (isTableSectionRow(r)) {
            return `<tr><td colspan="${tbl.headers.length}" style="border:1px solid #000000;background:#f3f4f6;padding:4pt 6pt;text-align:center;">${renderFormattedHtmlText(
              String(r.text || "")
            )}</td></tr>`;
          }
          const { cells, spans } = getTableRowCellsAndSpans(r, tbl.headers.length);
          return `<tr>${tbl.headers
            .map((h, ci) => {
              const span = spans[ci] ?? 1;
              if (span <= 0) return "";
              const colspanAttr = span > 1 ? ` colspan="${span}"` : "";
              const align = ci === 0 && isNoColumnHeader(h) && span === 1 ? "text-align:center;" : "";
              return `<td${colspanAttr} style="border:1px solid #000000;padding:4pt 6pt;vertical-align:top;${align}">${renderFormattedHtmlText(
                String(cells[ci] ?? "")
              )}</td>`;
            })
            .join("")}</tr>`;
        })
        .join("");
      return `<div style="margin:5pt 0 8pt ${tableLeftPt}pt;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;">${colgroup}<thead><tr>${ths}</tr>${colNums}</thead><tbody>${trs}</tbody></table></div>`;
    }
    return "";
  }

  const text = typeof item === "string" ? item : "";
  const lvl = torCtx.targetLevel;
  if (lvl > 0) {
    const parsed = splitPointMarker(text);
    if (parsed) {
      const indentByLevel: Record<number, { leftPt: number; markerW: string; bold: boolean }> = {
        1: { leftPt: torBasePt, markerW: "16pt", bold: false },
        2: { leftPt: subIndentPt[1] + torBasePt, markerW: "14pt", bold: false },
        3: { leftPt: subIndentPt[2] + torBasePt, markerW: "14pt", bold: false },
        4: { leftPt: subIndentPt[3] + torBasePt, markerW: "14pt", bold: false },
        5: { leftPt: 0, markerW: "20pt", bold: true },
        6: { leftPt: torCtx.hasUpperRoman ? 20 : 0, markerW: "15pt", bold: true },
      };
      const cfg = indentByLevel[lvl] || indentByLevel[1];
      const weight = cfg.bold ? "font-weight:bold;" : "";
      return `<table style="width:100%;border-collapse:collapse;margin:0 0 3pt ${cfg.leftPt}pt;${weight}">
        <tr>
          <td style="width:${cfg.markerW};vertical-align:top;padding:0;${weight}">${escapeHtml(parsed.marker)}</td>
          <td style="vertical-align:top;text-align:justify;padding:0;line-height:135%;${weight}">${renderFormattedHtmlText(
            parsed.content
          )}</td>
        </tr>
      </table>`;
    }
  }
  const plainMarginLeft = torCtx.hasUpperRoman ? "20pt" : "0";
  return `<p style="margin:0 0 5pt ${plainMarginLeft};text-indent:2.5em;text-align:justify;line-height:135%;">${renderFormattedHtmlText(
    text
  )}</p>`;
}

export function buildSuratDinasWordMhtml(data: SuratDinasHtmlInput): string {
  const tpl = data.templateType || "surat_dinas";
  const isInternalDoc = tpl === "nota_dinas" || tpl === "memorandum";
  const nomorText = (data.nomor || "-").trim() || "-";
  const kotaTanggal = (data.kotaTanggal || getTodayIndoDate()).trim();
  const sifat = (data.sifat || "Biasa").trim();
  const lampiran = (data.lampiran || "-").trim() || "-";
  const perihal = (data.perihal || "-").trim() || "-";
  const cleanTujuanDi = (data.tujuanDi || "Samarinda").replace(/^di\s*[-–—]?\s*/i, "") || "Samarinda";
  const ythListFormatted =
    Array.isArray(data.ythList) && data.ythList.length > 0 ? formatYthListValue(data.ythList) : "";
  const ythValue = (data.yth || ythListFormatted || "-").trim();
  const dariValue = (data.dari || "Kepala Balai KSDA Kalimantan Timur").trim();

  const rawParagraf = filterPrintableParagraf(data.paragraf);
  const bodyHtml = rawParagraf
    .map((item, idx) => renderWordParagrafHtml(item, idx, rawParagraf))
    .join("");

  const namaTtd = (data.namaPenandatangan || DEFAULT_KEPALA_BALAI.nama).trim();
  const nipTtd =
    data.nipPenandatangan !== undefined && data.nipPenandatangan !== null
      ? String(data.nipPenandatangan).trim()
      : DEFAULT_KEPALA_BALAI.nip;
  const jabatanTtd = (data.jabatanPenandatangan || DEFAULT_KEPALA_BALAI.jabatan).trim();

  const renderWordTtdTable = () => `
    <table style="width:100%;border-collapse:collapse;margin-top:14pt;">
      <tr>
        <td style="width:46%;"></td>
        <td style="width:54%;vertical-align:top;text-align:left;">
          ${!isInternalDoc ? `<p style="margin:0;line-height:125%;">${escapeHtml(jabatanTtd)}</p>` : ""}
          <p style="margin:26pt 0 26pt 28pt;color:#94a3b8;font-size:9pt;">\${ttd_pengirim}</p>
          <p style="margin:0;font-weight:bold;line-height:125%;">${escapeHtml(namaTtd || DEFAULT_KEPALA_BALAI.nama)}</p>
          ${
            nipTtd
              ? `<p style="margin:0;line-height:125%;">${escapeHtml(formatWebNipLabel(nipTtd))} ${escapeHtml(nipTtd)}</p>`
              : ""
          }
        </td>
      </tr>
    </table>
  `;

  const tembusanItems = Array.isArray(data.tembusan)
    ? data.tembusan
        .map((t) => (typeof t === "string" ? t.trim() : String(t?.text || "").trim()))
        .filter(Boolean)
    : [];
  const tembusanWordHtml =
    tembusanItems.length > 0
      ? `<div style="margin-top:10pt;">
          <p style="margin:0 0 3pt 0;">Tembusan:</p>
          <table style="width:100%;border-collapse:collapse;">
            ${tembusanItems
              .map((text, idx) =>
                tembusanItems.length > 1
                  ? `<tr><td style="width:18pt;vertical-align:top;">${idx + 1}.</td><td style="vertical-align:top;">${renderFormattedHtmlText(
                      text
                    )}</td></tr>`
                  : `<tr><td>${renderFormattedHtmlText(text)}</td></tr>`
              )
              .join("")}
          </table>
        </div>`
      : "";

  const headerWordHtml = isInternalDoc
    ? `
      <div style="text-align:center;margin-top:10pt;margin-bottom:10pt;">
        <h2 style="margin:0;font-size:12pt;font-weight:bold;text-transform:uppercase;">${
          tpl === "nota_dinas" ? "NOTA DINAS" : "MEMORANDUM"
        }</h2>
        <p style="margin:2pt 0 0 0;text-align:center;">${
          tpl === "nota_dinas" ? "Nomor: " : "NOMOR : "
        }${escapeHtml(nomorText)}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:8pt;">
        <tr><td style="width:24mm;vertical-align:top;">Yth.</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${renderFormattedHtmlText(
          ythValue
        ).replace(/\n/g, "<br/>")}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Dari</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          dariValue
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Hal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;text-align:justify;">${renderFormattedHtmlText(
          perihal
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Lampiran</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          lampiran
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Tanggal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          kotaTanggal
        )}</td></tr>
      </table>
    `
    : `
      <table style="width:100%;border-collapse:collapse;margin-top:10pt;">
        <tr>
          <td style="width:21mm;vertical-align:top;">Nomor</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td style="vertical-align:top;">${escapeHtml(nomorText)}</td>
          <td style="width:42mm;text-align:right;vertical-align:top;white-space:nowrap;">${escapeHtml(
            kotaTanggal
          )}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Sifat</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;">${escapeHtml(sifat)}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Lampiran</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;">${escapeHtml(lampiran)}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Perihal</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;text-align:justify;">${renderFormattedHtmlText(perihal)}</td>
        </tr>
      </table>
      <div style="margin:14pt 0 10pt 0;line-height:140%;">
        <p style="margin:0;">Yth. ${renderFormattedHtmlText(data.tujuanKepada || "-")}</p>
        <p style="margin:0;">Di -</p>
        <p style="margin:0 0 0 14pt;">${renderFormattedHtmlText(cleanTujuanDi)}</p>
      </div>
    `;

  const lampiranPage = data.lampiranPage;
  const lampiranItems = filterPrintableParagraf(lampiranPage?.paragraf);
  const isLampiranLandscape = lampiranPage?.orientation === "landscape";
  const lampiranSectionHtml = lampiranPage?.enabled
    ? `
      <table style="width:100%;border-collapse:collapse;margin-bottom:10pt;">
        <tr>
          <td style="width:50%;"></td>
          <td style="width:50%;vertical-align:top;text-align:left;">
            <p style="margin:0 0 2pt 0;">${renderFormattedHtmlText(
              (lampiranPage.headerTitle || "").trim() || getDefaultLampiranHeaderTitle(tpl)
            )}</p>
            <table style="width:auto;border-collapse:collapse;">
              <tr><td style="width:20mm;vertical-align:top;">Nomor</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
                nomorText
              )}</td></tr>
              <tr><td style="width:20mm;vertical-align:top;">Tanggal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
                kotaTanggal
              )}</td></tr>
            </table>
          </td>
        </tr>
      </table>
      ${
        lampiranPage.bodyTitle?.trim()
          ? `<p style="text-align:center;font-weight:bold;font-size:11.5pt;margin:8pt 0 10pt 0;">${renderFormattedHtmlText(
              lampiranPage.bodyTitle.trim()
            )}</p>`
          : ""
      }
      ${lampiranItems.map((item, idx) => renderWordParagrafHtml(item, idx, lampiranItems)).join("")}
      ${lampiranPage.showSignature ? renderWordTtdTable() : ""}
    `
    : "";

  const docTitle = buildSuratDinasFilename(data, "doc").replace(/\.doc$/, "");
  const boundary = "----=_NextPart_SuratDinas_BKSDA";

  return `MIME-Version: 1.0
Content-Type: multipart/related; boundary="${boundary}"

--${boundary}
Content-Location: file:///C:/document.htm
Content-Type: text/html; charset="utf-8"

<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(docTitle)}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    @page Section1 {
      size: 210mm 297mm;
      margin: 3.8cm 1.55cm 2.0cm 2.0cm;
      mso-header-margin: 0.8cm;
      mso-title-page: yes;
      mso-first-header: url("file:///C:/header.htm") fh1;
      mso-header: url("file:///C:/header.htm") h1;
    }
    div.Section1 { page: Section1; }
    ${
      lampiranSectionHtml
        ? `
    @page Section2 {
      size: ${isLampiranLandscape ? "297mm 210mm" : "210mm 297mm"};
      ${isLampiranLandscape ? "mso-page-orientation: landscape;" : ""}
      margin: 2.0cm 1.55cm 2.0cm 2.0cm;
      mso-header-margin: 0.8cm;
      mso-header: url("file:///C:/header.htm") h1;
    }
    div.Section2 { page: Section2; }`
        : ""
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11pt;
      line-height: 135%;
      color: #000000;
      background: #ffffff;
    }
  </style>
</head>
<body>
  <div class="Section1">
    ${headerWordHtml}
    ${bodyHtml}
    ${renderWordTtdTable()}
    ${tembusanWordHtml}
  </div>
  ${
    lampiranSectionHtml
      ? `<br clear="all" style="page-break-before: always; mso-break-type: section-break;" />
  <div class="Section2">${lampiranSectionHtml}</div>`
      : ""
  }
</body>
</html>

--${boundary}
Content-Location: file:///C:/header.htm
Content-Type: text/html; charset="utf-8"

<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
  <meta charset="utf-8">
  <style>p.MsoHeader { margin: 0; text-align: center; }</style>
</head>
<body>
  <div style="mso-element:header" id="fh1">
    <p class="MsoHeader" style="margin: 0 0 0 -25.5pt; padding: 0; text-align: left;">
      <img src="${escapeHtml(KOP_BKSDA_ALAMAT_BASE64)}" width="716" style="width: 189.4mm; max-width: 189.4mm; height: auto; display: block;" />
    </p>
  </div>
  <div style="mso-element:header" id="h1"><p class="MsoHeader">&nbsp;</p></div>
</body>
</html>

--${boundary}--
`;
}

export async function exportOrShareSuratDocument(
  data: SuratDinasHtmlInput,
  format: "pdf" | "word",
  action: "download" | "share"
): Promise<{ filename: string; delivery: "saved_saf" | "shared" | "web_downloaded" | "web_printed" }> {
  const sessionVersion = getSessionVersion();
  const ext = format === "pdf" ? "pdf" : "doc";
  const filename = buildSuratDinasFilename(data, ext);
  const mimeType = format === "pdf" ? "application/pdf" : "application/msword";
  const uti = format === "pdf" ? "com.adobe.pdf" : "com.microsoft.word.doc";

  if (Platform.OS === "web") {
    if (format === "pdf") {
      const html = protectDocumentHtml(buildSuratDinasWebHtml(data, 1));
      await printDocument(html);
      return { filename, delivery: "web_printed" };
    }
    if (typeof Blob === "undefined" || typeof document === "undefined" || typeof URL === "undefined") {
      throw new Error("Lingkungan browser tidak mendukung pengunduhan Word.");
    }
    const mhtml = buildSuratDinasWordMhtml(data);
    const wordBlob = new Blob([mhtml], { type: "application/msword;charset=utf-8" });
    if (
      action === "share" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof File !== "undefined"
    ) {
      const shareObj = new File([wordBlob], filename, { type: mimeType });
      const canShare = typeof navigator.canShare !== "function" || navigator.canShare({ files: [shareObj] });
      if (canShare) {
        try {
          await navigator.share({ title: filename, files: [shareObj] });
          return { filename, delivery: "shared" };
        } catch (err: any) {
          if (err?.name === "AbortError") return { filename, delivery: "shared" };
        }
      }
    }
    const blobUrl = URL.createObjectURL(wordBlob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    return { filename, delivery: "web_downloaded" };
  }

  let localUri = "";
  if (format === "pdf") {
    const html = protectDocumentHtml(buildSuratDinasWebHtml(data, 1));
    const printed = await Print.printToFileAsync({ html });
    localUri = printed.uri;
    assertFileSession(sessionVersion, localUri);
  } else {
    const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!baseDir) {
      throw new Error("Penyimpanan sementara perangkat tidak tersedia.");
    }
    const exportDir = `${baseDir}export/`;
    await FileSystem.makeDirectoryAsync(exportDir, { intermediates: true });
    assertFileSession(sessionVersion);
    localUri = `${exportDir}${filename}`;
    await FileSystem.writeAsStringAsync(localUri, buildSuratDinasWordMhtml(data), {
      encoding: FileSystem.EncodingType?.UTF8 ?? "utf8",
    });
    assertFileSession(sessionVersion, localUri);
  }

  if (action === "download" && Platform.OS === "android") {
    const saf = (FileSystem as any).StorageAccessFramework;
    if (saf?.requestDirectoryPermissionsAsync) {
      const perm = await saf.requestDirectoryPermissionsAsync();
      assertFileSession(sessionVersion, localUri);
      if (perm?.granted) {
        const base64Data = await FileSystem.readAsStringAsync(localUri, {
          encoding: FileSystem.EncodingType?.Base64 ?? "base64",
        });
        assertFileSession(sessionVersion, localUri);
        const safBase = filename.replace(/\.(doc|pdf)$/i, "");
        const destUri = await saf.createFileAsync(perm.directoryUri, safBase, mimeType);
        await saf.writeAsStringAsync(destUri, base64Data, {
          encoding: FileSystem.EncodingType?.Base64 ?? "base64",
        });
        return { filename, delivery: "saved_saf" };
      }
    }
  }

  await shareFile({
    sessionVersion,
    localUri,
    filename,
    mimeType,
    uti,
    dialogTitle:
      action === "download"
        ? `Simpan ${format === "pdf" ? "PDF" : "Word (.doc)"}`
        : `Bagikan ${format === "pdf" ? "PDF" : "Word (.doc)"}`,
  });
  return { filename, delivery: "shared" };
}

function SuratExportActionsGrid({
  busyAction,
  disabled,
  testIdPrefix,
  onAction,
}: {
  busyAction: string | null;
  disabled?: boolean;
  testIdPrefix: string;
  onAction: (format: "pdf" | "word", action: "download" | "share") => void;
}) {
  const { colors } = useSuratTheme();
  const isBusy = Boolean(busyAction) || Boolean(disabled);
  const rows: {
    key: string;
    format: "pdf" | "word";
    action: "download" | "share";
    testID: string;
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    isShare: boolean;
  }[][] = [
    [
      {
        key: "download_pdf",
        format: "pdf",
        action: "download",
        testID: `${testIdPrefix}-download-pdf-btn`,
        icon: "download-outline",
        label: "Unduh PDF",
        isShare: false,
      },
      {
        key: "download_word",
        format: "word",
        action: "download",
        testID: `${testIdPrefix}-download-word-btn`,
        icon: "document-text-outline",
        label: "Unduh Word (.doc)",
        isShare: false,
      },
    ],
    [
      {
        key: "share_pdf",
        format: "pdf",
        action: "share",
        testID: `${testIdPrefix}-share-pdf-btn`,
        icon: "share-social-outline",
        label: "Bagikan PDF",
        isShare: true,
      },
      {
        key: "share_word",
        format: "word",
        action: "share",
        testID: `${testIdPrefix}-share-word-btn`,
        icon: "share-outline",
        label: "Bagikan Word (.doc)",
        isShare: true,
      },
    ],
  ];

  return (
    <View style={styles.exportGridWrap}>
      {rows.map((row, rIdx) => (
        <View key={rIdx} style={styles.previewActionRow}>
          {row.map((btn) => {
            const loading = busyAction === btn.key;
            const fg = btn.isShare ? colors.accentFg : colors.textDark;
            return (
              <TouchableOpacity
                key={btn.key}
                testID={btn.testID}
                onPress={() => onAction(btn.format, btn.action)}
                disabled={isBusy}
                style={[
                  styles.uniformExportBtn,
                  {
                    backgroundColor: btn.isShare ? colors.accentSoft : colors.surfaceMuted,
                    borderColor: btn.isShare ? colors.accentSoftBorder : colors.glassBorder,
                    opacity: isBusy ? 0.68 : 1,
                  },
                ]}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={fg} />
                ) : (
                  <>
                    <Ionicons name={btn.icon} size={16} color={fg} />
                    <Text style={[styles.uniformExportBtnText, { color: fg }]} numberOfLines={1}>
                      {btn.label}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function SuratHtmlPreviewModal({
  visible,
  title,
  subtitle,
  documentData,
  modalTestID,
  closeBtnTestID,
  printBtnTestID,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  documentData: SuratDinasHtmlInput | null;
  modalTestID: string;
  closeBtnTestID: string;
  printBtnTestID: string;
  onClose: () => void;
}) {
  const { colors } = useSuratTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);

  const actionPrefix = modalTestID.replace(/-preview-modal$/, "");
  const effectiveWidth = containerWidth > 0 ? containerWidth : windowWidth;
  const previewScale =
    effectiveWidth > 0 && effectiveWidth < 818
      ? Number(Math.max(0.32, (effectiveWidth - 24) / 794).toFixed(4))
      : undefined;

  const previewHtml = useMemo(
    () => (documentData ? buildSuratDinasWebHtml(documentData, previewScale) : ""),
    [documentData, previewScale]
  );

  const handlePrint = async () => {
    if (!documentData) return;
    setPrintError(null);
    setBusyAction("print");
    try {
      const printHtml = buildSuratDinasWebHtml(documentData, 1);
      await printDocument(printHtml);
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal menyiapkan dokumen cetak.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async (format: "pdf" | "word", action: "download" | "share") => {
    if (!documentData) return;
    setPrintError(null);
    setBusyAction(`${action}_${format}`);
    try {
      const res = await exportOrShareSuratDocument(documentData, format, action);
      if (res.delivery === "saved_saf" || res.delivery === "web_downloaded") {
        Alert.alert(
          "Berhasil Disimpan",
          `${format === "pdf" ? "PDF" : "Word (.doc)"} (${res.filename}) berhasil disimpan.`
        );
      }
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal mengekspor dokumen.");
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View testID={modalTestID} style={styles.previewOverlay}>
        <View
          style={[
            styles.previewControlBar,
            { backgroundColor: colors.headerBg, borderBottomColor: colors.headerBorder },
          ]}
        >
          <TouchableOpacity
            testID={closeBtnTestID}
            onPress={onClose}
            style={[styles.previewCloseBtn, { backgroundColor: colors.headerControlBg }]}
            accessibilityRole="button"
            accessibilityLabel="Tutup pratinjau naskah"
          >
            <Ionicons name="close" size={20} color={colors.accentFg} />
          </TouchableOpacity>
          <View style={styles.previewTitleWrap}>
            <Text style={[styles.previewModalTitle, { color: colors.headerText }]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[styles.previewModalSub, { color: colors.headerSubText }]} numberOfLines={1}>
              {subtitle || "Template Web Resmi A4 • Permen Kehutanan 1/2025"}
            </Text>
          </View>
          <View style={{ width: 40 }} />
        </View>

        {printError ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder, margin: 12 },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{printError}</Text>
          </View>
        ) : null}

        <View
          style={styles.previewViewer}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== containerWidth) setContainerWidth(w);
          }}
        >
          <DocumentHtmlView html={previewHtml} style={styles.previewWebView} />
        </View>

        <View
          style={[
            styles.previewBottomBar,
            { backgroundColor: colors.cardBg, borderTopColor: colors.glassBorder },
          ]}
        >
          <TouchableOpacity
            testID={printBtnTestID}
            onPress={() => void handlePrint()}
            disabled={isBusy || !documentData}
            style={[
              styles.previewPrintBtn,
              { backgroundColor: colors.accentSolid, opacity: isBusy ? 0.68 : 1 },
            ]}
            activeOpacity={0.85}
          >
            {busyAction === "print" ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="print-outline" size={17} color={colors.accentOnSolid} />
                <Text style={[styles.previewPrintBtnText, { color: colors.accentOnSolid }]}>
                  Cetak Dokumen (A4)
                </Text>
              </>
            )}
          </TouchableOpacity>

          <SuratExportActionsGrid
            busyAction={busyAction}
            disabled={!documentData}
            testIdPrefix={actionPrefix}
            onAction={(format, action) => void handleExport(format, action)}
          />
        </View>
      </View>
    </Modal>
  );
}

// =============================================================================
// 1. SuratDashboardScreen (Tab Beranda)
// =============================================================================

function resolveSuratKeluarStatusMeta(
  status?: string | null,
  colors?: ReturnType<typeof useSuratTheme>["colors"]
) {
  const clean = String(status || "").trim().toLowerCase();
  const isDraft = clean === "draft";
  if (isDraft) {
    return {
      isDraft: true,
      kindLabel: "Draf naskah",
      badgeLabel: "Draf",
      fg: colors?.warningFg ?? "#8C5810",
      bg: colors?.warningBg ?? "#FCF4E3",
    };
  }
  const badgeLabel =
    clean === "ditandatangani"
      ? "Ditandatangani"
      : clean === "final"
      ? "Final"
      : "Terdaftar";
  return {
    isDraft: false,
    kindLabel: "Surat keluar",
    badgeLabel,
    fg: colors?.successFg ?? "#287A50",
    bg: colors?.successBg ?? "#E8F3EA",
  };
}

export function formatSuratKeluarNomorDisplay(noSurat?: string | null): string {
  const clean = String(noSurat || "").trim();
  if (!clean || clean === "-" || clean.includes("${nomor_naskah}")) {
    return "Nomor belum final";
  }
  return clean;
}

export function SuratDashboardScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const perms = usePermissions();
  const capabilities = resolveSuratCapabilities(perms);
  const canViewSuratMasuk = capabilities.canViewSuratMasuk;

  const [masukTotal, setMasukTotal] = useState<number | null>(null);
  const [recentMasuk, setRecentMasuk] = useState<SuratMasukRecord[]>([]);
  const [keluarRows, setKeluarRows] = useState<SuratKeluarRecord[]>([]);
  const [keluarTotal, setKeluarTotal] = useState<number | null>(null);
  const [templateCount, setTemplateCount] = useState<number>(() => Object.keys(TEMPLATE_LABELS).length);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchSeqRef = React.useRef(0);

  const fetchSummary = useCallback(
    async (isRefresh = false) => {
      const seq = ++fetchSeqRef.current;
      const version = getSessionVersion();
      const isStale = () => seq !== fetchSeqRef.current || version !== getSessionVersion();

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [masukRes, keluarRes, templateRes] = await Promise.all([
          canViewSuratMasuk
            ? apiClient.get<any>("/surat-masuk", { params: { per_page: 5 } })
            : Promise.resolve(null),
          apiClient.get<any>("/surat/surat-keluar", { params: { per_page: 50 } }),
          apiClient.get<any>("/surat/templates").catch(() => null),
        ]);
        if (isStale()) return;

        if (masukRes) {
          const parsedMasuk = extractList<SuratMasukRecord>(masukRes);
          setRecentMasuk(parsedMasuk.rows.slice(0, 3));
          setMasukTotal(parsedMasuk.total);
        } else {
          setRecentMasuk([]);
          setMasukTotal(null);
        }

        const parsedKeluar = extractList<SuratKeluarRecord>(keluarRes);
        setKeluarRows(parsedKeluar.rows);
        setKeluarTotal(parsedKeluar.total);

        if (templateRes) {
          const parsedTemplates = extractList<any>(templateRes);
          if (parsedTemplates.total > 0) {
            setTemplateCount(parsedTemplates.total);
          }
        }
        setHasLoadedOnce(true);
      } catch (err) {
        if (isStale()) return;
        setError(normalizeError(err).message || "Gagal memuat ringkasan persuratan.");
      } finally {
        if (!isStale()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canViewSuratMasuk]
  );

  useFocusEffect(
    useCallback(() => {
      void fetchSummary();
    }, [fetchSummary])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSummary(true);
    }, [fetchSummary])
  );

  const terdaftarCount = useMemo(
    () => keluarRows.filter((item) => normalizeStatus(item.status) === "terdaftar").length,
    [keluarRows]
  );
  const draftCount = useMemo(
    () => keluarRows.filter((item) => normalizeStatus(item.status) === "draft").length,
    [keluarRows]
  );
  const recentKeluar = useMemo(() => keluarRows.slice(0, 3), [keluarRows]);
  const showLoadedStats = hasLoadedOnce || (!loading && !error);
  const isInitialLoading = loading && !hasLoadedOnce;

  const heroBentoCard = (
    <View
      testID="surat-hero-bento"
      style={[styles.heroBentoCard, { backgroundColor: colors.heroSurface }]}
    >
      <View style={styles.heroColumnsRow}>
        {/* Kolom kiri: Surat masuk */}
        <View style={styles.heroMetricCol}>
          <View style={styles.heroColHeader}>
            <View style={[styles.heroSmallIconBox, { backgroundColor: colors.cardBg }]}>
              <Ionicons name="mail-outline" size={14} color={colors.accentFg} />
            </View>
            <Text style={[styles.heroColLabel, { color: colors.headerText, fontFamily: SURAT_FONT_FAMILY }]}>
              Surat masuk
            </Text>
          </View>
          <View style={styles.heroValWrap}>
            {isInitialLoading ? (
              <ActivityIndicator size="small" color={colors.accentFg} />
            ) : (
              <Text
                testID="surat-hero-masuk-value"
                style={[
                  canViewSuratMasuk ? styles.heroMetricValue : styles.heroRestrictedValue,
                  { color: colors.headerText, fontFamily: SURAT_FONT_FAMILY },
                ]}
              >
                {canViewSuratMasuk
                  ? masukTotal !== null
                    ? masukTotal.toLocaleString("id-ID")
                    : "—"
                  : "Terbatas"}
              </Text>
            )}
          </View>
          <Text
            style={[
              styles.heroColSub,
              { color: colors.heroSecondaryText, fontFamily: SURAT_FONT_FAMILY },
            ]}
          >
            {canViewSuratMasuk ? "Agenda & disposisi" : "Khusus admin"}
          </Text>
        </View>

        <View style={[styles.heroVerticalDivider, { backgroundColor: colors.heroDivider }]} />

        {/* Kolom kanan: Surat keluar */}
        <View style={styles.heroMetricCol}>
          <View style={styles.heroColHeader}>
            <View style={[styles.heroSmallIconBox, { backgroundColor: colors.cardBg }]}>
              <Ionicons name="paper-plane-outline" size={14} color={colors.accentFg} />
            </View>
            <Text style={[styles.heroColLabel, { color: colors.headerText, fontFamily: SURAT_FONT_FAMILY }]}>
              Surat keluar
            </Text>
          </View>
          <View style={styles.heroValWrap}>
            {isInitialLoading ? (
              <ActivityIndicator size="small" color={colors.accentFg} />
            ) : (
              <Text
                testID="surat-hero-keluar-value"
                style={[styles.heroMetricValue, { color: colors.headerText, fontFamily: SURAT_FONT_FAMILY }]}
              >
                {keluarTotal !== null ? keluarTotal.toLocaleString("id-ID") : "—"}
              </Text>
            )}
          </View>
          <Text
            style={[
              styles.heroColSub,
              { color: colors.heroSecondaryText, fontFamily: SURAT_FONT_FAMILY },
            ]}
          >
            Total agenda keluar
          </Text>
        </View>
      </View>

      <View style={[styles.heroDivider, { backgroundColor: colors.heroDivider }]} />

      <View style={styles.heroFooterRow}>
        <View style={styles.heroFooterItem}>
          <Ionicons name="checkmark-circle-outline" size={15} color={colors.heroSuccessFg} />
          <Text
            testID="surat-hero-terdaftar"
            style={[styles.heroFooterText, { color: colors.heroSuccessFg, fontFamily: SURAT_FONT_FAMILY }]}
          >
            {showLoadedStats ? `${terdaftarCount} terdaftar` : "— terdaftar"}
          </Text>
        </View>

        <View style={styles.heroFooterItem}>
          <Ionicons name="create-outline" size={15} color={colors.warningFg} />
          <Text
            testID="surat-hero-draft"
            style={[styles.heroFooterText, { color: colors.warningFg, fontFamily: SURAT_FONT_FAMILY }]}
          >
            {showLoadedStats ? `${draftCount} draf naskah` : "— draf naskah"}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <SuratShell
      title="Persuratan"
      subtitle="Agenda surat & tata naskah dinas"
      scrollableHeroContent={heroBentoCard}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void fetchSummary(true)}
          tintColor={colors.accentFg}
          colors={[colors.accentSolid]}
        />
      }
    >
      <View
        style={[
          styles.dashBodyContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth },
        ]}
      >
        {error ? (
          <View
            testID="surat-dashboard-error"
            style={[
              styles.dashErrorCard,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.dashErrorText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
              {error}
            </Text>
            <TouchableOpacity
              testID="surat-dashboard-retry-btn"
              onPress={() => void fetchSummary(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang ringkasan persuratan"
            >
              <Text style={[styles.dashRetryText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
                Coba lagi
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 1. Layanan Persuratan — Two-column Functional Cards (Alternatif A) */}
        <View>
          <View style={styles.sectionDirectHeaderRow}>
            <Text style={[styles.sectionDirectTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              Layanan persuratan
            </Text>
            <TouchableOpacity
              testID="surat-dashboard-refresh-btn"
              onPress={() => void fetchSummary(true)}
              accessibilityRole="button"
              accessibilityLabel="Muat ulang ringkasan persuratan"
              style={styles.dashRefreshHit}
              activeOpacity={0.75}
            >
              <View
                style={[
                  styles.dashRefreshIconBox,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                ]}
              >
                <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
              </View>
            </TouchableOpacity>
          </View>

          <View style={[styles.serviceRow, r.width < 300 && styles.serviceRowStack]}>
            {capabilities.canViewTemplates ? (
              <TouchableOpacity
                testID="surat-service-naskah"
                onPress={() => nav?.navigate?.("SuratNaskahForm")}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Tata Naskah Dinas"
                style={[
                  styles.serviceCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                <View style={styles.serviceTopRow}>
                  <View style={[styles.serviceIconBox, { backgroundColor: colors.softAccent }]}>
                    <Ionicons name="documents-outline" size={18} color={colors.accentFg} />
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                </View>
                <Text style={[styles.serviceTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                  Tata Naskah Dinas
                </Text>
                <Text style={[styles.serviceSub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                  {`${templateCount} format naskah`}
                </Text>
              </TouchableOpacity>
            ) : null}

            {capabilities.canViewRekapitulasi ? (
              <TouchableOpacity
                testID="surat-service-rekap"
                onPress={() => nav?.navigate?.("SuratLaporan")}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Rekapitulasi surat"
                style={[
                  styles.serviceCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                <View style={styles.serviceTopRow}>
                  <View style={[styles.serviceIconBox, { backgroundColor: colors.infoBg }]}>
                    <Ionicons name="bar-chart-outline" size={18} color={colors.infoFg} />
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                </View>
                <Text style={[styles.serviceTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                  Rekapitulasi
                </Text>
                <Text style={[styles.serviceSub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                  Rekap &amp; laporan surat
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* 2. Surat Masuk Terbaru — Grouped List (maksimal 3 item, Admin only per backend RBAC) */}
        {canViewSuratMasuk ? (
          <View>
            <View style={styles.sectionDirectHeaderRow}>
              <Text style={[styles.sectionDirectTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                Surat masuk terbaru
              </Text>
              <Text
                testID="surat-recent-masuk-count"
                style={[styles.sectionMetaCount, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}
              >
                {showLoadedStats ? `${recentMasuk.length} terbaru` : "—"}
              </Text>
            </View>

            <View
              testID="surat-recent-masuk-card"
              style={[
                styles.groupedListCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                shadowXs,
              ]}
            >
              {isInitialLoading ? (
                [0, 1, 2].map((idx) => (
                  <View
                    key={`masuk-skel-${idx}`}
                    testID="surat-recent-masuk-skeleton"
                    style={[
                      styles.groupedRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                    ]}
                  >
                    <View style={[styles.recentRowIconBox, { backgroundColor: colors.softAccent }]} />
                    <View style={styles.recentRowBody}>
                      <View style={[styles.skelBar, { width: "44%", height: 12, backgroundColor: colors.activeSurface }]} />
                      <View style={[styles.skelBar, { width: "78%", height: 14, backgroundColor: colors.activeSurface }]} />
                      <View style={[styles.skelBar, { width: "62%", height: 12, backgroundColor: colors.activeSurface }]} />
                    </View>
                  </View>
                ))
              ) : recentMasuk.length === 0 ? (
                <View testID="surat-recent-masuk-empty" style={styles.groupedEmptyState}>
                  <Text style={[styles.groupedEmptyText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                    Belum ada surat masuk terbaru.
                  </Text>
                </View>
              ) : (
                recentMasuk.map((item, idx) => (
                  <TouchableOpacity
                    key={`dash-masuk-${item.id}`}
                    testID={`surat-recent-masuk-row-${item.id}`}
                    onPress={() => nav?.navigate?.("Masuk")}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={`Surat masuk Agenda ${item.no_agenda || item.id}, ${item.isi_ringkas || ""}`}
                    style={[
                      styles.groupedRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                    ]}
                  >
                    <View style={[styles.recentRowIconBox, { backgroundColor: colors.softAccent }]}>
                      <Ionicons name="mail-outline" size={17} color={colors.accentFg} />
                    </View>
                    <View style={styles.recentRowBody}>
                      <View style={styles.recentTopLine}>
                        <Text
                          testID={`surat-masuk-agenda-${item.id}`}
                          style={[styles.recentAgendaText, { color: colors.accentFg, fontFamily: SURAT_FONT_FAMILY }]}
                        >
                          {`Agenda #${item.no_agenda || item.id}`}
                        </Text>
                        <Text style={[styles.recentDateText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                          {formatDateIndo(item.tanggal_agenda || item.tanggal_surat)}
                        </Text>
                      </View>
                      <Text style={[styles.recentSubjectText, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                        {item.isi_ringkas || "-"}
                      </Text>
                      <Text
                        testID={`surat-masuk-nosurat-${item.id}`}
                        style={[styles.recentMetaText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}
                      >
                        {`No. surat: ${item.no_surat?.trim() || "-"}`}
                      </Text>
                      <Text style={[styles.recentMetaText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                        {`Dari: ${item.asal_surat?.trim() || "-"}`}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={colors.textSecondary}
                      style={styles.recentChevron}
                    />
                  </TouchableOpacity>
                ))
              )}
            </View>
          </View>
        ) : null}

        {/* 3. Surat Keluar Terbaru — Grouped List (maksimal 3 item) */}
        <View>
          <View style={styles.sectionDirectHeaderRow}>
            <Text style={[styles.sectionDirectTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              Surat keluar terbaru
            </Text>
            <Text
              testID="surat-recent-keluar-count"
              style={[styles.sectionMetaCount, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}
            >
              {showLoadedStats ? `${recentKeluar.length} terbaru` : "—"}
            </Text>
          </View>

          <View
            testID="surat-recent-keluar-card"
            style={[
              styles.groupedListCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            {isInitialLoading ? (
              [0, 1, 2].map((idx) => (
                <View
                  key={`keluar-skel-${idx}`}
                  testID="surat-recent-keluar-skeleton"
                  style={[
                    styles.groupedRow,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                  ]}
                >
                  <View style={[styles.recentRowIconBox, { backgroundColor: colors.infoBg }]} />
                  <View style={styles.recentRowBody}>
                    <View style={[styles.skelBar, { width: "40%", height: 12, backgroundColor: colors.activeSurface }]} />
                    <View style={[styles.skelBar, { width: "74%", height: 14, backgroundColor: colors.activeSurface }]} />
                    <View style={[styles.skelBar, { width: "60%", height: 12, backgroundColor: colors.activeSurface }]} />
                  </View>
                </View>
              ))
            ) : recentKeluar.length === 0 ? (
              <View testID="surat-recent-keluar-empty" style={styles.groupedEmptyState}>
                <Text style={[styles.groupedEmptyText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                  Belum ada surat keluar terbaru.
                </Text>
              </View>
            ) : (
              recentKeluar.map((item, idx) => {
                const statusMeta = resolveSuratKeluarStatusMeta(item.status, colors);
                const nomorDisplay = formatSuratKeluarNomorDisplay(item.no_surat);
                return (
                  <TouchableOpacity
                    key={`dash-keluar-${item.id}`}
                    testID={`surat-recent-keluar-row-${item.id}`}
                    onPress={() => nav?.navigate?.("Keluar")}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={`${statusMeta.kindLabel}, ${item.perihal || ""}`}
                    style={[
                      styles.groupedRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.divider },
                    ]}
                  >
                    <View
                      style={[
                        styles.recentRowIconBox,
                        { backgroundColor: statusMeta.isDraft ? colors.warningBg : colors.infoBg },
                      ]}
                    >
                      <Ionicons
                        name={statusMeta.isDraft ? "create-outline" : "paper-plane-outline"}
                        size={17}
                        color={statusMeta.isDraft ? colors.warningFg : colors.infoFg}
                      />
                    </View>
                    <View style={styles.recentRowBody}>
                      <View style={styles.recentTopLine}>
                        <Text
                          style={[
                            styles.recentAgendaText,
                            {
                              color: statusMeta.isDraft ? colors.warningFg : colors.infoFg,
                              fontFamily: SURAT_FONT_FAMILY,
                            },
                          ]}
                        >
                          {statusMeta.kindLabel}
                        </Text>
                        <Text style={[styles.recentDateText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                          {formatDateIndo(item.tanggal_surat)}
                        </Text>
                      </View>
                      <Text style={[styles.recentSubjectText, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
                        {item.perihal || "-"}
                      </Text>
                      <Text
                        testID={`surat-keluar-nosurat-${item.id}`}
                        style={[styles.recentMetaText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}
                      >
                        {`No. surat: ${nomorDisplay}`}
                      </Text>
                      <Text style={[styles.recentMetaText, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
                        {`Kepada: ${item.tujuan_surat?.trim() || "-"}`}
                      </Text>
                      <View
                        testID={`surat-keluar-status-${item.id}`}
                        style={[styles.recentStatusBadge, { backgroundColor: statusMeta.bg }]}
                      >
                        <Text style={[styles.recentStatusText, { color: statusMeta.fg, fontFamily: SURAT_FONT_FAMILY }]}>
                          {statusMeta.badgeLabel}
                        </Text>
                      </View>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={colors.textSecondary}
                      style={styles.recentChevron}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </View>
      </View>
    </SuratShell>
  );
}

// =============================================================================
// 2. SuratKeluarScreen (Tab Keluar — Soft Forest Outgoing Correspondence Workspace)
// =============================================================================

export function SuratKeluarScreen({ navigation }: { navigation?: any }) {
  const { colors, r, insets, shadowXs, bottomInset } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const perms = usePermissions();
  const capabilities = resolveSuratCapabilities(perms);
  const canUpdateSuratKeluar = capabilities.canUpdateSuratKeluar;
  const canDeleteSuratKeluar = capabilities.canDeleteSuratKeluar;
  const canShowRowMenu = canUpdateSuratKeluar || canDeleteSuratKeluar;
  const canCreateAnyOutgoing =
    capabilities.canCreateSuratKeluar || capabilities.canCreateNaskahDinas;

  const [records, setRecords] = useState<SuratKeluarRecord[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SuratKeluarStatusFilter>("all");
  const [previewItem, setPreviewItem] = useState<SuratKeluarRecord | null>(null);
  const [activeMenuItem, setActiveMenuItem] = useState<SuratKeluarRecord | null>(null);
  const [pendingMenuAction, setPendingMenuAction] = useState<{
    type: "edit" | "delete";
    item: SuratKeluarRecord;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState<SuratKeluarRecord | null>(null);
  const requestSeqRef = useRef(0);

  const fetchSuratKeluar = useCallback(async (isRefresh = false) => {
    const reqSeq = ++requestSeqRef.current;
    const version = getSessionVersion();
    const isStale = () => reqSeq !== requestSeqRef.current || version !== getSessionVersion();

    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await apiClient.get<any>("/surat/surat-keluar", {
        params: { per_page: 50 },
      });
      if (isStale()) return;
      const { rows, total } = extractList<SuratKeluarRecord>(res);
      setRecords(rows);
      setTotalCount(total);
      setHasLoadedOnce(true);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat agenda surat keluar.");
      setHasLoadedOnce(true);
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchSuratKeluar();
    }, [fetchSuratKeluar])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSuratKeluar(true);
    }, [fetchSuratKeluar])
  );

  const counts = useMemo(
    () => ({
      all: records.length,
      terdaftar: records.filter((item) => normalizeStatus(item.status) === "terdaftar").length,
      draft: records.filter((item) => normalizeStatus(item.status) === "draft").length,
    }),
    [records]
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((item) => {
      const st = normalizeStatus(item.status);
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        item.no_surat,
        formatSuratKeluarNomorDisplay(item.no_surat),
        item.tujuan_surat,
        item.perihal,
        item.kode_klasifikasi,
        resolveOutgoingDocTypeLabel(item),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [records, searchQuery, statusFilter]);

  const handleEdit = useCallback(
    (item: SuratKeluarRecord) => {
      if (!canUpdateSuratKeluar) return;
      const payloadType = item.document_payload?.templateType as string | undefined;
      if (isFavoriteTemplateId(item.template_type) || isFavoriteTemplateId(payloadType)) {
        nav?.navigate?.("SuratNaskahForm", { item });
      } else {
        nav?.navigate?.("SuratKeluarForm", { item });
      }
    },
    [canUpdateSuratKeluar, nav]
  );

  useEffect(() => {
    if (Platform.OS !== "web" || activeMenuItem || !pendingMenuAction) return;
    const action = pendingMenuAction;
    const timer = setTimeout(() => {
      setPendingMenuAction(null);
      if (typeof document !== "undefined") {
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      if (action.type === "edit") {
        handleEdit(action.item);
      } else if (canDeleteSuratKeluar) {
        setDeletingItem(action.item);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [activeMenuItem, pendingMenuAction, canDeleteSuratKeluar, handleEdit]);

  const handleTriggerMenuAction = (type: "edit" | "delete", item: SuratKeluarRecord) => {
    if (Platform.OS === "web") {
      setPendingMenuAction({ type, item });
      setActiveMenuItem(null);
      return;
    }
    setActiveMenuItem(null);
    if (type === "edit") {
      handleEdit(item);
    } else if (canDeleteSuratKeluar) {
      setDeletingItem(item);
    }
  };

  const confirmDelete = async () => {
    if (!deletingItem || !canDeleteSuratKeluar) return;
    const target = deletingItem;
    setDeletingItem(null);
    try {
      await apiClient.delete(`/surat/surat-keluar/${encodeURIComponent(String(target.id))}`);
      await fetchSuratKeluar(true);
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menghapus surat keluar.";
      setError(msg);
      Alert.alert("Gagal Menghapus", msg);
    }
  };

  const hasActiveFilter = Boolean(searchQuery.trim()) || statusFilter !== "all";
  const displayedHeaderCount = hasActiveFilter
    ? filteredList.length
    : totalCount ?? records.length;
  const headerSubtitle =
    loading && !hasLoadedOnce
      ? "Memuat agenda..."
      : `${displayedHeaderCount.toLocaleString("id-ID")} surat keluar`;

  return (
    <SuratShell title="Agenda Surat Keluar" subtitle={headerSubtitle}>
      <ScrollView
        testID="surat-keluar-scroll"
        contentContainerStyle={[
          styles.keluarScrollContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchSuratKeluar(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {/* 1. Search Toolbar (Alternative B Styling) */}
        <View style={styles.keluarToolbarRow}>
          <View
            testID="surat-keluar-search-box"
            style={[
              styles.keluarSearchBox,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <Ionicons name="search-outline" size={17} color={colors.textSecondary} />
            <TextInput
              testID="surat-keluar-search-input"
              style={[
                styles.keluarSearchInput,
                { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
              ]}
              placeholder="Cari surat atau tujuan..."
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              maxLength={200}
              returnKeyType="search"
              accessibilityLabel="Cari surat atau tujuan"
            />
            {searchQuery ? (
              <TouchableOpacity
                testID="surat-keluar-search-clear-btn"
                onPress={() => setSearchQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Hapus pencarian"
              >
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            testID="surat-keluar-refresh-btn"
            onPress={() => void fetchSuratKeluar(true)}
            style={[
              styles.keluarRefreshBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Muat ulang agenda surat keluar"
            activeOpacity={0.8}
          >
            <Ionicons name="refresh-outline" size={19} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        {/* 2. Three-column Individual Metric Segments (Semua | Terdaftar | Draf) */}
        <PortalSegmentedControl
          testID="surat-keluar-filter-segments"
          variant="primary"
          value={statusFilter}
          onChange={(key) => setStatusFilter(key as SuratKeluarStatusFilter)}
          colors={colors}
          fontFamily={SURAT_FONT_FAMILY}
          style={styles.keluarSegments}
          items={[
            {
              key: "all",
              label: "Semua",
              count: hasLoadedOnce ? counts.all.toLocaleString("id-ID") : "—",
              tone: "primary",
              testID: "surat-keluar-tab-all",
            },
            {
              key: "terdaftar",
              label: "Terdaftar",
              count: hasLoadedOnce ? counts.terdaftar.toLocaleString("id-ID") : "—",
              tone: "success",
              testID: "surat-keluar-tab-terdaftar",
            },
            {
              key: "draft",
              label: "Draf",
              count: hasLoadedOnce ? counts.draft.toLocaleString("id-ID") : "—",
              tone: "warning",
              testID: "surat-keluar-tab-draft",
            },
          ]}
        />

        {/* Error banner (preserving distinction from empty state) */}
        {error ? (
          <View
            testID="surat-keluar-error"
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
              {error}
            </Text>
            <TouchableOpacity
              testID="surat-keluar-retry-btn"
              onPress={() => void fetchSuratKeluar(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Coba muat ulang agenda surat keluar"
            >
              <Text style={[styles.keluarRetryText, { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY }]}>
                Coba lagi
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 3. Content: Card-Matching Loading Skeleton / Empty State / Compact Outgoing Correspondence Cards */}
        {loading && !hasLoadedOnce ? (
          <View style={styles.keluarCardList}>
            {[0, 1, 2].map((idx) => (
              <View
                key={`keluar-skel-${idx}`}
                testID="surat-keluar-skeleton"
                style={[
                  styles.keluarCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                ]}
              >
                <View style={styles.keluarIdentityRow}>
                  <View style={styles.keluarIdentityLeft}>
                    <View style={[styles.skelBar, { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.activeSurface }]} />
                    <View style={[styles.skelBar, { width: 108, height: 14, backgroundColor: colors.activeSurface }]} />
                  </View>
                  <View style={[styles.skelBar, { width: 72, height: 22, borderRadius: 7, backgroundColor: colors.activeSurface }]} />
                </View>
                <View style={styles.keluarSubjectBlock}>
                  <View style={[styles.skelBar, { width: "86%", height: 15, backgroundColor: colors.activeSurface }]} />
                  <View style={[styles.skelBar, { width: "64%", height: 12, backgroundColor: colors.activeSurface }]} />
                </View>
                <View style={styles.keluarTujuanBlock}>
                  <View style={[styles.skelBar, { width: 76, height: 11, backgroundColor: colors.activeSurface }]} />
                  <View style={[styles.skelBar, { width: "70%", height: 14, backgroundColor: colors.activeSurface }]} />
                </View>
                <View style={[styles.keluarDatePanel, { backgroundColor: colors.bgDark }]}>
                  <View style={[styles.skelBar, { width: 92, height: 12, backgroundColor: colors.activeSurface }]} />
                  <View style={[styles.skelBar, { width: 84, height: 13, backgroundColor: colors.activeSurface }]} />
                </View>
                <View style={[styles.keluarPreviewBtn, { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder }]} />
              </View>
            ))}
          </View>
        ) : error && records.length === 0 ? null : filteredList.length === 0 ? (
          <GlassCard
            testID="surat-keluar-empty"
            style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <Ionicons name="paper-plane-outline" size={30} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              {searchQuery.trim()
                ? "Tidak ada hasil pencarian"
                : statusFilter === "terdaftar"
                ? "Belum ada surat terdaftar"
                : statusFilter === "draft"
                ? "Belum ada draf naskah"
                : "Belum ada surat keluar"}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
              {hasActiveFilter
                ? "Coba ubah kata kunci pencarian atau pilih filter status lainnya."
                : canCreateAnyOutgoing
                ? "Ketuk tombol (+) pada navigasi bawah untuk membuat naskah dinas atau mencatat surat keluar."
                : "Belum ada surat keluar yang tercatat untuk Anda."}
            </Text>
          </GlassCard>
        ) : (
          <View style={styles.keluarCardList}>
            {filteredList.map((item) => {
              const statusMeta = resolveSuratKeluarStatusMeta(item.status, colors);
              const docTypeLabel = resolveOutgoingDocTypeLabel(item);
              const nomorDisplay = formatSuratKeluarNomorDisplay(item.no_surat);
              const tujuanText = item.tujuan_surat?.trim() || "-";

              return (
                <View
                  key={String(item.id)}
                  testID={`surat-keluar-card-${item.id}`}
                  style={[
                    styles.keluarCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  {/* 1. Document Identity Row */}
                  <View style={styles.keluarIdentityRow}>
                    <View style={styles.keluarIdentityLeft}>
                      <View
                        style={[
                          styles.keluarDocIconBox,
                          { backgroundColor: colors.softAccent },
                        ]}
                      >
                        <Ionicons
                          name={statusMeta.isDraft ? "create-outline" : "paper-plane-outline"}
                          size={18}
                          color={colors.accentFg}
                        />
                      </View>
                      <Text
                        testID={`surat-keluar-type-${item.id}`}
                        style={[
                          styles.keluarDocTypeText,
                          { color: colors.accentFg, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {docTypeLabel}
                      </Text>
                    </View>

                    <View style={styles.keluarIdentityRight}>
                      <View
                        testID={`surat-keluar-status-${item.id}`}
                        style={[styles.keluarStatusBadge, { backgroundColor: statusMeta.bg }]}
                      >
                        <Text
                          style={[
                            styles.keluarStatusBadgeText,
                            { color: statusMeta.fg, fontFamily: SURAT_FONT_FAMILY },
                          ]}
                        >
                          {statusMeta.badgeLabel}
                        </Text>
                      </View>

                      {canShowRowMenu ? (
                        <TouchableOpacity
                          testID={`surat-keluar-menu-${item.id}`}
                          onPress={() => setActiveMenuItem(item)}
                          style={styles.keluarMenuTrigger}
                          accessibilityRole="button"
                          accessibilityLabel="Menu tindakan surat keluar"
                          activeOpacity={0.75}
                        >
                          <Ionicons
                            name="ellipsis-vertical"
                            size={18}
                            color={colors.textSecondary}
                          />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* 2. Perihal & 3. Nomor Surat tanpa prefix */}
                  <View style={styles.keluarSubjectBlock}>
                    <Text
                      testID={`surat-keluar-perihal-${item.id}`}
                      style={[
                        styles.keluarPerihalText,
                        { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {item.perihal?.trim() || "-"}
                    </Text>
                    <Text
                      testID={`surat-keluar-nosurat-${item.id}`}
                      style={[
                        styles.keluarNoSuratText,
                        { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {nomorDisplay}
                    </Text>
                  </View>

                  {/* 4. Text-only Tujuan Surat (zero icons) */}
                  <View
                    testID={`surat-keluar-tujuan-section-${item.id}`}
                    style={styles.keluarTujuanBlock}
                  >
                    <Text
                      style={[
                        styles.keluarTujuanLabel,
                        { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Tujuan surat
                    </Text>
                    <Text
                      testID={`surat-keluar-tujuan-${item.id}`}
                      style={[
                        styles.keluarTujuanValue,
                        { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {tujuanText}
                    </Text>
                  </View>

                  {/* 5. Compact Date Panel (date appears once) */}
                  <View
                    testID={`surat-keluar-date-panel-${item.id}`}
                    style={[styles.keluarDatePanel, { backgroundColor: colors.bgDark }]}
                  >
                    <View style={styles.keluarDateLeft}>
                      <Ionicons name="calendar-outline" size={16} color={colors.accentFg} />
                      <Text
                        style={[
                          styles.keluarDateLabel,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Tanggal surat
                      </Text>
                    </View>
                    <Text
                      testID={`surat-keluar-date-${item.id}`}
                      style={[
                        styles.keluarDateValue,
                        { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      {formatDateIndo(item.tanggal_surat)}
                    </Text>
                  </View>

                  {/* 6. Full-width Soft Teal Primary Action */}
                  <TouchableOpacity
                    testID={`surat-keluar-preview-${item.id}`}
                    onPress={() => setPreviewItem(item)}
                    style={[
                      styles.keluarPreviewBtn,
                      {
                        backgroundColor: colors.softAccent,
                        borderColor: colors.accentSoftBorder,
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Pratinjau naskah ${item.perihal?.trim() || nomorDisplay}`}
                    activeOpacity={0.82}
                  >
                    <Ionicons name="eye-outline" size={16} color={colors.accentFg} />
                    <Text
                      style={[
                        styles.keluarPreviewBtnText,
                        { color: colors.accentFg, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Pratinjau naskah
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Preview & Print Web A4 Modal */}
      <SuratHtmlPreviewModal
        visible={Boolean(previewItem)}
        title={`Pratinjau ${previewItem ? resolveOutgoingDocTypeLabel(previewItem) : getTemplateLabel(undefined)}`}
        subtitle={
          previewItem ? formatSuratKeluarNomorDisplay(previewItem.no_surat) : "Dokumen A4 BKSDA Kaltim"
        }
        documentData={previewItem ? recordToSuratDinasHtmlInput(previewItem) : null}
        modalTestID="surat-keluar-preview-modal"
        closeBtnTestID="surat-keluar-preview-close-btn"
        printBtnTestID="surat-keluar-print-btn"
        onClose={() => setPreviewItem(null)}
      />

      {/* Contextual Action Menu Sheet (Edit & Hapus via Confirmation) */}
      <Modal
        visible={Boolean(activeMenuItem && canShowRowMenu)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setActiveMenuItem(null)}
      >
        <View style={styles.keluarSheetOverlay} accessibilityViewIsModal>
          <Pressable
            testID="surat-keluar-menu-backdrop"
            style={[styles.keluarSheetBackdrop, { backgroundColor: colors.fabBackdrop }]}
            accessible={false}
            onPress={() => setActiveMenuItem(null)}
          />
          {activeMenuItem ? (
            <View
              testID="surat-keluar-action-menu-modal"
              style={[
                styles.keluarSheetSurface,
                {
                  backgroundColor: colors.cardBg,
                  borderColor: colors.glassBorder,
                  paddingBottom: Math.max(20, insets.bottom + 16),
                },
              ]}
            >
              <View style={[styles.keluarSheetHandle, { backgroundColor: colors.fabHandle }]} />
              <View style={styles.keluarSheetHeaderRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[
                      styles.keluarSheetTitle,
                      { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                    ]}
                  >
                    {resolveOutgoingDocTypeLabel(activeMenuItem)}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.keluarSheetSub,
                      { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                    ]}
                  >
                    {formatSuratKeluarNomorDisplay(activeMenuItem.no_surat)}
                  </Text>
                </View>
                <TouchableOpacity
                  testID="surat-keluar-menu-close"
                  onPress={() => setActiveMenuItem(null)}
                  style={[
                    styles.keluarSheetCloseBtn,
                    { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Tutup menu tindakan surat keluar"
                  activeOpacity={0.75}
                >
                  <Ionicons name="close" size={19} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.keluarMenuOptionsList}>
                {canUpdateSuratKeluar ? (
                  <TouchableOpacity
                    testID="surat-keluar-menu-edit"
                    onPress={() => handleTriggerMenuAction("edit", activeMenuItem)}
                    style={[
                      styles.keluarMenuOptionBtn,
                      { backgroundColor: colors.bgDark, borderColor: colors.glassBorder },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Edit surat"
                    activeOpacity={0.82}
                  >
                    <Ionicons name="create-outline" size={18} color={colors.accentFg} />
                    <Text
                      style={[
                        styles.keluarMenuOptionText,
                        { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Edit surat
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : null}

                {canDeleteSuratKeluar ? (
                  <TouchableOpacity
                    testID="surat-keluar-menu-delete"
                    onPress={() => handleTriggerMenuAction("delete", activeMenuItem)}
                    style={[
                      styles.keluarMenuOptionBtn,
                      { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Hapus surat"
                    activeOpacity={0.82}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.dangerFg} />
                    <Text
                      style={[
                        styles.keluarMenuOptionText,
                        { color: colors.dangerFg, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Hapus surat
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.dangerFg} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      <ConfirmModal
        visible={Boolean(deletingItem)}
        title="Hapus Surat Keluar?"
        message={`Surat "${deletingItem ? formatSuratKeluarNomorDisplay(deletingItem.no_surat) : ""}" akan dihapus dari agenda surat keluar.`}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        iconName="trash-outline"
        variant="danger"
        customColors={colors}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </SuratShell>
  );
}

// =============================================================================
// 3. SuratKeluarFormScreen (Manual Create/Edit)
// =============================================================================

export function SuratKeluarFormScreen({
  navigation,
  route,
}: {
  navigation?: any;
  route?: { params?: { item?: SuratKeluarRecord } };
}) {
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const editingItem = route?.params?.item;

  return (
    <SuratKeluarFormBody
      key={editingItem ? `edit-${editingItem.id}` : "new"}
      nav={nav}
      editingItem={editingItem}
    />
  );
}

function SuratKeluarFormBody({
  nav,
  editingItem,
}: {
  nav: any;
  editingItem?: SuratKeluarRecord;
}) {
  const { colors, r, shadowXs } = useSuratTheme();

  const [noSurat, setNoSurat] = useState(editingItem?.no_surat || "");
  const [kodeKlasifikasi, setKodeKlasifikasi] = useState(
    editingItem?.kode_klasifikasi || "KAP.06.01"
  );
  const [tanggalSurat, setTanggalSurat] = useState(editingItem?.tanggal_surat || todayIsoDate());
  const [tujuanSurat, setTujuanSurat] = useState(editingItem?.tujuan_surat || "");
  const [perihal, setPerihal] = useState(editingItem?.perihal || "");
  const [sifat, setSifat] = useState(editingItem?.sifat || "Biasa");
  const [lampiran, setLampiran] = useState(editingItem?.lampiran || "1 Berkas");
  const [status, setStatus] = useState<"terdaftar" | "draft">(
    editingItem ? normalizeStatus(editingItem.status) : "terdaftar"
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!noSurat.trim() || !tanggalSurat.trim() || !tujuanSurat.trim() || !perihal.trim()) {
      setFormError("Mohon lengkapi No. Surat, Tgl. Surat, Tujuan Surat, dan Perihal.");
      return;
    }

    setFormError(null);
    setSaving(true);
    const payload = {
      no_surat: noSurat.trim(),
      kode_klasifikasi: kodeKlasifikasi.trim() || "KAP.06.01",
      tanggal_surat: tanggalSurat.trim(),
      tujuan_surat: tujuanSurat.trim(),
      perihal: perihal.trim(),
      sifat,
      lampiran: lampiran.trim() || "-",
      status,
    };

    try {
      if (editingItem?.id) {
        await apiClient.put(`/surat/surat-keluar/${encodeURIComponent(String(editingItem.id))}`, payload);
      } else {
        await apiClient.post("/surat/surat-keluar", payload);
      }
      nav?.navigate?.("Keluar");
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menyimpan surat keluar.";
      setFormError(msg);
      Alert.alert("Gagal Menyimpan", msg);
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  return (
    <SuratShell
      title={editingItem ? "Edit Surat Keluar" : "Input Surat Keluar"}
      subtitle="Persuratan • Registrasi Manual"
      onBackPress={() => nav?.navigate?.("Keluar")}
      backAccessibilityLabel="Kembali ke Agenda Surat Keluar"
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {formError ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{formError}</Text>
          </GlassCard>
        ) : null}

        <GlassCard
          style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Surat *</Text>
            <TextInput
              testID="surat-keluar-input-nosurat"
              style={inputStyle}
              value={noSurat}
              onChangeText={setNoSurat}
              placeholder="Contoh: S.120/K.18/TU/KAP.06.01/B/11/2026"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Kode Klasifikasi</Text>
              <TextInput
                style={inputStyle}
                value={kodeKlasifikasi}
                onChangeText={setKodeKlasifikasi}
                placeholder="KAP.06.01"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Surat *</Text>
              <TextInput
                testID="surat-keluar-input-tanggal"
                style={inputStyle}
                value={tanggalSurat}
                onChangeText={setTanggalSurat}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Tujuan / Penerima Surat *</Text>
            <TextInput
              testID="surat-keluar-input-tujuan"
              style={inputStyle}
              value={tujuanSurat}
              onChangeText={setTujuanSurat}
              placeholder="Instansi atau pejabat tujuan"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Perihal *</Text>
            <TextInput
              testID="surat-keluar-input-perihal"
              style={[...inputStyle, styles.textArea]}
              value={perihal}
              onChangeText={setPerihal}
              placeholder="Ringkasan perihal surat keluar..."
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Lampiran</Text>
            <TextInput
              style={inputStyle}
              value={lampiran}
              onChangeText={setLampiran}
              placeholder="1 Berkas"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <Text style={[styles.label, { color: colors.textSecondary }]}>Sifat Surat</Text>
          <View style={styles.chipWrap}>
            {SIFAT_OPTIONS.map((opt) => {
              const active = sifat === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => setSifat(opt)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 4 }]}>Status Agenda</Text>
          <View style={styles.chipWrap}>
            {(["terdaftar", "draft"] as const).map((st) => {
              const active = status === st;
              return (
                <TouchableOpacity
                  key={st}
                  onPress={() => setStatus(st)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                    {st === "terdaftar" ? "Terdaftar Resmi" : "Draft"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </GlassCard>

        <TouchableOpacity
          testID="surat-keluar-save-btn"
          onPress={() => void handleSave()}
          disabled={saving}
          style={[styles.primaryFullBtn, { backgroundColor: colors.accentSolid, opacity: saving ? 0.65 : 1 }, shadowXs]}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.accentOnSolid} />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.accentOnSolid} />
              <Text style={[styles.primaryFullBtnText, { color: colors.accentOnSolid }]}>
                {editingItem ? "Simpan Perubahan" : "Simpan Surat Keluar"}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SuratShell>
  );
}

// =============================================================================
// 4. SuratNaskahDinasScreen (3 Favorite Templates Permen 1/2025)
// =============================================================================

function cleanParagrafList(list: ParagrafItem[]): ParagrafItem[] {
  return list
    .map((item) => (typeof item === "string" ? item.trim() : item))
    .filter((item) => (typeof item === "string" ? item.length > 0 : Boolean(item)));
}

function buildInitialNaskahState(
  editingItem?: SuratKeluarRecord,
  fallbackTpl: FavoriteTemplateId = "surat_dinas"
) {
  if (editingItem) {
    const payload = editingItem.document_payload || {};
    const resolvedTpl: FavoriteTemplateId = isFavoriteTemplateId(payload.templateType)
      ? payload.templateType
      : isFavoriteTemplateId(editingItem.template_type)
      ? editingItem.template_type
      : fallbackTpl;
    const meta = FAVORITE_TEMPLATES.find((t) => t.id === resolvedTpl) || FAVORITE_TEMPLATES[0];
    const rawParagraf = Array.isArray(payload.paragraf)
      ? (payload.paragraf as ParagrafItem[]).filter(
          (p) => (typeof p === "string" && p.length > 0) || (p && typeof p === "object")
        )
      : [];
    const tembusanList = Array.isArray(payload.tembusan)
      ? payload.tembusan.map((t: any) => String(typeof t === "string" ? t : t?.text || "")).filter(Boolean)
      : [];
    const ythList = parseYthToList(
      payload.yth ? String(payload.yth) : editingItem.tujuan_surat,
      payload.ythList
    );
    const rawLampiran =
      payload.lampiranPage && typeof payload.lampiranPage === "object"
        ? {
            enabled: Boolean(payload.lampiranPage.enabled),
            orientation:
              payload.lampiranPage.orientation === "landscape"
                ? ("landscape" as const)
                : ("portrait" as const),
            headerTitle: String(
              payload.lampiranPage.headerTitle || getDefaultLampiranHeaderTitle(resolvedTpl)
            ),
            bodyTitle: String(payload.lampiranPage.bodyTitle || ""),
            paragraf:
              Array.isArray(payload.lampiranPage.paragraf) && payload.lampiranPage.paragraf.length > 0
                ? (payload.lampiranPage.paragraf as ParagrafItem[])
                : [""],
            showSignature: Boolean(payload.lampiranPage.showSignature),
          }
        : null;

    return {
      activeTemplate: resolvedTpl,
      nomor: String(payload.nomor || editingItem.no_surat || buildDefaultNomor(meta)),
      kotaTanggal: String(
        payload.kotaTanggal ||
          (editingItem.tanggal_surat ? formatIsoDateToIndo(editingItem.tanggal_surat) : getTodayIndoDate())
      ),
      sifat: String(payload.sifat || editingItem.sifat || "Biasa"),
      lampiran: String(payload.lampiran || editingItem.lampiran || "-"),
      perihal: String(payload.perihal || editingItem.perihal || ""),
      tujuanKepada: String(payload.tujuanKepada || editingItem.tujuan_surat || ""),
      tujuanDi: String(payload.tujuanDi || "Samarinda"),
      ythList,
      dari: String(payload.dari || meta.defaultDari),
      paragraf: rawParagraf.length > 0 ? rawParagraf : ([...meta.defaultParagraf] as ParagrafItem[]),
      jabatanPenandatangan: String(payload.jabatanPenandatangan || DEFAULT_KEPALA_BALAI.jabatan),
      namaPenandatangan: String(payload.namaPenandatangan || DEFAULT_KEPALA_BALAI.nama),
      nipPenandatangan: String(
        payload.nipPenandatangan !== undefined && payload.nipPenandatangan !== null
          ? payload.nipPenandatangan
          : DEFAULT_KEPALA_BALAI.nip
      ),
      tembusanList,
      lampiranPage: rawLampiran,
    };
  }

  const meta = FAVORITE_TEMPLATES.find((t) => t.id === fallbackTpl) || FAVORITE_TEMPLATES[0];
  return {
    activeTemplate: fallbackTpl,
    nomor: buildDefaultNomor(meta),
    kotaTanggal: getTodayIndoDate(),
    sifat: "Biasa",
    lampiran: meta.defaultLampiran,
    perihal: meta.defaultPerihal,
    tujuanKepada: meta.defaultTujuanKepada,
    tujuanDi: meta.defaultTujuanDi,
    ythList: [...meta.defaultYthList],
    dari: meta.defaultDari,
    paragraf: [...meta.defaultParagraf] as ParagrafItem[],
    jabatanPenandatangan: DEFAULT_KEPALA_BALAI.jabatan,
    namaPenandatangan: DEFAULT_KEPALA_BALAI.nama,
    nipPenandatangan: DEFAULT_KEPALA_BALAI.nip,
    tembusanList: [...meta.defaultTembusan],
    lampiranPage: null as LampiranPageData | null,
  };
}

type ParagrafInsertKind =
  | "plain"
  | "romanUpper"
  | "letterUpper"
  | "num"
  | "letter"
  | "roman"
  | "bracket"
  | "rincian"
  | "table";

function ParagrafListEditor({
  items,
  onChange,
  testIdPrefix,
  isMainScope = false,
  emptyPlaceholder,
}: {
  items: ParagrafItem[];
  onChange: (next: ParagrafItem[]) => void;
  testIdPrefix: string;
  isMainScope?: boolean;
  emptyPlaceholder?: string;
}) {
  const { colors } = useSuratTheme();
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});
  const [insertAfterIdx, setInsertAfterIdx] = useState<number | null>(null);
  const [expandedTableIdx, setExpandedTableIdx] = useState<number | null>(null);
  const [tablePasteIdx, setTablePasteIdx] = useState<number | null>(null);
  const [tablePasteText, setTablePasteText] = useState("");
  const [tablePasteHeaderFirst, setTablePasteHeaderFirst] = useState(true);
  const selectionRef = React.useRef<Record<number, { start: number; end: number }>>({});
  const activeTableFieldRef = React.useRef<{
    getValue: () => string;
    setValue: (next: string) => void;
    selection?: { start: number; end: number };
  } | null>(null);

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  const lastItem = items[items.length - 1];
  const minItems = isMainScope ? 2 : 1;
  const endsWithPenutup = isMainScope && items.length > 1 && typeof lastItem === "string";

  const resolveToolbarInsertIndex = () => (endsWithPenutup ? items.length - 1 : items.length);

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    if (endsWithPenutup && (idx === items.length - 1 || target === items.length - 1)) return;
    if (expandedTableIdx !== null) setExpandedTableIdx(null);
    const next = [...items];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    onChange(reindexParagraphMarkers(next));
  };

  const removeItem = (idx: number) => {
    if (isMainScope && idx === items.length - 1 && typeof items[idx] === "string") return;
    if (items.length <= minItems) return;
    setExpandedTableIdx(null);
    setTablePasteIdx(null);
    onChange(reindexParagraphMarkers(items.filter((_, i) => i !== idx)));
  };

  const insertBlockAt = (kind: ParagrafInsertKind, atIndex: number) => {
    let created: ParagrafItem;
    if (kind === "rincian") {
      created = {
        id: `rincian-${Date.now()}`,
        type: "rincian",
        items: [
          { id: "r1", label: "Hari/Tanggal", value: "" },
          { id: "r2", label: "Waktu", value: "" },
          { id: "r3", label: "Tempat", value: "" },
        ],
      };
    } else if (kind === "table") {
      created = {
        id: `table-${Date.now()}`,
        type: "table",
        headers: ["No", "Nama", "Keterangan"],
        rows: [["1", "", ""]],
      };
    } else if (kind === "plain") {
      created = "";
    } else {
      const cfgMap: Record<
        Exclude<ParagrafInsertKind, "plain" | "rincian" | "table">,
        { lvl: 1 | 2 | 3 | 4 | 5 | 6; paren?: boolean }
      > = {
        romanUpper: { lvl: 5 },
        letterUpper: { lvl: 6 },
        num: { lvl: 1 },
        letter: { lvl: 2 },
        roman: { lvl: 3 },
        bracket: { lvl: 3, paren: true },
      };
      const cfg = cfgMap[kind];
      const marker = getNextMarkerForSection(items, atIndex, cfg.lvl, Boolean(cfg.paren));
      created = `${marker} `;
    }
    const next = [...items];
    next.splice(atIndex, 0, created);
    onChange(reindexParagraphMarkers(next));
  };

  const applySmartPaste = (overrideText?: string) => {
    const raw = overrideText ?? pasteText;
    const parsed = parseRawDocumentText(raw);
    if (parsed.length === 0) return;
    setExpandedTableIdx(null);
    setTablePasteIdx(null);
    const nextList =
      isMainScope && parsed.length === 1
        ? [
            parsed[0],
            typeof lastItem === "string" && lastItem.trim()
              ? lastItem
              : "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.",
          ]
        : parsed;
    onChange(reindexParagraphMarkers(nextList));
    setPasteText("");
    setPasteOpen(false);
  };

  const isNoColHeader = (headers: string[]) => headers.length > 0 && isNoColumnHeader(headers[0]);

  const getTableAt = (tableIdx: number): ParagrafTableBlock | null => {
    const target = items[tableIdx];
    return target && typeof target === "object" && target.type === "table" ? target : null;
  };

  const updateTableAt = (tableIdx: number, patch: Partial<ParagrafTableBlock>) => {
    onChange(
      items.map((it, i) =>
        i === tableIdx && it && typeof it === "object" && it.type === "table" ? { ...it, ...patch } : it
      )
    );
  };

  const addColumnAt = (tableIdx: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    const prevColWidths = tbl.colWidths ?? tbl.columnWidths;
    updateTableAt(tableIdx, {
      headers: [...tbl.headers, `Kolom ${tbl.headers.length + 1}`],
      rows: tbl.rows.map((r) => addTableColumnToRow(r, tbl.headers.length)),
      colWidths: rebalanceColWidthsOnAdd(prevColWidths, tbl.headers),
    });
  };

  const removeColumnAt = (tableIdx: number, colIdx?: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl || tbl.headers.length <= 1) return;
    const removeIdx = colIdx !== undefined ? colIdx : tbl.headers.length - 1;
    const prevColWidths = tbl.colWidths ?? tbl.columnWidths;
    const nextColWidths =
      prevColWidths && prevColWidths.length === tbl.headers.length
        ? normalizeWidthPercents(prevColWidths.filter((_, i) => i !== removeIdx))
        : undefined;
    updateTableAt(tableIdx, {
      headers: tbl.headers.filter((_, i) => i !== removeIdx),
      rows: tbl.rows.map((r) => removeTableColumnFromRow(r, removeIdx, tbl.headers.length)),
      colWidths: nextColWidths,
      columnWidths: nextColWidths,
    });
  };

  const addDataRowAt = (tableIdx: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    const hasNoCol = isNoColHeader(tbl.headers);
    const nextNo = String(tbl.rows.filter((r) => !isTableSectionRow(r)).length + 1);
    const blank = tbl.headers.map((_, ci) => (ci === 0 && hasNoCol ? nextNo : ""));
    updateTableAt(tableIdx, { rows: [...tbl.rows, blank] });
  };

  const addSectionRowAt = (tableIdx: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    updateTableAt(tableIdx, { rows: [...tbl.rows, { kind: "section", text: "" }] });
  };

  const removeTableRowAt = (tableIdx: number, rowIndex: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl || tbl.rows.length <= 1) return;
    const filtered = tbl.rows.filter((_, j) => j !== rowIndex);
    const hasNoCol = isNoColHeader(tbl.headers);
    const dataOnly = filtered.filter((r) => !isTableSectionRow(r));
    const allNumeric =
      hasNoCol &&
      dataOnly.every((r) => {
        const { cells, spans } = getTableRowCellsAndSpans(r, tbl.headers.length);
        return spans[0] === 1 && /^\d*$/.test((cells[0] ?? "").trim());
      });
    if (!allNumeric) {
      updateTableAt(tableIdx, { rows: filtered });
      return;
    }
    let seq = 0;
    const normalized = filtered.map((r) => {
      if (isTableSectionRow(r)) return r;
      seq += 1;
      return updateTableDataCell(r, tbl.headers.length, 0, String(seq));
    });
    updateTableAt(tableIdx, { rows: normalized });
  };

  const moveTableRowAt = (tableIdx: number, ri: number, dir: -1 | 1) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    const target = ri + dir;
    if (target < 0 || target >= tbl.rows.length) return;
    const nextRows = [...tbl.rows];
    const [removed] = nextRows.splice(ri, 1);
    nextRows.splice(target, 0, removed);
    updateTableAt(tableIdx, { rows: nextRows });
  };

  const mergeCellRightAt = (tableIdx: number, ri: number, ci: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    updateTableAt(tableIdx, mergeTableCellRight(tbl, ri, ci));
  };

  const splitCellAt = (tableIdx: number, ri: number, ci: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl) return;
    updateTableAt(tableIdx, splitTableCell(tbl, ri, ci));
  };

  const adjustColWidthAt = (tableIdx: number, ci: number, deltaPct: number) => {
    const tbl = getTableAt(tableIdx);
    if (!tbl || tbl.headers.length <= 1) return;
    const cur = getNormalizedTableColWidths(tbl);
    const targetCol = ci < tbl.headers.length - 1 ? ci : ci - 1;
    const signedDelta = ci < tbl.headers.length - 1 ? deltaPct : -deltaPct;
    const nextWidths = resizeAdjacentTableCols(cur, targetCol, signedDelta, tbl.headers);
    updateTableAt(tableIdx, { colWidths: nextWidths, columnWidths: nextWidths });
  };

  const resetColWidthsAt = (tableIdx: number) => {
    updateTableAt(tableIdx, { colWidths: undefined, columnWidths: undefined });
  };

  const applyInlineMarkdownMarker = (
    current: string,
    fmt: "bold" | "italic" | "underline",
    sel?: { start: number; end: number }
  ): string => {
    const start = sel ? sel.start : current.length;
    const end = sel ? sel.end : current.length;
    const marker = fmt === "bold" ? "**" : fmt === "italic" ? "*" : "__";
    const sample = fmt === "bold" ? "teks tebal" : fmt === "italic" ? "teks miring" : "garis bawah";
    const selected = current.slice(start, end);
    const replacement = selected
      ? selected.startsWith(marker) && selected.endsWith(marker) && selected.length > marker.length * 2
        ? selected.slice(marker.length, -marker.length)
        : `${marker}${selected}${marker}`
      : `${marker}${sample}${marker}`;
    return current.slice(0, start) + replacement + current.slice(end);
  };

  const toggleInlineMarkdown = (idx: number, fmt: "bold" | "italic" | "underline") => {
    const current = items[idx];
    if (typeof current !== "string") return;
    const nextVal = applyInlineMarkdownMarker(current, fmt, selectionRef.current[idx]);
    onChange(items.map((it, i) => (i === idx ? nextVal : it)));
  };

  const triggerTableInlineFormat = (fmt: "bold" | "italic" | "underline") => {
    const target = activeTableFieldRef.current;
    if (!target) return;
    const nextVal = applyInlineMarkdownMarker(target.getValue(), fmt, target.selection);
    target.setValue(nextVal);
  };

  const levelChoices: { key: PointSwitchStyle; label: string }[] = [
    { key: "roman_upper", label: "I." },
    { key: "alpha_upper", label: "A." },
    { key: "num", label: "1." },
    { key: "alpha", label: "a." },
    { key: "roman_lower", label: "i." },
    { key: "num_paren", label: "1)" },
    { key: "plain", label: "Teks" },
  ];

  const detectActiveStyle = (txt: string, resolvedLvl?: 0 | 1 | 2 | 3 | 4 | 5 | 6): PointSwitchStyle => {
    const lvl = resolvedLvl ?? detectWebPointLevel(txt);
    if (lvl === 5) return "roman_upper";
    if (lvl === 6) return "alpha_upper";
    if (lvl === 1) return "num";
    if (lvl === 2) return "alpha";
    if (lvl === 3) {
      const sp = splitPointMarker(txt);
      return sp?.marker.endsWith(")") ? "num_paren" : "roman_lower";
    }
    return "plain";
  };

  const getInsertHelperForRef = (refLvl: number): { child: ParagrafInsertKind; sibling: ParagrafInsertKind } => {
    const child: ParagrafInsertKind =
      refLvl === 5
        ? "letterUpper"
        : refLvl === 6
        ? "num"
        : refLvl === 1
        ? "letter"
        : refLvl === 2
        ? "roman"
        : refLvl === 3
        ? "bracket"
        : "num";
    const sibling: ParagrafInsertKind =
      refLvl === 5
        ? "romanUpper"
        : refLvl === 6
        ? "letterUpper"
        : refLvl === 1
        ? "num"
        : refLvl === 2
        ? "letter"
        : refLvl === 3
        ? "roman"
        : refLvl === 4
        ? "bracket"
        : "plain";
    return { child, sibling };
  };

  const insertModalRefLvl =
    insertAfterIdx !== null
      ? (() => {
          const refItem = items[insertAfterIdx];
          return typeof refItem === "string"
            ? walkTorContext(items, insertAfterIdx).targetLevel
            : getPrevTextPointLevel(items, insertAfterIdx);
        })()
      : 0;
  const insertHelper = getInsertHelperForRef(insertModalRefLvl);

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.chipWrap}>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-paragraph-btn`}
          onPress={() => insertBlockAt("plain", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Ionicons name="add" size={14} color={colors.textDark} />
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>Paragraf</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertBlockAt("romanUpper", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Bab I.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertBlockAt("letterUpper", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Sub A.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-point-btn`}
          onPress={() => insertBlockAt("num", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Poin 1.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertBlockAt("letter", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Sub a.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertBlockAt("roman", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Butir i.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertBlockAt("bracket", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Butir 1)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-rincian-btn`}
          onPress={() => insertBlockAt("rincian", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Rincian</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-table-btn`}
          onPress={() => insertBlockAt("table", resolveToolbarInsertIndex())}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Tabel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-smart-paste-toggle`}
          onPress={() => setPasteOpen((prev) => !prev)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
        >
          <Ionicons name="clipboard-outline" size={13} color={colors.accentFg} />
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tempel Teks Utuh</Text>
        </TouchableOpacity>
      </View>

      {pasteOpen ? (
        <View
          style={[
            styles.subEditorCard,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.accentSoftBorder },
          ]}
        >
          <View style={styles.recentHeader}>
            <Text style={[styles.helperSmallText, { color: colors.accentFg, fontWeight: "700", flex: 1 }]}>
              Tempel &amp; Parse Naskah Dinas Bertingkat Otomatis
            </Text>
            <TouchableOpacity onPress={() => setPasteOpen(false)}>
              <Ionicons name="close" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>
            Salin teks utuh (Bab I., Sub A., poin 1., sub a., butir i./1), rincian Hari/Tanggal : ..., maupun tabel Excel/Word bertab). Sistem memecah otomatis.
          </Text>
          <TextInput
            testID={`${testIdPrefix}-smart-paste-input`}
            style={[...inputStyle, styles.paragraphTextArea, { backgroundColor: colors.cardBg }]}
            value={pasteText}
            onChangeText={setPasteText}
            placeholder="Tempel teks naskah di sini..."
            placeholderTextColor={colors.textMuted}
            multiline
          />
          {isMainScope ? (
            <TouchableOpacity
              testID={`${testIdPrefix}-load-simata-btn`}
              onPress={() => {
                setPasteText(SAMPLE_SIMATA_BKN_TEXT);
                applySmartPaste(SAMPLE_SIMATA_BKN_TEXT);
              }}
              style={[
                styles.miniPillBtn,
                styles.rowCompactGap,
                { backgroundColor: colors.cardBg, borderColor: colors.accentSoftBorder },
              ]}
            >
              <Ionicons name="sparkles-outline" size={14} color={colors.accentFg} />
              <Text style={[styles.chipText, { color: colors.accentFg }]}>
                Muat Contoh Simata BKN (31 Butir)
              </Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.row2}>
            <TouchableOpacity
              onPress={() => setPasteOpen(false)}
              style={[styles.miniPillBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
            >
              <Text style={[styles.chipText, { color: colors.textSecondary }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID={`${testIdPrefix}-smart-paste-apply`}
              onPress={() => applySmartPaste()}
              style={[styles.miniPillBtn, { backgroundColor: colors.accentSolid, borderColor: colors.accentSolid }]}
            >
              <Text style={[styles.chipText, { color: colors.accentOnSolid }]}>
                Terapkan ke {isMainScope ? "Dokumen" : "Lampiran"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {items.map((item, idx) => {
        const isRincian = Boolean(item && typeof item === "object" && item.type === "rincian");
        const isTable = Boolean(item && typeof item === "object" && item.type === "table");
        const isStructured = isRincian || isTable;
        const prevLvl = getPrevTextPointLevel(items, idx);
        const torCtx = walkTorContext(items, idx);
        const lvl = isStructured || typeof item !== "string" ? 0 : torCtx.targetLevel;
        const isPenutup = isMainScope && !isStructured && idx === items.length - 1 && items.length > 1;
        const isPembuka = isMainScope && !isStructured && idx === 0;
        const isExpanded = Boolean(expandedMap[idx]);
        const torBaseIndent = (torCtx.hasUpperRoman ? 10 : 0) + (torCtx.hasUpperLetter ? 8 : 0);

        const badgeLabel = isRincian
          ? `${idx + 1}. Blok Rincian / Jadwal`
          : isTable && typeof item === "object" && item.type === "table"
          ? `${idx + 1}. Blok Tabel (${item.headers.length}x${item.rows.length})`
          : isPenutup
          ? `${idx + 1}. Penutup (Bawah)`
          : lvl === 5
          ? `${idx + 1}. Bab Utama (I.)`
          : lvl === 6
          ? `${idx + 1}. Sub-Bab (A.)`
          : lvl === 1
          ? `${idx + 1}. Poin Utama (Tingkat 1)`
          : lvl === 2
          ? `${idx + 1}. Sub-Poin (Tingkat 2)`
          : lvl === 3
          ? `${idx + 1}. Sub-Butir (Tingkat 3)`
          : lvl === 4
          ? `${idx + 1}. Sub-Butir (Tingkat 4)`
          : isPembuka
          ? `${idx + 1}. Pembuka`
          : `${idx + 1}. Paragraf Biasa`;

        const indentMargin = isRincian
          ? torBaseIndent + (prevLvl >= 2 ? 16 : 8)
          : isTable
          ? torBaseIndent + (prevLvl >= 2 ? 16 : prevLvl === 1 ? 8 : 0)
          : lvl === 5
          ? 0
          : lvl === 6
          ? torCtx.hasUpperRoman
            ? 10
            : 6
          : lvl === 1
          ? torBaseIndent
          : lvl === 2
          ? torBaseIndent + 10
          : lvl === 3
          ? torBaseIndent + 18
          : lvl === 4
          ? torBaseIndent + 24
          : !isPembuka && !isPenutup && torCtx.hasUpperRoman
          ? 10
          : 0;

        const cardLeftAccentStyle = {
          borderLeftWidth: lvl === 5 ? 4 : lvl >= 1 || isStructured ? 3 : 1,
          borderLeftColor:
            lvl === 5 || lvl === 6 || lvl === 1
              ? colors.accentSolid
              : isPenutup
              ? colors.warningBorder
              : colors.glassBorder,
        };

        const blockHeader = (isTextBlock = false) => (
          <View style={styles.blockToolbar}>
            <View
              style={[
                styles.miniChip,
                {
                  backgroundColor: isPenutup ? colors.warningBg : colors.cardBg,
                  borderColor: isPenutup ? colors.warningBorder : colors.glassBorder,
                  flexShrink: 1,
                },
              ]}
            >
              <Text
                style={[styles.miniChipText, { color: isPenutup ? colors.warningFg : colors.accentFg }]}
                numberOfLines={1}
              >
                {badgeLabel}
              </Text>
            </View>
            <View style={styles.blockToolbarActions}>
              {idx > 0 && !isPenutup ? (
                <TouchableOpacity
                  onPress={() => moveItem(idx, -1)}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="arrow-up" size={13} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
              {idx < items.length - 1 && !(endsWithPenutup && idx === items.length - 2) ? (
                <TouchableOpacity
                  onPress={() => moveItem(idx, 1)}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="arrow-down" size={13} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
              {!isPenutup ? (
                <TouchableOpacity
                  testID={`${testIdPrefix}-insert-below-${idx}`}
                  onPress={() => setInsertAfterIdx(idx)}
                  style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                >
                  <Text style={[styles.miniChipText, { color: colors.accentFg }]}>+ Sisipkan</Text>
                </TouchableOpacity>
              ) : null}
              {isTextBlock ? (
                <TouchableOpacity
                  testID={`${testIdPrefix}-paragraph-expand-${idx}`}
                  onPress={() => setExpandedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons
                    name={isExpanded ? "contract-outline" : "expand-outline"}
                    size={13}
                    color={colors.accentFg}
                  />
                </TouchableOpacity>
              ) : null}
              {!isPenutup && items.length > minItems ? (
                <TouchableOpacity
                  onPress={() => removeItem(idx)}
                  style={[styles.miniIconBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                >
                  <Ionicons name="trash-outline" size={13} color={colors.dangerFg} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        );

        if (item && typeof item === "object" && item.type === "rincian") {
          const updateRincian = (nextRows: ParagrafRincianItem[]) => {
            onChange(items.map((it, i) => (i === idx ? { ...item, items: nextRows } : it)));
          };
          const availablePresets = RINCIAN_PRESET_LABELS.filter(
            (preset) => !item.items.some((r) => r.label.trim().toLowerCase() === preset.toLowerCase())
          );
          return (
            <View
              key={`blk-${idx}`}
              style={[
                styles.subEditorCard,
                {
                  marginLeft: indentMargin,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.glassBorder,
                },
                cardLeftAccentStyle,
              ]}
            >
              {blockHeader()}
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  onPress={() =>
                    updateRincian([...item.items, { id: `r-${Date.now()}`, label: "", value: "" }])
                  }
                  style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                >
                  <Text style={[styles.miniChipText, { color: colors.accentFg }]}>+ Baris</Text>
                </TouchableOpacity>
                {availablePresets.map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    onPress={() =>
                      updateRincian([
                        ...item.items,
                        { id: `r-${Date.now()}-${preset}`, label: preset, value: "" },
                      ])
                    }
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>+ {preset}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {item.items.map((row, rIdx) => (
                <View key={`r-${idx}-${rIdx}`} style={styles.row2}>
                  <TextInput
                    style={[...inputStyle, { flex: 0.9, backgroundColor: colors.cardBg, paddingVertical: 7 }]}
                    value={row.label}
                    onChangeText={(val) =>
                      updateRincian(item.items.map((r, ri) => (ri === rIdx ? { ...r, label: val } : r)))
                    }
                    placeholder="Label"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TextInput
                    style={[...inputStyle, { flex: 1.4, backgroundColor: colors.cardBg, paddingVertical: 7 }]}
                    value={row.value}
                    onChangeText={(val) =>
                      updateRincian(item.items.map((r, ri) => (ri === rIdx ? { ...r, value: val } : r)))
                    }
                    placeholder="Isi rincian"
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />
                  {item.items.length > 1 ? (
                    <TouchableOpacity
                      onPress={() => updateRincian(item.items.filter((_, ri) => ri !== rIdx))}
                      style={[
                        styles.dangerActionBtn,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                    >
                      <Ionicons name="close" size={14} color={colors.dangerFg} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          );
        }

        if (item && typeof item === "object" && item.type === "table") {
          const previewWidths = getNormalizedTableColWidths(item);
          const previewRows = item.rows.slice(0, 3);
          return (
            <View
              key={`blk-${idx}`}
              style={[
                styles.subEditorCard,
                {
                  marginLeft: indentMargin,
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.glassBorder,
                },
                cardLeftAccentStyle,
              ]}
            >
              {blockHeader()}
              <TouchableOpacity
                testID={`${testIdPrefix}-table-expand-${idx}`}
                activeOpacity={0.85}
                onPress={() => {
                  setExpandedTableIdx(idx);
                  setTablePasteIdx(null);
                  activeTableFieldRef.current = null;
                }}
                style={[
                  styles.tableRowBox,
                  { backgroundColor: colors.cardBg, borderColor: colors.accentSoftBorder },
                ]}
              >
                <View style={styles.blockToolbar}>
                  <View style={[styles.rowCompactGap, { flex: 1 }]}>
                    <Ionicons name="grid-outline" size={14} color={colors.accentFg} />
                    <Text
                      style={[styles.helperSmallText, { color: colors.textDark, fontWeight: "700", flex: 1 }]}
                      numberOfLines={1}
                    >
                      {item.headers.length} Kolom × {item.rows.length} Baris ({item.headers.join(", ")})
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.miniChip,
                      styles.rowCompactGap,
                      { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                    ]}
                  >
                    <Ionicons name="expand-outline" size={12} color={colors.accentFg} />
                    <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Perluas &amp; Edit</Text>
                  </View>
                </View>

                <View
                  style={{
                    flexDirection: "row",
                    backgroundColor: colors.surfaceMuted,
                    borderRadius: 6,
                    paddingVertical: 4,
                    paddingHorizontal: 6,
                    gap: 6,
                    alignItems: "center",
                  }}
                >
                  {item.headers.map((h, hi) => (
                    <Text
                      key={`pv-th-${idx}-${hi}`}
                      style={[
                        styles.helperSmallText,
                        { color: colors.textSecondary, fontWeight: "700", flex: previewWidths[hi] ?? 1 },
                      ]}
                      numberOfLines={1}
                    >
                      {h || `Kol ${hi + 1}`}
                    </Text>
                  ))}
                  <Text
                    style={[styles.helperSmallText, { color: colors.textMuted, fontWeight: "700", width: 40, textAlign: "center" }]}
                    numberOfLines={1}
                  >
                    Aksi
                  </Text>
                </View>

                {previewRows.map((row, ri) => {
                  if (isTableSectionRow(row)) {
                    return (
                      <View
                        key={`pv-tr-${idx}-${ri}`}
                        style={{ flexDirection: "row", paddingHorizontal: 6, paddingVertical: 2, gap: 6, alignItems: "center" }}
                      >
                        <Text
                          style={[
                            styles.helperSmallText,
                            { color: colors.accentFg, fontWeight: "700", fontStyle: "italic", flex: 1 },
                          ]}
                          numberOfLines={1}
                        >
                          {row.text || "(Judul / Pemisah Bagian)"}
                        </Text>
                        <Text style={[styles.helperSmallText, { color: colors.textMuted, width: 40, textAlign: "center" }]}>
                          •••
                        </Text>
                      </View>
                    );
                  }
                  const { cells, spans } = getTableRowCellsAndSpans(row, item.headers.length);
                  return (
                    <View
                      key={`pv-tr-${idx}-${ri}`}
                      style={{ flexDirection: "row", paddingHorizontal: 6, paddingVertical: 2, gap: 6, alignItems: "center" }}
                    >
                      {item.headers.map((_, ci) => {
                        const span = spans[ci] ?? 1;
                        if (span <= 0) return null;
                        const spanFlex = previewWidths
                          .slice(ci, ci + span)
                          .reduce((sum, w) => sum + w, 0);
                        return (
                          <Text
                            key={`pv-td-${idx}-${ri}-${ci}`}
                            style={[styles.helperSmallText, { color: colors.textDark, flex: spanFlex || span }]}
                            numberOfLines={1}
                          >
                            {cells[ci] || "-"}
                          </Text>
                        );
                      })}
                      <Text style={[styles.helperSmallText, { color: colors.textMuted, width: 40, textAlign: "center" }]}>
                        ↓ 🗑
                      </Text>
                    </View>
                  );
                })}

                <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>
                  {item.rows.length > 3
                    ? `+${item.rows.length - 3} baris lainnya • Ketuk untuk perluas, gabung sel & edit aksi`
                    : "Ketuk untuk perluas, atur lebar, gabung sel & edit tabel"}
                </Text>
              </TouchableOpacity>
            </View>
          );
        }

        const pText = typeof item === "string" ? item : "";
        const activeStyle = detectActiveStyle(pText, lvl);
        const placeholderText =
          emptyPlaceholder ||
          (isPenutup
            ? "Tulis isi penutup naskah..."
            : lvl === 1
            ? "Tulis isi poin utama..."
            : lvl === 2
            ? "Tulis isi sub-poin..."
            : lvl >= 3 && lvl <= 4
            ? "Tulis isi butir..."
            : `Tulis isi paragraf ${idx + 1}... (**tebal** / *miring*)`);

        return (
          <View
            key={`blk-${idx}`}
            style={[
              styles.subEditorCard,
              {
                marginLeft: indentMargin,
                backgroundColor: isPenutup ? colors.warningBg : colors.surfaceMuted,
                borderColor: isPenutup ? colors.warningBorder : colors.glassBorder,
              },
              cardLeftAccentStyle,
            ]}
          >
            {blockHeader(true)}
            <View style={styles.chipWrap}>
              {!isPenutup ? (
                <Text style={[styles.helperSmallText, { color: colors.textMuted, fontWeight: "600", alignSelf: "center" }]}>
                  Level:
                </Text>
              ) : null}
              {!isPenutup
                ? levelChoices.map((lvlOpt) => {
                    const selected = activeStyle === lvlOpt.key;
                    return (
                      <TouchableOpacity
                        key={lvlOpt.key}
                        onPress={() => onChange(switchParagraphItemStyle(items, idx, lvlOpt.key))}
                        style={[
                          styles.miniChip,
                          {
                            backgroundColor: selected ? colors.accentSolid : colors.cardBg,
                            borderColor: selected ? colors.accentSolid : colors.glassBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.miniChipText,
                            { color: selected ? colors.accentOnSolid : colors.textSecondary },
                          ]}
                        >
                          {lvlOpt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                : null}
              <TouchableOpacity
                onPress={() => toggleInlineMarkdown(idx, "bold")}
                style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
              >
                <Text style={[styles.miniChipText, { color: colors.textDark, fontWeight: "900" }]}>B</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => toggleInlineMarkdown(idx, "italic")}
                style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
              >
                <Text style={[styles.miniChipText, { color: colors.textDark, fontStyle: "italic" }]}>I</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => toggleInlineMarkdown(idx, "underline")}
                style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
              >
                <Text
                  style={[styles.miniChipText, { color: colors.textDark, textDecorationLine: "underline" }]}
                >
                  U
                </Text>
              </TouchableOpacity>
            </View>
            <TextInput
              testID={`${testIdPrefix}-paragraph-${idx}`}
              style={[
                ...inputStyle,
                styles.paragraphTextArea,
                {
                  minHeight: isExpanded ? 260 : lvl === 5 || lvl === 6 ? 56 : lvl >= 1 || isPenutup ? 78 : 116,
                  backgroundColor: colors.cardBg,
                },
                lvl === 5 || lvl === 6 ? { fontWeight: "700" } : null,
              ]}
              value={pText}
              onChangeText={(val) => onChange(items.map((it, i) => (i === idx ? val : it)))}
              onSelectionChange={(e) => {
                selectionRef.current[idx] = e.nativeEvent.selection;
              }}
              placeholder={placeholderText}
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>
        );
      })}

      {/* Modal Editor Tabel Lebar Penuh (Web-Parity Perluas & Edit) */}
      {(() => {
        const activeTableIdx = expandedTableIdx;
        const activeTableItem = activeTableIdx !== null ? items[activeTableIdx] : null;
        const activeTable =
          activeTableItem && typeof activeTableItem === "object" && activeTableItem.type === "table"
            ? activeTableItem
            : null;
        if (activeTable === null || activeTableIdx === null) return null;

        const colWidths = getNormalizedTableColWidths(activeTable);
        const editorColWeights = colWidths.map((w) => Math.max(18, w));
        const useHorizontalScroll = activeTable.headers.length > 4;
        const actionColWidth = 52;
        const rawCustomWidths = activeTable.colWidths ?? activeTable.columnWidths;
        const hasCustomWidths =
          Array.isArray(rawCustomWidths) && rawCustomWidths.length === activeTable.headers.length;
        const colPxWidths = activeTable.headers.map((h, ci) =>
          Math.max(
            ci === 0 && isNoColumnHeader(h) ? 60 : 118,
            Math.round(((colWidths[ci] ?? 100 / activeTable.headers.length) / 100) * (activeTable.headers.length * 140))
          )
        );
        const totalPxWidth = colPxWidths.reduce((sum, w) => sum + w, 0);
        const showTablePaste = tablePasteIdx === activeTableIdx;

        const getSpanStyle = (startCol: number, span: number) => {
          if (useHorizontalScroll) {
            const w = colPxWidths.slice(startCol, startCol + span).reduce((s, v) => s + v, 0);
            return { width: w };
          }
          const pct = editorColWeights.slice(startCol, startCol + span).reduce((s, v) => s + v, 0);
          return { flex: pct || span, minWidth: 0 };
        };

        const closeTableModal = () => {
          setExpandedTableIdx(null);
          setTablePasteIdx(null);
          activeTableFieldRef.current = null;
        };

        const gridContent = (
          <View
            style={{
              width: useHorizontalScroll ? totalPxWidth + actionColWidth : "100%",
              borderWidth: 1,
              borderColor: colors.glassBorder,
              borderRadius: 10,
              overflow: "hidden",
              backgroundColor: colors.cardBg,
            }}
          >
            {/* Header Row */}
            <View
              style={{
                flexDirection: "row",
                backgroundColor: colors.surfaceMuted,
                borderBottomWidth: 1,
                borderColor: colors.glassBorder,
              }}
            >
              {activeTable.headers.map((h, hi) => (
                <View
                  key={`mth-${activeTableIdx}-${hi}`}
                  style={[
                    getSpanStyle(hi, 1),
                    {
                      borderRightWidth: 1,
                      borderColor: colors.glassBorder,
                      padding: 3,
                      gap: 3,
                    },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                    <TextInput
                      style={[
                        ...inputStyle,
                        {
                          flex: 1,
                          minWidth: 0,
                          backgroundColor: colors.cardBg,
                          paddingVertical: 4,
                          paddingHorizontal: 3,
                          fontWeight: "700",
                          fontSize: 11.5,
                          textAlign: hi === 0 && isNoColumnHeader(h) ? "center" : "left",
                        },
                      ]}
                      value={h}
                      onFocus={() => {
                        activeTableFieldRef.current = {
                          getValue: () => getTableAt(activeTableIdx)?.headers[hi] ?? h,
                          setValue: (val) => {
                            const curTbl = getTableAt(activeTableIdx);
                            if (!curTbl) return;
                            updateTableAt(activeTableIdx, {
                              headers: curTbl.headers.map((hdr, j) => (j === hi ? val : hdr)),
                            });
                          },
                        };
                      }}
                      onSelectionChange={(e) => {
                        if (activeTableFieldRef.current) {
                          activeTableFieldRef.current.selection = e.nativeEvent.selection;
                        }
                      }}
                      onChangeText={(val) =>
                        updateTableAt(activeTableIdx, {
                          headers: activeTable.headers.map((hdr, j) => (j === hi ? val : hdr)),
                        })
                      }
                      placeholder={`Kol ${hi + 1}`}
                      placeholderTextColor={colors.textMuted}
                    />
                    {activeTable.headers.length > 1 ? (
                      <TouchableOpacity
                        testID={`${testIdPrefix}-table-del-col-${hi}`}
                        onPress={() => removeColumnAt(activeTableIdx, hi)}
                        style={{ padding: 1 }}
                      >
                        <Ionicons name="close" size={12} color={colors.dangerFg} />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {activeTable.headers.length > 1 ? (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 2,
                      }}
                    >
                      <TouchableOpacity
                        onPress={() => adjustColWidthAt(activeTableIdx, hi, -5)}
                        style={{
                          width: 17,
                          height: 17,
                          borderRadius: 4,
                          borderWidth: 1,
                          borderColor: colors.glassBorder,
                          backgroundColor: colors.cardBg,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textSecondary }}>-</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => adjustColWidthAt(activeTableIdx, hi, 5)}
                        style={{
                          width: 17,
                          height: 17,
                          borderRadius: 4,
                          borderWidth: 1,
                          borderColor: colors.glassBorder,
                          backgroundColor: colors.cardBg,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textSecondary }}>+</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ))}
              <View
                style={{
                  width: actionColWidth,
                  padding: 5,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={[styles.helperSmallText, { color: colors.textSecondary, fontWeight: "700" }]}>
                  Aksi
                </Text>
              </View>
            </View>

            {/* Column Numbers Row */}
            {activeTable.showColumnNumbers ? (
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: colors.cardBg,
                  borderBottomWidth: 1,
                  borderColor: colors.glassBorder,
                }}
              >
                {activeTable.headers.map((_, hi) => (
                  <View
                    key={`mcn-${activeTableIdx}-${hi}`}
                    style={[
                      getSpanStyle(hi, 1),
                      {
                        borderRightWidth: 1,
                        borderColor: colors.glassBorder,
                        paddingVertical: 4,
                        alignItems: "center",
                      },
                    ]}
                  >
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>{hi + 1}</Text>
                  </View>
                ))}
                <View style={{ width: actionColWidth }} />
              </View>
            ) : null}

            {/* Body Rows */}
            {activeTable.rows.map((row, ri) => {
              const isLast = ri === activeTable.rows.length - 1;
              const isOnlyRow = activeTable.rows.length <= 1;
              const rowActions = (
                <View
                  style={{
                    width: actionColWidth,
                    paddingHorizontal: 3,
                    paddingVertical: 4,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    backgroundColor: colors.surfaceMuted,
                  }}
                >
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-row-down-${ri}`}
                    disabled={isLast}
                    onPress={() => moveTableRowAt(activeTableIdx, ri, 1)}
                    style={{ padding: 2, opacity: isLast ? 0.3 : 1 }}
                  >
                    <Ionicons name="arrow-down" size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-row-del-${ri}`}
                    disabled={isOnlyRow}
                    onPress={() => removeTableRowAt(activeTableIdx, ri)}
                    style={{ padding: 2, opacity: isOnlyRow ? 0.3 : 1 }}
                  >
                    <Ionicons name="trash-outline" size={14} color={colors.dangerFg} />
                  </TouchableOpacity>
                </View>
              );

              if (isTableSectionRow(row)) {
                return (
                  <View
                    key={`mtr-${activeTableIdx}-${ri}`}
                    style={{
                      flexDirection: "row",
                      backgroundColor: colors.surfaceMuted,
                      borderBottomWidth: !isLast ? 1 : 0,
                      borderColor: colors.glassBorder,
                    }}
                  >
                    <View
                      style={[
                        useHorizontalScroll ? { width: totalPxWidth } : { flex: 100, minWidth: 0 },
                        {
                          borderRightWidth: 1,
                          borderColor: colors.glassBorder,
                          padding: 6,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                        },
                      ]}
                    >
                      <Text style={[styles.helperSmallText, { color: colors.textMuted, fontWeight: "700" }]}>
                        Judul
                      </Text>
                      <TextInput
                        style={[
                          ...inputStyle,
                          {
                            flex: 1,
                            minWidth: 0,
                            backgroundColor: colors.cardBg,
                            paddingVertical: 5,
                            paddingHorizontal: 8,
                            fontSize: 12,
                            fontWeight: "600",
                            textAlign: "center",
                          },
                        ]}
                        value={row.text}
                        onFocus={() => {
                          activeTableFieldRef.current = {
                            getValue: () => {
                              const curRow = getTableAt(activeTableIdx)?.rows[ri];
                              return curRow && isTableSectionRow(curRow) ? curRow.text : row.text;
                            },
                            setValue: (val) => {
                              const curTbl = getTableAt(activeTableIdx);
                              if (!curTbl) return;
                              updateTableAt(activeTableIdx, {
                                rows: curTbl.rows.map((r, j) => (j === ri ? { kind: "section", text: val } : r)),
                              });
                            },
                          };
                        }}
                        onSelectionChange={(e) => {
                          if (activeTableFieldRef.current) {
                            activeTableFieldRef.current.selection = e.nativeEvent.selection;
                          }
                        }}
                        onChangeText={(val) =>
                          updateTableAt(activeTableIdx, {
                            rows: activeTable.rows.map((r, j) => (j === ri ? { kind: "section", text: val } : r)),
                          })
                        }
                        placeholder="Contoh: Senin, 23 November 2026"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                    {rowActions}
                  </View>
                );
              }

              const { cells, spans } = getTableRowCellsAndSpans(row, activeTable.headers.length);
              return (
                <View
                  key={`mtr-${activeTableIdx}-${ri}`}
                  style={{
                    flexDirection: "row",
                    borderBottomWidth: !isLast ? 1 : 0,
                    borderColor: colors.glassBorder,
                  }}
                >
                  {activeTable.headers.map((hdr, ci) => {
                    const span = spans[ci] ?? 1;
                    if (span <= 0) return null;
                    const canMergeRight = ci + span < activeTable.headers.length;
                    const canSplit = span > 1;
                    return (
                      <View
                        key={`mtd-${activeTableIdx}-${ri}-${ci}`}
                        style={[
                          getSpanStyle(ci, span),
                          {
                            borderRightWidth: 1,
                            borderColor: colors.glassBorder,
                            padding: 4,
                            gap: 4,
                            backgroundColor: canSplit ? colors.accentSoft : colors.cardBg,
                          },
                        ]}
                      >
                        <TextInput
                          testID={`${testIdPrefix}-table-cell-${ri}-${ci}`}
                          style={[
                            ...inputStyle,
                            {
                              backgroundColor: colors.surfaceMuted,
                              paddingVertical: 5,
                              paddingHorizontal: 6,
                              fontSize: 12,
                              minHeight: 34,
                              textAlign: ci === 0 && isNoColumnHeader(hdr) && span === 1 ? "center" : "left",
                            },
                          ]}
                          value={cells[ci] ?? ""}
                          onFocus={() => {
                            activeTableFieldRef.current = {
                              getValue: () => {
                                const curTbl = getTableAt(activeTableIdx);
                                if (!curTbl) return cells[ci] ?? "";
                                const curRow = curTbl.rows[ri];
                                if (!curRow) return "";
                                return getTableRowCellsAndSpans(curRow, curTbl.headers.length).cells[ci] ?? "";
                              },
                              setValue: (val) => {
                                const curTbl = getTableAt(activeTableIdx);
                                if (!curTbl) return;
                                updateTableAt(activeTableIdx, {
                                  rows: curTbl.rows.map((r, j) =>
                                    j === ri ? updateTableDataCell(r, curTbl.headers.length, ci, val) : r
                                  ),
                                });
                              },
                            };
                          }}
                          onSelectionChange={(e) => {
                            if (activeTableFieldRef.current) {
                              activeTableFieldRef.current.selection = e.nativeEvent.selection;
                            }
                          }}
                          onChangeText={(val) =>
                            updateTableAt(activeTableIdx, {
                              rows: activeTable.rows.map((r, j) =>
                                j === ri ? updateTableDataCell(r, activeTable.headers.length, ci, val) : r
                              ),
                            })
                          }
                          placeholder={hdr || `Kol ${ci + 1}`}
                          placeholderTextColor={colors.textMuted}
                          multiline
                        />
                        {canMergeRight || canSplit ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                            {canSplit ? (
                              <TouchableOpacity
                                testID={`${testIdPrefix}-table-split-${ri}-${ci}`}
                                onPress={() => splitCellAt(activeTableIdx, ri, ci)}
                                style={[
                                  styles.miniChip,
                                  styles.rowCompactGap,
                                  {
                                    backgroundColor: colors.warningBg,
                                    borderColor: colors.warningBorder,
                                    paddingHorizontal: 6,
                                    paddingVertical: 2,
                                  },
                                ]}
                              >
                                <Ionicons name="contract-outline" size={11} color={colors.warningFg} />
                                <Text style={[styles.miniChipText, { color: colors.warningFg, fontSize: 10 }]}>
                                  Pisah ({span})
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {canMergeRight ? (
                              <TouchableOpacity
                                testID={`${testIdPrefix}-table-merge-${ri}-${ci}`}
                                onPress={() => mergeCellRightAt(activeTableIdx, ri, ci)}
                                style={[
                                  styles.miniChip,
                                  styles.rowCompactGap,
                                  {
                                    backgroundColor: colors.surfaceMuted,
                                    borderColor: colors.accentSoftBorder,
                                    paddingHorizontal: 6,
                                    paddingVertical: 2,
                                  },
                                ]}
                              >
                                <Ionicons name="arrow-forward-outline" size={11} color={colors.accentFg} />
                                <Text style={[styles.miniChipText, { color: colors.accentFg, fontSize: 10 }]}>
                                  Gabung
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  {rowActions}
                </View>
              );
            })}
          </View>
        );

        return (
          <Modal visible transparent animationType="fade" onRequestClose={closeTableModal}>
            <View testID={`${testIdPrefix}-table-modal`} style={styles.empModalOverlay}>
              <View
                style={[
                  styles.empModalCard,
                  {
                    backgroundColor: colors.cardBg,
                    borderColor: colors.glassBorder,
                    maxHeight: "92%",
                    width: "100%",
                    padding: 14,
                  },
                ]}
              >
                <View style={styles.recentHeader}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.tplName, { color: colors.textDark }]}>
                      Editor Tabel {isMainScope ? "" : "Lampiran "}Butir #{activeTableIdx + 1} (
                      {activeTable.headers.length} Kolom × {activeTable.rows.length} Baris)
                    </Text>
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>
                      Atur lebar (%) tiap kolom, gabung/pisah sel, atau kelola baris di kolom Aksi.
                    </Text>
                  </View>
                  <TouchableOpacity onPress={closeTableModal}>
                    <Ionicons name="close" size={22} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 360 }} nestedScrollEnabled>
                  {useHorizontalScroll ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator nestedScrollEnabled>
                      {gridContent}
                    </ScrollView>
                  ) : (
                    gridContent
                  )}
                </ScrollView>

                {/* Compact Action Bar (matching Web TabelBlockEditor) */}
                <View style={styles.chipWrap}>
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-add-row-btn`}
                    onPress={() => addDataRowAt(activeTableIdx)}
                    style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.accentFg }]}>+ Baris</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-add-section-btn`}
                    onPress={() => addSectionRowAt(activeTableIdx)}
                    style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textDark }]}>+ Judul / Pemisah</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-add-col-btn`}
                    onPress={() => addColumnAt(activeTableIdx)}
                    style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textDark }]}>+ Kolom</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID={`${testIdPrefix}-table-colnum-btn`}
                    onPress={() =>
                      updateTableAt(activeTableIdx, { showColumnNumbers: !activeTable.showColumnNumbers })
                    }
                    style={[
                      styles.miniChip,
                      {
                        backgroundColor: activeTable.showColumnNumbers ? colors.accentSolid : colors.surfaceMuted,
                        borderColor: activeTable.showColumnNumbers ? colors.accentSolid : colors.glassBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniChipText,
                        { color: activeTable.showColumnNumbers ? colors.accentOnSolid : colors.textSecondary },
                      ]}
                    >
                      # Nomor Kolom
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => triggerTableInlineFormat("bold")}
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textDark, fontWeight: "900" }]}>B</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => triggerTableInlineFormat("italic")}
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textDark, fontStyle: "italic" }]}>I</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => triggerTableInlineFormat("underline")}
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text
                      style={[styles.miniChipText, { color: colors.textDark, textDecorationLine: "underline" }]}
                    >
                      U
                    </Text>
                  </TouchableOpacity>
                  {hasCustomWidths ? (
                    <TouchableOpacity
                      onPress={() => resetColWidthsAt(activeTableIdx)}
                      style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    >
                      <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>Reset Lebar</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => {
                      setTablePasteIdx(showTablePaste ? null : activeTableIdx);
                      setTablePasteText("");
                      setTablePasteHeaderFirst(true);
                    }}
                    style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Tempel Excel/Word</Text>
                  </TouchableOpacity>
                </View>

                {showTablePaste ? (
                  <View
                    style={[
                      styles.tableRowBox,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.accentSoftBorder },
                    ]}
                  >
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>
                      Salin sel dari Excel, Sheets, atau Word (dipisah Tab / |):
                    </Text>
                    <TextInput
                      style={[...inputStyle, styles.paragraphTextArea, { minHeight: 80, backgroundColor: colors.cardBg }]}
                      value={tablePasteText}
                      onChangeText={setTablePasteText}
                      placeholder={"No\tNama\tKeterangan\n1\tBudi\tPeserta"}
                      placeholderTextColor={colors.textMuted}
                      multiline
                    />
                    <TouchableOpacity
                      onPress={() => setTablePasteHeaderFirst((prev) => !prev)}
                      style={styles.rowCompactGap}
                    >
                      <Ionicons
                        name={tablePasteHeaderFirst ? "checkbox" : "square-outline"}
                        size={18}
                        color={tablePasteHeaderFirst ? colors.accentFg : colors.textMuted}
                      />
                      <Text style={[styles.helperSmallText, { color: colors.textDark }]}>
                        Baris pertama adalah judul kolom
                      </Text>
                    </TouchableOpacity>
                    <View style={styles.row2}>
                      <TouchableOpacity
                        onPress={() => setTablePasteIdx(null)}
                        style={[styles.miniPillBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                      >
                        <Text style={[styles.chipText, { color: colors.textSecondary }]}>Batal</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          const parsedTbl = parseDelimitedTableText(tablePasteText, tablePasteHeaderFirst);
                          if (parsedTbl) {
                            updateTableAt(activeTableIdx, {
                              headers: parsedTbl.headers,
                              rows: parsedTbl.rows,
                              colWidths: undefined,
                              columnWidths: undefined,
                            });
                            setTablePasteIdx(null);
                            setTablePasteText("");
                          }
                        }}
                        style={[styles.miniPillBtn, { backgroundColor: colors.accentSolid, borderColor: colors.accentSolid }]}
                      >
                        <Text style={[styles.chipText, { color: colors.accentOnSolid }]}>Terapkan Tabel</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}

                <TouchableOpacity
                  testID={`${testIdPrefix}-table-modal-done`}
                  onPress={closeTableModal}
                  style={[styles.primaryFullBtn, { backgroundColor: colors.accentSolid }]}
                >
                  <Ionicons name="checkmark-circle-outline" size={18} color={colors.accentOnSolid} />
                  <Text style={[styles.primaryFullBtnText, { color: colors.accentOnSolid }]}>Selesai</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* Modal + Sisipkan di bawah blok tertentu */}
      <Modal
        visible={insertAfterIdx !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInsertAfterIdx(null)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>Sisipkan Setelah Blok #{(insertAfterIdx ?? 0) + 1}</Text>
              <TouchableOpacity onPress={() => setInsertAfterIdx(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {(
                [
                  { kind: insertHelper.child, label: "↳ + Sub-Butir Anak" },
                  { kind: insertHelper.sibling, label: "= + Poin Setara" },
                  { kind: "romanUpper", label: "I. Bab (Romawi Besar)" },
                  { kind: "letterUpper", label: "A. Sub-Bab (Huruf Kapital)" },
                  { kind: "num", label: "1. Poin Utama" },
                  { kind: "letter", label: "a. Sub-Poin Huruf" },
                  { kind: "roman", label: "i. Butir Romawi" },
                  { kind: "bracket", label: "1) Butir Kurung" },
                  { kind: "plain", label: "¶ Paragraf Biasa" },
                  { kind: "rincian", label: "Rincian (Hari/Tempat/Agenda)" },
                  { kind: "table", label: "Tabel (No / Nama / Keterangan)" },
                ] as { kind: ParagrafInsertKind; label: string }[]
              ).map((opt, oi) => (
                <TouchableOpacity
                  key={`${opt.kind}-${oi}`}
                  onPress={() => {
                    if (insertAfterIdx !== null) insertBlockAt(opt.kind, insertAfterIdx + 1);
                    setInsertAfterIdx(null);
                  }}
                  style={[styles.empOptionRow, { borderBottomColor: colors.glassBorder }]}
                >
                  <Text style={[styles.dropdownSelectText, { color: oi === 0 ? colors.accentFg : colors.textDark }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function SuratNaskahDinasScreen({
  navigation,
  route,
}: {
  navigation?: any;
  route?: { params?: { item?: SuratKeluarRecord; templateType?: FavoriteTemplateId } };
}) {
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const editingItem = route?.params?.item;
  const initialTemplate = route?.params?.templateType || "surat_dinas";

  return (
    <SuratNaskahFormBody
      key={editingItem ? `edit-${editingItem.id}` : `new-${initialTemplate}`}
      nav={nav}
      editingItem={editingItem}
      initialTemplate={initialTemplate}
    />
  );
}

function SuratNaskahFormBody({
  nav,
  editingItem,
  initialTemplate,
}: {
  nav: any;
  editingItem?: SuratKeluarRecord;
  initialTemplate: FavoriteTemplateId;
}) {
  const { colors, r, shadowXs } = useSuratTheme();
  const initial = buildInitialNaskahState(editingItem, initialTemplate);

  const [activeTemplate, setActiveTemplate] = useState<FavoriteTemplateId>(initial.activeTemplate);
  const [activeEditorTab, setActiveEditorTab] = useState<"main" | "lampiran">("main");
  const [nomor, setNomor] = useState(initial.nomor);
  const [kotaTanggal, setKotaTanggal] = useState(initial.kotaTanggal);
  const [sifat, setSifat] = useState(initial.sifat);
  const [lampiran, setLampiran] = useState(initial.lampiran);
  const [perihal, setPerihal] = useState(initial.perihal);
  const [tujuanKepada, setTujuanKepada] = useState(initial.tujuanKepada);
  const [tujuanDi, setTujuanDi] = useState(initial.tujuanDi);
  const [ythList, setYthList] = useState<string[]>(initial.ythList);
  const [dari, setDari] = useState(initial.dari);
  const [paragraf, setParagraf] = useState<ParagrafItem[]>(initial.paragraf);
  const [jabatanPenandatangan, setJabatanPenandatangan] = useState(initial.jabatanPenandatangan);
  const [namaPenandatangan, setNamaPenandatangan] = useState(initial.namaPenandatangan);
  const [nipPenandatangan, setNipPenandatangan] = useState(initial.nipPenandatangan);
  const [tembusanList, setTembusanList] = useState<string[]>(initial.tembusanList);
  const [lampiranPage, setLampiranPage] = useState<LampiranPageData | null>(initial.lampiranPage);
  const [saving, setSaving] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [tplModalVisible, setTplModalVisible] = useState(false);
  const [tplQuery, setTplQuery] = useState("");
  const [sifatModalVisible, setSifatModalVisible] = useState(false);
  const [ythPresetModalVisible, setYthPresetModalVisible] = useState(false);
  const [empModalVisible, setEmpModalVisible] = useState(false);
  const [employees, setEmployees] = useState<EmployeeSelectOption[]>([]);
  const [empLoading, setEmpLoading] = useState(false);
  const [empQuery, setEmpQuery] = useState("");

  const activeTemplateMeta = useMemo(
    () => FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0],
    [activeTemplate]
  );

  const filteredTemplates = useMemo(() => {
    const q = tplQuery.trim().toLowerCase();
    if (!q) return FAVORITE_TEMPLATES;
    return FAVORITE_TEMPLATES.filter(
      (tpl) =>
        tpl.name.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.prefixCode.toLowerCase().includes(q)
    );
  }, [tplQuery]);

  const nomorSegments = useMemo(
    () => decomposeNomorSegments(nomor, activeTemplate),
    [nomor, activeTemplate]
  );

  const applyTemplateDefaults = useCallback((tplId: FavoriteTemplateId) => {
    const next = buildInitialNaskahState(undefined, tplId);
    setActiveTemplate(next.activeTemplate);
    setNomor(next.nomor);
    setKotaTanggal(next.kotaTanggal);
    setSifat(next.sifat);
    setLampiran(next.lampiran);
    setPerihal(next.perihal);
    setTujuanKepada(next.tujuanKepada);
    setTujuanDi(next.tujuanDi);
    setYthList(next.ythList);
    setDari(next.dari);
    setParagraf(next.paragraf);
    setJabatanPenandatangan(next.jabatanPenandatangan);
    setNamaPenandatangan(next.namaPenandatangan);
    setNipPenandatangan(next.nipPenandatangan);
    setTembusanList(next.tembusanList);
    setLampiranPage(null);
  }, []);

  const handleSelectTemplate = (tplId: FavoriteTemplateId) => {
    if (editingItem) {
      setActiveTemplate(tplId);
      const meta = FAVORITE_TEMPLATES.find((t) => t.id === tplId) || FAVORITE_TEMPLATES[0];
      if (!dari.trim() && meta.defaultDari) setDari(meta.defaultDari);
      return;
    }
    applyTemplateDefaults(tplId);
  };

  const handleClearForm = () => {
    const meta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
    setNomor(buildDefaultNomor(meta));
    setKotaTanggal(getTodayIndoDate());
    setSifat("Biasa");
    setLampiran("-");
    setPerihal("");
    setTujuanKepada("");
    setTujuanDi("Samarinda");
    setYthList([""]);
    setDari(meta.defaultDari);
    const defaultClosing =
      meta.defaultParagraf[meta.defaultParagraf.length - 1] ||
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.";
    setParagraf(["", defaultClosing]);
    setTembusanList([]);
    setLampiranPage(null);
    setActiveEditorTab("main");
  };

  const handleOpenEmployeePicker = async () => {
    setEmpModalVisible(true);
    if (employees.length > 0) return;
    setEmpLoading(true);
    try {
      const res = await apiClient.get("/kepegawaian/employees/select", {
        params: { active_only: "true" },
      });
      const { rows } = extractList<EmployeeSelectOption>(res);
      setEmployees(rows);
    } catch {
      // keep manual entry available if offline
    } finally {
      setEmpLoading(false);
    }
  };

  const filteredEmployees = useMemo(() => {
    const q = empQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const name = String(e.full_name || e.name || e.nama || "").toLowerCase();
      const nip = String(e.nip || "").toLowerCase();
      const pos = String(e.jabatan || e.position || "").toLowerCase();
      return name.includes(q) || nip.includes(q) || pos.includes(q);
    });
  }, [employees, empQuery]);

  const isInternalDoc = activeTemplate === "nota_dinas" || activeTemplate === "memorandum";
  const computedYthText = formatYthListValue(ythList);

  const buildCurrentDocumentInput = useCallback((): SuratDinasHtmlInput => {
    const cleanTembusan = tembusanList
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: String(idx + 1), text }));
    const cleanLampiranPage = lampiranPage?.enabled
      ? {
          ...lampiranPage,
          paragraf: cleanParagrafList(lampiranPage.paragraf),
        }
      : null;

    return {
      templateType: activeTemplate,
      nomor,
      kotaTanggal,
      sifat,
      lampiran,
      perihal,
      tujuanKepada,
      tujuanDi,
      yth: computedYthText,
      ythList: ythList.map((s) => s.trim()).filter(Boolean),
      dari,
      paragraf: cleanParagrafList(paragraf),
      jabatanPenandatangan,
      namaPenandatangan,
      nipPenandatangan,
      tembusan: cleanTembusan,
      lampiranPage: cleanLampiranPage,
    };
  }, [
    activeTemplate,
    nomor,
    kotaTanggal,
    sifat,
    lampiran,
    perihal,
    tujuanKepada,
    tujuanDi,
    computedYthText,
    ythList,
    dari,
    paragraf,
    jabatanPenandatangan,
    namaPenandatangan,
    nipPenandatangan,
    tembusanList,
    lampiranPage,
  ]);

  const handleQuickExport = async (format: "pdf" | "word", action: "download" | "share") => {
    setFormError(null);
    const key = `${action}_${format}`;
    setExportingKey(key);
    try {
      const res = await exportOrShareSuratDocument(buildCurrentDocumentInput(), format, action);
      if (res.delivery === "saved_saf" || res.delivery === "web_downloaded") {
        Alert.alert(
          "Berhasil Disimpan",
          `${format === "pdf" ? "PDF" : "Word (.doc)"} (${res.filename}) berhasil disimpan.`
        );
      }
    } catch (err) {
      const msg = (err as Error)?.message || "Gagal mengekspor dokumen.";
      setFormError(msg);
      Alert.alert("Ekspor Gagal", msg);
    } finally {
      setExportingKey(null);
    }
  };

  const handleSaveNaskah = async (targetStatus: "draft" | "terdaftar") => {
    const computedTujuan = (activeTemplate === "surat_dinas" ? tujuanKepada : computedYthText).trim();
    if (!nomor.trim() || !perihal.trim() || !computedTujuan) {
      setFormError(
        `Mohon lengkapi Nomor Naskah, Perihal, dan ${
          activeTemplate === "surat_dinas" ? "Tujuan (Kepada Yth.)" : "Tujuan (Yth.)"
        }.`
      );
      return;
    }

    setFormError(null);
    setSaving(true);
    const activeMeta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
    const cleanParagraphs = cleanParagrafList(paragraf);
    const tembusan = tembusanList
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: String(idx + 1), text }));
    const cleanLampiranPage = lampiranPage?.enabled
      ? {
          ...lampiranPage,
          paragraf:
            cleanParagrafList(lampiranPage.paragraf).length > 0
              ? cleanParagrafList(lampiranPage.paragraf)
              : [""],
        }
      : undefined;

    const documentPayload = {
      templateType: activeTemplate,
      nomor: nomor.trim(),
      kotaTanggal: kotaTanggal.trim() || getTodayIndoDate(),
      sifat,
      lampiran: lampiran.trim() || "-",
      perihal: perihal.trim(),
      ...(activeTemplate === "surat_dinas"
        ? {
            tujuanKepada: computedTujuan,
            tujuanDi: tujuanDi.trim() || "Samarinda",
          }
        : {
            yth: computedTujuan,
            ythList: ythList.map((s) => s.trim()).filter(Boolean),
            dari: dari.trim() || activeMeta.defaultDari,
          }),
      paragraf: cleanParagraphs,
      jabatanPenandatangan: jabatanPenandatangan.trim() || DEFAULT_KEPALA_BALAI.jabatan,
      namaPenandatangan: namaPenandatangan.trim() || DEFAULT_KEPALA_BALAI.nama,
      nipPenandatangan: nipPenandatangan.trim(),
      tembusan,
      ...(cleanLampiranPage ? { lampiranPage: cleanLampiranPage } : {}),
    };

    const payload = {
      no_surat: nomor.trim(),
      kode_klasifikasi: extractKodeKlasifikasi(nomor, activeMeta.defaultKlasifikasi),
      tanggal_surat: parseIndoDateToIso(kotaTanggal),
      tujuan_surat: computedTujuan,
      perihal: perihal.trim(),
      sifat,
      lampiran: lampiran.trim() || "-",
      template_type: activeTemplate,
      status: targetStatus,
      document_payload: documentPayload,
    };

    try {
      if (editingItem?.id) {
        await apiClient.put(`/surat/surat-keluar/${encodeURIComponent(String(editingItem.id))}`, payload);
      } else {
        await apiClient.post("/surat/surat-keluar", payload);
      }
      nav?.navigate?.("Keluar");
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menyimpan naskah dinas.";
      setFormError(msg);
      Alert.alert("Gagal Menyimpan", msg);
    } finally {
      setSaving(false);
    }
  };

  const floatingTitleCard = (
    <View
      testID="surat-naskah-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Tata Naskah Dinas
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          3 Template Favorit Permen 1/2025
        </Text>
      </View>
      <TouchableOpacity
        testID="naskah-preview-open-btn"
        onPress={() => setPreviewVisible(true)}
        style={[
          styles.secondaryCompactBtn,
          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
        ]}
        activeOpacity={0.85}
      >
        <Ionicons name="eye-outline" size={15} color={colors.accentFg} />
        <Text style={[styles.createBtnText, { color: colors.accentFg }]}>Pratinjau</Text>
      </TouchableOpacity>
    </View>
  );

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  const enableLampiran = () => {
    setLampiranPage(createDefaultLampiranPage(activeTemplate));
    if (lampiran.trim() === "-") setLampiran("1 Berkas");
  };

  return (
    <SuratShell
      title={editingItem ? "Edit Naskah Dinas" : "Tata Naskah Dinas"}
      subtitle="Persuratan • Permen 1/2025"
      onBackPress={() => nav?.navigate?.("Keluar")}
      backAccessibilityLabel="Kembali ke Agenda Surat Keluar"
      floatingHeader={floatingTitleCard}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 40 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {formError ? (
          <GlassCard
            testID="naskah-form-error"
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{formError}</Text>
          </GlassCard>
        ) : null}

        {/* Template Selector Bar + Horizontal Quick Strip (Scalable for Many Templates) */}
        <View style={styles.recentHeader}>
          <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Format Naskah Dinas</Text>
          <View style={styles.rowCompactGap}>
            <TouchableOpacity
              testID="naskah-reset-default-btn"
              onPress={() => applyTemplateDefaults(activeTemplate)}
              style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            >
              <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Template Baku</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="naskah-clear-btn"
              onPress={handleClearForm}
              style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>Kosongkan</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          testID="naskah-open-tpl-modal-btn"
          onPress={() => setTplModalVisible(true)}
          activeOpacity={0.85}
          style={[
            styles.tplSelectorCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <View
            style={[
              styles.tplIconBox,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Ionicons name={activeTemplateMeta.icon} size={18} color={colors.accentFg} />
          </View>
          <View style={styles.tplTextWrap}>
            <View style={styles.tplTitleRow}>
              <Text style={[styles.tplName, { color: colors.textDark }]} numberOfLines={1}>
                {activeTemplateMeta.name}
              </Text>
              <Text style={[styles.tplHal, { color: colors.accentFg }]}>{activeTemplateMeta.halLabel}</Text>
            </View>
            <Text style={[styles.tplDesc, { color: colors.textMuted }]} numberOfLines={1}>
              {activeTemplateMeta.description}
            </Text>
          </View>
          <View
            style={[
              styles.miniChip,
              styles.rowCompactGap,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Ganti</Text>
            <Ionicons name="chevron-down" size={13} color={colors.accentFg} />
          </View>
        </TouchableOpacity>

        {/* Main vs Lampiran Tabs */}
        <View style={[styles.segmentBar, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
          <TouchableOpacity
            testID="naskah-tab-main"
            onPress={() => setActiveEditorTab("main")}
            style={[
              styles.segmentItem,
              activeEditorTab === "main" ? { backgroundColor: colors.accentSolid } : undefined,
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: activeEditorTab === "main" ? colors.accentOnSolid : colors.textSecondary },
              ]}
            >
              Naskah Utama
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="naskah-tab-lampiran"
            onPress={() => setActiveEditorTab("lampiran")}
            style={[
              styles.segmentItem,
              activeEditorTab === "lampiran" ? { backgroundColor: colors.accentSolid } : undefined,
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: activeEditorTab === "lampiran" ? colors.accentOnSolid : colors.textSecondary },
              ]}
            >
              {lampiranPage?.enabled ? "Lampiran (Aktif)" : "Lampiran"}
            </Text>
          </TouchableOpacity>
        </View>

        {activeEditorTab === "lampiran" ? (
          !lampiranPage?.enabled ? (
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={{ alignItems: "center", gap: 10, paddingVertical: 14 }}>
                <Ionicons name="documents-outline" size={32} color={colors.accentFg} />
                <Text style={[styles.tplName, { color: colors.textDark, textAlign: "center" }]}>
                  Belum Ada Halaman Lampiran
                </Text>
                <Text style={[styles.tplDesc, { color: colors.textMuted, textAlign: "center" }]}>
                  Tambahkan halaman lampiran khusus (A4 Portrait / Landscape) sesuai tata naskah Permen 1/2025.
                </Text>
                <View
                  style={[
                    styles.tableRowBox,
                    { width: "100%", backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <View style={styles.recentHeader}>
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>Default Judul Header:</Text>
                    <Text style={[styles.helperSmallText, { color: colors.textDark, fontWeight: "700" }]}>
                      {getDefaultLampiranHeaderTitle(activeTemplate)}
                    </Text>
                  </View>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>Nomor Naskah:</Text>
                    <Text style={[styles.helperSmallText, { color: colors.textDark, fontWeight: "600" }]}>
                      {nomor || "-"}
                    </Text>
                  </View>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>Tanggal Naskah:</Text>
                    <Text style={[styles.helperSmallText, { color: colors.textDark }]}>
                      {kotaTanggal || "-"}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  testID="naskah-lampiran-add-btn"
                  onPress={enableLampiran}
                  style={[styles.primaryFullBtn, { backgroundColor: colors.accentSolid, paddingHorizontal: 18 }]}
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.accentOnSolid} />
                  <Text style={[styles.primaryFullBtnText, { color: colors.accentOnSolid }]}>
                    Tambah Halaman Lampiran
                  </Text>
                </TouchableOpacity>
              </View>
            </GlassCard>
          ) : (
            <>
              {/* Lampiran Card 1: Kepala & Tata Letak */}
              <GlassCard
                style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
              >
                <View style={styles.cardSectionHeader}>
                  <View style={styles.rowCompactGap}>
                    <Ionicons name="attach-outline" size={15} color={colors.accentFg} />
                    <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                      1. Kepala &amp; Tata Letak Lampiran
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID="naskah-lampiran-remove-btn"
                    onPress={() => setLampiranPage(null)}
                    style={[styles.miniChip, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.dangerFg }]}>Hapus</Text>
                  </TouchableOpacity>
                </View>

                <View
                  style={[
                    styles.tableRowBox,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <View style={styles.recentHeader}>
                    <Text style={[styles.helperSmallText, { color: colors.textSecondary, fontWeight: "700", flex: 1 }]}>
                      Sinkron dari 1. Identitas &amp; Meta Dokumen
                    </Text>
                    <TouchableOpacity
                      testID="naskah-lampiran-edit-meta-btn"
                      onPress={() => setActiveEditorTab("main")}
                    >
                      <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>{"Ubah Meta ->"}</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={[styles.helperSmallText, { color: colors.textDark }]}>
                    <Text style={{ color: colors.textMuted }}>Nomor: </Text>
                    {nomor || "-"}
                  </Text>
                  <Text style={[styles.helperSmallText, { color: colors.textDark }]}>
                    <Text style={{ color: colors.textMuted }}>Tanggal: </Text>
                    {kotaTanggal || "-"}
                  </Text>
                </View>

                <Text style={[styles.label, { color: colors.textSecondary }]}>Orientasi Kertas</Text>
                <View style={styles.chipWrap}>
                  {(
                    [
                      { key: "portrait", label: "A4 Portrait (Berdiri)" },
                      { key: "landscape", label: "A4 Landscape (Melebar)" },
                    ] as const
                  ).map((ori) => {
                    const active = lampiranPage.orientation === ori.key;
                    return (
                      <TouchableOpacity
                        key={ori.key}
                        testID={`naskah-lampiran-ori-${ori.key}`}
                        onPress={() =>
                          setLampiranPage((prev) => (prev ? { ...prev, orientation: ori.key } : prev))
                        }
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                            borderColor: active ? colors.accentSolid : colors.glassBorder,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                          {ori.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.field}>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Judul Header Kanan Atas</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setLampiranPage((prev) =>
                          prev
                            ? {
                                ...prev,
                                headerTitle: getDefaultLampiranHeaderTitle(activeTemplate),
                              }
                            : prev
                        )
                      }
                    >
                      <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Default</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    testID="naskah-lampiran-header-title"
                    style={inputStyle}
                    value={lampiranPage.headerTitle || ""}
                    onChangeText={(val) =>
                      setLampiranPage((prev) => (prev ? { ...prev, headerTitle: val } : prev))
                    }
                    placeholder={getDefaultLampiranHeaderTitle(activeTemplate)}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Judul Isi Tengah (Opsional)</Text>
                  <TextInput
                    testID="naskah-lampiran-body-title"
                    style={inputStyle}
                    value={lampiranPage.bodyTitle || ""}
                    onChangeText={(val) =>
                      setLampiranPage((prev) => (prev ? { ...prev, bodyTitle: val } : prev))
                    }
                    placeholder="Contoh: DAFTAR PESERTA / RINCIAN ANGGARAN"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <TouchableOpacity
                  testID="naskah-lampiran-show-ttd"
                  onPress={() =>
                    setLampiranPage((prev) =>
                      prev ? { ...prev, showSignature: !prev.showSignature } : prev
                    )
                  }
                  style={[
                    styles.checkToggleRow,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <Ionicons
                    name={lampiranPage.showSignature ? "checkbox" : "square-outline"}
                    size={20}
                    color={lampiranPage.showSignature ? colors.accentFg : colors.textMuted}
                  />
                  <Text style={[styles.chipText, { color: colors.textDark, flex: 1 }]}>
                    Tampilkan blok tanda tangan pejabat di akhir Lampiran
                  </Text>
                </TouchableOpacity>
              </GlassCard>

              {/* Lampiran Card 2: Batang Tubuh */}
              <GlassCard
                style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
              >
                <View style={styles.cardSectionHeader}>
                  <View style={styles.rowCompactGap}>
                    <Ionicons name="document-text-outline" size={15} color={colors.accentFg} />
                    <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                      2. Batang Tubuh Lampiran ({lampiranPage.paragraf.length} Blok)
                    </Text>
                  </View>
                </View>

                <ParagrafListEditor
                  items={lampiranPage.paragraf}
                  onChange={(nextItems) =>
                    setLampiranPage((prev) => (prev ? { ...prev, paragraf: nextItems } : prev))
                  }
                  testIdPrefix="lampiran"
                  emptyPlaceholder="Ketik isi atau tambahkan tabel lampiran..."
                />
              </GlassCard>
            </>
          )
        ) : (
          <>
            {/* Card 1: Identitas & Meta Dokumen */}
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.cardSectionHeader}>
                <View style={styles.rowCompactGap}>
                  <Ionicons name="calendar-outline" size={15} color={colors.accentFg} />
                  <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                    1. Identitas &amp; Meta Dokumen
                  </Text>
                </View>
              </View>

              <Text style={[styles.label, { color: colors.textSecondary }]}>Format Nomor Naskah</Text>
              <View style={[styles.segmentBar, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
                <TouchableOpacity
                  testID="naskah-nomor-mode-baku"
                  onPress={() => {
                    const meta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
                    setNomor(buildDefaultNomor(meta));
                  }}
                  style={[
                    styles.segmentItem,
                    nomorSegments.mode === "baku" ? { backgroundColor: colors.cardBg } : undefined,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      { color: nomorSegments.mode === "baku" ? colors.accentFg : colors.textSecondary },
                    ]}
                  >
                    Pola Nomor Baku
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="naskah-nomor-mode-srikandi"
                  onPress={() => setNomor("${nomor_naskah}")}
                  style={[
                    styles.segmentItem,
                    nomorSegments.mode === "srikandi" ? { backgroundColor: colors.cardBg } : undefined,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      { color: nomorSegments.mode === "srikandi" ? colors.accentFg : colors.textSecondary },
                    ]}
                  >
                    {"Nomor Naskah (${nomor_naskah})"}
                  </Text>
                </TouchableOpacity>
              </View>

              {nomorSegments.mode === "baku" ? (
                <View style={styles.row2}>
                  <View style={styles.col}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Awalan / No.</Text>
                    <TextInput
                      testID="naskah-input-prefix"
                      style={inputStyle}
                      value={nomorSegments.prefix}
                      onChangeText={(val) => setNomor(buildNomorFromSegments(val, nomorSegments.klasifikasi))}
                      placeholder="S.888"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Kode Klasifikasi</Text>
                    <TextInput
                      testID="naskah-input-klasifikasi"
                      style={inputStyle}
                      value={nomorSegments.klasifikasi}
                      onChangeText={(val) => setNomor(buildNomorFromSegments(nomorSegments.prefix, val))}
                      placeholder="KSA.01.05"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Naskah Lengkap *</Text>
                <TextInput
                  testID="naskah-input-nomor"
                  style={inputStyle}
                  value={nomor}
                  onChangeText={setNomor}
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              <View style={styles.row2}>
                <View style={styles.col}>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Naskah</Text>
                    <TouchableOpacity
                      testID="naskah-date-today-btn"
                      onPress={() => setKotaTanggal(getTodayIndoDate())}
                    >
                      <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Hari Ini</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    testID="naskah-input-tanggal"
                    style={inputStyle}
                    value={kotaTanggal}
                    onChangeText={setKotaTanggal}
                    placeholder="21 November 2026"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Lampiran</Text>
                  <TextInput
                    testID="naskah-input-lampiran"
                    style={inputStyle}
                    value={lampiran}
                    onChangeText={setLampiran}
                    placeholder="-"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </View>

              {!isInternalDoc ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Sifat Naskah</Text>
                  <TouchableOpacity
                    testID="naskah-sifat-dropdown-btn"
                    onPress={() => setSifatModalVisible(true)}
                    style={[
                      styles.dropdownSelectBtn,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                    ]}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.dropdownSelectText, { color: colors.textDark }]}>{sifat}</Text>
                    <Ionicons name="chevron-down" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Perihal / Hal *</Text>
                <TextInput
                  testID="naskah-input-perihal"
                  style={inputStyle}
                  value={perihal}
                  onChangeText={setPerihal}
                  placeholder="Pokok perihal naskah dinas"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </GlassCard>

            {/* Card 2: Data Spesifik Template */}
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.cardSectionHeader}>
                <View style={styles.rowCompactGap}>
                  <Ionicons name="business-outline" size={15} color={colors.accentFg} />
                  <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                    2. Data Spesifik ({activeTemplateMeta.name})
                  </Text>
                </View>
              </View>

              {isInternalDoc ? (
                <>
                  <View style={styles.field}>
                    <View style={styles.recentHeader}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Yth. (Tujuan Internal) *</Text>
                      <View style={styles.rowCompactGap}>
                        <TouchableOpacity
                          testID="naskah-yth-preset-btn"
                          onPress={() => setYthPresetModalVisible(true)}
                          style={[
                            styles.inlineAddBtn,
                            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                          ]}
                        >
                          <Ionicons name="list-outline" size={13} color={colors.accentFg} />
                          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Preset</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID="naskah-add-yth-btn"
                          onPress={() => setYthList((prev) => [...prev, ""])}
                          style={[
                            styles.inlineAddBtn,
                            { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                          ]}
                        >
                          <Ionicons name="add" size={14} color={colors.accentFg} />
                          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tujuan</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    {ythList.map((ythItem, idx) => (
                      <View key={`yth-${idx}`} style={styles.paragraphRow}>
                        <TextInput
                          testID={idx === 0 ? "naskah-input-yth" : `naskah-input-yth-${idx}`}
                          style={[...inputStyle, { flex: 1 }]}
                          value={ythItem}
                          onChangeText={(val) =>
                            setYthList((prev) => prev.map((it, i) => (i === idx ? val : it)))
                          }
                          placeholder={
                            idx === 0
                              ? "Contoh: Kepala Subbagian Tata Usaha"
                              : `Tujuan internal ${idx + 1}...`
                          }
                          placeholderTextColor={colors.textMuted}
                        />
                        {ythList.length > 1 ? (
                          <TouchableOpacity
                            onPress={() => setYthList((prev) => prev.filter((_, i) => i !== idx))}
                            style={[
                              styles.dangerActionBtn,
                              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                            ]}
                          >
                            <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ))}
                  </View>

                  <View style={styles.field}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Dari</Text>
                    <TextInput
                      testID="naskah-input-dari"
                      style={inputStyle}
                      value={dari}
                      onChangeText={setDari}
                      placeholder="Pejabat pengirim naskah"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </>
              ) : (
                <View style={styles.row2}>
                  <View style={[styles.col, { flex: 1.4 }]}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Kepada Yth. *</Text>
                    <TextInput
                      testID="naskah-input-tujuan"
                      style={inputStyle}
                      value={tujuanKepada}
                      onChangeText={setTujuanKepada}
                      placeholder="Instansi / pejabat tujuan"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                  <View style={styles.col}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Di</Text>
                    <TextInput
                      testID="naskah-input-di"
                      style={inputStyle}
                      value={tujuanDi}
                      onChangeText={setTujuanDi}
                      placeholder="Samarinda"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>
              )}
            </GlassCard>

            {/* Card 3: Batang Tubuh / Isi */}
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.cardSectionHeader}>
                <View style={styles.rowCompactGap}>
                  <Ionicons name="reader-outline" size={15} color={colors.accentFg} />
                  <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                    3. Batang Tubuh / Isi ({paragraf.length} Blok)
                  </Text>
                </View>
              </View>

              <ParagrafListEditor
                items={paragraf}
                onChange={setParagraf}
                testIdPrefix="naskah"
                isMainScope
              />
            </GlassCard>

            {/* Card 4: Pejabat Penandatangan */}
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.cardSectionHeader}>
                <View style={styles.rowCompactGap}>
                  <Ionicons name="person-circle-outline" size={15} color={colors.accentFg} />
                  <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                    4. Pejabat Penandatangan
                  </Text>
                </View>
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Pilih dari Database Pegawai</Text>
                <TouchableOpacity
                  testID="naskah-pick-employee-btn"
                  onPress={() => void handleOpenEmployeePicker()}
                  style={[
                    styles.dropdownSelectBtn,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.dropdownSelectText,
                      { color: namaPenandatangan.trim() ? colors.textDark : colors.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {namaPenandatangan.trim() || "-- Pilih Pegawai BKSDA (Otomatis Isi Nama & NIP) --"}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color={colors.accentFg} />
                </TouchableOpacity>
              </View>

              {!isInternalDoc ? (
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Jabatan Penandatangan</Text>
                  <TextInput
                    testID="naskah-input-jabatan"
                    style={inputStyle}
                    value={jabatanPenandatangan}
                    onChangeText={setJabatanPenandatangan}
                    placeholder="Kepala Balai,"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              ) : (
                <View
                  style={[
                    styles.infoCallout,
                    { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                  ]}
                >
                  <Text style={[styles.helperSmallText, { color: colors.accentFg }]}>
                    Format {activeTemplate === "nota_dinas" ? "Nota Dinas" : "Memorandum"}: langsung Nama &amp; NIP (jabatan pengirim ada pada baris &apos;Dari&apos;).
                  </Text>
                </View>
              )}

              <View style={styles.row2}>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Nama Lengkap &amp; Gelar</Text>
                  <TextInput
                    testID="naskah-input-nama-ttd"
                    style={inputStyle}
                    value={namaPenandatangan}
                    onChangeText={setNamaPenandatangan}
                    placeholder="Nama & gelar pejabat"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>NIP</Text>
                  <TextInput
                    testID="naskah-input-nip-ttd"
                    style={inputStyle}
                    value={nipPenandatangan}
                    onChangeText={setNipPenandatangan}
                    placeholder="NIP (opsional)"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </View>
            </GlassCard>

            {/* Card 5: Tembusan */}
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <View style={styles.cardSectionHeader}>
                <View style={styles.rowCompactGap}>
                  <Ionicons name="copy-outline" size={15} color={colors.textMuted} />
                  <Text style={[styles.cardSectionTitle, { color: colors.textSecondary }]}>
                    5. Tembusan ({tembusanList.length})
                  </Text>
                </View>
                <TouchableOpacity
                  testID="naskah-add-tembusan-btn"
                  onPress={() => setTembusanList((prev) => [...prev, ""])}
                  style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                >
                  <Ionicons name="add" size={14} color={colors.accentFg} />
                  <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tembusan</Text>
                </TouchableOpacity>
              </View>

              {tembusanList.length === 0 ? (
                <Text style={[styles.helperSmallText, { color: colors.textMuted, fontStyle: "italic" }]}>
                  Belum ada tembusan ditambahkan (opsional).
                </Text>
              ) : (
                tembusanList.map((tItem, idx) => (
                  <View key={`temb-${idx}`} style={styles.paragraphRow}>
                    <TextInput
                      testID={`naskah-tembusan-${idx}`}
                      style={[...inputStyle, { flex: 1 }]}
                      value={tItem}
                      onChangeText={(val) =>
                        setTembusanList((prev) => prev.map((it, i) => (i === idx ? val : it)))
                      }
                      placeholder={`Tembusan ${idx + 1}...`}
                      placeholderTextColor={colors.textMuted}
                    />
                    <TouchableOpacity
                      onPress={() => setTembusanList((prev) => prev.filter((_, i) => i !== idx))}
                      style={[
                        styles.dangerActionBtn,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </GlassCard>
          </>
        )}

        <GlassCard
          style={[styles.quickExportCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Ekspor &amp; Bagikan Dokumen (A4)
          </Text>
          <SuratExportActionsGrid
            busyAction={exportingKey}
            disabled={saving}
            testIdPrefix="naskah-quick"
            onAction={(format, action) => void handleQuickExport(format, action)}
          />
        </GlassCard>

        <View style={styles.splitBtnRow}>
          <TouchableOpacity
            testID="naskah-save-draft-btn"
            onPress={() => void handleSaveNaskah("draft")}
            disabled={saving}
            style={[
              styles.secondaryHalfBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, opacity: saving ? 0.65 : 1 },
              shadowXs,
            ]}
            activeOpacity={0.85}
          >
            <Ionicons name="document-outline" size={17} color={colors.textSecondary} />
            <Text style={[styles.secondaryHalfBtnText, { color: colors.textDark }]}>Simpan Draft</Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="naskah-save-final-btn"
            onPress={() => void handleSaveNaskah("terdaftar")}
            disabled={saving}
            style={[
              styles.primaryHalfBtn,
              { backgroundColor: colors.accentSolid, opacity: saving ? 0.65 : 1 },
              shadowXs,
            ]}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={17} color={colors.accentOnSolid} />
                <Text style={[styles.primaryHalfBtnText, { color: colors.accentOnSolid }]}>
                  Simpan &amp; Daftarkan
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal Pilih Format / Template Naskah Dinas */}
      <Modal
        visible={tplModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setTplModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>
                Pilih Format Naskah Dinas ({FAVORITE_TEMPLATES.length})
              </Text>
              <TouchableOpacity onPress={() => setTplModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              testID="naskah-tpl-search-input"
              style={inputStyle}
              value={tplQuery}
              onChangeText={setTplQuery}
              placeholder="Cari jenis atau kode naskah..."
              placeholderTextColor={colors.textMuted}
            />
            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 8 }}>
              {filteredTemplates.length === 0 ? (
                <Text style={[styles.tplDesc, { color: colors.textMuted, paddingVertical: 14, textAlign: "center" }]}>
                  Format naskah tidak ditemukan.
                </Text>
              ) : (
                filteredTemplates.map((tpl) => {
                  const active = activeTemplate === tpl.id;
                  return (
                    <TouchableOpacity
                      key={tpl.id}
                      testID={`naskah-tpl-${tpl.id}`}
                      onPress={() => {
                        handleSelectTemplate(tpl.id);
                        setTplModalVisible(false);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.tplCard,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceMuted,
                          borderColor: active ? colors.accentSolid : colors.glassBorder,
                        },
                      ]}
                    >
                      <View style={styles.tplCardHead}>
                        <View
                          style={[
                            styles.tplIconBox,
                            {
                              backgroundColor: active ? colors.accentSolid : colors.cardBg,
                              borderColor: active ? colors.accentSolid : colors.glassBorder,
                            },
                          ]}
                        >
                          <Ionicons
                            name={tpl.icon}
                            size={18}
                            color={active ? colors.accentOnSolid : colors.accentFg}
                          />
                        </View>
                        <View style={styles.tplTextWrap}>
                          <View style={styles.tplTitleRow}>
                            <Text style={[styles.tplName, { color: colors.textDark }]}>{tpl.name}</Text>
                            <Text style={[styles.tplHal, { color: colors.accentFg }]}>{tpl.halLabel}</Text>
                          </View>
                          <Text style={[styles.tplDesc, { color: colors.textMuted }]} numberOfLines={2}>
                            {tpl.description}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Dropdown Modal: Sifat Naskah */}
      <Modal
        visible={sifatModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSifatModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>Pilih Sifat Naskah</Text>
              <TouchableOpacity onPress={() => setSifatModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {SIFAT_OPTIONS.map((opt) => {
              const selected = sifat === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  testID={`naskah-sifat-opt-${opt}`}
                  onPress={() => {
                    setSifat(opt);
                    setSifatModalVisible(false);
                  }}
                  style={[styles.empOptionRow, styles.recentHeader, { borderBottomColor: colors.glassBorder }]}
                >
                  <Text
                    style={[
                      styles.dropdownSelectText,
                      { color: selected ? colors.accentFg : colors.textDark, fontWeight: selected ? "800" : "600" },
                    ]}
                  >
                    {opt}
                  </Text>
                  {selected ? <Ionicons name="checkmark-circle" size={18} color={colors.accentFg} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Dropdown Modal: Preset Penerima Internal (Yth.) */}
      <Modal
        visible={ythPresetModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setYthPresetModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>Tambah dari Preset Yth.</Text>
              <TouchableOpacity onPress={() => setYthPresetModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {YTH_PRESETS.map((preset) => {
              const already = ythList.includes(preset);
              return (
                <TouchableOpacity
                  key={preset}
                  onPress={() => {
                    setYthList((prev) => {
                      if (prev.length === 1 && !prev[0].trim()) return [preset];
                      if (prev.includes(preset)) return prev;
                      return [...prev, preset];
                    });
                    setYthPresetModalVisible(false);
                  }}
                  style={[styles.empOptionRow, styles.recentHeader, { borderBottomColor: colors.glassBorder }]}
                >
                  <Text style={[styles.dropdownSelectText, { color: colors.textDark, flex: 1 }]}>{preset}</Text>
                  <Ionicons
                    name={already ? "checkmark" : "add-circle-outline"}
                    size={18}
                    color={already ? colors.textMuted : colors.accentFg}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Modal Pilih Pegawai Penandatangan */}
      <Modal
        visible={empModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEmpModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>Pilih Pejabat Penandatangan</Text>
              <TouchableOpacity onPress={() => setEmpModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              testID="naskah-emp-search-input"
              style={inputStyle}
              value={empQuery}
              onChangeText={setEmpQuery}
              placeholder="Cari nama, NIP, atau jabatan..."
              placeholderTextColor={colors.textMuted}
            />
            {empLoading ? (
              <ActivityIndicator style={{ marginVertical: 20 }} color={colors.accentSolid} />
            ) : filteredEmployees.length === 0 ? (
              <Text style={[styles.tplDesc, { color: colors.textMuted, paddingVertical: 14, textAlign: "center" }]}>
                Data pegawai tidak ditemukan. Isi manual pada formulir penandatangan.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {filteredEmployees.map((emp) => {
                  const empName = String(emp.full_name || emp.name || emp.nama || "-");
                  const empPos = String(emp.jabatan || emp.position || emp.unit_kerja || "");
                  return (
                    <TouchableOpacity
                      key={String(emp.id)}
                      onPress={() => {
                        setNamaPenandatangan(empName);
                        if (emp.nip) setNipPenandatangan(String(emp.nip));
                        if (!isInternalDoc && empPos) setJabatanPenandatangan(`${empPos.replace(/,+$/, "")},`);
                        setEmpModalVisible(false);
                      }}
                      style={[styles.empOptionRow, { borderBottomColor: colors.glassBorder }]}
                    >
                      <Text style={[styles.tplName, { color: colors.textDark }]}>{empName}</Text>
                      <Text style={[styles.tplDesc, { color: colors.textMuted }]}>
                        {[emp.nip ? `NIP ${emp.nip}` : "", empPos].filter(Boolean).join(" • ")}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Naskah Preview, Export (PDF/Word), Print & Share Modal */}
      <SuratHtmlPreviewModal
        visible={previewVisible}
        title={`Pratinjau ${getTemplateLabel(activeTemplate)}`}
        subtitle={nomor || "Format A4 Permen Kehutanan 1/2025"}
        documentData={previewVisible ? buildCurrentDocumentInput() : null}
        modalTestID="naskah-preview-modal"
        closeBtnTestID="naskah-preview-close-btn"
        printBtnTestID="naskah-print-btn"
        onClose={() => setPreviewVisible(false)}
      />
    </SuratShell>
  );
}

// =============================================================================
// 5. SuratMoreScreen (Tab Lainnya — Soft Forest Correspondence Service Directory)
// =============================================================================

export function SuratMoreScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const perms = usePermissions();
  const capabilities = resolveSuratCapabilities(perms);
  const canViewRekap = capabilities.canViewRekapitulasi;
  const canViewTemplates = capabilities.canViewTemplates;
  const hasPersuratanSection = canViewRekap || canViewTemplates;

  const [templateCount, setTemplateCount] = useState<number>(() => Object.keys(TEMPLATE_LABELS).length);

  useEffect(() => {
    if (!canViewTemplates) return;
    let cancelled = false;
    const version = getSessionVersion();
    apiClient
      .get<any>("/surat/templates")
      .then((res) => {
        if (cancelled || version !== getSessionVersion()) return;
        const parsed = extractList<any>(res);
        if (
          Array.isArray(parsed.rows) &&
          parsed.rows.length > 0 &&
          (res?.data?.status === "success" ||
            parsed.rows.some(
              (row) => row && ("key" in row || "nomor_prefix" in row || "judul_dokumen" in row)
            ))
        ) {
          setTemplateCount(parsed.total);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [canViewTemplates]);

  const favoriteNames = FAVORITE_TEMPLATES.map((tpl) => tpl.name);
  const naskahDescription =
    favoriteNames.length > 1
      ? `${favoriteNames.slice(0, -1).join(", ")} dan ${favoriteNames[favoriteNames.length - 1]}`
      : favoriteNames[0] || "Naskah dinas resmi";

  const formatCatalogLabel = `${templateCount} format naskah dinas dan editor dokumen A4`;

  return (
    <SuratShell title="Lainnya" subtitle="Layanan & pengaturan persuratan">
      <ScrollView
        testID="surat-more-scroll"
        contentContainerStyle={[
          styles.moreScrollContent,
          {
            paddingBottom: bottomInset,
            maxWidth: r.size.maxContentWidth,
            alignSelf: "center",
            width: "100%",
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {!hasPersuratanSection ? (
          <GlassCard
            testID="surat-more-empty"
            style={[
              styles.emptyCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <Ionicons name="lock-closed-outline" size={28} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}>
              Tidak ada layanan tersedia
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY }]}>
              Akun Anda belum memiliki izin akses layanan Persuratan.
            </Text>
          </GlassCard>
        ) : (
          <>
            {/* 1. Section — Layanan Persuratan (Grouped Service Card) */}
            <View style={styles.moreSectionBlock}>
              <Text
                testID="surat-more-section-persuratan"
                style={[styles.moreSectionHeading, { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY }]}
              >
                Layanan persuratan
              </Text>

              <View
                testID="surat-more-persuratan-group"
                style={[
                  styles.moreGroupedCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                {canViewRekap ? (
                  <TouchableOpacity
                    testID="surat-more-laporan"
                    onPress={() => nav?.navigate?.("SuratLaporan")}
                    style={styles.moreServiceRow}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel="Rekapitulasi & Laporan"
                  >
                    <View style={[styles.moreServiceIcon, { backgroundColor: colors.infoBg }]}>
                      <Ionicons name="bar-chart-outline" size={20} color={colors.infoFg} />
                    </View>
                    <View style={styles.moreServiceMain}>
                      <Text
                        style={[
                          styles.moreServiceTitle,
                          { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Rekapitulasi &amp; Laporan
                      </Text>
                      <Text
                        style={[
                          styles.moreServiceDesc,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Buku agenda dan statistik surat
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : null}

                {canViewRekap && canViewTemplates ? (
                  <View
                    testID="surat-more-persuratan-divider"
                    style={[styles.moreDivider, { backgroundColor: colors.divider }]}
                  />
                ) : null}

                {canViewTemplates ? (
                  <TouchableOpacity
                    testID="surat-more-naskah"
                    onPress={() => nav?.navigate?.("SuratNaskahForm")}
                    style={styles.moreServiceRow}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel="Tata Naskah Dinas"
                  >
                    <View style={[styles.moreServiceIcon, { backgroundColor: colors.softAccent }]}>
                      <Ionicons name="documents-outline" size={20} color={colors.accentFg} />
                    </View>
                    <View style={styles.moreServiceMain}>
                      <Text
                        style={[
                          styles.moreServiceTitle,
                          { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        Tata Naskah Dinas
                      </Text>
                      <Text
                        style={[
                          styles.moreServiceDesc,
                          { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                        ]}
                      >
                        {naskahDescription}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* 2. Section — Layanan Portal Web */}
            {canViewTemplates ? (
              <>
                <View style={styles.moreSectionBlock}>
                  <Text
                    testID="surat-more-section-portal"
                    style={[
                      styles.moreSectionHeading,
                      { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                    ]}
                  >
                    Layanan Portal Web
                  </Text>

                  <View
                    testID="surat-more-portal-group"
                    style={[
                      styles.moreGroupedCard,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                      shadowXs,
                    ]}
                  >
                    <TouchableOpacity
                      testID="surat-more-settings"
                      onPress={() =>
                        Alert.alert(
                          "Katalog & Pengaturan Template",
                          `Editor A4 penuh (${templateCount} format Permen Kehutanan 1/2025) dan konfigurasi template tersedia melalui Portal Web Persuratan BKSDA Kaltim.`
                        )
                      }
                      style={styles.moreServiceRow}
                      activeOpacity={0.78}
                      accessibilityRole="button"
                      accessibilityLabel="Katalog & Pengaturan Template — lihat informasi akses Portal Web"
                    >
                      <View style={[styles.moreServiceIcon, { backgroundColor: colors.softAccent }]}>
                        <Ionicons name="settings-outline" size={20} color={colors.accentFg} />
                      </View>
                      <View style={styles.moreServiceMain}>
                        <Text
                          style={[
                            styles.moreServiceTitle,
                            { color: colors.textDark, fontFamily: SURAT_FONT_FAMILY },
                          ]}
                        >
                          Katalog &amp; Pengaturan Template
                        </Text>
                        <Text
                          testID="surat-more-settings-desc"
                          style={[
                            styles.moreServiceDesc,
                            styles.moreTabularDesc,
                            { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                          ]}
                        >
                          {formatCatalogLabel}
                        </Text>
                      </View>
                      {/* Preserves actual Alert info handler without misleading external browser link affordance */}
                      <Ionicons
                        name="information-circle-outline"
                        size={18}
                        color={colors.textSecondary}
                      />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* 3. Information Panel */}
                <View
                  testID="surat-more-info-panel"
                  style={[styles.moreInfoPanel, { backgroundColor: colors.softAccent }]}
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color={colors.accentFg}
                    style={styles.moreInfoIcon}
                  />
                  <View style={styles.moreInfoBody}>
                    <Text
                      style={[
                        styles.moreInfoTitle,
                        { color: colors.headingText, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Informasi layanan
                    </Text>
                    <Text
                      style={[
                        styles.moreInfoDesc,
                        { color: colors.textSecondary, fontFamily: SURAT_FONT_FAMILY },
                      ]}
                    >
                      Katalog lengkap dan konfigurasi template naskah dinas tersedia melalui Portal Web.
                    </Text>
                  </View>
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </SuratShell>
  );
}

export function SuratLaporanScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs } = useSuratTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const { isAdmin, isModuleAdmin } = usePermissions();
  const canManageMasuk = isModuleAdmin ? isModuleAdmin("surat") : isAdmin();

  const [masukList, setMasukList] = useState<SuratMasukRecord[]>([]);
  const [keluarList, setKeluarList] = useState<SuratKeluarRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    const version = getSessionVersion();
    const isStale = () => version !== getSessionVersion();

    setLoading(true);
    setError(null);
    try {
      const [masukRes, keluarRes] = await Promise.all([
        canManageMasuk ? apiClient.get<any>("/surat-masuk", { params: { per_page: 100 } }) : Promise.resolve(null),
        apiClient.get<any>("/surat/surat-keluar", { params: { per_page: 100 } }),
      ]);
      if (isStale()) return;

      setMasukList(masukRes ? extractList<SuratMasukRecord>(masukRes).rows : []);
      setKeluarList(extractList<SuratKeluarRecord>(keluarRes).rows);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat rekapitulasi persuratan.");
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [canManageMasuk]);

  useFocusEffect(
    useCallback(() => {
      void loadReport();
    }, [loadReport])
  );

  const templateBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    keluarList.forEach((item) => {
      const label = getTemplateLabel(item.template_type);
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries());
  }, [keluarList]);

  const terdaftarCount = keluarList.filter((i) => normalizeStatus(i.status) === "terdaftar").length;
  const draftCount = keluarList.filter((i) => normalizeStatus(i.status) === "draft").length;

  return (
    <SuratShell
      title="Rekapitulasi & Laporan"
      subtitle="Persuratan • Buku Agenda"
      onBackPress={() => nav?.navigate?.("Lainnya")}
      backAccessibilityLabel="Kembali ke Lainnya"
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{error}</Text>
          </GlassCard>
        ) : null}

        {loading && keluarList.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Menghitung rekap agenda...</Text>
          </View>
        ) : (
          <>
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Ringkasan Agenda</Text>
              {canManageMasuk ? (
                <View style={styles.reportRow}>
                  <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Total Surat Masuk</Text>
                  <Text style={[styles.reportVal, { color: colors.accentFg }]}>{masukList.length}</Text>
                </View>
              ) : null}
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Total Surat Keluar</Text>
                <Text style={[styles.reportVal, { color: colors.textDark }]}>{keluarList.length}</Text>
              </View>
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Status Terdaftar</Text>
                <Text style={[styles.reportVal, { color: colors.successFg }]}>{terdaftarCount}</Text>
              </View>
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Status Draft</Text>
                <Text style={[styles.reportVal, { color: colors.warningFg }]}>{draftCount}</Text>
              </View>
            </GlassCard>

            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Berdasarkan Format Naskah</Text>
              {templateBreakdown.length === 0 ? (
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>Belum ada surat keluar.</Text>
              ) : (
                templateBreakdown.map(([label, count]) => (
                  <View key={label} style={styles.reportRow}>
                    <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>{label}</Text>
                    <Text style={[styles.reportVal, { color: colors.textDark }]}>{count}</Text>
                  </View>
                ))
              )}
            </GlassCard>
          </>
        )}
      </ScrollView>
    </SuratShell>
  );
}

const styles = StyleSheet.create({
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  titleTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  titleText: { fontWeight: "800" },
  subtitleText: { fontSize: 12, fontWeight: "500" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 12,
  },
  secondaryCompactBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  createBtnText: { fontSize: 12, fontWeight: "700" },
  iconSquareBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: { padding: 16, gap: 12 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: "600" },
  loadingBox: { paddingVertical: 40, alignItems: "center", gap: 10 },
  loadingText: { fontSize: 13, fontWeight: "500" },
  bentoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  bentoCell: { width: "48.3%" },
  bentoCard: { padding: 14, borderRadius: 18, borderWidth: 1, gap: 6 },
  bentoHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  bentoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bentoLabel: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.4, flex: 1 },
  bentoValue: { fontSize: 24, fontWeight: "800" },
  bentoValueCompact: { fontSize: 15, fontWeight: "800", marginVertical: 4 },
  bentoSub: { fontSize: 11.5, fontWeight: "600" },
  sectionHeading: { fontSize: 15, fontWeight: "800", marginTop: 4 },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  seeAllText: { fontSize: 12.5, fontWeight: "700" },
  recentList: { gap: 10 },
  recentCard: { padding: 14, borderRadius: 16, borderWidth: 1, gap: 4 },
  recentTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  recentNo: { fontSize: 12, fontWeight: "800", flex: 1 },
  recentDate: { fontSize: 11.5 },
  recentPerihal: { fontSize: 13.5, fontWeight: "700", lineHeight: 19 },
  recentMeta: { fontSize: 12 },
  emptyMini: { padding: 16, borderRadius: 16, borderWidth: 1, alignItems: "center" },
  emptyCard: { padding: 28, borderRadius: 18, borderWidth: 1, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: "700" },
  emptySub: { fontSize: 12.5, textAlign: "center", lineHeight: 18 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 13.5 },
  segmentBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  segmentLabel: { fontSize: 12, fontWeight: "700" },
  cardList: { gap: 12 },
  itemCard: { padding: 14, borderRadius: 18, borderWidth: 1, gap: 6 },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  badgePair: { flexDirection: "row", alignItems: "center", gap: 6 },
  pillBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillBadgeText: { fontSize: 10.5, fontWeight: "800" },
  noSuratText: { fontSize: 15, fontWeight: "800", marginTop: 2 },
  metaText: { fontSize: 12 },
  perihalText: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  primaryActionText: { fontSize: 12.5, fontWeight: "700" },
  secondaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  secondaryActionText: { fontSize: 12.5, fontWeight: "700" },
  dangerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  formCard: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 10 },
  row2: { flexDirection: "row", gap: 10 },
  col: { flex: 1, gap: 4 },
  field: { gap: 4 },
  label: { fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  textArea: { minHeight: 74, textAlignVertical: "top" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "700" },
  primaryFullBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  primaryFullBtnText: { fontSize: 14, fontWeight: "800" },
  tplGrid: { gap: 10 },
  tplCard: { padding: 12, borderRadius: 16, borderWidth: 1.5 },
  tplCardHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  tplIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tplTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  tplTitleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tplName: { fontSize: 14, fontWeight: "800" },
  tplHal: { fontSize: 11, fontWeight: "700" },
  tplDesc: { fontSize: 12, lineHeight: 16 },
  inlineAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  inlineAddText: { fontSize: 11.5, fontWeight: "700" },
  paragraphRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  splitBtnRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  secondaryHalfBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryHalfBtnText: { fontSize: 13.5, fontWeight: "700" },
  primaryHalfBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  primaryHalfBtnText: { fontSize: 13.5, fontWeight: "800" },
  reportRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  reportLabel: { fontSize: 13.5, fontWeight: "600", flex: 1 },
  reportVal: { fontSize: 15, fontWeight: "800" },
  previewOverlay: { flex: 1, backgroundColor: "#0f172a" },
  previewControlBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 42,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  previewCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  previewTitleWrap: { flex: 1, minWidth: 0 },
  previewModalTitle: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  previewModalSub: { color: "#dcfce7", fontSize: 11.5, marginTop: 2 },
  previewViewer: { flex: 1, backgroundColor: "#0f172a" },
  previewWebView: { flex: 1, backgroundColor: "#0f172a" },
  previewBottomBar: { padding: 12, borderTopWidth: 1, gap: 8 },
  previewActionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  previewPrintBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  previewPrintBtnText: { fontSize: 13.5, fontWeight: "800" },
  exportGridWrap: { gap: 8 },
  uniformExportBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  uniformExportBtnText: { fontSize: 13, fontWeight: "700" },
  rowCompactGap: { flexDirection: "row", alignItems: "center", gap: 6 },
  quickExportCard: { padding: 12, borderRadius: 16, borderWidth: 1, gap: 8 },
  subEditorCard: { padding: 10, borderRadius: 14, borderWidth: 1, gap: 8 },
  helperSmallText: { fontSize: 11.5, lineHeight: 16 },
  miniPillBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  miniChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  miniChipText: { fontSize: 11, fontWeight: "700" },
  blockToolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  blockToolbarActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  miniIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tableRowBox: { padding: 8, borderRadius: 10, borderWidth: 1, gap: 6 },
  checkToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  empModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: 18,
  },
  empModalCard: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 10 },
  empOptionRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  paragraphTextArea: {
    minHeight: 156,
    fontSize: 14.5,
    lineHeight: 21,
    paddingVertical: 12,
    textAlignVertical: "top",
  },
  tplSelectorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  cardSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingBottom: 4,
  },
  cardSectionTitle: {
    fontSize: 11.5,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  dropdownSelectBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
  },
  dropdownSelectText: { fontSize: 13.5, fontWeight: "600", flex: 1 },
  infoCallout: { padding: 10, borderRadius: 12, borderWidth: 1 },
  /* Correspondence Bento Workspace (Beranda Persuratan) */
  heroBentoCard: {
    borderRadius: 16,
    padding: 16,
  },
  heroColumnsRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  heroMetricCol: {
    flex: 1,
    minWidth: 0,
  },
  heroColHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  heroSmallIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  heroColLabel: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "500",
    flexShrink: 1,
  },
  heroValWrap: {
    minHeight: 38,
    justifyContent: "center",
    marginTop: 6,
  },
  heroMetricValue: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: "600",
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"],
  },
  heroRestrictedValue: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "600",
  },
  heroColSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  heroVerticalDivider: {
    width: 1,
    marginHorizontal: 14,
  },
  heroDivider: {
    height: 1,
    marginVertical: 12,
  },
  heroFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  heroFooterItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  heroFooterText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  dashBodyContent: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 18,
  },
  dashErrorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  dashErrorText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
  },
  dashRetryText: {
    fontSize: 12,
    fontWeight: "600",
  },
  sectionDirectHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },
  sectionDirectTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  sectionMetaCount: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  dashRefreshHit: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  dashRefreshIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  serviceRow: {
    flexDirection: "row",
    gap: 12,
  },
  serviceRowStack: {
    flexDirection: "column",
  },
  serviceCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 15,
    borderWidth: 1,
    padding: 13,
  },
  serviceTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  serviceIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  serviceTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    marginTop: 12,
  },
  serviceSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    marginTop: 2,
  },
  groupedListCard: {
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
  },
  groupedRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  recentRowIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    flexShrink: 0,
  },
  recentRowBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  recentTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  recentAgendaText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  recentDateText: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  recentSubjectText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    marginTop: 1,
  },
  recentMetaText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  recentStatusBadge: {
    alignSelf: "flex-start",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 4,
  },
  recentStatusText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  recentChevron: {
    marginTop: 10,
    flexShrink: 0,
  },
  groupedEmptyState: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    alignItems: "center",
  },
  groupedEmptyText: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
  },
  skelBar: {
    borderRadius: 6,
  },
  /* Outgoing Correspondence Workspace (Agenda Surat Keluar Alternatif A) */
  keluarScrollContent: {
    padding: 16,
    gap: 10,
  },
  keluarToolbarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  keluarSearchBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  keluarSearchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    paddingVertical: 8,
  },
  keluarRefreshBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keluarSegments: {
    marginBottom: 2,
  },
  keluarRetryText: {
    fontSize: 12,
    fontWeight: "600",
  },
  keluarCardList: {
    gap: 11,
  },
  keluarCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 13,
    gap: 9,
  },
  keluarIdentityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 34,
  },
  keluarIdentityLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  keluarDocIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  keluarDocTypeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  keluarIdentityRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    flexShrink: 0,
  },
  keluarStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
  },
  keluarStatusBadgeText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  keluarMenuTrigger: {
    width: 44,
    height: 44,
    marginRight: -10,
    marginVertical: -6,
    alignItems: "center",
    justifyContent: "center",
  },
  keluarSubjectBlock: {
    gap: 3,
  },
  keluarPerihalText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  keluarNoSuratText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
  },
  keluarTujuanBlock: {
    gap: 2,
  },
  keluarTujuanLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  keluarTujuanValue: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "500",
  },
  keluarDatePanel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  keluarDateLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  keluarDateLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
  },
  keluarDateValue: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  keluarPreviewBtn: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
  },
  keluarPreviewBtnText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  keluarSheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  keluarSheetBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  keluarSheetSurface: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  keluarSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 999,
    alignSelf: "center",
    marginBottom: 2,
  },
  keluarSheetHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  keluarSheetTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  keluarSheetSub: {
    fontSize: 12,
    fontWeight: "400",
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  keluarSheetCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keluarMenuOptionsList: {
    gap: 8,
  },
  keluarMenuOptionBtn: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  keluarMenuOptionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "500",
  },
  /* Correspondence Service Directory (Lainnya Alternatif A) */
  moreScrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 18,
    gap: 18,
  },
  moreSectionBlock: {
    gap: 10,
  },
  moreSectionHeading: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  moreGroupedCard: {
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
  },
  moreServiceRow: {
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  moreServiceIcon: {
    width: 42,
    height: 42,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  moreServiceMain: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  moreServiceTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
  },
  moreServiceDesc: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
  },
  moreTabularDesc: {
    fontVariant: ["tabular-nums"],
  },
  moreDivider: {
    height: 1,
    marginHorizontal: 14,
  },
  moreInfoPanel: {
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  moreInfoIcon: {
    marginTop: 1,
    flexShrink: 0,
  },
  moreInfoBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  moreInfoTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  moreInfoDesc: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "400",
  },
});
