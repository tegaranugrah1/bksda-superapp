import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BmnPhotoImage } from "@/components/BmnPhotoImage";
import { chunkGridRows } from "@/theme/ThemeContext";
import { hasModule, isSuperAdmin } from "@/lib/permissions";
import type { User, Employee } from "@/types/auth";
import type { PratinjauSuratTugasItem } from "@/components/PratinjauSuratTugasModal";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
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
  iconName: string;
}[] = [
  { key: "kepegawaian", title: "Kepegawaian", iconName: "people-outline" },
  { key: "keuangan", title: "Keuangan", iconName: "cash-outline" },
  { key: "bmn", title: "BMN", iconName: "cube-outline" },
  { key: "inventory", title: "Persediaan", iconName: "apps-outline" },
  { key: "dereporting", title: "DeReporting", iconName: "document-text-outline" },
  { key: "cms", title: "CMS Portal", iconName: "grid-outline" },
  { key: "surat", title: "Persuratan", iconName: "mail-outline" },
  { key: "drive", title: "BKSDA Drive", iconName: "cloud-outline" },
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
  const moduleCols = r.width < 300 ? 2 : r.width < 350 ? 3 : 4;
  const iconBoxSize = r.width < 350 ? 48 : 52;
  const moduleRows = chunkGridRows(accessibleModules, moduleCols);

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

      {/* 2. Modul Sistem — open shortcut grid (no outer card wrapper) */}
      {accessibleModules.length > 0 && (
        <View testID="portal-module-launcher" style={styles.sfSectionBlock}>
          <View style={styles.sfSectionHeaderRow}>
            <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Modul sistem</Text>
            <Text style={[styles.sfSectionCountText, { color: colors.textMuted }]}>
              {`${accessibleModules.length} tersedia`}
            </Text>
          </View>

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
                          <Ionicons name={mod.iconName as any} size={22} color={accent.fg} />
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
        </View>
      )}

      {/* 3. Tugas Dinas Berjalan */}
      {(!isPureSuperAdmin || Boolean(activeDutyItem)) && (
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
              onPress={() => handleOpenStPreview(activeDutyItem)}
            >
              {(() => {
                const stMeta = getPortalStStatusMeta(activeDutyItem, colors);
                return (
                  <>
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
                      {extractSuratTugasDalamRangka(
                        activeDutyItem.maksud_tujuan,
                        activeDutyItem.tempat_tujuan
                      ) || "Penugasan Kedinasan Resmi"}
                    </Text>

                    <Text style={[styles.sfDocNumberText, { color: colors.textSecondary }]}>
                      {activeDutyItem.nomor_surat || "Nomor surat belum diterbitkan"}
                    </Text>

                    <View style={styles.sfMetaStack}>
                      <View style={styles.sfMetaRow}>
                        <Ionicons name="calendar-outline" size={14} color={colors.textSecondary} />
                        <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                          {`${formatDateIndo(activeDutyItem.tanggal_mulai)} – ${formatDateIndo(
                            activeDutyItem.tanggal_selesai
                          )}`}
                        </Text>
                      </View>
                      <View style={styles.sfMetaRow}>
                        <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
                        <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                          {activeDutyItem.tempat_tujuan || "Wilayah Kerja BKSDA Kaltim"}
                        </Text>
                      </View>
                      {Boolean(formatSumberDanaLabel(activeDutyItem)) && (
                        <View style={styles.sfMetaRow}>
                          <Ionicons name="wallet-outline" size={14} color={colors.textSecondary} />
                          <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                            {formatSumberDanaLabel(activeDutyItem)}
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
                  </>
                );
              })()}
            </TouchableOpacity>
          ) : (
            <View
              testID="portal-active-duty-empty"
              style={[
                styles.sfCompactEmptyCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              ]}
            >
              <Ionicons name="document-text-outline" size={20} color={colors.textMuted} />
              <View style={styles.sfCompactEmptyBody}>
                <Text style={[styles.sfCompactEmptyTitle, { color: colors.textDark }]}>
                  Belum ada tugas dinas berjalan
                </Text>
                <Text style={[styles.sfCompactEmptySub, { color: colors.textSecondary }]}>
                  Penugasan dinas resmi yang diterbitkan akan tampil di sini.
                </Text>
              </View>
            </View>
          )}
        </View>
      )}

      {/* 4. Pinjaman Aktif (local semantic overdue warning) */}
      {homeBorrowedLoans.length > 0 && primaryLoan && (
        <View style={styles.sfSectionBlock}>
          <View style={styles.sfSectionHeaderRow}>
            <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Pinjaman aktif</Text>
            <TouchableOpacity
              style={styles.sfSeeAllBtn}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Lihat semua pinjaman aktif"
              onPress={() => {
                setLayananSubScreen("bmn");
                setBmnActiveTab("pinjaman");
                setActiveTab("layanan");
              }}
            >
              <Text style={[styles.sfSeeAllText, { color: colors.accentFg }]}>Lihat semua</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
            </TouchableOpacity>
          </View>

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
              <View
                style={[
                  styles.sfLoanThumbBox,
                  { backgroundColor: colors.accentSoft },
                ]}
              >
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
                      primaryLoan.no_polisi
                        ? "car-outline"
                        : String(primaryLoan.nama_barang || "").toLowerCase().includes("laptop")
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
                  {primaryLoan.nama_barang || "Aset BMN"}
                </Text>
                {formatAssetMerkTipe(primaryLoan) !== "-" && (
                  <Text style={[styles.sfLoanSubText, { color: colors.textSecondary }]}>
                    {formatAssetMerkTipe(primaryLoan)}
                  </Text>
                )}
                <Text style={[styles.sfLoanCodeText, { color: colors.textMuted }]}>
                  {`NUP ${primaryLoan.nup || "-"} · ${primaryLoan.kode_barang || "-"}`}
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
                  {formatDateIndo(primaryLoan.loan_date)}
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
                  {formatDateIndo(primaryLoan.due_date || primaryLoan.tanggal_kembali)}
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
              (() => {
                const loanTone = getTonePalette(colors, "info");
                const extraLoans = homeBorrowedLoans.length - 1;
                return (
                  <View style={[styles.sfCardFooter, { borderTopColor: dividerColor }]}>
                    <View
                      style={[
                        styles.sfStatusPill,
                        { backgroundColor: loanTone.bg, borderColor: loanTone.border },
                      ]}
                    >
                      <Text style={[styles.sfStatusPillText, { color: loanTone.fg }]}>
                        Dipinjam
                      </Text>
                    </View>
                    <Text style={[styles.sfCardFooterCaption, { color: colors.textSecondary, textAlign: "right" }]}>
                      {extraLoans > 0
                        ? `${homeBorrowedLoans.length} barang (+${extraLoans} lainnya)`
                        : "Detail pinjaman"}
                    </Text>
                  </View>
                );
              })()
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
