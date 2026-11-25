import React from "react";
import { View, Text, TouchableOpacity, Linking } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
import type { LeaveRequestPrintData } from "@/components/FormulirCutiPrintModal";
import { getLeaveStatusMeta } from "./portalHelpers";

interface PortalServicesMenuProps extends PortalViewProps {
  showHeader?: boolean;
  myAssetsList: any[];
  activeLoansList: any[];
  resolvedSisaCuti: number | null;
  displayLeaveRequests: LeaveRequestPrintData[];
  pendingLeaveCount?: number;
  setLayananSubScreen: (value: PortalServiceScreen) => void;
  setBmnActiveTab: (value: "aset" | "pinjaman") => void;
  setSbmModalVisible: (value: boolean) => void;
}

export function PortalServicesMenu({
  showHeader = true,
  styles,
  colors,
  myAssetsList,
  activeLoansList,
  resolvedSisaCuti,
  displayLeaveRequests,
  pendingLeaveCount,
  setLayananSubScreen,
  setBmnActiveTab,
  setSbmModalVisible,
}: PortalServicesMenuProps) {
  const dividerColor = "divider" in colors ? (colors as any).divider : colors.glassBorder;
  const helpdeskBg = "helpdeskBg" in colors ? (colors as any).helpdeskBg : colors.accentSoft;
  const helpdeskCircleBg =
    "helpdeskIconBg" in colors
      ? (colors as any).helpdeskIconBg
      : "headerControlBg" in colors
      ? (colors as any).headerControlBg
      : colors.cardBg;
  const helpdeskDivider =
    "identityDivider" in colors ? (colors as any).identityDivider : colors.accentSoftBorder;

  const resolvedPendingCount =
    pendingLeaveCount ??
    displayLeaveRequests.filter((req) => {
      const k = getLeaveStatusMeta(req).kind;
      return k === "pending" || k === "verified";
    }).length;

  return (
    <View style={styles.sfServicesSections}>
      {showHeader && (
        <View style={styles.pageHeaderCol}>
          <Text style={[styles.pageMainTitle, { color: colors.textDark }]}>Layanan Terpadu ASN</Text>
          <Text style={[styles.pageMainSubtitle, { color: colors.textMuted }]}>
            Layanan mandiri operasional kedinasan
          </Text>
        </View>
      )}

      {/* A. Aset & inventaris */}
      <View style={styles.sfSectionBlock}>
        <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Aset & inventaris</Text>
        <View
          testID="portal-services-assets-group"
          style={[
            styles.sfGroupedMenuCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          <TouchableOpacity
            testID="portal-service-aset"
            style={styles.sfServiceGroupRow}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Aset Saya"
            onPress={() => {
              setLayananSubScreen("bmn");
              setBmnActiveTab("aset");
            }}
          >
            <View style={[styles.sfServiceGroupIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="briefcase-outline" size={20} color={colors.accentFg} />
            </View>
            <View style={styles.sfServiceGroupMain}>
              <Text style={[styles.sfServiceGroupTitle, { color: colors.textDark }]}>Aset Saya</Text>
              <Text style={[styles.sfServiceGroupSub, { color: colors.textSecondary }]}>
                {myAssetsList.length > 0
                  ? `${myAssetsList.length} barang terdaftar atas nama Anda`
                  : "Belum ada barang terdaftar atas nama Anda"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.sfActivityDivider, { backgroundColor: dividerColor }]} />

          <TouchableOpacity
            testID="portal-service-pinjaman"
            style={styles.sfServiceGroupRow}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Pinjaman BMN Aktif"
            onPress={() => {
              setLayananSubScreen("bmn");
              setBmnActiveTab("pinjaman");
            }}
          >
            <View style={[styles.sfServiceGroupIcon, { backgroundColor: colors.infoBg }]}>
              <Ionicons name="swap-horizontal-outline" size={20} color={colors.infoFg} />
            </View>
            <View style={styles.sfServiceGroupMain}>
              <Text style={[styles.sfServiceGroupTitle, { color: colors.textDark }]}>
                Pinjaman BMN Aktif
              </Text>
              <Text style={[styles.sfServiceGroupSub, { color: colors.textSecondary }]}>
                {activeLoansList.length > 0
                  ? `${activeLoansList.length} barang sedang dipinjam`
                  : "Tidak ada pinjaman berjalan"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      {/* B. Administrasi kedinasan */}
      <View style={styles.sfSectionBlock}>
        <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>
          Administrasi kedinasan
        </Text>
        <View
          testID="portal-services-admin-group"
          style={[
            styles.sfGroupedMenuCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          <TouchableOpacity
            testID="portal-service-cuti"
            style={styles.sfServiceGroupRow}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Riwayat Pengajuan Cuti"
            onPress={() => setLayananSubScreen("cuti")}
          >
            <View style={[styles.sfServiceGroupIcon, { backgroundColor: colors.warningBg }]}>
              <Ionicons name="calendar-outline" size={20} color={colors.warningFg} />
            </View>
            <View style={styles.sfServiceGroupMain}>
              <Text style={[styles.sfServiceGroupTitle, { color: colors.textDark }]}>
                Riwayat Pengajuan Cuti
              </Text>
              <Text style={[styles.sfServiceGroupSub, { color: colors.textSecondary }]}>
                {resolvedSisaCuti != null
                  ? `Sisa kuota ${resolvedSisaCuti} hari kerja`
                  : `${displayLeaveRequests.length} pengajuan tercatat`}
              </Text>
              {resolvedPendingCount > 0 && (
                <Text style={[styles.sfServiceGroupAccentNote, { color: colors.warningFg }]}>
                  {`${resolvedPendingCount} pengajuan dalam proses`}
                </Text>
              )}
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <View style={[styles.sfActivityDivider, { backgroundColor: dividerColor }]} />

          <TouchableOpacity
            testID="portal-service-sbm"
            style={styles.sfServiceGroupRow}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Buka Kalkulator Dinas SBM"
            onPress={() => setSbmModalVisible(true)}
          >
            <View style={[styles.sfServiceGroupIcon, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="calculator-outline" size={20} color={colors.accentFg} />
            </View>
            <View style={styles.sfServiceGroupMain}>
              <Text style={[styles.sfServiceGroupTitle, { color: colors.textDark }]}>
                Kalkulator Dinas (SBM)
              </Text>
              <Text style={[styles.sfServiceGroupSub, { color: colors.textSecondary }]}>
                Simulasi uang harian, penginapan & transportasi
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      {/* C. Soft Sage / Deep Forest Helpdesk Panel */}
      <View
        testID="portal-services-helpdesk"
        style={[styles.sfHelpdeskCard, { backgroundColor: helpdeskBg }]}
      >
        <View style={styles.sfHelpdeskTop}>
          <View style={[styles.sfHelpdeskCircle, { backgroundColor: helpdeskCircleBg }]}>
            <Ionicons name="shield-checkmark-outline" size={20} color={colors.accentFg} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.sfHelpdeskTitle, { color: colors.textDark }]}>
              Butuh bantuan administrasi & TU?
            </Text>
            <Text style={[styles.sfHelpdeskSub, { color: colors.textSecondary }]}>
              Konsultasi SPPD, Visum, BMN & Cuti.
            </Text>
          </View>
        </View>

        <View style={[styles.sfHelpdeskDivider, { backgroundColor: helpdeskDivider }]} />

        <TouchableOpacity
          style={styles.sfHelpdeskEmailRow}
          activeOpacity={0.75}
          accessibilityRole="link"
          accessibilityLabel="Kirim email ke tu.bksdakaltim@ksdae.go.id"
          onPress={() => {
            void Linking.openURL("mailto:tu.bksdakaltim@ksdae.go.id").catch(() => {});
          }}
        >
          <Ionicons name="mail-outline" size={16} color={colors.accentFg} />
          <Text style={[styles.sfHelpdeskEmailText, { color: colors.accentFg }]}>
            tu.bksdakaltim@ksdae.go.id
          </Text>
          <Ionicons
            name="arrow-up-outline"
            size={15}
            color={colors.accentFg}
            style={{ transform: [{ rotate: "45deg" }] }}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}
