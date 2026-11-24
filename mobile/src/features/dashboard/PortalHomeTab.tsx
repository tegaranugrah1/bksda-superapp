import React from "react";
import { View, Text, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BmnPhotoImage } from "@/components/BmnPhotoImage";
import { chunkGridRows } from "@/theme/ThemeContext";
import { hasModule, isSuperAdmin } from "@/lib/permissions";
import type { User, Employee } from "@/types/auth";
import type { PratinjauSuratTugasItem } from "@/components/PratinjauSuratTugasModal";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
import type { PortalLoadStatus } from "./usePortalData";
import {
  PORTAL_MODULE_ACCENTS,
  getTonePalette,
  getPortalStStatusMeta,
  extractSuratTugasDalamRangka,
  formatDateIndo,
  formatSumberDanaLabel,
  isRunningSt,
} from "./portalHelpers";
import { formatAssetMerkTipe, getPrimaryAssetPhoto } from "./portalAssetHelpers";

interface PortalHomeTabProps extends PortalViewProps {
  isDark?: boolean;
  userProfile?: { name: string; nip: string; avatarUrl?: string };
  user: User | null;
  employee: Employee | null;
  stBadgeCount: number;
  resolvedSisaCuti: number | null;
  assetsBadgeCount: number;
  myStList: PratinjauSuratTugasItem[];
  activeLoansList: any[];
  stStatus?: PortalLoadStatus;
  loansStatus?: PortalLoadStatus;
  onRetry?: () => void;
  isLoanOverdue: (loan: any) => boolean;
  onNavigateToModule?: (moduleKey: string) => void;
  handleOpenStPreview: (item: PratinjauSuratTugasItem) => Promise<void>;
  setActiveTab: (value: string) => void;
  setLayananSubScreen: (value: PortalServiceScreen) => void;
  setBmnActiveTab: (value: "aset" | "pinjaman") => void;
  setPinjamanModalVisible: (value: boolean) => void;
}

const MODULES: {
  key: string;
  title: string;
  desc: string;
  iconName: string;
}[] = [
  { key: "kepegawaian", title: "Kepegawaian", desc: "SDM & administrasi", iconName: "people-outline" },
  { key: "keuangan", title: "Keuangan", desc: "Administrasi keuangan", iconName: "cash-outline" },
  { key: "bmn", title: "BMN", desc: "Pengelolaan aset", iconName: "cube-outline" },
  { key: "inventory", title: "Persediaan", desc: "Stok & inventaris", iconName: "apps-outline" },
  { key: "dereporting", title: "DeReporting", desc: "Pelaporan kegiatan", iconName: "document-text-outline" },
  { key: "cms", title: "CMS Portal", desc: "Pengelolaan konten", iconName: "grid-outline" },
  { key: "surat", title: "Persuratan", desc: "Surat & disposisi", iconName: "mail-outline" },
  { key: "drive", title: "BKSDA Drive", desc: "Penyimpanan berkas", iconName: "cloud-outline" },
];

export function PortalHomeTab({
  styles,
  colors,
  r,
  isDark = false,
  user,
  employee,
  stBadgeCount,
  resolvedSisaCuti,
  assetsBadgeCount,
  myStList,
  activeLoansList,
  stStatus = "ready",
  loansStatus = "ready",
  onRetry,
  isLoanOverdue,
  onNavigateToModule,
  handleOpenStPreview,
  setActiveTab,
  setLayananSubScreen,
  setBmnActiveTab,
  setPinjamanModalVisible,
}: PortalHomeTabProps) {
  const [failedLoanThumb, setFailedLoanThumb] = React.useState<string | null>(null);
  const dividerColor = "divider" in colors ? colors.divider : colors.glassBorder;
  const linkedEmployee = employee ?? user?.employee ?? null;
  const isPureSuperAdmin = isSuperAdmin(user) && !linkedEmployee;

  const accessibleModules = MODULES.filter((mod) => hasModule(user, mod.key));
  const moduleCols = r.width < 300 ? 2 : r.width < 340 ? 3 : 4;
  const iconBoxSize = r.width < 350 ? 48 : 52;
  const moduleRows = chunkGridRows(accessibleModules, moduleCols);
  const superAdminCols = r.width < 280 ? 1 : 2;
  const superAdminRows = chunkGridRows(accessibleModules, superAdminCols);

  const activeDutyItem = myStList.find(isRunningSt) || myStList[0];

  const isReturnedLoan = (loan: any) =>
    ["returned", "dikembalikan", "selesai"].includes(String(loan?.status || "").toLowerCase());
  const homeBorrowedLoans = activeLoansList.filter((loan: any) => !isReturnedLoan(loan));
  const primaryLoan = homeBorrowedLoans[0];
  const isPrimaryLoanLate = primaryLoan ? isLoanOverdue(primaryLoan) : false;
  const primaryLoanPhoto = primaryLoan
    ? getPrimaryAssetPhoto(primaryLoan, failedLoanThumb ? [failedLoanThumb] : [])
    : null;

  const showSummaryMetrics =
    !isPureSuperAdmin ||
    resolvedSisaCuti != null ||
    stBadgeCount > 0 ||
    assetsBadgeCount > 0;

  const stackStats = r.width < 300;
  const summaryMetrics = [
    {
      key: "cuti",
      icon: "calendar-outline",
      value: resolvedSisaCuti == null ? "—" : String(resolvedSisaCuti),
      label: "Sisa cuti",
      support: "Hari kerja",
      onPress: () => {
        setLayananSubScreen("cuti");
        setActiveTab("layanan");
      },
    },
    {
      key: "st",
      icon: "document-text-outline",
      value: String(stBadgeCount),
      label: "Surat tugas",
      support: "Penugasan aktif",
      onPress: () => setActiveTab("surattugas"),
    },
    {
      key: "aset",
      icon: "cube-outline",
      value: String(assetsBadgeCount),
      label: "Aset saya",
      support: "Barang",
      onPress: () => {
        setLayananSubScreen("bmn");
        setBmnActiveTab("aset");
        setActiveTab("layanan");
      },
    },
  ];

  const themeMode = isDark ? "dark" : "light";

  const bothLoadingEmpty =
    stStatus === "loading" && loansStatus === "loading" && !activeDutyItem && homeBorrowedLoans.length === 0;
  const bothErrorEmpty =
    stStatus === "error" && loansStatus === "error" && !activeDutyItem && homeBorrowedLoans.length === 0;
  const bothLoadedEmpty =
    !activeDutyItem &&
    homeBorrowedLoans.length === 0 &&
    stStatus === "ready" &&
    loansStatus === "ready";

  const openLoansScreen = () => {
    setLayananSubScreen("bmn");
    setBmnActiveTab("pinjaman");
    setActiveTab("layanan");
  };

  const renderCompactActivityEmptyRow = (opts: {
    testID: string;
    icon: string;
    iconBg: string;
    iconFg: string;
    title: string;
    subtitle: string;
    onPress: () => void;
    accessibilityLabel: string;
  }) => (
    <TouchableOpacity
      testID={opts.testID}
      style={styles.sfActivityEmptyRow}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={opts.accessibilityLabel}
      onPress={opts.onPress}
    >
      <View style={[styles.sfActivityIconBox, { backgroundColor: opts.iconBg }]}>
        <Ionicons name={opts.icon as any} size={20} color={opts.iconFg} />
      </View>
      <View style={styles.sfActivityRowBody}>
        <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>{opts.title}</Text>
        <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
          {opts.subtitle}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
    </TouchableOpacity>
  );

  const renderStatusCard = (mode: "loading" | "error", testID: string, label: string) => (
    <View
      testID={testID}
      style={[
        styles.sfInlineStatusCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
      ]}
    >
      {mode === "loading" ? (
        <ActivityIndicator size="small" color={colors.accentFg} />
      ) : (
        <Ionicons name="alert-circle-outline" size={20} color={colors.dangerFg} />
      )}
      <View style={styles.sfActivityRowBody}>
        <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
          {mode === "loading" ? `Memuat ${label}` : `Gagal memuat ${label}`}
        </Text>
        <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
          {mode === "loading"
            ? "Sedang mengambil data terbaru dari server."
            : "Periksa koneksi lalu coba muat ulang."}
        </Text>
      </View>
      {mode === "error" && onRetry && (
        <TouchableOpacity
          testID={`${testID}-retry`}
          style={[styles.sfRetryBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
          activeOpacity={0.75}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={`Muat ulang ${label}`}
        >
          <Text style={[styles.sfRetryBtnText, { color: colors.accentFg }]}>Muat ulang</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const renderActiveDutyCard = (item: PratinjauSuratTugasItem) => {
    const stMeta = getPortalStStatusMeta(item, colors);
    return (
      <TouchableOpacity
        testID="portal-active-duty-card"
        style={[
          styles.sfFunctionalCard,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
          },
        ]}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Lihat detail tugas dinas berjalan"
        onPress={() => handleOpenStPreview(item)}
      >
        <View style={styles.sfCardTopRow}>
          <View
            style={[
              styles.sfStatusPill,
              {
                backgroundColor: stMeta.tone.bg,
                borderColor: stMeta.tone.border,
              },
            ]}
          >
            <Text style={[styles.sfStatusPillText, { color: stMeta.tone.fg }]}>
              {stMeta.shortLabel}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </View>

        <Text style={[styles.sfCardTitle, { color: colors.textDark }]}>
          {extractSuratTugasDalamRangka(item.maksud_tujuan, item.tempat_tujuan) ||
            "Penugasan Kedinasan Resmi"}
        </Text>

        <Text style={[styles.sfDocNumberText, { color: colors.textSecondary }]}>
          {item.nomor_surat || "Nomor surat belum diterbitkan"}
        </Text>

        <View style={styles.sfMetaStack}>
          <View style={styles.sfMetaRow}>
            <Ionicons name="calendar-outline" size={14} color={colors.textSecondary} />
            <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
              {`${formatDateIndo(item.tanggal_mulai)} – ${formatDateIndo(item.tanggal_selesai)}`}
            </Text>
          </View>
          <View style={styles.sfMetaRow}>
            <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
            <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
              {item.tempat_tujuan || "Wilayah Kerja BKSDA Kaltim"}
            </Text>
          </View>
          {Boolean(formatSumberDanaLabel(item)) && (
            <View style={styles.sfMetaRow}>
              <Ionicons name="wallet-outline" size={14} color={colors.textSecondary} />
              <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                {formatSumberDanaLabel(item)}
              </Text>
            </View>
          )}
        </View>

        <View style={[styles.sfCardFooter, { borderTopColor: dividerColor }]}>
          <Text style={[styles.sfCardFooterCaption, { color: colors.textSecondary }]}>
            {stMeta.caption}
          </Text>
          <View style={styles.sfCardFooterAction}>
            <Text style={[styles.sfCardFooterLink, { color: colors.accentFg }]}>
              Detail penugasan
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderActiveLoanCard = (loan: any) => {
    const loanTone = getTonePalette(colors, "info");
    const extraLoans = homeBorrowedLoans.length - 1;
    return (
      <TouchableOpacity
        testID="portal-active-loan-card"
        style={[
          styles.sfFunctionalCard,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
          },
        ]}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Lihat detail pinjaman BMN aktif"
        onPress={() => setPinjamanModalVisible(true)}
      >
        <View style={styles.sfLoanHeaderRow}>
          <View style={[styles.sfLoanThumbBox, { backgroundColor: colors.accentSoft }]}>
            {primaryLoanPhoto ? (
              <BmnPhotoImage
                key={primaryLoanPhoto.url}
                source={{ uri: primaryLoanPhoto.url }}
                style={styles.sfLoanThumbImg}
                resizeMode="cover"
                onError={() => setFailedLoanThumb(primaryLoanPhoto.url)}
              />
            ) : (
              <Ionicons
                name={
                  loan.no_polisi
                    ? "car-outline"
                    : String(loan.nama_barang || "").toLowerCase().includes("laptop")
                    ? "laptop-outline"
                    : "cube-outline"
                }
                size={22}
                color={colors.accentFg}
              />
            )}
          </View>

          <View style={styles.sfLoanTitleCol}>
            <Text style={[styles.sfCardTitle, { color: colors.textDark }]}>
              {loan.nama_barang || "Aset BMN"}
            </Text>
            {formatAssetMerkTipe(loan) !== "-" && (
              <Text style={[styles.sfLoanSubText, { color: colors.textSecondary }]}>
                {formatAssetMerkTipe(loan)}
              </Text>
            )}
            <Text style={[styles.sfLoanCodeText, { color: colors.textMuted }]}>
              {`NUP ${loan.nup || "-"} · ${loan.kode_barang || "-"}`}
            </Text>
          </View>

          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </View>

        <View style={[styles.sfLoanDateBlock, { borderTopColor: dividerColor }]}>
          <View style={styles.sfLoanDateRow}>
            <Text style={[styles.sfLoanDateLabel, { color: colors.textSecondary }]}>
              Tanggal pinjam
            </Text>
            <Text style={[styles.sfLoanDateValue, { color: colors.textDark }]}>
              {formatDateIndo(loan.loan_date)}
            </Text>
          </View>
          <View style={styles.sfLoanDateRow}>
            <Text style={[styles.sfLoanDateLabel, { color: colors.textSecondary }]}>
              Jatuh tempo
            </Text>
            <Text
              style={[
                styles.sfLoanDateValue,
                { color: isPrimaryLoanLate ? colors.dangerFg : colors.textDark },
              ]}
            >
              {formatDateIndo(loan.due_date || loan.tanggal_kembali)}
            </Text>
          </View>
        </View>

        {isPrimaryLoanLate ? (
          <View
            testID="portal-loan-overdue-alert"
            style={[
              styles.sfOverdueNoticeBox,
              {
                backgroundColor: colors.dangerBg,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={16} color={colors.dangerFg} />
            <View style={styles.sfOverdueTextCol}>
              <Text style={[styles.sfOverdueTitle, { color: colors.dangerFg }]}>
                Pengembalian terlambat
              </Text>
              <Text style={[styles.sfOverdueDesc, { color: colors.dangerFg }]}>
                Segera lakukan pengembalian barang.
              </Text>
            </View>
          </View>
        ) : (
          <View style={[styles.sfCardFooter, { borderTopColor: dividerColor }]}>
            <View
              style={[
                styles.sfStatusPill,
                { backgroundColor: loanTone.bg, borderColor: loanTone.border },
              ]}
            >
              <Text style={[styles.sfStatusPillText, { color: loanTone.fg }]}>Dipinjam</Text>
            </View>
            <Text style={[styles.sfCardFooterCaption, { color: colors.textSecondary, textAlign: "right" }]}>
              {extraLoans > 0
                ? `${homeBorrowedLoans.length} barang (+${extraLoans} lainnya)`
                : "Detail pinjaman"}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.sfHomeSections}>
      {/* 1. Ringkasan Saya — grouped white surface with subtle vertical dividers */}
      {showSummaryMetrics && (
        <View style={styles.sfSectionBlock}>
          <View style={styles.sfSectionHeaderRow}>
            <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Ringkasan saya</Text>
          </View>
          <View
            testID="portal-quick-stats"
            style={[
              styles.sfGroupedMetricsCard,
              {
                backgroundColor: colors.cardBg,
                borderColor: colors.glassBorder,
              },
            ]}
          >
            <View
              testID="portal-quick-stat-cells"
              style={[
                styles.sfGroupedMetricsRow,
                stackStats && styles.sfGroupedMetricsStack,
              ]}
            >
              {summaryMetrics.map((item, idx) => (
                <React.Fragment key={item.key}>
                  {idx > 0 && (
                    <View
                      style={[
                        stackStats ? styles.sfMetricDividerHorizontal : styles.sfMetricDividerVertical,
                        { backgroundColor: dividerColor },
                      ]}
                    />
                  )}
                  <TouchableOpacity
                    testID={`portal-metric-${item.key}`}
                    style={[
                      styles.sfMetricCell,
                      stackStats && styles.sfMetricCellStacked,
                    ]}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.label}: ${item.value} ${item.support}`}
                    onPress={item.onPress}
                  >
                    <Ionicons
                      name={item.icon as any}
                      size={16}
                      color={colors.textSecondary}
                      style={styles.sfMetricIcon}
                    />
                    <Text
                      style={[
                        styles.sfMetricValue,
                        {
                          color: colors.accentFg,
                          fontSize: r.width < 360 ? 22 : 24,
                        },
                      ]}
                    >
                      {item.value}
                    </Text>
                    <Text style={[styles.sfMetricLabel, { color: colors.textDark }]}>
                      {item.label}
                    </Text>
                    <Text style={[styles.sfMetricSupport, { color: colors.textSecondary }]}>
                      {item.support}
                    </Text>
                  </TouchableOpacity>
                </React.Fragment>
              ))}
            </View>
          </View>
        </View>
      )}

      {/* 2. Modul Sistem — role-adaptive: 2-col tiles for pure Super Admin, open shortcut grid for Pegawai */}
      {accessibleModules.length > 0 && (
        <View testID="portal-module-launcher" style={styles.sfSectionBlock}>
          <View style={styles.sfSectionHeaderRow}>
            <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Modul sistem</Text>
            <Text style={[styles.sfSectionCountText, { color: colors.textMuted }]}>
              {`${accessibleModules.length} tersedia`}
            </Text>
          </View>

          {isPureSuperAdmin ? (
            <View testID="portal-admin-module-grid" style={styles.sfAdminModuleGrid}>
              {superAdminRows.map((row, rowIdx) => {
                const missingSlots = superAdminCols - row.length;
                return (
                  <View key={`admin-module-row-${rowIdx}`} style={styles.sfAdminModuleRow}>
                    {row.map((mod) => {
                      const accent = PORTAL_MODULE_ACCENTS[mod.key]?.[themeMode] ?? {
                        fg: colors.accentFg,
                        bg: colors.accentSoft,
                      };
                      return (
                        <TouchableOpacity
                          key={mod.key}
                          testID={`portal-module-tile-${mod.key}`}
                          style={[
                            styles.sfAdminModuleTile,
                            { backgroundColor: accent.bg },
                          ]}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Buka modul ${mod.title}: ${mod.desc}`}
                          onPress={() => onNavigateToModule?.(mod.key)}
                        >
                          <View style={styles.sfAdminTileTopRow}>
                            <Ionicons name={mod.iconName as any} size={24} color={accent.fg} />
                            <Ionicons
                              name="arrow-up-outline"
                              size={16}
                              color={accent.fg}
                              style={{ transform: [{ rotate: "45deg" }] }}
                            />
                          </View>
                          <View>
                            <Text style={[styles.sfAdminTileTitle, { color: colors.textDark }]}>
                              {mod.title}
                            </Text>
                            <Text style={[styles.sfAdminTileDesc, { color: colors.textSecondary }]}>
                              {mod.desc}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                    {missingSlots > 0 &&
                      Array.from({ length: missingSlots }).map((_, spIdx) => (
                        <View key={`admin-spacer-${rowIdx}-${spIdx}`} style={styles.sfModuleSpacer} />
                      ))}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.sfModuleGrid}>
              {moduleRows.map((row, rowIdx) => {
                const missingSlots = moduleCols - row.length;
                return (
                  <View key={`module-row-${rowIdx}`} style={styles.sfModuleRow}>
                    {row.map((mod) => {
                      const accent = PORTAL_MODULE_ACCENTS[mod.key]?.[themeMode] ?? {
                        fg: colors.accentFg,
                        bg: colors.accentSoft,
                      };
                      return (
                        <TouchableOpacity
                          key={mod.key}
                          testID={`portal-module-tile-${mod.key}`}
                          style={styles.sfModuleItem}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel={`Buka modul ${mod.title}`}
                          onPress={() => onNavigateToModule?.(mod.key)}
                        >
                          <View
                            style={[
                              styles.sfModuleIconBox,
                              {
                                width: iconBoxSize,
                                height: iconBoxSize,
                                backgroundColor: accent.bg,
                              },
                            ]}
                          >
                            <Ionicons name={mod.iconName as any} size={24} color={accent.fg} />
                          </View>
                          <Text
                            style={[
                              styles.sfModuleTitle,
                              {
                                color: colors.textDark,
                                fontSize: r.width <= 360 ? 11.5 : 12,
                              },
                            ]}
                          >
                            {mod.title}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                    {missingSlots > 0 &&
                      Array.from({ length: missingSlots }).map((_, spIdx) => (
                        <View key={`spacer-${rowIdx}-${spIdx}`} style={styles.sfModuleSpacer} />
                      ))}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      {!isPureSuperAdmin && (accessibleModules.length > 0 || showSummaryMetrics) && (
        <View style={[styles.sfHomeDivider, { backgroundColor: dividerColor }]} />
      )}

      {/* 3. Adaptive Activity Section (Pegawai / linked Super Admin) */}
      {!isPureSuperAdmin ? (
        bothLoadingEmpty ? (
          <View style={styles.sfSectionBlock}>
            <View style={styles.sfSectionHeaderRow}>
              <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Aktivitas saya</Text>
            </View>
            {renderStatusCard("loading", "portal-activity-loading", "aktivitas")}
          </View>
        ) : bothErrorEmpty ? (
          <View style={styles.sfSectionBlock}>
            <View style={styles.sfSectionHeaderRow}>
              <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Aktivitas saya</Text>
            </View>
            {renderStatusCard("error", "portal-activity-error", "aktivitas")}
          </View>
        ) : bothLoadedEmpty ? (
          <View style={styles.sfSectionBlock}>
            <View style={styles.sfSectionHeaderRow}>
              <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Aktivitas saya</Text>
            </View>
            <View
              testID="portal-grouped-activity-empty"
              style={[
                styles.sfGroupedActivityCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              ]}
            >
              {renderCompactActivityEmptyRow({
                testID: "portal-active-duty-empty",
                icon: "document-text-outline",
                iconBg: colors.accentSoft,
                iconFg: colors.accentFg,
                title: "Tugas dinas berjalan",
                subtitle: "Tidak ada penugasan aktif",
                onPress: () => setActiveTab("surattugas"),
                accessibilityLabel: "Lihat Surat Tugas Saya: Tidak ada penugasan aktif",
              })}
              <View style={[styles.sfActivityDivider, { backgroundColor: dividerColor }]} />
              {renderCompactActivityEmptyRow({
                testID: "portal-active-loan-empty",
                icon: "cube-outline",
                iconBg: colors.infoBg,
                iconFg: colors.infoFg,
                title: "Pinjaman BMN aktif",
                subtitle: "Tidak ada pinjaman berjalan",
                onPress: openLoansScreen,
                accessibilityLabel: "Lihat Pinjaman BMN Aktif: Tidak ada pinjaman berjalan",
              })}
            </View>
          </View>
        ) : (
          <>
            <View style={styles.sfSectionBlock}>
              <View style={styles.sfSectionHeaderRow}>
                <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>
                  Tugas dinas berjalan
                </Text>
                <TouchableOpacity
                  style={styles.sfSeeAllBtn}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Lihat semua tugas dinas"
                  onPress={() => setActiveTab("surattugas")}
                >
                  <Text style={[styles.sfSeeAllText, { color: colors.accentFg }]}>Lihat semua</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              </View>

              {activeDutyItem ? (
                renderActiveDutyCard(activeDutyItem)
              ) : stStatus === "loading" ? (
                renderStatusCard("loading", "portal-active-duty-loading", "tugas dinas")
              ) : stStatus === "error" ? (
                renderStatusCard("error", "portal-active-duty-error", "tugas dinas")
              ) : (
                <View
                  style={[
                    styles.sfGroupedActivityCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  ]}
                >
                  {renderCompactActivityEmptyRow({
                    testID: "portal-active-duty-empty",
                    icon: "document-text-outline",
                    iconBg: colors.accentSoft,
                    iconFg: colors.accentFg,
                    title: "Tugas dinas berjalan",
                    subtitle: "Tidak ada penugasan aktif",
                    onPress: () => setActiveTab("surattugas"),
                    accessibilityLabel: "Lihat Surat Tugas Saya: Tidak ada penugasan aktif",
                  })}
                </View>
              )}
            </View>

            <View style={styles.sfSectionBlock}>
              <View style={styles.sfSectionHeaderRow}>
                <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Pinjaman aktif</Text>
                <TouchableOpacity
                  style={styles.sfSeeAllBtn}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Lihat semua pinjaman aktif"
                  onPress={openLoansScreen}
                >
                  <Text style={[styles.sfSeeAllText, { color: colors.accentFg }]}>Lihat semua</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              </View>

              {homeBorrowedLoans.length > 0 && primaryLoan ? (
                renderActiveLoanCard(primaryLoan)
              ) : loansStatus === "loading" ? (
                renderStatusCard("loading", "portal-active-loan-loading", "pinjaman")
              ) : loansStatus === "error" ? (
                renderStatusCard("error", "portal-active-loan-error", "pinjaman")
              ) : (
                <View
                  style={[
                    styles.sfGroupedActivityCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  ]}
                >
                  {renderCompactActivityEmptyRow({
                    testID: "portal-active-loan-empty",
                    icon: "cube-outline",
                    iconBg: colors.infoBg,
                    iconFg: colors.infoFg,
                    title: "Pinjaman BMN aktif",
                    subtitle: "Tidak ada pinjaman berjalan",
                    onPress: openLoansScreen,
                    accessibilityLabel: "Lihat Pinjaman BMN Aktif: Tidak ada pinjaman berjalan",
                  })}
                </View>
              )}
            </View>
          </>
        )
      ) : (
        <>
          {Boolean(activeDutyItem) && (
            <View style={styles.sfSectionBlock}>
              <View style={styles.sfSectionHeaderRow}>
                <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>
                  Tugas dinas berjalan
                </Text>
                <TouchableOpacity
                  style={styles.sfSeeAllBtn}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Lihat semua tugas dinas"
                  onPress={() => setActiveTab("surattugas")}
                >
                  <Text style={[styles.sfSeeAllText, { color: colors.accentFg }]}>Lihat semua</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              </View>
              {renderActiveDutyCard(activeDutyItem!)}
            </View>
          )}
          {homeBorrowedLoans.length > 0 && primaryLoan && (
            <View style={styles.sfSectionBlock}>
              <View style={styles.sfSectionHeaderRow}>
                <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Pinjaman aktif</Text>
                <TouchableOpacity
                  style={styles.sfSeeAllBtn}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Lihat semua pinjaman aktif"
                  onPress={openLoansScreen}
                >
                  <Text style={[styles.sfSeeAllText, { color: colors.accentFg }]}>Lihat semua</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                </TouchableOpacity>
              </View>
              {renderActiveLoanCard(primaryLoan)}
            </View>
          )}
        </>
      )}
    </View>
  );
}
