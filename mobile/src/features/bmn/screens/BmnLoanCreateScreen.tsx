import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { apiClient } from "../../../lib/api/client";
import { normalizeError } from "../../../lib/api/errors";
import { AppDatePickerModal } from "../../../components/AppDatePickerModal";
import { NotificationModal } from "../../../components/ui/NotificationModal";
import { BMN_FONT_FAMILY, BmnShell, BmnTransitionView, useBmnTheme } from "../BmnShell";

interface AssetOption {
  id: string;
  nama_barang: string;
  kode_barang?: string | null;
  nup?: string | number | null;
  merk_tipe?: string | null;
  merk?: string | null;
  tipe?: string | null;
  jenis_bmn?: string | null;
  pengguna?: string | null;
  nama_pengguna?: string | null;
  no_polisi?: string | null;
  status_bmn?: string | null;
  lokasi_ruang?: string | null;
}

interface EmployeeOption {
  id: string;
  name?: string;
  nama?: string;
  nip?: string | null;
  position?: string | null;
}

const today = () => new Date().toISOString().slice(0, 10);

function formatDateLabel(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Pilih tanggal";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export default function BmnLoanCreateScreen() {
  const { colors, r, shadowXs } = useBmnTheme();
  const navigation = useNavigation<any>();
  const spacing = { md: 12, lg: 16 };
  const [step, setStep] = useState(1);
  const [assetQuery, setAssetQuery] = useState("");
  const [assets, setAssets] = useState<AssetOption[]>([]);
  const [selectedAssets, setSelectedAssets] = useState<AssetOption[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeOption | null>(null);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [loanDate, setLoanDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [datePickerField, setDatePickerField] = useState<"loanDate" | "dueDate" | null>(null);
  const [purpose, setPurpose] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notification, setNotification] = useState<{
    visible: boolean;
    title: string;
    message: string;
    variant: "danger" | "warning" | "success" | "info";
    iconName?: keyof typeof Ionicons.glyphMap;
  }>({ visible: false, title: "", message: "", variant: "info" });

  const showNotification = (
    title: string,
    message: string,
    variant: "danger" | "warning" | "success" | "info",
    iconName: keyof typeof Ionicons.glyphMap
  ) => setNotification({ visible: true, title, message, variant, iconName });

  useEffect(() => {
    if (!assetQuery.trim()) return;

    const timer = setTimeout(async () => {
      setLoadingAssets(true);
      try {
        const response = await apiClient.get("/bmn/assets", {
          params: { page: 1, per_page: 20, ...(assetQuery.trim() ? { search: assetQuery.trim() } : {}) },
        });
        setAssets((response.data?.data || []) as AssetOption[]);
      } catch {
        setAssets([]);
      } finally {
        setLoadingAssets(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [assetQuery]);

  useEffect(() => {
    if (!employeeQuery.trim()) return;
    const timer = setTimeout(async () => {
      setLoadingEmployees(true);
      try {
        const response = await apiClient.get("/kepegawaian/employees/select", {
          params: { q: employeeQuery.trim() },
        });
        setEmployees((response.data?.data || []) as EmployeeOption[]);
      } catch {
        setEmployees([]);
      } finally {
        setLoadingEmployees(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [employeeQuery]);

  const duration = useMemo(() => {
    if (!loanDate || !dueDate) return "-";
    const start = new Date(loanDate).getTime();
    const end = new Date(dueDate).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "-";
    return `${Math.floor((end - start) / 86400000) + 1} hari`;
  }, [loanDate, dueDate]);

  const toggleAsset = (asset: AssetOption) => {
    if (asset.status_bmn && asset.status_bmn !== "Aktif") {
      Alert.alert("Aset Tidak Tersedia", `Status aset: ${asset.status_bmn}`);
      return;
    }
    setSelectedAssets((current) =>
      current.some((item) => item.id === asset.id)
        ? current.filter((item) => item.id !== asset.id)
        : [...current, asset]
    );
  };

  const validateStep = () => {
    if (step === 1 && selectedAssets.length === 0) {
      showNotification(
        "Aset Belum Dipilih",
        "Pilih minimal satu aset BMN sebelum melanjutkan ke detail peminjaman.",
        "warning",
        "cube-outline"
      );
      return false;
    }
    if (step === 2) {
      if (!selectedEmployee) {
        showNotification(
          "Peminjam Belum Dipilih",
          "Pilih pegawai peminjam terlebih dahulu agar permohonan dapat diproses.",
          "warning",
          "person-add-outline"
        );
        return false;
      }
      if (!loanDate || !dueDate || new Date(dueDate) < new Date(loanDate)) {
        showNotification(
          "Tanggal Belum Lengkap",
          "Pilih tanggal mulai dan tanggal selesai yang valid. Tanggal selesai harus setelah tanggal mulai.",
          "warning",
          "calendar-outline"
        );
        return false;
      }
      if (purpose.trim().length < 10) {
        showNotification(
          "Tujuan Belum Lengkap",
          "Jelaskan tujuan peminjaman minimal 10 karakter sebelum melanjutkan.",
          "warning",
          "document-text-outline"
        );
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep()) setStep((current) => Math.min(3, current + 1));
  };

  const handleSubmit = async () => {
    if (!validateStep() || !selectedEmployee) return;
    setSubmitting(true);
    try {
      await apiClient.post("/bmn/loans", {
        asset_ids: selectedAssets.map((asset) => asset.id),
        borrower_employee_id: selectedEmployee.id,
        loan_date: loanDate,
        due_date: dueDate,
        purpose: purpose.trim(),
      });
      setStep(1);
      showNotification(
        "Permohonan Terkirim",
        "Permohonan peminjaman berhasil dikirim dan siap diproses oleh pengelola BMN.",
        "success",
        "checkmark-circle-outline"
      );
      setSelectedAssets([]);
      setSelectedEmployee(null);
      setEmployeeQuery("");
      setPurpose("");
      setDueDate("");
    } catch (error) {
      const apiError = normalizeError(error);
      showNotification(
        "Gagal Mengirim Permohonan",
        apiError.message || "Permohonan peminjaman gagal dikirim. Silakan coba lagi.",
        "danger",
        "alert-circle-outline"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const employeeName = (employee: EmployeeOption) => employee.name || employee.nama || "-";

  const handleBack = () => {
    if (navigation.canGoBack?.()) {
      navigation.goBack();
    } else {
      navigation.navigate("Peminjaman");
    }
  };

  return (
    <BmnShell
      title="Peminjaman BMN"
      subtitle="Formulir pengajuan peminjaman aset"
      onBackPress={handleBack}
      backAccessibilityLabel="Kembali ke daftar peminjaman"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: 40,
          maxWidth: r.size.maxContentWidth,
          width: "100%",
          alignSelf: "center",
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.stepper}>
          {["Daftar Barang", "Detail", "Konfirmasi"].map((label, index) => {
            const number = index + 1;
            const active = step >= number;
            return (
              <React.Fragment key={label}>
                <View style={styles.stepItem}>
                  <View
                    style={[
                      styles.stepCircle,
                      {
                        backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                        borderColor: active ? colors.accentSolid : colors.glassBorder,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.accentOnSolid : colors.textMuted, fontWeight: "800" }}>
                      {number}
                    </Text>
                  </View>
                  <Text style={[styles.stepLabel, { color: active ? colors.accentFg : colors.textMuted }]}>
                    {label}
                  </Text>
                </View>
                {number < 3 && (
                  <View
                    style={[
                      styles.stepLine,
                      { backgroundColor: step > number ? colors.accentSolid : colors.glassBorder },
                    ]}
                  />
                )}
              </React.Fragment>
            );
          })}
        </View>

        <BmnTransitionView transitionKey={step} variant="tab">
          {step === 1 && (
            <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
              <Text style={[styles.sectionTitle, { color: colors.textDark }]}>Pilih Aset BMN</Text>
              <Text style={[styles.helper, { color: colors.textMuted }]}>
                Cari dan tambahkan satu atau beberapa aset.
              </Text>
              <TextInput
                value={assetQuery}
                onChangeText={(text) => {
                  setAssetQuery(text);
                  if (!text.trim()) setAssets([]);
                }}
                placeholder="Cari nama, kode, atau NUP..."
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                ]}
              />
              {!assetQuery.trim() && (
                <View style={styles.searchHint}>
                  <Ionicons name="search-outline" size={20} color={colors.accentFg} />
                  <Text style={[styles.searchHintText, { color: colors.textMuted }]}>
                    Ketik nama, kode, atau NUP untuk mencari aset.
                  </Text>
                </View>
              )}
              {loadingAssets && <ActivityIndicator color={colors.accentFg} style={{ marginVertical: spacing.md }} />}
              {assetQuery.trim() &&
                !loadingAssets &&
                assets.map((asset) => {
                  const selected = selectedAssets.some((item) => item.id === asset.id);
                  const merkTipe = asset.merk_tipe || [asset.merk, asset.tipe].filter(Boolean).join(" / ");
                  const assetText = `${asset.jenis_bmn || ""} ${asset.nama_barang || ""}`.toLowerCase();
                  const isVehicle = assetText.includes("angkutan") || assetText.includes("kendaraan");
                  const pengguna = asset.nama_pengguna || asset.pengguna;
                  const hasPlate = isVehicle && asset.no_polisi && asset.no_polisi !== "-";
                  return (
                    <TouchableOpacity
                      key={asset.id}
                      onPress={() => toggleAsset(asset)}
                      style={[
                        styles.assetRow,
                        {
                          borderColor: selected ? colors.accentSoftBorder : colors.glassBorder,
                          backgroundColor: selected ? colors.accentSoft : colors.cardBg,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.assetName, { color: colors.textDark }]}>{asset.nama_barang}</Text>
                        {!!merkTipe && <Text style={[styles.assetDetail, { color: colors.textMuted }]}>{merkTipe}</Text>}
                        <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                          {asset.kode_barang || "-"} • NUP {asset.nup || "-"}
                        </Text>
                        {!!pengguna && (
                          <View style={styles.assetInfoRow}>
                            <Ionicons name="person-outline" size={14} color={colors.textMuted} />
                            <Text style={[styles.assetDetail, { color: colors.textMuted }]}>{pengguna}</Text>
                          </View>
                        )}
                        {!!asset.lokasi_ruang && (
                          <View style={styles.assetInfoRow}>
                            <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                            <Text style={[styles.assetDetail, { color: colors.textMuted }]}>{asset.lokasi_ruang}</Text>
                          </View>
                        )}
                        {!!hasPlate && (
                          <View style={styles.assetInfoRow}>
                            <Ionicons name="car-outline" size={14} color={colors.accentFg} />
                            <Text style={[styles.assetDetail, { color: colors.accentFg, fontWeight: "800" }]}>
                              {asset.no_polisi}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Ionicons
                        name={selected ? "checkmark-circle" : "add-circle-outline"}
                        size={24}
                        color={selected ? colors.accentFg : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
              <Text style={[styles.selectedCount, { color: colors.accentFg }]}>
                {selectedAssets.length} aset dipilih
              </Text>
              {selectedAssets.length > 0 && (
                <View
                  style={[
                    styles.selectedAssetsBox,
                    { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                  ]}
                >
                  <Text style={[styles.selectedAssetsTitle, { color: colors.textDark }]}>Aset terpilih</Text>
                  {selectedAssets.map((asset) => {
                    const merkTipe = asset.merk_tipe || [asset.merk, asset.tipe].filter(Boolean).join(" / ");
                    const assetText = `${asset.jenis_bmn || ""} ${asset.nama_barang || ""}`.toLowerCase();
                    const isVehicle = assetText.includes("angkutan") || assetText.includes("kendaraan");
                    const hasPlate = isVehicle && asset.no_polisi && asset.no_polisi !== "-";
                    return (
                      <View
                        key={asset.id}
                        style={[styles.selectedAssetRow, { borderBottomColor: colors.glassBorder }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.assetName, { color: colors.textDark }]} numberOfLines={1}>
                            {asset.nama_barang}
                          </Text>
                          {!!merkTipe && (
                            <Text style={[styles.assetDetail, { color: colors.textMuted }]}>{merkTipe}</Text>
                          )}
                          <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                            {asset.kode_barang || "-"} • NUP {asset.nup || "-"}
                          </Text>
                          {!!hasPlate && (
                            <View style={styles.assetInfoRow}>
                              <Ionicons name="car-outline" size={13} color={colors.accentFg} />
                              <Text style={[styles.assetDetail, { color: colors.accentFg, fontWeight: "800" }]}>
                                {asset.no_polisi}
                              </Text>
                            </View>
                          )}
                        </View>
                        <TouchableOpacity
                          onPress={() =>
                            setSelectedAssets((current) => current.filter((item) => item.id !== asset.id))
                          }
                          style={styles.removeAssetButton}
                          accessibilityRole="button"
                          accessibilityLabel={`Batalkan pilihan ${asset.nama_barang}`}
                        >
                          <Ionicons name="close-circle" size={22} color={colors.dangerFg} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {step === 2 && (
            <View style={{ gap: spacing.md }}>
              <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                <Text style={[styles.sectionTitle, { color: colors.textDark }]}>Data Peminjam</Text>
                {selectedEmployee ? (
                  <TouchableOpacity
                    onPress={() => setSelectedEmployee(null)}
                    style={[
                      styles.selectedEmployee,
                      { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.assetName, { color: colors.textDark }]}>
                        {employeeName(selectedEmployee)}
                      </Text>
                      <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                        NIP {selectedEmployee.nip || "-"}
                      </Text>
                    </View>
                    <Text style={{ color: colors.accentFg, fontWeight: "700" }}>Ubah</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TextInput
                      value={employeeQuery}
                      onChangeText={(text) => {
                        setEmployeeQuery(text);
                        if (!text.trim()) setEmployees([]);
                      }}
                      placeholder="Cari nama atau NIP pegawai..."
                      placeholderTextColor={colors.textMuted}
                      style={[
                        styles.input,
                        { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      ]}
                    />
                    {loadingEmployees && <ActivityIndicator color={colors.accentFg} />}
                    {employees.map((employee) => (
                      <TouchableOpacity
                        key={employee.id}
                        onPress={() => {
                          setSelectedEmployee(employee);
                          setEmployeeQuery("");
                          setEmployees([]);
                        }}
                        style={[styles.assetRow, { borderColor: colors.glassBorder }]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.assetName, { color: colors.textDark }]}>
                            {employeeName(employee)}
                          </Text>
                          <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                            NIP {employee.nip || "-"}
                          </Text>
                        </View>
                        <Ionicons name="person-add-outline" size={20} color={colors.accentFg} />
                      </TouchableOpacity>
                    ))}
                  </>
                )}
              </View>
              <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
                <Text style={[styles.sectionTitle, { color: colors.textDark }]}>Durasi dan Tujuan</Text>
                <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Tanggal Mulai</Text>
                <TouchableOpacity
                  onPress={() => setDatePickerField("loanDate")}
                  style={[
                    styles.dateField,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Pilih tanggal mulai"
                >
                  <Text style={[styles.dateFieldText, { color: loanDate ? colors.textDark : colors.textMuted }]}>
                    {formatDateLabel(loanDate)}
                  </Text>
                  <Ionicons name="calendar-outline" size={19} color={colors.accentFg} />
                </TouchableOpacity>
                <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Tanggal Selesai</Text>
                <TouchableOpacity
                  onPress={() => setDatePickerField("dueDate")}
                  style={[
                    styles.dateField,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Pilih tanggal selesai"
                >
                  <Text style={[styles.dateFieldText, { color: dueDate ? colors.textDark : colors.textMuted }]}>
                    {formatDateLabel(dueDate)}
                  </Text>
                  <Ionicons name="calendar-outline" size={19} color={colors.accentFg} />
                </TouchableOpacity>
                <Text style={[styles.duration, { color: colors.accentFg }]}>Durasi: {duration}</Text>
                <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Keperluan Peminjaman</Text>
                <TextInput
                  value={purpose}
                  onChangeText={setPurpose}
                  multiline
                  numberOfLines={4}
                  placeholder="Jelaskan tujuan peminjaman minimal 10 karakter..."
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.input,
                    styles.textarea,
                    { color: colors.textDark, backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                />
              </View>
            </View>
          )}

          {step === 3 && (
            <View style={[styles.card, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}>
              <Text style={[styles.sectionTitle, { color: colors.textDark }]}>Konfirmasi Permohonan</Text>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Aset</Text>
              {selectedAssets.map((asset) => {
                const merkTipe = asset.merk_tipe || [asset.merk, asset.tipe].filter(Boolean).join(" / ");
                const assetText = `${asset.jenis_bmn || ""} ${asset.nama_barang || ""}`.toLowerCase();
                const isVehicle = assetText.includes("angkutan") || assetText.includes("kendaraan");
                const hasPlate = isVehicle && asset.no_polisi && asset.no_polisi !== "-";
                return (
                  <View
                    key={asset.id}
                    style={[
                      styles.confirmAssetCard,
                      { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                    ]}
                  >
                    <Text style={[styles.confirmAssetName, { color: colors.textDark }]}>{asset.nama_barang}</Text>
                    {!!merkTipe && (
                      <Text style={[styles.assetDetail, { color: colors.textMuted }]}>{merkTipe}</Text>
                    )}
                    <Text style={[styles.assetMeta, { color: colors.textMuted }]}>
                      {asset.kode_barang || "-"} • NUP {asset.nup || "-"}
                    </Text>
                    {!!hasPlate && (
                      <View style={styles.assetInfoRow}>
                        <Ionicons name="car-outline" size={13} color={colors.accentFg} />
                        <Text style={[styles.assetDetail, { color: colors.accentFg, fontWeight: "800" }]}>
                          {asset.no_polisi}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Peminjam</Text>
              <Text style={[styles.summaryValue, { color: colors.textDark }]}>
                {selectedEmployee ? employeeName(selectedEmployee) : "-"}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Periode</Text>
              <Text style={[styles.summaryValue, { color: colors.textDark }]}>
                {loanDate} sampai {dueDate} ({duration})
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Keperluan</Text>
              <Text style={[styles.summaryValue, { color: colors.textDark }]}>{purpose}</Text>
            </View>
          )}
        </BmnTransitionView>

        <View style={styles.actions}>
          {step > 1 && (
            <TouchableOpacity
              onPress={() => setStep((current) => current - 1)}
              style={[styles.secondaryButton, { borderColor: colors.glassBorder, backgroundColor: colors.cardBg }]}
            >
              <Text style={{ color: colors.textDark, fontWeight: "700" }}>Kembali</Text>
            </TouchableOpacity>
          )}
          {step < 3 ? (
            <TouchableOpacity
              onPress={handleNext}
              style={[styles.primaryButton, { backgroundColor: colors.accentSolid }]}
            >
              <Text style={[styles.primaryButtonText, { color: colors.accentOnSolid }]}>Lanjut</Text>
              <Ionicons name="arrow-forward" size={18} color={colors.accentOnSolid} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={handleSubmit}
              disabled={submitting}
              style={[styles.primaryButton, { backgroundColor: colors.accentSolid }]}
            >
              {submitting ? (
                <ActivityIndicator color={colors.accentOnSolid} />
              ) : (
                <>
                  <Ionicons name="send-outline" size={18} color={colors.accentOnSolid} />
                  <Text style={[styles.primaryButtonText, { color: colors.accentOnSolid }]}>
                    Kirim Permohonan
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      <NotificationModal
        visible={notification.visible}
        title={notification.title}
        message={notification.message}
        variant={notification.variant}
        iconName={notification.iconName}
        buttonText="Mengerti"
        customColors={colors}
        onClose={() => setNotification((current) => ({ ...current, visible: false }))}
      />
      <AppDatePickerModal
        visible={datePickerField !== null}
        value={datePickerField === "loanDate" ? loanDate : dueDate}
        title={datePickerField === "loanDate" ? "Pilih Tanggal Mulai" : "Pilih Tanggal Selesai"}
        customColors={colors}
        onConfirm={(date) => {
          if (datePickerField === "loanDate") setLoanDate(date);
          if (datePickerField === "dueDate") setDueDate(date);
        }}
        onClose={() => setDatePickerField(null)}
      />
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: "row", alignItems: "center", marginBottom: 18 },
  stepItem: { alignItems: "center", width: 76 },
  stepCircle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  stepLabel: { fontSize: 10.5, fontWeight: "600", fontFamily: BMN_FONT_FAMILY, marginTop: 4, textAlign: "center" },
  stepLine: { flex: 1, height: 2, marginHorizontal: 4, marginBottom: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 15, fontWeight: "600", fontFamily: BMN_FONT_FAMILY, marginBottom: 4 },
  helper: { fontSize: 12, fontFamily: BMN_FONT_FAMILY, marginBottom: 12 },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontFamily: BMN_FONT_FAMILY, marginBottom: 10 },
  dateField: { minHeight: 46, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  dateFieldText: { fontSize: 14, fontFamily: BMN_FONT_FAMILY },
  textarea: { minHeight: 100, textAlignVertical: "top" },
  assetRow: { minHeight: 58, flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 8 },
  assetName: { fontSize: 14, fontWeight: "600", fontFamily: BMN_FONT_FAMILY },
  assetMeta: { fontSize: 12, fontFamily: BMN_FONT_FAMILY, fontVariant: ["tabular-nums"], marginTop: 3 },
  assetDetail: { fontSize: 12, fontFamily: BMN_FONT_FAMILY, marginTop: 3 },
  assetInfoRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  searchHint: { minHeight: 84, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, gap: 6 },
  searchHintText: { fontSize: 12, fontFamily: BMN_FONT_FAMILY, textAlign: "center", lineHeight: 18 },
  selectedCount: { fontSize: 12, fontWeight: "600", fontFamily: BMN_FONT_FAMILY, textAlign: "right", marginTop: 4 },
  selectedAssetsBox: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 10 },
  selectedAssetsTitle: { fontSize: 12, fontWeight: "600", fontFamily: BMN_FONT_FAMILY, marginBottom: 4 },
  selectedAssetRow: { minHeight: 48, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, paddingVertical: 7 },
  removeAssetButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginLeft: 6 },
  selectedEmployee: { minHeight: 58, flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  fieldLabel: { fontSize: 13, fontWeight: "500", fontFamily: BMN_FONT_FAMILY, marginTop: 8, marginBottom: 5 },
  duration: { fontSize: 12, fontWeight: "600", fontFamily: BMN_FONT_FAMILY, marginBottom: 4 },
  summaryLabel: { fontSize: 12, fontWeight: "500", fontFamily: BMN_FONT_FAMILY, marginTop: 14, marginBottom: 4 },
  summaryValue: { fontSize: 14, lineHeight: 21, fontFamily: BMN_FONT_FAMILY },
  confirmAssetCard: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  confirmAssetName: { fontSize: 14, fontWeight: "600", fontFamily: BMN_FONT_FAMILY },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 2 },
  secondaryButton: { minHeight: 46, borderWidth: 1, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  primaryButton: { minHeight: 46, borderRadius: 12, paddingHorizontal: 18, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  primaryButtonText: { fontSize: 14, fontWeight: "600", fontFamily: BMN_FONT_FAMILY },
});
