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
  identityBg: string;
  identityDivider: string;
  identityIconBg: string;
  helpdeskBg: string;
  helpdeskIconBg: string;
  avatarBg: string;
  avatarBorder: string;
  avatarFg: string;
}

/** Centralized Soft Forest Refined Sage (Light) & Deep Forest (Dark) palette (DESIGN.md, WCAG AA verified). */
export const PORTAL_SOFT_FOREST_COLORS: Record<"light" | "dark", PortalThemePalette> = {
  light: {
    bgDark: "#EDF3EF",
    bgSurface: "#FFFFFF",
    cardBg: "#FFFFFF",
    surfaceRaised: "#FFFFFF",
    surfaceMuted: "#E5ECE7",
    softAccent: "#E5EEE3",
    headerBg: "#B4CDBE",
    identityBg: "#EFF5EF",
    identityDivider: "#D8E3DA",
    identityIconBg: "#DCE9DF",
    helpdeskBg: "#DCE9DF",
    helpdeskIconBg: "#FFFFFF",
    headerBorder: "#D8E3DA",
    glassBorder: "#D8E3DA",
    divider: "#E0E6DE",
    borderControl: "#B8C7BC",
    textDark: "#202923",
    textSecondary: "#5C6A61",
    textMuted: "#5A685F",
    headerText: "#183E2C",
    headerSubText: "#2A4335",
    headerMutedText: "#324E3E",
    headerControlBg: "#FFFFFF",
    headerControlBorder: "#C5D8C9",
    avatarBg: "#214F38",
    avatarBorder: "#FFFFFF",
    avatarFg: "#FFFFFF",
    emeraldPrimary: "#214F38",
    primaryDark: "#183E2C",
    accentSolid: "#214F38",
    accentHover: "#193D2C",
    accentFg: "#214F38",
    accentOnSolid: "#FFFFFF",
    accentSoft: "#DCE9DF",
    accentSoftBorder: "#C5D8C9",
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
    neutralBg: "#E5ECE7",
    neutralFg: "#56635A",
    neutralBorder: "#D8E3DA",
  },
  dark: {
    bgDark: "#141F19",
    bgSurface: "#202D25",
    cardBg: "#202D25",
    surfaceRaised: "#27372E",
    surfaceMuted: "#26362D",
    softAccent: "#304B3B",
    headerBg: "#233F34",
    identityBg: "#304D40",
    identityDivider: "#496354",
    identityIconBg: "#233F34",
    helpdeskBg: "#304D40",
    helpdeskIconBg: "#233F34",
    headerBorder: "#35453B",
    glassBorder: "#35453B",
    divider: "#34453A",
    borderControl: "#496354",
    textDark: "#E7EFE9",
    textSecondary: "#A9BAAF",
    textMuted: "#95AA9C",
    headerText: "#E0EEE4",
    headerSubText: "#B7CEC0",
    headerMutedText: "#A9BAAF",
    headerControlBg: "#304D40",
    headerControlBorder: "#496354",
    avatarBg: "#52755E",
    avatarBorder: "#6F9680",
    avatarFg: "#FFFFFF",
    emeraldPrimary: "#A5CFB4",
    primaryDark: "#183E2C",
    accentSolid: "#A5CFB4",
    accentHover: "#B7DAC3",
    accentFg: "#A5CFB4",
    accentOnSolid: "#183E2C",
    accentSoft: "#304B3B",
    accentSoftBorder: "#41614E",
    successBg: "#284636",
    successFg: "#9AD6AF",
    successBorder: "#3A634C",
    warningBg: "#443A29",
    warningFg: "#D7B67F",
    warningBorder: "#63543B",
    dangerSolid: "#F3A7AD",
    dangerBg: "#422D31",
    dangerFg: "#F3A7AD",
    dangerBorder: "#66454B",
    infoBg: "#293C52",
    infoFg: "#A3BDE3",
    infoBorder: "#3C5775",
    neutralBg: "#26362D",
    neutralFg: "#A9BAAF",
    neutralBorder: "#35453B",
  },
};

export const PORTAL_MODULE_ACCENTS: Record<
  string,
  { light: { fg: string; bg: string }; dark: { fg: string; bg: string } }
> = {
  kepegawaian: {
    light: { fg: "#3D6599", bg: "#E8EEF7" },
    dark: { fg: "#A3BDE3", bg: "#293C52" },
  },
  bmn: {
    light: { fg: "#36745B", bg: "#E5EEE7" },
    dark: { fg: "#9CCDB3", bg: "#294639" },
  },
  surat: {
    light: { fg: "#326F78", bg: "#E4EEF0" },
    dark: { fg: "#96CED6", bg: "#263F44" },
  },
  keuangan: {
    light: { fg: "#926B35", bg: "#F3ECDF" },
    dark: { fg: "#D7B67F", bg: "#443A29" },
  },
  inventory: {
    light: { fg: "#776747", bg: "#EFECE3" },
    dark: { fg: "#C9BA97", bg: "#3D392D" },
  },
  dereporting: {
    light: { fg: "#725E91", bg: "#EEE9F4" },
    dark: { fg: "#C7B4E4", bg: "#393049" },
  },
  cms: {
    light: { fg: "#536779", bg: "#E8EDF2" },
    dark: { fg: "#B1C3D5", bg: "#303D49" },
  },
  drive: {
    light: { fg: "#527A89", bg: "#E7EFF2" },
    dark: { fg: "#A6CBD9", bg: "#293F49" },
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
      desc: "#2A4335",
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
    dragHandle: "#496354",
    spt: {
      surface: "#294639",
      iconBg: "#A5CFB4",
      iconFg: "#183E2C",
      title: "#C7E5D1",
      desc: "#A9C2B2",
      chevron: "#A5CFB4",
    },
    cuti: {
      surface: "#443A29",
      iconBg: "#D7B67F",
      iconFg: "#382A15",
      title: "#EAD3AA",
      desc: "#C9BA9D",
      chevron: "#D7B67F",
      divider: "#5C4E38",
      quotaIcon: "#D7B67F",
      quotaLabel: "#C9BA9D",
      quotaValue: "#EAD3AA",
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
