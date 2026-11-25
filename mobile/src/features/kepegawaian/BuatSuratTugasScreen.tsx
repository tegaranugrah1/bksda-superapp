import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Image,
  Platform,
  Switch,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRoute } from "@react-navigation/native";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";

import { DocumentHtmlView } from "../../components/DocumentHtmlView";
import { HEADER_NEW_BASE64 } from "../../assets/headerNewBase64";
import { RADIUS } from "../../theme";
import {
  KepegawaianShell,
  KepegawaianTransitionView,
  resolveKepegawaianCapabilities,
  useKepegawaianTheme,
} from "./KepegawaianShell";
import { AuthContext } from "../auth/AuthProvider";
import { apiClient } from "../../lib/api/client";
import {
  SAFE_DOCUMENT_DATA_URL_RE,
  escapeHtml,
  safeBase64DocumentToBlob,
  sanitizeDocumentFilename,
} from "../../lib/files/documentSanitize";
import { protectDocumentHtml } from "../../lib/files/documentHtml";
import { downloadAssignmentFile } from "../../lib/files/download";
import { assertFileSession, openFile, shareFile } from "../../lib/files/share";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { generateSuratTugasPdfBlobWeb } from "./stPdfWebExport";
import {
  DEFAULT_PLH_PRINSIP_TEXT,
  DEFAULT_TASK_TYPES,
  PLH_TARGET_OPTIONS,
  buildKegiatanDiktumText,
  buildLampiranBedaHariHtml,
  buildOfficialBksdaSuratTugasWordMhtml,
  buildSuratTugasFilename,
  calculateDaysBetween,
  detectPlhTargetRole,
  extractBuruhCount,
  formatDateIndoFull,
  formatNipIndo,
  getEmployeeCity,
  getPlhTargetOption,
  isBuruhEmployee,
  isDalamKawasanTask,
  isJenisKegiatanTask,
  isSingleDayActivityPrefix,
  normalizeTaskTypeName,
  numberToWordsIndo,
  parseActivityFromMaksudTujuan,
  replacePlhAllPlaceholders,
  syncEmployeesWithBuruhCount,
  type BuilderEmployee,
  type BuilderExpenseTemplate,
  type BuilderStTemplate,
  type BuilderTaskType,
  type PlhTargetRole,
} from "./stBuilderHelpers";

const DEFAULT_LAPORAN_TEXT =
  "Membuat laporan tertulis paling lambat 7 (tujuh) hari kerja setelah selesainya kegiatan tersebut.";
const isLaporanItemText = (text: string) => /^Membuat laporan tertulis paling lambat/i.test(text.trim());
const isBiayaItemText = (text: string) =>
  /^(?:Segala biaya yang timbul|Sumber dana dibebankan)/i.test(text.trim());
const DEFAULT_PENANDATANGAN_NAME = "M. Ari Wibawanto, S.Hut., M.Sc.";
const DEFAULT_PENANDATANGAN_NIP = "19740514 199903 1 001";
const TEMBUSAN_PRESETS = [
  { label: "+ Kepala SKW I (Berau)", value: "Kepala Seksi Konservasi Wilayah I di Berau" },
  { label: "+ Kepala SKW II (Tenggarong)", value: "Kepala Seksi Konservasi Wilayah II di Tenggarong" },
  { label: "+ Kepala SKW III (Balikpapan)", value: "Kepala Seksi Konservasi Wilayah III di Balikpapan" },
  { label: "+ PPK Balai KSDA Kaltim", value: "Pejabat Pembuat Komitmen Balai KSDA Kalimantan Timur" },
  { label: "+ Bendahara Pengeluaran", value: "Bendahara Pengeluaran Balai KSDA Kalimantan Timur" },
  { label: "+ Arsip", value: "Arsip" },
] as const;

type BuilderSectionKey = "nomor" | "menimbang" | "dasar" | "kegiatan" | "untuk" | "tembusan_ttd";

function parseStoredUntukState(rawUntuk: any[]): {
  customItems: { id: string; text: string }[];
  hasLaporan: boolean;
} {
  const items = rawUntuk
    .map((u: any, i: number) => ({
      id: typeof u === "object" && u?.id ? String(u.id) : `u-custom-${i}`,
      text: (typeof u === "string" ? u : u?.text || "").trim(),
    }))
    .filter((u) => u.text.length > 0);
  const firstText = items[0]?.text || "";
  const rest = /^(?:Melaksanakan\s+(?:Perjalanan\s+Dinas|Kegiatan)|Menugaskan\s+Staf)/i.test(firstText)
    ? items.slice(1)
    : items;
  const hasLaporan = rest.some((i) => isLaporanItemText(i.text));
  const customItems = rest.filter((i) => !isBiayaItemText(i.text) && !isLaporanItemText(i.text));
  return { customItems, hasLaporan };
}

function toggleItalicInText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "*teks miring*";
  if (trimmed.startsWith("*") && trimmed.endsWith("*") && trimmed.length > 2) {
    return trimmed.slice(1, -1);
  }
  return `*${trimmed}*`;
}

type Employee = BuilderEmployee;

interface BuatSuratTugasScreenProps {
  navigation?: any;
  onBack?: () => void;
  onNavigateToModule?: (moduleKey: string) => void;
  editData?: any;
  onSaved?: () => void;
}

function parsePersonnelData(raw: any, availableEmployees: Employee[]): Employee[] {
  if (!raw) return [];

  if (Array.isArray(raw)) {
    const result: Employee[] = [];
    raw.forEach((p: any, idx: number) => {
      if (typeof p === "object" && p !== null) {
        const pName = p.nama_lengkap || p.name || "";
        const matched = availableEmployees.filter(
          (emp) => (p.id && String(emp.id) === String(p.id)) || (emp.name && pName.toLowerCase().includes(emp.name.toLowerCase()))
        );
        if (matched.length === 1) {
          result.push({
            ...matched[0],
            tanggal_mulai: p.tanggal_mulai || p.pivot?.tanggal_mulai,
            tanggal_selesai: p.tanggal_selesai || p.pivot?.tanggal_selesai,
          });
        } else {
          result.push({
            id: p.id ? String(p.id) : `edit-p-${idx}`,
            name: pName || "Pegawai",
            nama_lengkap: pName || "Pegawai",
            nip: p.nip || "",
            position: p.position || p.jabatan || "",
            jabatan: p.jabatan || p.position || "",
            department: p.department || p.satker || p.satuan_kerja || "",
            satuan_kerja: p.satuan_kerja || p.department || "",
            pangkat_golongan: p.pangkat_golongan,
            is_pppk: p.is_pppk,
            tanggal_mulai: p.tanggal_mulai || p.pivot?.tanggal_mulai,
            tanggal_selesai: p.tanggal_selesai || p.pivot?.tanggal_selesai,
          });
        }
      } else if (typeof p === "string") {
        const matched = availableEmployees.filter(
          (emp) => emp.name && p.toLowerCase().includes(emp.name.toLowerCase())
        );
        if (matched.length > 0) {
          result.push(...matched);
        } else {
          result.push({
            id: `edit-p-${idx}`,
            name: p,
            nip: "",
            position: "Staf Balai KSDA",
          });
        }
      }
    });
    const uniqueMap = new Map<string, Employee>();
    result.forEach((emp) => uniqueMap.set(emp.id || emp.name, emp));
    return Array.from(uniqueMap.values());
  }

  if (typeof raw === "string") {
    const matched = availableEmployees.filter(
      (emp) => emp.name && raw.toLowerCase().includes(emp.name.toLowerCase())
    );
    if (matched.length > 0) return matched;
    return raw
      .split(/;|\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((nameStr, idx) => ({
        id: `edit-p-str-${idx}`,
        name: nameStr,
        nip: "",
        position: "Staf Balai KSDA",
      }));
  }

  return [];
}

function parseNomorSuratParts(numStr?: string) {
  if (!numStr) return null;
  const match = numStr.match(/ST\.\s*(.+?)\/K\.18\/TU\/(.+?)\/B/i);
  if (match) {
    return {
      nomorUrut: match[1].trim(),
      klasifikasi: match[2].trim(),
    };
  }
  const simpleMatch = numStr.match(/ST\.\s*(\d+)/i);
  if (simpleMatch) {
    return {
      nomorUrut: simpleMatch[1].trim(),
      klasifikasi: null,
    };
  }
  return null;
}

const SUMBER_DANA_OPTIONS = [
  {
    id: "dipa",
    label: "DIPA",
    dasarText:
      "Surat Pengesahan DIPA Tahun Anggaran {tahun} Balai Konservasi Sumber Daya Alam Kalimantan Timur Nomor: SP DIPA143.04.2.693614/{tahun} tanggal 24 April 2026.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada DIPA Balai KSDA Kalimantan Timur Ditjen KSDAE (693614) Tahun Anggaran {tahun};",
  },
  {
    id: "kja",
    label: "Dana Kerjasama KJA",
    dasarText:
      "Perjanjian kerjasama antara Balai KSDA Kalimantan Timur dan PT Kideco Jaya Agung Nomor : PKS.140/K.18/TU /Teknis/08/2023 dan Nomor : 213/KJA/LGL/CON/VIII/2023 tanggal 08 Agustus 2023.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Rencana Kerja Tahunan (RKT) Kegiatan Kerja Sama antara Balai KSDA Kalimantan Timur dengan PT Kideco Jaya Agung;",
  },
  {
    id: "mja",
    label: "Dana Kerjasama MJA",
    dasarText:
      "Perjanjian Kerjasama antara Kepala Balai KSDA Kalimantan Timur dengan Direktur PT Multi Jayantara Abadi Nomor : PKS.36/K.18/TU/Teknis/02/2023 dan Nomor : 001/MJA-Dir/ TPG/II /2023 tanggal 01 Februari 2023.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Rencana Kerja Tahunan (RKT) Kegiatan Kerja Sama antara Balai KSDA Kalimantan Timur dengan PT Multi Jayantara Abadi;",
  },
  {
    id: "cop",
    label: "Dana Kerjasama COP",
    dasarText:
      "Perjanjian Kerja Sama Antara Balai Konservasi Sumber Daya Alam Kalimantan Timur dan Centre for Orangutan Protection (COP) Nomor: PKS.191/K.18/TU/Teknis/10/2023 dan Nomor 17/HQ10/COP/2023.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Biaya Kerjasama BKSDA Kalimantan Timur dan Centre for Orangutan Protection (COP);",
  },
  {
    id: "tjiwi_kimia",
    label: "Dana Kerjasama PT. Tjiwi Kimia Tbk.",
    dasarText:
      "Perjanjian kerjasama antara Balai KSDA Kalimantan Timur dan PT. Pabrik Kertas Tjiwi Kimia Tbk., Nomor PKS.205/K.18/ TU/PK/12/ 2022 dan Nomor: 76/SSE JKT/APP/PKS/12/ 2022 tentang penguatan fungsi Kawasan Cagar Alam Muara Kaman Sedulang dan Pelestarian Keanekaragaman Hayati yang Dilindungi di Wilayah Kerja Balai KSDA Kalimantan Timur.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Anggaran Perjanjian Kerja Sama antara Balai KSDA Kalimantan Timur dan PT Pabrik Kertas Tjiwi Kimia Tbk;",
  },
  {
    id: "tjiwi",
    label: "Dana Kerjasama PT. Tjiwi Kimia Tbk.",
    dasarText:
      "Perjanjian kerjasama antara Balai KSDA Kalimantan Timur dan PT. Pabrik Kertas Tjiwi Kimia Tbk., Nomor PKS.205/K.18/ TU/PK/12/ 2022 dan Nomor: 76/SSE JKT/APP/PKS/12/ 2022 tentang penguatan fungsi Kawasan Cagar Alam Muara Kaman Sedulang dan Pelestarian Keanekaragaman Hayati yang Dilindungi di Wilayah Kerja Balai KSDA Kalimantan Timur.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Anggaran Perjanjian Kerja Sama antara Balai KSDA Kalimantan Timur dan PT Pabrik Kertas Tjiwi Kimia Tbk;",
  },
  {
    id: "bosf",
    label: "Dana Kerjasama BOSF",
    dasarText:
      "Perjanjian Kerjasama antara Kepala Balai KSDA Kalimantan Timur dengan Ketua Pengurus Yayasan Penyelamatan Orangutan Borneo Nomor : PKS.184/K.18/TU/PK12/2021 dan Nomor 176/YBOS /XII/2021 tanggal 6 Desember 2021.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Rencana Kerja Tahunan (RKT) Kegiatan Kerja Sama antara Balai KSDA Kalimantan Timur dengan Yayasan Penyelamatan Orangutan Borneo (BOSF);",
  },
  {
    id: "can",
    label: "Dana Kerjasama CAN",
    dasarText:
      "Perjanjian Kerja Sama antara Balai Konservasi Sumber Daya Alam Kalimantan Timur dengan Conservation Action Network (CAN) Nomor : PKS.45/K.18/TU/KSA.2.5/03/2025 dan 007/K-JAK/PKS/III/2025 tanggal 14 Maret 2025.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Biaya Kerjasama BKSDA Kalimantan Timur dan Conservation Action Network (CAN);",
  },
  {
    id: "alert",
    label: "Dana Kerjasama ALeRT",
    dasarText:
      "Perjanjian Kerjasama Antara Kepala Balai KSDA Kalimantan Timur dengan Direktur Aliansi Lestrai Rimba Terpadu (AleRT) Nomor: PKS.192/K.18/TU/Teknis/10/2023 dan Nomor: 51/PKS-ALeRT/ X/2023.",
    biayaText:
      "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada Rencana Kerja Tahunan (RKT) Kegiatan Kerja Sama antara Balai KSDA Kalimantan Timur dengan ALeRT (Aliansi Lestari Rimba Terpadu);",
  },
  {
    id: "folu",
    label: "Dana Kerjasama FOLU",
    dasarText: "",
    biayaText:
      "Sumber dana dibebankan pada anggaran Proyek FOLU Net Sink 2030 RBC Norwegia Tahap II dan III (FOLU NC 2&3) pada AWP KSDAE - Tahun Anggaran {tahun};",
  },
  {
    id: "dipa_lain",
    label: "DIPA Instansi Lain",
    dasarText: "",
    biayaText: "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada DIPA Instansi Lain;",
  },
  {
    id: "swadaya",
    label: "Non-DIPA / Swadaya",
    dasarText: "",
    biayaText: "Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada non-DIPA / swadaya;",
  },
  {
    id: "dl1",
    label: "Tanpa Biaya / DL 1",
    dasarText: "",
    biayaText: "Segala biaya yang timbul akibat Surat Tugas ini tidak dibebankan pada anggaran manapun (DL 1 / tanpa biaya).",
  },
  {
    id: "other",
    label: "Lainnya",
    dasarText: "",
    biayaText: "",
  },
];

export const BuatSuratTugasScreen: React.FC<BuatSuratTugasScreenProps> = ({
  navigation,
  onBack,
  onNavigateToModule,
  editData: editDataProp,
  onSaved,
}) => {
  const { colors, r, shadowXs } = useKepegawaianTheme();
  const auth = React.useContext(AuthContext);
  const stCapabilities = React.useMemo(
    () =>
      auth !== undefined
        ? resolveKepegawaianCapabilities(auth?.user, auth?.employee ?? auth?.user?.employee)
        : null,
    [auth]
  );
  const canAssignMultiple = stCapabilities ? stCapabilities.canAssignMultipleSuratTugas : true;
  const isSelfOnlyMode = !canAssignMultiple;
  const selfLinkedEmployee = React.useMemo<Employee | null>(() => {
    const emp = stCapabilities?.linkedEmployee;
    if (!emp) return null;
    return {
      id: String(emp.id),
      name: emp.name,
      nip: emp.nip || "-",
      position: emp.position || "Staf BKSDA",
      department: emp.department || "Balai KSDA Kaltim",
    };
  }, [stCapabilities?.linkedEmployee]);

  // STEP 1: PILIH PEGAWAI
  const [searchQuery, setSearchQuery] = useState("");
  const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
  const [selectedEmployees, setSelectedEmployees] = useState<Employee[]>([]);
  const [employeeLoadError, setEmployeeLoadError] = useState<string | null>(null);

  // STEP 2: DETAIL PERJALANAN DINAS
  const [tanggalMulai, setTanggalMulai] = useState(new Date().toISOString().substring(0, 10));
  const [tanggalSelesai, setTanggalSelesai] = useState(new Date().toISOString().substring(0, 10));
  const [keterangan, setKeterangan] = useState("");
  const [sumberDana, setSumberDana] = useState("dipa");
  const [sumberDanaOther, setSumberDanaOther] = useState("");
  const [namaPlh, setNamaPlh] = useState("");
  const [activeDatePicker, setActiveDatePicker] = useState<{
    kind: "mulai" | "selesai" | "single" | "dokumen" | "emp_mulai" | "emp_selesai";
    empId?: string;
  } | null>(null);
  const [currentPickerMonth, setCurrentPickerMonth] = useState(new Date());
  const [dropdownModalType, setDropdownModalType] = useState<
    "jenisTugas" | "sumberDana" | "templateST" | "plhRole" | null
  >(null);

  // ACCORDION NAVIGATION & HELPER STATE
  const [hasToggledSection, setHasToggledSection] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<BuilderSectionKey, boolean>>({
    nomor: true,
    menimbang: true,
    dasar: true,
    kegiatan: true,
    untuk: true,
    tembusan_ttd: true,
  });
  const toggleSection = (key: BuilderSectionKey) => {
    setHasToggledSection(true);
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const allSectionsExpanded = Object.values(expandedSections).every(Boolean);
  const toggleAllSections = () => {
    const nextVal = !allSectionsExpanded;
    setHasToggledSection(true);
    setExpandedSections({
      nomor: nextVal,
      menimbang: nextVal,
      dasar: nextVal,
      kegiatan: nextVal,
      untuk: nextVal,
      tembusan_ttd: nextVal,
    });
  };
  const [activeMenimbangId, setActiveMenimbangId] = useState<string>("m-1");
  const [activeDasarId, setActiveDasarId] = useState<string>("d-1");
  const [sertakanLaporan, setSertakanLaporan] = useState(true);
  const [hasAttachment, setHasAttachment] = useState(false);
  const [ttdSearchQuery, setTtdSearchQuery] = useState("");

  // BASE DOCUMENT PREVIEW MODAL (DASAR PENGUATAN)
  const baseDocBlobUrlRef = React.useRef<string | null>(null);
  const baseDocSeqRef = React.useRef(0);
  const [baseDocModal, setBaseDocModal] = useState<{
    visible: boolean;
    loading: boolean;
    fileName: string;
    mimeType: string;
    dataUrl: string | null;
    blobUrl: string | null;
    error: string | null;
  }>({
    visible: false,
    loading: false,
    fileName: "",
    mimeType: "application/pdf",
    dataUrl: null,
    blobUrl: null,
    error: null,
  });

  const revokeBaseDocBlob = React.useCallback(() => {
    if (baseDocBlobUrlRef.current && typeof URL !== "undefined") {
      URL.revokeObjectURL(baseDocBlobUrlRef.current);
    }
    baseDocBlobUrlRef.current = null;
  }, []);

  useEffect(() => revokeBaseDocBlob, [revokeBaseDocBlob]);

  const closeBaseDocModal = React.useCallback(() => {
    baseDocSeqRef.current += 1;
    revokeBaseDocBlob();
    setBaseDocModal({
      visible: false,
      loading: false,
      fileName: "",
      mimeType: "application/pdf",
      dataUrl: null,
      blobUrl: null,
      error: null,
    });
  }, [revokeBaseDocBlob]);

  const webBlobCleanupRef = React.useRef<(() => void)[]>([]);
  useEffect(() => () => {
    webBlobCleanupRef.current.forEach((cleanup) => cleanup());
    webBlobCleanupRef.current = [];
  }, []);

  // PREVIEW, SAVE & SHARE EXPORT STATE
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [exportActionModal, setExportActionModal] = useState<"save" | "share" | null>(null);
  const [exportingFormat, setExportingFormat] = useState<"word" | "pdf" | null>(null);
  const isExportingDoc = exportingFormat !== null;

  // Custom Notification Modal State
  const [notification, setNotification] = useState<{
    visible: boolean;
    type: "warning" | "error" | "success" | "info";
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({
    visible: false,
    type: "warning",
    title: "",
    message: "",
  });

  const showNotif = (
    title: string,
    message: string,
    type: "warning" | "error" | "success" | "info" = "warning",
    onConfirm?: () => void
  ) => {
    setNotification({ visible: true, title, message, type, onConfirm });
  };

  // ST BUILDER PREMIUM STATE (Synced with Web /kepegawaian/surat-tugas/create)
  const route = useRoute<any>();
  const editData = editDataProp ?? route?.params?.editData;
  const [editId, setEditId] = useState<string | null>(null);
  const [suratStatus, setSuratStatus] = useState<string>("draft");
  const isPublished = ["diterbitkan", "approved", "completed", "published"].includes(suratStatus.toLowerCase());

  const [selectedTemplate, setSelectedTemplate] = useState<string>("");
  const [templateType, setTemplateType] = useState<string>("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [dynamicTemplates, setDynamicTemplates] = useState<BuilderStTemplate[]>([]);
  const [taskTypes, setTaskTypes] = useState<BuilderTaskType[]>(DEFAULT_TASK_TYPES);
  const [taskTypeId, setTaskTypeId] = useState<number>(1);
  const [expenseTemplates, setExpenseTemplates] = useState<BuilderExpenseTemplate[]>([]);

  const [nomorNumberingType, setNomorNumberingType] = useState<"st_pattern" | "naskah_auto">("st_pattern");
  const [customNomorNaskah, setCustomNomorNaskah] = useState("${nomor_naskah}");
  const [nomorUrut, setNomorUrut] = useState("");
  const [klasifikasi, setKlasifikasi] = useState("KSA.0X.0X");
  const currentMonth = (new Date().getMonth() + 1).toString().padStart(2, "0");
  const currentYear = new Date().getFullYear().toString();
  const [kotaDokumen, setKotaDokumen] = useState("Samarinda");
  const [tanggalDokumen, setTanggalDokumen] = useState(new Date().toISOString().substring(0, 10));

  // Web-parity PM (Buruh), Beda Hari, PLH states
  const [hasBuruh, setHasBuruh] = useState(false);
  const [jumlahBuruh, setJumlahBuruh] = useState(0);
  const [employeeDates, setEmployeeDates] = useState<Record<string, { mulai: string; selesai: string }>>({});
  const [employeeDepartures, setEmployeeDepartures] = useState<Record<string, string>>({});
  const [showDepartureColumn, setShowDepartureColumn] = useState(false);
  const [judulLampiranBedaHari, setJudulLampiranBedaHari] = useState("DAFTAR PEGAWAI MENGIKUTI PATROLI");

  const [plhTargetRole, setPlhTargetRole] = useState<PlhTargetRole>("seksi_1");
  const [plhWilayah, setPlhWilayah] = useState("I");
  const [plhKegiatanKasi, setPlhKegiatanKasi] = useState("");
  const [parentStInfo, setParentStInfo] = useState({
    nomor: "",
    tanggal: "",
    pada: "Balai KSDA Kalimantan Timur",
    di: "Wilayah I Berau",
  });

  const applyStoredNomorSurat = React.useCallback(
    (rawNomor?: string | null, snapshotConfig?: any) => {
      const cleanRaw = typeof rawNomor === "string" ? rawNomor.trim() : "";
      const snapType = snapshotConfig?.nomor_numbering_type;
      const snapCustom =
        typeof snapshotConfig?.custom_nomor_naskah === "string"
          ? snapshotConfig.custom_nomor_naskah.trim()
          : "";
      const parsed = cleanRaw ? parseNomorSuratParts(cleanRaw) : null;

      if (snapType === "naskah_auto" || (cleanRaw && !parsed)) {
        setNomorNumberingType("naskah_auto");
        setCustomNomorNaskah(cleanRaw || snapCustom || "${nomor_naskah}");
        setNomorUrut("");
        setKlasifikasi("KSA.0X.0X");
      } else {
        setNomorNumberingType("st_pattern");
        setNomorUrut(parsed?.nomorUrut || "");
        setKlasifikasi(parsed?.klasifikasi || "KSA.0X.0X");
      }
    },
    []
  );

  const [menimbangItems, setMenimbangItems] = useState<{ id: string; text: string }[]>([
    { id: "m-1", text: "bahwa dalam rangka , perlu ;" },
    { id: "m-2", text: "bahwa sehubungan butir a di atas perlu untuk menugaskan staf tersebut di bawah ini untuk melaksanakan kegiatan dimaksud." },
  ]);

  const [dasarItems, setDasarItems] = useState<{ id: string; text: string }[]>([
    { id: "d-1", text: "Peraturan Menteri Kehutanan Nomor 4 Tahun 2025 tentang Organisasi dan Tata Kerja Unit Pelaksana Teknis Direktorat Jenderal Konservasi Sumber Daya Alam dan Ekosistem;" },
    { id: "d-2", text: `Surat Pengesahan DIPA Tahun Anggaran ${currentYear} Balai Konservasi Sumber Daya Alam Kalimantan Timur Nomor: SP DIPA143.04.2.693614/${currentYear} tanggal 24 April 2026.` },
  ]);

  const [untukItems, setUntukItems] = useState<{ id: string; text: string }[]>([]);

  const [tembusanItems, setTembusanItems] = useState<{ id: string; text: string }[]>([]);

  const [penandatanganName, setPenandatanganName] = useState(DEFAULT_PENANDATANGAN_NAME);
  const [penandatanganNip, setPenandatanganNip] = useState(DEFAULT_PENANDATANGAN_NIP);

  // BUILDER STATE UNTUK DETAIL KEGIATAN
  const [jenisTugas, setJenisTugas] = useState<string>("Perjalanan Dinas Luar Wilayah");
  const [inputModeKegiatan, setInputModeKegiatan] = useState<"structured" | "manual">("structured");
  const [untukKegiatanText, setUntukKegiatanText] = useState<string>("Pengawasan Pekerjaan Konstruksi");
  const [kotaAsal, setKotaAsal] = useState("Samarinda");
  const [kotaTujuan, setKotaTujuan] = useState("");
  const [namaKegiatanText, setNamaKegiatanText] = useState("");
  const [tempatSpesifik, setTempatSpesifik] = useState("");

  // Derived Web-parity builder flags & options
  const selectedDynamicTemplate =
    dynamicTemplates.find((t) => t.id === selectedTemplateId) || null;
  const isBmnTemplate =
    selectedTemplate === "bmn-pemeriksaan" ||
    templateType === "bmn-pemeriksaan" ||
    selectedDynamicTemplate?.type === "bmn";
  const isBedaHariTemplate =
    selectedTemplate === "beda-hari" ||
    templateType === "beda-hari" ||
    selectedDynamicTemplate?.type === "beda_hari" ||
    selectedDynamicTemplate?.type === "beda-hari";
  const isPlhTemplate =
    selectedTemplate === "plh" ||
    templateType === "plh" ||
    selectedDynamicTemplate?.type === "plh";

  const activeBuilderTaskType =
    taskTypes.find((t) => t.id === taskTypeId) ||
    taskTypes.find((t) => normalizeTaskTypeName(t.nama) === normalizeTaskTypeName(jenisTugas)) ||
    taskTypes[0];

  const effectiveMulai = React.useMemo(() => {
    if (!isBedaHariTemplate || selectedEmployees.length === 0) return tanggalMulai;
    const dates = selectedEmployees
      .map((emp) => employeeDates[String(emp.id)]?.mulai || emp.tanggal_mulai || tanggalMulai)
      .filter((d): d is string => Boolean(d))
      .sort();
    return dates[0] || tanggalMulai;
  }, [isBedaHariTemplate, selectedEmployees, employeeDates, tanggalMulai]);

  const effectiveSelesai = React.useMemo(() => {
    if (!isBedaHariTemplate || selectedEmployees.length === 0) return tanggalSelesai;
    const dates = selectedEmployees
      .map(
        (emp) =>
          employeeDates[String(emp.id)]?.selesai ||
          emp.tanggal_selesai ||
          employeeDates[String(emp.id)]?.mulai ||
          tanggalSelesai
      )
      .filter((d): d is string => Boolean(d))
      .sort();
    return dates[dates.length - 1] || tanggalSelesai;
  }, [isBedaHariTemplate, selectedEmployees, employeeDates, tanggalSelesai]);

  const availableSumberDanaOptions = React.useMemo(() => {
    if (expenseTemplates.length === 0) return SUMBER_DANA_OPTIONS;
    const mapped = expenseTemplates.map((t) => ({
      id: t.code,
      label: t.name,
      dasarText: t.dasar_text || "",
      biayaText: t.biaya_text || "",
    }));
    if (!mapped.some((o) => o.id === "other")) {
      mapped.push({ id: "other", label: "Lainnya", dasarText: "", biayaText: "" });
    }
    return mapped;
  }, [expenseTemplates]);

  const selectedTemplateLabel = React.useMemo(() => {
    if (selectedTemplateId && selectedDynamicTemplate) return selectedDynamicTemplate.name;
    if (selectedTemplate === "bmn-pemeriksaan") return "Penghapusan BMN";
    if (selectedTemplate === "beda-hari") return "Beda Hari (Daftar Lampiran)";
    if (selectedTemplate === "plh") return "PLH (Pelaksana Harian Kepala Seksi / Kasubbag TU)";
    return "Kosong / Manual";
  }, [selectedTemplate, selectedTemplateId, selectedDynamicTemplate]);

  // Fetch Web-parity master data (task types, ST templates, expense templates)
  useEffect(() => {
    let active = true;
    const loadMasterData = async () => {
      const [taskRes, tplRes, expRes] = await Promise.allSettled([
        apiClient.get<any>("/kepegawaian/st-task-types/public"),
        apiClient.get<any>("/kepegawaian/st-templates"),
        apiClient.get<any>("/kepegawaian/st-expense-templates?active_only=true&per_page=100"),
      ]);
      if (!active) return;
      if (taskRes.status === "fulfilled") {
        const list = taskRes.value?.data?.data ?? taskRes.value?.data;
        if (Array.isArray(list) && list.length > 0) setTaskTypes(list);
      }
      if (tplRes.status === "fulfilled") {
        const list = tplRes.value?.data?.data ?? tplRes.value?.data;
        if (Array.isArray(list)) setDynamicTemplates(list);
      }
      if (expRes.status === "fulfilled") {
        const list = expRes.value?.data?.data ?? expRes.value?.data;
        if (Array.isArray(list) && list.length > 0) setExpenseTemplates(list);
      }
    };
    loadMasterData();
    return () => {
      active = false;
    };
  }, []);

  // PM / Buruh helpers
  const handleToggleBuruh = (nextVal: boolean) => {
    if (isSelfOnlyMode) return;
    setHasBuruh(nextVal);
    const nextCount = nextVal ? Math.max(1, jumlahBuruh || 1) : 0;
    setJumlahBuruh(nextCount);
    setSelectedEmployees((prev) => syncEmployeesWithBuruhCount(prev, nextCount));
  };

  const handleBuruhCountChange = (rawCount: number) => {
    if (isSelfOnlyMode) return;
    const clamped = Math.max(0, Math.min(100, Number.isFinite(rawCount) ? Math.floor(rawCount) : 0));
    setJumlahBuruh(clamped);
    setHasBuruh(clamped > 0);
    setSelectedEmployees((prev) => syncEmployeesWithBuruhCount(prev, clamped));
  };

  const seedBedaHariForEmployees = React.useCallback(
    (emps: Employee[], baseMulai: string, baseSelesai: string, fallbackAsal: string) => {
      setEmployeeDates((prev) => {
        const next = { ...prev };
        emps.forEach((emp) => {
          const id = String(emp.id);
          if (!next[id]) {
            next[id] = {
              mulai: emp.tanggal_mulai || baseMulai,
              selesai: emp.tanggal_selesai || baseSelesai,
            };
          }
        });
        return next;
      });
      setEmployeeDepartures((prev) => {
        const next = { ...prev };
        emps.forEach((emp) => {
          const id = String(emp.id);
          if (!next[id]) {
            next[id] = getEmployeeCity(emp, fallbackAsal || "Samarinda");
          }
        });
        return next;
      });
    },
    []
  );

  // PLH live placeholder updater
  const rebuildPlhDraftTexts = React.useCallback(
    (
      role: PlhTargetRole,
      wilayah: string,
      kegiatan: string,
      pInfo: { nomor: string; tanggal: string; pada: string; di: string }
    ) => {
      const opt = getPlhTargetOption(role);
      const ctx = {
        targetRole: role,
        pejabatTitle: opt.pejabatTitle,
        wilayah,
        kegiatanKasi: kegiatan,
        nomorInduk: pInfo.nomor,
        tanggalInduk: pInfo.tanggal,
      };
      setMenimbangItems([
        {
          id: "m-1",
          text: replacePlhAllPlaceholders(
            "bahwa {pejabat_struktural} sedang melaksanakan {kegiatan_pejabat} berdasarkan Surat Tugas Kepala Balai Nomor: {nomor_st_induk} tanggal {tanggal_st_induk};",
            ctx
          ),
        },
        {
          id: "m-2",
          text: replacePlhAllPlaceholders(
            "bahwa untuk kelancaran pelaksanaan tugas kedinasan sehari-hari selama {pejabat_struktural} melaksanakan tugas tersebut, perlu menunjuk Pelaksana Harian (Plh) {pejabat_struktural};",
            ctx
          ),
        },
      ]);
      setDasarItems([
        {
          id: "d-1",
          text: "Peraturan Menteri Kehutanan Nomor 4 Tahun 2025 tentang Organisasi dan Tata Kerja Unit Pelaksana Teknis Direktorat Jenderal Konservasi Sumber Daya Alam dan Ekosistem;",
        },
        {
          id: "d-2",
          text: replacePlhAllPlaceholders(
            "Surat Tugas Kepala Balai Konservasi Sumber Daya Alam Kalimantan Timur Nomor: {nomor_st_induk} tanggal {tanggal_st_induk} tentang {kegiatan_pejabat};",
            ctx
          ),
        },
      ]);
      setNamaKegiatanText(
        replacePlhAllPlaceholders(
          `Melaksanakan tugas sebagai Pelaksana Harian (Plh) {pejabat_struktural} pada ${pInfo.pada || "Balai KSDA Kalimantan Timur"} di ${pInfo.di || opt.defaultLocation}`,
          ctx
        )
      );
      setUntukItems([{ id: "u-plh-prinsip", text: DEFAULT_PLH_PRINSIP_TEXT }]);
    },
    []
  );

  const handlePlhTargetRoleChange = (role: PlhTargetRole) => {
    const opt = getPlhTargetOption(role);
    const nextParent = { ...parentStInfo, di: opt.defaultLocation };
    setPlhTargetRole(role);
    setPlhWilayah(opt.wilayah);
    setParentStInfo(nextParent);
    if (isPlhTemplate) {
      rebuildPlhDraftTexts(role, opt.wilayah, plhKegiatanKasi, nextParent);
    }
  };

  const handlePlhKegiatanChange = (text: string) => {
    setPlhKegiatanKasi(text);
    if (isPlhTemplate) {
      rebuildPlhDraftTexts(plhTargetRole, plhWilayah, text, parentStInfo);
    }
  };

  const handleParentStInfoChange = (patch: Partial<typeof parentStInfo>) => {
    const nextParent = { ...parentStInfo, ...patch };
    setParentStInfo(nextParent);
    if (isPlhTemplate) {
      rebuildPlhDraftTexts(plhTargetRole, plhWilayah, plhKegiatanKasi, nextParent);
    }
  };

  const applyTemplateSelection = (val: string) => {
    if (!val) {
      setSelectedTemplate("");
      setTemplateType("");
      setSelectedTemplateId(null);
      setInputModeKegiatan("structured");
      return;
    }

    if (val === "bmn-pemeriksaan") {
      setSelectedTemplate("bmn-pemeriksaan");
      setTemplateType("bmn-pemeriksaan");
      setSelectedTemplateId(null);
      setKlasifikasi("KUM.02.04");
      setSumberDana("dl1");
      setSertakanLaporan(true);
      setInputModeKegiatan("manual");
      setMenimbangItems([
        {
          id: "m-1",
          text: "bahwa dalam rangka tertib administrasi pengelolaan Barang Milik Negara pada Balai Konservasi Sumber Daya Alam Kalimantan Timur, perlu dilakukan pemeriksaan fisik dan administrasi barang milik negara yang diusulkan penghapusan;",
        },
        {
          id: "m-2",
          text: "bahwa sehubungan dengan butir a di atas perlu menugaskan Tim Pemeriksa Barang Milik Negara Balai Konservasi Sumber Daya Alam Kalimantan Timur;",
        },
      ]);
      setDasarItems([
        {
          id: "d-1",
          text: "Peraturan Pemerintah Nomor 28 Tahun 2020 tentang Perubahan atas Peraturan Pemerintah Nomor 27 Tahun 2014 tentang Pengelolaan Barang Milik Negara/Daerah;",
        },
        {
          id: "d-2",
          text: "Peraturan Menteri Keuangan Nomor 83/PMK.06/2016 tentang Tata Cara Pelaksanaan Pemusnahan dan Penghapusan Barang Milik Negara;",
        },
        {
          id: "d-3",
          text: "Keputusan Kepala Balai KSDA Kalimantan Timur tentang Pembentukan Tim Pemeriksa dan Penghapusan Barang Milik Negara;",
        },
      ]);
      setNamaKegiatanText(
        "Melaksanakan pemeriksaan kondisi fisik dan administrasi terhadap Barang Milik Negara (BMN) yang diusulkan penghapusan"
      );
      return;
    }

    if (val === "beda-hari") {
      setSelectedTemplate("beda-hari");
      setTemplateType("beda-hari");
      setSelectedTemplateId(null);
      setInputModeKegiatan("structured");
      setJudulLampiranBedaHari((prev) => prev || "DAFTAR PEGAWAI MENGIKUTI PATROLI");
      seedBedaHariForEmployees(selectedEmployees, tanggalMulai, tanggalSelesai, kotaAsal);
      return;
    }

    if (val === "plh") {
      setSelectedTemplate("plh");
      setTemplateType("plh");
      setSelectedTemplateId(null);
      setSumberDana("dl1");
      setSertakanLaporan(false);
      setInputModeKegiatan("manual");
      const firstEmp = selectedEmployees.find((e) => !isBuruhEmployee(e));
      const detectedRole = firstEmp
        ? detectPlhTargetRole(`${firstEmp.position || ""} ${firstEmp.department || ""}`)
        : plhTargetRole;
      const opt = getPlhTargetOption(detectedRole);
      const nextParent = { ...parentStInfo, di: opt.defaultLocation };
      setPlhTargetRole(detectedRole);
      setPlhWilayah(opt.wilayah);
      setParentStInfo(nextParent);
      rebuildPlhDraftTexts(detectedRole, opt.wilayah, plhKegiatanKasi, nextParent);
      return;
    }

    if (val.startsWith("db_")) {
      const idNum = Number(val.replace("db_", ""));
      const tpl = dynamicTemplates.find((t) => t.id === idNum);
      if (!tpl) return;
      setSelectedTemplateId(tpl.id);
      setSelectedTemplate(val);
      setTemplateType(tpl.type || "");

      const cfg = tpl.configuration || {};
      if (cfg.klasifikasi) setKlasifikasi(cfg.klasifikasi);
      if (cfg.sumber_dana) setSumberDana(cfg.sumber_dana);
      if (cfg.nomor_numbering_type === "naskah_auto") {
        setNomorNumberingType("naskah_auto");
        setCustomNomorNaskah("${nomor_naskah}");
      } else if (cfg.nomor_numbering_type === "st_pattern") {
        setNomorNumberingType("st_pattern");
      }
      if (typeof cfg.default_sertakan_laporan === "boolean") {
        setSertakanLaporan(cfg.default_sertakan_laporan);
      }
      if (cfg.default_mode_kegiatan) setInputModeKegiatan(cfg.default_mode_kegiatan);
      if (cfg.default_task_type_id) {
        const matchedType = taskTypes.find((tt) => tt.id === cfg.default_task_type_id);
        if (matchedType) {
          setTaskTypeId(matchedType.id);
          setJenisTugas(matchedType.nama);
        }
      } else if (cfg.default_jenis_tugas) {
        const normName = normalizeTaskTypeName(cfg.default_jenis_tugas);
        const matchedType = taskTypes.find((tt) => normalizeTaskTypeName(tt.nama) === normName);
        if (matchedType) setTaskTypeId(matchedType.id);
        setJenisTugas(matchedType?.nama || normName);
      }
      if (cfg.default_kegiatan) setNamaKegiatanText(cfg.default_kegiatan);
      if (tpl.default_signer_name) setPenandatanganName(tpl.default_signer_name);
      if (tpl.default_signer_nip) setPenandatanganNip(tpl.default_signer_nip);
      if (Array.isArray(tpl.menimbang) && tpl.menimbang.length > 0) {
        setMenimbangItems(tpl.menimbang.map((m, i) => ({ id: m.id || `m-${i}`, text: m.text })));
      }
      if (Array.isArray(tpl.dasar) && tpl.dasar.length > 0) {
        setDasarItems(tpl.dasar.map((d, i) => ({ id: d.id || `d-${i}`, text: d.text })));
      }
      if (Array.isArray(cfg.tembusan_items) && cfg.tembusan_items.length > 0) {
        setTembusanItems(
          cfg.tembusan_items.map((t, i) => ({
            id: `t-${i}`,
            text: typeof t === "string" ? t : t.text || "",
          }))
        );
      }
      if (Array.isArray(cfg.untuk) && cfg.untuk.length > 0) {
        const stored = parseStoredUntukState(cfg.untuk);
        setUntukItems(stored.customItems);
      }
      if (tpl.type === "beda_hari" || tpl.type === "beda-hari") {
        seedBedaHariForEmployees(selectedEmployees, tanggalMulai, tanggalSelesai, kotaAsal);
      }
    }
  };

  // Sync state if opening in Edit Mode from InboxSuratTugasScreen
  useEffect(() => {
    const defaultMenimbang = [
      { id: "m-1", text: "bahwa dalam rangka , perlu ;" },
      { id: "m-2", text: "bahwa sehubungan butir a di atas perlu untuk menugaskan staf tersebut di bawah ini untuk melaksanakan kegiatan dimaksud." },
    ];
    const defaultDasar = [
      { id: "d-1", text: "Peraturan Menteri Kehutanan Nomor 4 Tahun 2025 tentang Organisasi dan Tata Kerja Unit Pelaksana Teknis Direktorat Jenderal Konservasi Sumber Daya Alam dan Ekosistem;" },
      { id: "d-2", text: `Surat Pengesahan DIPA Tahun Anggaran ${currentYear} Balai Konservasi Sumber Daya Alam Kalimantan Timur Nomor: SP DIPA143.04.2.693614/${currentYear} tanggal 24 April 2026.` },
    ];

    if (!editData) {
      return;
    }

    const hydrateFromLetterData = (letterData: any, allowDefaultReset: boolean) => {
      if (!letterData) return;
      if (letterData.status) setSuratStatus(String(letterData.status).toLowerCase());
      if (
        letterData.file_surat_path ||
        letterData.has_file ||
        letterData.file?.available ||
        letterData.rawItem?.file_surat_path ||
        letterData.rawItem?.has_file ||
        letterData.rawItem?.file?.available
      ) {
        setHasAttachment(true);
      }

      const snapCfg = letterData.template_snapshot?.configuration || {};
      applyStoredNomorSurat(letterData.nomor_surat || letterData.st_number, snapCfg);

      if (
        letterData.kode_surat &&
        snapCfg.nomor_numbering_type !== "naskah_auto"
      ) {
        const codeMatch = String(letterData.kode_surat).match(/K\.18\/TU\/(.+?)\/B/i);
        if (codeMatch) setKlasifikasi(codeMatch[1]);
      }

      if (letterData.template_id) setSelectedTemplateId(Number(letterData.template_id));
      const tplType = letterData.template_type || snapCfg.template_type || "";
      if (tplType) {
        setTemplateType(String(tplType));
        setSelectedTemplate(
          letterData.template_id ? `db_${letterData.template_id}` : String(tplType)
        );
      }
      if (snapCfg.input_mode_kegiatan === "manual" || snapCfg.input_mode_kegiatan === "structured") {
        setInputModeKegiatan(snapCfg.input_mode_kegiatan);
      }
      if (snapCfg.judul_lampiran_beda_hari) {
        setJudulLampiranBedaHari(String(snapCfg.judul_lampiran_beda_hari));
      }
      if (typeof snapCfg.show_departure_column === "boolean") {
        setShowDepartureColumn(snapCfg.show_departure_column);
      }
      if (snapCfg.employee_dates && typeof snapCfg.employee_dates === "object") {
        setEmployeeDates(snapCfg.employee_dates);
      }
      if (snapCfg.employee_departures && typeof snapCfg.employee_departures === "object") {
        setEmployeeDepartures(snapCfg.employee_departures);
      }
      if (letterData.keterangan) setKeterangan(String(letterData.keterangan));
      if (letterData.nama_plh) setNamaPlh(String(letterData.nama_plh));

      if (Array.isArray(letterData.menimbang) && letterData.menimbang.length > 0) {
        setMenimbangItems(
          letterData.menimbang.map((m: any, i: number) => ({
            id: `m-${i}`,
            text: typeof m === "string" ? m : m?.text || "",
          }))
        );
      } else if (allowDefaultReset) {
        setMenimbangItems(defaultMenimbang);
      }

      if (Array.isArray(letterData.dasar) && letterData.dasar.length > 0) {
        setDasarItems(
          letterData.dasar.map((d: any, i: number) => ({
            id: `d-${i}`,
            text: typeof d === "string" ? d : d?.text || "",
          }))
        );
      } else if (allowDefaultReset) {
        setDasarItems(defaultDasar);
      }

      if (Array.isArray(letterData.tembusan) && letterData.tembusan.length > 0) {
        setTembusanItems(
          letterData.tembusan.map((t: any, i: number) => ({
            id: `t-${i}`,
            text: typeof t === "string" ? t : t?.text || "",
          }))
        );
      } else if (allowDefaultReset) {
        setTembusanItems([]);
      }

      const mtSource = letterData.maksud_tujuan || letterData.title || "";
      if (Array.isArray(letterData.untuk) && letterData.untuk.length > 0) {
        const stored = parseStoredUntukState(letterData.untuk);
        setUntukItems(stored.customItems);
        setSertakanLaporan(
          letterData.sertakan_laporan === false ? false : stored.hasLaporan
        );
      } else if (mtSource) {
        const parsedMT = parseActivityFromMaksudTujuan(mtSource);
        if (parsedMT.additionalLines.length > 0) {
          const stored = parseStoredUntukState(parsedMT.additionalLines);
          setUntukItems(stored.customItems);
          setSertakanLaporan(
            letterData.sertakan_laporan === false ? false : stored.hasLaporan
          );
        } else if (!allowDefaultReset) {
          setUntukItems([]);
          setSertakanLaporan(true);
        }
      } else if (!allowDefaultReset) {
        setUntukItems([]);
        setSertakanLaporan(true);
      }

      if (mtSource) {
        const parsedMT = parseActivityFromMaksudTujuan(mtSource);
        if (parsedMT.namaKegiatan) setNamaKegiatanText(parsedMT.namaKegiatan);
        if (parsedMT.untukKegiatan) setUntukKegiatanText(parsedMT.untukKegiatan);
        if (parsedMT.kotaAsal) setKotaAsal(parsedMT.kotaAsal);
        if (parsedMT.kotaTujuan) setKotaTujuan(parsedMT.kotaTujuan);
        if (parsedMT.tempatSpesifik) setTempatSpesifik(parsedMT.tempatSpesifik);
        const normPrefix = normalizeTaskTypeName(parsedMT.activityPrefix);
        setJenisTugas(normPrefix);
        const matchedTask = taskTypes.find(
          (tt) =>
            (letterData.task_type_id && tt.id === Number(letterData.task_type_id)) ||
            normalizeTaskTypeName(tt.nama) === normPrefix
        );
        if (matchedTask) {
          setTaskTypeId(matchedTask.id);
          setJenisTugas(matchedTask.nama);
        }
      } else if (letterData.task_type_id) {
        const matchedTask = taskTypes.find((tt) => tt.id === Number(letterData.task_type_id));
        if (matchedTask) {
          setTaskTypeId(matchedTask.id);
          setJenisTugas(matchedTask.nama);
        }
      }

      if (letterData.kota_asal) setKotaAsal(String(letterData.kota_asal));
      if (letterData.tempat_spesifik) setTempatSpesifik(String(letterData.tempat_spesifik));
      if (letterData.location || letterData.tempat_tujuan) {
        setKotaTujuan(String(letterData.location || letterData.tempat_tujuan || ""));
      }
      if (letterData.dana || letterData.sumber_dana) {
        setSumberDana(String(letterData.dana || letterData.sumber_dana || "dipa").toLowerCase());
      }
      if (letterData.sumber_dana_other) setSumberDanaOther(String(letterData.sumber_dana_other));
      if (letterData.tanggal_surat) setTanggalDokumen(String(letterData.tanggal_surat).split("T")[0]);
      if (letterData.tanggal_mulai) setTanggalMulai(String(letterData.tanggal_mulai).split("T")[0]);
      if (letterData.tanggal_selesai) setTanggalSelesai(String(letterData.tanggal_selesai).split("T")[0]);
      if (letterData.periode) {
        const parts = String(letterData.periode).split("s.d");
        if (parts.length === 2) {
          setTanggalMulai(parts[0].trim());
          setTanggalSelesai(parts[1].trim());
        }
      }
      if (letterData.penandatangan_nama) setPenandatanganName(String(letterData.penandatangan_nama));
      if (letterData.penandatangan_nip) setPenandatanganNip(String(letterData.penandatangan_nip));

      const rawPersonel = letterData.personil || letterData.personel || letterData.employees;
      const buruhCount = Number(
        letterData.jumlah_buruh ?? snapCfg.jumlah_buruh ?? 0
      );
      if (rawPersonel) {
        const parsedPersonel = parsePersonnelData(rawPersonel, allEmployees);
        const finalCount = buruhCount > 0 ? buruhCount : extractBuruhCount(parsedPersonel);
        setHasBuruh(finalCount > 0);
        setJumlahBuruh(finalCount);
        const synced = syncEmployeesWithBuruhCount(parsedPersonel, finalCount);
        setSelectedEmployees(synced);
        if (!snapCfg.employee_dates) {
          const derivedDates: Record<string, { mulai: string; selesai: string }> = {};
          synced.forEach((emp) => {
            if (emp.tanggal_mulai || emp.tanggal_selesai) {
              derivedDates[String(emp.id)] = {
                mulai:
                  emp.tanggal_mulai ||
                  (letterData.tanggal_mulai ? String(letterData.tanggal_mulai).split("T")[0] : ""),
                selesai:
                  emp.tanggal_selesai ||
                  (letterData.tanggal_selesai ? String(letterData.tanggal_selesai).split("T")[0] : ""),
              };
            }
          });
          if (Object.keys(derivedDates).length > 0) setEmployeeDates(derivedDates);
        }
      } else if (!allowDefaultReset) {
        setSelectedEmployees(syncEmployeesWithBuruhCount([], buruhCount));
        setHasBuruh(buruhCount > 0);
        setJumlahBuruh(buruhCount);
      }
    };

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditId(String(editData.id));
    hydrateFromLetterData(editData, false);

    const fetchFullSt = async () => {
      try {
        const res = await apiClient.get(`/surat-tugas/${encodeURIComponent(String(editData.id))}`);
        const full = res.data?.data || res.data;
        if (full && typeof full === "object" && !Array.isArray(full)) hydrateFromLetterData(full, true);
      } catch {
        // use local editData state fallback
      }
    };

    fetchFullSt();
  }, [editData, allEmployees, currentYear, applyStoredNomorSurat, taskTypes]);

  // Dynamic List Handlers
  const handleAddMenimbangItem = () => {
    const newId = `m-${Date.now()}`;
    setMenimbangItems((prev) => [...prev, { id: newId, text: "bahwa " }]);
    setActiveMenimbangId(newId);
  };
  const handleDeleteMenimbangItem = (id: string) => {
    setMenimbangItems((prev) => prev.filter((i) => i.id !== id));
  };
  const handleUpdateMenimbangItem = (id: string, text: string) => {
    setMenimbangItems((prev) => prev.map((i) => (i.id === id ? { ...i, text } : i)));
  };

  const handleAddDasarItem = () => {
    const newId = `d-${Date.now()}`;
    setDasarItems((prev) => [...prev, { id: newId, text: "" }]);
    setActiveDasarId(newId);
  };
  const handleDeleteDasarItem = (id: string) => {
    setDasarItems((prev) => prev.filter((i) => i.id !== id));
  };
  const handleUpdateDasarItem = (id: string, text: string) => {
    setDasarItems((prev) => prev.map((i) => (i.id === id ? { ...i, text } : i)));
  };

  const handleAddUntukItem = () => {
    setUntukItems((prev) => [...prev, { id: `u-${Date.now()}`, text: "" }]);
  };
  const handleDeleteUntukItem = (id: string) => {
    setUntukItems((prev) => prev.filter((i) => i.id !== id));
  };
  const handleUpdateUntukItem = (id: string, text: string) => {
    setUntukItems((prev) => prev.map((i) => (i.id === id ? { ...i, text } : i)));
  };

  const handleAddTembusanItem = () => {
    setTembusanItems((prev) => [...prev, { id: `t-${Date.now()}`, text: "" }]);
  };
  const handleDeleteTembusanItem = (id: string) => {
    setTembusanItems((prev) => prev.filter((i) => i.id !== id));
  };
  const handleUpdateTembusanItem = (id: string, text: string) => {
    setTembusanItems((prev) => prev.map((i) => (i.id === id ? { ...i, text } : i)));
  };

  // Shared 1-Tap Quick-Input Helpers (Menimbang, Dasar, Tembusan, Base Document)
  const insertTokenIntoListItem = (
    setter: React.Dispatch<React.SetStateAction<{ id: string; text: string }[]>>,
    targetId: string,
    token: string
  ) => {
    setter((prev) => {
      if (prev.length === 0) return prev;
      const idx = Math.max(0, prev.findIndex((i) => i.id === targetId));
      return prev.map((item, i) => {
        if (i !== idx) return item;
        const cur = item.text || "";
        const needsSpace = cur.length > 0 && !/\s$/.test(cur);
        return { ...item, text: `${cur}${needsSpace ? " " : ""}${token}` };
      });
    });
  };

  const toggleItalicOnListItem = (
    setter: React.Dispatch<React.SetStateAction<{ id: string; text: string }[]>>,
    targetId: string
  ) => {
    setter((prev) => {
      if (prev.length === 0) return prev;
      const idx = Math.max(0, prev.findIndex((i) => i.id === targetId));
      return prev.map((item, i) => (i === idx ? { ...item, text: toggleItalicInText(item.text || "") } : item));
    });
  };

  const handleAutoFillMenimbangFromKegiatan = () => {
    const kegiatanLabel = namaKegiatanText.trim() || "{nama kegiatan}";
    const filled = `bahwa dalam rangka ${kegiatanLabel}, perlu menugaskan pegawai Balai Konservasi Sumber Daya Alam Kalimantan Timur;`;
    setMenimbangItems((prev) => {
      if (prev.length === 0) return [{ id: "m-1", text: filled }];
      return [{ ...prev[0], text: filled }, ...prev.slice(1)];
    });
    setActiveMenimbangId("m-1");
  };

  const handleAddSuratRujukanTemplate = () => {
    const newId = `d-rujukan-${Date.now()}`;
    const templateText = "Surat ... Nomor: ... tanggal ... perihal ...;";
    setDasarItems((prev) => {
      const fundingIdx = prev.findIndex((item) => /DIPA|Perjanjian [Kk]erja ?sama|FOLU/i.test(item.text));
      if (fundingIdx > 0) {
        return [...prev.slice(0, fundingIdx), { id: newId, text: templateText }, ...prev.slice(fundingIdx)];
      }
      return [...prev, { id: newId, text: templateText }];
    });
    setActiveDasarId(newId);
  };

  const handleEnsurePermenhutDasar = () => {
    const permenhutText =
      "Peraturan Menteri Kehutanan Nomor 4 Tahun 2025 tentang Organisasi dan Tata Kerja Unit Pelaksana Teknis Direktorat Jenderal Konservasi Sumber Daya Alam dan Ekosistem;";
    setDasarItems((prev) => {
      if (prev.some((i) => i.text.includes("Peraturan Menteri Kehutanan Nomor 4 Tahun 2025"))) return prev;
      return [{ id: `d-otk-${Date.now()}`, text: permenhutText }, ...prev];
    });
  };

  const handleToggleTembusanPreset = (value: string) => {
    setTembusanItems((prev) => {
      const exists = prev.some((i) => i.text.trim().toLowerCase() === value.toLowerCase());
      if (exists) {
        return prev.filter((i) => i.text.trim().toLowerCase() !== value.toLowerCase());
      }
      return [...prev, { id: `t-${Date.now()}-${prev.length}`, text: value }];
    });
  };

  const handleViewBaseDoc = async () => {
    const targetId = editId || (editData?.id ? String(editData.id) : "");
    if (!targetId) return;
    const seq = ++baseDocSeqRef.current;
    const sessionVersion = getSessionVersion();
    const fallbackName = `Dokumen-Dasar-ST-${targetId}.pdf`;
    revokeBaseDocBlob();
    setBaseDocModal({
      visible: true,
      loading: true,
      fileName: fallbackName,
      mimeType: "application/pdf",
      dataUrl: null,
      blobUrl: null,
      error: null,
    });
    try {
      const res = await apiClient.get<any>(`/surat-tugas/${encodeURIComponent(targetId)}/download`, {
        params: { preview: 1 },
      });
      if (seq !== baseDocSeqRef.current || sessionVersion !== getSessionVersion()) return;
      const dataUrl = res.data?.data_url || res.data?.data?.data_url;
      if (typeof dataUrl !== "string" || !SAFE_DOCUMENT_DATA_URL_RE.test(dataUrl)) {
        throw new Error("Format dokumen dasar tidak didukung.");
      }
      const fileName = sanitizeDocumentFilename(
        res.data?.file_name || res.data?.data?.file_name,
        fallbackName
      );
      const mimeType = String(res.data?.mime_type || res.data?.data?.mime_type || "application/pdf");
      let blobUrl: string | null = null;
      if (Platform.OS === "web" && typeof URL !== "undefined") {
        const blob = safeBase64DocumentToBlob(dataUrl);
        if (blob) {
          blobUrl = URL.createObjectURL(blob);
          baseDocBlobUrlRef.current = blobUrl;
        }
      }
      setBaseDocModal({
        visible: true,
        loading: false,
        fileName,
        mimeType,
        dataUrl,
        blobUrl,
        error: null,
      });
    } catch (err: any) {
      if (seq !== baseDocSeqRef.current || sessionVersion !== getSessionVersion()) return;
      setBaseDocModal({
        visible: true,
        loading: false,
        fileName: fallbackName,
        mimeType: "application/pdf",
        dataUrl: null,
        blobUrl: null,
        error: err?.message || "Gagal memuat dokumen dasar surat.",
      });
    }
  };

  const handleOpenBaseDocNative = async () => {
    const targetId = editId || (editData?.id ? String(editData.id) : "");
    if (!targetId) return;
    try {
      const downloaded = await downloadAssignmentFile({
        assignmentId: targetId,
        mode: "management",
        filename: baseDocModal.fileName || `Dokumen-Dasar-ST-${targetId}.pdf`,
      });
      await openFile({
        localUri: downloaded.localUri,
        sessionVersion: downloaded.sessionVersion,
        filename: downloaded.filename,
        mimeType: downloaded.mimeType || baseDocModal.mimeType,
        dialogTitle: baseDocModal.fileName || "Dokumen Dasar Surat",
      });
    } catch (err: any) {
      showNotif("Gagal Membuka Dokumen", err?.message || "Tidak dapat membuka dokumen pada perangkat.", "error");
    }
  };

  const updateDasarFromFunding = (fundingId: string, date: string) => {
    const opt = availableSumberDanaOptions.find((o) => o.id === fundingId);
    if (opt && opt.dasarText) {
      const tahun = date ? new Date(date).getFullYear().toString() : currentYear;
      const text = opt.dasarText.replace(/\{tahun\}/g, tahun);

      setDasarItems((prev) => {
        const newItems = [...prev];
        if (newItems.length >= 2) {
          newItems[newItems.length - 1] = { ...newItems[newItems.length - 1], text };
        } else if (newItems.length === 1) {
          newItems.push({ id: `d-${Date.now()}`, text });
        }
        return newItems;
      });
    }
  };

  const handleSumberDanaChange = (newFunding: string) => {
    setSumberDana(newFunding);
    updateDasarFromFunding(newFunding, tanggalDokumen || currentYear);
  };

  const buildBiayaText = (): string => {
    if (sumberDana === "other") {
      return sumberDanaOther.trim()
        ? `Segala biaya yang timbul akibat Surat Tugas ini dibebankan pada ${sumberDanaOther.trim()};`
        : "";
    }
    const opt = availableSumberDanaOptions.find((o) => o.id === sumberDana);
    if (opt?.biayaText) return opt.biayaText.replace(/\{tahun\}/g, currentYear);
    if (sumberDana === "dl1" || isBmnTemplate || isPlhTemplate) {
      return "Segala biaya yang timbul akibat Surat Tugas ini tidak dibebankan pada anggaran manapun (DL 1 / tanpa biaya).";
    }
    return "";
  };

  const buildFullUntukArray = (): { id: string; text: string }[] => {
    const custom = untukItems.filter((i) => i.text.trim().length > 0);
    const biayaText = isPlhTemplate ? "" : buildBiayaText();
    return [
      { id: "u-1", text: buildUntukText() },
      ...custom,
      ...(biayaText ? [{ id: "u-biaya", text: biayaText }] : []),
      ...(sertakanLaporan ? [{ id: "u-laporan", text: DEFAULT_LAPORAN_TEXT }] : []),
    ];
  };

  // Helper to build Untuk item 1 from Detail Kegiatan
  const buildUntukText = (): string => {
    const days = calculateDaysBetween(effectiveMulai, effectiveSelesai);
    const daysWord = numberToWordsIndo(days);
    const tglMulaiFormatted = formatDateIndoFull(effectiveMulai);
    const tglSelesaiFormatted = formatDateIndoFull(effectiveSelesai);

    const durationSuffix =
      days === 1 || effectiveMulai === effectiveSelesai
        ? `, selama 1 (satu) hari pada tanggal ${tglMulaiFormatted};`
        : days > 1
        ? `, selama ${days} (${daysWord}) hari terhitung mulai tanggal ${tglMulaiFormatted} sampai dengan ${tglSelesaiFormatted};`
        : ";";

    if (isBmnTemplate || isPlhTemplate || inputModeKegiatan === "manual") {
      const manualBase = namaKegiatanText.trim().replace(/;$/, "") || "Melaksanakan tugas kedinasan";
      if (/\b(?:selama|pada tanggal|terhitung mulai tanggal)\b/i.test(manualBase)) {
        return manualBase.endsWith(";") ? manualBase : `${manualBase};`;
      }
      return `${manualBase}${durationSuffix}`;
    }

    const baseText = buildKegiatanDiktumText({
      modeLokasi: activeBuilderTaskType?.mode_lokasi,
      jenisTugas: activeBuilderTaskType?.nama || jenisTugas,
      kotaAsal: kotaAsal || "Samarinda",
      kotaTujuan: kotaTujuan || "",
      tempatSpesifik: tempatSpesifik || "",
      namaKegiatanText,
      untukKegiatanText,
      contohFormat: activeBuilderTaskType?.contoh_format,
    });

    return `${baseText}${durationSuffix}`;
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Deteksi otomatis Kota Asal berdasarkan Penempatan Satker Pegawai (abaikan virtual PM)
  useEffect(() => {
    const realEmployees = selectedEmployees.filter((e) => !isBuruhEmployee(e));
    if (realEmployees.length === 0) return;
    const depts = realEmployees.map((e) => (e.department || e.satuan_kerja || "").toLowerCase());

    let target = "Samarinda";
    if (depts.every((d) => d.includes("seksi i") || d.includes("seksi 1") || d.includes("wilayah i") || d.includes("berau") || d.includes("skw i"))) {
      target = "Berau";
    } else if (depts.every((d) => d.includes("seksi ii") || d.includes("seksi 2") || d.includes("wilayah ii") || d.includes("tenggarong") || d.includes("skw ii"))) {
      target = "Tenggarong";
    } else if (depts.every((d) => d.includes("seksi iii") || d.includes("seksi 3") || d.includes("wilayah iii") || d.includes("balikpapan") || d.includes("skw iii"))) {
      target = "Balikpapan";
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKotaAsal((prev) => (prev !== target ? target : prev));
  }, [selectedEmployees]);

  // Fetch employees from API without fabricating fallback personnel
  useEffect(() => {
    const fetchEmployees = async () => {
      try {
        let apiList: Employee[] = [];
        try {
          const respSelect = await apiClient.get<any>("/kepegawaian/employees/select");
          if (respSelect.data && Array.isArray(respSelect.data.data)) {
            apiList = respSelect.data.data.map((emp: any) => ({
              id: String(emp.id),
              name: emp.name || emp.nama_lengkap,
              nip: emp.nip || "-",
              position: emp.position || emp.jabatan || "Staf BKSDA",
              department: emp.department || emp.satuan_kerja || "Balai KSDA Kaltim",
            }));
          }
        } catch {
          const respIndex = await apiClient.get<any>("/kepegawaian/employees?per_page=200");
          if (respIndex.data && Array.isArray(respIndex.data.data)) {
            apiList = respIndex.data.data.map((emp: any) => ({
              id: String(emp.id),
              name: emp.nama_lengkap || emp.name,
              nip: emp.nip || "-",
              position: emp.jabatan || "Staf BKSDA",
              department: emp.satuan_kerja || "Balai KSDA Kaltim",
            }));
          }
        }

        setEmployeeLoadError(null);
        setAllEmployees(apiList);
      } catch {
        setAllEmployees([]);
        setEmployeeLoadError("Daftar pegawai tidak dapat dimuat dari server.");
      }
    };

    fetchEmployees();
  }, []);

  const searchResults = allEmployees.filter(
    (emp) =>
      emp.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      emp.nip.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (emp.position && emp.position.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const ttdQuery = ttdSearchQuery.trim().toLowerCase();
  const ttdSearchResults = ttdQuery
    ? allEmployees
        .filter(
          (emp) =>
            emp.name.toLowerCase().includes(ttdQuery) ||
            emp.nip.toLowerCase().includes(ttdQuery) ||
            (emp.position && emp.position.toLowerCase().includes(ttdQuery))
        )
        .slice(0, 6)
    : [];

  useEffect(() => {
    if (!isSelfOnlyMode || editId || editData?.id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedEmployees(selfLinkedEmployee ? [selfLinkedEmployee] : []);
    setHasBuruh(false);
    setJumlahBuruh(0);
  }, [isSelfOnlyMode, editId, editData?.id, selfLinkedEmployee]);

  const toggleEmployee = (emp: Employee) => {
    if (isSelfOnlyMode) return;
    const empIdStr = String(emp.id);
    if (selectedEmployees.some((e) => String(e.id) === empIdStr)) {
      setSelectedEmployees((prev) => {
        const next = prev.filter((e) => String(e.id) !== empIdStr);
        if (isBuruhEmployee(emp)) {
          const remainingBuruh = extractBuruhCount(next);
          setJumlahBuruh(remainingBuruh);
          setHasBuruh(remainingBuruh > 0);
        }
        return next;
      });
    } else {
      setSelectedEmployees((prev) => {
        const next = [...prev, emp];
        if (hasBuruh && jumlahBuruh > 0) {
          return syncEmployeesWithBuruhCount(next, jumlahBuruh);
        }
        return next;
      });
      if (isBedaHariTemplate) {
        seedBedaHariForEmployees([emp], tanggalMulai, tanggalSelesai, kotaAsal);
      }
      setSearchQuery("");
    }
  };

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else if (navigation) {
      if (navigation.canGoBack?.()) {
        navigation.goBack();
      } else {
        const routeNames: string[] = navigation.getState?.()?.routeNames ?? [];
        navigation.navigate(routeNames.includes("Beranda") ? "Beranda" : "KepegawaianMain");
      }
    }
  };

  const buildOfficialBksdaSuratTugasHtml = (params: {
    nomorUrut?: string;
    kotaAsal?: string;
    kotaTujuan?: string;
    namaKegiatanText?: string;
    tempatSpesifik?: string;
    tanggalMulai?: string;
    tanggalSelesai?: string;
    penandatanganName?: string;
    penandatanganNip?: string;
    selectedEmployees?: Employee[];
    menimbangItems?: { id: string; text: string }[];
    dasarItems?: { id: string; text: string }[];
    untukItems?: { id: string; text: string }[];
    tembusanItems?: { id: string; text: string }[] | string[];
  }): string => {
    const nomorSurat =
      nomorNumberingType === "naskah_auto"
        ? customNomorNaskah.trim() || "${nomor_naskah}"
        : `ST. ${params.nomorUrut || nomorUrut || "001"}/K.18/TU/${klasifikasi || "KSA.0X.0X"}/B/${currentMonth}/${currentYear}`;
    const ttdNama = params.penandatanganName || "M. Ari Wibawanto, S.Hut., M.Sc.";
    const ttdNip = formatNipIndo(params.penandatanganNip || "19740514 199903 1 001");

    const listEmp = params.selectedEmployees ?? [];

    const personnelRowsHtml = isBedaHariTemplate
      ? `<tr><td style="padding: 1px 0;">Daftar nama terlampir.</td></tr>`
      : listEmp
          .map((p, idx) => {
            const isBuruh = isBuruhEmployee(p);
            const namaVal = isBuruh ? "PM" : p.nama_lengkap || p.name;
            const nipVal = isBuruh ? "-" : formatNipIndo(p.nip);
            const jabVal = isBuruh ? "-" : p.jabatan || p.position || "Pranata Komputer";
            return `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: 2px 0;">${idx + 1}.</td>
        <td style="vertical-align: top; padding: 2px 0;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="width: 75px; padding: 1px 0;">Nama</td>
              <td style="width: 12px; padding: 1px 0;">:</td>
              <td style="font-weight: bold; padding: 1px 0;">${escapeHtml(namaVal || "-")}</td>
            </tr>
            <tr>
              <td style="padding: 1px 0;">NIP</td>
              <td style="padding: 1px 0;">:</td>
              <td style="padding: 1px 0;">${escapeHtml(nipVal)}</td>
            </tr>
            <tr>
              <td style="padding: 1px 0;">Jabatan</td>
              <td style="padding: 1px 0;">:</td>
              <td style="padding: 1px 0;">${escapeHtml(jabVal)}</td>
            </tr>
          </table>
        </td>
      </tr>
    `;
          })
          .join("");

    const listMenimbang = (params.menimbangItems && params.menimbangItems.length > 0)
      ? params.menimbangItems
      : menimbangItems;

    const menimbangRowsHtml = listMenimbang.map((m, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'};">${String.fromCharCode(97 + idx)}.</td>
        <td style="vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'}; text-align: justify; line-height: 1.22;">${escapeHtml(m.text || '...')}</td>
      </tr>
    `).join('');

    const listDasar = (params.dasarItems && params.dasarItems.length > 0)
      ? params.dasarItems
      : dasarItems;

    const dasarRowsHtml = listDasar.map((d, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'};">${idx + 1}.</td>
        <td style="vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'}; text-align: justify; line-height: 1.22;">${escapeHtml(d.text || '...')}</td>
      </tr>
    `).join('');

    const fullUntukList =
      params.untukItems && params.untukItems.length > 0 ? params.untukItems : buildFullUntukArray();

    const untukRowsHtml = fullUntukList.map((u, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'};">${idx + 1}.</td>
        <td style="vertical-align: top; padding: ${idx === 0 ? '1px 0' : '2px 0 1px 0'}; text-align: justify; line-height: 1.22;">${escapeHtml(u.text || '...')}</td>
      </tr>
    `).join('');

    const shouldStartSecondPage = listMenimbang.length > 4;

    const rawTembusanList = (params.tembusanItems && params.tembusanItems.length > 0)
      ? params.tembusanItems
      : tembusanItems;

    const listTembusan = rawTembusanList
      .map((t: any) => (typeof t === 'string' ? t : (t.text || ''))?.trim())
      .filter((t: string) => t.length > 0);

    const shouldNumberTembusan = listTembusan.length > 1;

    const tembusanRowsHtml = listTembusan.map((t: string, idx: number) => `
      <tr>
        ${shouldNumberTembusan ? `<td style="width: 20px; vertical-align: top; padding: 1px 0;">${idx + 1}.</td>` : ''}
        <td style="vertical-align: top; padding: 1px 0; white-space: nowrap;">${escapeHtml(t)}</td>
      </tr>
    `).join('');

    const tembusanHtml = (listTembusan.length > 0)
      ? `
        <div style="margin-top: -22px; max-width: 9.4cm; font-size: 10pt; font-weight: normal; color: #000000;">
          <p style="margin: 0 0 4px; font-weight: normal; font-size: 10pt; color: #000000;">Tembusan:</p>
          <table style="border-collapse: collapse;">
            <tbody>
              ${tembusanRowsHtml}
            </tbody>
          </table>
        </div>
      `
      : '';

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          @page { size: A4 portrait; margin: 0; }
          * { box-sizing: border-box; }
          html, body {
            margin: 0;
            padding: 0;
            background-color: #0f172a;
            width: 100%;
            min-height: 100%;
            font-family: 'Bookman Old Style', 'Georgia', serif;
          }
          .page-wrapper {
            padding: 16px 8px;
            width: 100%;
            overflow-x: auto;
            text-align: center;
          }
          .page-card {
            width: 210mm;
            min-height: 297mm;
            margin: 0 auto;
            background: #ffffff;
            padding: 6mm 15.5mm 10mm 20mm;
            box-shadow: 0 10px 25px rgba(0,0,0,0.5);
            color: #000000;
            font-size: 11pt;
            line-height: 1.22;
            text-align: justify;
            position: relative;
          }

          .page-break {
            page-break-before: always;
            break-before: page;
          }
          .kop-container {
            text-align: left;
            margin-top: 0;
            margin-bottom: 4px;
            margin-left: -1.0cm;
            margin-right: -0.45cm;
            width: calc(100% + 1.45cm);
          }
          .doc-header { text-align: center; margin: 12px 0; }
          .doc-title { font-size: 11pt; font-weight: bold; margin: 0 0 2px; text-transform: uppercase; letter-spacing: 1px; }
          .doc-number { font-size: 11pt; margin: 0; }
          .section-center { text-align: center; font-weight: bold; margin: 12px 0 4px; }
          table.main-table { width: 100%; border-collapse: collapse; margin-bottom: 6px; table-layout: fixed; break-inside: auto; page-break-inside: auto; }
          table.main-table > tbody > tr { break-inside: auto; page-break-inside: auto; }
          table.main-table td { break-inside: auto; page-break-inside: auto; }
          table.main-table table tr { break-inside: avoid; page-break-inside: avoid; }
          td.col-label { width: 110px; vertical-align: top; padding: 1px 0; font-size: 11pt; }
          td.col-colon { width: 12px; vertical-align: top; padding: 1px 0; font-size: 11pt; }
          td.col-content { vertical-align: top; padding: 1px 0; font-size: 11pt; }
          p.penutup-text { margin: 16px 0 0; text-align: justify; font-size: 11pt; }
          .sig-box {
            margin-top: 12px;
            display: flex;
            justify-content: flex-end;
            width: 100%;
          }
          .sig-inner {
            margin-left: auto;
            text-align: left;
            width: 280px;
          }
          .sig-text { font-size: 11pt; margin: 0; }
          .ttd-placeholder {
            margin: 14px 0 0;
            height: 105px;
            display: flex;
            align-items: flex-start;
            padding-top: 34px;
            padding-left: 1.35cm;
            box-sizing: border-box;
            color: #94a3b8;
            font-size: 9pt;
            font-family: system-ui, -apple-system, sans-serif;
          }
          .sig-name { font-weight: bold; font-size: 11pt; margin: 0; }
          .sig-nip { font-size: 10pt; margin: 2px 0 0; }
          @media print {
            html, body { display: block; background: #ffffff; }
            .page-wrapper { display: block; padding: 0; }
            .page-card {
              height: 297mm;
              min-height: 297mm;
              margin: 0 auto;
              overflow: hidden;
              box-shadow: none;
            }
          }
        </style>
      </head>
      <body>
        <div class="page-wrapper">
          <div class="page-card">
            <!-- KOP SURAT MATCHING LOCALHOST -->
            <div data-kop class="kop-container">
              <img
                src="${HEADER_NEW_BASE64}"
                alt="Kop Surat"
                style="width: 18.8cm; max-width: 18.8cm; height: auto; display: block; margin-left: 0;"
              />
            </div>

            <!-- JUDUL & NOMOR -->
            <div class="doc-header">
              <div class="doc-title">SURAT TUGAS</div>
              <div class="doc-number">Nomor : ${escapeHtml(nomorSurat)}</div>
            </div>

            <!-- KEPALA BALAI -->
            <div class="section-center">KEPALA BALAI,</div>

            <!-- MENIMBANG -->
            <table class="main-table">
              <tr>
                <td class="col-label">Menimbang</td>
                <td class="col-colon">:</td>
                <td class="col-content">
                  <table style="width: 100%; border-collapse: collapse;">
                    ${menimbangRowsHtml}
                  </table>
                </td>
              </tr>
            </table>

            <!-- DASAR -->
            <table class="main-table">
              <tr>
                <td class="col-label">Dasar</td>
                <td class="col-colon">:</td>
                <td class="col-content">
                  <table style="width: 100%; border-collapse: collapse;">
                    ${dasarRowsHtml}
                  </table>
                </td>
              </tr>
            </table>

            <!-- MEMBERI TUGAS -->
            <div class="section-center">MEMBERI TUGAS,</div>

            <!-- KEPADA -->
            <table class="main-table">
              <tr>
                <td class="col-label">Kepada</td>
                <td class="col-colon">:</td>
                <td class="col-content">
                  <table style="width: 100%; border-collapse: collapse;">
                    ${personnelRowsHtml}
                  </table>
                </td>
              </tr>
            </table>

            ${shouldStartSecondPage ? '</div></div><div class="page-wrapper"><div class="page-card page-break">' : ''}

            <!-- UNTUK -->
            <table class="main-table">
              <tr>
                <td class="col-label">Untuk</td>
                <td class="col-colon">:</td>
                <td class="col-content">
                  <table style="width: 100%; border-collapse: collapse;">
                    ${untukRowsHtml}
                  </table>
                </td>
              </tr>
            </table>

            <!-- PENUTUP -->
            <p class="penutup-text">Demikian untuk dilaksanakan dengan penuh tanggung jawab.</p>

            <!-- TANDA TANGAN -->
            <div class="sig-box">
              <div class="sig-inner">
                <div class="sig-text">${escapeHtml(kotaDokumen || params.kotaAsal || "Samarinda")}, ${escapeHtml(formatDateIndoFull(tanggalDokumen))}</div>
                <div class="sig-text">Kepala Balai,</div>
                <div class="ttd-placeholder">
                  \${ttd_pengirim}
                </div>
                <div class="sig-name">${escapeHtml(ttdNama)}</div>
                <div class="sig-nip">NIP. ${escapeHtml(ttdNip)}</div>
              </div>
            </div>

            <!-- TEMBUSAN -->
            ${tembusanHtml}
            ${isBedaHariTemplate ? buildLampiranBedaHariHtml({
              nomorSurat,
              tanggalDokumen,
              judulLampiran: judulLampiranBedaHari,
              selectedEmployees: listEmp,
              employeeDates,
              employeeDepartures,
              showDepartureColumn,
              defaultMulai: effectiveMulai,
              defaultSelesai: effectiveSelesai,
              defaultKotaAsal: params.kotaAsal || kotaAsal || "Samarinda",
              ttdNama,
              ttdNip,
            }) : ""}
          </div>
        </div>
      </body>
      </html>
    `;
  };

  const getSuratTugasHtmlContent = () => {
    return buildOfficialBksdaSuratTugasHtml({
      nomorUrut,
      kotaAsal,
      kotaTujuan,
      namaKegiatanText,
      tempatSpesifik,
      tanggalMulai: effectiveMulai,
      tanggalSelesai: effectiveSelesai,
      penandatanganName,
      penandatanganNip,
      selectedEmployees,
      menimbangItems,
      dasarItems,
      untukItems: buildFullUntukArray(),
      tembusanItems,
    });
  };

  const getCurrentNomorSuratLabel = (): string =>
    nomorNumberingType === "naskah_auto"
      ? customNomorNaskah.trim() || "${nomor_naskah}"
      : `ST. ${nomorUrut || "001"}/K.18/TU/${klasifikasi || "KSA.0X.0X"}/B/${currentMonth}/${currentYear}`;

  const buildWordMhtmlPayload = (nomorSurat: string): string =>
    buildOfficialBksdaSuratTugasWordMhtml({
      headerImageDataUrl: HEADER_NEW_BASE64,
      nomorSurat,
      kotaDokumen,
      tanggalDokumen,
      ttdNama: penandatanganName || DEFAULT_PENANDATANGAN_NAME,
      ttdNip: formatNipIndo(penandatanganNip || DEFAULT_PENANDATANGAN_NIP),
      selectedEmployees,
      menimbangItems,
      dasarItems,
      untukItems: buildFullUntukArray(),
      tembusanItems,
      isBedaHariTemplate,
      judulLampiranBedaHari,
      employeeDates,
      employeeDepartures,
      showDepartureColumn,
      defaultMulai: effectiveMulai,
      defaultSelesai: effectiveSelesai,
      defaultKotaAsal: kotaAsal || "Samarinda",
    });

  const deliverWebBlobFile = async (
    blob: Blob,
    filename: string,
    mimeType: string,
    action: "save" | "share",
    formatLabel: string
  ) => {
    if (
      action === "share" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof File !== "undefined"
    ) {
      const shareFileObj = new File([blob], filename, { type: mimeType });
      const canShareFiles =
        typeof navigator.canShare !== "function" ||
        navigator.canShare({ files: [shareFileObj] });
      if (canShareFiles) {
        try {
          await navigator.share({ title: filename, files: [shareFileObj] });
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === "AbortError") return;
          // Fall back to direct browser download below when share API is disallowed
        }
      }
    }

    if (typeof document === "undefined" || typeof URL === "undefined") {
      throw new Error("Lingkungan browser tidak mendukung pengunduhan berkas.");
    }
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    const revokeCleanup = () => {
      clearTimeout(revokeTimer);
      URL.revokeObjectURL(blobUrl);
    };
    const revokeTimer = setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
      webBlobCleanupRef.current = webBlobCleanupRef.current.filter((fn) => fn !== revokeCleanup);
    }, 15_000);
    webBlobCleanupRef.current.push(revokeCleanup);

    if (action === "share") {
      showNotif(
        "Berkas Diunduh untuk Dibagikan",
        `Browser ini tidak mendukung menu Share langsung untuk ${formatLabel}. File "${filename}" telah diunduh.`,
        "info"
      );
    } else {
      showNotif(
        "Berhasil Disimpan!",
        `Surat Tugas ${formatLabel} (${filename}) berhasil diunduh.`,
        "success"
      );
    }
  };

  const prepareNativeExportFile = async (
    format: "word" | "pdf",
    nomorSurat: string,
    filename: string,
    sessionVersion: number
  ) => {
    if (format === "pdf") {
      const html = protectDocumentHtml(getSuratTugasHtmlContent());
      const { uri } = await Print.printToFileAsync({ html });
      assertFileSession(sessionVersion, uri);
      return {
        localUri: uri,
        filename,
        mimeType: "application/pdf",
        uti: "com.adobe.pdf",
      };
    }

    const baseCacheDir = FileSystem.cacheDirectory;
    if (!baseCacheDir) {
      throw new Error("Penyimpanan sementara perangkat tidak tersedia.");
    }
    const mhtml = buildWordMhtmlPayload(nomorSurat);
    const exportDir = `${baseCacheDir}export/`;
    await FileSystem.makeDirectoryAsync(exportDir, { intermediates: true });
    assertFileSession(sessionVersion);
    const localUri = `${exportDir}${filename}`;
    await FileSystem.writeAsStringAsync(localUri, mhtml, {
      encoding: FileSystem.EncodingType?.UTF8 ?? "utf8",
    });
    assertFileSession(sessionVersion, localUri);

    return {
      localUri,
      filename,
      mimeType: "application/msword",
      uti: "com.microsoft.word.doc",
    };
  };

  const handleExecuteExport = async (action: "save" | "share", format: "word" | "pdf") => {
    setExportActionModal(null);
    const sessionVersion = getSessionVersion();
    const formatLabel = format === "word" ? "Word (.doc)" : "PDF (.pdf)";
    const nomorSurat = getCurrentNomorSuratLabel();
    const ext = format === "word" ? "doc" : "pdf";
    const filename = buildSuratTugasFilename(
      nomorSurat,
      namaKegiatanText || "Surat_Tugas",
      ext
    );

    try {
      setExportingFormat(format);

      if (Platform.OS === "web") {
        if (format === "pdf") {
          const pdfBlob = await generateSuratTugasPdfBlobWeb(getSuratTugasHtmlContent());
          assertFileSession(sessionVersion);
          if (!pdfBlob) {
            throw new Error("Gagal menyiapkan berkas PDF di browser.");
          }
          await deliverWebBlobFile(pdfBlob, filename, "application/pdf", action, formatLabel);
          return;
        }
        if (typeof Blob === "undefined") {
          throw new Error("Browser tidak mendukung pembuatan dokumen Word.");
        }
        const mhtml = buildWordMhtmlPayload(nomorSurat);
        const wordBlob = new Blob([mhtml], { type: "application/msword;charset=utf-8" });
        await deliverWebBlobFile(wordBlob, filename, "application/msword", action, formatLabel);
        return;
      }

      const prepared = await prepareNativeExportFile(format, nomorSurat, filename, sessionVersion);

      if (action === "save" && Platform.OS === "android") {
        const saf = (FileSystem as any).StorageAccessFramework;
        if (saf?.requestDirectoryPermissionsAsync) {
          const perm = await saf.requestDirectoryPermissionsAsync();
          assertFileSession(sessionVersion, prepared.localUri);
          if (!perm?.granted) return;
          const base64Data = await FileSystem.readAsStringAsync(prepared.localUri, {
            encoding: FileSystem.EncodingType?.Base64 ?? "base64",
          });
          assertFileSession(sessionVersion, prepared.localUri);
          const safBaseName = prepared.filename.replace(/\.(doc|pdf)$/i, "");
          const destUri = await saf.createFileAsync(
            perm.directoryUri,
            safBaseName,
            prepared.mimeType
          );
          await saf.writeAsStringAsync(destUri, base64Data, {
            encoding: FileSystem.EncodingType?.Base64 ?? "base64",
          });
          showNotif(
            "Berhasil Disimpan!",
            `Surat Tugas ${formatLabel} berhasil disimpan ke perangkat.`,
            "success"
          );
          return;
        }
      }

      await shareFile({
        sessionVersion,
        localUri: prepared.localUri,
        filename: prepared.filename,
        dialogTitle:
          action === "save"
            ? `Simpan Surat Tugas ${formatLabel}`
            : `Bagikan Surat Tugas ${formatLabel}`,
        mimeType: prepared.mimeType,
        uti: prepared.uti,
      });

      if (action === "save") {
        showNotif(
          "Berhasil!",
          `Surat Tugas ${formatLabel} siap disimpan ke perangkat Anda.`,
          "success"
        );
      }
    } catch (err: any) {
      showNotif(
        action === "save" ? "Gagal Menyimpan Dokumen" : "Gagal Membagikan Dokumen",
        err?.message || `Terjadi kesalahan saat memproses ${formatLabel}.`,
        "error"
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const navigateBackToInbox = () => {
    setNotification((prev) => ({ ...prev, visible: false }));
    onSaved?.();
    if (navigation && typeof navigation.navigate === "function") {
      navigation.navigate("InboxSuratTugas");
    } else if (onNavigateToModule) {
      onNavigateToModule("inbox-surat-tugas");
    } else if (onBack) {
      onBack();
    }
  };

  const resolveNomorFields = (requirePatternFallback = false) => {
    if (nomorNumberingType === "naskah_auto") {
      return {
        fullNomorSurat: customNomorNaskah.trim() || "${nomor_naskah}",
        stCode: null as string | null,
      };
    }
    const cleanUrut = nomorUrut.trim();
    const stCode = `K.18/TU/${klasifikasi}/B`;
    const fullNomorSurat = cleanUrut
      ? `ST.${cleanUrut}/K.18/TU/${klasifikasi}/B/${currentMonth}/${currentYear}`
      : requirePatternFallback
      ? `ST.${nomorUrut}/K.18/TU/${klasifikasi}/B/${currentMonth}/${currentYear}`
      : undefined;
    return { fullNomorSurat, stCode };
  };

  const buildSavePayload = (targetStatus: "pending" | "draft") => {
    const builtDiktum = buildUntukText().replace(/;$/, "");
    const calculatedTempatTujuan =
      tempatSpesifik.trim() ||
      kotaTujuan.trim() ||
      (isDalamKawasanTask(jenisTugas) || jenisTugas.toLowerCase().includes("perjalanan dinas")
        ? kotaAsal.trim()
        : "");
    const { fullNomorSurat, stCode } = resolveNomorFields(false);

    const fullUntukArray = buildFullUntukArray();
    const fullMaksudTujuan = fullUntukArray.map((u) => u.text).filter(Boolean).join("\n");
    const cleanTembusanArray = tembusanItems
      .map((t) => (typeof t === "string" ? t : t.text || "").trim())
      .filter(Boolean);

    const targetEmployees =
      isSelfOnlyMode && selfLinkedEmployee ? [selfLinkedEmployee] : selectedEmployees;
    const realEmployees = targetEmployees.filter((e) => !isBuruhEmployee(e));
    const activeBuruhCount = isSelfOnlyMode ? 0 : hasBuruh ? jumlahBuruh : 0;

    const scheduleBlock = isBedaHariTemplate
      ? `[Jadwal Personel Berbeda Hari]\n${targetEmployees
          .map((e) => {
            const r = employeeDates[String(e.id)] || {
              mulai: effectiveMulai,
              selesai: effectiveSelesai,
            };
            const dep =
              employeeDepartures[String(e.id)] ||
              getEmployeeCity(e, kotaAsal || "Samarinda");
            return `- ${e.name}${showDepartureColumn ? ` (${dep})` : ""}: ${r.mulai || "-"} s.d. ${r.selesai || "-"}`;
          })
          .join("\n")}`
      : "";
    const baseKet = keterangan
      .replace(/\[Jadwal Personel Berbeda Hari\][\s\S]*$/m, "")
      .trim();
    const finalKeterangan = scheduleBlock
      ? [baseKet, scheduleBlock].filter(Boolean).join("\n\n")
      : baseKet || undefined;

    return {
      status: targetStatus,
      nomor_surat: fullNomorSurat,
      kode_surat: stCode,
      tanggal_surat: tanggalDokumen || undefined,
      maksud_tujuan: fullMaksudTujuan,
      nama_kegiatan: namaKegiatanText.trim() || builtDiktum,
      tempat_tujuan: calculatedTempatTujuan,
      kota_asal: kotaAsal.trim() || undefined,
      tempat_spesifik: tempatSpesifik.trim() || undefined,
      tanggal_mulai: effectiveMulai || undefined,
      tanggal_selesai: effectiveSelesai || undefined,
      sumber_dana: sumberDana,
      sumber_dana_other: sumberDana === "other" ? sumberDanaOther : undefined,
      menimbang: menimbangItems,
      dasar: dasarItems,
      untuk: fullUntukArray,
      sertakan_laporan: sertakanLaporan,
      tembusan: cleanTembusanArray.length > 0 ? cleanTembusanArray : null,
      penandatangan_nama: penandatanganName,
      penandatangan_nip: penandatanganNip,
      keterangan: finalKeterangan,
      nama_plh: namaPlh || undefined,
      jumlah_buruh: activeBuruhCount,
      task_type_id:
        !isPlhTemplate && !isBmnTemplate && inputModeKegiatan === "structured"
          ? activeBuilderTaskType?.id
          : undefined,
      template_type: templateType || selectedTemplate || undefined,
      template_id: selectedTemplateId ?? undefined,
      template_snapshot: {
        configuration: {
          template_type: templateType || selectedTemplate || undefined,
          input_mode_kegiatan: inputModeKegiatan,
          nomor_numbering_type: nomorNumberingType,
          custom_nomor_naskah:
            nomorNumberingType === "naskah_auto" ? customNomorNaskah : undefined,
          jumlah_buruh: activeBuruhCount,
          judul_lampiran_beda_hari: isBedaHariTemplate ? judulLampiranBedaHari : undefined,
          show_departure_column: isBedaHariTemplate ? showDepartureColumn : undefined,
          employee_dates: isBedaHariTemplate ? employeeDates : undefined,
          employee_departures: isBedaHariTemplate ? employeeDepartures : undefined,
          untuk: fullUntukArray,
        },
      },
      employees: realEmployees.map((e) => ({
        id: isNaN(Number(e.id)) ? e.id : Number(e.id),
        peran: undefined,
        ...(isBedaHariTemplate
          ? {
              tanggal_mulai: employeeDates[String(e.id)]?.mulai || effectiveMulai || undefined,
              tanggal_selesai:
                employeeDates[String(e.id)]?.selesai || effectiveSelesai || undefined,
            }
          : {}),
      })),
      employee_ids: realEmployees.map((e) => (isNaN(Number(e.id)) ? e.id : Number(e.id))),
    };
  };

  const handleSubmitSuratTugas = async () => {
    if (isSelfOnlyMode && !selfLinkedEmployee) {
      showNotif(
        "Pemetaan Pegawai Diperlukan",
        "Akun Anda belum terhubung dengan data pegawai yang valid sehingga tidak dapat mengajukan Surat Tugas atas nama sendiri.",
        "error"
      );
      return;
    }
    const effectiveCount = isSelfOnlyMode && selfLinkedEmployee ? 1 : selectedEmployees.length;
    if (effectiveCount === 0) {
      showNotif("Personil Diperlukan", "Silakan pilih minimal 1 pegawai personil.");
      return;
    }
    if (!effectiveMulai || !effectiveSelesai) {
      showNotif("Tanggal Diperlukan", "Silakan tentukan tanggal pelaksanaan kegiatan.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildSavePayload("pending");
      if (editId) {
        await apiClient.put(`/surat-tugas/${encodeURIComponent(editId)}`, payload);
        showNotif(
          "Surat Tugas Berhasil Diajukan!",
          `Surat Tugas telah diajukan. Menunggu persetujuan Kasubag.`,
          "success",
          navigateBackToInbox
        );
      } else {
        await apiClient.post("/surat-tugas", payload);
        showNotif(
          "Pengajuan Surat Tugas Berhasil!",
          `Pengajuan Surat Tugas untuk ${effectiveCount} pegawai berhasil dikirim dan menunggu persetujuan.`,
          "success",
          navigateBackToInbox
        );
      }
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message || err?.message || "Terjadi kesalahan saat menyimpan data pengajuan.";
      showNotif("Gagal Mengajukan Surat Tugas", errMsg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveDraftMobile = async () => {
    if (isSelfOnlyMode && !selfLinkedEmployee) {
      showNotif(
        "Pemetaan Pegawai Diperlukan",
        "Akun Anda belum terhubung dengan data pegawai yang valid.",
        "error"
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = buildSavePayload("draft");
      if (editId) {
        await apiClient.put(`/surat-tugas/${encodeURIComponent(editId)}`, payload);
      } else {
        await apiClient.post("/surat-tugas", payload);
      }
      showNotif("Draft Disimpan!", "Draft Surat Tugas berhasil disimpan.", "success", navigateBackToInbox);
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || "Gagal menyimpan draft Surat Tugas.";
      showNotif("Gagal Menyimpan Draft", errMsg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateNomorSuratMobile = async () => {
    if (!editId) return;
    try {
      setIsSubmitting(true);
      const { fullNomorSurat, stCode } = resolveNomorFields(true);
      await apiClient.put(`/surat-tugas/${encodeURIComponent(editId)}`, {
        nomor_surat: fullNomorSurat,
        kode_surat: stCode,
      });
      showNotif("Berhasil", "Nomor Surat berhasil diperbarui.", "success");
    } catch (err: any) {
      showNotif("Gagal", err?.response?.data?.message || "Gagal memperbarui Nomor Surat.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderAccordionCard = (
    sectionKey: BuilderSectionKey,
    stepLabel: string,
    title: string,
    summary: string,
    icon: keyof typeof Ionicons.glyphMap,
    children: React.ReactNode
  ) => {
    const isOpen = expandedSections[sectionKey];
    return (
      <View
        key={sectionKey}
        testID={`st-builder-card-${sectionKey}`}
        style={[
          styles.accordionCard,
          { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          shadowXs,
        ]}
      >
        <TouchableOpacity
          testID={`st-builder-accordion-${sectionKey}`}
          style={[
            styles.accordionHeader,
            isOpen && { borderBottomWidth: 1, borderBottomColor: colors.glassBorder },
          ]}
          onPress={() => toggleSection(sectionKey)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
        >
          <View
            style={[
              styles.accordionIconBox,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Ionicons name={icon} size={18} color={colors.accentFg} />
          </View>
          <View style={styles.accordionHeaderText}>
            <Text style={[styles.accordionStepLabel, { color: colors.accentFg }]}>{stepLabel}</Text>
            <Text style={[styles.accordionTitle, { color: colors.textDark }]} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <View
            style={[
              styles.accordionBadge,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
            ]}
          >
            <Text style={[styles.accordionBadgeText, { color: colors.textSecondary }]} numberOfLines={1}>
              {summary}
            </Text>
          </View>
          <Ionicons
            name={isOpen ? "chevron-up" : "chevron-down"}
            size={18}
            color={colors.textMuted}
            style={{ marginLeft: 4 }}
          />
        </TouchableOpacity>
        {isOpen ? (
          <KepegawaianTransitionView
            testID={`st-builder-body-${sectionKey}`}
            transitionKey={`${sectionKey}-open`}
            variant="tab"
            animateOnMount={hasToggledSection}
            style={styles.accordionBody}
          >
            {children}
          </KepegawaianTransitionView>
        ) : null}
      </View>
    );
  };

  const renderExportFormatSheet = () => {
    if (!exportActionModal) return null;
    const isSaveMode = exportActionModal === "save";
    return (
      <View style={styles.exportOverlayBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setExportActionModal(null)}
        />
        <View
          style={[
            styles.exportPickerModalCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          <View style={[styles.dropdownModalHeader, { borderBottomColor: colors.glassBorder }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.dropdownModalTitle, { color: colors.textDark }]}>
                {isSaveMode ? "Save Dokumen Surat Tugas" : "Share Dokumen Surat Tugas"}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                Pilih format berkas yang diinginkan
              </Text>
            </View>
            <TouchableOpacity
              testID="st-export-cancel-btn"
              onPress={() => setExportActionModal(null)}
              style={{ padding: 4 }}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 16, gap: 10 }}>
            <TouchableOpacity
              testID="st-export-word-btn"
              style={[
                styles.exportOptionBtn,
                { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder },
              ]}
              onPress={() => handleExecuteExport(exportActionModal, "word")}
              disabled={isExportingDoc}
              activeOpacity={0.8}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: "#eff6ff" }]}>
                <Ionicons name="document-text-outline" size={20} color="#2563eb" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.exportOptionTitle, { color: colors.textDark }]}>
                  {isSaveMode ? "Save Word (.doc)" : "Share Word (.doc)"}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  Dokumen Microsoft Word editable
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              testID="st-export-pdf-btn"
              style={[
                styles.exportOptionBtn,
                { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder },
              ]}
              onPress={() => handleExecuteExport(exportActionModal, "pdf")}
              disabled={isExportingDoc}
              activeOpacity={0.8}
            >
              <View style={[styles.exportOptionIcon, { backgroundColor: "#fef2f2" }]}>
                <Ionicons name="document-attach-outline" size={20} color="#dc2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.exportOptionTitle, { color: colors.textDark }]}>
                  {isSaveMode ? "Save PDF (.pdf)" : "Share PDF (.pdf)"}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  Berkas fisik PDF siap cetak & kirim
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  const fullUntukPreview = buildFullUntukArray();
  const biayaTextPreview = buildBiayaText();
  const selectedSumberDanaLabel =
    availableSumberDanaOptions.find((o) => o.id === sumberDana)?.label || sumberDana.toUpperCase();

  return (
    <KepegawaianShell
      title={isPublished ? "Lihat Surat Tugas" : editId ? "Edit Surat Tugas" : "Buat Surat Tugas"}
      onBackPress={handleGoBack}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, width: "100%", alignSelf: "center", paddingBottom: 40 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.builderStack}>
          {/* Top Banner + Expand/Collapse All */}
          <View
            style={[
              styles.stBuilderHeaderCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              shadowXs,
            ]}
          >
            <View
              style={[
                styles.builderIconBox,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
              ]}
            >
              <Ionicons name="document-text" size={22} color={colors.accentFg} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.builderTitleText, { color: colors.textDark }]} numberOfLines={1}>
                ST Builder Kepegawaian
              </Text>
              <Text style={[styles.builderSubtitleText, { color: colors.accentFg }]} numberOfLines={1}>
                {editId ? `EDIT SURAT TUGAS #${editId}` : "MODE PENERBITAN LANGSUNG"}
              </Text>
            </View>
            <TouchableOpacity
              testID="st-builder-toggle-all-btn"
              onPress={toggleAllSections}
              style={[
                styles.toggleAllChip,
                { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
              ]}
              activeOpacity={0.75}
            >
              <Text style={[styles.toggleAllChipText, { color: colors.accentFg }]}>
                {allSectionsExpanded ? "Ringkas Semua" : "Buka Semua"}
              </Text>
            </TouchableOpacity>
          </View>

          {isPublished && (
            <View
              style={[
                styles.readOnlyNotice,
                { backgroundColor: colors.infoBg, borderColor: colors.infoBorder },
              ]}
            >
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.infoFg} />
              <Text style={[styles.readOnlyNoticeText, { color: colors.infoFg }]}>
                Surat Tugas berstatus Read-Only. Admin hanya dapat memperbarui Nomor Surat.
              </Text>
            </View>
          )}

          {/* CARD 1: NOMOR, TEMPLATE, TANGGAL & SUMBER DANA */}
          {renderAccordionCard(
            "nomor",
            "BAGIAN 1",
            "Nomor, Template & Anggaran",
            `${
              nomorNumberingType === "naskah_auto"
                ? customNomorNaskah.trim() || "${nomor_naskah}"
                : nomorUrut
                ? `ST.${nomorUrut}`
                : "Belum bernomor"
            } • ${selectedSumberDanaLabel}`,
            "document-outline",
            <>
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.textMuted }]}>TEMPLATE ST</Text>
                <TouchableOpacity
                  testID="st-builder-template-btn"
                  style={[styles.dropdownTrigger, { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder }]}
                  onPress={() => !isPublished && setDropdownModalType("templateST")}
                  disabled={isPublished}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.dropdownTriggerText, { color: colors.textDark }]} numberOfLines={1}>
                    {selectedTemplateLabel}
                  </Text>
                  <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.textMuted }]}>NOMOR SURAT</Text>
                <View
                  style={[
                    styles.nomorSegmentWrap,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <TouchableOpacity
                    testID="st-nomor-mode-pattern"
                    onPress={() => setNomorNumberingType("st_pattern")}
                    style={[
                      styles.nomorSegmentBtn,
                      nomorNumberingType === "st_pattern" && {
                        backgroundColor: colors.cardBg,
                        borderColor: colors.accentSoftBorder,
                        borderWidth: 1,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.nomorSegmentText,
                        { color: nomorNumberingType === "st_pattern" ? colors.accentFg : colors.textMuted },
                      ]}
                      numberOfLines={1}
                    >
                      Pola ST (ST.01/...)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-nomor-mode-auto"
                    onPress={() => setNomorNumberingType("naskah_auto")}
                    style={[
                      styles.nomorSegmentBtn,
                      nomorNumberingType === "naskah_auto" && {
                        backgroundColor: colors.cardBg,
                        borderColor: colors.accentSoftBorder,
                        borderWidth: 1,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.nomorSegmentText,
                        { color: nomorNumberingType === "naskah_auto" ? colors.accentFg : colors.textMuted },
                      ]}
                      numberOfLines={1}
                    >
                      Otomatis (${"{nomor_naskah}"})
                    </Text>
                  </TouchableOpacity>
                </View>

                {nomorNumberingType === "st_pattern" ? (
                  <>
                    <View style={styles.nomorTwoColRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.subLabel, { color: colors.textMuted }]}>NO. URUT</Text>
                        <View
                          style={[
                            styles.nomorIntegratedBox,
                            { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder },
                          ]}
                        >
                          <View
                            style={[
                              styles.nomorIntegratedPrefix,
                              { backgroundColor: colors.surfaceMuted, borderRightColor: colors.glassBorder },
                            ]}
                          >
                            <Text style={[styles.nomorSuratPrefixText, { color: colors.textSecondary }]}>ST.</Text>
                          </View>
                          <TextInput
                            testID="st-nomor-urut-input"
                            style={[styles.nomorIntegratedInput, { color: colors.textDark }]}
                            value={nomorUrut}
                            onChangeText={setNomorUrut}
                            keyboardType="numeric"
                            placeholder="01"
                            placeholderTextColor={colors.textMuted}
                          />
                        </View>
                      </View>

                      <View style={{ flex: 1.35, minWidth: 0 }}>
                        <Text style={[styles.subLabel, { color: colors.textMuted }]}>KODE KLASIFIKASI</Text>
                        <TextInput
                          testID="st-nomor-klasifikasi-input"
                          style={[
                            styles.nomorKlasifikasiInput,
                            { color: colors.textDark, backgroundColor: colors.bgSurface, borderColor: colors.glassBorder },
                          ]}
                          value={klasifikasi}
                          onChangeText={setKlasifikasi}
                          placeholder="KSA.0X.0X"
                          placeholderTextColor={colors.textMuted}
                        />
                      </View>
                    </View>

                    <View
                      style={[
                        styles.nomorPreviewStrip,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      ]}
                    >
                      <Text style={[styles.nomorPreviewText, { color: colors.textSecondary }]}>
                        Nomor : ST.{nomorUrut || "01"}/K.18/TU/{klasifikasi || "KSA.0X.0X"}/B/{currentMonth}/
                        {currentYear}
                      </Text>
                    </View>
                  </>
                ) : (
                  <View style={{ gap: 8 }}>
                    <View
                      style={[
                        styles.nomorIntegratedBox,
                        { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder },
                      ]}
                    >
                      <View
                        style={[
                          styles.nomorIntegratedPrefix,
                          { backgroundColor: colors.surfaceMuted, borderRightColor: colors.glassBorder },
                        ]}
                      >
                        <Text style={[styles.nomorSuratPrefixText, { color: colors.textSecondary }]}>Nomor :</Text>
                      </View>
                      <TextInput
                        testID="st-nomor-naskah-input"
                        style={[styles.nomorIntegratedInput, { textAlign: "left", color: colors.textDark }]}
                        value={customNomorNaskah}
                        onChangeText={setCustomNomorNaskah}
                        placeholder="${nomor_naskah}"
                        placeholderTextColor={colors.textMuted}
                      />
                    </View>
                    <View style={styles.nomorAutoFooterRow}>
                      <Text style={[styles.nomorHelperText, { color: colors.textMuted }]}>
                        Format pada naskah: Nomor : {customNomorNaskah.trim() || "${nomor_naskah}"}
                      </Text>
                      <TouchableOpacity
                        testID="st-nomor-naskah-reset-btn"
                        style={[styles.quickChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                        onPress={() => setCustomNomorNaskah("${nomor_naskah}")}
                        activeOpacity={0.75}
                      >
                        <Text style={[styles.quickChipText, { color: colors.accentFg }]}>Reset ${"{nomor_naskah}"}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.textMuted }]}>PENGATURAN DOKUMEN</Text>
                <View style={styles.rowTwoInputs}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>KOTA</Text>
                    <TextInput
                      style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      value={kotaDokumen}
                      onChangeText={setKotaDokumen}
                      editable={!isPublished}
                      placeholder="Samarinda"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>TANGGAL</Text>
                    <TouchableOpacity
                      style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      onPress={() => !isPublished && setActiveDatePicker({ kind: "dokumen" })}
                      disabled={isPublished}
                    >
                      <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>{tanggalDokumen}</Text>
                      <Ionicons name="calendar-outline" size={16} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.textMuted }]}>SUMBER DANA</Text>
                <TouchableOpacity
                  style={[styles.dropdownTrigger, { backgroundColor: colors.bgSurface, borderColor: colors.glassBorder }]}
                  onPress={() => !isPublished && setDropdownModalType("sumberDana")}
                  disabled={isPublished}
                  activeOpacity={0.8}
                >
                  <Ionicons name="wallet-outline" size={18} color={colors.accentFg} style={{ marginRight: 8 }} />
                  <Text style={[styles.dropdownTriggerText, { color: colors.textDark }]}>{selectedSumberDanaLabel}</Text>
                  <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                </TouchableOpacity>
                {sumberDana === "other" && (
                  <TextInput
                    style={[styles.input, { marginTop: 8, color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                    value={sumberDanaOther}
                    onChangeText={setSumberDanaOther}
                    editable={!isPublished}
                    placeholder="Sebutkan pembebanan anggaran lainnya..."
                    placeholderTextColor={colors.textMuted}
                  />
                )}
              </View>
            </>
          )}

          {/* CARD 2: MENIMBANG */}
          {renderAccordionCard(
            "menimbang",
            "BAGIAN 2",
            "Menimbang (Pertimbangan)",
            `${menimbangItems.length} Poin`,
            "list-outline",
            <>
              {!isPublished && (
                <View style={styles.quickToolbarRow}>
                  <TouchableOpacity
                    testID="st-menimbang-autofill-btn"
                    style={[styles.quickChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                    onPress={handleAutoFillMenimbangFromKegiatan}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="sparkles-outline" size={13} color={colors.accentFg} />
                    <Text style={[styles.quickChipText, { color: colors.accentFg }]}>+ Isi dari Kegiatan</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-menimbang-chip-kegiatan"
                    style={[styles.quickChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => insertTokenIntoListItem(setMenimbangItems, activeMenimbangId, "{nama kegiatan}")}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.quickChipText, { color: colors.textSecondary }]}>+ {"{nama kegiatan}"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-menimbang-chip-tahun"
                    style={[styles.quickChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => insertTokenIntoListItem(setMenimbangItems, activeMenimbangId, "{tahun}")}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.quickChipText, { color: colors.textSecondary }]}>+ {"{tahun}"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-menimbang-add-btn"
                    style={[styles.addBtnSmall, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                    onPress={handleAddMenimbangItem}
                  >
                    <Ionicons name="add" size={14} color={colors.accentFg} />
                    <Text style={[styles.addBtnTextSmall, { color: colors.accentFg }]}>TAMBAH</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.pointCardStack}>
                {menimbangItems.map((item, idx) => (
                  <View
                    key={item.id}
                    style={[styles.pointCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <View style={styles.pointCardHeader}>
                      <View style={[styles.pointIndexPill, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
                        <Text style={[styles.pointIndexPillText, { color: colors.accentFg }]}>
                          Huruf {String.fromCharCode(97 + idx)}
                        </Text>
                      </View>
                      {!isPublished && (
                        <View style={styles.pointCardActions}>
                          <TouchableOpacity
                            style={[styles.pointActionMiniBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                            onPress={() => toggleItalicOnListItem(setMenimbangItems, item.id)}
                          >
                            <Text style={[styles.pointActionMiniText, { color: colors.accentFg, fontStyle: "italic" }]}>
                              *Miringkan*
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleDeleteMenimbangItem(item.id)} style={styles.deleteItemBtn}>
                            <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                    <TextInput
                      testID={`st-menimbang-input-${idx}`}
                      style={[
                        styles.pointCardInput,
                        { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.cardBg },
                      ]}
                      value={item.text}
                      editable={!isPublished}
                      onFocus={() => setActiveMenimbangId(item.id)}
                      onChangeText={(text) => handleUpdateMenimbangItem(item.id, text)}
                      placeholder="Ketik poin pertimbangan..."
                      placeholderTextColor={colors.textMuted}
                      multiline
                    />
                  </View>
                ))}
              </View>
            </>
          )}

          {/* CARD 3: DASAR HUKUM & DOKUMEN DASAR */}
          {renderAccordionCard(
            "dasar",
            "BAGIAN 3",
            "Dasar Hukum & Rujukan",
            `${dasarItems.length} Poin`,
            "book-outline",
            <>
              {hasAttachment && (
                <View
                  style={[
                    styles.baseDocBanner,
                    { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                    <Ionicons name="attach-outline" size={16} color={colors.accentFg} />
                    <Text style={[styles.baseDocBannerText, { color: colors.accentFg }]} numberOfLines={1}>
                      Dokumen dasar pengajuan terlampir
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID="st-builder-view-base-doc-btn"
                    style={[styles.baseDocBtn, { backgroundColor: colors.cardBg, borderColor: colors.accentSoftBorder }]}
                    onPress={handleViewBaseDoc}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="eye-outline" size={14} color={colors.accentFg} />
                    <Text style={[styles.baseDocBtnText, { color: colors.accentFg }]}>Lihat Dokumen Dasar</Text>
                  </TouchableOpacity>
                </View>
              )}

              {!isPublished && (
                <View style={styles.quickToolbarRow}>
                  <TouchableOpacity
                    testID="st-dasar-add-rujukan-btn"
                    style={[styles.quickChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                    onPress={handleAddSuratRujukanTemplate}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="mail-open-outline" size={13} color={colors.accentFg} />
                    <Text style={[styles.quickChipText, { color: colors.accentFg }]}>+ Format Surat/Nota Dinas</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-dasar-add-otk-btn"
                    style={[styles.quickChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={handleEnsurePermenhutDasar}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.quickChipText, { color: colors.textSecondary }]}>+ Permenhut OTK</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-dasar-sync-dana-btn"
                    style={[styles.quickChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => updateDasarFromFunding(sumberDana, tanggalDokumen)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.quickChipText, { color: colors.textSecondary }]}>+ Sinkron Dasar Dana</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-dasar-chip-tahun"
                    style={[styles.quickChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={() => insertTokenIntoListItem(setDasarItems, activeDasarId, "{tahun}")}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.quickChipText, { color: colors.textSecondary }]}>+ {"{tahun}"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="st-dasar-add-btn"
                    style={[styles.addBtnSmall, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                    onPress={handleAddDasarItem}
                  >
                    <Ionicons name="add" size={14} color={colors.accentFg} />
                    <Text style={[styles.addBtnTextSmall, { color: colors.accentFg }]}>TAMBAH</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.pointCardStack}>
                {dasarItems.map((item, idx) => (
                  <View
                    key={item.id}
                    style={[styles.pointCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <View style={styles.pointCardHeader}>
                      <View style={[styles.pointIndexPill, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
                        <Text style={[styles.pointIndexPillText, { color: colors.accentFg }]}>Dasar {idx + 1}</Text>
                      </View>
                      {!isPublished && (
                        <View style={styles.pointCardActions}>
                          <TouchableOpacity
                            style={[styles.pointActionMiniBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                            onPress={() => toggleItalicOnListItem(setDasarItems, item.id)}
                          >
                            <Text style={[styles.pointActionMiniText, { color: colors.accentFg, fontStyle: "italic" }]}>
                              *Miringkan*
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleDeleteDasarItem(item.id)} style={styles.deleteItemBtn}>
                            <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                    <TextInput
                      testID={`st-dasar-input-${idx}`}
                      style={[
                        styles.pointCardInput,
                        { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.cardBg },
                      ]}
                      value={item.text}
                      editable={!isPublished}
                      onFocus={() => setActiveDasarId(item.id)}
                      onChangeText={(text) => handleUpdateDasarItem(item.id, text)}
                      placeholder="Ketik dasar hukum / surat rujukan..."
                      placeholderTextColor={colors.textMuted}
                      multiline
                    />
                  </View>
                ))}
              </View>
            </>
          )}

          {/* CARD 4: KEPADA (PERSONIL) & DETAIL KEGIATAN */}
          {renderAccordionCard(
            "kegiatan",
            "BAGIAN 4",
            "Personil & Detail Kegiatan",
            `${selectedEmployees.length} Personil • ${kotaTujuan || "Lokasi belum diisi"}`,
            "people-outline",
            <>
              <View style={styles.inputGroup}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.label, { color: colors.textMuted }]}>KEPADA (PERSONIL)</Text>
                  {selectedEmployees.length > 0 && (
                    <View style={[styles.countBadge, { backgroundColor: colors.accentSolid }]}>
                      <Text style={styles.countBadgeText}>{selectedEmployees.length}</Text>
                    </View>
                  )}
                </View>

                {isSelfOnlyMode ? (
                  !selfLinkedEmployee ? (
                    <View
                      testID="st-unmapped-employee-error"
                      style={[
                        styles.selfNoticeBox,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                    >
                      <Ionicons name="alert-circle-outline" size={16} color={colors.dangerFg} />
                      <Text style={[styles.selfNoticeText, { color: colors.dangerFg }]}>
                        Akun Anda belum terhubung dengan data pegawai yang valid sehingga tidak dapat
                        mengajukan Surat Tugas atas nama sendiri.
                      </Text>
                    </View>
                  ) : (
                    <View
                      testID="st-self-identity-banner"
                      style={[
                        styles.selfNoticeBox,
                        { backgroundColor: colors.activeSurface, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Ionicons name="lock-closed-outline" size={15} color={colors.accentFg} />
                      <Text style={[styles.selfNoticeText, { color: colors.textSecondary }]}>
                        Personil otomatis menggunakan identitas akun Anda. Pengajuan akan dikirim
                        untuk persetujuan.
                      </Text>
                    </View>
                  )
                ) : null}

                {!isPublished && !isSelfOnlyMode && (
                  <View style={[styles.searchBox, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}>
                    <Ionicons name="search-outline" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
                    <TextInput
                      testID="st-employee-search-input"
                      style={[styles.searchInput, { color: colors.textDark }]}
                      placeholder="Cari nama atau NIP pegawai..."
                      placeholderTextColor={colors.textMuted}
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                    />
                  </View>
                )}

                {!isSelfOnlyMode && employeeLoadError ? (
                  <Text style={{ color: colors.dangerFg, fontSize: 12, marginTop: 6 }}>{employeeLoadError}</Text>
                ) : null}

                {!isPublished && !isSelfOnlyMode && searchQuery.trim().length > 0 && (
                  <ScrollView
                    style={[styles.dropdownResults, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                    nestedScrollEnabled
                  >
                    {searchResults.length === 0 ? (
                      <View style={{ padding: 12 }}>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Pegawai tidak ditemukan.</Text>
                      </View>
                    ) : (
                      searchResults.map((emp) => (
                        <TouchableOpacity
                          key={emp.id}
                          style={[styles.searchResultRow, { borderBottomColor: colors.glassBorder }]}
                          onPress={() => toggleEmployee(emp)}
                        >
                          <Ionicons name="add-circle-outline" size={18} color={colors.accentFg} style={{ marginRight: 8 }} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.resultName, { color: colors.textDark }]}>{emp.name}</Text>
                            <Text style={[styles.resultNip, { color: colors.textMuted }]}>NIP. {emp.nip}</Text>
                          </View>
                        </TouchableOpacity>
                      ))
                    )}
                  </ScrollView>
                )}

                <View style={{ gap: 8, marginTop: 8 }}>
                  {selectedEmployees.map((emp, idx) => {
                    const empIdStr = String(emp.id);
                    const isBuruh = isBuruhEmployee(emp);
                    const empRange = employeeDates[empIdStr] || {
                      mulai: tanggalMulai,
                      selesai: tanggalSelesai,
                    };
                    const empDeparture =
                      employeeDepartures[empIdStr] ??
                      getEmployeeCity(emp, kotaAsal || "Samarinda");
                    return (
                      <View
                        key={emp.id}
                        style={[
                          styles.personilChipCard,
                          {
                            backgroundColor: colors.surfaceMuted,
                            borderColor: colors.glassBorder,
                            flexDirection: "column",
                            alignItems: "stretch",
                            gap: isBedaHariTemplate ? 8 : 0,
                          },
                        ]}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                          <View style={[styles.personilBadgeNum, { backgroundColor: colors.accentSolid }]}>
                            <Text style={styles.personilNumText}>{idx + 1}</Text>
                          </View>
                          <Text style={[styles.personilNameText, { color: colors.textDark, flex: 1 }]}>
                            {isBuruh ? "PM (Buruh Lapangan)" : emp.name}
                          </Text>
                          {!isPublished && !isSelfOnlyMode && (
                            <TouchableOpacity
                              testID={`st-emp-remove-${empIdStr}`}
                              onPress={() => toggleEmployee(emp)}
                              style={{ marginLeft: "auto" }}
                            >
                              <Ionicons name="close" size={18} color={colors.textMuted} />
                            </TouchableOpacity>
                          )}
                        </View>

                        {isBedaHariTemplate && (
                          <View style={[styles.empBedaHariRow, { borderTopColor: colors.glassBorder }]}>
                            <View style={styles.rowTwoInputs}>
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.subLabel, { color: colors.textMuted }]}>TGL MULAI</Text>
                                <TouchableOpacity
                                  testID={`st-emp-date-mulai-${empIdStr}`}
                                  style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                  onPress={() =>
                                    !isPublished &&
                                    setActiveDatePicker({ kind: "emp_mulai", empId: empIdStr })
                                  }
                                  disabled={isPublished}
                                >
                                  <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>
                                    {empRange.mulai || tanggalMulai}
                                  </Text>
                                  <Ionicons name="calendar-outline" size={14} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                                </TouchableOpacity>
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.subLabel, { color: colors.textMuted }]}>TGL SELESAI</Text>
                                <TouchableOpacity
                                  testID={`st-emp-date-selesai-${empIdStr}`}
                                  style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                  onPress={() =>
                                    !isPublished &&
                                    setActiveDatePicker({ kind: "emp_selesai", empId: empIdStr })
                                  }
                                  disabled={isPublished}
                                >
                                  <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>
                                    {empRange.selesai || tanggalSelesai}
                                  </Text>
                                  <Ionicons name="calendar-outline" size={14} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                                </TouchableOpacity>
                              </View>
                            </View>
                            {showDepartureColumn && (
                              <View style={{ marginTop: 6 }}>
                                <Text style={[styles.subLabel, { color: colors.textMuted }]}>TEMPAT KEBERANGKATAN</Text>
                                <TextInput
                                  testID={`st-emp-departure-${empIdStr}`}
                                  style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                  value={empDeparture}
                                  onChangeText={(val) =>
                                    setEmployeeDepartures((prev) => ({ ...prev, [empIdStr]: val }))
                                  }
                                  editable={!isPublished}
                                  placeholder="Kota / lokasi keberangkatan"
                                />
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>

                {/* Buruh / Tenaga Lapangan (PM) */}
                {!isSelfOnlyMode && (
                  <View
                    testID="st-builder-buruh-card"
                    style={[
                      styles.webFeatureCard,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                    ]}
                  >
                    <View style={styles.webFeatureHeaderRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[styles.webFeatureTitle, { color: colors.textDark }]}>
                          Buruh / Tenaga Lapangan (PM)
                        </Text>
                        <Text style={[styles.webFeatureSub, { color: colors.textMuted }]}>
                          Tambahkan baris personil PM pada Surat Tugas.
                        </Text>
                      </View>
                      <Switch
                        testID="st-builder-buruh-switch"
                        value={hasBuruh}
                        onValueChange={handleToggleBuruh}
                        disabled={isPublished}
                        trackColor={{ false: colors.glassBorder, true: colors.accentSolid }}
                        thumbColor="#ffffff"
                      />
                    </View>

                    {hasBuruh && (
                      <View style={styles.buruhStepperRow}>
                        <Text style={[styles.subLabel, { color: colors.textMuted, marginBottom: 0 }]}>
                          JUMLAH PM
                        </Text>
                        <View style={styles.buruhControls}>
                          <TouchableOpacity
                            testID="st-builder-buruh-minus"
                            onPress={() => !isPublished && handleBuruhCountChange(jumlahBuruh - 1)}
                            disabled={isPublished || jumlahBuruh <= 0}
                            style={[styles.stepperBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                          >
                            <Ionicons name="remove" size={16} color={colors.textDark} />
                          </TouchableOpacity>
                          <TextInput
                            testID="st-builder-buruh-input"
                            style={[styles.stepperInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                            value={String(jumlahBuruh)}
                            onChangeText={(txt) => {
                              const num = parseInt(txt.replace(/[^0-9]/g, ""), 10);
                              handleBuruhCountChange(isNaN(num) ? 0 : num);
                            }}
                            keyboardType="number-pad"
                            editable={!isPublished}
                          />
                          <TouchableOpacity
                            testID="st-builder-buruh-plus"
                            onPress={() => !isPublished && handleBuruhCountChange(jumlahBuruh + 1)}
                            disabled={isPublished}
                            style={[styles.stepperBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                          >
                            <Ionicons name="add" size={16} color={colors.textDark} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                )}

                {/* Konfigurasi Lampiran Beda Hari */}
                {isBedaHariTemplate && (
                  <View
                    style={[
                      styles.webFeatureCard,
                      { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                    ]}
                  >
                    <Text style={[styles.webFeatureTitle, { color: colors.accentFg, marginBottom: 8 }]}>
                      Konfigurasi Lampiran Beda Hari (Halaman 2)
                    </Text>
                    <View style={styles.inputGroup}>
                      <Text style={[styles.subLabel, { color: colors.textMuted }]}>JUDUL TABEL LAMPIRAN</Text>
                      <TextInput
                        testID="st-beda-hari-judul-input"
                        style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={judulLampiranBedaHari}
                        onChangeText={setJudulLampiranBedaHari}
                        editable={!isPublished}
                        placeholder="DAFTAR PEGAWAI MENGIKUTI PATROLI"
                      />
                    </View>
                    <View style={styles.webFeatureHeaderRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={[styles.webFeatureTitle, { color: colors.textDark, fontSize: 12.5 }]}>
                          Sertakan Kolom Tempat Keberangkatan?
                        </Text>
                      </View>
                      <Switch
                        testID="st-beda-hari-departure-switch"
                        value={showDepartureColumn}
                        onValueChange={setShowDepartureColumn}
                        disabled={isPublished}
                        trackColor={{ false: colors.glassBorder, true: colors.accentSolid }}
                        thumbColor="#ffffff"
                      />
                    </View>
                  </View>
                )}
              </View>

              <Text style={[styles.sectionTitleHeader, { color: colors.textDark }]}>DETAIL KEGIATAN</Text>

              {!isPlhTemplate && !isBmnTemplate && (
                <View style={styles.inputGroup}>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>MODE INPUT BUTIR 1</Text>
                  <View style={[styles.modeSegmentWrap, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
                    <TouchableOpacity
                      testID="st-kegiatan-mode-structured"
                      onPress={() => !isPublished && setInputModeKegiatan("structured")}
                      disabled={isPublished}
                      style={[
                        styles.modeSegmentBtn,
                        inputModeKegiatan === "structured" && { backgroundColor: colors.accentSolid },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modeSegmentText,
                          { color: inputModeKegiatan === "structured" ? "#ffffff" : colors.textDark },
                        ]}
                        numberOfLines={1}
                      >
                        Terstruktur (Jenis Tugas)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID="st-kegiatan-mode-manual"
                      onPress={() => !isPublished && setInputModeKegiatan("manual")}
                      disabled={isPublished}
                      style={[
                        styles.modeSegmentBtn,
                        inputModeKegiatan === "manual" && { backgroundColor: colors.accentSolid },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modeSegmentText,
                          { color: inputModeKegiatan === "manual" ? "#ffffff" : colors.textDark },
                        ]}
                        numberOfLines={1}
                      >
                        Tulis Manual
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {isPlhTemplate ? (
                <View
                  style={[
                    styles.webFeatureCard,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, marginBottom: 12 },
                  ]}
                >
                  <Text style={[styles.webFeatureTitle, { color: colors.accentFg, marginBottom: 8 }]}>
                    Konfigurasi Pelaksana Harian (PLH)
                  </Text>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>JABATAN PEJABAT DIGANTIKAN</Text>
                    <TouchableOpacity
                      testID="st-plh-role-btn"
                      style={[styles.dropdownTrigger, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      onPress={() => !isPublished && setDropdownModalType("plhRole")}
                      disabled={isPublished}
                    >
                      <Text style={[styles.dropdownTriggerText, { color: colors.textDark }]} numberOfLines={1}>
                        {getPlhTargetOption(plhTargetRole).label}
                      </Text>
                      <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>KEGIATAN PEJABAT</Text>
                    <TextInput
                      testID="st-plh-kegiatan-input"
                      style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      value={plhKegiatanKasi}
                      onChangeText={handlePlhKegiatanChange}
                      editable={!isPublished}
                      placeholder="Rapat Koordinasi Teknis / Cuti"
                    />
                  </View>
                  <View style={styles.rowTwoInputs}>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.subLabel, { color: colors.textMuted }]}>NOMOR ST INDUK</Text>
                      <TextInput
                        testID="st-plh-nomor-induk-input"
                        style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={parentStInfo.nomor}
                        onChangeText={(val) => handleParentStInfoChange({ nomor: val })}
                        editable={!isPublished}
                        placeholder="ST.001/K.18/..."
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.subLabel, { color: colors.textMuted }]}>TANGGAL ST INDUK</Text>
                      <TextInput
                        testID="st-plh-tgl-induk-input"
                        style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={parentStInfo.tanggal}
                        onChangeText={(val) => handleParentStInfoChange({ tanggal: val })}
                        editable={!isPublished}
                        placeholder="10 November 2026"
                      />
                    </View>
                  </View>
                  <View style={styles.rowTwoInputs}>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.subLabel, { color: colors.textMuted }]}>PADA</Text>
                      <TextInput
                        style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={parentStInfo.pada}
                        onChangeText={(val) => handleParentStInfoChange({ pada: val })}
                        editable={!isPublished}
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.subLabel, { color: colors.textMuted }]}>DI</Text>
                      <TextInput
                        style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={parentStInfo.di}
                        onChangeText={(val) => handleParentStInfoChange({ di: val })}
                        editable={!isPublished}
                      />
                    </View>
                  </View>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>URAIAN BUTIR 1 (PLH) *</Text>
                    <TextInput
                      testID="st-builder-dalam-rangka-input"
                      style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      value={namaKegiatanText}
                      onChangeText={setNamaKegiatanText}
                      editable={!isPublished}
                      multiline
                      numberOfLines={3}
                    />
                  </View>
                </View>
              ) : inputModeKegiatan === "manual" || isBmnTemplate ? (
                <View style={styles.inputGroup}>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                    {isBmnTemplate ? "URAIAN PENUGASAN (BMN) *" : "URAIAN KEGIATAN (MANUAL) *"}
                  </Text>
                  <TextInput
                    testID="st-builder-dalam-rangka-input"
                    style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                    value={namaKegiatanText}
                    onChangeText={setNamaKegiatanText}
                    editable={!isPublished}
                    placeholder="Tulis kalimat lengkap penugasan butir 1 (tanpa perlu menulis durasi hari)"
                    multiline
                    numberOfLines={3}
                  />
                </View>
              ) : (
                <>
                  <View style={styles.inputGroup}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>JENIS TUGAS</Text>
                    <TouchableOpacity
                      testID="st-builder-jenis-tugas-btn"
                      style={[styles.dropdownTrigger, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      onPress={() => !isPublished && setDropdownModalType("jenisTugas")}
                      disabled={isPublished}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.dropdownTriggerText, { color: colors.textDark }]} numberOfLines={1}>
                        {normalizeTaskTypeName(activeBuilderTaskType?.nama || jenisTugas)}
                      </Text>
                      <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  {(() => {
                    const curNama = activeBuilderTaskType?.nama || jenisTugas;
                    const isJenisKegiatanMode = isJenisKegiatanTask(
                      curNama,
                      activeBuilderTaskType?.contoh_format
                    );
                    const isDalamKawasanMode =
                      !isJenisKegiatanMode &&
                      (activeBuilderTaskType?.mode_lokasi === "dalam_kawasan" ||
                        isDalamKawasanTask(curNama));
                    const isLuarWilayahMode =
                      !isJenisKegiatanMode &&
                      !isDalamKawasanMode &&
                      (activeBuilderTaskType?.mode_lokasi === "luar_wilayah" ||
                        curNama.toLowerCase().includes("perjalanan dinas") ||
                        curNama.toLowerCase().includes("luar wilayah"));

                    if (isJenisKegiatanMode) {
                      return (
                        <>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>UNTUK KEGIATAN *</Text>
                            <TextInput
                              testID="st-untuk-kegiatan-input"
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={untukKegiatanText}
                              onChangeText={setUntukKegiatanText}
                              editable={!isPublished}
                              placeholder="Pengawasan Pekerjaan Konstruksi"
                            />
                          </View>
                          <View style={styles.rowTwoInputs}>
                            <View style={[styles.inputGroup, { flex: 1 }]}>
                              <Text style={[styles.subLabel, { color: colors.textMuted }]}>DARI ( KOTA ASAL ) *</Text>
                              <TextInput
                                style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                value={kotaAsal}
                                onChangeText={setKotaAsal}
                                editable={!isPublished}
                                placeholder="Samarinda"
                              />
                            </View>
                            <View style={[styles.inputGroup, { flex: 1 }]}>
                              <Text style={[styles.subLabel, { color: colors.textMuted }]}>KE ( KOTA TUJUAN ) *</Text>
                              <TextInput
                                style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                value={kotaTujuan}
                                onChangeText={setKotaTujuan}
                                editable={!isPublished}
                                placeholder="Balikpapan"
                              />
                            </View>
                          </View>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                              DALAM RANGKA (PAKET / OBJEK) *
                            </Text>
                            <TextInput
                              testID="st-builder-dalam-rangka-input"
                              style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={namaKegiatanText}
                              onChangeText={setNamaKegiatanText}
                              editable={!isPublished}
                              placeholder="Paket Pekerjaan Rehabilitasi Kantor"
                              multiline
                              numberOfLines={2}
                            />
                          </View>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                              DI ( TEMPAT SPESIFIK / OPSIONAL )
                            </Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={tempatSpesifik}
                              onChangeText={setTempatSpesifik}
                              editable={!isPublished}
                              placeholder="Kantor SKW III Balikpapan"
                            />
                          </View>
                        </>
                      );
                    }

                    if (isDalamKawasanMode) {
                      return (
                        <>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>DI ( WILAYAH / KOTA ) *</Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={kotaTujuan}
                              onChangeText={setKotaTujuan}
                              editable={!isPublished}
                              placeholder="Kawasan CA Padang Luway / Kutai Barat"
                            />
                          </View>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>DALAM RANGKA *</Text>
                            <TextInput
                              testID="st-builder-dalam-rangka-input"
                              style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={namaKegiatanText}
                              onChangeText={setNamaKegiatanText}
                              editable={!isPublished}
                              placeholder="Patroli Pengamanan Kawasan Konservasi"
                              multiline
                              numberOfLines={2}
                            />
                          </View>
                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                              DI ( TEMPAT / KAWASAN SPESIFIK )
                            </Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={tempatSpesifik}
                              onChangeText={setTempatSpesifik}
                              editable={!isPublished}
                              placeholder="Resor Muara Kaman"
                            />
                          </View>
                        </>
                      );
                    }

                    if (isLuarWilayahMode) {
                      return (
                        <>
                          <View style={styles.rowTwoInputs}>
                            <View style={[styles.inputGroup, { flex: 1 }]}>
                              <Text style={[styles.subLabel, { color: colors.textMuted }]}>DARI ( KOTA ASAL ) *</Text>
                              <TextInput
                                style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                value={kotaAsal}
                                onChangeText={setKotaAsal}
                                editable={!isPublished}
                                placeholder="Samarinda"
                              />
                            </View>
                            <View style={[styles.inputGroup, { flex: 1 }]}>
                              <Text style={[styles.subLabel, { color: colors.textMuted }]}>KE ( KOTA TUJUAN ) *</Text>
                              <TextInput
                                style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                                value={kotaTujuan}
                                onChangeText={setKotaTujuan}
                                editable={!isPublished}
                                placeholder="Balikpapan"
                              />
                            </View>
                          </View>

                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>DALAM RANGKA *</Text>
                            <TextInput
                              testID="st-builder-dalam-rangka-input"
                              style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={namaKegiatanText}
                              onChangeText={setNamaKegiatanText}
                              editable={!isPublished}
                              placeholder="Kegiatan Inventarisasi BMN"
                              multiline
                              numberOfLines={2}
                            />
                          </View>

                          <View style={styles.inputGroup}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                              DI ( TEMPAT SPESIFIK / OPSIONAL )
                            </Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={tempatSpesifik}
                              onChangeText={setTempatSpesifik}
                              editable={!isPublished}
                              placeholder="Balikpapan"
                            />
                          </View>
                        </>
                      );
                    }

                    return (
                      <>
                        <View style={styles.inputGroup}>
                          <Text style={[styles.subLabel, { color: colors.textMuted }]}>
                            {isSingleDayActivityPrefix(curNama)
                              ? "MELAKSANAKAN KEGIATAN (1 HARI) *"
                              : "MENUGASKAN STAF *"}
                          </Text>
                          <TextInput
                            testID="st-builder-dalam-rangka-input"
                            style={[styles.multilineInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                            value={namaKegiatanText}
                            onChangeText={setNamaKegiatanText}
                            editable={!isPublished}
                            placeholder={
                              isSingleDayActivityPrefix(curNama)
                                ? "opname fisik (stok opname) barang persediaan"
                                : "verifikasi berkas administrasi persediaan"
                            }
                            multiline
                            numberOfLines={2}
                          />
                        </View>

                        <View style={styles.rowTwoInputs}>
                          <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>PADA ( TEMPAT / UNIT )</Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={tempatSpesifik}
                              onChangeText={setTempatSpesifik}
                              editable={!isPublished}
                              placeholder="Paser"
                            />
                          </View>
                          <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={[styles.subLabel, { color: colors.textMuted }]}>DI ( KOTA / KABUPATEN ) *</Text>
                            <TextInput
                              style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                              value={kotaTujuan}
                              onChangeText={setKotaTujuan}
                              editable={!isPublished}
                              placeholder="Balikpapan"
                            />
                          </View>
                        </View>
                      </>
                    );
                  })()}
                </>
              )}

              {isBedaHariTemplate ? (
                <View
                  style={[
                    styles.webFeatureCard,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>RENTANG WAKTU EFEKTIF (DARI JADWAL PERSONIL)</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: colors.textDark }}>
                    {formatDateIndoFull(effectiveMulai)} s.d. {formatDateIndoFull(effectiveSelesai)}
                  </Text>
                </View>
              ) : isSingleDayActivityPrefix(activeBuilderTaskType?.kode || jenisTugas) ||
                activeBuilderTaskType?.aturan_durasi === "wajib_1_hari" ? (
                <View style={styles.inputGroup}>
                  <Text style={[styles.subLabel, { color: colors.textMuted }]}>TANGGAL KEGIATAN (1 HARI) *</Text>
                  <TouchableOpacity
                    style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                    onPress={() => !isPublished && setActiveDatePicker({ kind: "single" })}
                    disabled={isPublished}
                  >
                    <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>{tanggalMulai}</Text>
                    <Ionicons name="calendar-outline" size={16} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.rowTwoInputs}>
                  <View style={[styles.inputGroup, { flex: 1 }]}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>TANGGAL MULAI</Text>
                    <TouchableOpacity
                      style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      onPress={() => !isPublished && setActiveDatePicker({ kind: "mulai" })}
                      disabled={isPublished}
                    >
                      <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>{tanggalMulai}</Text>
                      <Ionicons name="calendar-outline" size={16} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                    </TouchableOpacity>
                  </View>

                  <View style={[styles.inputGroup, { flex: 1 }]}>
                    <Text style={[styles.subLabel, { color: colors.textMuted }]}>TANGGAL SELESAI</Text>
                    <TouchableOpacity
                      style={[styles.input, styles.datePickerBtn, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                      onPress={() => !isPublished && setActiveDatePicker({ kind: "selesai" })}
                      disabled={isPublished}
                    >
                      <Text style={[styles.datePickerBtnText, { color: colors.textDark }]}>{tanggalSelesai}</Text>
                      <Ionicons name="calendar-outline" size={16} color={colors.accentFg} style={{ marginLeft: "auto" }} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </>
          )}

          {/* CARD 5: UNTUK (4 BLOK TERSTRUKTUR SELARAS WEB) */}
          {renderAccordionCard(
            "untuk",
            "BAGIAN 5",
            "Untuk (Diktum Penugasan & Biaya)",
            `${fullUntukPreview.length} Butir`,
            "checkmark-done-outline",
            <>
              {/* Blok 1: Pratinjau Langsung Butir 1 */}
              <View
                testID="st-untuk-butir1-preview"
                style={[styles.previewHighlightBox, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
              >
                <Text style={[styles.previewBoxLabel, { color: colors.accentFg }]}>
                  1. BUTIR UTAMA (OTOMATIS DARI DETAIL KEGIATAN)
                </Text>
                <Text style={[styles.previewBoxBody, { color: colors.textDark }]}>1. {buildUntukText()}</Text>
              </View>

              {/* Blok 2: Butir Tambahan Manual */}
              <View style={styles.inputGroup}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.label, { color: colors.textMuted, marginBottom: 0 }]}>
                    BUTIR TAMBAHAN MANUAL (OPSIONAL)
                  </Text>
                  {!isPublished && (
                    <TouchableOpacity
                      testID="st-untuk-add-btn"
                      style={[styles.addBtnSmall, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                      onPress={handleAddUntukItem}
                    >
                      <Ionicons name="add" size={14} color={colors.accentFg} />
                      <Text style={[styles.addBtnTextSmall, { color: colors.accentFg }]}>TAMBAH</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {untukItems.length === 0 ? (
                  <Text style={[styles.emptyTembusanText, { color: colors.textMuted }]}>
                    Belum ada butir tambahan manual (di atas biaya).
                  </Text>
                ) : (
                  <View style={styles.pointCardStack}>
                    {untukItems.map((item, idx) => (
                      <View
                        key={item.id}
                        style={[styles.pointCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      >
                        <View style={styles.pointCardHeader}>
                          <View style={[styles.pointIndexPill, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
                            <Text style={[styles.pointIndexPillText, { color: colors.accentFg }]}>
                              Butir {idx + 2}
                            </Text>
                          </View>
                          {!isPublished && (
                            <TouchableOpacity onPress={() => handleDeleteUntukItem(item.id)} style={styles.deleteItemBtn}>
                              <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                            </TouchableOpacity>
                          )}
                        </View>
                        <TextInput
                          style={[styles.pointCardInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.cardBg }]}
                          value={item.text}
                          editable={!isPublished}
                          onChangeText={(text) => handleUpdateUntukItem(item.id, text)}
                          placeholder="Ketik butir tambahan..."
                          placeholderTextColor={colors.textMuted}
                          multiline
                        />
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {/* Blok 3: Pratinjau Otomatis Butir Biaya */}
              <View
                testID="st-untuk-biaya-preview"
                style={[styles.previewHighlightBox, { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}
              >
                <Text style={[styles.previewBoxLabel, { color: colors.warningFg }]}>
                  PEMBEBANAN BIAYA (OTOMATIS DARI SUMBER DANA: {selectedSumberDanaLabel})
                </Text>
                <Text style={[styles.previewBoxBody, { color: colors.textDark }]}>
                  {biayaTextPreview
                    ? `${2 + untukItems.filter((i) => i.text.trim()).length}. ${biayaTextPreview}`
                    : "Tanpa butir biaya (ubah Sumber Dana di Bagian 1 bila diperlukan)."}
                </Text>
              </View>

              {/* Blok 4: Switch Laporan Tertulis 7 Hari Kerja (Selalu Paling Akhir) */}
              <View
                style={[
                  styles.laporanToggleCard,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={[styles.laporanToggleTitle, { color: colors.textDark }]}>
                    Sertakan Kewajiban Membuat Laporan Tertulis
                  </Text>
                  <Text style={[styles.laporanToggleSub, { color: colors.textMuted }]}>
                    {DEFAULT_LAPORAN_TEXT}
                  </Text>
                </View>
                <Switch
                  testID="st-untuk-laporan-switch"
                  value={sertakanLaporan}
                  onValueChange={setSertakanLaporan}
                  disabled={isPublished}
                  trackColor={{ false: colors.glassBorder, true: colors.accentSolid }}
                />
              </View>
            </>
          )}

          {/* CARD 6: TEMBUSAN & PENANDATANGAN */}
          {renderAccordionCard(
            "tembusan_ttd",
            "BAGIAN 6",
            "Tembusan & Penandatangan",
            `${tembusanItems.length} Tembusan • ${penandatanganName.split(",")[0]}`,
            "create-outline",
            <>
              <View style={styles.inputGroup}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.label, { color: colors.textMuted, marginBottom: 0 }]}>TEMBUSAN</Text>
                  {!isPublished && (
                    <TouchableOpacity
                      style={[styles.addBtnSmall, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                      onPress={handleAddTembusanItem}
                    >
                      <Ionicons name="add" size={14} color={colors.accentFg} />
                      <Text style={[styles.addBtnTextSmall, { color: colors.accentFg }]}>TAMBAH</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {!isPublished && (
                  <View style={[styles.quickToolbarRow, { marginTop: 8 }]}>
                    {TEMBUSAN_PRESETS.map((preset, idx) => {
                      const active = tembusanItems.some(
                        (i) => i.text.trim().toLowerCase() === preset.value.toLowerCase()
                      );
                      return (
                        <TouchableOpacity
                          key={preset.value}
                          testID={`st-tembusan-preset-${idx}`}
                          style={[
                            styles.quickChip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.surfaceMuted,
                              borderColor: active ? colors.accentSoftBorder : colors.glassBorder,
                            },
                          ]}
                          onPress={() => handleToggleTembusanPreset(preset.value)}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.quickChipText, { color: active ? colors.accentFg : colors.textSecondary }]}>
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {tembusanItems.length === 0 ? (
                  <Text style={[styles.emptyTembusanText, { color: colors.textMuted }]}>
                    Belum ada tembusan. Pilih chip cepat di atas atau tekan + Tambah.
                  </Text>
                ) : (
                  tembusanItems.map((item, idx) => (
                    <View key={item.id} style={styles.dynamicItemRow}>
                      <Text style={[styles.itemIndexText, { color: colors.textMuted }]}>{idx + 1}.</Text>
                      <TextInput
                        style={[styles.dynamicItemInput, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                        value={item.text}
                        editable={!isPublished}
                        onChangeText={(text) => handleUpdateTembusanItem(item.id, text)}
                        placeholder="Nama penerima tembusan..."
                        placeholderTextColor={colors.textMuted}
                      />
                      {!isPublished && (
                        <TouchableOpacity onPress={() => handleDeleteTembusanItem(item.id)} style={styles.deleteItemBtn}>
                          <Ionicons name="trash-outline" size={16} color={colors.dangerFg} />
                        </TouchableOpacity>
                      )}
                    </View>
                  ))
                )}
              </View>

              <View style={[styles.inputGroup, { marginBottom: 0 }]}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.label, { color: colors.textMuted, marginBottom: 0 }]}>PENANDATANGAN</Text>
                  {!isPublished && (
                    <TouchableOpacity
                      testID="st-ttd-reset-btn"
                      style={[styles.quickChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                      onPress={() => {
                        setPenandatanganName(DEFAULT_PENANDATANGAN_NAME);
                        setPenandatanganNip(DEFAULT_PENANDATANGAN_NIP);
                        setTtdSearchQuery("");
                      }}
                      activeOpacity={0.75}
                    >
                      <Ionicons name="refresh-outline" size={13} color={colors.accentFg} />
                      <Text style={[styles.quickChipText, { color: colors.accentFg }]}>Reset Kepala Balai Definitif</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {!isPublished && (
                  <View style={[styles.searchBox, { borderColor: colors.glassBorder, backgroundColor: colors.bgSurface, marginTop: 8, marginBottom: 8 }]}>
                    <Ionicons name="search-outline" size={18} color={colors.textMuted} style={{ marginRight: 8 }} />
                    <TextInput
                      testID="st-ttd-search-input"
                      style={[styles.searchInput, { color: colors.textDark }]}
                      value={ttdSearchQuery}
                      onChangeText={setTtdSearchQuery}
                      placeholder="Cari nama, NIP, atau jabatan penandatangan..."
                      placeholderTextColor={colors.textMuted}
                    />
                    {ttdSearchQuery.length > 0 && (
                      <TouchableOpacity onPress={() => setTtdSearchQuery("")}>
                        <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {!isPublished && ttdQuery.length > 0 && (
                  <ScrollView
                    style={[styles.dropdownResults, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, marginBottom: 8 }]}
                    nestedScrollEnabled
                  >
                    {ttdSearchResults.length === 0 ? (
                      <View style={{ padding: 12 }}>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Pegawai tidak ditemukan.</Text>
                      </View>
                    ) : (
                      ttdSearchResults.map((emp) => (
                        <TouchableOpacity
                          key={emp.id}
                          testID={`st-ttd-option-${emp.id}`}
                          style={[styles.searchResultRow, { borderBottomColor: colors.glassBorder }]}
                          onPress={() => {
                            setPenandatanganName(emp.name);
                            setPenandatanganNip(emp.nip || "-");
                            setTtdSearchQuery("");
                          }}
                        >
                          <Ionicons name="person-circle-outline" size={18} color={colors.accentFg} style={{ marginRight: 8 }} />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.resultName, { color: colors.textDark }]}>{emp.name}</Text>
                            <Text style={[styles.resultNip, { color: colors.textMuted }]}>
                              NIP. {emp.nip} {emp.position ? `• ${emp.position}` : ""}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      ))
                    )}
                  </ScrollView>
                )}

                <View style={{ gap: 8 }}>
                  <TextInput
                    testID="st-ttd-name-input"
                    style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                    value={penandatanganName}
                    onChangeText={setPenandatanganName}
                    editable={!isPublished}
                    placeholder="Nama Penandatangan"
                  />
                  <TextInput
                    testID="st-ttd-nip-input"
                    style={[styles.input, { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.bgSurface }]}
                    value={penandatanganNip}
                    onChangeText={setPenandatanganNip}
                    editable={!isPublished}
                    placeholder="NIP Penandatangan"
                  />
                </View>
              </View>
            </>
          )}

          {/* ACTION BUTTONS */}
          <View
            style={[
              styles.accordionCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, padding: 14, gap: 10 },
              shadowXs,
            ]}
          >
            {!isPublished ? (
              <TouchableOpacity
                testID="st-save-draft-btn"
                style={[
                  styles.btnSimpanDraft,
                  { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                  isSelfOnlyMode && !selfLinkedEmployee && { opacity: 0.5 },
                ]}
                onPress={handleSaveDraftMobile}
                disabled={isSubmitting || (isSelfOnlyMode && !selfLinkedEmployee)}
                activeOpacity={0.8}
              >
                <Ionicons name="document-text-outline" size={18} color={colors.textDark} style={{ marginRight: 8 }} />
                <Text style={[styles.btnSimpanDraftText, { color: colors.textDark }]}>
                  {isSubmitting ? "Memproses..." : "Simpan Draft"}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.btnSimpanDraft, { borderColor: colors.accentFg, backgroundColor: colors.accentSoft }]}
                onPress={handleUpdateNomorSuratMobile}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                <Ionicons name="key-outline" size={18} color={colors.accentFg} style={{ marginRight: 8 }} />
                <Text style={[styles.btnSimpanDraftText, { color: colors.accentFg }]}>
                  {isSubmitting ? "Memproses..." : "Simpan Nomor Surat"}
                </Text>
              </TouchableOpacity>
            )}

            {isPublished ? (
              <View style={[styles.btnTerbitkanCetak, { backgroundColor: colors.successFg, opacity: 0.95 }]}>
                <Ionicons name="checkmark-circle-outline" size={20} color={colors.accentOnSolid} style={{ marginRight: 8 }} />
                <Text style={[styles.btnTerbitkanCetakText, { color: colors.accentOnSolid, fontSize: 15, fontWeight: "600" }]}>
                  Sudah Diterbitkan
                </Text>
              </View>
            ) : ["approved", "completed"].includes(suratStatus.toLowerCase()) ? (
              <View style={[styles.btnTerbitkanCetak, { backgroundColor: colors.successFg, opacity: 0.9 }]}>
                <Ionicons name="checkmark-circle-outline" size={20} color={colors.accentOnSolid} style={{ marginRight: 8 }} />
                <Text style={[styles.btnTerbitkanCetakText, { color: colors.accentOnSolid, fontSize: 15, fontWeight: "600" }]}>
                  Sudah Disetujui
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                testID="st-submit-btn"
                style={[
                  styles.btnTerbitkanCetak,
                  { backgroundColor: colors.warningFg },
                  isSelfOnlyMode && !selfLinkedEmployee && { opacity: 0.5 },
                ]}
                onPress={handleSubmitSuratTugas}
                disabled={isSubmitting || (isSelfOnlyMode && !selfLinkedEmployee)}
                activeOpacity={0.8}
              >
                <Ionicons name="paper-plane-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 8 }} />
                <Text style={[styles.btnTerbitkanCetakText, { color: colors.accentOnSolid }]}>
                  {isSubmitting
                    ? "Memproses..."
                    : suratStatus === "pending" || suratStatus === "proses"
                    ? "Perbarui & Ajukan"
                    : "Ajukan Persetujuan"}
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.actionSplitRow}>
              <TouchableOpacity
                testID="st-action-save-btn"
                style={[
                  styles.btnExportSplit,
                  { backgroundColor: colors.successFg },
                  isExportingDoc && { opacity: 0.7 },
                ]}
                onPress={() => setExportActionModal("save")}
                disabled={isExportingDoc}
                activeOpacity={0.8}
              >
                {exportingFormat && !previewModalVisible ? (
                  <ActivityIndicator size="small" color={colors.accentOnSolid} />
                ) : (
                  <>
                    <Ionicons name="save-outline" size={17} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                    <Text style={[styles.btnExportSplitText, { color: colors.accentOnSolid }]}>Save (Word / PDF)</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                testID="st-action-share-btn"
                style={[
                  styles.btnExportSplit,
                  { backgroundColor: colors.accentSolid },
                  isExportingDoc && { opacity: 0.7 },
                ]}
                onPress={() => setExportActionModal("share")}
                disabled={isExportingDoc}
                activeOpacity={0.8}
              >
                <Ionicons name="share-social-outline" size={17} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                <Text style={[styles.btnExportSplitText, { color: colors.accentOnSolid }]}>Share (Word / PDF)</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              testID="st-action-preview-btn"
              style={[styles.btnPreviewCetakFull, { borderColor: colors.glassBorder, backgroundColor: colors.cardBg }]}
              onPress={() => setPreviewModalVisible(true)}
              activeOpacity={0.8}
            >
              <Ionicons name="eye-outline" size={18} color={colors.textDark} style={{ marginRight: 8 }} />
              <Text style={[styles.btnPreviewCetakFullText, { color: colors.textDark }]}>
                Pratinjau Dokumen
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Render Modal Pratinjau, Save & Share Surat Tugas (Word / PDF) */}
      {previewModalVisible && (
        <Modal
          visible
          animationType="slide"
          transparent
          onRequestClose={() => setPreviewModalVisible(false)}
        >
          <View style={[styles.previewModalContainer, { backgroundColor: colors.bgDark }]}>
            {/* Header Bar */}
            <View style={[styles.previewModalHeader, { backgroundColor: colors.headerBg, borderBottomColor: colors.glassBorder }]}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Ionicons name="document-text-outline" size={20} color={colors.accentFg} style={{ marginRight: 8 }} />
                <Text style={[styles.previewModalTitle, { color: colors.headerText }]}>Pratinjau Surat Tugas</Text>
              </View>
              <TouchableOpacity
                testID="st-preview-close-btn"
                onPress={() => setPreviewModalVisible(false)}
                style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
                accessibilityRole="button"
                accessibilityLabel="Tutup pratinjau surat tugas"
              >
                <Ionicons name="close" size={22} color={colors.headerText} />
              </TouchableOpacity>
            </View>

            {/* Printable Document Preview via DocumentHtmlView (iframe on Web, WebView on Native) */}
            <View style={{ flex: 1, backgroundColor: colors.bgDark }}>
              <DocumentHtmlView
                html={getSuratTugasHtmlContent()}
                style={{ flex: 1, backgroundColor: colors.bgDark }}
              />
            </View>

            {/* Action Toolbar Bottom Bar (Save Word/PDF & Share Word/PDF) */}
            <View style={[styles.previewToolbarBottom, { backgroundColor: colors.cardBg, borderTopColor: colors.glassBorder }]}>
              <TouchableOpacity
                testID="st-preview-save-btn"
                style={[styles.toolbarActionBtn, { backgroundColor: colors.successFg }]}
                onPress={() => setExportActionModal("save")}
                disabled={isExportingDoc}
                activeOpacity={0.8}
              >
                {isExportingDoc ? (
                  <ActivityIndicator size="small" color={colors.accentOnSolid} />
                ) : (
                  <>
                    <Ionicons name="save-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                    <Text style={[styles.toolbarActionText, { color: colors.accentOnSolid }]}>Save (Word / PDF)</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                testID="st-preview-share-btn"
                style={[styles.toolbarActionBtn, { backgroundColor: colors.accentSolid }]}
                onPress={() => setExportActionModal("share")}
                disabled={isExportingDoc}
                activeOpacity={0.8}
              >
                <Ionicons name="share-social-outline" size={18} color={colors.accentOnSolid} style={{ marginRight: 6 }} />
                <Text style={[styles.toolbarActionText, { color: colors.accentOnSolid }]}>Share (Word / PDF)</Text>
              </TouchableOpacity>
            </View>

            {renderExportFormatSheet()}
          </View>
        </Modal>
      )}

      {/* Render Format Picker Modal outside Preview Modal */}
      {Boolean(exportActionModal) && !previewModalVisible && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setExportActionModal(null)}
        >
          {renderExportFormatSheet()}
        </Modal>
      )}

      {/* Render Modal DatePicker */}
      {Boolean(activeDatePicker) && (() => {
        const pickerTarget = activeDatePicker!;
        const currentTargetDate =
          pickerTarget.kind === "dokumen"
            ? tanggalDokumen
            : pickerTarget.kind === "mulai" || pickerTarget.kind === "single"
            ? tanggalMulai
            : pickerTarget.kind === "selesai"
            ? tanggalSelesai
            : pickerTarget.empId
            ? pickerTarget.kind === "emp_mulai"
              ? employeeDates[pickerTarget.empId]?.mulai || tanggalMulai
              : employeeDates[pickerTarget.empId]?.selesai || tanggalSelesai
            : tanggalMulai;

        const applyPickedDate = (dateStr: string) => {
          const { kind, empId } = pickerTarget;
          if (kind === "dokumen") {
            setTanggalDokumen(dateStr);
          } else if (kind === "single") {
            setTanggalMulai(dateStr);
            setTanggalSelesai(dateStr);
          } else if (kind === "mulai") {
            setTanggalMulai(dateStr);
            if (!tanggalSelesai || tanggalSelesai < dateStr) setTanggalSelesai(dateStr);
          } else if (kind === "selesai") {
            setTanggalSelesai(dateStr);
          } else if (kind === "emp_mulai" && empId) {
            setEmployeeDates((prev) => {
              const existing = prev[empId] || { mulai: tanggalMulai, selesai: tanggalSelesai };
              const nextSelesai =
                !existing.selesai || existing.selesai < dateStr ? dateStr : existing.selesai;
              return { ...prev, [empId]: { mulai: dateStr, selesai: nextSelesai } };
            });
          } else if (kind === "emp_selesai" && empId) {
            setEmployeeDates((prev) => {
              const existing = prev[empId] || { mulai: tanggalMulai, selesai: tanggalSelesai };
              const nextMulai =
                !existing.mulai || dateStr < existing.mulai ? dateStr : existing.mulai;
              return { ...prev, [empId]: { mulai: nextMulai, selesai: dateStr } };
            });
          }
          setActiveDatePicker(null);
        };

        const y = currentPickerMonth.getFullYear();
        const m = currentPickerMonth.getMonth();
        const totalDays = new Date(y, m + 1, 0).getDate();
        const firstDay = new Date(y, m, 1).getDay();
        const grid: (number | null)[] = [];
        for (let i = 0; i < firstDay; i++) grid.push(null);
        for (let d = 1; d <= totalDays; d++) grid.push(d);

        return (
          <Modal visible transparent animationType="fade">
            <TouchableOpacity
              style={styles.modalOverlay}
              activeOpacity={1}
              onPress={() => setActiveDatePicker(null)}
            >
              <TouchableOpacity activeOpacity={1} style={[styles.datePickerCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
                <View style={styles.datePickerHeader}>
                  <TouchableOpacity
                    onPress={() =>
                      setCurrentPickerMonth(
                        new Date(currentPickerMonth.getFullYear(), currentPickerMonth.getMonth() - 1, 1)
                      )
                    }
                    style={[styles.monthNavBtn, { backgroundColor: colors.accentSoft }]}
                  >
                    <Ionicons name="chevron-back" size={20} color={colors.accentFg} />
                  </TouchableOpacity>
                  <Text style={[styles.datePickerMonthTitle, { color: colors.textDark }]}>
                    {["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"][currentPickerMonth.getMonth()]} {currentPickerMonth.getFullYear()}
                  </Text>
                  <TouchableOpacity
                    onPress={() =>
                      setCurrentPickerMonth(
                        new Date(currentPickerMonth.getFullYear(), currentPickerMonth.getMonth() + 1, 1)
                      )
                    }
                    style={[styles.monthNavBtn, { backgroundColor: colors.accentSoft }]}
                  >
                    <Ionicons name="chevron-forward" size={20} color={colors.accentFg} />
                  </TouchableOpacity>
                </View>

                {/* Weekday headers */}
                <View style={styles.weekDaysRow}>
                  {["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((d) => (
                    <Text key={d} style={[styles.weekDayText, { color: colors.textSecondary }]}>{d}</Text>
                  ))}
                </View>

                {/* Grid of days */}
                <View style={styles.daysGrid}>
                  {grid.map((day, idx) => {
                    if (day === null) return <View key={`empty-${idx}`} style={styles.dayCell} />;
                    const formattedM = String(m + 1).padStart(2, "0");
                    const formattedD = String(day).padStart(2, "0");
                    const dateStr = `${y}-${formattedM}-${formattedD}`;
                    const isSelected = currentTargetDate === dateStr;

                    return (
                      <TouchableOpacity
                        key={`day-${day}`}
                        style={styles.dayCell}
                        onPress={() => applyPickedDate(dateStr)}
                      >
                        <View style={[styles.dayCellInner, isSelected && { backgroundColor: colors.accentSolid }]}>
                          <Text style={[styles.dayText, { color: isSelected ? colors.accentOnSolid : colors.textDark }, isSelected && styles.dayTextSelected]}>
                            {day}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Quick Actions Footer */}
                <View style={styles.datePickerFooter}>
                  <TouchableOpacity
                    style={[styles.quickDateBtn, { backgroundColor: colors.surfaceMuted }]}
                    onPress={() => applyPickedDate(new Date().toISOString().substring(0, 10))}
                  >
                    <Text style={[styles.quickDateText, { color: colors.textDark }]}>Hari Ini</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.quickDateBtn, { backgroundColor: colors.accentSolid }]}
                    onPress={() => setActiveDatePicker(null)}
                  >
                    <Text style={[styles.quickDateText, { color: colors.accentOnSolid }]}>Tutup</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            </TouchableOpacity>
          </Modal>
        );
      })()}

      {/* Render Dropdown Select Modal */}
      {Boolean(dropdownModalType) && (
        <Modal visible transparent animationType="slide">
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setDropdownModalType(null)}
          >
            <TouchableOpacity activeOpacity={1} style={[styles.dropdownModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
              <View style={[styles.dropdownModalHeader, { borderBottomColor: colors.glassBorder }]}>
                <Text style={[styles.dropdownModalTitle, { color: colors.textDark }]}>
                  {dropdownModalType === "templateST"
                    ? "Pilih Template ST"
                    : dropdownModalType === "jenisTugas"
                    ? "Pilih Jenis Tugas"
                    : dropdownModalType === "plhRole"
                    ? "Pilih Pejabat Digantikan (PLH)"
                    : "Pilih Sumber Dana"}
                </Text>
                <TouchableOpacity onPress={() => setDropdownModalType(null)} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
                {(dropdownModalType === "templateST"
                  ? [
                      { id: "", label: "Kosong / Manual" },
                      { id: "bmn-pemeriksaan", label: "Penghapusan BMN" },
                      { id: "beda-hari", label: "Beda Hari (Daftar Lampiran)" },
                      { id: "plh", label: "PLH (Pelaksana Harian Kepala Seksi / Kasubbag TU)" },
                      ...dynamicTemplates.map((t) => ({ id: `db_${t.id}`, label: t.name })),
                    ]
                  : dropdownModalType === "jenisTugas"
                  ? taskTypes.map((tt) => ({ id: String(tt.id), label: normalizeTaskTypeName(tt.nama) }))
                  : dropdownModalType === "plhRole"
                  ? PLH_TARGET_OPTIONS.map((o) => ({ id: o.id, label: o.label }))
                  : availableSumberDanaOptions.map((o) => ({ id: o.id, label: o.label }))
                ).map((opt) => {
                  const isSelected =
                    dropdownModalType === "templateST"
                      ? selectedTemplate === opt.id
                      : dropdownModalType === "jenisTugas"
                      ? String(activeBuilderTaskType?.id || "") === opt.id
                      : dropdownModalType === "plhRole"
                      ? plhTargetRole === opt.id
                      : sumberDana === opt.id;
                  const optionTestId =
                    dropdownModalType === "templateST"
                      ? `st-template-option-${opt.id || "manual"}`
                      : dropdownModalType === "jenisTugas"
                      ? `st-jenis-tugas-option-${opt.id}`
                      : dropdownModalType === "plhRole"
                      ? `st-plh-option-${opt.id}`
                      : `st-dana-option-${opt.id}`;
                  return (
                    <TouchableOpacity
                      key={`${dropdownModalType}-${opt.id}`}
                      testID={optionTestId}
                      style={[styles.dropdownOptionRow, isSelected && { backgroundColor: colors.accentSoft }]}
                      onPress={() => {
                        if (dropdownModalType === "templateST") {
                          applyTemplateSelection(opt.id);
                        } else if (dropdownModalType === "jenisTugas") {
                          const matchedTask = taskTypes.find((t) => String(t.id) === opt.id);
                          if (matchedTask) {
                            setTaskTypeId(matchedTask.id);
                            setJenisTugas(matchedTask.nama);
                            if (
                              (isSingleDayActivityPrefix(matchedTask.kode) ||
                                matchedTask.aturan_durasi === "wajib_1_hari") &&
                              tanggalMulai
                            ) {
                              setTanggalSelesai(tanggalMulai);
                            }
                            if (typeof matchedTask.default_sertakan_laporan === "boolean") {
                              setSertakanLaporan(matchedTask.default_sertakan_laporan);
                            }
                          }
                        } else if (dropdownModalType === "plhRole") {
                          handlePlhTargetRoleChange(opt.id as PlhTargetRole);
                        } else {
                          handleSumberDanaChange(opt.id);
                        }
                        setDropdownModalType(null);
                      }}
                    >
                      <Text style={[styles.dropdownOptionText, { color: isSelected ? colors.accentFg : colors.textDark }, isSelected && styles.dropdownOptionTextSelected]}>
                        {opt.label}
                      </Text>
                      {isSelected && <Ionicons name="checkmark-circle" size={20} color={colors.accentFg} />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}

      {/* Render Custom Notification Modal */}
      {notification.visible && (
        <Modal visible transparent animationType="fade">
          <TouchableOpacity
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => setNotification((prev) => ({ ...prev, visible: false }))}
          >
            <TouchableOpacity activeOpacity={1} style={[styles.notifCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, borderWidth: 1 }]}>
              <View style={[styles.notifIconBox, { backgroundColor: notification.type === "error" ? colors.dangerBg : notification.type === "success" ? colors.successBg : colors.warningBg }]}>
                <Ionicons
                  name={
                    notification.type === "error"
                      ? "alert-circle"
                      : notification.type === "success"
                      ? "checkmark-circle"
                      : "warning"
                  }
                  size={34}
                  color={
                    notification.type === "error"
                      ? colors.dangerFg
                      : notification.type === "success"
                      ? colors.successFg
                      : colors.warningFg
                  }
                />
              </View>
              <Text style={[styles.notifTitle, { color: colors.textDark }]}>{notification.title}</Text>
              <Text style={[styles.notifMessage, { color: colors.textSecondary }]}>{notification.message}</Text>
              <TouchableOpacity
                style={[
                  styles.notifBtn,
                  {
                    backgroundColor:
                      notification.type === "error"
                        ? colors.dangerSolid
                        : notification.type === "success"
                        ? colors.successFg
                        : colors.accentSolid,
                  },
                ]}
                onPress={() => {
                  if (notification.onConfirm) {
                    notification.onConfirm();
                  } else {
                    setNotification((prev) => ({ ...prev, visible: false }));
                  }
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.notifBtnText, { color: colors.accentOnSolid }]}>Saya Mengerti</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}

      {/* Render Supporting Base Document Preview Modal */}
      <Modal
        visible={baseDocModal.visible}
        transparent
        animationType="slide"
        onRequestClose={closeBaseDocModal}
      >
        <View style={styles.docModalOverlay}>
          <View style={[styles.docModalSheet, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={[styles.docModalHeader, { borderBottomColor: colors.glassBorder }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.docModalTitle, { color: colors.textDark }]} numberOfLines={1}>
                  Dokumen Dasar Surat
                </Text>
                {baseDocModal.fileName ? (
                  <Text style={[styles.docModalSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
                    {baseDocModal.fileName}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                testID="st-builder-base-doc-close"
                onPress={closeBaseDocModal}
                accessibilityLabel="Tutup pratinjau dokumen dasar"
                style={[styles.docModalCloseBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
              >
                <Ionicons name="close" size={r.size.iconMd} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={[styles.docModalBody, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
              {baseDocModal.loading ? (
                <View style={styles.docModalCenter}>
                  <ActivityIndicator size="large" color={colors.accentFg} />
                  <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>Memuat dokumen dasar...</Text>
                </View>
              ) : baseDocModal.error ? (
                <View style={styles.docModalCenter}>
                  <Ionicons name="document-outline" size={36} color={colors.warningFg} />
                  <Text style={[styles.docModalStateTitle, { color: colors.textDark }]}>Dokumen Tidak Dapat Dimuat</Text>
                  <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>{baseDocModal.error}</Text>
                </View>
              ) : baseDocModal.mimeType.includes("image") && baseDocModal.dataUrl ? (
                <Image source={{ uri: baseDocModal.dataUrl }} style={styles.docModalImage} resizeMode="contain" />
              ) : Platform.OS === "web" && baseDocModal.blobUrl ? (
                React.createElement("iframe", {
                  src: baseDocModal.blobUrl,
                  title: baseDocModal.fileName || "Dokumen Dasar Surat",
                  referrerPolicy: "no-referrer",
                  style: { width: "100%", height: "100%", border: "none", borderRadius: 10 },
                })
              ) : (
                <View style={styles.docModalCenter}>
                  <Ionicons name="document-text-outline" size={38} color={colors.accentFg} />
                  <Text style={[styles.docModalStateTitle, { color: colors.textDark }]}>Dokumen PDF Siap Dibuka</Text>
                  <Text style={[styles.docModalStateText, { color: colors.textMuted }]}>
                    Ketuk tombol di bawah untuk membuka atau mengunduh berkas rujukan pengajuan.
                  </Text>
                  <TouchableOpacity
                    style={[styles.docModalActionBtn, { backgroundColor: colors.accentSolid }]}
                    onPress={handleOpenBaseDocNative}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="open-outline" size={16} color={colors.accentOnSolid} />
                    <Text style={[styles.docModalActionText, { color: colors.accentOnSolid }]}>Buka Berkas PDF</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </KepegawaianShell>
  );
};

const styles = StyleSheet.create({
  stepperContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  stepItem: {
    alignItems: "center",
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  stepCircleActive: {
    backgroundColor: "#2563eb",
  },
  stepNumber: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
  },
  stepNumberActive: {
    color: "#ffffff",
  },
  stepLabel: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#94a3b8",
  },
  stepLabelActive: {
    color: "#2563eb",
    fontWeight: "800",
  },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: "#e2e8f0",
    marginHorizontal: 8,
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 90,
  },
  stepCard: {
    padding: 20,
    borderRadius: 22,
  },
  cardHeaderIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "#eff6ff",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "900",
    textAlign: "center",
    marginBottom: 4,
  },
  cardSubTitle: {
    color: "#64748b",
    fontSize: 11.5,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 18,
  },

  stBuilderHeaderCard: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  builderIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  builderTitleText: {
    fontSize: 15,
    fontWeight: "800",
  },
  builderSubtitleText: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
    marginTop: 1,
  },
  templateCardContainer: {
    backgroundColor: "#fff7ed",
    borderWidth: 1,
    borderColor: "#fed7aa",
    borderRadius: RADIUS.input,
    padding: 12,
    marginBottom: 16,
  },
  templateBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  templateBadge: {
    backgroundColor: "#ea580c",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  templateBadgeText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "900",
  },
  templateLabelText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#c2410c",
  },
  templateSelectTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#fdba74",
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  templateSelectText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#9a3412",
  },
  nomorSegmentWrap: {
    flexDirection: "row",
    alignItems: "center",
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
    marginBottom: 10,
  },
  nomorSegmentBtn: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  nomorSegmentText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  nomorTwoColRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  nomorIntegratedBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    height: 44,
    overflow: "hidden",
    minWidth: 0,
  },
  nomorIntegratedPrefix: {
    paddingHorizontal: 10,
    height: "100%",
    justifyContent: "center",
    borderRightWidth: 1,
  },
  nomorIntegratedInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    height: "100%",
    fontSize: 12.5,
    fontWeight: "700",
    textAlign: "center",
  },
  nomorKlasifikasiInput: {
    width: "100%",
    minWidth: 0,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    height: 44,
    fontSize: 12.5,
    fontWeight: "700",
    textAlign: "center",
  },
  nomorPreviewStrip: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  nomorPreviewText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  nomorAutoFooterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  nomorHelperText: {
    flex: 1,
    minWidth: 0,
    fontSize: 11.5,
    fontWeight: "600",
  },
  nomorSuratPrefixText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#475569",
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  addBtnSmall: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  addBtnTextSmall: {
    fontSize: 10,
    fontWeight: "800",
    color: "#2563eb",
    marginLeft: 2,
  },
  addBtnIconOnly: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    alignItems: "center",
    justifyContent: "center",
  },
  dynamicItemRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  itemIndexText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#64748b",
    marginTop: 8,
    width: 16,
  },
  dynamicItemInput: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: RADIUS.input,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
  },
  deleteItemBtn: {
    padding: 8,
    marginTop: 2,
  },
  countBadge: {
    backgroundColor: "#2563eb",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  countBadgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  personilChipCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: RADIUS.input,
    padding: 8,
  },
  selfNoticeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    marginBottom: 8,
  },
  selfNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
  },
  personilBadgeNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  personilNumText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  personilNameText: {
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },
  emptyTembusanText: {
    fontSize: 11,
    color: "#94a3b8",
    fontStyle: "italic",
    marginVertical: 4,
  },
  sectionTitleHeader: {
    fontSize: 12,
    fontWeight: "900",
    color: "#1e293b",
    letterSpacing: 0.5,
    marginTop: 12,
    marginBottom: 10,
  },
  btnSimpanDraft: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: RADIUS.input,
    paddingVertical: 12,
  },
  btnSimpanDraftText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#334155",
  },
  btnTerbitkanCetak: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2563eb",
    borderRadius: RADIUS.input,
    paddingVertical: 13,
    shadowColor: "#2563eb",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  btnTerbitkanCetakText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#ffffff",
  },
  btnPreviewCetakFull: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: RADIUS.input,
    paddingVertical: 12,
  },
  btnPreviewCetakFullText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#334155",
  },
  subLabel: {
    color: "#64748b",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
    marginBottom: 4,
  },

  sectionLabel: {
    color: "#64748b",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  emptyDottedBox: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderRadius: RADIUS.card,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f8fafc",
  },
  emptyDottedText: {
    color: "#94a3b8",
    fontSize: 11.5,
    fontWeight: "700",
  },
  selectedGrid: {
    gap: 8,
  },
  employeeChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: RADIUS.input,
    padding: 8,
  },
  chipAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  chipName: {
    fontSize: 12,
    fontWeight: "800",
    color: "#1e293b",
  },
  chipNip: {
    fontSize: 9.5,
    color: "#64748b",
  },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
  },
  dropdownResults: {
    borderRadius: RADIUS.input,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    marginTop: 4,
    maxHeight: 220,
  },
  searchResultRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  searchResultSelected: {
    backgroundColor: "#eff6ff",
  },
  resultName: {
    fontSize: 12,
    fontWeight: "800",
  },
  resultNip: {
    color: "#64748b",
    fontSize: 10,
  },

  addCustomNameRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    backgroundColor: "#eff6ff",
    borderTopWidth: 1,
    borderTopColor: "#bfdbfe",
  },
  addCustomNameText: {
    color: "#2563eb",
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },

  inputGroup: {
    marginBottom: 14,
  },
  rowTwoInputs: {
    flexDirection: "row",
    gap: 10,
  },
  label: {
    color: "#64748b",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 13,
  },
  multilineInput: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    minHeight: 70,
    textAlignVertical: "top",
  },
  radioRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "#94a3b8",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  radioCircleActive: {
    borderColor: "#2563eb",
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#2563eb",
  },
  radioText: {
    fontSize: 12.5,
    fontWeight: "600",
  },

  plhAlertCard: {
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: RADIUS.input,
    padding: 12,
    marginBottom: 14,
  },
  plhHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  plhAlertTitle: {
    color: "#1e3a8a",
    fontSize: 12,
    fontWeight: "800",
  },
  plhAlertSub: {
    color: "#3b82f6",
    fontSize: 10.5,
  },

  uploadDottedBox: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderRadius: RADIUS.card,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f8fafc",
    marginBottom: 16,
  },
  uploadDottedTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#2563eb",
    marginBottom: 2,
  },
  uploadDottedSub: {
    fontSize: 9.5,
    fontWeight: "700",
    color: "#94a3b8",
  },

  summaryBox: {
    padding: 14,
    borderRadius: RADIUS.input,
    marginBottom: 16,
    gap: 4,
  },
  summaryTitle: {
    fontSize: 10,
    fontWeight: "800",
    color: "#2563eb",
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  summaryLine: {
    fontSize: 11.5,
    lineHeight: 16,
  },

  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
  },
  checkboxText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: "600",
    lineHeight: 16,
  },

  nextStepBtn: {
    backgroundColor: "#2563eb",
    borderRadius: RADIUS.pill,
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    gap: 4,
  },
  nextStepText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },

  stepActionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  prevStepBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  prevStepText: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "800",
  },

  submitFinalBtn: {
    backgroundColor: "#10b981",
    borderRadius: RADIUS.pill,
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  submitFinalText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "900",
  },

  // DatePicker & Multiline Input Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  datePickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
  },
  datePickerBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  datePickerCard: {
    width: "88%",
    maxWidth: 360,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 20,
    elevation: 20,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 15,
  },
  datePickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  monthNavBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: "#eff6ff",
  },
  datePickerMonthTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#1e293b",
  },
  weekDaysRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  weekDayText: {
    width: `${100 / 7}%`,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "800",
    color: "#94a3b8",
  },
  daysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: 16,
  },
  dayCell: {
    width: `${100 / 7}%`,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 2,
  },
  dayCellInner: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCellSelected: {
    backgroundColor: "#2563eb",
  },
  dayText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  dayTextSelected: {
    color: "#ffffff",
    fontWeight: "900",
  },
  datePickerFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  quickDateBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#f1f5f9",
  },
  quickDateText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#475569",
  },

  // Dropdown Select & Custom Notification Styles
  dropdownTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
    backgroundColor: "#ffffff",
  },
  dropdownTriggerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "700",
  },
  dropdownModalCard: {
    width: "90%",
    maxWidth: 400,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 20,
    elevation: 25,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
  },
  dropdownModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  dropdownModalTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#1e293b",
  },
  dropdownOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 4,
  },
  dropdownOptionRowSelected: {
    backgroundColor: "#eff6ff",
  },
  dropdownOptionText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#334155",
    flex: 1,
    marginRight: 8,
  },
  dropdownOptionTextSelected: {
    color: "#2563eb",
    fontWeight: "800",
  },

  // Notification Modal Styles
  notifCard: {
    width: "84%",
    maxWidth: 340,
    backgroundColor: "#ffffff",
    borderRadius: 22,
    padding: 22,
    alignItems: "center",
    elevation: 25,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
  },
  notifIconBox: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  notifTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
    textAlign: "center",
    marginBottom: 6,
  },
  notifMessage: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#64748b",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 20,
  },
  notifBtn: {
    width: "100%",
    paddingVertical: 12,
    borderRadius: RADIUS.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  notifBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },

  // Preview Cetak ST Button & Modal Styles
  previewCetakBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#eff6ff",
    borderWidth: 1.5,
    borderColor: "#bfdbfe",
    borderRadius: RADIUS.pill,
    paddingVertical: 12,
    paddingHorizontal: 16,
    width: "100%",
  },
  previewCetakBtnText: {
    color: "#2563eb",
    fontSize: 13,
    fontWeight: "800",
  },

  previewModalContainer: {
    flex: 1,
    backgroundColor: "#0f172a",
  },
  previewModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 14,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  previewModalTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  previewScroll: {
    flex: 1,
    backgroundColor: "#334155",
  },
  paperSheet: {
    backgroundColor: "#ffffff",
    borderRadius: 8,
    padding: 20,
    minHeight: 680,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  paperKopHeader: {
    alignItems: "center",
    marginBottom: 12,
  },
  kopKemLabel: {
    fontSize: 10.5,
    fontWeight: "900",
    color: "#000000",
    textAlign: "center",
  },
  kopDirLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: "#000000",
    textAlign: "center",
    marginVertical: 1,
  },
  kopBalaiLabel: {
    fontSize: 12,
    fontWeight: "900",
    color: "#000000",
    textAlign: "center",
    marginBottom: 2,
  },
  kopSubText: {
    fontSize: 8.5,
    color: "#475569",
    textAlign: "center",
    marginBottom: 8,
  },
  doubleBorderLine: {
    width: "100%",
    height: 3,
    backgroundColor: "#000000",
    marginTop: 2,
  },
  paperTitleBox: {
    alignItems: "center",
    marginVertical: 12,
  },
  paperMainTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#000000",
    textDecorationLine: "underline",
    letterSpacing: 1,
  },
  paperSubTitleNum: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
    marginTop: 2,
  },
  paperSection: {
    marginBottom: 12,
  },
  paperSectionLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 3,
  },
  paperBodyText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#334155",
    lineHeight: 16,
    marginBottom: 3,
  },
  paperPerintahTitle: {
    fontSize: 12,
    fontWeight: "900",
    color: "#000000",
    textAlign: "center",
    marginVertical: 8,
    letterSpacing: 0.5,
  },
  paperEmpRow: {
    flexDirection: "row",
    marginBottom: 6,
    backgroundColor: "#f8fafc",
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  paperEmpNum: {
    fontSize: 11,
    fontWeight: "900",
    color: "#000000",
    marginRight: 6,
  },
  paperEmpName: {
    fontSize: 11.5,
    fontWeight: "900",
    color: "#0f172a",
  },
  paperEmpNip: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748b",
  },
  paperEmpPos: {
    fontSize: 10,
    color: "#475569",
  },
  paperTtdBox: {
    alignSelf: "flex-end",
    width: 220,
    marginTop: 16,
    paddingTop: 8,
  },
  paperTtdLoc: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#334155",
  },
  paperTtdDate: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#334155",
  },
  paperTtdJabatan: {
    fontSize: 11,
    fontWeight: "900",
    color: "#0f172a",
    marginTop: 4,
  },
  paperTtdName: {
    fontSize: 11.5,
    fontWeight: "900",
    color: "#0f172a",
    textDecorationLine: "underline",
  },
  paperTtdNip: {
    fontSize: 10,
    fontWeight: "700",
    color: "#64748b",
  },
  previewToolbarBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  toolbarActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: RADIUS.pill,
  },
  toolbarActionText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  builderStack: {
    gap: 14,
  },
  toggleAllChip: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toggleAllChipText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  readOnlyNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  readOnlyNoticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
  },
  accordionCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  accordionHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  accordionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  accordionHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  accordionStepLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  accordionTitle: {
    fontSize: 14.5,
    fontWeight: "800",
    marginTop: 1,
  },
  accordionBadge: {
    maxWidth: 140,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  accordionBadgeText: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  accordionBody: {
    padding: 14,
  },
  quickToolbarRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  quickChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  quickChipText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  pointCardStack: {
    gap: 10,
  },
  pointCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  pointCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  pointIndexPill: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pointIndexPillText: {
    fontSize: 11,
    fontWeight: "800",
  },
  pointCardActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pointActionMiniBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pointActionMiniText: {
    fontSize: 11,
    fontWeight: "700",
  },
  pointCardInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 12.5,
    lineHeight: 18,
    minHeight: 72,
    textAlignVertical: "top",
  },
  baseDocBanner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  baseDocBannerText: {
    fontSize: 12,
    fontWeight: "700",
  },
  baseDocBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  baseDocBtnText: {
    fontSize: 11.5,
    fontWeight: "800",
  },
  previewHighlightBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
    marginBottom: 12,
  },
  previewBoxLabel: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  previewBoxBody: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  laporanToggleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  laporanToggleTitle: {
    fontSize: 12.5,
    fontWeight: "800",
  },
  laporanToggleSub: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  docModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  docModalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
    height: "84%",
  },
  docModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
  },
  docModalTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
  docModalSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  docModalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  docModalBody: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    padding: 8,
  },
  docModalCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    gap: 8,
  },
  docModalStateTitle: {
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  docModalStateText: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
  },
  docModalImage: {
    width: "100%",
    height: "100%",
  },
  docModalActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    marginTop: 6,
  },
  docModalActionText: {
    fontSize: 13,
    fontWeight: "700",
  },
  empBedaHariRow: {
    borderTopWidth: 1,
    paddingTop: 8,
  },
  webFeatureCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
  },
  webFeatureHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  webFeatureTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  webFeatureSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  buruhStepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    gap: 10,
  },
  buruhControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperInput: {
    width: 48,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    textAlign: "center",
    fontSize: 13.5,
    fontWeight: "700",
    paddingVertical: 0,
  },
  modeSegmentWrap: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  modeSegmentBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  modeSegmentText: {
    fontSize: 12,
    fontWeight: "700",
  },
  actionSplitRow: {
    flexDirection: "row",
    gap: 10,
  },
  btnExportSplit: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.input,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  btnExportSplitText: {
    fontSize: 12.5,
    fontWeight: "800",
    color: "#ffffff",
  },
  exportOverlayBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    zIndex: 50,
  },
  exportPickerModalCard: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  exportOptionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  exportOptionIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  exportOptionTitle: {
    fontSize: 13.5,
    fontWeight: "800",
  },
});
