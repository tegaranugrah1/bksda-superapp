import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAppTheme } from '@/hooks/useAppTheme';
import { AppTextInput } from '@/components/AppTextInput';
import { AppButton } from '@/components/AppButton';
import { SectionCard } from '@/components/SectionCard';
import { BMN_FONT_FAMILY, BmnShell, useBmnTheme } from '../BmnShell';
import { apiClient } from '@/lib/api/client';
import { normalizeError } from '@/lib/api/errors';
import { BmnStackParamList } from '../types';

const loanFormSchema = z.object({
  employee_id: z.string().min(1, 'Pegawai peminjam wajib dipilih.').uuid('Pegawai peminjam tidak valid.'),
  tanggal_pinjam: z.string().min(1, 'Tanggal pinjam wajib diisi.').regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.'),
  keterangan: z.string().max(1000, 'Keterangan maksimal 1000 karakter.').optional().nullable(),
});

type LoanFormData = z.infer<typeof loanFormSchema>;

const getTodayString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function BmnLoanScreen() {
  const { spacing, typography, radius } = useAppTheme();
  const { colors: bmnColors } = useBmnTheme();
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<BmnStackParamList, 'BmnLoan'>>();
  const { assetId } = route.params;

  const [searchQuery, setSearchQuery] = useState('');
  const [employees, setEmployees] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<any | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoanFormData>({
    resolver: zodResolver(loanFormSchema) as any,
    defaultValues: {
      employee_id: '',
      tanggal_pinjam: getTodayString(),
      keterangan: '',
    },
  });

  // Debounced employee search
  useEffect(() => {
    if (!searchQuery.trim()) {
      return;
    }

    const delayDebounceFn = setTimeout(async () => {
      setIsSearching(true);
      try {
        const response = await apiClient.get(`/kepegawaian/employees/select?q=${encodeURIComponent(searchQuery)}`);
        setEmployees(response.data.data || []);
      } catch (err) {
        console.error('Error searching employees:', err);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  const handleSelectEmployee = (employee: any) => {
    setSelectedEmployee(employee);
    setValue('employee_id', employee.id, { shouldValidate: true });
    setSearchQuery('');
    setEmployees([]);
  };

  const handleClearEmployee = () => {
    setSelectedEmployee(null);
    setValue('employee_id', '');
  };

  const onSubmit = async (data: LoanFormData) => {
    try {
      await apiClient.post(`/bmn/assets/${encodeURIComponent(String(assetId))}/loans`, {
        employee_id: data.employee_id,
        tanggal_pinjam: data.tanggal_pinjam,
        keterangan: data.keterangan || null,
      });

      Alert.alert('Sukses', 'Aset berhasil dipinjamkan.', [
        {
          text: 'OK',
          onPress: () => {
            navigation.navigate('BmnDetail', { id: assetId });
          },
        },
      ]);
    } catch (err: any) {
      const apiErr = normalizeError(err);
      if (apiErr.kind === 'validation' && apiErr.fieldErrors) {
        Object.keys(apiErr.fieldErrors).forEach((field) => {
          const messages = apiErr.fieldErrors?.[field];
          const msg = Array.isArray(messages) ? messages[0] : messages;
          setError(field as any, { type: 'server', message: msg });
        });
      } else {
        Alert.alert('Error', apiErr.message || 'Gagal memproses peminjaman aset.');
      }
    }
  };

  return (
    <BmnShell
      title="Form Peminjaman BMN"
      subtitle="Pencatatan peminjam & tanggal transaksi"
      onBackPress={() => navigation.goBack()}
      backAccessibilityLabel="Kembali"
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl * 2 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Section 1: Pegawai Peminjam */}
        <SectionCard title="Pegawai Peminjam" customColors={bmnColors}>
          {!selectedEmployee ? (
            <View style={{ marginBottom: spacing.md }}>
              <AppTextInput
                label="Cari Pegawai (Nama / NIP) *"
                value={searchQuery}
                onChangeText={(text) => {
                  setSearchQuery(text);
                  if (!text.trim()) {
                    setEmployees([]);
                  }
                }}
                placeholder="Ketik nama atau NIP pegawai..."
                error={errors.employee_id?.message}
                customColors={bmnColors}
              />
              
              {isSearching && (
                <View style={[styles.loadingContainer, { marginTop: spacing.sm }]}>
                  <ActivityIndicator size="small" color={bmnColors.accentFg} />
                  <Text style={{ marginLeft: spacing.sm, color: bmnColors.textSecondary, fontFamily: BMN_FONT_FAMILY, fontSize: typography.fontSizes.sm }}>
                    Mencari pegawai...
                  </Text>
                </View>
              )}

              {employees.length > 0 && (
                <View style={[styles.suggestionsContainer, { borderColor: bmnColors.glassBorder, borderRadius: radius.md, backgroundColor: bmnColors.cardBg, marginTop: spacing.xs }]}>
                  {employees.map((emp) => (
                    <TouchableOpacity
                      key={emp.id}
                      style={[styles.suggestionItem, { borderBottomColor: bmnColors.divider }]}
                      onPress={() => handleSelectEmployee(emp)}
                      accessibilityLabel={`Pilih ${emp.name}`}
                    >
                      <Text style={{ color: bmnColors.headingText, fontFamily: BMN_FONT_FAMILY, fontWeight: '600', fontSize: typography.fontSizes.sm }}>
                        {emp.name}
                      </Text>
                      <Text style={{ color: bmnColors.textSecondary, fontFamily: BMN_FONT_FAMILY, fontSize: typography.fontSizes.xs, marginTop: 2 }}>
                        NIP. {emp.nip || '-'} • {emp.position || '-'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {!isSearching && searchQuery.trim().length > 0 && employees.length === 0 && (
                <Text style={{ color: bmnColors.textSecondary, fontFamily: BMN_FONT_FAMILY, fontSize: typography.fontSizes.xs, marginTop: spacing.xs, fontStyle: 'italic' }}>
                  Tidak ada pegawai yang cocok dengan kata kunci "{searchQuery}".
                </Text>
              )}
            </View>
          ) : (
            <View style={[styles.selectedCard, { borderColor: bmnColors.accentSoftBorder, borderRadius: radius.md, backgroundColor: bmnColors.activeSurface, padding: spacing.md, marginBottom: spacing.md }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: bmnColors.headingText, fontFamily: BMN_FONT_FAMILY, fontWeight: '600', fontSize: typography.fontSizes.md }}>
                  {selectedEmployee.name}
                </Text>
                <Text style={{ color: bmnColors.textSecondary, fontFamily: BMN_FONT_FAMILY, fontSize: typography.fontSizes.sm, marginTop: 4 }}>
                  NIP: {selectedEmployee.nip || '-'}
                </Text>
                <Text style={{ color: bmnColors.textSecondary, fontFamily: BMN_FONT_FAMILY, fontSize: typography.fontSizes.xs, marginTop: 2 }}>
                  Satuan Kerja: {selectedEmployee.department || '-'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleClearEmployee}
                style={[styles.clearButton, { backgroundColor: bmnColors.dangerBg, borderColor: bmnColors.dangerBorder, borderWidth: 1, borderRadius: radius.sm }]}
                accessibilityLabel="Ubah Pegawai"
              >
                <Text style={{ color: bmnColors.dangerFg, fontFamily: BMN_FONT_FAMILY, fontWeight: '600', fontSize: typography.fontSizes.xs }}>
                  Ganti
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </SectionCard>

        {/* Section 2: Detail Peminjaman */}
        <SectionCard title="Detail Peminjaman" customColors={bmnColors}>
          <Controller
            control={control}
            name="tanggal_pinjam"
            render={({ field: { onChange, value } }) => (
              <AppTextInput
                label="Tanggal Pinjam (YYYY-MM-DD) *"
                value={value}
                onChangeText={onChange}
                placeholder="e.g. 2026-06-19"
                error={errors.tanggal_pinjam?.message}
                customColors={bmnColors}
              />
            )}
          />

          <Controller
            control={control}
            name="keterangan"
            render={({ field: { onChange, value } }) => (
              <AppTextInput
                label="Keterangan / Keperluan Peminjaman"
                value={value ?? ''}
                onChangeText={onChange}
                placeholder="Ketik tujuan peminjaman atau catatan tambahan..."
                multiline
                error={errors.keterangan?.message}
                customColors={bmnColors}
              />
            )}
          />
        </SectionCard>

        {/* Submit Button */}
        <View style={{ marginTop: spacing.md }}>
          <AppButton
            title="Proses Peminjaman"
            variant="primary"
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
            accessibilityLabel="Submit Peminjaman BMN"
            customColors={bmnColors}
          />
        </View>
      </ScrollView>
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    width: '100%',
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  suggestionsContainer: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  suggestionItem: {
    padding: 12,
    borderBottomWidth: 1,
  },
  selectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  clearButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
});
