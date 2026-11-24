import React from "react";
import { View, Text, TouchableOpacity, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { PortalViewProps, PortalServiceScreen } from "./portalViewTypes";
import type { Employee, User } from "@/types/auth";
import type { ProfileSetting } from "@/features/profile/ProfileSettingsModal";
import { resolveMobilePhotoUrl } from "./portalAssetHelpers";
import { formatPortalRankDisplay, formatPortalRoleLabel } from "./portalHelpers";

interface PortalProfileTabProps extends PortalViewProps {
  showHeader?: boolean;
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
  setProfilePasswordVisible: (value: boolean) => void;
  refreshUser: () => Promise<void>;
  refreshAllPortalData: () => void;
  handleLogout: () => void;
}

export function PortalProfileTab({
  showHeader = true,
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
  setProfilePasswordVisible,
  refreshUser,
  refreshAllPortalData,
  handleLogout,
}: PortalProfileTabProps) {
  const dividerColor = "divider" in colors ? colors.divider : colors.glassBorder;
  const headerText = "headerText" in colors ? colors.headerText : colors.textDark;
  const headerSubText = "headerSubText" in colors ? colors.headerSubText : colors.textSecondary;
  const headerMutedText = "headerMutedText" in colors ? colors.headerMutedText : colors.textMuted;

  const profileEmployee = employee || user?.employee;
  const profileName = profileEmployee?.name || user?.name || "Pengguna BKSDA";
  const profilePhoto = resolveMobilePhotoUrl(profileEmployee?.photo);
  const profileLeaveDays = leaveBalance?.sisa_cuti_tersedia ?? leaveBalance?.sisa_cuti_n;
  const profileLeaveLabel = !canFetchLeaveBalance
    ? "Tidak tersedia"
    : profileLeaveDays == null
    ? "Belum tersedia"
    : `${profileLeaveDays} Hari Kerja`;
  const formattedRank = formatPortalRankDisplay(profileEmployee?.rank);
  const positionOrRole = profileEmployee?.position || formatPortalRoleLabel(user?.role) || "Akun Portal";
  const showLeaveMetric = Boolean(profileEmployee) && canFetchLeaveBalance;
  const showMetrics = showLeaveMetric || myAssetsList.length > 0 || activeLoansList.length > 0;

  const menuActions = [
    {
      label: "Data Pangkat, Jabatan & Unit Kerja",
      icon: "ribbon-outline",
      color: colors.infoFg,
      action: () => setProfileSetting("employment"),
    },
    {
      label: "Riwayat Surat Tugas & SPPD",
      icon: "document-text-outline",
      color: colors.accentFg,
      action: () => setActiveTab("surattugas"),
    },
    {
      label: "Riwayat Pengajuan Cuti Online",
      icon: "calendar-outline",
      color: colors.warningFg,
      action: () => {
        setActiveTab("layanan");
        setLayananSubScreen("cuti");
      },
    },
    {
      label: "Keamanan Akun & Ubah Kata Sandi",
      icon: "shield-checkmark-outline",
      color: colors.textSecondary,
      action: () => setProfilePasswordVisible(true),
    },
    {
      label: "Perbarui Data Profil",
      icon: "refresh-outline",
      color: colors.accentFg,
      action: async () => {
        await refreshUser();
        refreshAllPortalData();
        setProfileNotice("Data profil diperbarui.");
      },
    },
  ];

  const contactRows: [string, string | null | undefined][] = [
    ["Email", profileEmployee?.email || user?.email],
    ...(profileEmployee ? [["Telepon", profileEmployee.phone] as [string, string | null | undefined]] : []),
    ["Username", user?.username],
  ];

  return (
    <View style={styles.sfProfileStack}>
      {showHeader && (
        <View style={styles.pageHeaderCol}>
          <Text style={[styles.pageMainTitle, { color: colors.textDark }]}>Profil Saya</Text>
          <Text style={[styles.pageMainSubtitle, { color: colors.textSecondary }]}>
            Identitas pegawai, kontak, dan pengaturan akun
          </Text>
        </View>
      )}

      {/* Identity section on Solid Soft Sage */}
      <View
        testID="portal-profile-identity"
        style={[styles.sfProfileIdentityCard, { backgroundColor: colors.headerBg }]}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Ubah foto profil"
          disabled={!profileEmployee}
          onPress={() => setProfileSetting("photo")}
          style={[styles.sfProfileAvatar, { backgroundColor: colors.accentSolid }]}
        >
          {profilePhoto && failedProfilePhoto !== profilePhoto ? (
            <Image
              source={{ uri: profilePhoto }}
              style={styles.profilePhoto}
              accessibilityLabel={`Foto ${profileName}`}
              onError={() => setFailedProfilePhoto(profilePhoto)}
            />
          ) : (
            <Text style={[styles.sfProfileAvatarText, { color: colors.accentOnSolid }]}>
              {profileName.charAt(0).toUpperCase()}
            </Text>
          )}
          {Boolean(profileEmployee) && (
            <View
              style={[
                styles.profileCamera,
                { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
              ]}
            >
              <Ionicons name="camera-outline" size={14} color={colors.accentFg} />
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.sfProfileIdentityMain}>
          <Text style={[styles.sfProfileName, { color: headerText }]}>{profileName}</Text>
          <Text selectable style={[styles.sfProfileNip, { color: headerSubText }]}>
            {profileEmployee?.nip ? `NIP ${profileEmployee.nip}` : `Username: ${user?.username || "—"}`}
          </Text>
          <Text style={[styles.sfProfileRole, { color: colors.accentFg }]}>{positionOrRole}</Text>
          {Boolean(formattedRank) && (
            <Text style={[styles.sfProfileSub, { color: headerMutedText }]}>{formattedRank}</Text>
          )}
          {Boolean(profileEmployee?.department) && (
            <Text style={[styles.sfProfileSub, { color: headerMutedText }]}>
              {profileEmployee?.department}
            </Text>
          )}
          {Boolean(profileEmployee) && (
            <View
              style={[
                styles.sfStatusPill,
                {
                  marginTop: 6,
                  alignSelf: "flex-start",
                  backgroundColor: profileEmployee?.is_active ? colors.successBg : colors.neutralBg,
                  borderColor: profileEmployee?.is_active ? colors.successBorder : colors.neutralBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.sfStatusPillText,
                  { color: profileEmployee?.is_active ? colors.successFg : colors.neutralFg },
                ]}
              >
                {profileEmployee?.is_active ? "Pegawai Aktif" : "Nonaktif"}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Grouped summary metrics */}
      {showMetrics && (
        <View
          style={[
            styles.sfGroupedMetricsCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
          ]}
        >
          <View style={styles.sfGroupedMetricsRow}>
            {showLeaveMetric && (
              <>
                <View style={styles.sfProfileStatCell}>
                  <Text style={[styles.sfProfileStatLabel, { color: colors.textSecondary }]}>
                    Sisa cuti tahunan
                  </Text>
                  <Text style={[styles.sfProfileStatVal, { color: colors.textDark }]}>
                    {profileLeaveLabel}
                  </Text>
                </View>
                <View style={[styles.sfMetricDividerVertical, { backgroundColor: dividerColor }]} />
              </>
            )}
            <View style={styles.sfProfileStatCell}>
              <Text style={[styles.sfProfileStatLabel, { color: colors.textSecondary }]}>
                Aset & pinjaman
              </Text>
              <Text style={[styles.sfProfileStatVal, { color: colors.accentFg }]}>
                {`${myAssetsList.length} aset · ${activeLoansList.length} pinjaman`}
              </Text>
            </View>
          </View>
        </View>
      )}

      {Boolean(profileNotice) && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.sfProfileNotice, { color: colors.accentFg }]}
        >
          {profileNotice}
        </Text>
      )}

      {/* Contact information card */}
      <View
        style={[
          styles.sfFunctionalCard,
          { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        ]}
      >
        <View style={styles.sfProfileContactHead}>
          <Text style={[styles.sfSectionHeading, { color: colors.textDark }]}>Informasi kontak</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Edit informasi kontak"
            onPress={() => {
              setProfileNotice("");
              setProfileSetting("contact");
            }}
            style={styles.profileEditButton}
          >
            <Ionicons name="create-outline" size={20} color={colors.accentFg} />
          </TouchableOpacity>
        </View>

        <View style={styles.sfProfileContactList}>
          {contactRows.map(([label, value], idx) => (
            <View
              key={label}
              style={[
                styles.sfProfileContactRow,
                idx > 0 && { borderTopWidth: 1, borderTopColor: dividerColor, paddingTop: 10 },
              ]}
            >
              <Text style={[styles.sfProfileContactLabel, { color: colors.textSecondary }]}>
                {label}
              </Text>
              <Text selectable style={[styles.sfProfileContactValue, { color: colors.textDark }]}>
                {value || "Belum diisi"}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Grouped Menu Actions List with horizontal dividers */}
      <View
        style={[
          styles.sfGroupedMenuCard,
          { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        ]}
      >
        {menuActions.map((item, idx) => (
          <TouchableOpacity
            key={item.label}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={item.action}
            style={[
              styles.sfGroupedMenuRow,
              idx > 0 && { borderTopWidth: 1, borderTopColor: dividerColor },
            ]}
          >
            <Ionicons name={item.icon as any} size={18} color={item.color} />
            <Text style={[styles.sfGroupedMenuLabel, { color: colors.textDark }]}>
              {item.label}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </View>

      {/* Logout Button */}
      <TouchableOpacity
        testID="portal-profile-logout"
        style={[
          styles.sfLogoutBtn,
          { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
        ]}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Keluar Akun (Logout)"
        onPress={handleLogout}
      >
        <Ionicons name="log-out-outline" size={18} color={colors.dangerFg} />
        <Text style={[styles.logoutBtnText, { color: colors.dangerFg }]}>
          Keluar Akun (Logout)
        </Text>
      </TouchableOpacity>

      {/* Institutional identity & copyright (exclusively on Profil Saya in authenticated Portal Mobile) */}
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
