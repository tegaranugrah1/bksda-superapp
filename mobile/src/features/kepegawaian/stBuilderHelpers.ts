/**
 * Shared pure helpers for Mobile ST Builder achieving functional parity with Web ST Builder
 * (PM / buruh tenaga lapangan, Web task types & diktum builder, Beda Hari, PLH, HTML lampiran).
 */

export interface BuilderEmployee {
  id: string;
  name: string;
  nama_lengkap?: string;
  nip: string;
  position?: string;
  jabatan?: string;
  department?: string;
  satuan_kerja?: string;
  pangkat_golongan?: string;
  is_pppk?: boolean;
  is_buruh?: boolean;
  kota_asal?: string;
  tanggal_mulai?: string | null;
  tanggal_selesai?: string | null;
  pivot?: {
    tanggal_mulai?: string | null;
    tanggal_selesai?: string | null;
  };
}

export interface BuilderTaskType {
  id: number;
  nama: string;
  kode: string;
  mode_lokasi: string;
  aturan_durasi: string;
  default_sertakan_laporan?: boolean;
  contoh_format?: string | null;
}

export interface BuilderStTemplate {
  id: number;
  name: string;
  code?: string | null;
  type: string;
  is_default?: boolean;
  default_signer_employee_id?: number | null;
  default_signer_name?: string | null;
  default_signer_nip?: string | null;
  menimbang?: { id: string; text: string }[];
  dasar?: { id: string; text: string }[];
  configuration?: {
    klasifikasi?: string;
    sumber_dana?: string;
    nomor_numbering_type?: "st_pattern" | "naskah_auto";
    default_jenis_tugas?: string;
    default_task_type_id?: number;
    default_sertakan_laporan?: boolean;
    default_mode_kegiatan?: "structured" | "manual";
    default_kegiatan?: string;
    tembusan_items?: { id?: string; text: string }[] | string[];
    untuk?: { id?: string; text: string }[] | string[];
  } | null;
}

export interface BuilderExpenseTemplate {
  id: number;
  code: string;
  name: string;
  dasar_text?: string | null;
  biaya_text: string;
}

export const DEFAULT_TASK_TYPES: BuilderTaskType[] = [
  {
    id: 1,
    nama: "Perjalanan Dinas Luar Wilayah",
    kode: "luar_wilayah",
    mode_lokasi: "luar_wilayah",
    aturan_durasi: "bebas",
    default_sertakan_laporan: true,
  },
  {
    id: 2,
    nama: "Perjalanan Dinas Dalam Kawasan / Wilayah",
    kode: "dalam_kawasan",
    mode_lokasi: "dalam_kawasan",
    aturan_durasi: "bebas",
    default_sertakan_laporan: true,
  },
  {
    id: 5,
    nama: "Pengawasan / Pemeriksaan Pekerjaan",
    kode: "jenis_kegiatan",
    mode_lokasi: "luar_wilayah",
    aturan_durasi: "bebas",
    default_sertakan_laporan: true,
  },
  {
    id: 3,
    nama: "Melaksanakan Kegiatan (1 Hari)",
    kode: "kegiatan_1_hari",
    mode_lokasi: "tempat_saja",
    aturan_durasi: "wajib_1_hari",
    default_sertakan_laporan: true,
  },
  {
    id: 4,
    nama: "Menugaskan Staf",
    kode: "menugaskan_staf",
    mode_lokasi: "tempat_saja",
    aturan_durasi: "bebas",
    default_sertakan_laporan: false,
  },
];

export const PM_ID_PREFIX = "pm-";

export function isBuruhEmployee(
  emp?: { id?: string | number; is_buruh?: boolean; nama_lengkap?: string; name?: string } | null
): boolean {
  if (!emp) return false;
  if (emp.is_buruh) return true;
  if (typeof emp.id === "string" && emp.id.startsWith(PM_ID_PREFIX)) return true;
  const name = emp.nama_lengkap || emp.name || "";
  return name.trim().toUpperCase() === "PM";
}

export function createPmEmployee(index: number): BuilderEmployee {
  return {
    id: `${PM_ID_PREFIX}${index + 1}`,
    nama_lengkap: "PM",
    name: "PM",
    nip: "",
    jabatan: "-",
    position: "-",
    is_buruh: true,
  };
}

export function syncEmployeesWithBuruhCount(
  currentEmployees: BuilderEmployee[],
  targetBuruhCount: number
): BuilderEmployee[] {
  const realEmployees = currentEmployees.filter((e) => !isBuruhEmployee(e));
  const count = Math.max(0, Math.min(100, targetBuruhCount));
  const buruhEntries: BuilderEmployee[] = [];
  for (let i = 0; i < count; i++) {
    buruhEntries.push(createPmEmployee(i));
  }
  return [...realEmployees, ...buruhEntries];
}

export function extractBuruhCount(employees: BuilderEmployee[]): number {
  return employees.filter(isBuruhEmployee).length;
}

export function getEmployeeCity(emp?: BuilderEmployee | null, fallback = "Samarinda"): string {
  const text = `${emp?.department || ""} ${emp?.satuan_kerja || ""} ${emp?.position || ""} ${emp?.jabatan || ""}`.toLowerCase();
  if (emp?.kota_asal?.trim()) return emp.kota_asal.trim();
  if (text.includes("seksi i ") || text.includes("seksi 1") || text.includes("wilayah i ") || text.includes("berau") || text.includes("skw i")) {
    return "Berau";
  }
  if (text.includes("seksi ii") || text.includes("seksi 2") || text.includes("wilayah ii") || text.includes("tenggarong") || text.includes("skw ii")) {
    return "Tenggarong";
  }
  if (text.includes("seksi iii") || text.includes("seksi 3") || text.includes("wilayah iii") || text.includes("balikpapan") || text.includes("skw iii")) {
    return "Balikpapan";
  }
  return fallback;
}

export function formatDateIndoFull(dateStr: string | null | undefined): string {
  if (!dateStr) return "...";
  try {
    const months = [
      "Januari", "Februari", "Maret", "April", "Mei", "Juni",
      "Juli", "Agustus", "September", "Oktober", "November", "Desember",
    ];
    const clean = String(dateStr).split("T")[0].trim();
    const parts = clean.split("-");
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d) && m >= 0 && m < 12) {
        return `${d} ${months[m]} ${y}`;
      }
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return dateStr || "...";
  }
}

export function formatNipIndo(nip: string | null | undefined): string {
  if (!nip) return "-";
  const cleaned = nip.replace(/\s/g, "");
  if (!cleaned) return "-";
  if (cleaned.length !== 18) return nip;
  return `${cleaned.substring(0, 8)} ${cleaned.substring(8, 14)} ${cleaned.substring(14, 15)} ${cleaned.substring(15)}`;
}

export function formatNipLabel(
  emp?: { nip?: string | null; is_pppk?: boolean; pangkat_golongan?: string | null } | null
): string {
  const cleanNip = String(emp?.nip || "").replace(/\s/g, "");
  const gol = String(emp?.pangkat_golongan || "").toLowerCase();
  const isPppk =
    Boolean(emp?.is_pppk) ||
    (cleanNip.length >= 14 && cleanNip.slice(12, 14) === "21") ||
    gol.includes("pppk") ||
    gol.startsWith("golongan ");
  return isPppk ? "NIPPPK." : "NIP.";
}

export function numberToWordsIndo(n: number): string {
  const words = [
    "nol", "satu", "dua", "tiga", "empat", "lima",
    "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas",
  ];
  if (n >= 0 && n <= 11) return words[n];
  if (n < 20) return `${words[n - 10]} belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return `${words[tens]} puluh${rem > 0 ? " " + words[rem] : ""}`;
  }
  return String(n);
}

export function calculateDaysBetween(startStr: string, endStr: string): number {
  if (!startStr) return 0;
  try {
    const d1 = new Date(startStr);
    const d2 = new Date(endStr || startStr);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 1;
    const diffTime = Math.abs(d2.getTime() - d1.getTime());
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  } catch {
    return 1;
  }
}

export function isSingleDayActivityPrefix(prefix: string): boolean {
  return prefix.includes("Melaksanakan Kegiatan") || prefix.includes("kegiatan_1_hari");
}

export function isDalamKawasanTask(jenisOrCode: string): boolean {
  if (!jenisOrCode) return false;
  const s = jenisOrCode.toLowerCase();
  return s === "dalam_kawasan" || s.includes("dalam kawasan");
}

export function isJenisKegiatanTask(jenisOrCode?: string | null, contohFormat?: string | null): boolean {
  if (contohFormat && /\{(untuk|jenis_kegiatan|paket)\}/i.test(contohFormat)) {
    return true;
  }
  if (!jenisOrCode) return false;
  const s = jenisOrCode.toLowerCase();
  return (
    s === "jenis_kegiatan" ||
    s.includes("pengawasan") ||
    s.includes("pemeriksaan pekerjaan")
  );
}

export function normalizeTaskTypeName(name?: string | null): string {
  if (!name) return "Perjalanan Dinas Luar Wilayah";
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes("pengawasan") || lower.includes("pemeriksaan pekerjaan") || lower === "jenis_kegiatan") {
    return "Pengawasan / Pemeriksaan Pekerjaan";
  }
  if (
    lower.includes("luar wilayah") ||
    lower.includes("lebih dari 1 hari") ||
    lower === "melaksanakan perjalanan dinas" ||
    lower === "perjalanan_dinas"
  ) {
    return "Perjalanan Dinas Luar Wilayah";
  }
  if (lower.includes("dalam kawasan")) {
    return "Perjalanan Dinas Dalam Kawasan / Wilayah";
  }
  if (lower.includes("melaksanakan kegiatan") || lower.includes("kegiatan_1_hari")) {
    return "Melaksanakan Kegiatan (1 Hari)";
  }
  if (lower.includes("menugaskan staf")) {
    return "Menugaskan Staf";
  }
  return trimmed;
}

export function cleanRepeatingLocations(text: string): string {
  if (!text) return "";
  return text.replace(/(\s+(?:di|pada)\s+[^,;]+?)(?:\1)+/gi, "$1");
}

export function cleanMelaksanakanKegiatanPrefix(text: string): string {
  if (!text) return "";
  let trimmed = text.trim();
  const patterns = [
    /^Melaksanakan\s+Perjalanan\s+Dinas\s+dari\s+.*?\s+ke\s+.*?\s+dalam\s+rangka\s+/i,
    /^Melaksanakan\s+Perjalanan\s+Dinas\s+dari\s+.*?\s+ke\s+.*?\s+untuk\s+/i,
    /^Melaksanakan\s+perjalanan\s+dinas\s+di\s+.*?\s+dalam\s+rangka\s+/i,
    /^Melaksanakan\s+Kegiatan\s+/i,
    /^Menugaskan\s+Staf\s*(?:untuk\s+)?/i,
  ];
  for (const pat of patterns) {
    while (pat.test(trimmed)) {
      trimmed = trimmed.replace(pat, "").trim();
    }
  }
  return cleanRepeatingLocations(trimmed);
}

const OFFICIAL_ACRONYMS = new Set([
  "BMN", "SKW", "TSL", "TWR", "KPG", "SPPD", "GPS", "BKSDA", "KSDAE", "KLHK",
  "UPT", "PEH", "ASN", "PNS", "PPNPN", "PPPK", "ATK", "DIPA", "SBM", "SIMAN", "SPD",
  "SP2D", "WRU", "SMART", "TN", "TWA", "SM", "CA", "SATS", "DN", "LN", "SATS-DN", "SATS-LN",
  "KPA", "PPK", "BPP", "BPK", "BKN", "SDM", "TU", "KPH", "KPHP", "KPHL", "BPKH",
  "KAK", "TOR", "PNBP", "SK", "SOP", "MOU", "PKS", "TIK", "IT", "BPJS", "SIMPEG", "SIASN",
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
]);

const ACRONYM_MAP = new Map(Array.from(OFFICIAL_ACRONYMS).map((a) => [a.toLowerCase(), a]));
const SPECIAL_WORDS = new Map([
  ["polhut", "Polhut"],
  ["kasubag", "Kasubag"],
  ["kasi", "Kasi"],
  ["kabalai", "Kabalai"],
  ["itjen", "Itjen"],
  ["gakkum", "Gakkum"],
  ["pj", "Pj"],
  ["plh", "Plh"],
  ["plt", "Plt"],
]);
const CONNECTORS = new Set([
  "dan", "atau", "serta", "dengan", "di", "ke", "dari", "pada", "dalam", "rangka",
  "untuk", "tentang", "oleh", "sebagai", "yang", "terhadap", "hingga", "sampai",
  "antar", "secara", "terkait",
]);

export function capitalizeOfficialText(text?: string | null): string {
  if (!text) return "";
  return text.replace(/([^\s\-\/,\.;:\(\)]+)/g, (word, _p1, offset) => {
    let prefix = "";
    let suffix = "";
    let core = word;
    while (core.startsWith("*")) {
      prefix += "*";
      core = core.slice(1);
    }
    while (core.endsWith("*")) {
      suffix += "*";
      core = core.slice(0, -1);
    }
    if (!core) return word;
    const lower = core.toLowerCase();
    if (ACRONYM_MAP.has(lower)) return prefix + ACRONYM_MAP.get(lower)! + suffix;
    if (SPECIAL_WORDS.has(lower)) return prefix + SPECIAL_WORDS.get(lower)! + suffix;
    if (offset > 0 && CONNECTORS.has(lower)) return prefix + lower + suffix;
    return prefix + core.charAt(0).toUpperCase() + core.slice(1).toLowerCase() + suffix;
  });
}

export function buildKegiatanDiktumText({
  modeLokasi,
  jenisTugas = "",
  kotaAsal = "",
  kotaTujuan = "",
  tempatSpesifik = "",
  namaKegiatanText = "",
  untukKegiatanText = "",
  contohFormat = null,
}: {
  modeLokasi?: string;
  jenisTugas?: string;
  kotaAsal?: string;
  kotaTujuan?: string;
  tempatSpesifik?: string;
  namaKegiatanText?: string;
  untukKegiatanText?: string;
  contohFormat?: string | null;
}): string {
  let effAsal = kotaAsal;
  let effTujuan = kotaTujuan;
  let effTempat = tempatSpesifik;
  let rawNama = namaKegiatanText;

  const fullMatch = rawNama
    .trim()
    .match(/^Melaksanakan\s+Perjalanan\s+Dinas\s+dari\s+(.+?)\s+ke\s+(.+?)\s+dalam\s+rangka\s+(.+)$/i);
  if (fullMatch) {
    if (!effAsal || effAsal === "Samarinda") effAsal = fullMatch[1].trim();
    if (!effTujuan) effTujuan = fullMatch[2].trim();
    let rest = fullMatch[3].trim().replace(/;$/, "");
    const diMatch = rest.match(/^(.*?)\s+di\s+([^,;]+)$/i);
    if (diMatch && !effTempat) {
      rest = diMatch[1].trim();
      effTempat = diMatch[2].trim();
    }
    rawNama = rest;
  }

  let cleanNama = cleanMelaksanakanKegiatanPrefix(rawNama);
  if (contohFormat && contohFormat.includes("{kegiatan}")) {
    const prefixBefore = contohFormat.split("{kegiatan}")[0]?.trim();
    if (prefixBefore && !prefixBefore.includes("{") && cleanNama.toLowerCase().startsWith(prefixBefore.toLowerCase())) {
      cleanNama = cleanNama.slice(prefixBefore.length).trim();
    }
  }
  for (let i = 0; i < 2; i++) {
    if (effTujuan.trim()) {
      const esc = effTujuan.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      cleanNama = cleanNama.replace(new RegExp(`\\s+di\\s+${esc}$`, "i"), "").trim();
    }
    if (effTempat.trim()) {
      const esc = effTempat.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      cleanNama = cleanNama.replace(new RegExp(`\\s+(?:pada|di)\\s+${esc}$`, "i"), "").trim();
    }
  }

  const isJenisKegiatan = isJenisKegiatanTask(jenisTugas, contohFormat);
  if (/^\{(paket|kegiatan|untuk|jenis_kegiatan)\}$/i.test(cleanNama.trim())) cleanNama = "";
  const cleanUntuk = /^\{(paket|kegiatan|untuk|jenis_kegiatan)\}$/i.test((untukKegiatanText || "").trim())
    ? ""
    : (untukKegiatanText || "").trim();

  const capAsal = capitalizeOfficialText(effAsal.trim()) || "...";
  const capTujuan = capitalizeOfficialText(effTujuan.trim()) || "...";
  const capKota = capitalizeOfficialText((effTujuan || effAsal || "").trim()) || "...";
  const capTempat = capitalizeOfficialText(effTempat.trim());
  const capNama = capitalizeOfficialText(cleanNama);
  const capUntuk = capitalizeOfficialText(cleanUntuk);

  if (contohFormat && contohFormat.trim() && /\{(asal|tujuan|kota|tempat|kegiatan|untuk|jenis_kegiatan|paket)\}/i.test(contohFormat)) {
    let untukVal = capUntuk;
    let kegiatanVal = capNama || "...";
    if (isJenisKegiatan && !untukVal && cleanNama) {
      const match = cleanNama.match(/^(?:untuk\s+)?(.*?)\s+dalam\s+rangka\s+(.*)$/i);
      if (match) {
        untukVal = capitalizeOfficialText(match[1].trim());
        kegiatanVal = capitalizeOfficialText(match[2].trim()) || "...";
      } else {
        untukVal = "Pengawasan Pekerjaan Konstruksi";
      }
    }
    let built = contohFormat.trim().replace(/[;,.]$/, "")
      .replace(/\{asal\}/gi, capAsal)
      .replace(/\{tujuan\}/gi, capTujuan)
      .replace(/\{kota\}/gi, capKota);
    if (/\{paket\}/i.test(contohFormat)) {
      built = built
        .replace(/\{(untuk|jenis_kegiatan|kegiatan)\}/gi, untukVal || "Pengawasan Pekerjaan Konstruksi")
        .replace(/\{paket\}/gi, kegiatanVal);
    } else {
      built = built
        .replace(/\{(untuk|jenis_kegiatan)\}/gi, untukVal || "Pengawasan Pekerjaan Konstruksi")
        .replace(/\{kegiatan\}/gi, kegiatanVal);
    }
    built = capTempat
      ? built.replace(/\{tempat\}/gi, capTempat)
      : built.replace(/(?:\s+(?:di|pada))?\s*\{tempat\}/gi, "");
    return cleanRepeatingLocations(built.replace(/\s+/g, " ").trim());
  }

  const isDalamKawasan = !isJenisKegiatan && (modeLokasi === "dalam_kawasan" || isDalamKawasanTask(jenisTugas));
  const isMelaksanakanKegiatan =
    !isJenisKegiatan && !isDalamKawasan && isSingleDayActivityPrefix(jenisTugas);
  const isMenugaskanStafExplicit =
    !isJenisKegiatan && !isDalamKawasan && !isMelaksanakanKegiatan && jenisTugas.toLowerCase().includes("menugaskan staf");
  const isLuarWilayah =
    !isJenisKegiatan &&
    !isDalamKawasan &&
    !isMelaksanakanKegiatan &&
    !isMenugaskanStafExplicit &&
    (modeLokasi === "luar_wilayah" ||
      jenisTugas.toLowerCase().includes("perjalanan dinas") ||
      jenisTugas.toLowerCase().includes("luar wilayah") ||
      (Boolean(effAsal.trim()) && Boolean(effTujuan.trim())));

  if (isJenisKegiatan) {
    let kegiatan = capUntuk;
    let paket = capNama;
    if (!kegiatan) {
      const match = cleanNama.match(/^(?:untuk\s+)?(.*?)\s+dalam\s+rangka\s+(.*)$/i);
      if (match) {
        kegiatan = capitalizeOfficialText(match[1].trim());
        paket = capitalizeOfficialText(match[2].trim());
      } else {
        kegiatan = "Pengawasan Pekerjaan Konstruksi";
      }
    }
    const spesifik = capTempat ? ` di ${capTempat}` : "";
    const paketStr = paket ? ` dalam rangka ${paket}` : "";
    return `Melaksanakan Perjalanan Dinas dari ${capAsal} ke ${capTujuan} untuk ${kegiatan}${paketStr}${spesifik}`;
  }
  if (isDalamKawasan) {
    return `Melaksanakan Perjalanan Dinas di ${capKota} dalam rangka ${capNama || "..."}${capTempat ? ` di ${capTempat}` : ""}`;
  }
  if (isLuarWilayah) {
    return `Melaksanakan Perjalanan Dinas dari ${capAsal} ke ${capTujuan}${capNama ? ` dalam rangka ${capNama}` : ""}${capTempat ? ` di ${capTempat}` : ""}`;
  }
  if (isMelaksanakanKegiatan) {
    return `Melaksanakan Kegiatan ${capNama || "..."}${capTempat ? ` pada ${capTempat}` : ""}${effTujuan.trim() ? ` di ${capTujuan}` : ""}`;
  }
  return `Menugaskan Staf untuk ${capNama || "..."}${capTempat ? ` pada ${capTempat}` : ""}${effTujuan.trim() ? ` di ${capTujuan}` : ""}`;
}

export function parseActivityFromMaksudTujuan(maksudTujuanRaw: string) {
  if (!maksudTujuanRaw) {
    return {
      line1: "",
      additionalLines: [] as string[],
      namaKegiatan: "",
      untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
      kotaAsal: "Samarinda",
      kotaTujuan: "",
      tempatSpesifik: "",
      activityPrefix: "Perjalanan Dinas Luar Wilayah",
    };
  }
  const lines = maksudTujuanRaw.split("\n").map((l) => l.trim()).filter(Boolean);
  const line1 = lines[0] || "";
  const additionalLines = lines.slice(1);
  const cleaned = line1.replace(/,?\s*selama\s+.*$/i, "").replace(/[;,.]$/, "").trim();

  const jkMatch = cleaned.match(/^.*?\bdari\s+(.*?)\s+ke\s+(.*?)\s+untuk\s+(.*?)\s+dalam\s+rangka\s+(.*)/i);
  if (jkMatch) {
    const rest = jkMatch[4].trim();
    const diMatch = rest.match(/(.*)\s+di\s+([^,;]+)$/i);
    return {
      line1,
      additionalLines,
      kotaAsal: jkMatch[1].trim(),
      kotaTujuan: jkMatch[2].trim(),
      untukKegiatan: jkMatch[3].trim(),
      namaKegiatan: diMatch ? diMatch[1].trim() : rest.replace(/[;,.]$/, "").trim(),
      tempatSpesifik: diMatch ? diMatch[2].trim() : "",
      activityPrefix: "Pengawasan / Pemeriksaan Pekerjaan",
    };
  }

  const pdMatch = cleaned.match(/^(?:Melaksanakan[.\s]+)?Perjalanan\s+Dinas\s+dari\s+(.*?)\s+ke\s+(.*?)\s+dalam\s+rangka\s+(.*)/i);
  if (pdMatch) {
    const rest = pdMatch[3].trim();
    const diMatch = rest.match(/(.*)\s+di\s+([^,;]+)$/i);
    return {
      line1,
      additionalLines,
      kotaAsal: pdMatch[1].trim(),
      kotaTujuan: pdMatch[2].trim(),
      untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
      namaKegiatan: diMatch ? diMatch[1].trim() : rest.replace(/[;,.]$/, "").trim(),
      tempatSpesifik: diMatch ? diMatch[2].trim() : "",
      activityPrefix: "Perjalanan Dinas Luar Wilayah",
    };
  }

  const kawMatch = cleaned.match(/^(?:Melaksanakan\s+)?perjalanan\s+dinas\s+di\s+(.*?)\s+dalam\s+rangka\s+(.*)/i);
  if (kawMatch) {
    const rest = kawMatch[2].trim();
    const diMatch = rest.match(/(.*)\s+di\s+([^,;]+)$/i);
    return {
      line1,
      additionalLines,
      kotaAsal: "",
      kotaTujuan: kawMatch[1].trim(),
      untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
      namaKegiatan: diMatch ? diMatch[1].trim() : rest.replace(/[;,.]$/, "").trim(),
      tempatSpesifik: diMatch ? diMatch[2].trim() : "",
      activityPrefix: "Perjalanan Dinas Dalam Kawasan / Wilayah",
    };
  }

  const mkMatch = cleaned.match(/^Melaksanakan\s+Kegiatan\s+(.*)/i);
  if (mkMatch) {
    let rest = mkMatch[1].trim();
    const diMatch = rest.match(/(.*)\s+di\s+([^,;]+)$/i);
    const kotaTujuan = diMatch ? diMatch[2].trim() : "";
    if (diMatch) rest = diMatch[1].trim();
    const padaMatch = rest.match(/(.*)\s+pada\s+([^,;]+)$/i);
    return {
      line1,
      additionalLines,
      kotaAsal: "",
      kotaTujuan,
      untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
      namaKegiatan: (padaMatch ? padaMatch[1] : rest).replace(/[;,.]$/, "").trim(),
      tempatSpesifik: padaMatch ? padaMatch[2].trim() : "",
      activityPrefix: "Melaksanakan Kegiatan (1 Hari)",
    };
  }

  const msMatch = cleaned.match(/^Menugaskan\s+Staf\s*(?:untuk\s+)?(.*)/i);
  if (msMatch) {
    let rest = msMatch[1].trim();
    const diMatch = rest.match(/(.*)\s+di\s+([^,;]+)$/i);
    const kotaTujuan = diMatch ? diMatch[2].trim() : "";
    if (diMatch) rest = diMatch[1].trim();
    const padaMatch = rest.match(/(.*)\s+pada\s+([^,;]+)$/i);
    return {
      line1,
      additionalLines,
      kotaAsal: "",
      kotaTujuan,
      untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
      namaKegiatan: (padaMatch ? padaMatch[1] : rest).replace(/[;,.]$/, "").trim(),
      tempatSpesifik: padaMatch ? padaMatch[2].trim() : "",
      activityPrefix: "Menugaskan Staf",
    };
  }

  return {
    line1,
    additionalLines,
    namaKegiatan: cleaned,
    untukKegiatan: "Pengawasan Pekerjaan Konstruksi",
    kotaAsal: "Samarinda",
    kotaTujuan: "",
    tempatSpesifik: "",
    activityPrefix: "Perjalanan Dinas Luar Wilayah",
  };
}

// --- PLH Helpers ---
export type PlhTargetRole = "kasubbag_tu" | "seksi_1" | "seksi_2" | "seksi_3" | "custom";

export const PLH_KASUBBAG_TU_TITLE =
  "Kepala Subbagian Tata Usaha Balai Konservasi Sumber Daya Alam Kalimantan Timur";

export const DEFAULT_PLH_PRINSIP_TEXT =
  "Melaksanakan tugas tersebut dengan penuh tanggung jawab sesuai prinsip tata kelola yang baik.";

export const PLH_TARGET_OPTIONS: {
  id: PlhTargetRole;
  label: string;
  shortLabel: string;
  pejabatTitle: string;
  defaultLocation: string;
  wilayah: string;
}[] = [
  {
    id: "kasubbag_tu",
    label: "Kepala Subbagian Tata Usaha",
    shortLabel: "Kasubbag TU",
    pejabatTitle: PLH_KASUBBAG_TU_TITLE,
    defaultLocation: "Samarinda",
    wilayah: "Balai Samarinda",
  },
  {
    id: "seksi_1",
    label: "Kepala Seksi KSDA Wilayah I (Berau)",
    shortLabel: "Kasi Wilayah I",
    pejabatTitle: "Kepala Seksi Konservasi Sumber Daya Alam Wilayah I",
    defaultLocation: "Wilayah I Berau",
    wilayah: "I",
  },
  {
    id: "seksi_2",
    label: "Kepala Seksi KSDA Wilayah II (Tenggarong)",
    shortLabel: "Kasi Wilayah II",
    pejabatTitle: "Kepala Seksi Konservasi Sumber Daya Alam Wilayah II",
    defaultLocation: "Wilayah II Tenggarong",
    wilayah: "II",
  },
  {
    id: "seksi_3",
    label: "Kepala Seksi KSDA Wilayah III (Balikpapan)",
    shortLabel: "Kasi Wilayah III",
    pejabatTitle: "Kepala Seksi Konservasi Sumber Daya Alam Wilayah III",
    defaultLocation: "Wilayah III Balikpapan",
    wilayah: "III",
  },
];

export function isKasubbagTuPosition(text?: string | null): boolean {
  const s = (text || "").toLowerCase();
  return (
    s.includes("kepala subbagian tata usaha") ||
    s.includes("subbagian tata usaha") ||
    s.includes("kasubag tu") ||
    s.includes("kasubbag tu")
  );
}

export function detectPlhTargetRole(positionOrDept?: string | null): PlhTargetRole {
  const s = (positionOrDept || "").toLowerCase();
  if (isKasubbagTuPosition(s)) return "kasubbag_tu";
  if (s.includes("wilayah i ") || s.includes("wilayah 1") || s.includes("berau")) return "seksi_1";
  if (s.includes("wilayah ii ") || s.includes("wilayah 2") || s.includes("tenggarong")) return "seksi_2";
  if (s.includes("wilayah iii ") || s.includes("wilayah 3") || s.includes("balikpapan")) return "seksi_3";
  return "seksi_1";
}

export function getPlhTargetOption(role: PlhTargetRole) {
  return PLH_TARGET_OPTIONS.find((opt) => opt.id === role) || PLH_TARGET_OPTIONS[0];
}

export function replacePlhAllPlaceholders(
  text: string,
  context: {
    targetRole?: PlhTargetRole;
    pejabatTitle?: string | null;
    wilayah?: string | null;
    kegiatanKasi?: string | null;
    nomorInduk?: string | null;
    tanggalInduk?: string | null;
  }
): string {
  if (!text) return "";
  let result = text;
  const isKasubbag = context.targetRole === "kasubbag_tu" || isKasubbagTuPosition(context.pejabatTitle);
  const activePejabatTitle =
    context.pejabatTitle?.trim() ||
    (isKasubbag ? PLH_KASUBBAG_TU_TITLE : `Kepala Seksi Konservasi Sumber Daya Alam Wilayah ${context.wilayah?.trim() || "..."}`);

  for (const ph of ["{pejabat_struktural}", "{pejabat struktural}", "{jabatan_pejabat}", "{jabatan pejabat}", "{pejabat}"]) {
    result = result.split(ph).join(activePejabatTitle);
  }
  if (isKasubbag) {
    result = result.replace(/Kepala\s+Seksi\s+(?:Konservasi\s+Sumber\s+Daya\s+Alam|KSDA)\s+Wilayah\s+\{wilayah\}/gi, PLH_KASUBBAG_TU_TITLE);
  }
  result = result.split("{wilayah}").join(context.wilayah?.trim() || "...");
  const cleanKeg = (context.kegiatanKasi || "...").replace(/[;.\s]+$/, "").trim() || "...";
  for (const ph of ["{kegiatan_pejabat}", "{kegiatan pejabat}", "{kegiatan Kepala Seksi}", "{kegiatan_kasi}", "{kegiatan kasubbag}", "{kegiatan_kasubbag}"]) {
    result = result.split(ph).join(cleanKeg);
  }
  for (const ph of ["{nomor surat induk}", "{nomor_st_induk}", "{nomor_surat_induk}"]) {
    result = result.split(ph).join(context.nomorInduk?.trim() || "...");
  }
  for (const ph of ["{tanggal surat induk}", "{tanggal_st_induk}", "{tanggal_surat_induk}"]) {
    result = result.split(ph).join(context.tanggalInduk?.trim() || "...");
  }
  return result;
}

// --- Lampiran Beda Hari Page 2 HTML Builder ---
function formatLampiranDateRangeHtml(mulai?: string, selesai?: string): string {
  if (!mulai && !selesai) return "...";
  const s = mulai || selesai || "";
  const e = selesai || mulai || "";
  if (s === e) return formatDateIndoFull(s);
  return `${formatDateIndoFull(s)}<br/>s/d ${formatDateIndoFull(e)}`;
}

export function buildLampiranBedaHariHtml(params: {
  nomorSurat: string;
  tanggalDokumen: string;
  judulLampiran: string;
  selectedEmployees: BuilderEmployee[];
  employeeDates: Record<string, { mulai: string; selesai: string }>;
  employeeDepartures: Record<string, string>;
  showDepartureColumn: boolean;
  defaultMulai: string;
  defaultSelesai: string;
  defaultKotaAsal: string;
  ttdNama: string;
  ttdNip: string;
}): string {
  const rowsHtml =
    params.selectedEmployees.length === 0
      ? `<tr><td colspan="${params.showDepartureColumn ? 5 : 4}" style="border:1px solid #000;padding:6px;text-align:center;font-style:italic;color:#777;">( Belum ada pegawai dipilih )</td></tr>`
      : params.selectedEmployees
          .map((emp, idx) => {
            const range = params.employeeDates[String(emp.id)] || {
              mulai: params.defaultMulai,
              selesai: params.defaultSelesai,
            };
            const isBuruh = isBuruhEmployee(emp);
            const empName = emp.nama_lengkap || emp.name || "-";
            const empNip = !isBuruh && emp.nip ? `${formatNipLabel(emp)} ${formatNipIndo(emp.nip)}` : "";
            const departure =
              params.employeeDepartures[String(emp.id)] ||
              getEmployeeCity(emp, params.defaultKotaAsal || "Samarinda");
            return `
              <tr>
                <td style="border:1px solid #000;padding:4px 5px;text-align:center;">${idx + 1}.</td>
                <td style="border:1px solid #000;padding:4px 5px;">
                  <b>${empName}</b>${empNip ? `<br/><span style="white-space:nowrap;">${empNip}</span>` : ""}
                </td>
                <td style="border:1px solid #000;padding:4px 5px;">${emp.jabatan || emp.position || "-"}</td>
                ${params.showDepartureColumn ? `<td style="border:1px solid #000;padding:4px 5px;text-align:center;">${departure}</td>` : ""}
                <td style="border:1px solid #000;padding:4px 5px;text-align:center;font-size:10pt;">${formatLampiranDateRangeHtml(range.mulai, range.selesai)}</td>
              </tr>`;
          })
          .join("");

  return `
    </div></div>
    <div class="page-wrapper"><div class="page-card page-break">
      <div style="margin-left: 7.3cm; margin-bottom: 12px;">
        <p style="margin: 0;">Lampiran Surat Tugas Kepala Balai</p>
        <table style="border-collapse: collapse; margin-top: 2px;">
          <tr><td style="width:60px;padding:1px 12px 1px 0;">Nomor</td><td>:</td><td style="padding-left:8px;">${params.nomorSurat}</td></tr>
          <tr><td style="padding:1px 12px 1px 0;">Tanggal</td><td>:</td><td style="padding-left:8px;">${formatDateIndoFull(params.tanggalDokumen)}</td></tr>
        </table>
      </div>
      <p style="text-align:center;font-weight:bold;font-size:12pt;margin:0 0 10px;">${params.judulLampiran || "DAFTAR PEGAWAI MENGIKUTI PATROLI"}</p>
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5pt;">
        <thead>
          <tr>
            <th style="border:1px solid #000;padding:4px 5px;width:6%;text-align:center;">No.</th>
            <th style="border:1px solid #000;padding:4px 5px;width:${params.showDepartureColumn ? "31%" : "40%"};text-align:center;">Nama / NIP / NIPPPK</th>
            <th style="border:1px solid #000;padding:4px 5px;width:${params.showDepartureColumn ? "23%" : "28%"};text-align:center;">Jabatan</th>
            ${params.showDepartureColumn ? `<th style="border:1px solid #000;padding:4px 5px;width:20%;text-align:center;">Tempat Keberangkatan</th>` : ""}
            <th style="border:1px solid #000;padding:4px 5px;width:${params.showDepartureColumn ? "20%" : "26%"};text-align:center;">Tanggal</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="sig-box" style="margin-top:28px;">
        <div class="sig-inner">
          <div class="sig-text">Kepala Balai,</div>
          <div class="ttd-placeholder">\${ttd_pengirim}</div>
          <div class="sig-name">${params.ttdNama}</div>
          <div class="sig-nip">NIP. ${params.ttdNip}</div>
        </div>
      </div>
  `;
}

// --- Filename & Official Microsoft Word (.doc MHTML) Builders ---
function sanitizeFilenamePart(text: string, maxLen = 40): string {
  if (!text) return "Surat";
  const cleaned = text
    .replace(/[\r\n\t]/g, " ")
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/[^a-zA-Z0-9_\-.\s]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, maxLen);
  return cleaned || "Surat";
}

export function buildSuratTugasFilename(
  stNumber: string,
  namaKegiatan: string,
  ext: "doc" | "pdf"
): string {
  const safeNumber = sanitizeFilenamePart(stNumber || "DRAFT", 25);
  const safeKegiatan = sanitizeFilenamePart(namaKegiatan || "ST", 45);
  const safeExt = ext === "pdf" ? "pdf" : "doc";
  return `ST_${safeNumber}_${safeKegiatan}.${safeExt}`;
}

function escapeWordHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const SAFE_WORD_DATA_IMG = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i;

export function buildOfficialBksdaSuratTugasWordMhtml(params: {
  headerImageDataUrl: string;
  nomorSurat: string;
  kotaDokumen: string;
  tanggalDokumen: string;
  ttdNama: string;
  ttdNip: string;
  selectedEmployees: BuilderEmployee[];
  menimbangItems: { id?: string; text: string }[];
  dasarItems: { id?: string; text: string }[];
  untukItems: { id?: string; text: string }[];
  tembusanItems: ({ id?: string; text: string } | string)[];
  isBedaHariTemplate?: boolean;
  judulLampiranBedaHari?: string;
  employeeDates?: Record<string, { mulai: string; selesai: string }>;
  employeeDepartures?: Record<string, string>;
  showDepartureColumn?: boolean;
  defaultMulai?: string;
  defaultSelesai?: string;
  defaultKotaAsal?: string;
}): string {
  const kopImgHtml = SAFE_WORD_DATA_IMG.test(params.headerImageDataUrl.trim())
    ? `<img src="${escapeWordHtml(params.headerImageDataUrl.trim())}" alt="Kop Surat" width="716" style="width: 189.4mm; max-width: 189.4mm; height: auto; display: block;">`
    : "";

  const menimbangRows = params.menimbangItems
    .map(
      (m, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: 1px 0;">${String.fromCharCode(97 + idx)}.</td>
        <td style="vertical-align: top; padding: 1px 0; text-align: justify;">${escapeWordHtml(m.text || "...")}</td>
      </tr>`
    )
    .join("");

  const dasarRows = params.dasarItems
    .map(
      (d, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: 1px 0;">${idx + 1}.</td>
        <td style="vertical-align: top; padding: 1px 0; text-align: justify;">${escapeWordHtml(d.text || "...")}</td>
      </tr>`
    )
    .join("");

  const personnelRows = params.isBedaHariTemplate
    ? `<tr><td style="padding: 1px 0;">Daftar nama terlampir.</td></tr>`
    : params.selectedEmployees
        .map((p, idx) => {
          const isBuruh = isBuruhEmployee(p);
          const namaVal = isBuruh ? "PM" : p.nama_lengkap || p.name || "-";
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
              <td style="font-weight: bold; padding: 1px 0;">${escapeWordHtml(namaVal)}</td>
            </tr>
            <tr>
              <td style="padding: 1px 0;">NIP</td>
              <td style="padding: 1px 0;">:</td>
              <td style="padding: 1px 0;">${escapeWordHtml(nipVal)}</td>
            </tr>
            <tr>
              <td style="padding: 1px 0;">Jabatan</td>
              <td style="padding: 1px 0;">:</td>
              <td style="padding: 1px 0;">${escapeWordHtml(jabVal)}</td>
            </tr>
          </table>
        </td>
      </tr>`;
        })
        .join("");

  const untukRows = params.untukItems
    .map(
      (u, idx) => `
      <tr>
        <td style="width: 24px; vertical-align: top; padding: 1px 0;">${idx + 1}.</td>
        <td style="vertical-align: top; padding: 1px 0; text-align: justify;">${escapeWordHtml(u.text || "...")}</td>
      </tr>`
    )
    .join("");

  const listTembusan = params.tembusanItems
    .map((t) => (typeof t === "string" ? t : t.text || "").trim())
    .filter(Boolean);
  const tembusanHtml =
    listTembusan.length > 0
      ? `<div style="font-size: 10pt; font-weight: normal; color: #000000;">
          <p style="margin: 0 0 4px;">Tembusan:</p>
          <table style="border-collapse: collapse; width: 100%;">
            ${listTembusan
              .map(
                (t, idx) => `<tr>${listTembusan.length > 1 ? `<td style="width: 20px; vertical-align: top; padding: 1px 0;">${idx + 1}.</td>` : ""}<td style="vertical-align: top; padding: 1px 0;">${escapeWordHtml(t)}</td></tr>`
              )
              .join("")}
          </table>
        </div>`
      : "&nbsp;";

  const sigBlockHtml = `
    <div style="text-align: left;">
      <p style="margin: 0; font-size: 11pt;">${escapeWordHtml(params.kotaDokumen || params.defaultKotaAsal || "Samarinda")}, ${escapeWordHtml(formatDateIndoFull(params.tanggalDokumen))}</p>
      <p style="margin: 0; font-size: 11pt;">Kepala Balai,</p>
      <p style="margin: 45pt 0 45pt 35pt; color: #94a3b8; font-size: 9pt; font-family: 'Bookman Old Style', serif;">\${ttd_pengirim}</p>
      <p style="margin: 0; font-weight: bold; font-size: 11pt;">${escapeWordHtml(params.ttdNama)}</p>
      <p style="margin: 2px 0 0; font-size: 10pt;">NIP. ${escapeWordHtml(params.ttdNip)}</p>
    </div>`;

  let lampiranSection = "";
  if (params.isBedaHariTemplate) {
    const showDep = Boolean(params.showDepartureColumn);
    const empDates = params.employeeDates || {};
    const empDeps = params.employeeDepartures || {};
    const lampiranRows =
      params.selectedEmployees.length === 0
        ? `<tr><td colspan="${showDep ? 5 : 4}" style="border:1px solid #000;padding:6px;text-align:center;font-style:italic;color:#777;">( Belum ada pegawai dipilih )</td></tr>`
        : params.selectedEmployees
            .map((emp, idx) => {
              const r = empDates[String(emp.id)] || {
                mulai: params.defaultMulai || "",
                selesai: params.defaultSelesai || "",
              };
              const isBuruh = isBuruhEmployee(emp);
              const empName = emp.nama_lengkap || emp.name || "-";
              const empNip = !isBuruh && emp.nip ? `${formatNipLabel(emp)} ${formatNipIndo(emp.nip)}` : "";
              const dep =
                empDeps[String(emp.id)] ||
                getEmployeeCity(emp, params.defaultKotaAsal || "Samarinda");
              const dateRange =
                !r.mulai && !r.selesai
                  ? "..."
                  : (r.mulai || r.selesai) === (r.selesai || r.mulai)
                  ? escapeWordHtml(formatDateIndoFull(r.mulai || r.selesai))
                  : `${escapeWordHtml(formatDateIndoFull(r.mulai))}<br/>s/d ${escapeWordHtml(formatDateIndoFull(r.selesai))}`;
              return `
                <tr>
                  <td style="border:1px solid #000;padding:4px 5px;text-align:center;">${idx + 1}.</td>
                  <td style="border:1px solid #000;padding:4px 5px;"><b>${escapeWordHtml(empName)}</b>${empNip ? `<br/>${escapeWordHtml(empNip)}` : ""}</td>
                  <td style="border:1px solid #000;padding:4px 5px;">${escapeWordHtml(emp.jabatan || emp.position || "-")}</td>
                  ${showDep ? `<td style="border:1px solid #000;padding:4px 5px;text-align:center;">${escapeWordHtml(dep)}</td>` : ""}
                  <td style="border:1px solid #000;padding:4px 5px;text-align:center;font-size:10pt;">${dateRange}</td>
                </tr>`;
            })
            .join("");

    lampiranSection = `
      <br clear="all" style="page-break-before: always; mso-break-type: section-break;" />
      <div class="st-lampiran-page-wrapper">
        <div class="st-lampiran-page">
          <div style="margin-left: 7.3cm; margin-bottom: 12px;">
            <p style="margin: 0;">Lampiran Surat Tugas Kepala Balai</p>
            <table style="border-collapse: collapse; margin-top: 2px;">
              <tr><td style="width:60px;padding:1px 12px 1px 0;">Nomor</td><td>:</td><td style="padding-left:8px;">${escapeWordHtml(params.nomorSurat)}</td></tr>
              <tr><td style="padding:1px 12px 1px 0;">Tanggal</td><td>:</td><td style="padding-left:8px;">${escapeWordHtml(formatDateIndoFull(params.tanggalDokumen))}</td></tr>
            </table>
          </div>
          <p style="text-align:center;font-weight:bold;font-size:12pt;margin:0 0 10px;">${escapeWordHtml(params.judulLampiranBedaHari || "DAFTAR PEGAWAI MENGIKUTI PATROLI")}</p>
          <table class="lampiran-table">
            <thead>
              <tr>
                <th style="width:6%;text-align:center;">No.</th>
                <th style="width:${showDep ? "31%" : "40%"};text-align:center;">Nama / NIP / NIPPPK</th>
                <th style="width:${showDep ? "23%" : "28%"};text-align:center;">Jabatan</th>
                ${showDep ? `<th style="width:20%;text-align:center;">Tempat Keberangkatan</th>` : ""}
                <th style="width:${showDep ? "20%" : "26%"};text-align:center;">Tanggal</th>
              </tr>
            </thead>
            <tbody>${lampiranRows}</tbody>
          </table>
          <table style="width: 100%; border: none; border-collapse: collapse; margin-top: 14pt; table-layout: fixed;">
            <tr style="border: none;">
              <td style="width: 42%; vertical-align: top; border: none; padding: 0;">&nbsp;</td>
              <td style="width: 58%; vertical-align: top; text-align: left; border: none; padding: 26pt 0 0 10pt;">
                <p style="margin: 0; font-size: 11pt;">Kepala Balai,</p>
                <p style="margin: 45pt 0 45pt 35pt; color: #94a3b8; font-size: 9pt; font-family: 'Bookman Old Style', serif;">\${ttd_pengirim}</p>
                <p style="margin: 0; font-weight: bold; font-size: 11pt;">${escapeWordHtml(params.ttdNama)}</p>
                <p style="margin: 2px 0 0; font-size: 10pt;">NIP. ${escapeWordHtml(params.ttdNip)}</p>
              </td>
            </tr>
          </table>
        </div>
      </div>`;
  }

  const docTitle = buildSuratTugasFilename(params.nomorSurat, "Surat_Tugas", "doc").replace(/\.doc$/, "");
  const boundary = "----=_NextPart_SuratTugas_BKSDA";
  const bodyContentHtml = `
    <div style="text-align: center; margin: 12px 0;">
      <p style="font-size: 11pt; font-weight: bold; margin: 0 0 2px; text-transform: uppercase; letter-spacing: 1px;">SURAT TUGAS</p>
      <p style="font-size: 11pt; margin: 0;">Nomor : ${escapeWordHtml(params.nomorSurat)}</p>
    </div>
    <p style="text-align: center; font-weight: bold; margin: 12px 0 4px;">KEPALA BALAI,</p>
    <table>
      <tr>
        <td style="width: 110px;">Menimbang</td>
        <td style="width: 12px;">:</td>
        <td><table style="width: 100%; border-collapse: collapse;">${menimbangRows}</table></td>
      </tr>
    </table>
    <table>
      <tr>
        <td style="width: 110px;">Dasar</td>
        <td style="width: 12px;">:</td>
        <td><table style="width: 100%; border-collapse: collapse;">${dasarRows}</table></td>
      </tr>
    </table>
    <p style="text-align: center; font-weight: bold; margin: 12px 0 4px;">MEMBERI TUGAS,</p>
    <table>
      <tr>
        <td style="width: 110px;">Kepada</td>
        <td style="width: 12px;">:</td>
        <td><table style="width: 100%; border-collapse: collapse;">${personnelRows}</table></td>
      </tr>
    </table>
    <table>
      <tr>
        <td style="width: 110px;">Untuk</td>
        <td style="width: 12px;">:</td>
        <td><table style="width: 100%; border-collapse: collapse;">${untukRows}</table></td>
      </tr>
    </table>
    <p style="margin: 16px 0 0; text-align: justify; font-size: 11pt;">Demikian untuk dilaksanakan dengan penuh tanggung jawab.</p>
    <table style="width: 100%; border: none; border-collapse: collapse; margin-top: 14pt; table-layout: fixed;">
      <tr style="border: none;">
        <td style="width: 42%; vertical-align: top; border: none; padding: 0 10pt 0 0;">${tembusanHtml}</td>
        <td style="width: 58%; vertical-align: top; text-align: left; border: none; padding: 0 0 0 10pt;">${sigBlockHtml}</td>
      </tr>
    </table>
    ${lampiranSection}
  `;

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
  <title>${escapeWordHtml(docTitle)}</title>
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
    body {
      font-family: 'Bookman Old Style', 'Times New Roman', serif;
      font-size: 11pt;
      line-height: 1.25;
      color: #000000;
      text-align: justify;
      background: #ffffff;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-bottom: 0.3rem;
    }
    td, th {
      vertical-align: top;
      padding: 2px 0;
      font-size: 11pt;
    }
    .lampiran-table {
      border-collapse: collapse;
      width: 100%;
    }
    .lampiran-table th, .lampiran-table td {
      border: 1px solid #000000;
      padding: 4px 6px;
      font-size: 10.5pt;
      vertical-align: middle;
    }
  </style>
</head>
<body>
  <div class="Section1">
    ${bodyContentHtml}
  </div>
</body>
</html>

--${boundary}
Content-Location: file:///C:/header.htm
Content-Type: text/html; charset="utf-8"

<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
  <meta charset="utf-8">
  <style>
    p.MsoHeader { margin: 0; text-align: center; }
  </style>
</head>
<body>
  <div style="mso-element:header" id="fh1">
    <p class="MsoHeader" style="margin: 0 0 0 -25.5pt; padding: 0; text-align: left;">
      ${kopImgHtml}
    </p>
  </div>
  <div style="mso-element:header" id="h1">
    <p class="MsoHeader">&nbsp;</p>
  </div>
</body>
</html>

--${boundary}--
`;
}
