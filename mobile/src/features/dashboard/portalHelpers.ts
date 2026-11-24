import type { ThemeColors } from "@/theme/ThemeContext";

export type ToneKey = "accent" | "info" | "warning" | "success" | "danger" | "neutral";

export interface PortalThemePalette extends ThemeColors {
  divider: string;
  primaryDark: string;
  softAccent: string;
  headerText: string;
  headerSubText: string;
  headerMutedText: string;
  headerControlBg: string;
  headerControlBorder: string;
}

/** Centralized Soft Forest Rounded Workspace palette (DESIGN.md, WCAG AA verified). */
export const PORTAL_SOFT_FOREST_COLORS: Record<"light" | "dark", PortalThemePalette> = {
  light: {
    bgDark: "#F5F7F4",
    bgSurface: "#FFFFFF",
    cardBg: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#EDF0EB",
    softAccent: "#E5EEE3",
    headerBg: "#DCE9DF",
    headerBorder: "#E0E6DE",
    glassBorder: "#E0E6DE",
    divider: "#EDF0EB",
    borderControl: "#B8C5B8",
    textDark: "#202923",
    textSecondary: "#606D64",
    textMuted: "#56635A",
    headerText: "#183E2C",
    headerSubText: "#35493D",
    headerMutedText: "#4B6053",
    headerControlBg: "#FFFFFF",
    headerControlBorder: "#D2E0D5",
    emeraldPrimary: "#214F38",
    primaryDark: "#183E2C",
    accentSolid: "#214F38",
    accentHover: "#193D2C",
    accentFg: "#214F38",
    accentOnSolid: "#FFFFFF",
    accentSoft: "#DCE9DF",
    accentSoftBorder: "#C8DBC9",
    successBg: "#E8F3EA",
    successFg: "#287A50",
    successBorder: "#C6E0CC",
    warningBg: "#FCF4E3",
    warningFg: "#8C5810",
    warningBorder: "#EBD5A5",
    dangerSolid: "#B83E49",
    dangerBg: "#FBEEEF",
    dangerFg: "#B83E49",
    dangerBorder: "#ECC4C8",
    infoBg: "#EDF3FB",
    infoFg: "#315E9A",
    infoBorder: "#C9DBF1",
    neutralBg: "#EDF0EB",
    neutralFg: "#56635A",
    neutralBorder: "#E0E6DE",
  },
  dark: {
    bgDark: "#0F1512",
    bgSurface: "#16201B",
    cardBg: "#16201B",
    surfaceRaised: "#1E2B24",
    surfaceMuted: "#1C2721",
    softAccent: "#1B2E24",
    headerBg: "#182920",
    headerBorder: "#283A30",
    glassBorder: "#283830",
    divider: "#23322A",
    borderControl: "#4E6457",
    textDark: "#EEF3EF",
    textSecondary: "#B9C7BE",
    textMuted: "#95A69C",
    headerText: "#EEF3EF",
    headerSubText: "#C7D6CD",
    headerMutedText: "#9EB2A6",
    headerControlBg: "#22352B",
    headerControlBorder: "#324C3E",
    emeraldPrimary: "#7AD1A2",
    primaryDark: "#7AD1A2",
    accentSolid: "#285E42",
    accentHover: "#327351",
    accentFg: "#7AD1A2",
    accentOnSolid: "#FFFFFF",
    accentSoft: "#1A3024",
    accentSoftBorder: "#2D4F3C",
    successBg: "#132B1F",
    successFg: "#6FD19D",
    successBorder: "#23523B",
    warningBg: "#2E2210",
    warningFg: "#F0BE67",
    warningBorder: "#5C431C",
    dangerSolid: "#E0636F",
    dangerBg: "#31161A",
    dangerFg: "#F39AA3",
    dangerBorder: "#642B33",
    infoBg: "#152336",
    infoFg: "#8AB6EC",
    infoBorder: "#274366",
    neutralBg: "#1E2A24",
    neutralFg: "#B9C7BE",
    neutralBorder: "#32443A",
  },
};

export const PORTAL_MODULE_ACCENTS: Record<
  string,
  { light: { fg: string; bg: string }; dark: { fg: string; bg: string } }
> = {
  kepegawaian: {
    light: { fg: "#3D6599", bg: "#E8EEF7" },
    dark: { fg: "#84ADDF", bg: "#1C293B" },
  },
  bmn: {
    light: { fg: "#36745B", bg: "#E5EEE7" },
    dark: { fg: "#6EC29C", bg: "#182B23" },
  },
  surat: {
    light: { fg: "#326F78", bg: "#E4EEF0" },
    dark: { fg: "#6EB8C2", bg: "#172A2E" },
  },
  keuangan: {
    light: { fg: "#926B35", bg: "#F3ECDF" },
    dark: { fg: "#D6AD72", bg: "#2E2518" },
  },
  inventory: {
    light: { fg: "#776747", bg: "#EFECE3" },
    dark: { fg: "#C2B28F", bg: "#29251C" },
  },
  dereporting: {
    light: { fg: "#725E91", bg: "#EEE9F4" },
    dark: { fg: "#B4A1D4", bg: "#251F31" },
  },
  cms: {
    light: { fg: "#536779", bg: "#E8EDF2" },
    dark: { fg: "#99B2C9", bg: "#1E262E" },
  },
  drive: {
    light: { fg: "#527A89", bg: "#E7EFF2" },
    dark: { fg: "#8EC0D2", bg: "#1A292F" },
  },
};

export const PORTAL_FAB_ACTION_TOKENS = {
  light: {
    backdrop: "rgba(15, 23, 20, 0.36)",
    dragHandle: "#C9D3CA",
    spt: {
      surface: "#E5EEE3",
      iconBg: "#214F38",
      iconFg: "#FFFFFF",
      title: "#183E2C",
      desc: "#35493D",
      chevron: "#214F38",
    },
    cuti: {
      surface: "#F3ECDF",
      iconBg: "#926B35",
      iconFg: "#FFFFFF",
      title: "#73532A",
      desc: "#5C4930",
      chevron: "#926B35",
      divider: "#E3D7C3",
      quotaIcon: "#926B35",
      quotaLabel: "#5C4930",
      quotaValue: "#73532A",
    },
  },
  dark: {
    backdrop: "rgba(5, 10, 8, 0.56)",
    dragHandle: "#3A4E43",
    spt: {
      surface: "#1B2E24",
      iconBg: "#285E42",
      iconFg: "#FFFFFF",
      title: "#EEF3EF",
      desc: "#C7D6CD",
      chevron: "#7AD1A2",
    },
    cuti: {
      surface: "#2E2518",
      iconBg: "#926B35",
      iconFg: "#FFFFFF",
      title: "#F2DFC0",
      desc: "#D2C2A8",
      chevron: "#D6AD72",
      divider: "#453724",
      quotaIcon: "#D6AD72",
      quotaLabel: "#D2C2A8",
      quotaValue: "#F2DFC0",
    },
  },
} as const;

export function formatPortalRoleLabel(role?: string | null): string {
  const clean = String(role || "").trim().toLowerCase();
  if (!clean) return "";
  if (clean === "super_admin" || clean === "superadmin") return "Super Admin";
  if (clean === "admin") return "Administrator";
  if (clean === "pegawai" || clean === "user") return "Pegawai";
  return String(role).trim();
}

export function formatPortalRankDisplay(rank?: string | null): string {
  const clean = String(rank || "").trim();
  if (!clean || clean === "-" || clean === "—") return "";
  const match = clean.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (match) return `${match[1].trim()} · ${match[2].trim()}`;
  return clean;
}

/** Extract up to 2 initials from a person's display name, ignoring academic titles/prefixes. */
export function getPortalInitials(name?: string | null): string {
  const baseName = String(name || "").split(",")[0]?.trim() || "";
  if (!baseName) return "P";
  const tokens = baseName.split(/\s+/).filter(Boolean);
  const nameTokens = tokens.filter((token) => !token.endsWith("."));
  const picked = nameTokens.length > 0 ? nameTokens : tokens;
  if (picked.length === 1) return picked[0].charAt(0).toUpperCase();
  return `${picked[0].charAt(0)}${picked[1].charAt(0)}`.toUpperCase();
}

export function getTonePalette(colors: ThemeColors, tone: ToneKey) {
  const map = {
    accent: { bg: colors.accentSoft, fg: colors.accentFg, border: colors.accentSoftBorder },
    info: { bg: colors.infoBg, fg: colors.infoFg, border: colors.infoBorder },
    warning: { bg: colors.warningBg, fg: colors.warningFg, border: colors.warningBorder },
    success: { bg: colors.successBg, fg: colors.successFg, border: colors.successBorder },
    danger: { bg: colors.dangerBg, fg: colors.dangerFg, border: colors.dangerBorder },
    neutral: { bg: colors.neutralBg, fg: colors.neutralFg, border: colors.neutralBorder },
  };
  return map[tone];
}

export function extractSuratTugasDalamRangka(text?: string | null, tempatTujuan?: string | null): string {
  const firstLine = (text || "").trim().split(/\r?\n/)[0]?.split(";")[0]?.trim() || "";
  if (!firstLine) return "";

  let summary = firstLine
    .replace(/,\s*selama\s+\d+(?:\s*\([^)]+\))?\s*hari\b.*$/i, "")
    .replace(/,\s*(?:terhitung\s+mulai|pada\s+tanggal)\b.*$/i, "")
    .trim();

  const rangkaMatch = summary.match(/\bdalam\s+rangka\s+(.+)$/i);
  summary = rangkaMatch
    ? rangkaMatch[1].trim()
    : summary
        .replace(
          /^(?:melaksanakan\s+(?:perjalanan\s+dinas(?:\s+dari\s+.+?\s+ke\s+.+?)?(?:\s+untuk)?|kegiatan)|menugaskan\s+staf(?:\s+untuk)?)\s+/i,
          ""
        )
        .trim();

  for (let i = 0; i < 2; i++) {
    if (tempatTujuan?.trim()) {
      const escaped = tempatTujuan.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      summary = summary.replace(new RegExp(`\\s+(?:di|pada)\\s+${escaped}$`, "i"), "").trim();
    }
    summary = summary.replace(/\s+(?:di|pada)\s+[^,;]+$/i, "").trim();
  }

  const result = summary || firstLine;
  return result.charAt(0).toUpperCase() + result.slice(1);
}

const SUMBER_DANA_FULL_NAMES: Record<string, string> = {
  dipa: "DIPA Balai KSDA Kalimantan Timur (693614)",
  folu_nc23: "Dana Hibah FOLU Net Sink 2030 (NC 2&3)",
  folu: "Dana Hibah FOLU Net Sink 2030 (NC 2&3)",
  kideco: "RKT Kerjasama PT Kideco Jaya Agung",
  kja: "Dana Kerjasama KJA",
  multi_jayantara: "RKT Kerjasama PT Multi Jayantara Abadi",
  mja: "Dana Kerjasama MJA",
  cop: "Biaya Kerjasama COP (Centre for Orangutan Protection)",
  tjiwi_kimia: "Anggaran PKS PT Pabrik Kertas Tjiwi Kimia Tbk",
  bosf: "RKT Kerjasama Yayasan BOSF",
  can: "Biaya Kerjasama CAN (Conservation Action Network)",
  alert: "RKT Kerjasama ALeRT (Aliansi Lestari Rimba Terpadu)",
  dl1: "DL 1 / Tanpa Biaya",
};

export function formatSumberDanaLabel(item: any): string {
  if (item?.sumber_dana_label) return String(item.sumber_dana_label).trim();
  const raw = String(item?.sumber_dana || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower === "other") return String(item?.sumber_dana_other || "Lainnya").trim();
  if (SUMBER_DANA_FULL_NAMES[lower]) return SUMBER_DANA_FULL_NAMES[lower];
  return raw;
}

export function formatDateIndo(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const cleaned = String(dateStr).split("T")[0].trim();
  const parts = cleaned.split("-");
  if (parts.length === 3) {
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(monthIdx) && !isNaN(day) && monthIdx >= 0 && monthIdx < 12) {
      return `${day} ${months[monthIdx]} ${year}`;
    }
  }
  return dateStr;
}

export const isCompletedSt = (item?: { status?: string | null; kategori?: string | null } | null) => {
  if (item?.kategori === "completed") return true;
  const status = String(item?.status || "").toLowerCase();
  return status === "completed" || status.includes("selesai");
};

export const isRunningSt = (item?: { status?: string | null; kategori?: string | null } | null) => {
  if (isCompletedSt(item)) return false;
  if (item?.kategori === "running") return true;
  const status = String(item?.status || "").toLowerCase();
  return (
    status === "approved" ||
    status === "published" ||
    status === "diterbitkan" ||
    status.includes("berjalan") ||
    status.includes("dinas") ||
    status.includes("terbit")
  );
};

export const isPendingSt = (item?: { status?: string | null } | null) => {
  const status = String(item?.status || "").toLowerCase();
  return status === "pending" || status.includes("pengajuan") || status.includes("menunggu");
};

export function getPortalStStatusMeta(
  item: any,
  colors: ThemeColors
): {
  kind: "completed" | "running" | "pending" | "rejected" | "draft" | "other";
  label: string;
  shortLabel: string;
  caption: string;
  tone: ReturnType<typeof getTonePalette>;
  showDot: boolean;
} {
  if (isCompletedSt(item)) {
    const noReport = item?.has_laporan === false || item?.sertakan_laporan === false;
    return {
      kind: "completed",
      label: noReport ? "SELESAI" : "SELESAI & LAPOR",
      shortLabel: "Selesai",
      caption: noReport ? "Penugasan selesai" : "Laporan Pelaksanaan Terunggah",
      tone: getTonePalette(colors, "success"),
      showDot: false,
    };
  }
  if (isRunningSt(item)) {
    const status = String(item?.status || "").toLowerCase();
    return {
      kind: "running",
      label: "SEDANG DINAS",
      shortLabel: status === "approved" || status === "published" ? "Disetujui" : "Sedang dinas",
      caption: "SPPD Aktif",
      tone: getTonePalette(colors, "success"),
      showDot: true,
    };
  }
  if (isPendingSt(item)) {
    return {
      kind: "pending",
      label: "PENGAJUAN",
      shortLabel: "Pengajuan",
      caption: "Menunggu Persetujuan",
      tone: getTonePalette(colors, "warning"),
      showDot: false,
    };
  }
  const status = String(item?.status || "").toLowerCase();
  if (status === "rejected" || status === "ditolak") {
    return {
      kind: "rejected",
      label: "DITOLAK",
      shortLabel: "Ditolak",
      caption: "Pengajuan ditolak",
      tone: getTonePalette(colors, "danger"),
      showDot: false,
    };
  }
  if (status === "draft") {
    return {
      kind: "draft",
      label: "DRAF",
      shortLabel: "Draf",
      caption: "Belum diajukan",
      tone: getTonePalette(colors, "neutral"),
      showDot: false,
    };
  }
  const rawStatus = String(item?.status || "Penugasan").trim();
  return {
    kind: "other",
    label: rawStatus.toUpperCase(),
    shortLabel: rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase(),
    caption: "Surat tugas",
    tone: getTonePalette(colors, "neutral"),
    showDot: false,
  };
}

export function getLeaveStatusMeta(req: any): {
  kind: "rejected" | "approved" | "verified" | "pending";
  label: string;
  tone: ToneKey;
  canCancel: boolean;
} {
  const status = String(req?.status || "PENGAJUAN").toUpperCase().trim();
  const atasan = String(req?.status_pertimbangan_atasan || "").toUpperCase().trim();

  if (status === "DITOLAK" || status === "REJECTED" || atasan === "DITOLAK" || atasan === "REJECTED") {
    return { kind: "rejected", label: "Ditolak", tone: "danger", canCancel: false };
  }
  if (status === "DISETUJUI" || status === "APPROVED") {
    return { kind: "approved", label: "Disetujui", tone: "success", canCancel: false };
  }
  if (atasan === "DISETUJUI" || atasan === "APPROVED") {
    return {
      kind: "verified",
      label: "Verifikasi Atasan",
      tone: "info",
      canCancel: status === "PENGAJUAN" || status === "PENDING",
    };
  }
  return { kind: "pending", label: "Pengajuan", tone: "warning", canCancel: true };
}
