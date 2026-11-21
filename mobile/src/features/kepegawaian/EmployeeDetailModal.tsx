import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  Alert,
  TextInput,
  Image,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { RADIUS } from "../../theme";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { EmployeeAccessModal } from "./EmployeeAccessModal";
import {
  KepegawaianShell,
  useKepegawaianTheme,
  resolveEmployeeCategory,
  splitEmployeePlacement,
  type EmployeeCategory,
} from "./KepegawaianShell";
import { useAuth } from "../auth/AuthProvider";
import { apiClient } from "../../lib/api/client";
import {
  extractSuratTugasDalamRangka,
  formatDateIndo,
  formatSumberDanaLabel,
  getPortalStStatusMeta,
  getTonePalette,
  isCompletedSt,
  isPendingSt,
  isRunningSt,
} from "../dashboard/portalHelpers";
import { resolveMobilePhotoUrl } from "../dashboard/portalAssetHelpers";
import { PortalLeaveView } from "../dashboard/PortalLeaveView";
import { PortalLeaveCardActions } from "../dashboard/PortalLeaveCardActions";
import { PortalLeaveScanModal } from "../dashboard/PortalLeaveModals";
import { createPortalStyles } from "../dashboard/portalStyles";
import { usePortalLeaveActions } from "../dashboard/usePortalLeaveActions";
import {
  FormulirCutiPrintModal,
  type LeaveRequestPrintData,
} from "../../components/FormulirCutiPrintModal";
import {
  PratinjauSuratTugasModal,
  type PratinjauSuratTugasItem,
} from "../../components/PratinjauSuratTugasModal";

type DetailTab = "biodata" | "penugasan" | "cuti";
type StFilter = "all" | "pending" | "running" | "completed";
type PickerMode = "pangkat" | "unit" | "sub" | null;

const JENIS_OPTIONS: { value: EmployeeCategory; label: string }[] = [
  { value: "PNS", label: "PNS" },
  { value: "PPPK", label: "PPPK" },
  { value: "MMP", label: "MMP" },
];

const PANGKAT_PNS_OPTIONS = [
  "Juru Muda (I/a)",
  "Juru Muda Tingkat I (I/b)",
  "Juru (I/c)",
  "Juru Tingkat I (I/d)",
  "Pengatur Muda (II/a)",
  "Pengatur Muda Tingkat I (II/b)",
  "Pengatur (II/c)",
  "Pengatur Tingkat I (II/d)",
  "Penata Muda (III/a)",
  "Penata Muda Tingkat I (III/b)",
  "Penata (III/c)",
  "Penata Tingkat I (III/d)",
  "Pembina (IV/a)",
  "Pembina Tingkat I (IV/b)",
  "Pembina Utama Muda (IV/c)",
  "Pembina Utama Madya (IV/d)",
  "Pembina Utama (IV/e)",
];

const PANGKAT_PPPK_OPTIONS = Array.from({ length: 17 }, (_, i) => {
  const numerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII"];
  return `PPPK Golongan ${numerals[i]}`;
});

interface MasterLocation {
  id: string;
  name: string;
  code?: string | null;
  parent_id?: string | null;
  location_type?: string | null;
  unit_kerja?: string | null;
  parent?: { id: string; name: string } | null;
}

function isParentLocation(loc: MasterLocation): boolean {
  return loc.location_type === "balai" || loc.location_type === "seksi" || (!loc.parent_id && loc.location_type !== "room" && loc.location_type !== "resor");
}

function resolveLocationIds(
  locations: MasterLocation[],
  locationId: string | null | undefined,
  unitName: string,
  resorName?: string
): { parentId: string | null; childId: string | null; unitLabel: string; resorLabel: string } {
  const matched =
    (locationId ? locations.find((l) => l.id === locationId) : undefined) ||
    (resorName
      ? locations.find(
          (l) =>
            l.name.toLowerCase() === resorName.toLowerCase() ||
            (l.code && l.code.toLowerCase() === resorName.toLowerCase())
        )
      : undefined) ||
    locations.find(
      (l) =>
        isParentLocation(l) &&
        (l.name.toLowerCase() === unitName.toLowerCase() ||
          String(l.unit_kerja || "").toLowerCase() === unitName.toLowerCase())
    );

  if (!matched) {
    return { parentId: null, childId: null, unitLabel: unitName, resorLabel: resorName || "" };
  }
  if (matched.parent_id) {
    const parent = locations.find((l) => l.id === matched.parent_id);
    return {
      parentId: matched.parent_id,
      childId: matched.id,
      unitLabel: parent?.name || matched.parent?.name || unitName,
      resorLabel: matched.name,
    };
  }
  return {
    parentId: matched.id,
    childId: null,
    unitLabel: matched.name,
    resorLabel: resorName || "",
  };
}

interface EmployeeDetailModalProps {
  visible: boolean;
  onClose: () => void;
  employee: {
    id: string | number;
    name: string;
    nip: string;
    category?: EmployeeCategory;
    position?: string;
    workUnit?: string;
    resorUnit?: string;
    locationId?: string | null;
    rankGrade?: string;
    remainingLeaveDays?: number;
    role?: string;
    accessModules?: string[];
    isActive?: boolean;
  } | null;
  onEmployeeUpdated?: () => void;
}

interface DetailSnapshot {
  forId: string | null;
  data: any | null;
  error: string | null;
}

interface TabDataSnapshot {
  forId: string | null;
  loading: boolean;
  assignments: any[];
  assignmentsTotal: number | null;
  assignmentsError: string | null;
  leaveSummary: any | null;
  leaveRequests: any[];
  leaveError: string | null;
}

const EMPTY_TAB_DATA: TabDataSnapshot = {
  forId: null,
  loading: false,
  assignments: [],
  assignmentsTotal: null,
  assignmentsError: null,
  leaveSummary: null,
  leaveRequests: [],
  leaveError: null,
};

function cleanValue(val?: string | null): string {
  const trimmed = String(val ?? "").trim();
  return trimmed === "-" ? "" : trimmed;
}

function computeMasaKerjaDisplay(
  nip: string,
  category: EmployeeCategory,
  apiMasaKerja?: string | null
): string {
  if (category === "MMP") return "-";
  const fromApi = cleanValue(apiMasaKerja);
  if (fromApi) return fromApi;

  const digits = nip.replace(/\D/g, "");
  if (digits.length < 12) return "-";
  const yearAdmitted = parseInt(digits.slice(8, 12), 10);
  const now = new Date();
  const currentYear = now.getFullYear();
  if (isNaN(yearAdmitted) || yearAdmitted < 1950 || yearAdmitted > currentYear) return "-";

  const code13_14 = digits.length >= 14 ? parseInt(digits.slice(12, 14), 10) : 0;
  let totalMonths: number;
  if (code13_14 >= 1 && code13_14 <= 12) {
    totalMonths = Math.max(0, (currentYear - yearAdmitted) * 12 + (now.getMonth() + 1 - code13_14));
  } else {
    totalMonths = Math.max(0, currentYear - yearAdmitted) * 12;
  }

  return `${Math.floor(totalMonths / 12)} Tahun ${totalMonths % 12} Bulan`;
}

function formatNipDisplay(nip: string, category: EmployeeCategory): string {
  const clean = cleanValue(nip);
  if (!clean) return "-";
  if (category === "MMP") return `Username: ${clean}`;
  if (category === "PPPK") return `NIPPPK. ${clean}`;
  return `NIP. ${clean}`;
}

async function loadDetailSnapshot(
  empId: string,
  fallbackRecord: any,
  canWrite: boolean,
  actorUsername: string,
  onDetailReady: (snap: DetailSnapshot) => void
): Promise<TabDataSnapshot> {
  let rawDetail: any = null;
  const encodedEmpId = encodeURIComponent(String(empId));
  try {
    const res = await apiClient.get<any>(`/kepegawaian/employees/${encodedEmpId}`);
    rawDetail = res.data?.data ?? null;
    onDetailReady({ forId: empId, data: rawDetail, error: null });
  } catch (err: any) {
    onDetailReady({
      forId: empId,
      data: null,
      error: err?.response?.data?.message || "Sebagian detail lengkap gagal dimuat dari server.",
    });
  }

  const effectiveRecord = rawDetail ?? fallbackRecord;
  const effectiveNip = String(effectiveRecord?.nip || "").trim();
  const isSelf = Boolean(actorUsername && effectiveNip && actorUsername === effectiveNip);
  const canViewSensitive = canWrite || isSelf;
  const isMmp = resolveEmployeeCategory(effectiveRecord) === "MMP";

  if (!canViewSensitive) {
    return { ...EMPTY_TAB_DATA, forId: empId, loading: false };
  }

  const currentYear = new Date().getFullYear();
  const [stRes, leaveRes] = await Promise.allSettled([
    apiClient.get<any>(`/kepegawaian/employees/${encodedEmpId}/assignment-letters?per_page=10`),
    !isMmp
      ? apiClient.get<any>(`/kepegawaian/employees/${encodedEmpId}/leaves?year=${currentYear}`)
      : Promise.resolve(null),
  ]);

  const assignments =
    stRes.status === "fulfilled" && Array.isArray(stRes.value.data?.data) ? stRes.value.data.data : [];
  const assignmentsTotal =
    stRes.status === "fulfilled"
      ? typeof stRes.value.data?.meta?.total === "number"
        ? stRes.value.data.meta.total
        : assignments.length
      : null;
  const assignmentsError = stRes.status === "rejected" ? "Gagal memuat riwayat surat tugas." : null;

  const leavePayload = leaveRes.status === "fulfilled" ? leaveRes.value?.data : null;
  const leaveSummary = !isMmp && leaveRes.status === "fulfilled" ? leavePayload?.data ?? null : null;
  const leaveRequests =
    !isMmp && leaveRes.status === "fulfilled" && Array.isArray(leavePayload?.requests)
      ? leavePayload.requests
      : [];
  const leaveError = !isMmp && leaveRes.status === "rejected" ? "Gagal memuat data cuti pegawai." : null;

  return {
    forId: empId,
    loading: false,
    assignments,
    assignmentsTotal,
    assignmentsError,
    leaveSummary,
    leaveRequests,
    leaveError,
  };
}

export const EmployeeDetailModal: React.FC<EmployeeDetailModalProps> = ({
  visible,
  onClose,
  employee,
  onEmployeeUpdated,
}) => {
  const { colors, r, shadowXs, shadowLg } = useKepegawaianTheme();
  const portalStyles = useMemo(() => createPortalStyles(r), [r]);
  const { user } = useAuth();
  const { height: windowHeight } = useWindowDimensions();
  const [tabFadeAnim] = useState(() => new Animated.Value(1));
  const [listFadeAnim] = useState(() => new Animated.Value(1));
  const [stScrollAnim] = useState(() => new Animated.Value(0));
  const [stHoldMinHeight, setStHoldMinHeight] = useState(0);
  const [animTarget, setAnimTarget] = useState<"tab" | "list">("tab");

  const currentEmpId = employee?.id != null ? String(employee.id) : null;
  const fetchSeqRef = useRef(0);
  const previewSeqRef = useRef(0);
  const detailScrollRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef(0);
  const scrollViewportHeightRef = useRef(0);
  const tabSectionTopYRef = useRef(0);
  const tabNaturalHeightRef = useRef(0);
  const stSectionTopYRef = useRef(0);
  const stListOffsetYRef = useRef(0);
  const stNaturalHeightRef = useRef(0);
  const holdScopeRef = useRef<"tab" | "list" | null>(null);
  const stReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeRafRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (stReleaseTimerRef.current) clearTimeout(stReleaseTimerRef.current);
      if (fadeSafetyTimerRef.current) clearTimeout(fadeSafetyTimerRef.current);
      if (fadeRafRef.current != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(fadeRafRef.current);
      }
      stScrollAnim.removeAllListeners();
      stScrollAnim.stopAnimation();
      tabFadeAnim.stopAnimation();
      listFadeAnim.stopAnimation();
    },
    [tabFadeAnim, listFadeAnim, stScrollAnim]
  );

  const [tabState, setTabState] = useState<{ forId: string | null; tab: DetailTab }>({
    forId: null,
    tab: "biodata",
  });
  const [stFilterState, setStFilterState] = useState<{ forId: string | null; filter: StFilter }>({
    forId: null,
    filter: "all",
  });
  const [cutiYearState, setCutiYearState] = useState<{ forId: string | null; year: number | "all" }>({
    forId: null,
    year: "all",
  });
  const [previewState, setPreviewState] = useState<{
    forId: string | null;
    item: PratinjauSuratTugasItem | null;
  }>({
    forId: null,
    item: null,
  });
  const [detailState, setDetailState] = useState<DetailSnapshot>({
    forId: null,
    data: null,
    error: null,
  });
  const [tabData, setTabData] = useState<TabDataSnapshot>(EMPTY_TAB_DATA);
  const [photoFailedForId, setPhotoFailedForId] = useState<string | null>(null);

  const [accessModalVisible, setAccessModalVisible] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // Edit form states
  const [editJenis, setEditJenis] = useState<EmployeeCategory>("PNS");
  const [editNama, setEditNama] = useState("");
  const [editNip, setEditNip] = useState("");
  const [editJabatan, setEditJabatan] = useState("");
  const [editWorkUnit, setEditWorkUnit] = useState("");
  const [editResor, setEditResor] = useState("");
  const [editParentId, setEditParentId] = useState<string | null>(null);
  const [editChildId, setEditChildId] = useState<string | null>(null);
  const [editRankGrade, setEditRankGrade] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editTelepon, setEditTelepon] = useState("");
  const [activePicker, setActivePicker] = useState<PickerMode>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [masterLocations, setMasterLocations] = useState<MasterLocation[]>([]);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  const isSuperAdmin = user?.role === "super_admin" || user?.role === "superadmin";
  const kepegawaianModRole = (user as { module_roles?: Record<string, string> } | null)?.module_roles?.kepegawaian;
  const canWrite =
    isSuperAdmin ||
    (kepegawaianModRole
      ? ["admin", "super_admin", "superadmin"].includes(kepegawaianModRole)
      : user?.role === "admin");

  const actorUsername = user?.username ? String(user.username).trim() : "";

  const {
    cutiPreviewItem,
    setCutiPreviewItem,
    cutiPreviewVisible,
    setCutiPreviewVisible,
    setCancelLeaveTarget,
    leaveScanModal,
    closeLeaveScanModal,
    handleOpenLeaveScan,
    invalidateScans,
  } = usePortalLeaveActions({
    scanBasePath: canWrite ? "/kepegawaian/leave-requests" : "/me/leave-requests",
  });

  const reloadDetail = () => {
    if (!visible || !currentEmpId) return;
    const seq = ++fetchSeqRef.current;
    void loadDetailSnapshot(currentEmpId, employee, canWrite, actorUsername, (snap) => {
      if (seq === fetchSeqRef.current) setDetailState(snap);
    }).then((tabsSnap) => {
      if (seq === fetchSeqRef.current) setTabData(tabsSnap);
    });
  };

  useEffect(() => {
    if (!visible || !currentEmpId) return;
    let cancelled = false;
    const seq = ++fetchSeqRef.current;
    void loadDetailSnapshot(currentEmpId, employee, canWrite, actorUsername, (snap) => {
      if (!cancelled && seq === fetchSeqRef.current) setDetailState(snap);
    }).then((tabsSnap) => {
      if (!cancelled && seq === fetchSeqRef.current) setTabData(tabsSnap);
    });
    return () => {
      cancelled = true;
    };
  }, [visible, currentEmpId, canWrite, actorUsername, employee]);

  const editLocationSeedRef = useRef<{
    locationId: string | null;
    unitName: string;
    resorName?: string;
  }>({ locationId: null, unitName: "" });

  useEffect(() => {
    if (!editModalVisible) return;
    let cancelled = false;
    apiClient
      .get<any>("/locations?active_only=1")
      .then((res) => {
        if (cancelled) return;
        const rows: MasterLocation[] = Array.isArray(res.data?.data) ? res.data.data : [];
        setMasterLocations(rows);
        const seed = editLocationSeedRef.current;
        if (rows.length > 0 && seed.unitName) {
          const resolved = resolveLocationIds(rows, seed.locationId, seed.unitName, seed.resorName);
          if (resolved.parentId) {
            setEditParentId((prev) => prev || resolved.parentId);
            setEditChildId((prev) => prev || resolved.childId);
            setEditWorkUnit((prev) => prev || resolved.unitLabel);
            setEditResor((prev) => prev || resolved.resorLabel);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editModalVisible]);

  if (!employee) return null;

  const isDetailFresh = detailState.forId === currentEmpId && detailState.data !== null;
  const freshDetail = isDetailFresh ? detailState.data : null;
  const isDetailError = detailState.forId === currentEmpId ? detailState.error : null;

  const displayName = freshDetail?.nama_lengkap || freshDetail?.name || employee.name;
  const displayNip = freshDetail?.nip || employee.nip || "-";
  const category = resolveEmployeeCategory(freshDetail ?? employee);
  const isMmp = category === "MMP";
  const displayPosition = cleanValue(freshDetail?.jabatan) || cleanValue(employee.position) || "-";
  const placement = splitEmployeePlacement(freshDetail ?? employee);
  const displayRank = cleanValue(freshDetail?.pangkat_golongan) || cleanValue(employee.rankGrade) || "-";
  const displayEmail = cleanValue(freshDetail?.email);
  const displayTelepon = cleanValue(freshDetail?.telepon || freshDetail?.no_telepon);
  const displayBank = cleanValue(freshDetail?.nama_bank);
  const displayRekening = cleanValue(freshDetail?.nomor_rekening);
  const isActive = typeof freshDetail?.is_active === "boolean" ? freshDetail.is_active : employee.isActive ?? true;
  const statusLabel = freshDetail?.status_badge?.label || (isActive ? "Aktif Bertugas" : "Non-Aktif");
  const statusColorKey = freshDetail?.status_badge?.color || (isActive ? "emerald" : "rose");
  const masaKerjaDisplay = computeMasaKerjaDisplay(displayNip, category, freshDetail?.masa_kerja);

  const isSelfProfile = Boolean(
    user?.username && displayNip !== "-" && String(user.username).trim() === String(displayNip).trim()
  );
  const canViewSensitive = canWrite || isSelfProfile;

  const currentTabData = tabData.forId === currentEmpId ? tabData : EMPTY_TAB_DATA;
  const isLoadingTabs = currentTabData.forId !== currentEmpId || currentTabData.loading;

  const requestedTab: DetailTab = tabState.forId === currentEmpId ? tabState.tab : "biodata";
  const activeTab: DetailTab =
    !canViewSensitive && requestedTab !== "biodata"
      ? "biodata"
      : isMmp && requestedTab === "cuti"
      ? "biodata"
      : requestedTab;

  const resetFadeAnimations = () => {
    if (fadeSafetyTimerRef.current) {
      clearTimeout(fadeSafetyTimerRef.current);
      fadeSafetyTimerRef.current = null;
    }
    if (fadeRafRef.current != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
    tabFadeAnim.stopAnimation();
    listFadeAnim.stopAnimation();
    tabFadeAnim.setValue(1);
    listFadeAnim.setValue(1);
  };

  const clearStHold = () => {
    if (stReleaseTimerRef.current) {
      clearTimeout(stReleaseTimerRef.current);
      stReleaseTimerRef.current = null;
    }
    stScrollAnim.removeAllListeners();
    stScrollAnim.stopAnimation();
    holdScopeRef.current = null;
    setStHoldMinHeight(0);
  };

  const beginTransition = (scope: "tab" | "list", applyChange: () => void) => {
    if (stReleaseTimerRef.current) {
      clearTimeout(stReleaseTimerRef.current);
      stReleaseTimerRef.current = null;
    }
    stScrollAnim.removeAllListeners();
    stScrollAnim.stopAnimation();
    resetFadeAnimations();
    const prevHeight = scope === "tab" ? tabNaturalHeightRef.current : stNaturalHeightRef.current;
    if (scrollOffsetRef.current > 0 && prevHeight > 0) {
      holdScopeRef.current = scope;
      setStHoldMinHeight(prevHeight);
      stReleaseTimerRef.current = setTimeout(clearStHold, 650);
    } else {
      holdScopeRef.current = null;
      setStHoldMinHeight(0);
    }
    setAnimTarget(scope);
    const activeFade = scope === "tab" ? tabFadeAnim : listFadeAnim;
    activeFade.setValue(0);
    const startFade = () => {
      fadeRafRef.current = null;
      Animated.timing(activeFade, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (finished) {
          activeFade.setValue(1);
        }
        if (finished && fadeSafetyTimerRef.current) {
          clearTimeout(fadeSafetyTimerRef.current);
          fadeSafetyTimerRef.current = null;
        }
      });
    };
    fadeSafetyTimerRef.current = setTimeout(() => {
      fadeSafetyTimerRef.current = null;
      activeFade.setValue(1);
    }, 450);
    if (typeof requestAnimationFrame === "function") {
      fadeRafRef.current = requestAnimationFrame(startFade);
    } else {
      startFade();
    }
    applyChange();
  };

  const setActiveTab = (nextTab: DetailTab) => {
    if (!currentEmpId || nextTab === activeTab) return;
    stNaturalHeightRef.current = 0;
    stListOffsetYRef.current = 0;
    stSectionTopYRef.current = 0;
    beginTransition("tab", () => setTabState({ forId: currentEmpId, tab: nextTab }));
  };

  const handleSectionInnerLayout = (scope: "tab" | "list", naturalH: number) => {
    if (scope === "tab") tabNaturalHeightRef.current = naturalH;
    else stNaturalHeightRef.current = naturalH;
    if (holdScopeRef.current !== scope) return;
    holdScopeRef.current = null;
    const viewportH = scrollViewportHeightRef.current || windowHeight;
    const baseTopY =
      scope === "tab"
        ? tabSectionTopYRef.current
        : tabSectionTopYRef.current + stSectionTopYRef.current + stListOffsetYRef.current;
    const contentBottom = baseTopY + naturalH + 40;
    const targetMaxScroll = Math.max(0, contentBottom - viewportH);
    const startY = scrollOffsetRef.current;
    if (startY > targetMaxScroll + 4) {
      if (stReleaseTimerRef.current) {
        clearTimeout(stReleaseTimerRef.current);
        stReleaseTimerRef.current = null;
      }
      stScrollAnim.removeAllListeners();
      stScrollAnim.stopAnimation();
      stScrollAnim.setValue(0);
      stScrollAnim.addListener(({ value }) => {
        const nextY = startY + (targetMaxScroll - startY) * value;
        detailScrollRef.current?.scrollTo({ y: nextY, animated: false });
      });
      stReleaseTimerRef.current = setTimeout(clearStHold, 650);
      Animated.timing(stScrollAnim, {
        toValue: 1,
        duration: 460,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) clearStHold();
      });
    } else {
      clearStHold();
    }
  };

  const getAnimatedWrapStyle = (scope: "tab" | "list") => {
    const fadeAnim = scope === "tab" ? tabFadeAnim : listFadeAnim;
    return {
      minHeight: animTarget === scope ? stHoldMinHeight : 0,
      opacity: fadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
      transform: [
        { translateY: fadeAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
      ],
    };
  };

  const renderAnimatedListWrap = (
    prefix: "detail-st" | "detail-cuti",
    children: React.ReactNode
  ) => (
    <Animated.View
      testID={`${prefix}-list-wrap`}
      onLayout={(e) => {
        stListOffsetYRef.current = e.nativeEvent.layout.y;
      }}
      style={getAnimatedWrapStyle("list")}
    >
      <View
        testID={`${prefix}-inner-wrap`}
        onLayout={(e) => handleSectionInnerLayout("list", e.nativeEvent.layout.height)}
      >
        {children}
      </View>
    </Animated.View>
  );

  const activeStFilter: StFilter =
    stFilterState.forId === currentEmpId ? stFilterState.filter : "all";
  const setActiveStFilter = (nextFilter: StFilter) => {
    if (!currentEmpId || nextFilter === activeStFilter) return;
    beginTransition("list", () => setStFilterState({ forId: currentEmpId, filter: nextFilter }));
  };

  const leaveBalance = currentTabData.leaveSummary;
  const resolvedSisaCuti =
    leaveBalance?.sisa_cuti_tersedia != null
      ? Number(leaveBalance.sisa_cuti_tersedia)
      : leaveBalance?.sisa_cuti_n != null
      ? Number(leaveBalance.sisa_cuti_n)
      : null;
  const cutiPendingHari = Number(leaveBalance?.pending_cuti_tahunan ?? 0);
  const activeCutiYear: number | "all" =
    cutiYearState.forId === currentEmpId ? cutiYearState.year : "all";
  const setActiveCutiYear = (nextYear: number | "all") => {
    if (!currentEmpId || nextYear === activeCutiYear) return;
    beginTransition("list", () => setCutiYearState({ forId: currentEmpId, year: nextYear }));
  };
  const enrichedLeaveRequests: LeaveRequestPrintData[] = currentTabData.leaveRequests.map((req: any) => ({
    ...req,
    telepon: req?.telepon || displayTelepon || "-",
    masa_kerja: req?.masa_kerja || (masaKerjaDisplay !== "-" ? masaKerjaDisplay : undefined),
    sisa_n2:
      req?.sisa_n2 ?? (leaveBalance?.hak_n2_diakui != null ? Number(leaveBalance.hak_n2_diakui) : undefined),
    sisa_n1:
      req?.sisa_n1 ?? (leaveBalance?.hak_n1_diakui != null ? Number(leaveBalance.hak_n1_diakui) : undefined),
    sisa_n0:
      req?.sisa_n0 ??
      (leaveBalance?.sisa_cuti_n != null
        ? Number(leaveBalance.sisa_cuti_n)
        : leaveBalance?.hak_cuti_n != null && leaveBalance?.cuti_terpakai_n0 != null
        ? Math.max(0, Number(leaveBalance.hak_cuti_n) - Number(leaveBalance.cuti_terpakai_n0))
        : resolvedSisaCuti ?? undefined),
    employee: {
      nama_lengkap: displayName,
      nip: displayNip !== "-" ? displayNip : "",
      jabatan: displayPosition !== "-" ? displayPosition : "",
      satuan_kerja: placement.unitName || "Balai KSDA Kalimantan Timur",
      resor: placement.resorName || null,
      pangkat_golongan: displayRank !== "-" ? displayRank : "",
      ...req?.employee,
    },
  }));
  const activePreviewSt: PratinjauSuratTugasItem | null =
    previewState.forId === currentEmpId ? previewState.item : null;

  const assignments = currentTabData.assignments;
  const pendingAssignments = assignments.filter(isPendingSt);
  const runningAssignments = assignments.filter(isRunningSt);
  const completedAssignments = assignments.filter(isCompletedSt);
  const filteredAssignments =
    activeStFilter === "pending"
      ? pendingAssignments
      : activeStFilter === "running"
      ? runningAssignments
      : activeStFilter === "completed"
      ? completedAssignments
      : assignments;

  const photoUrl = photoFailedForId === currentEmpId ? null : resolveMobilePhotoUrl(freshDetail?.foto_url);
  const avatarInitial = (displayName.charAt(0) || "P").toUpperCase();

  const categoryTone =
    category === "MMP"
      ? getTonePalette(colors, "success")
      : category === "PPPK"
      ? getTonePalette(colors, "warning")
      : getTonePalette(colors, "accent");

  const statusTone =
    statusColorKey === "emerald"
      ? getTonePalette(colors, "success")
      : statusColorKey === "amber"
      ? getTonePalette(colors, "warning")
      : statusColorKey === "rose" || !isActive
      ? getTonePalette(colors, "danger")
      : getTonePalette(colors, "neutral");

  const parentLocations = masterLocations
    .filter(isParentLocation)
    .sort((a, b) => {
      if (a.location_type === "balai" && b.location_type !== "balai") return -1;
      if (a.location_type !== "balai" && b.location_type === "balai") return 1;
      return a.name.localeCompare(b.name, "id");
    });

  const childLocations = editParentId
    ? masterLocations
        .filter((l) => !isParentLocation(l) && l.parent_id === editParentId)
        .sort((a, b) => a.name.localeCompare(b.name, "id"))
    : [];

  const handleSelectJenis = (nextJenis: EmployeeCategory) => {
    setEditJenis(nextJenis);
    if (nextJenis === "MMP") {
      setEditRankGrade("");
      return;
    }
    const validList = nextJenis === "PPPK" ? PANGKAT_PPPK_OPTIONS : PANGKAT_PNS_OPTIONS;
    if (!validList.includes(editRankGrade)) {
      setEditRankGrade("");
    }
  };

  const handleOpenEdit = () => {
    const locId = freshDetail?.location_id ?? employee.locationId ?? null;
    editLocationSeedRef.current = {
      locationId: locId,
      unitName: placement.unitName,
      resorName: placement.resorName,
    };
    const resolved =
      masterLocations.length > 0
        ? resolveLocationIds(masterLocations, locId, placement.unitName, placement.resorName)
        : {
            parentId: null,
            childId: null,
            unitLabel: placement.unitName,
            resorLabel: placement.resorName || "",
          };

    setEditJenis(category);
    setEditNama(displayName);
    setEditNip(displayNip === "-" ? "" : displayNip);
    setEditJabatan(displayPosition === "-" ? "" : displayPosition);
    setEditParentId(resolved.parentId);
    setEditChildId(resolved.childId);
    setEditWorkUnit(resolved.unitLabel);
    setEditResor(resolved.resorLabel);
    setEditRankGrade(category === "MMP" || displayRank === "-" ? "" : displayRank);
    setEditEmail(displayEmail);
    setEditTelepon(displayTelepon);
    setActivePicker(null);
    setPickerSearch("");
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    if (!editNama.trim()) {
      Alert.alert("Perhatian", "Silakan masukkan Nama Lengkap Pegawai.");
      return;
    }
    if (editJenis !== "MMP" && !editNip.trim()) {
      Alert.alert("Perhatian", `Silakan masukkan ${editJenis === "PPPK" ? "NIPPPK" : "NIP"} pegawai.`);
      return;
    }

    setIsSubmittingEdit(true);
    try {
      const targetNip =
        editJenis === "MMP"
          ? editNip.trim().toUpperCase().startsWith("MMP-")
            ? editNip.trim()
            : ""
          : editNip.trim();
      const targetLocationId = editChildId || editParentId || null;

      await apiClient.put(`/kepegawaian/employees/${encodeURIComponent(String(employee.id))}`, {
        jenis_pegawai: editJenis,
        nama_lengkap: editNama.trim(),
        nip: targetNip,
        jabatan: editJabatan.trim() || null,
        satuan_kerja: editWorkUnit.trim() || null,
        resor: editResor.trim() || null,
        location_id: targetLocationId,
        pangkat_golongan: editJenis === "MMP" ? null : editRankGrade.trim() || null,
        email: editEmail.trim() || null,
        telepon: editTelepon.trim() || null,
      });
      setEditModalVisible(false);
      reloadDetail();
      onEmployeeUpdated?.();
      Alert.alert("Berhasil", `Data pegawai ${editNama.trim()} berhasil diperbarui.`);
    } catch (err: any) {
      Alert.alert(
        "Gagal Menyimpan",
        err?.response?.data?.message || "Tidak dapat menyimpan perubahan data pegawai."
      );
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleConfirmResetPassword = async () => {
    setResetModalVisible(false);
    setIsResettingPassword(true);
    try {
      const response = await apiClient.post<any>(
        `/kepegawaian/employees/${encodeURIComponent(String(employee.id))}/reset-password`
      );
      const tempPass = response.data?.temporary_password;
      const serverMsg = response.data?.message || `Kata sandi pegawai ${displayName} berhasil direset.`;
      Alert.alert(
        "Kata Sandi Direset",
        tempPass
          ? `${serverMsg}\n\nKata sandi sementara: ${tempPass}\n\nHarap segera sampaikan kepada pegawai yang bersangkutan.`
          : serverMsg
      );
    } catch (err: any) {
      Alert.alert(
        "Gagal Reset Password",
        err?.response?.data?.message || "Tidak dapat mereset kata sandi pegawai."
      );
    } finally {
      setIsResettingPassword(false);
    }
  };

  const handleCloseDetail = () => {
    clearStHold();
    resetFadeAnimations();
    tabNaturalHeightRef.current = 0;
    stNaturalHeightRef.current = 0;
    scrollOffsetRef.current = 0;
    closeLeaveScanModal();
    invalidateScans();
    setCutiPreviewVisible(false);
    setCutiPreviewItem(null);
    previewSeqRef.current += 1;
    setPreviewState({ forId: null, item: null });
    onClose();
  };

  const handleOpenStPreview = async (st: any) => {
    if (!st || !currentEmpId) return;
    const reqEmpId = currentEmpId;
    const seq = ++previewSeqRef.current;
    setPreviewState({ forId: reqEmpId, item: st as PratinjauSuratTugasItem });
    if (!st.id) return;
    try {
      const response = await apiClient.get<{ data?: PratinjauSuratTugasItem }>(
        `/surat-tugas/${encodeURIComponent(String(st.id))}`
      );
      if (seq === previewSeqRef.current && response.data?.data) {
        setPreviewState({ forId: reqEmpId, item: response.data.data });
      }
    } catch {
      // Tetap tampilkan ringkasan ST saat detail lengkap gagal diambil
    }
  };

  const infoRows: {
    key: string;
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    value: string;
    subValue?: string;
    mutedEmpty?: boolean;
    selectable?: boolean;
    badgeText?: string;
  }[] = [
    { key: "jabatan", icon: "briefcase-outline", label: "Jabatan", value: displayPosition },
    {
      key: "unit",
      icon: "business-outline",
      label: "Unit Kerja",
      value: placement.unitName,
      subValue: placement.resorName,
    },
    ...(!isMmp
      ? [{ key: "rank", icon: "ribbon-outline" as const, label: "Pangkat & Golongan", value: displayRank }]
      : []),
    {
      key: "email",
      icon: "mail-outline",
      label: "Email Akun Resmi",
      value: displayEmail || "Belum diatur",
      mutedEmpty: !displayEmail,
      selectable: Boolean(displayEmail),
    },
    {
      key: "phone",
      icon: "call-outline",
      label: "Telepon / WhatsApp",
      value: displayTelepon || "Belum diatur",
      mutedEmpty: !displayTelepon,
      selectable: Boolean(displayTelepon),
    },
    ...(!isMmp && canViewSensitive
      ? [
          {
            key: "bank",
            icon: "card-outline" as const,
            label: "Rekening Penyalur",
            value: displayRekening || "Belum diinput",
            badgeText: displayBank || undefined,
            mutedEmpty: !displayRekening,
            selectable: Boolean(displayRekening),
          },
        ]
      : []),
  ];

  const metricCards: {
    key: DetailTab;
    label: string;
    value: string;
    sub: string;
    icon: keyof typeof Ionicons.glyphMap;
    tone: ReturnType<typeof getTonePalette>;
  }[] = [
    {
      key: "biodata",
      label: "MASA KERJA",
      value: masaKerjaDisplay,
      sub: isMmp ? "Mitra Polhut" : "Pengabdian Resmi",
      icon: "ribbon-outline",
      tone: getTonePalette(colors, "warning"),
    },
    ...(canViewSensitive
      ? [
          {
            key: "penugasan" as const,
            label: "PENUGASAN",
            value: currentTabData.assignmentsTotal != null ? String(currentTabData.assignmentsTotal) : "—",
            sub: "Total Surat Tugas",
            icon: "document-text-outline" as const,
            tone: getTonePalette(colors, "accent"),
          },
        ]
      : []),
    ...(!isMmp && canViewSensitive
      ? [
          {
            key: "cuti" as const,
            label: "SISA CUTI",
            value:
              currentTabData.leaveSummary?.sisa_cuti_tersedia != null
                ? `${currentTabData.leaveSummary.sisa_cuti_tersedia} Hari`
                : "—",
            sub: `Tahun ${new Date().getFullYear()}`,
            icon: "calendar-outline" as const,
            tone: getTonePalette(colors, "success"),
          },
        ]
      : []),
  ];

  const tabs: {
    key: DetailTab;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    badge?: string;
  }[] = [
    { key: "biodata", label: "Biodata", icon: "person-outline" },
    ...(canViewSensitive
      ? [
          {
            key: "penugasan" as const,
            label: "Penugasan",
            icon: "document-text-outline" as const,
            badge:
              currentTabData.assignmentsTotal != null ? String(currentTabData.assignmentsTotal) : undefined,
          },
        ]
      : []),
    ...(!isMmp && canViewSensitive
      ? [
          {
            key: "cuti" as const,
            label: "Cuti",
            icon: "calendar-outline" as const,
            badge:
              currentTabData.leaveSummary?.sisa_cuti_tersedia != null
                ? `${currentTabData.leaveSummary.sisa_cuti_tersedia}h`
                : undefined,
          },
        ]
      : []),
  ];

  const biodataFields: { label: string; value: string; valueColor?: string }[] = [
    { label: isMmp ? "USERNAME PORTAL" : category === "PPPK" ? "NIPPPK" : "NIP", value: displayNip },
    { label: "NAMA LENGKAP", value: displayName },
    { label: "KATEGORI PEGAWAI", value: category === "PPPK" ? "PPPK (P3K)" : category },
    { label: "JABATAN", value: displayPosition },
    { label: "UNIT KERJA / SEKSI", value: placement.unitName },
    ...(placement.resorName ? [{ label: "RESOR / SUB-PENEMPATAN", value: placement.resorName }] : []),
    ...(!isMmp ? [{ label: "PANGKAT / GOLONGAN", value: displayRank }] : []),
    { label: "MASA KERJA", value: masaKerjaDisplay },
    { label: "STATUS", value: statusLabel, valueColor: statusTone.fg },
    { label: "EMAIL", value: displayEmail || "-" },
    { label: "TELEPON / WHATSAPP", value: displayTelepon || "-" },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={handleCloseDetail}>
      <KepegawaianShell title="Detail Pegawai" onBackPress={handleCloseDetail}>
        <ScrollView
          ref={detailScrollRef}
          onLayout={(e) => {
            scrollViewportHeightRef.current = e.nativeEvent.layout.height;
          }}
          onScroll={(e) => {
            scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
          }}
          onScrollBeginDrag={clearStHold}
          scrollEventThrottle={16}
          contentContainerStyle={[
            styles.scrollContent,
            {
              maxWidth: 680,
              width: "100%",
              alignSelf: "center",
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {isDetailError ? (
            <GlassCard style={[styles.noticeBanner, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}>
              <Text style={[styles.noticeBannerText, { color: colors.dangerFg }]}>{isDetailError}</Text>
            </GlassCard>
          ) : null}

          {/* Profile Cockpit Card (Web Detail Pegawai structure, Kepegawaian mobile styling) */}
          <GlassCard style={[styles.cockpitCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            <View style={[styles.cockpitTop, { borderBottomColor: colors.glassBorder }]}>
              <View style={styles.avatarWrap}>
                <View
                  style={[
                    styles.avatarBox,
                    { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                  ]}
                >
                  {photoUrl ? (
                    <Image
                      source={{ uri: photoUrl }}
                      style={styles.avatarPhoto}
                      accessibilityLabel={`Foto ${displayName}`}
                      onError={() => setPhotoFailedForId(currentEmpId)}
                    />
                  ) : (
                    <Text style={[styles.avatarInitial, { color: colors.accentFg }]}>{avatarInitial}</Text>
                  )}
                </View>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: isActive ? colors.successFg : colors.dangerSolid,
                      borderColor: colors.cardBg,
                    },
                  ]}
                />
              </View>

              <Text style={[styles.profileName, { color: colors.textDark }]}>{displayName}</Text>

              <View style={styles.badgeRow}>
                <View
                  testID="detail-category-badge"
                  style={[styles.pillBadge, { backgroundColor: categoryTone.bg, borderColor: categoryTone.border }]}
                >
                  <Text style={[styles.pillBadgeText, { color: categoryTone.fg }]}>
                    {category === "PPPK" ? "PPPK (P3K)" : category}
                  </Text>
                </View>
                <View
                  testID="detail-status-badge"
                  style={[styles.pillBadge, { backgroundColor: statusTone.bg, borderColor: statusTone.border }]}
                >
                  <Ionicons name="checkmark-circle-outline" size={12} color={statusTone.fg} />
                  <Text style={[styles.pillBadgeText, { color: statusTone.fg }]}>{statusLabel}</Text>
                </View>
              </View>

              <View
                style={[
                  styles.nipChip,
                  { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                ]}
              >
                <Text selectable style={[styles.nipChipText, { color: colors.textSecondary }]}>
                  {formatNipDisplay(displayNip, category)}
                </Text>
              </View>
            </View>

            {/* Structured Info Rows */}
            <View style={styles.infoList}>
              {infoRows.map((row) => (
                <View key={row.key} style={styles.infoRow}>
                  <View style={[styles.infoIconBox, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}>
                    <Ionicons name={row.icon} size={15} color={colors.accentFg} />
                  </View>
                  <View style={styles.infoBody}>
                    <View style={styles.infoLabelRow}>
                      <Text style={[styles.infoLabel, { color: colors.textMuted }]}>{row.label}</Text>
                      {row.badgeText ? (
                        <View style={[styles.bankBadge, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
                          <Text style={[styles.bankBadgeText, { color: colors.textSecondary }]}>{row.badgeText}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      selectable={row.selectable}
                      style={[
                        styles.infoValue,
                        { color: row.mutedEmpty ? colors.textMuted : colors.textDark },
                        row.mutedEmpty && styles.infoMutedItalic,
                      ]}
                    >
                      {row.value}
                    </Text>
                    {row.subValue ? (
                      <Text style={[styles.infoSubValue, { color: colors.textMuted }]}>{row.subValue}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>

            {/* Admin Action Bar (Role-gated) */}
            {(canWrite || isSuperAdmin) ? (
              <View style={[styles.adminActionsBar, { borderTopColor: colors.glassBorder }]}>
                {canWrite ? (
                  <TouchableOpacity
                    testID="detail-edit-btn"
                    style={[
                      styles.adminActionBtn,
                      { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                    ]}
                    onPress={handleOpenEdit}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Ionicons name="create-outline" size={15} color={colors.accentFg} />
                    <Text style={[styles.adminActionText, { color: colors.accentFg }]}>Edit Data</Text>
                  </TouchableOpacity>
                ) : null}

                {isSuperAdmin ? (
                  <TouchableOpacity
                    testID="detail-access-btn"
                    style={[
                      styles.adminActionBtn,
                      { backgroundColor: colors.successBg, borderColor: colors.successBorder },
                    ]}
                    onPress={() => setAccessModalVisible(true)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Ionicons name="shield-checkmark-outline" size={15} color={colors.successFg} />
                    <Text style={[styles.adminActionText, { color: colors.successFg }]}>Kelola Akses</Text>
                  </TouchableOpacity>
                ) : null}

                {canWrite ? (
                  <TouchableOpacity
                    testID="detail-reset-pw-btn"
                    disabled={isResettingPassword}
                    style={[
                      styles.adminActionBtn,
                      { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
                    ]}
                    onPress={() => setResetModalVisible(true)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Ionicons name="key-outline" size={15} color={colors.warningFg} />
                    <Text style={[styles.adminActionText, { color: colors.warningFg }]}>
                      {isResettingPassword ? "Mereset..." : "Reset Password"}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </GlassCard>

          {/* Top Metric Summary Cards */}
          <View style={styles.metricGrid}>
            {metricCards.map((card) => (
              <TouchableOpacity
                key={card.key}
                style={[
                  styles.metricCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
                onPress={() => setActiveTab(card.key)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <View style={styles.metricHeader}>
                  <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{card.label}</Text>
                  <View style={[styles.metricIconBox, { backgroundColor: card.tone.bg, borderColor: card.tone.border }]}>
                    <Ionicons name={card.icon} size={14} color={card.tone.fg} />
                  </View>
                </View>
                <Text style={[styles.metricValue, { color: colors.textDark }]} numberOfLines={1}>
                  {card.value}
                </Text>
                <Text style={[styles.metricSub, { color: colors.textMuted }]} numberOfLines={1}>
                  {card.sub}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* 3-Tab Segment Control */}
          <View style={[styles.tabBarCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  testID={`detail-tab-${tab.key}`}
                  style={[styles.tabBtn, active && { backgroundColor: colors.accentSolid }]}
                  onPress={() => setActiveTab(tab.key)}
                  activeOpacity={0.8}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Ionicons
                    name={tab.icon}
                    size={14}
                    color={active ? colors.accentOnSolid : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.tabBtnText,
                      { color: active ? colors.accentOnSolid : colors.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                  {tab.badge ? (
                    <View
                      style={[
                        styles.tabBadge,
                        {
                          backgroundColor: active ? colors.accentOnSolid : colors.surfaceMuted,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.tabBadgeText,
                          { color: active ? colors.accentFg : colors.textMuted },
                        ]}
                      >
                        {tab.badge}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Active Tab Content */}
          <Animated.View
            testID="detail-tab-body-wrap"
            onLayout={(e) => {
              tabSectionTopYRef.current = e.nativeEvent.layout.y;
            }}
            style={getAnimatedWrapStyle("tab")}
          >
            <View
              testID="detail-tab-inner-wrap"
              onLayout={(e) => handleSectionInnerLayout("tab", e.nativeEvent.layout.height)}
            >
          {activeTab === "biodata" ? (
            <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
              <View style={[styles.panelHeader, { borderBottomColor: colors.glassBorder }]}>
                <Text style={[styles.panelTitle, { color: colors.textDark }]}>Identitas & Data Lengkap</Text>
                {canWrite ? (
                  <TouchableOpacity
                    style={[styles.inlineEditBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                    onPress={handleOpenEdit}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="create-outline" size={13} color={colors.accentFg} />
                    <Text style={[styles.inlineEditText, { color: colors.accentFg }]}>Edit</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <View style={styles.fieldStack}>
                {biodataFields.map((field) => (
                  <View
                    key={field.label}
                    style={[styles.fieldCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{field.label}</Text>
                    <Text style={[styles.fieldValue, { color: field.valueColor || colors.textDark }]}>
                      {field.value}
                    </Text>
                  </View>
                ))}
              </View>
            </GlassCard>
          ) : null}

          {activeTab === "penugasan" && canViewSensitive ? (
            <View
              style={styles.stSectionWrap}
              onLayout={(e) => {
                stSectionTopYRef.current = e.nativeEvent.layout.y;
              }}
            >
              {isLoadingTabs ? (
                <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                  <View style={styles.panelStateBox}>
                    <ActivityIndicator size="small" color={colors.accentFg} />
                  </View>
                </GlassCard>
              ) : currentTabData.assignmentsError ? (
                <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                  <Text style={[styles.errorMessageText, { color: colors.dangerFg }]}>
                    {currentTabData.assignmentsError}
                  </Text>
                </GlassCard>
              ) : (
                <>
                  <View
                    style={[
                      styles.stFilterBar,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                      shadowXs,
                    ]}
                  >
                    {(
                      [
                        { key: "all", label: `Semua (${assignments.length})` },
                        { key: "pending", label: `Pengajuan (${pendingAssignments.length})` },
                        { key: "running", label: `Berjalan (${runningAssignments.length})` },
                        { key: "completed", label: `Selesai (${completedAssignments.length})` },
                      ] as { key: StFilter; label: string }[]
                    ).map((seg) => {
                      const isSegActive = activeStFilter === seg.key;
                      return (
                        <TouchableOpacity
                          key={seg.key}
                          testID={`detail-st-filter-${seg.key}`}
                          style={[
                            styles.stFilterBtn,
                            isSegActive && { backgroundColor: colors.accentSolid },
                          ]}
                          onPress={() => setActiveStFilter(seg.key)}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSegActive }}
                        >
                          <Text
                            style={[
                              styles.stFilterText,
                              { color: isSegActive ? colors.accentOnSolid : colors.textSecondary },
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.78}
                          >
                            {seg.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {renderAnimatedListWrap(
                    "detail-st",
                    filteredAssignments.length === 0 ? (
                    <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                      <View style={styles.panelStateBox}>
                        <Ionicons name="document-text-outline" size={26} color={colors.textMuted} />
                        <Text style={[styles.emptyStateText, { color: colors.textMuted }]}>
                          {assignments.length === 0
                            ? "Belum ada riwayat surat tugas tercatat."
                            : activeStFilter === "pending"
                            ? "Tidak ada surat tugas berstatus pengajuan."
                            : activeStFilter === "running"
                            ? "Tidak ada surat tugas yang sedang berjalan."
                            : "Belum ada riwayat surat tugas selesai."}
                        </Text>
                      </View>
                    </GlassCard>
                  ) : (
                    <View style={styles.itemList}>
                      {filteredAssignments.map((st: any, idx: number) => {
                        const meta = getPortalStStatusMeta(st, colors);
                        const rawMaksud = st.maksud_tujuan || st.nama_kegiatan || st.kegiatan;
                        const dalamRangka = extractSuratTugasDalamRangka(rawMaksud, st.tempat_tujuan);
                        const sumberDana = formatSumberDanaLabel(st);
                        return (
                          <TouchableOpacity
                            key={st.id ?? idx}
                            testID={`detail-st-card-${st.id ?? idx}`}
                            activeOpacity={0.8}
                            onPress={() => void handleOpenStPreview(st)}
                            accessibilityRole="button"
                            style={[
                              styles.stCard,
                              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                              shadowXs,
                            ]}
                          >
                            <View style={styles.stCardHeader}>
                              <View
                                style={[
                                  styles.stStatusBadge,
                                  { backgroundColor: meta.tone.bg, borderColor: meta.tone.border },
                                ]}
                              >
                                <Text style={[styles.stStatusText, { color: meta.tone.fg }]}>
                                  {meta.label}
                                </Text>
                              </View>
                              <Text style={[styles.stNomorText, { color: colors.textMuted }]} numberOfLines={1}>
                                {st.nomor_surat || st.nomor || "Belum bernomor"}
                              </Text>
                            </View>

                            <Text style={[styles.stTitle, { color: colors.textDark }]} numberOfLines={3}>
                              {dalamRangka || rawMaksud || "Penugasan kedinasan"}
                            </Text>

                            <View style={styles.stMetaStack}>
                              <View style={styles.subItemMetaRow}>
                                <Ionicons name="calendar-outline" size={14} color={colors.textMuted} />
                                <Text style={[styles.stMetaText, { color: colors.textSecondary }]}>
                                  {st.tanggal_mulai
                                    ? `${formatDateIndo(st.tanggal_mulai)} – ${formatDateIndo(st.tanggal_selesai || st.tanggal_mulai)}`
                                    : "-"}
                                </Text>
                              </View>
                              {st.tempat_tujuan ? (
                                <View style={styles.subItemMetaRow}>
                                  <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                                  <Text style={[styles.stMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {st.tempat_tujuan}
                                  </Text>
                                </View>
                              ) : null}
                              {sumberDana ? (
                                <View style={styles.subItemMetaRow}>
                                  <Ionicons name="wallet-outline" size={14} color={colors.textMuted} />
                                  <Text style={[styles.stMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
                                    {sumberDana}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            <View style={[styles.stFooter, { borderTopColor: colors.glassBorder }]}>
                              <Text style={[styles.stFooterCaption, { color: colors.textMuted }]} numberOfLines={1}>
                                {meta.caption}
                              </Text>
                              <View style={styles.stFooterAction}>
                                <Text style={[styles.stFooterActionText, { color: colors.accentFg }]}>
                                  Lihat Surat
                                </Text>
                                <Ionicons name="chevron-forward" size={14} color={colors.accentFg} />
                              </View>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                      </View>
                    )
                  )}
                </>
              )}
            </View>
          ) : null}

          {activeTab === "cuti" && !isMmp && canViewSensitive ? (
            <View
              style={styles.stSectionWrap}
              onLayout={(e) => {
                stSectionTopYRef.current = e.nativeEvent.layout.y;
              }}
            >
              {isLoadingTabs ? (
                <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                  <View style={styles.panelStateBox}>
                    <ActivityIndicator size="small" color={colors.accentFg} />
                  </View>
                </GlassCard>
              ) : currentTabData.leaveError ? (
                <GlassCard style={[styles.tabPanel, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                  <Text style={[styles.errorMessageText, { color: colors.dangerFg }]}>
                    {currentTabData.leaveError}
                  </Text>
                </GlassCard>
              ) : (
                <PortalLeaveView
                  styles={portalStyles}
                  colors={colors}
                  r={r}
                  shadowXs={shadowXs}
                  leaveBalance={leaveBalance}
                  resolvedSisaCuti={resolvedSisaCuti}
                  cutiPendingHari={cutiPendingHari}
                  cutiYearFilter={activeCutiYear}
                  displayLeaveRequests={enrichedLeaveRequests}
                  setCutiYearFilter={setActiveCutiYear}
                  showHeader={false}
                  showApplyButton={false}
                  renderListContainer={(node) => renderAnimatedListWrap("detail-cuti", node)}
                  renderLeaveCardActions={(req, beforeModalOpen) => (
                    <PortalLeaveCardActions
                      styles={portalStyles}
                      colors={colors}
                      r={r}
                      req={req}
                      allowCancel={false}
                      beforeModalOpen={beforeModalOpen}
                      handleOpenLeaveScan={handleOpenLeaveScan}
                      setCancelLeaveTarget={setCancelLeaveTarget}
                      setCutiPreviewItem={setCutiPreviewItem}
                      setCutiPreviewVisible={setCutiPreviewVisible}
                    />
                  )}
                />
              )}
            </View>
          ) : null}
            </View>
          </Animated.View>
        </ScrollView>

        {/* Confirm Reset Password */}
        <ConfirmModal
          visible={resetModalVisible}
          title="Reset Password Pegawai"
          message={`Kata sandi sementara baru akan dibuat untuk ${displayName} dan seluruh sesi aktif pegawai akan diakhiri. Lanjutkan?`}
          confirmText="Ya, Reset Password"
          cancelText="Batal"
          iconName="key-outline"
          variant="warning"
          onConfirm={() => void handleConfirmResetPassword()}
          onCancel={() => setResetModalVisible(false)}
        />

        {/* Modal IAM Kelola Akses */}
        {isSuperAdmin ? (
          <EmployeeAccessModal
            visible={accessModalVisible}
            onClose={() => setAccessModalVisible(false)}
            employee={{
              id: employee.id,
              name: displayName,
              nip: displayNip,
              role: freshDetail?.user?.role || freshDetail?.role || employee.role,
              accessModules: freshDetail?.user?.access_modules || freshDetail?.access_modules || employee.accessModules,
            }}
            onSuccess={() => {
              reloadDetail();
              onEmployeeUpdated?.();
            }}
          />
        ) : null}

        <PratinjauSuratTugasModal
          visible={Boolean(activePreviewSt)}
          data={activePreviewSt}
          onClose={() => {
            previewSeqRef.current += 1;
            setPreviewState({ forId: null, item: null });
          }}
        />

        <PortalLeaveScanModal
          styles={portalStyles}
          colors={colors}
          r={r}
          shadowLg={shadowLg}
          leaveScanModal={leaveScanModal}
          closeLeaveScanModal={closeLeaveScanModal}
        />

        <FormulirCutiPrintModal
          visible={cutiPreviewVisible}
          data={cutiPreviewItem}
          onClose={() => {
            setCutiPreviewVisible(false);
            setCutiPreviewItem(null);
          }}
        />

        {/* Modal Edit Data Pegawai (+ Built-in Scrollable Pickers without Nested Modals) */}
        <Modal
          visible={editModalVisible}
          animationType="slide"
          transparent
          onRequestClose={() => (activePicker ? setActivePicker(null) : setEditModalVisible(false))}
        >
          <View style={styles.modalOverlay}>
            <GlassCard style={[styles.modalContent, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
              {activePicker ? (
                (() => {
                  const pickerMeta =
                    activePicker === "pangkat"
                      ? {
                          title: `Pilih Pangkat (${editJenis})`,
                          emptyText: "Pangkat tidak ditemukan.",
                          items: [
                            {
                              key: "__none__",
                              label: "— Kosongkan Pangkat —",
                              selected: !editRankGrade,
                              onSelect: () => {
                                setEditRankGrade("");
                                setActivePicker(null);
                              },
                            },
                            ...(editJenis === "PPPK" ? PANGKAT_PPPK_OPTIONS : PANGKAT_PNS_OPTIONS).map((opt) => ({
                              key: opt,
                              label: opt,
                              selected: editRankGrade === opt,
                              onSelect: () => {
                                setEditRankGrade(opt);
                                setActivePicker(null);
                              },
                            })),
                          ],
                        }
                      : activePicker === "unit"
                      ? {
                          title: "Pilih Unit Kerja / Seksi",
                          emptyText: "Data unit kerja belum tersedia.",
                          items: parentLocations.map((loc) => ({
                            key: loc.id,
                            label: loc.name,
                            selected: editParentId === loc.id,
                            onSelect: () => {
                              setEditParentId(loc.id);
                              setEditChildId(null);
                              setEditWorkUnit(loc.name);
                              setEditResor("");
                              setActivePicker(null);
                            },
                          })),
                        }
                      : {
                          title: "Pilih Sub Bagian / Resor",
                          emptyText: "Tidak ada sub bagian / resor untuk unit ini.",
                          items: [
                            {
                              key: "__main__",
                              label: "— Kantor Utama / Tanpa Sub Bagian —",
                              selected: !editChildId && !editResor,
                              onSelect: () => {
                                setEditChildId(null);
                                setEditResor("");
                                setActivePicker(null);
                              },
                            },
                            ...childLocations.map((child) => ({
                              key: child.id,
                              label: child.name,
                              selected: editChildId === child.id,
                              onSelect: () => {
                                setEditChildId(child.id);
                                setEditResor(child.name);
                                setActivePicker(null);
                              },
                            })),
                          ],
                        };

                  const filteredItems = pickerMeta.items.filter((it) =>
                    it.label.toLowerCase().includes(pickerSearch.trim().toLowerCase())
                  );

                  return (
                    <>
                      <View style={styles.modalHeader}>
                        <TouchableOpacity
                          testID="edit-picker-back-btn"
                          style={styles.pickerBackBtn}
                          onPress={() => setActivePicker(null)}
                          accessibilityRole="button"
                          accessibilityLabel="Kembali ke form edit"
                        >
                          <Ionicons name="arrow-back" size={18} color={colors.textDark} />
                          <Text style={[styles.modalTitle, { color: colors.textDark }]} numberOfLines={1}>
                            {pickerMeta.title}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setActivePicker(null);
                            setEditModalVisible(false);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Tutup form edit"
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="close" size={20} color={colors.textMuted} />
                        </TouchableOpacity>
                      </View>

                      <View
                        style={[
                          styles.pickerSearchBox,
                          { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                        ]}
                      >
                        <Ionicons name="search-outline" size={15} color={colors.textMuted} />
                        <TextInput
                          style={[styles.pickerSearchInput, { color: colors.textDark }]}
                          placeholder="Cari pilihan..."
                          placeholderTextColor={colors.textMuted}
                          value={pickerSearch}
                          onChangeText={setPickerSearch}
                        />
                      </View>

                      <ScrollView style={styles.pickerScroll} showsVerticalScrollIndicator>
                        {filteredItems.length === 0 ? (
                          <Text style={[styles.emptyStateText, { color: colors.textMuted, paddingVertical: 20 }]}>
                            {pickerMeta.emptyText}
                          </Text>
                        ) : (
                          filteredItems.map((item) => (
                            <TouchableOpacity
                              key={item.key}
                              testID={`edit-picker-item-${item.key}`}
                              style={[
                                styles.pickerRow,
                                {
                                  borderColor: item.selected ? colors.accentSoftBorder : colors.glassBorder,
                                  backgroundColor: item.selected ? colors.accentSoft : colors.surfaceMuted,
                                },
                              ]}
                              onPress={item.onSelect}
                              activeOpacity={0.75}
                            >
                              <Text
                                style={[
                                  styles.pickerRowText,
                                  { color: item.selected ? colors.accentFg : colors.textDark },
                                ]}
                              >
                                {item.label}
                              </Text>
                              {item.selected ? (
                                <Ionicons name="checkmark-circle" size={18} color={colors.accentFg} />
                              ) : null}
                            </TouchableOpacity>
                          ))
                        )}
                      </ScrollView>
                    </>
                  );
                })()
              ) : (
                <>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitle, { color: colors.textDark }]}>Edit Identitas Pegawai</Text>
                    <TouchableOpacity
                      onPress={() => setEditModalVisible(false)}
                      accessibilityRole="button"
                      accessibilityLabel="Tutup form edit"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="close" size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                    {/* Kategori Pegawai (PNS / PPPK / MMP) */}
                    <View style={styles.inputGroup}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Kategori Pegawai</Text>
                      <View style={styles.jenisRow}>
                        {JENIS_OPTIONS.map((opt) => {
                          const selected = editJenis === opt.value;
                          return (
                            <TouchableOpacity
                              key={opt.value}
                              testID={`edit-jenis-${opt.value}`}
                              style={[
                                styles.jenisChip,
                                {
                                  backgroundColor: selected ? colors.accentSolid : colors.surfaceMuted,
                                  borderColor: selected ? colors.accentSolid : colors.glassBorder,
                                },
                              ]}
                              onPress={() => handleSelectJenis(opt.value)}
                              activeOpacity={0.8}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                            >
                              <Text
                                style={[
                                  styles.jenisChipText,
                                  { color: selected ? colors.accentOnSolid : colors.textSecondary },
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>

                    {[
                      { label: "Nama Lengkap & Gelar", value: editNama, onChange: setEditNama, placeholder: "Nama pegawai" },
                      {
                        label: editJenis === "MMP" ? "Kode / Username MMP" : editJenis === "PPPK" ? "NIPPPK" : "NIP",
                        value: editNip,
                        onChange: setEditNip,
                        placeholder: editJenis === "MMP" ? "Kosongkan untuk generate MMP-xxx" : "18 digit angka",
                      },
                      { label: "Jabatan", value: editJabatan, onChange: setEditJabatan, placeholder: "Jabatan resmi" },
                    ].map((item) => (
                      <View key={item.label} style={styles.inputGroup}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>{item.label}</Text>
                        <TextInput
                          style={[
                            styles.input,
                            { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                          ]}
                          placeholder={item.placeholder}
                          placeholderTextColor={colors.textMuted}
                          value={item.value}
                          onChangeText={item.onChange}
                        />
                      </View>
                    ))}

                    {editJenis !== "MMP" ? (
                      <View style={styles.inputGroup}>
                        <Text style={[styles.label, { color: colors.textSecondary }]}>Pangkat / Golongan</Text>
                        <TouchableOpacity
                          testID="edit-open-pangkat-picker"
                          style={[
                            styles.pickerTrigger,
                            { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                          ]}
                          onPress={() => {
                            setPickerSearch("");
                            setActivePicker("pangkat");
                          }}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                        >
                          <Text
                            style={[
                              styles.pickerTriggerText,
                              { color: editRankGrade ? colors.textDark : colors.textMuted },
                            ]}
                            numberOfLines={1}
                          >
                            {editRankGrade || "Pilih Pangkat / Golongan..."}
                          </Text>
                          <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <View style={styles.inputGroup}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Unit Kerja / Seksi</Text>
                      <TouchableOpacity
                        testID="edit-open-unit-picker"
                        style={[
                          styles.pickerTrigger,
                          { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                        ]}
                        onPress={() => {
                          setPickerSearch("");
                          setActivePicker("unit");
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.pickerTriggerText,
                            { color: editWorkUnit ? colors.textDark : colors.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {editWorkUnit || "Pilih Unit Kerja / Seksi..."}
                        </Text>
                        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.inputGroup}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Sub Bagian / Resor</Text>
                      <TouchableOpacity
                        testID="edit-open-sub-picker"
                        disabled={!editParentId}
                        style={[
                          styles.pickerTrigger,
                          { borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                          !editParentId && { opacity: 0.55 },
                        ]}
                        onPress={() => {
                          setPickerSearch("");
                          setActivePicker("sub");
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.pickerTriggerText,
                            { color: editResor ? colors.textDark : colors.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {!editParentId
                            ? "Pilih Unit Kerja terlebih dahulu"
                            : editResor || "Utama / Tanpa Sub Bagian"}
                        </Text>
                        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.inputGroup}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
                      <TextInput
                        style={[
                          styles.input,
                          { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                        ]}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        value={editEmail}
                        onChangeText={setEditEmail}
                      />
                    </View>

                    <View style={styles.inputGroup}>
                      <Text style={[styles.label, { color: colors.textSecondary }]}>Telepon / WhatsApp</Text>
                      <TextInput
                        style={[
                          styles.input,
                          { color: colors.textDark, borderColor: colors.glassBorder, backgroundColor: colors.surfaceMuted },
                        ]}
                        keyboardType="phone-pad"
                        value={editTelepon}
                        onChangeText={setEditTelepon}
                      />
                    </View>
                  </ScrollView>

                  <TouchableOpacity
                    testID="detail-save-edit-btn"
                    disabled={isSubmittingEdit}
                    style={[
                      styles.saveEditBtn,
                      { backgroundColor: colors.accentSolid },
                      isSubmittingEdit && { opacity: 0.6 },
                    ]}
                    onPress={() => void handleSaveEdit()}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                  >
                    {isSubmittingEdit ? (
                      <ActivityIndicator color={colors.accentOnSolid} size="small" />
                    ) : (
                      <Text style={[styles.saveEditText, { color: colors.accentOnSolid }]}>Simpan Perubahan</Text>
                    )}
                  </TouchableOpacity>
                </>
              )}
            </GlassCard>
          </View>
        </Modal>
      </KepegawaianShell>
    </Modal>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  noticeBanner: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  noticeBannerText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  cockpitCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  cockpitTop: {
    alignItems: "center",
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  avatarWrap: {
    position: "relative",
    marginBottom: 10,
  },
  avatarBox: {
    width: 72,
    height: 72,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarPhoto: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontSize: 26,
    fontWeight: "700",
  },
  statusDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  profileName: {
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginBottom: 10,
  },
  pillBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  pillBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  nipChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  nipChipText: {
    fontSize: 12.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  infoList: {
    paddingTop: 14,
    gap: 12,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  infoIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  infoBody: {
    flex: 1,
    minWidth: 0,
  },
  infoLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  infoLabel: {
    fontSize: 10.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  bankBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  bankBadgeText: {
    fontSize: 10,
    fontWeight: "600",
  },
  infoValue: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  infoMutedItalic: {
    fontStyle: "italic",
    fontWeight: "500",
  },
  infoSubValue: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    marginTop: 1,
  },
  adminActionsBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  adminActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexGrow: 1,
  },
  adminActionText: {
    fontSize: 12,
    fontWeight: "600",
  },
  metricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  metricCard: {
    flexGrow: 1,
    flexBasis: "30%",
    minWidth: 140,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  metricHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  metricIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  metricValue: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 2,
    fontVariant: ["tabular-nums"],
  },
  metricSub: {
    fontSize: 11,
  },
  tabBarCard: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    padding: 5,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    minWidth: 96,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },
  tabBadge: {
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  tabBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  tabPanel: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 10,
    marginBottom: 12,
    borderBottomWidth: 1,
  },
  panelTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  inlineEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  inlineEditText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  fieldStack: {
    gap: 8,
  },
  fieldCard: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  fieldValue: {
    fontSize: 13,
    fontWeight: "500",
  },
  panelStateBox: {
    paddingVertical: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyStateText: {
    fontSize: 12.5,
    textAlign: "center",
  },
  errorMessageText: {
    fontSize: 12.5,
    fontWeight: "600",
    paddingVertical: 12,
  },
  itemList: {
    gap: 10,
  },
  subItemMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  stSectionWrap: {
    marginBottom: 4,
  },
  stFilterBar: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 14,
    padding: 4,
    gap: 4,
    marginBottom: 12,
  },
  stFilterBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  stFilterText: {
    fontSize: 12,
    fontWeight: "600",
  },
  stCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  stCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingVertical: 3,
    paddingHorizontal: 9,
  },
  stStatusText: {
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  stNomorText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  stTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  stMetaStack: {
    gap: 5,
  },
  stMetaText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "500",
  },
  stFooter: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stFooterCaption: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: "500",
  },
  stFooterAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  stFooterActionText: {
    fontSize: 12,
    fontWeight: "600",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  modalContent: {
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  inputGroup: {
    marginBottom: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 13.5,
  },
  jenisRow: {
    flexDirection: "row",
    gap: 8,
  },
  jenisChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  jenisChipText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  pickerTrigger: {
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  pickerTriggerText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "500",
  },
  pickerBackBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginRight: 8,
  },
  pickerSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: RADIUS.input,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 10,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 13,
  },
  pickerScroll: {
    maxHeight: 340,
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
    gap: 8,
  },
  pickerRowText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
  },
  saveEditBtn: {
    marginTop: 8,
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  saveEditText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
