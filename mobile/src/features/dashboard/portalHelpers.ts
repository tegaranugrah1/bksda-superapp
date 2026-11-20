import type { ThemeColors } from "@/theme/ThemeContext";

export type ToneKey = "accent" | "info" | "warning" | "success" | "danger" | "neutral";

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
  caption: string;
  tone: ReturnType<typeof getTonePalette>;
  showDot: boolean;
} {
  if (isCompletedSt(item)) {
    const noReport = item?.has_laporan === false || item?.sertakan_laporan === false;
    return {
      kind: "completed",
      label: noReport ? "SELESAI" : "SELESAI & LAPOR",
      caption: noReport ? "Penugasan Selesai" : "Laporan Pelaksanaan Terunggah ✓",
      tone: getTonePalette(colors, "success"),
      showDot: false,
    };
  }
  if (isRunningSt(item)) {
    return {
      kind: "running",
      label: "SEDANG DINAS",
      caption: "SPPD Aktif",
      tone: getTonePalette(colors, "accent"),
      showDot: true,
    };
  }
  if (isPendingSt(item)) {
    return {
      kind: "pending",
      label: "PENGAJUAN",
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
      caption: "Pengajuan Ditolak",
      tone: getTonePalette(colors, "danger"),
      showDot: false,
    };
  }
  if (status === "draft") {
    return {
      kind: "draft",
      label: "DRAF",
      caption: "Belum Diajukan",
      tone: getTonePalette(colors, "neutral"),
      showDot: false,
    };
  }
  return {
    kind: "other",
    label: String(item?.status || "PENUGASAN").toUpperCase(),
    caption: "Surat Tugas",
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
