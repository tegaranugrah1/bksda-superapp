import React, { useEffect, useState } from "react";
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
import { NavigationContext } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { SuratShell, useSuratTheme } from "./SuratShell";
import { GlassCard } from "../../components/ui/GlassCard";
import {
  SURAT_DITERUSKAN_DEFAULTS,
  SURAT_SIFAT_OPTIONS,
} from "./SuratDisposisiPrintPreviewModal";
import type { SuratMasukRecord } from "./SuratMasukHistoryScreen";
import { apiClient } from "../../lib/api/client";
import { normalizeError } from "../../lib/api/errors";

interface SuratMasukInputScreenProps {
  navigation?: any;
  route?: { params?: { item?: SuratMasukRecord } };
  initialItem?: SuratMasukRecord;
  onBack?: () => void;
  onSaveSuccess?: () => void;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);

function todayIsoDate(): string {
  return new Date().toISOString().split("T")[0];
}

function formatDateInput(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (trimmed.includes("T")) return trimmed.split("T")[0];
  if (trimmed.includes(" ")) return trimmed.split(" ")[0];
  return trimmed;
}

function nextFallbackAgenda(currentAgenda: string): string {
  const numeric = Number(currentAgenda.trim());
  if (currentAgenda.trim() && Number.isFinite(numeric)) {
    return String(numeric + 1);
  }
  return "";
}

export const SuratMasukInputScreen: React.FC<SuratMasukInputScreenProps> = ({
  navigation,
  route,
  initialItem,
  onBack,
  onSaveSuccess,
}) => {
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const editingItem = initialItem ?? route?.params?.item;

  return (
    <SuratMasukInputFormBody
      key={editingItem ? `edit-${editingItem.id}` : "new"}
      nav={nav}
      editingItem={editingItem}
      onBack={onBack}
      onSaveSuccess={onSaveSuccess}
    />
  );
};

const SuratMasukInputFormBody: React.FC<{
  nav: any;
  editingItem?: SuratMasukRecord;
  onBack?: () => void;
  onSaveSuccess?: () => void;
}> = ({ nav, editingItem, onBack, onSaveSuccess }) => {
  const { colors, r, shadowXs } = useSuratTheme();

  const [noAgenda, setNoAgenda] = useState(editingItem?.no_agenda || "");
  const [tanggalAgenda, setTanggalAgenda] = useState(
    formatDateInput(editingItem?.tanggal_agenda) || todayIsoDate()
  );
  const [noSurat, setNoSurat] = useState(editingItem?.no_surat || "");
  const [tanggalSurat, setTanggalSurat] = useState(
    editingItem ? formatDateInput(editingItem.tanggal_surat) : todayIsoDate()
  );
  const [asalSurat, setAsalSurat] = useState(editingItem?.asal_surat || "");
  const [isiRingkas, setIsiRingkas] = useState(editingItem?.isi_ringkas || "");
  const [lampiran, setLampiran] = useState(editingItem?.lampiran || "");
  const [indeks, setIndeks] = useState(editingItem?.indeks || "");
  const [kode, setKode] = useState(editingItem?.kode || "");
  const [sifatList, setSifatList] = useState<string[]>(
    Array.isArray(editingItem?.sifat_json) && editingItem.sifat_json.length > 0
      ? editingItem.sifat_json
      : ["Biasa"]
  );
  const [diteruskanList, setDiteruskanList] = useState<string[]>(
    Array.isArray(editingItem?.disposisi?.diteruskan_json) &&
      editingItem.disposisi!.diteruskan_json!.length > 0
      ? editingItem.disposisi!.diteruskan_json!
      : [...SURAT_DITERUSKAN_DEFAULTS]
  );
  const [newRecipientText, setNewRecipientText] = useState("");
  const [disposisiCatatan, setDisposisiCatatan] = useState(
    editingItem?.disposisi?.catatan || editingItem?.catatan || ""
  );
  const [loadingAgenda, setLoadingAgenda] = useState(!editingItem);
  const [savingMode, setSavingMode] = useState<"save" | "save_again" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  useEffect(() => {
    if (editingItem) return;
    let active = true;
    apiClient
      .get<any>("/surat-masuk/next-agenda")
      .then((res) => {
        if (!active) return;
        const nextVal = res.data?.data?.next_agenda ?? res.data?.next_agenda;
        if (typeof nextVal === "string" || typeof nextVal === "number") {
          setNoAgenda(String(nextVal));
        }
      })
      .catch(() => {
        // Fallback: user can type agenda number manually
      })
      .finally(() => {
        if (active) setLoadingAgenda(false);
      });

    return () => {
      active = false;
    };
  }, [editingItem]);

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else if (nav?.navigate) {
      nav.navigate("Masuk");
    } else if (nav?.goBack) {
      nav.goBack();
    }
  };

  const toggleSifat = (val: string) => {
    setSifatList((prev) => (prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val]));
  };

  const handleAddRecipient = () => {
    const trimmed = newRecipientText.trim();
    if (!trimmed) return;
    const nextNum = diteruskanList.length + 1;
    const formatted = /^\d+\./.test(trimmed) ? trimmed : `${nextNum}. ${trimmed}`;
    setDiteruskanList((prev) => [...prev, formatted]);
    setNewRecipientText("");
  };

  const handleUpdateRecipient = (idx: number, val: string) => {
    setDiteruskanList((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleDeleteRecipient = (idx: number) => {
    setDiteruskanList((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleResetRecipients = () => {
    setDiteruskanList([...SURAT_DITERUSKAN_DEFAULTS]);
  };

  const resetForNextEntry = async (previousAgenda: string) => {
    setNoSurat("");
    setTanggalSurat(todayIsoDate());
    setIsiRingkas("");
    setAsalSurat("");
    setLampiran("");
    setIndeks("");
    setKode("");
    setSifatList(["Biasa"]);
    setDisposisiCatatan("");
    setNoAgenda(nextFallbackAgenda(previousAgenda));

    try {
      const res = await apiClient.get<any>("/surat-masuk/next-agenda");
      const nextVal = res.data?.data?.next_agenda ?? res.data?.next_agenda;
      if (typeof nextVal === "string" || typeof nextVal === "number") {
        setNoAgenda(String(nextVal));
      }
    } catch {
      // Keep optimistic incremented agenda number
    }
  };

  const handleSave = async (andContinue: boolean) => {
    if (
      !tanggalAgenda.trim() ||
      !noAgenda.trim() ||
      !noSurat.trim() ||
      !tanggalSurat.trim() ||
      !isiRingkas.trim() ||
      !asalSurat.trim() ||
      !lampiran.trim()
    ) {
      setSuccessNotice(null);
      setFormError(
        "Mohon lengkapi Tgl. Agenda, No. Agenda, No. Surat, Tgl. Surat, Isi Ringkas, Asal Surat, dan Lampiran."
      );
      return;
    }

    setFormError(null);
    setSuccessNotice(null);
    setSavingMode(andContinue ? "save_again" : "save");

    const cleanRecipients = diteruskanList.map((d) => d.trim()).filter(Boolean);
    const savedAgenda = noAgenda.trim();

    const payload = {
      no_agenda: savedAgenda,
      tanggal_agenda: tanggalAgenda.trim(),
      no_surat: noSurat.trim(),
      tanggal_surat: tanggalSurat.trim(),
      isi_ringkas: isiRingkas.trim(),
      asal_surat: asalSurat.trim(),
      lampiran: lampiran.trim(),
      indeks: indeks.trim() || null,
      kode: kode.trim() || null,
      sifat_json: sifatList.length > 0 ? sifatList : ["Biasa"],
      catatan: disposisiCatatan.trim() || null,
      disposisi: {
        diteruskan_json: cleanRecipients,
        catatan: disposisiCatatan.trim(),
      },
    };

    try {
      if (editingItem?.id) {
        await apiClient.put(`/surat-masuk/${encodeURIComponent(String(editingItem.id))}`, payload);
      } else {
        await apiClient.post("/surat-masuk", payload);
      }

      if (andContinue && !editingItem) {
        await resetForNextEntry(savedAgenda);
        setSuccessNotice(
          `Surat Masuk Agenda #${savedAgenda} berhasil disimpan! Silakan lanjut input surat berikutnya.`
        );
        return;
      }

      if (onSaveSuccess) {
        onSaveSuccess();
      } else if (nav?.navigate) {
        nav.navigate("Masuk");
      }
    } catch (err) {
      const message = normalizeError(err).message || "Gagal menyimpan data surat masuk.";
      setFormError(message);
      Alert.alert("Gagal Menyimpan", message);
    } finally {
      setSavingMode(null);
    }
  };

  const inputStyle = [
    styles.input,
    {
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.glassBorder,
      color: colors.textDark,
    },
  ];

  const isBusy = savingMode !== null;

  return (
    <SuratShell
      title={editingItem ? "Edit Surat Masuk" : "Input Surat Masuk"}
      subtitle="Persuratan • Form Agenda BKSDA Kaltim"
      onBackPress={handleGoBack}
      backAccessibilityLabel="Kembali ke Agenda Surat Masuk"
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {formError ? (
          <GlassCard
            testID="surat-masuk-form-error"
            style={[
              styles.banner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.bannerText, { color: colors.dangerFg }]}>{formError}</Text>
          </GlassCard>
        ) : null}

        {successNotice ? (
          <GlassCard
            testID="surat-masuk-save-success-banner"
            style={[
              styles.banner,
              { backgroundColor: colors.successBg, borderColor: colors.successBorder },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={colors.successFg} />
            <Text style={[styles.bannerText, { color: colors.successFg }]}>{successNotice}</Text>
          </GlassCard>
        ) : null}

        {/* 1. Identitas Agenda (Atas) */}
        <GlassCard
          style={[
            styles.card,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTag, { color: colors.accentFg }]}>
              1. IDENTITAS AGENDA (ATAS)
            </Text>
            {loadingAgenda ? <ActivityIndicator size="small" color={colors.accentFg} /> : null}
          </View>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Agenda (Atas) *</Text>
              <TextInput
                testID="surat-masuk-input-tgl-agenda"
                style={inputStyle}
                value={tanggalAgenda}
                onChangeText={setTanggalAgenda}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>No Agenda (Atas) *</Text>
              <TextInput
                testID="surat-masuk-input-agenda"
                style={inputStyle}
                value={noAgenda}
                onChangeText={setNoAgenda}
                placeholder="Contoh: 1004"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>
        </GlassCard>

        {/* 2. Informasi Naskah Surat */}
        <GlassCard
          style={[
            styles.card,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <Text style={[styles.sectionTag, { color: colors.accentFg }]}>
            2. INFORMASI NASKAH SURAT
          </Text>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>No Surat *</Text>
              <TextInput
                testID="surat-masuk-input-nosurat"
                style={inputStyle}
                value={noSurat}
                onChangeText={setNoSurat}
                placeholder="Nomor surat asal"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Surat (Bawah) *</Text>
              <TextInput
                testID="surat-masuk-input-tgl-surat"
                style={inputStyle}
                value={tanggalSurat}
                onChangeText={setTanggalSurat}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Isi Ringkas / Perihal *</Text>
            <TextInput
              testID="surat-masuk-input-perihal"
              style={[inputStyle, styles.textArea]}
              value={isiRingkas}
              onChangeText={setIsiRingkas}
              placeholder="Ringkasan perihal surat..."
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Asal Surat *</Text>
              <TextInput
                testID="surat-masuk-input-asal"
                style={inputStyle}
                value={asalSurat}
                onChangeText={setAsalSurat}
                placeholder="Instansi / pengirim"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Lampiran *</Text>
              <TextInput
                testID="surat-masuk-input-lampiran"
                style={inputStyle}
                value={lampiran}
                onChangeText={setLampiran}
                placeholder="Contoh: 1 Berkas"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textMuted }]}>Indek (Opsional)</Text>
              <TextInput
                testID="surat-masuk-input-indeks"
                style={inputStyle}
                value={indeks}
                onChangeText={setIndeks}
                placeholder="Opsional"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textMuted }]}>Kode (Opsional)</Text>
              <TextInput
                testID="surat-masuk-input-kode"
                style={inputStyle}
                value={kode}
                onChangeText={setKode}
                placeholder="Opsional"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 4 }]}>Sifat Surat</Text>
          <View style={styles.chipWrap}>
            {SURAT_SIFAT_OPTIONS.map((opt) => {
              const selected = sifatList.includes(opt);
              return (
                <TouchableOpacity
                  key={opt}
                  testID={`surat-masuk-sifat-${opt}`}
                  onPress={() => toggleSifat(opt)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: selected ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: selected ? colors.accentOnSolid : colors.textSecondary },
                    ]}
                  >
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </GlassCard>

        {/* 3. Daftar Penerus (Diteruskan Kepada Yth) & Catatan */}
        <GlassCard
          style={[
            styles.card,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <View style={styles.penerusHeader}>
            <Text style={[styles.sectionTag, { color: colors.accentFg, flex: 1 }]}>
              3. DAFTAR PENERUS (DITERUSKAN KEPADA YTH)
            </Text>
            <TouchableOpacity
              testID="surat-masuk-reset-recipients-btn"
              onPress={handleResetRecipients}
              style={[
                styles.resetBtn,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
              ]}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh-outline" size={14} color={colors.textSecondary} />
              <Text style={[styles.resetBtnText, { color: colors.textSecondary }]}>Reset Default</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.addRecipientRow}>
            <TextInput
              testID="surat-masuk-add-recipient-input"
              style={[...inputStyle, { flex: 1 }]}
              value={newRecipientText}
              onChangeText={setNewRecipientText}
              placeholder="Tambah penerus baru (misal: 10. Urusan XYZ)..."
              placeholderTextColor={colors.textMuted}
            />
            <TouchableOpacity
              testID="surat-masuk-add-recipient-btn"
              onPress={handleAddRecipient}
              style={[styles.addRecipientBtn, { backgroundColor: colors.accentSolid }]}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={18} color={colors.accentOnSolid} />
              <Text style={[styles.addRecipientBtnText, { color: colors.accentOnSolid }]}>Tambah</Text>
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.recipientListBox,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
            ]}
          >
            {diteruskanList.map((item, idx) => (
              <View key={`penerus-${idx}`} style={styles.recipientRow}>
                <TextInput
                  testID={`surat-masuk-recipient-${idx}`}
                  style={[
                    styles.recipientInput,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: colors.glassBorder,
                      color: colors.textDark,
                    },
                  ]}
                  value={item}
                  onChangeText={(val) => handleUpdateRecipient(idx, val)}
                />
                <TouchableOpacity
                  testID={`surat-masuk-delete-recipient-${idx}`}
                  onPress={() => handleDeleteRecipient(idx)}
                  style={[
                    styles.recipientDeleteBtn,
                    { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                  ]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                </TouchableOpacity>
              </View>
            ))}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Catatan Disposisi (Opsional)</Text>
            <TextInput
              testID="surat-masuk-input-catatan"
              style={[inputStyle, styles.textArea]}
              value={disposisiCatatan}
              onChangeText={setDisposisiCatatan}
              placeholder="Catatan tambahan (misal: Segera tindak lanjuti...)"
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>
        </GlassCard>

        {/* Save Actions (Single-item workflow; print lives on Masuk list page) */}
        <View style={editingItem ? styles.singleActionRow : styles.splitActionRow}>
          {!editingItem ? (
            <TouchableOpacity
              testID="surat-masuk-save-again-btn"
              onPress={() => void handleSave(true)}
              disabled={isBusy}
              style={[
                styles.secondaryHalfBtn,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accentSoftBorder,
                  opacity: isBusy ? 0.65 : 1,
                },
                shadowXs,
              ]}
              activeOpacity={0.85}
            >
              {savingMode === "save_again" ? (
                <ActivityIndicator size="small" color={colors.accentFg} />
              ) : (
                <>
                  <Ionicons name="add-circle-outline" size={18} color={colors.accentFg} />
                  <Text style={[styles.secondaryHalfBtnText, { color: colors.accentFg }]}>
                    Simpan &amp; Input Lagi
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            testID="surat-masuk-save-btn"
            onPress={() => void handleSave(false)}
            disabled={isBusy}
            style={[
              styles.saveBtn,
              !editingItem && { flex: 1 },
              { backgroundColor: colors.accentSolid, opacity: isBusy ? 0.65 : 1 },
              shadowXs,
            ]}
            activeOpacity={0.85}
          >
            {savingMode === "save" ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.accentOnSolid} />
                <Text style={[styles.saveBtnText, { color: colors.accentOnSolid }]}>
                  {editingItem ? "Simpan Perubahan" : "Simpan"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SuratShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: { padding: 16, gap: 14, paddingBottom: 36 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  bannerText: { flex: 1, fontSize: 12.5, fontWeight: "700", lineHeight: 18 },
  card: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 10 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sectionTag: { fontSize: 11.5, fontWeight: "800", letterSpacing: 0.4 },
  row2: { flexDirection: "row", gap: 10 },
  col: { flex: 1, gap: 4 },
  field: { gap: 4 },
  label: { fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  textArea: { minHeight: 72, textAlignVertical: "top" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "700" },
  penerusHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  resetBtnText: { fontSize: 11.5, fontWeight: "700" },
  addRecipientRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  addRecipientBtn: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  addRecipientBtnText: { fontSize: 12.5, fontWeight: "700" },
  recipientListBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 8,
    gap: 8,
  },
  recipientRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  recipientInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
  },
  recipientDeleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  singleActionRow: { marginTop: 4 },
  splitActionRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  secondaryHalfBtn: {
    flex: 1.3,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryHalfBtnText: { fontSize: 13.5, fontWeight: "800" },
  saveBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  saveBtnText: { fontSize: 14, fontWeight: "800" },
});
