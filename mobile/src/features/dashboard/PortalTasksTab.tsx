import React from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GlassCard } from "@/components/ui/GlassCard";
import type { PratinjauSuratTugasItem } from "@/components/PratinjauSuratTugasModal";
import type { ThemeColors, ResponsivePortalMetrics } from "@/theme/ThemeContext";
import type { createPortalStyles } from "./portalStyles";
import type { PortalLoadStatus } from "./usePortalData";
import {
  extractSuratTugasDalamRangka,
  formatDateIndo,
  formatSumberDanaLabel,
  getPortalStStatusMeta,
  isCompletedSt,
  isPendingSt,
  isRunningSt,
} from "./portalHelpers";

export type PortalTaskFilter = "all" | "pending" | "running" | "completed";
interface PortalTasksTabProps {
  showHeader?: boolean;
  styles: ReturnType<typeof createPortalStyles>;
  colors: ThemeColors;
  r: ResponsivePortalMetrics;
  shadowXs: ViewStyle;
  displayStList: PratinjauSuratTugasItem[];
  stStatus?: PortalLoadStatus;
  onRetry?: () => void;
  stFilter: PortalTaskFilter;
  setStFilter: (filter: PortalTaskFilter) => void;
  handleOpenStPreview: (item: PratinjauSuratTugasItem) => Promise<void>;
}

const EMPTY_TASK_COPY: Record<PortalTaskFilter, { title: string; desc: string }> = {
  all: {
    title: "Belum ada surat tugas",
    desc: "Penugasan dinas resmi yang diterbitkan untuk Anda akan tampil di sini.",
  },
  pending: {
    title: "Belum ada pengajuan surat tugas",
    desc: "Permohonan penugasan yang sedang menunggu persetujuan akan tampil di sini.",
  },
  running: {
    title: "Belum ada tugas dinas berjalan",
    desc: "Penugasan yang sedang berlangsung saat ini akan tampil di sini.",
  },
  completed: {
    title: "Belum ada surat tugas selesai",
    desc: "Riwayat penugasan yang selesai akan tampil di sini.",
  },
};

export function PortalTasksTab({
  showHeader = true,
  styles,
  colors,
  r,
  displayStList,
  stStatus = "ready",
  onRetry,
  stFilter,
  setStFilter,
  handleOpenStPreview,
}: PortalTasksTabProps) {
  const dividerColor = "divider" in colors ? (colors as any).divider : colors.glassBorder;
  const inactiveSegText = "headerSubText" in colors ? (colors as any).headerSubText : colors.textSecondary;
  const softAccentBg = "softAccent" in colors ? (colors as any).softAccent : colors.accentSoft;

  const pendingStCount = displayStList.filter(isPendingSt).length;
  const runningStCount = displayStList.filter(isRunningSt).length;
  const completedStCount = displayStList.filter(isCompletedSt).length;

  const filteredStList = displayStList.filter((item) => {
    if (stFilter === "pending") return isPendingSt(item);
    if (stFilter === "running") return isRunningSt(item);
    if (stFilter === "completed") return isCompletedSt(item);
    return true;
  });

  const filters: { key: PortalTaskFilter; label: string }[] = [
    { key: "all", label: `Semua (${displayStList.length})` },
    { key: "pending", label: `Pengajuan (${pendingStCount})` },
    { key: "running", label: `Berjalan (${runningStCount})` },
    { key: "completed", label: `Selesai (${completedStCount})` },
  ];

  const useHorizontalSegments = r.width < 440;
  const emptyCopy = EMPTY_TASK_COPY[stFilter];

  const renderFilterSegments = () =>
    filters.map((seg) => {
      const isActive = stFilter === seg.key;
      return (
        <TouchableOpacity
          key={seg.key}
          testID={`portal-st-filter-${seg.key}`}
          style={[
            useHorizontalSegments ? styles.sfSegmentBtnScroll : styles.sfSegmentBtn,
            isActive && { backgroundColor: colors.accentSolid },
          ]}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          onPress={() => setStFilter(seg.key)}
        >
          <Text
            style={[
              styles.sfSegmentText,
              { color: isActive ? colors.accentOnSolid : inactiveSegText },
              isActive && styles.sfSegmentTextActive,
            ]}
            numberOfLines={1}
          >
            {seg.label}
          </Text>
        </TouchableOpacity>
      );
    });

  return (
    <>
      {showHeader && (
        <View style={styles.pageHeaderCol}>
          <Text style={[styles.pageMainTitle, { color: colors.textDark }]}>Surat Tugas Saya</Text>
          <Text style={[styles.pageMainSubtitle, { color: colors.textMuted }]}>
            Daftar penugasan dinas & status pengajuan
          </Text>
        </View>
      )}

      {/* Soft Sage Segmented Filter Control with solid Forest Green active tab */}
      <View
        testID="portal-st-segments"
        style={[styles.sfSegmentContainer, { backgroundColor: colors.accentSoft }]}
      >
        {useHorizontalSegments ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sfSegmentScrollContent}
          >
            {renderFilterSegments()}
          </ScrollView>
        ) : (
          renderFilterSegments()
        )}
      </View>

      {/* List of Surat Tugas Document Cards */}
      <View style={styles.sfListGap12}>
        {stStatus === "loading" && displayStList.length === 0 ? (
          <View
            testID="portal-st-loading"
            style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <ActivityIndicator size="small" color={colors.accentFg} />
            <View style={styles.sfActivityRowBody}>
              <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
                Memuat daftar surat tugas
              </Text>
              <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
                Mengambil data penugasan dinas terbaru...
              </Text>
            </View>
          </View>
        ) : stStatus === "error" && displayStList.length === 0 ? (
          <View
            testID="portal-st-error"
            style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <Ionicons name="alert-circle-outline" size={20} color={colors.dangerFg} />
            <View style={styles.sfActivityRowBody}>
              <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
                Gagal memuat surat tugas
              </Text>
              <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
                Periksa koneksi Anda lalu coba muat ulang.
              </Text>
            </View>
            {onRetry && (
              <TouchableOpacity
                testID="portal-st-error-retry"
                style={[styles.sfRetryBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                onPress={onRetry}
              >
                <Text style={[styles.sfRetryBtnText, { color: colors.accentFg }]}>Muat ulang</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : filteredStList.length === 0 ? (
          <View
            testID="portal-st-empty"
            style={[
              styles.sfCompactEmptyCard,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            ]}
          >
            <View style={[styles.sfActivityIconBox, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="document-text-outline" size={20} color={colors.accentFg} />
            </View>
            <View style={styles.sfCompactEmptyBody}>
              <Text style={[styles.sfCompactEmptyTitle, { color: colors.textDark }]}>
                {emptyCopy.title}
              </Text>
              <Text style={[styles.sfCompactEmptySub, { color: colors.textSecondary }]}>
                {emptyCopy.desc}
              </Text>
            </View>
          </View>
        ) : (
          filteredStList.map((stItem: any, idx: number) => {
            const stMeta = getPortalStStatusMeta(stItem, colors);
            return (
              <TouchableOpacity
                key={stItem.id || idx}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Lihat Surat Tugas ${extractSuratTugasDalamRangka(stItem.maksud_tujuan || stItem.kegiatan, stItem.tempat_tujuan) || "Penugasan Kedinasan"}`}
                onPress={() => handleOpenStPreview(stItem)}
              >
                <GlassCard
                  style={[
                    styles.sfFunctionalCard,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  {/* 1. Status pill left + compact doc icon right */}
                  <View style={styles.sfCardTopRow}>
                    <View
                      style={[
                        styles.sfStatusPill,
                        { backgroundColor: stMeta.tone.bg, borderColor: stMeta.tone.border },
                      ]}
                    >
                      <Text style={[styles.sfStatusPillText, { color: stMeta.tone.fg }]}>
                        {stMeta.label}
                      </Text>
                    </View>
                    <Ionicons name="document-text-outline" size={16} color={colors.textMuted} />
                  </View>

                  {/* 2. Prominent Assignment Title */}
                  <Text style={[styles.sfCardTitle, { color: colors.textDark }]}>
                    {extractSuratTugasDalamRangka(
                      stItem.maksud_tujuan || stItem.kegiatan,
                      stItem.tempat_tujuan
                    ) || "Penugasan Kedinasan Resmi"}
                  </Text>

                  {/* 3. ST Number on its own dedicated full-width line */}
                  <Text style={[styles.sfDocNumberText, { color: colors.textSecondary }]}>
                    {stItem.nomor_surat || stItem.nomor || "Nomor surat belum diterbitkan"}
                  </Text>

                  {/* 4. Date, Location, Funding Source with natural wrapping */}
                  <View style={styles.sfMetaStack}>
                    <View style={styles.sfMetaRow}>
                      <Ionicons name="calendar-outline" size={r.size.iconSm} color={colors.textSecondary} />
                      <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                        {`${formatDateIndo(stItem.tanggal_mulai)} – ${formatDateIndo(stItem.tanggal_selesai)}`}
                      </Text>
                    </View>
                    <View style={styles.sfMetaRow}>
                      <Ionicons name="location-outline" size={r.size.iconSm} color={colors.textSecondary} />
                      <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                        {stItem.tempat_tujuan || "Wilayah Kerja BKSDA Kaltim"}
                      </Text>
                    </View>
                    {Boolean(formatSumberDanaLabel(stItem)) && (
                      <View style={styles.sfMetaRow}>
                        <Ionicons name="wallet-outline" size={r.size.iconSm} color={colors.textSecondary} />
                        <Text style={[styles.sfMetaText, { color: colors.textSecondary }]}>
                          {formatSumberDanaLabel(stItem)}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* 5. Subtle divider + SPPD/caption & action */}
                  <View style={[styles.sfCardFooter, { borderTopColor: dividerColor }]}>
                    <Text style={[styles.sfCardFooterCaption, { color: colors.textSecondary }]}>
                      {stMeta.caption}
                    </Text>
                    <View style={styles.sfCardFooterAction}>
                      <Text style={[styles.sfCardFooterLink, { color: colors.accentFg }]}>
                        Lihat Surat
                      </Text>
                      <Ionicons name="chevron-forward" size={r.size.iconSm} color={colors.accentFg} />
                    </View>
                  </View>
                </GlassCard>
              </TouchableOpacity>
            );
          })
        )}
      </View>

      {/* Compact Helper Note */}
      <View
        style={[
          styles.sfHelperBanner,
          { backgroundColor: softAccentBg, borderColor: colors.accentSoftBorder },
        ]}
      >
        <Ionicons name="information-circle-outline" size={18} color={colors.accentFg} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.sfHelperTitle, { color: colors.textDark }]}>
            Punya Surat Tugas yang Belum Ada di Daftar?
          </Text>
          <Text style={[styles.sfHelperSub, { color: colors.textSecondary }]}>
            Gunakan tombol (+) di tengah bawah untuk membuat SPT baru secara mandiri.
          </Text>
        </View>
      </View>
    </>
  );
}
