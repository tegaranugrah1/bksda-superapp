import React from "react";
import { ActivityIndicator, Image, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ProfileSetting } from "@/features/profile/ProfileSettingsModal";
import type { Employee, User } from "@/types/auth";
import { resolveMobilePhotoUrl } from "./portalAssetHelpers";
import {
  PORTAL_MODULE_ACCENTS,
  formatPortalRankDisplay,
  formatPortalRoleLabel,
  getPortalInitials,
} from "./portalHelpers";
import type { PortalServiceScreen, PortalViewProps } from "./portalViewTypes";

interface PortalProfileTabProps extends PortalViewProps {
  showHeader?: boolean;
  isDark?: boolean;
  user: User | null;
  employee: Employee | null;
  leaveBalance: any;
  canFetchLeaveBalance: boolean;
  myAssetsList: any[];
  activeLoansList: any[];
  failedProfilePhoto: string | null;
  setFailedProfilePhoto: (value: string | null) => void;
  profileNotice: string;
  setProfileNotice: (value: string) => void;
  setProfileSetting: (value: ProfileSetting | null) => void;
  setActiveTab: (value: string) => void;
  setLayananSubScreen: (value: PortalServiceScreen) => void;
  setBmnActiveTab: (value: "aset" | "pinjaman") => void;
  setProfilePasswordVisible: (value: boolean) => void;
  refreshUser: () => Promise<void>;
  refreshAllPortalData: () => void;
  handleLogout: () => void;
}

interface ProfileMenuItem {
  label: string;
  icon: string;
  iconBg: string;
  iconColor: string;
  action: () => void;
  loading?: boolean;
  testID?: string;
}

export function PortalProfileTab({
  showHeader = false,
  isDark = false,
  styles,
  colors,
  r,
  user,
  employee,
  leaveBalance,
  canFetchLeaveBalance,
  myAssetsList,
  activeLoansList,
  failedProfilePhoto,
  setFailedProfilePhoto,
  profileNotice,
  setProfileNotice,
  setProfileSetting,
  setActiveTab,
  setLayananSubScreen,
  setBmnActiveTab,
  setProfilePasswordVisible,
  refreshUser,
  refreshAllPortalData,
  handleLogout,
}: PortalProfileTabProps) {
  const [refreshingProfile, setRefreshingProfile] = React.useState(false);
  const [noticeTone, setNoticeTone] = React.useState<"success" | "error">("success");

  const dividerColor = "divider" in colors ? colors.divider : colors.glassBorder;
  const headerText = "headerText" in colors ? colors.headerText : colors.textDark;
  const headerSubText = "headerSubText" in colors ? colors.headerSubText : colors.textSecondary;
  const headerMutedText = "headerMutedText" in colors ? colors.headerMutedText : colors.textMuted;
  const softAccentBg = "softAccent" in colors ? colors.softAccent : colors.accentSoft;
  const modeKey = isDark ? "dark" : "light";

  const profileEmployee = employee || user?.employee || null;
  const profileName = profileEmployee?.name || user?.name || "Pengguna BKSDA";
  const profilePhoto = resolveMobilePhotoUrl(profileEmployee?.photo);
  const profileLeaveDays = leaveBalance?.sisa_cuti_tersedia ?? leaveBalance?.sisa_cuti_n;
  const profileLeaveLabel =
    profileLeaveDays == null ? "Belum tersedia" : `${profileLeaveDays} hari`;

  const formattedRank = formatPortalRankDisplay(profileEmployee?.rank);
  const positionOrRole =
    profileEmployee?.position || formatPortalRoleLabel(user?.role) || "Akun Portal";
  const showLeaveMetric = Boolean(profileEmployee) && canFetchLeaveBalance;
  const showAssetMetric = Boolean(profileEmployee);
  const showMetrics = showLeaveMetric || showAssetMetric;
  const stackSummaryCols = r.width < 300;

  const hasExplicitVerificationField = Boolean(
    user && Object.prototype.hasOwnProperty.call(user, "email_verified_at")
  );
  const isEmailUnverified =
    hasExplicitVerificationField &&
    (user as unknown as Record<string, unknown>)?.email_verified_at === null;

  const handleRefreshProfile = async () => {
    if (refreshingProfile) return;
    setRefreshingProfile(true);
    setNoticeTone("success");
    try {
      await refreshUser();
      setFailedProfilePhoto(null);
      refreshAllPortalData();
      setProfileNotice("Data profil diperbarui.");
    } catch {
      setNoticeTone("error");
      setProfileNotice("Data profil belum dapat diperbarui. Coba lagi.");
    } finally {
      setRefreshingProfile(false);
    }
  };

  const contactRows: { label: string; value: string | null | undefined; icon: string }[] = [
    { label: "Email", value: profileEmployee?.email || user?.email, icon: "mail-outline" },
    ...(profileEmployee
      ? [{ label: "Telepon", value: profileEmployee.phone, icon: "call-outline" }]
      : []),
    { label: "Username", value: user?.username, icon: "person-outline" },
    ...(!profileEmployee
      ? [
          {
            label: "Peran",
            value: formatPortalRoleLabel(user?.role) || "Akun Portal",
            icon: "shield-outline",
          },
        ]
      : []),
  ];

  const kepegawaianItems: ProfileMenuItem[] = profileEmployee
    ? [
        {
          testID: "portal-profile-menu-employment",
          label: "Pangkat, Jabatan & Unit Kerja",
          icon: "ribbon-outline",
          iconBg: PORTAL_MODULE_ACCENTS.kepegawaian[modeKey].bg,
          iconColor: PORTAL_MODULE_ACCENTS.kepegawaian[modeKey].fg,
          action: () => setProfileSetting("employment"),
        },
        {
          testID: "portal-profile-menu-surattugas",
          label: "Riwayat Surat Tugas & SPPD",
          icon: "document-text-outline",
          iconBg: softAccentBg,
          iconColor: colors.accentFg,
          action: () => setActiveTab("surattugas"),
        },
        {
          testID: "portal-profile-menu-cuti",
          label: "Riwayat Pengajuan Cuti",
          icon: "calendar-outline",
          iconBg: PORTAL_MODULE_ACCENTS.keuangan[modeKey].bg,
          iconColor: PORTAL_MODULE_ACCENTS.keuangan[modeKey].fg,
          action: () => {
            setActiveTab("layanan");
            setLayananSubScreen("cuti");
          },
        },
      ]
    : [];

  const accountSettingsItems: ProfileMenuItem[] = [
    {
      testID: "portal-profile-menu-password",
      label: "Keamanan Akun & Ubah Kata Sandi",
      icon: "shield-checkmark-outline",
      iconBg: colors.surfaceMuted,
      iconColor: colors.textSecondary,
      action: () => setProfilePasswordVisible(true),
    },
    {
      testID: "portal-profile-menu-refresh",
      label: refreshingProfile ? "Memperbarui Data Profil..." : "Perbarui Data Profil",
      icon: "refresh-outline",
      iconBg: colors.surfaceMuted,
      iconColor: colors.textSecondary,
      loading: refreshingProfile,
      action: () => {
        void handleRefreshProfile();
      },
    },
  ];

  const renderMenuGroup = (testID: string, title: string, items: ProfileMenuItem[]) => (
    <View testID={testID} style={styles.sfSectionBlock}>
      <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>{title}</Text>
      <View
        style={[
          styles.sfGroupedMenuCard,
          { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        ]}
      >
        {items.map((item, idx) => (
          <TouchableOpacity
            key={item.label}
            testID={item.testID}
            activeOpacity={0.75}
            disabled={item.loading}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={item.action}
            style={[
              styles.sfGroupedMenuRow,
              idx > 0 && { borderTopWidth: 1, borderTopColor: dividerColor },
            ]}
          >
            <View style={[styles.sfProfileMenuIconBox, { backgroundColor: item.iconBg }]}>
              {item.loading ? (
                <ActivityIndicator size="small" color={colors.accentFg} />
              ) : (
                <Ionicons name={item.icon as any} size={19} color={item.iconColor} />
              )}
            </View>
            <Text style={[styles.sfGroupedMenuLabel, { color: colors.textDark }]}>
              {item.label}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  return (
    <View style={styles.sfProfileStack}>
      {showHeader && (
        <View style={[styles.sfProfileHeader, { backgroundColor: colors.headerBg }]}>
          <View style={styles.sfProfileIdentityRow}>
            <View style={styles.sfProfileAvatarCol}>
              <View
                style={[
                  styles.sfProfileAvatar,
                  { width: 72, height: 72, backgroundColor: colors.accentSolid },
                ]}
              >
                {profilePhoto && failedProfilePhoto !== profilePhoto ? (
                  <Image
                    source={{ uri: profilePhoto }}
                    style={styles.sfProfilePhotoImg}
                    resizeMode="cover"
                    accessibilityLabel={`Foto ${profileName}`}
                    onError={() => setFailedProfilePhoto(profilePhoto)}
                  />
                ) : (
                  <Text
                    style={[
                      styles.sfProfileAvatarText,
                      { color: colors.accentOnSolid, fontSize: 24 },
                    ]}
                  >
                    {getPortalInitials(profileName)}
                  </Text>
                )}
              </View>
            </View>
            <View style={styles.sfProfileIdentityMain}>
              <Text style={[styles.sfProfileName, { color: headerText, fontSize: 19 }]}>
                {profileName}
              </Text>
              {Boolean(profileEmployee?.nip) && (
                <Text selectable style={[styles.sfProfileNip, { color: headerSubText }]}>
                  {`NIP ${profileEmployee?.nip}`}
                </Text>
              )}
              <Text style={[styles.sfProfileRole, { color: colors.accentFg }]}>
                {positionOrRole}
              </Text>
              {Boolean(formattedRank) && (
                <Text style={[styles.sfProfileSub, { color: headerMutedText }]}>
                  {formattedRank}
                </Text>
              )}
            </View>
          </View>
        </View>
      )}

      {Boolean(profileNotice) && (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.sfProfileNoticeBox,
            {
              backgroundColor: noticeTone === "error" ? colors.dangerBg : colors.successBg,
              borderColor: noticeTone === "error" ? colors.dangerBorder : colors.successBorder,
            },
          ]}
        >
          <Ionicons
            name={noticeTone === "error" ? "alert-circle-outline" : "checkmark-circle-outline"}
            size={18}
            color={noticeTone === "error" ? colors.dangerFg : colors.successFg}
          />
          <Text
            style={[
              styles.sfProfileNotice,
              { color: noticeTone === "error" ? colors.dangerFg : colors.successFg },
            ]}
          >
            {profileNotice}
          </Text>
        </View>
      )}

      {/* 1. Ringkasan pegawai (linked employee only — omitted cleanly for pure Super Admin) */}
      {showMetrics && (
        <View
          testID="portal-profile-summary"
          style={[
            styles.sfGroupedMetricsCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          <View style={stackSummaryCols ? styles.sfGroupedMetricsStack : styles.sfGroupedMetricsRow}>
            {showLeaveMetric && (
              <>
                <TouchableOpacity
                  testID="portal-profile-summary-cuti"
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Buka riwayat pengajuan cuti"
                  onPress={() => {
                    setActiveTab("layanan");
                    setLayananSubScreen("cuti");
                  }}
                  style={[styles.sfProfileStatCell, stackSummaryCols && styles.sfMetricCellStacked]}
                >
                  <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
                  <Text style={[styles.sfProfileStatLabel, { color: colors.textSecondary }]}>
                    Sisa cuti tahunan
                  </Text>
                  <Text
                    style={[
                      styles.sfProfileStatVal,
                      {
                        color: profileLeaveDays == null ? colors.textSecondary : colors.accentFg,
                        fontSize:
                          profileLeaveDays == null ? 15 : r.width < 360 ? 19 : 21,
                        lineHeight: profileLeaveDays == null ? 21 : 26,
                      },
                    ]}
                  >
                    {profileLeaveLabel}
                  </Text>
                </TouchableOpacity>
                <View
                  style={
                    stackSummaryCols
                      ? [styles.sfMetricDividerHorizontal, { backgroundColor: dividerColor }]
                      : [styles.sfMetricDividerVertical, { backgroundColor: dividerColor }]
                  }
                />
              </>
            )}

            <TouchableOpacity
              testID="portal-profile-summary-aset"
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Buka aset dan pinjaman BMN"
              onPress={() => {
                setActiveTab("layanan");
                setLayananSubScreen("bmn");
                setBmnActiveTab("aset");
              }}
              style={[styles.sfProfileStatCell, stackSummaryCols && styles.sfMetricCellStacked]}
            >
              <Ionicons name="cube-outline" size={18} color={colors.textSecondary} />
              <Text style={[styles.sfProfileStatLabel, { color: colors.textSecondary }]}>
                Aset & pinjaman
              </Text>
              <Text
                style={[
                  styles.sfProfileStatVal,
                  {
                    color: colors.accentFg,
                    fontSize: r.width < 360 ? 15.5 : r.width < 410 ? 17 : 18.5,
                    lineHeight: r.width < 360 ? 21 : r.width < 410 ? 24 : 25,
                  },
                ]}
              >
                {`${myAssetsList.length} aset · ${activeLoansList.length} pinjaman`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 2. Informasi kontak / Informasi akun */}
      <View testID="portal-profile-contact" style={styles.sfSectionBlock}>
        <View style={styles.sfSectionHeaderRow}>
          <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>
            {profileEmployee ? "Informasi kontak" : "Informasi akun"}
          </Text>
          <TouchableOpacity
            testID="portal-profile-edit-contact"
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Edit informasi kontak"
            onPress={() => {
              setNoticeTone("success");
              setProfileNotice("");
              setProfileSetting("contact");
            }}
            style={styles.sfProfileEditAction}
          >
            <Ionicons name="create-outline" size={16} color={colors.accentFg} />
            <Text style={[styles.sfProfileEditText, { color: colors.accentFg }]}>Edit</Text>
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.sfProfileGroupedCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          {contactRows.map((row, idx) => (
            <View
              key={row.label}
              style={[
                styles.sfProfileContactRow,
                idx > 0 && { borderTopWidth: 1, borderTopColor: dividerColor },
              ]}
            >
              <View style={styles.sfProfileContactIconWrap}>
                <Ionicons name={row.icon as any} size={18} color={colors.textMuted} />
              </View>
              <View style={styles.sfProfileContactBody}>
                <Text style={[styles.sfProfileContactLabel, { color: colors.textSecondary }]}>
                  {row.label}
                </Text>
                <Text selectable style={[styles.sfProfileContactValue, { color: colors.textDark }]}>
                  {row.value || "Belum diisi"}
                </Text>
              </View>
            </View>
          ))}

          {isEmailUnverified && (
            <View
              testID="portal-profile-email-unverified"
              style={[
                styles.sfProfileVerifyBanner,
                { backgroundColor: colors.warningBg, borderTopColor: colors.warningBorder },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={17} color={colors.warningFg} />
              <Text style={[styles.sfProfileVerifyText, { color: colors.warningFg }]}>
                Email belum terverifikasi. Gunakan Edit untuk memperbarui atau memicu pengiriman tautan verifikasi.
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* 3. Data kepegawaian (linked employee only) */}
      {kepegawaianItems.length > 0 &&
        renderMenuGroup("portal-profile-employment-group", "Data kepegawaian", kepegawaianItems)}

      {/* 4. Pengaturan akun */}
      {renderMenuGroup("portal-profile-settings-group", "Pengaturan akun", accountSettingsItems)}

      {/* 5. Logout Button */}
      <TouchableOpacity
        testID="portal-profile-logout"
        style={[
          styles.sfLogoutBtn,
          { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
        ]}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Keluar Akun"
        onPress={handleLogout}
      >
        <Ionicons name="log-out-outline" size={18} color={colors.dangerFg} />
        <Text style={[styles.sfLogoutBtnText, { color: colors.dangerFg }]}>Keluar Akun</Text>
      </TouchableOpacity>

      {/* 6. Institutional identity & copyright (exclusively on Profil Saya in authenticated Portal Mobile) */}
      <View
        testID="portal-profile-institution"
        style={[styles.sfInstitutionBlock, { borderTopColor: dividerColor }]}
      >
        <View style={styles.sfInstitutionLogos}>
          <Image
            source={require("../../../assets/kemenhutlogo.png")}
            style={styles.sfInstitutionLogo}
            resizeMode="contain"
            accessibilityLabel="Logo Kementerian Kehutanan Republik Indonesia"
          />
          <Image
            source={require("../../../assets/logo_bksda.png")}
            style={styles.sfInstitutionLogo}
            resizeMode="contain"
            accessibilityLabel="Logo Balai KSDA Kalimantan Timur"
          />
        </View>
        <Text style={[styles.sfInstitutionName, { color: colors.textDark }]}>
          Balai Konservasi Sumber Daya Alam Kalimantan Timur
        </Text>
        <Text style={[styles.sfInstitutionMinistry, { color: colors.textSecondary }]}>
          Kementerian Kehutanan Republik Indonesia
        </Text>
        <Text style={[styles.sfInstitutionCopyright, { color: colors.textMuted }]}>
          {`© ${new Date().getFullYear()} Balai KSDA Kalimantan Timur`}
        </Text>
      </View>
    </View>
  );
}
