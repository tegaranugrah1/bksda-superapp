import React, { useState } from "react";
import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  BackHandler,
  View,
  ScrollView,
  Platform,
} from "react-native";
import {
  PORTAL_5_TOKENS,
  usePortalResponsive,
  useTheme,
} from "../../theme/ThemeContext";
import { AnimateUiScreen } from "../../components/motion/AnimateUi";
import { useAuth } from "../auth/AuthProvider";
import { PratinjauSuratTugasModal } from "../../components/PratinjauSuratTugasModal";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ChangePasswordModal } from "../profile/ChangePasswordModal";
import { ProfileSettingsModal, type ProfileSetting } from "../profile/ProfileSettingsModal";
import { FormulirCutiModal } from "./FormulirCutiModal";
import { FormulirCutiPrintModal } from "../../components/FormulirCutiPrintModal";
import { PortalNotifications, usePortalNotifications } from "./PortalNotifications";
import { createPortalStyles } from "./portalStyles";
import { DashboardData } from "./types";
import { PortalHeader } from "./PortalHeader";
import {
  PORTAL_SOFT_FOREST_COLORS,
  formatPortalRankDisplay,
  formatPortalRoleLabel,
  getLeaveStatusMeta,
} from "./portalHelpers";
import { resolveMobilePhotoUrl } from "./portalAssetHelpers";
import { PortalBottomNav } from "./PortalBottomNav";
import { PortalHomeTab } from "./PortalHomeTab";
import { PortalQuickActionsModal } from "./PortalQuickActionsModal";
import { PortalLoansModal } from "./PortalLoansModal";
import { PortalSbmModal } from "./PortalSbmModal";
import { PortalLeaveCancelModal, PortalLeaveScanModal } from "./PortalLeaveModals";
import { PortalProfileTab } from "./PortalProfileTab";
import { PortalServicesMenu } from "./PortalServicesMenu";
import { PortalAssetsView } from "./PortalAssetsView";
import { PortalLeaveView } from "./PortalLeaveView";
import type { PortalServiceScreen } from "./portalViewTypes";
import { usePortalData } from "./usePortalData";
import { PortalTasksTab, type PortalTaskFilter } from "./PortalTasksTab";
import { PortalLeaveCardActions } from "./PortalLeaveCardActions";
import { usePortalLeaveActions } from "./usePortalLeaveActions";
import { usePortalAssignmentPreview } from "./usePortalAssignmentPreview";
export { extractSuratTugasDalamRangka } from "./portalHelpers";

interface PortalDashboardScreenProps {
  onNavigateToModule?: (moduleKey: string) => void;
  userProfile?: {
    name: string;
    nip: string;
    avatarUrl?: string;
  };
  dashboardData?: DashboardData;
  requestedTab?: "profile";
  onTabRequestHandled?: () => void;
}

function getLiveGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return "Selamat pagi";
  if (hour >= 11 && hour < 15) return "Selamat siang";
  if (hour >= 15 && hour < 18) return "Selamat sore";
  return "Selamat malam";
}

function formatTodayIndo(): string {
  const d = new Date();
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const months = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
  ];
  return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export const PortalDashboardScreen: React.FC<PortalDashboardScreenProps> = ({
  onNavigateToModule,
  userProfile,
  dashboardData,
  requestedTab,
  onTabRequestHandled,
}) => {
  const isScreenFocused = useIsFocused();
  const { isDark, toggleTheme } = useTheme();
  const { user, employee, logout, refreshUser } = useAuth();
  const insets = React.useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const r = usePortalResponsive();
  const styles = React.useMemo(() => createPortalStyles(r), [r]);

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    if (!document.getElementById("portal-jakarta-font")) {
      const link = document.createElement("link");
      link.id = "portal-jakarta-font";
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap";
      document.head.appendChild(link);
    }
    const bodyStyle = document.body?.style as any;
    if (bodyStyle) {
      bodyStyle.webkitFontSmoothing = "antialiased";
      bodyStyle.mozOsxFontSmoothing = "grayscale";
    }
  }, []);

  // Bottom Navigation state: 'dashboard' | 'surattugas' | 'layanan' | 'profile'
  const [activeTab, setActiveTab] = useState<string>("dashboard");
  const [profileSetting, setProfileSetting] = useState<ProfileSetting | null>(null);
  const [profilePasswordVisible, setProfilePasswordVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const notifications = usePortalNotifications();
  const [profileNotice, setProfileNotice] = useState("");
  const [failedProfilePhoto, setFailedProfilePhoto] = useState<string | null>(null);
  useFocusEffect(
    React.useCallback(() => {
      if (requestedTab) {
        setActiveTab(requestedTab);
        onTabRequestHandled?.();
      }
    }, [requestedTab, onTabRequestHandled])
  );

  const isDashboard = activeTab === "dashboard";
  const isProfile = activeTab === "profile";
  const colors = PORTAL_SOFT_FOREST_COLORS[isDark ? "dark" : "light"];

  // Center FAB Quick Action Modal
  const [fabModalVisible, setFabModalVisible] = useState(false);
  const fabButtonRef = React.useRef<any>(null);

  // SBM Calculator Modal
  const [sbmModalVisible, setSbmModalVisible] = useState(false);

  // Surat Tugas filter: 'all' | 'pending' | 'running' | 'completed'
  const [stFilter, setStFilter] = useState<PortalTaskFilter>("all");

  const { selectedPreviewSt, handleOpenStPreview, closeStPreview } = usePortalAssignmentPreview();

  // Layanan Sub-screens: 'menu' (cards) | 'bmn' (inventaris bmn screen) | 'cuti' (riwayat cuti screen)
  const [layananSubScreen, setLayananSubScreen] = useState<PortalServiceScreen>("menu");
  const [bmnActiveTab, setBmnActiveTab] = useState<"aset" | "pinjaman">("aset");
  const [bmnViewMode, setBmnViewMode] = useState<"grid" | "list">("list");
  const [failedBmnThumbs, setFailedBmnThumbs] = useState<Record<string, boolean>>({});
  const [bmnSearchQuery, setBmnSearchQuery] = useState("");
  const [bmnCategoryFilter, setBmnCategoryFilter] = useState<string>("all");
  const [cutiYearFilter, setCutiYearFilter] = useState<number | "all">("all");

  const [cutiModalVisible, setCutiModalVisible] = useState(false);
  const [pinjamanModalVisible, setPinjamanModalVisible] = useState(false);
  const {
    myStList,
    leaveRequests,
    leaveBalance,
    canFetchLeaveBalance,
    myAssetsList,
    activeLoansList,
    loanCheckNowTs,
    stStatus,
    loansStatus,
    assetsStatus,
    leaveRequestsStatus,
    leaveBalanceStatus,
    fetchMyLeaveRequests,
    fetchMyLeaveBalance,
    refreshAllPortalData,
  } = usePortalData(employee ?? user?.employee);

  React.useEffect(() => {
    if (Platform.OS !== "android" || !isScreenFocused) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (activeTab === "layanan" && layananSubScreen !== "menu") {
        setLayananSubScreen("menu");
        return true;
      }
      if (activeTab !== "dashboard") {
        setActiveTab("dashboard");
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [isScreenFocused, activeTab, layananSubScreen]);

  const {
    cutiPreviewItem,
    setCutiPreviewItem,
    cutiPreviewVisible,
    setCutiPreviewVisible,
    cancelLeaveTarget,
    setCancelLeaveTarget,
    isCancellingLeave,
    leaveScanModal,
    closeLeaveScanModal,
    handleOpenLeaveScan,
    handleConfirmCancelLeave,
  } = usePortalLeaveActions({ fetchMyLeaveRequests, fetchMyLeaveBalance });

  const resolvedSisaCuti =
    leaveBalance?.sisa_cuti_tersedia ?? leaveBalance?.sisa_cuti_n ?? null;

  const summary = dashboardData?.summary;
  const stBadgeCount =
    summary?.active_my_letters_count || summary?.pending_my_letters_count || myStList.length || 0;
  const assetsBadgeCount = myAssetsList.length;
  const shadowXs = PORTAL_5_TOKENS.shadow.xs(isDark);
  const shadowLg = PORTAL_5_TOKENS.shadow.lg(isDark);
  const cutiPendingHari = Number(leaveBalance?.pending_cuti_tahunan ?? 0);
  const pendingLeaveCount = React.useMemo(
    () =>
      leaveRequests.filter((req) => {
        const k = getLeaveStatusMeta(req).kind;
        return k === "pending" || k === "verified";
      }).length,
    [leaveRequests]
  );

  const linkedEmployee = employee ?? user?.employee ?? null;
  const canSubmitAssignment = Boolean(onNavigateToModule);
  const canSubmitLeave =
    Boolean(linkedEmployee) && canFetchLeaveBalance && linkedEmployee?.is_active !== false;
  const resolvedName =
    userProfile?.name || user?.name || linkedEmployee?.name || "Pengguna BKSDA";
  const resolvedJabatan =
    linkedEmployee?.position ||
    (user as any)?.position ||
    formatPortalRoleLabel(user?.role);
  const resolvedPangkat = linkedEmployee
    ? formatPortalRankDisplay(linkedEmployee?.rank || (user as any)?.rank)
    : "";
  const homeIdentifierLabel = linkedEmployee?.nip ? "NIP / Username" : "Username";
  const homeIdentifierValue = linkedEmployee?.nip || user?.username || "";
  const todayIndo = formatTodayIndo();
  const greetingText = getLiveGreeting();

  const profileDisplayName =
    linkedEmployee?.name || user?.name || resolvedName;
  const profilePhotoUrl = resolveMobilePhotoUrl(
    linkedEmployee?.photo ?? userProfile?.avatarUrl ?? null
  );
  const profilePhotoFailed = Boolean(profilePhotoUrl && failedProfilePhoto === profilePhotoUrl);
  const handleProfilePhotoError = () => {
    if (profilePhotoUrl) setFailedProfilePhoto(profilePhotoUrl);
  };
  const profileIdentifier = linkedEmployee?.nip
    ? `NIP ${linkedEmployee.nip}`
    : user?.username
    ? `Username: ${user.username}`
    : "";
  const profileStatusActive = linkedEmployee
    ? typeof linkedEmployee.is_active === "boolean"
      ? linkedEmployee.is_active
      : undefined
    : typeof user?.is_active === "boolean"
    ? user.is_active
    : undefined;
  const profileStatusLabel =
    profileStatusActive === undefined
      ? ""
      : linkedEmployee
      ? profileStatusActive
        ? "Pegawai aktif"
        : "Nonaktif"
      : profileStatusActive
      ? "Akun aktif"
      : "Akun nonaktif";

  const bottomContentPadding = r.size.bottomNavHeight + Math.max(12, insets.bottom + 8) + 44;

  const secondaryHeader = React.useMemo(() => {
    if (activeTab === "surattugas") {
      return {
        title: "Surat Tugas Saya",
        subtitle: "Daftar penugasan dinas & status pengajuan",
      };
    }
    if (activeTab === "layanan") {
      if (layananSubScreen === "bmn") {
        return {
          title: bmnActiveTab === "pinjaman" ? "Pinjaman Aktif" : "Aset Saya",
          subtitle: "Barang Milik Negara & peminjaman operasional",
          onBack: () => setLayananSubScreen("menu"),
        };
      }
      if (layananSubScreen === "cuti") {
        return {
          title: "Riwayat Pengajuan Cuti",
          subtitle: "Kuota tahunan & arsip permohonan cuti",
          onBack: () => setLayananSubScreen("menu"),
        };
      }
      return {
        title: "Layanan Terpadu ASN",
        subtitle: "Layanan mandiri operasional kedinasan",
      };
    }
    return {
      title: "Profil Saya",
      subtitle: "Identitas pegawai, kontak & pengaturan akun",
    };
  }, [activeTab, layananSubScreen, bmnActiveTab]);

  const renderLeaveCardActions = (req: any, beforeModalOpen?: () => void) => (
    <PortalLeaveCardActions
      styles={styles}
      colors={colors}
      r={r}
      req={req}
      beforeModalOpen={beforeModalOpen}
      handleOpenLeaveScan={handleOpenLeaveScan}
      setCancelLeaveTarget={setCancelLeaveTarget}
      setCutiPreviewItem={setCutiPreviewItem}
      setCutiPreviewVisible={setCutiPreviewVisible}
    />
  );

  const isLoanOverdue = (loan: any) => {
    const st = String(loan?.status || "").toLowerCase();
    const isBorrowed = st === "dipinjam" || st === "terlambat";
    const dueRaw = loan?.due_date || loan?.tanggal_kembali;
    const dueTs = dueRaw ? new Date(dueRaw).getTime() : NaN;
    return isBorrowed && (st === "terlambat" || (!Number.isNaN(dueTs) && dueTs < loanCheckNowTs));
  };
  const handleLogout = () => setLogoutModalVisible(true);

  return (
    <View
      testID="portal-surface"
      style={[
        styles.container,
        { backgroundColor: colors.headerBg },
      ]}
    >
      {isScreenFocused && <StatusBar style={isDark ? "light" : "dark"} />}

      <ScrollView
        style={styles.portalScroll}
        contentContainerStyle={styles.sfHomeScrollContent}
        showsVerticalScrollIndicator={false}
      >
        {isDashboard ? (
          <PortalHeader
            variant="home"
            styles={styles}
            colors={colors}
            r={r}
            isDark={isDark}
            toggleTheme={toggleTheme}
            notifications={notifications}
            setNotificationsVisible={setNotificationsVisible}
            todayText={todayIndo}
            greetingText={greetingText}
            displayName={resolvedName}
            profilePhotoUrl={profilePhotoUrl}
            photoFailed={profilePhotoFailed}
            onPhotoError={handleProfilePhotoError}
            identifierLabel={homeIdentifierLabel}
            identifierText={homeIdentifierValue}
            positionText={resolvedJabatan}
            rankText={resolvedPangkat}
            onPressProfile={() => setActiveTab("profile")}
          />
        ) : isProfile ? (
          <PortalHeader
            variant="profile"
            styles={styles}
            colors={colors}
            r={r}
            isDark={isDark}
            toggleTheme={toggleTheme}
            notifications={notifications}
            setNotificationsVisible={setNotificationsVisible}
            title="Profil Saya"
            profileName={profileDisplayName}
            profilePhotoUrl={profilePhotoUrl}
            photoFailed={Boolean(profilePhotoUrl && failedProfilePhoto === profilePhotoUrl)}
            onPhotoError={() => {
              if (profilePhotoUrl) setFailedProfilePhoto(profilePhotoUrl);
            }}
            canEditPhoto={Boolean(linkedEmployee)}
            onEditPhoto={() => {
              setProfileNotice("");
              setProfileSetting("photo");
            }}
            identifierText={profileIdentifier}
            positionText={linkedEmployee ? "" : resolvedJabatan}
            statusLabel={profileStatusLabel}
            statusActive={profileStatusActive}
          />
        ) : (
          <PortalHeader
            variant="contextual"
            styles={styles}
            colors={colors}
            r={r}
            isDark={isDark}
            toggleTheme={toggleTheme}
            notifications={notifications}
            setNotificationsVisible={setNotificationsVisible}
            title={secondaryHeader.title}
            subtitle={secondaryHeader.subtitle}
            onBack={secondaryHeader.onBack}
          />
        )}

        <View
          testID="portal-body"
          style={[
            styles.sfRoundedBody,
            {
              backgroundColor: colors.bgDark,
              paddingBottom: bottomContentPadding,
            },
          ]}
        >
          <AnimateUiScreen
            style={styles.contentWidthWrap}
            transitionKey={isDashboard ? "dashboard:home" : `${activeTab}:${layananSubScreen}`}
          >
            {isDashboard && (
              <PortalHomeTab
                isDark={isDark}
                styles={styles}
                colors={colors}
                r={r}
                shadowXs={shadowXs}
                userProfile={userProfile}
                user={user}
                employee={employee}
                stBadgeCount={stBadgeCount}
                resolvedSisaCuti={resolvedSisaCuti}
                assetsBadgeCount={assetsBadgeCount}
                myStList={myStList}
                activeLoansList={activeLoansList}
                stStatus={stStatus}
                loansStatus={loansStatus}
                onRetry={refreshAllPortalData}
                isLoanOverdue={isLoanOverdue}
                onNavigateToModule={onNavigateToModule}
                handleOpenStPreview={handleOpenStPreview}
                setActiveTab={setActiveTab}
                setLayananSubScreen={setLayananSubScreen}
                setBmnActiveTab={setBmnActiveTab}
                setPinjamanModalVisible={setPinjamanModalVisible}
              />
            )}

            {activeTab === "surattugas" && (
              <PortalTasksTab
                showHeader={false}
                styles={styles}
                colors={colors}
                r={r}
                shadowXs={shadowXs}
                displayStList={myStList}
                stStatus={stStatus}
                onRetry={refreshAllPortalData}
                stFilter={stFilter}
                setStFilter={setStFilter}
                handleOpenStPreview={handleOpenStPreview}
              />
            )}

            {activeTab === "layanan" && (
              <>
                {layananSubScreen === "menu" && (
                  <PortalServicesMenu
                    showHeader={false}
                    styles={styles}
                    colors={colors}
                    r={r}
                    shadowXs={shadowXs}
                    myAssetsList={myAssetsList}
                    activeLoansList={activeLoansList}
                    resolvedSisaCuti={resolvedSisaCuti}
                    displayLeaveRequests={leaveRequests}
                    pendingLeaveCount={pendingLeaveCount}
                    setLayananSubScreen={setLayananSubScreen}
                    setBmnActiveTab={setBmnActiveTab}
                    setSbmModalVisible={setSbmModalVisible}
                  />
                )}
                {layananSubScreen === "bmn" && (
                  <PortalAssetsView
                    showHeader={false}
                    styles={styles}
                    colors={colors}
                    r={r}
                    shadowXs={shadowXs}
                    myAssetsList={myAssetsList}
                    activeLoansList={activeLoansList}
                    assetsStatus={assetsStatus}
                    loansStatus={loansStatus}
                    onRetry={refreshAllPortalData}
                    bmnActiveTab={bmnActiveTab}
                    bmnSearchQuery={bmnSearchQuery}
                    bmnCategoryFilter={bmnCategoryFilter}
                    bmnViewMode={bmnViewMode}
                    failedBmnThumbs={failedBmnThumbs}
                    loanCheckNowTs={loanCheckNowTs}
                    isLoanOverdue={isLoanOverdue}
                    setLayananSubScreen={setLayananSubScreen}
                    setBmnActiveTab={setBmnActiveTab}
                    setBmnSearchQuery={setBmnSearchQuery}
                    setBmnCategoryFilter={setBmnCategoryFilter}
                    setBmnViewMode={setBmnViewMode}
                    setFailedBmnThumbs={setFailedBmnThumbs}
                  />
                )}
                {layananSubScreen === "cuti" && (
                  <PortalLeaveView
                    showHeader={false}
                    styles={styles}
                    colors={colors}
                    r={r}
                    shadowXs={shadowXs}
                    leaveBalance={leaveBalance}
                    resolvedSisaCuti={resolvedSisaCuti}
                    cutiPendingHari={cutiPendingHari}
                    leaveRequestsStatus={leaveRequestsStatus}
                    leaveBalanceStatus={leaveBalanceStatus}
                    onRetry={refreshAllPortalData}
                    cutiYearFilter={cutiYearFilter}
                    displayLeaveRequests={leaveRequests}
                    setLayananSubScreen={setLayananSubScreen}
                    setCutiModalVisible={setCutiModalVisible}
                    setCutiYearFilter={setCutiYearFilter}
                    renderLeaveCardActions={renderLeaveCardActions}
                  />
                )}
              </>
            )}

            {isProfile && (
              <PortalProfileTab
                showHeader={false}
                isDark={isDark}
                styles={styles}
                colors={colors}
                r={r}
                shadowXs={shadowXs}
                user={user}
                employee={employee}
                failedProfilePhoto={failedProfilePhoto}
                setFailedProfilePhoto={setFailedProfilePhoto}
                profileNotice={profileNotice}
                setProfileNotice={setProfileNotice}
                setProfileSetting={setProfileSetting}
                setActiveTab={setActiveTab}
                setLayananSubScreen={setLayananSubScreen}
                setProfilePasswordVisible={setProfilePasswordVisible}
                refreshUser={refreshUser}
                refreshAllPortalData={refreshAllPortalData}
                handleLogout={handleLogout}
              />
            )}
          </AnimateUiScreen>
        </View>
      </ScrollView>

      <PortalBottomNav
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        activeTab={activeTab}
        stBadgeCount={stBadgeCount}
        assetsBadgeCount={assetsBadgeCount}
        setActiveTab={setActiveTab}
        setLayananSubScreen={setLayananSubScreen}
        setFabModalVisible={setFabModalVisible}
        fabRef={fabButtonRef}
      />

      <PortalNotifications
        visible={notificationsVisible}
        model={notifications}
        onClose={() => setNotificationsVisible(false)}
        onSelect={(type) => {
          if (type === "surat_tugas") setActiveTab("surattugas");
          else if (type === "cuti" || type === "bmn") {
            setActiveTab("layanan");
            setLayananSubScreen(type === "cuti" ? "cuti" : "bmn");
          }
        }}
      />
      <ConfirmModal
        softForest
        visible={logoutModalVisible}
        title="Konfirmasi Logout"
        message="Apakah Anda yakin ingin keluar dari SuperApp BKSDA Kaltim?"
        confirmText="Ya, Keluar"
        cancelText="Batal"
        variant="danger"
        onCancel={() => setLogoutModalVisible(false)}
        onConfirm={() => {
          setLogoutModalVisible(false);
          void logout();
        }}
      />
      {profileSetting && (
        <ProfileSettingsModal
          mode={profileSetting}
          onClose={() => setProfileSetting(null)}
          onSaved={(message) => {
            setProfileSetting(null);
            setFailedProfilePhoto(null);
            setProfileNotice(message);
          }}
        />
      )}
      <ChangePasswordModal
        visible={profilePasswordVisible}
        onClose={() => setProfilePasswordVisible(false)}
        onSuccessLogout={() => {
          void logout();
        }}
      />

      <PortalQuickActionsModal
        isDark={isDark}
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        fabModalVisible={fabModalVisible}
        setFabModalVisible={setFabModalVisible}
        setCutiModalVisible={setCutiModalVisible}
        resolvedSisaCuti={resolvedSisaCuti}
        leaveBalanceStatus={leaveBalanceStatus}
        canSubmitAssignment={canSubmitAssignment}
        canSubmitLeave={canSubmitLeave}
        fabReturnFocusRef={fabButtonRef}
        onNavigateToModule={onNavigateToModule}
      />

      <PortalLoansModal
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        pinjamanModalVisible={pinjamanModalVisible}
        setPinjamanModalVisible={setPinjamanModalVisible}
        activeLoansList={activeLoansList}
      />

      <PortalSbmModal
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        sbmModalVisible={sbmModalVisible}
        setSbmModalVisible={setSbmModalVisible}
      />

      <PratinjauSuratTugasModal
        visible={!!selectedPreviewSt}
        data={selectedPreviewSt}
        onClose={closeStPreview}
      />

      <FormulirCutiModal
        visible={cutiModalVisible}
        balanceAvailable={resolvedSisaCuti != null}
        sisaCuti={Number(
          leaveBalance?.sisa_cuti_dapat_diajukan ??
            Math.max(0, (resolvedSisaCuti ?? 0) - cutiPendingHari)
        )}
        pendingCutiHari={cutiPendingHari}
        onClose={() => setCutiModalVisible(false)}
        onSuccess={() => {
          fetchMyLeaveRequests();
          fetchMyLeaveBalance();
        }}
      />

      <FormulirCutiPrintModal
        visible={cutiPreviewVisible}
        data={cutiPreviewItem}
        onClose={() => setCutiPreviewVisible(false)}
      />

      <PortalLeaveCancelModal
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        cancelLeaveTarget={cancelLeaveTarget}
        isCancellingLeave={isCancellingLeave}
        setCancelLeaveTarget={setCancelLeaveTarget}
        handleConfirmCancelLeave={handleConfirmCancelLeave}
      />

      <PortalLeaveScanModal
        styles={styles}
        colors={colors}
        r={r}
        shadowLg={shadowLg}
        leaveScanModal={leaveScanModal}
        closeLeaveScanModal={closeLeaveScanModal}
      />
    </View>
  );
};
