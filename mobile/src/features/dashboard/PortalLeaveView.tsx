import React from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GlassCard } from "@/components/ui/GlassCard";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
import type { PortalLoadStatus } from "./usePortalData";
import type { LeaveRequestPrintData } from "@/components/FormulirCutiPrintModal";
import { getTonePalette, formatDateIndo, getLeaveStatusMeta } from "./portalHelpers";

interface PortalLeaveViewProps extends PortalViewProps {
  leaveBalance: any;
  resolvedSisaCuti: number | null;
  cutiPendingHari: number;
  leaveRequestsStatus?: PortalLoadStatus;
  leaveBalanceStatus?: PortalLoadStatus;
  onRetry?: () => void;
  cutiYearFilter: number | "all";
  displayLeaveRequests: LeaveRequestPrintData[];
  setLayananSubScreen?: (value: PortalServiceScreen) => void;
  setCutiModalVisible?: (value: boolean) => void;
  setCutiYearFilter: (value: number | "all") => void;
  renderLeaveCardActions: (request: any, beforeModalOpen?: () => void) => React.ReactNode;
  showHeader?: boolean;
  showApplyButton?: boolean;
  renderListContainer?: (children: React.ReactNode) => React.ReactNode;
}

export function PortalLeaveView({
  styles, colors, r,
  leaveBalance, resolvedSisaCuti, cutiPendingHari,
  leaveRequestsStatus = "ready",
  leaveBalanceStatus = "ready",
  onRetry,
  cutiYearFilter,
  displayLeaveRequests, setLayananSubScreen, setCutiModalVisible, setCutiYearFilter,
  renderLeaveCardActions, showHeader = true, showApplyButton = true, renderListContainer,
}: PortalLeaveViewProps) {
  const softAccentBg = (colors as any).softAccent || colors.accentSoft;
  const dividerColor = (colors as any).divider || colors.glassBorder;
  const headerSubColor = (colors as any).headerSubText || colors.textSecondary;

  const cutiCurrentYear = new Date().getFullYear();
  const rawHakN = leaveBalance?.hak_cuti_n ?? leaveBalance?.total_hak_cuti ?? null;
  const cutiHakN = rawHakN == null ? null : Number(rawHakN);
  const cutiSisaN1 = Number(leaveBalance?.hak_n1_diakui ?? leaveBalance?.sisa_cuti_n1 ?? 0);
  const cutiSisaN2 = Number(leaveBalance?.hak_n2_diakui ?? 0);
  const cutiTerpakai =
    leaveBalance?.cuti_terpakai_n0 ??
    (cutiHakN != null && resolvedSisaCuti != null ? Math.max(0, cutiHakN - resolvedSisaCuti) : null);

  // Use authoritative total entitlement (hak N + eligible N-1/N-2 carry-over); never count pending requests as used.
  const totalQuotaDenominator =
    leaveBalance?.total_hak_cuti != null
      ? Number(leaveBalance.total_hak_cuti)
      : cutiHakN != null && Number.isFinite(cutiHakN)
      ? cutiHakN + (Number.isFinite(cutiSisaN1) ? cutiSisaN1 : 0) + (Number.isFinite(cutiSisaN2) ? cutiSisaN2 : 0)
      : null;
  const hasValidProgress =
    totalQuotaDenominator != null &&
    Number.isFinite(totalQuotaDenominator) &&
    totalQuotaDenominator > 0 &&
    resolvedSisaCuti != null &&
    Number.isFinite(resolvedSisaCuti) &&
    resolvedSisaCuti >= 0;
  const quotaRatioPct = hasValidProgress
    ? Math.round(Math.max(0, Math.min(1, resolvedSisaCuti! / totalQuotaDenominator!)) * 100)
    : 0;

  const cutiYearCounts = displayLeaveRequests.reduce((acc: Record<number, number>, req: any) => {
    const yr = req.tanggal_mulai ? new Date(req.tanggal_mulai).getFullYear() : (req.year || cutiCurrentYear);
    if (!Number.isNaN(yr)) acc[yr] = (acc[yr] || 0) + 1;
    return acc;
  }, {});
  const cutiYearOptions: { year: number | "all"; label: string }[] = [
    { year: "all", label: `Semua (${displayLeaveRequests.length})` },
    ...Object.keys(cutiYearCounts)
      .map(Number)
      .sort((a, b) => b - a)
      .map((yr) => ({ year: yr, label: `${yr} (${cutiYearCounts[yr]})` })),
  ];

  const filteredLeaveRequests = displayLeaveRequests.filter((req: any) => {
    if (cutiYearFilter === "all") return true;
    const year = req.tanggal_mulai ? new Date(req.tanggal_mulai).getFullYear() : (req.year || cutiCurrentYear);
    return year === cutiYearFilter;
  });

  const leaveListContent = (
    <View style={[styles.sfListGap12, styles.leaveListGap]}>
      {leaveRequestsStatus === "loading" && displayLeaveRequests.length === 0 ? (
        <View
          testID="leave-list-loading"
          style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
        >
          <ActivityIndicator size="small" color={colors.accentFg} />
          <View style={styles.sfActivityRowBody}>
            <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
              Memuat riwayat cuti
            </Text>
            <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
              Mengambil data permohonan cuti Anda...
            </Text>
          </View>
        </View>
      ) : leaveRequestsStatus === "error" && displayLeaveRequests.length === 0 ? (
        <View
          testID="leave-list-error"
          style={[styles.sfInlineStatusCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
        >
          <Ionicons name="alert-circle-outline" size={20} color={colors.dangerFg} />
          <View style={styles.sfActivityRowBody}>
            <Text style={[styles.sfActivityRowTitle, { color: colors.textDark }]}>
              Gagal memuat riwayat cuti
            </Text>
            <Text style={[styles.sfActivityRowSub, { color: colors.textSecondary }]}>
              Periksa koneksi lalu coba muat ulang.
            </Text>
          </View>
          {onRetry && (
            <TouchableOpacity
              testID="leave-list-error-retry"
              style={[styles.sfRetryBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
              onPress={onRetry}
            >
              <Text style={[styles.sfRetryBtnText, { color: colors.accentFg }]}>Muat ulang</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : filteredLeaveRequests.length === 0 ? (
        <View
          testID="leave-list-empty"
          style={[styles.sfCompactEmptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
        >
          <View style={[styles.sfActivityIconBox, { backgroundColor: colors.warningBg }]}>
            <Ionicons name="calendar-outline" size={20} color={colors.warningFg} />
          </View>
          <View style={styles.sfCompactEmptyBody}>
            <Text style={[styles.sfCompactEmptyTitle, { color: colors.textDark }]}>
              {displayLeaveRequests.length === 0
                ? "Belum ada riwayat pengajuan cuti"
                : "Tidak ada pengajuan pada tahun ini"}
            </Text>
            <Text style={[styles.sfCompactEmptySub, { color: colors.textSecondary }]}>
              {displayLeaveRequests.length === 0
                ? "Permohonan cuti yang Anda ajukan akan tampil dan dapat dipantau di sini."
                : "Pilih filter Semua untuk melihat seluruh riwayat pengajuan cuti."}
            </Text>
          </View>
        </View>
      ) : (
        filteredLeaveRequests.map((req: any, idx: number) => {
          const statusMeta = getLeaveStatusMeta(req);
          const badgePal = getTonePalette(colors, statusMeta.tone);
          const cleanAlasan =
            !req.alasan_cuti || String(req.alasan_cuti).toLowerCase().includes("sisa cuti")
              ? `Sesuai ketentuan ${req.jenis_cuti || "Cuti"}`
              : req.alasan_cuti;
          const isSameDate = Boolean(req.tanggal_mulai && req.tanggal_mulai === req.tanggal_selesai);
          const dateRangeText = isSameDate
            ? formatDateIndo(req.tanggal_mulai)
            : `${formatDateIndo(req.tanggal_mulai)} – ${formatDateIndo(req.tanggal_selesai)}`;
          const noteBg =
            statusMeta.kind === "approved"
              ? colors.successBg
              : statusMeta.kind === "rejected"
              ? colors.dangerBg
              : colors.bgDark;
          const noteBorder =
            statusMeta.kind === "approved"
              ? colors.successBorder
              : statusMeta.kind === "rejected"
              ? colors.dangerBorder
              : dividerColor;
          const noteFg =
            statusMeta.kind === "approved"
              ? colors.successFg
              : statusMeta.kind === "rejected"
              ? colors.dangerFg
              : colors.textSecondary;

          return (
            <GlassCard
              key={req.id || idx}
              style={[
                styles.sfFunctionalCard,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              ]}
            >
              {/* Top Row: Jenis Cuti left | Semantic Status + Duration pills right */}
              <View style={styles.leaveCardHeader}>
                <Text style={[styles.sfCardTitle, { color: colors.textDark, flex: 1, minWidth: 0 }]}>
                  {req.jenis_cuti || "Cuti Tahunan"}
                </Text>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <View
                    testID={`leave-status-badge-${req.id ?? idx}`}
                    style={[styles.sfStatusPill, { backgroundColor: badgePal.bg, borderColor: badgePal.border }]}
                  >
                    <Text style={[styles.sfStatusPillText, { color: badgePal.fg }]}>
                      {statusMeta.label}
                    </Text>
                  </View>
                  <View style={[styles.sfStatusPill, { backgroundColor: colors.bgDark, borderColor: dividerColor }]}>
                    <Text style={[styles.sfStatusPillText, { color: colors.textSecondary, fontVariant: ["tabular-nums"] }]}>
                      {`${req.jumlah_hari || 1} Hari`}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Nomor Surat Penetapan */}
              {req.nomor_pengajuan ? (
                <Text style={[styles.sfDocNumberText, { color: colors.textSecondary }]}>
                  {req.nomor_pengajuan}
                </Text>
              ) : (
                <Text style={[styles.leaveNomorEmpty, { color: colors.textMuted, marginTop: 0 }]}>
                  Nomor surat penetapan belum diterbitkan
                </Text>
              )}

              {/* Soft Neutral Date Range Box */}
              <View style={[styles.leavePeriodBox, { backgroundColor: colors.bgDark, borderColor: dividerColor }]}>
                <Ionicons name="calendar-outline" size={r.size.iconSm} color={colors.textSecondary} style={styles.inlineIcon} />
                <Text style={[styles.leaveDateText, { color: colors.textDark }]}>
                  {dateRangeText}
                </Text>
              </View>

              {/* Alasan */}
              <Text style={[styles.leaveAlasanFullText, { color: colors.textSecondary }]}>
                <Text style={[styles.leaveAlasanLabel, { color: colors.textDark }]}>Alasan: </Text>
                {cleanAlasan}
              </Text>

              {/* Catatan Persetujuan / Penolakan */}
              {Boolean(req.catatan_atasan) && (
                <View style={[styles.leaveApprovalNote, { backgroundColor: noteBg, borderColor: noteBorder }]}>
                  <Text style={[styles.leaveApprovalNoteText, { color: noteFg }]}>
                    <Text style={styles.leaveApprovalNoteStrong}>
                      {statusMeta.kind === "rejected" ? "Catatan penolakan: " : "Catatan persetujuan: "}
                    </Text>
                    {req.catatan_atasan}
                  </Text>
                </View>
              )}

              {/* Divider + Footer Date + Responsive Actions */}
              <View style={[styles.leaveCardFooter, { borderTopColor: dividerColor }]}>
                <Text style={[styles.leaveAppliedDate, { color: colors.textMuted }]}>
                  {`Diajukan ${formatDateIndo(req.tanggal_pengajuan || req.tanggal_mulai)}`}
                </Text>
                {renderLeaveCardActions(req)}
              </View>
            </GlassCard>
          );
        })
      )}
    </View>
  );

  return (
    <>
      {showHeader && setLayananSubScreen ? (
        <View style={styles.subScreenHeader}>
          <TouchableOpacity
            style={[styles.subScreenBackBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            onPress={() => setLayananSubScreen("menu")}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={r.size.iconLg} color={colors.textDark} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.subScreenTitle, { color: colors.textDark }]}>Riwayat Pengajuan Cuti</Text>
            <Text style={[styles.subScreenSubtitle, { color: colors.textMuted }]}>
              Kuota tahunan & arsip permohonan cuti
            </Text>
          </View>
        </View>
      ) : null}

      {/* A. Highlighted Soft Sage Accent Quota Panel */}
      <View
        testID="leave-quota-panel"
        style={[
          styles.sfQuotaCard,
          { backgroundColor: softAccentBg, borderColor: colors.accentSoftBorder },
        ]}
      >
        <View style={styles.sfQuotaTopRow}>
          <View style={styles.sfQuotaSummaryCol}>
            <Text style={[styles.sfQuotaYearLabel, { color: headerSubColor }]}>
              {showApplyButton
                ? `Sisa kuota cuti ${cutiCurrentYear}`
                : `SISA KUOTA CUTI ${cutiCurrentYear}`}
            </Text>
            <Text style={[styles.sfQuotaHeroValue, { color: colors.accentFg }]}>
              {leaveBalanceStatus === "loading" && resolvedSisaCuti == null
                ? "Memuat..."
                : `${resolvedSisaCuti ?? "—"} Hari Kerja`}
            </Text>
            {cutiPendingHari > 0 && (
              <Text style={[styles.sfQuotaPendingNote, { color: colors.warningFg }]}>
                {`${cutiPendingHari} ${showApplyButton ? "hari" : "Hari"} sedang proses pengajuan`}
              </Text>
            )}
            {leaveBalanceStatus === "error" && resolvedSisaCuti == null && (
              <Text style={[styles.sfQuotaPendingNote, { color: colors.dangerFg }]}>
                Saldo kuota belum berhasil dimuat
              </Text>
            )}
          </View>

          {showApplyButton && setCutiModalVisible ? (
            <TouchableOpacity
              testID="leave-apply-btn"
              style={[styles.sfQuotaActionBtn, { backgroundColor: colors.accentSolid }]}
              onPress={() => setCutiModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Ajukan Cuti baru"
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={18} color={colors.accentOnSolid} />
              <Text style={[styles.sfQuotaActionText, { color: colors.accentOnSolid }]}>
                Ajukan Cuti
              </Text>
            </TouchableOpacity>
          ) : (
            <View
              testID="cuti-hero-year-badge"
              style={[styles.cutiHeroActionBtn, { backgroundColor: colors.cardBg, borderColor: colors.accentSoftBorder }]}
            >
              <Ionicons name="calendar-outline" size={r.size.iconSm} color={colors.accentFg} style={styles.inlineIcon} />
              <Text style={[styles.cutiHeroActionText, { color: colors.accentFg }]}>{`Tahun ${cutiCurrentYear}`}</Text>
            </View>
          )}
        </View>

        {hasValidProgress && (
          <View
            testID="leave-quota-progress"
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: quotaRatioPct }}
            style={[styles.sfQuotaProgressTrack, { backgroundColor: colors.accentSoftBorder }]}
          >
            <View
              testID="leave-quota-progress-fill"
              style={[
                styles.sfQuotaProgressFill,
                { backgroundColor: colors.accentSolid, width: `${quotaRatioPct}%` },
              ]}
            />
          </View>
        )}

        <View style={[styles.sfQuotaDivider, { backgroundColor: colors.accentSoftBorder }]} />

        <View style={styles.sfQuotaStatsRow}>
          <View style={[styles.sfQuotaStatCell, { paddingLeft: 0, borderRightWidth: 1, borderRightColor: colors.accentSoftBorder }]}>
            <Text style={[styles.sfQuotaStatLabel, { color: headerSubColor }]}>Hak tahun N</Text>
            <Text style={[styles.sfQuotaStatVal, { color: colors.textDark }]}>
              {cutiHakN != null ? `${cutiHakN} Hari` : "—"}
            </Text>
          </View>
          <View style={[styles.sfQuotaStatCell, { borderRightWidth: 1, borderRightColor: colors.accentSoftBorder }]}>
            <Text style={[styles.sfQuotaStatLabel, { color: headerSubColor }]}>
              {cutiSisaN2 > 0 ? "Sisa N-1 & N-2" : "Sisa N-1"}
            </Text>
            <Text style={[styles.sfQuotaStatVal, { color: colors.textDark }]}>
              {leaveBalance && [leaveBalance.hak_n1_diakui, leaveBalance.sisa_cuti_n1, leaveBalance.hak_n2_diakui].some((value) => value != null)
                ? `${cutiSisaN1 + cutiSisaN2} Hari`
                : "—"}
            </Text>
          </View>
          <View style={[styles.sfQuotaStatCell, { paddingRight: 0 }]}>
            <Text style={[styles.sfQuotaStatLabel, { color: headerSubColor }]}>Terpakai</Text>
            <Text style={[styles.sfQuotaStatVal, { color: colors.textDark }]}>
              {cutiTerpakai != null ? `${cutiTerpakai} Hari` : "—"}
            </Text>
          </View>
        </View>
      </View>

      {/* B. Direct Section Heading + Year Filter Pills */}
      <View style={[styles.sfSectionHeaderRow, { marginBottom: 10 }]}>
        <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Riwayat pengajuan</Text>
        <Text style={[styles.sfSectionCountText, { color: colors.textMuted }]}>
          {`${filteredLeaveRequests.length} pengajuan`}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.catPillScrollView}
        contentContainerStyle={styles.yearPillsContainer}
      >
        {cutiYearOptions.map((p) => {
          const isActive = cutiYearFilter === p.year;
          return (
            <TouchableOpacity
              key={String(p.year)}
              testID={`leave-year-filter-${p.year}`}
              style={[
                styles.yearPillBtn,
                {
                  minHeight: 38,
                  justifyContent: "center",
                  backgroundColor: isActive ? colors.accentSolid : colors.cardBg,
                  borderColor: isActive ? colors.accentSolid : colors.glassBorder,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              onPress={() => setCutiYearFilter(p.year)}
            >
              <Text
                style={[
                  styles.yearPillText,
                  { color: isActive ? colors.accentOnSolid : colors.textSecondary },
                  isActive && styles.yearPillTextActive,
                ]}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Leave Cards List */}
      {renderListContainer ? renderListContainer(leaveListContent) : leaveListContent}
    </>
  );
}
