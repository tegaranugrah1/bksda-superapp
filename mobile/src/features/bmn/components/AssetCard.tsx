import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { BmnPhotoImage } from '@/components/BmnPhotoImage';
import { StatusBadge } from '@/components/StatusBadge';
import {
  formatAssetMerkTipe,
  getPrimaryAssetPhoto,
} from '@/features/dashboard/portalAssetHelpers';
import { useBmnTheme } from '../BmnShell';
import { AssetListItem } from '../types';

interface AssetCardProps {
  asset: AssetListItem;
  onPress: () => void;
  variant?: 'grid' | 'list';
}

function getKondisiStatus(kondisi?: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (!kondisi) return 'neutral';
  switch (kondisi.toLowerCase()) {
    case 'baik':
      return 'success';
    case 'rusak ringan':
      return 'warning';
    case 'rusak berat':
      return 'danger';
    default:
      return 'neutral';
  }
}

export default function AssetCard({ asset, onPress, variant = 'grid' }: AssetCardProps) {
  const { spacing, radius, typography } = useAppTheme();
  const { colors, shadowXs } = useBmnTheme();
  const [failedUrls, setFailedUrls] = useState<string[]>([]);

  const photo = getPrimaryAssetPhoto(asset, failedUrls);
  const placeholderMessage = getPrimaryAssetPhoto(asset)
    ? 'Foto tidak dapat dimuat'
    : Object.values(asset.photo_availability || {}).includes(false)
    ? 'Berkas foto tidak ditemukan'
    : 'Belum ada foto';

  const isVerified = Boolean(asset.is_verified || asset.verified_at);
  const plate = asset.no_polisi?.trim();
  const hasPlate = Boolean(plate && plate !== '-');
  const lokasiText = asset.lokasi_ruang || asset.lokasi_spesifik || asset.lokasi;
  const penggunaText = asset.pengguna || asset.nama_pengguna || asset.penanggung_jawab?.nama_lengkap;
  const formattedMerk = formatAssetMerkTipe(asset);
  const merkDisplay = formattedMerk !== '-' ? formattedMerk : null;

  const hasNumericPrice =
    typeof asset.nilai_perolehan === 'number' &&
    Number.isFinite(asset.nilai_perolehan) &&
    asset.nilai_perolehan > 0;
  const priceValue = hasNumericPrice
    ? `Rp ${asset.nilai_perolehan!.toLocaleString('id-ID')}`
    : null;

  const hasNupLama =
    asset.nup_lama !== undefined &&
    asset.nup_lama !== null &&
    String(asset.nup_lama).trim() !== '';

  const codeAndNup = [
    asset.kode_barang,
    asset.nup !== undefined && asset.nup !== null && String(asset.nup).trim() !== ''
      ? `NUP ${asset.nup}`
      : null,
  ]
    .filter(Boolean)
    .join(' / ');

  const handlePhotoError = () => {
    if (!photo) return;
    setFailedUrls((prev) => (prev.includes(photo.url) ? prev : [...prev, photo.url]));
  };

  if (variant === 'list') {
    return (
      <TouchableOpacity
        testID={`bmn-asset-card-${asset.id}`}
        onPress={onPress}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`Aset: ${asset.nama_barang}. ${codeAndNup}`}
        style={[
          styles.listContainer,
          {
            backgroundColor: colors.cardBg,
            borderColor: colors.glassBorder,
            borderRadius: radius.xl,
            padding: spacing.md,
            marginBottom: spacing.sm,
          },
          shadowXs,
        ]}
      >
        <View
          style={[
            styles.listThumbWrap,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.glassBorder,
            },
          ]}
        >
          {photo ? (
            <BmnPhotoImage
              key={photo.url}
              source={{ uri: photo.url }}
              style={styles.photoFill}
              resizeMode="cover"
              onError={handlePhotoError}
            />
          ) : (
            <Ionicons name="camera-outline" size={22} color={colors.textMuted} />
          )}
        </View>

        <View style={styles.listBody}>
          <Text
            numberOfLines={2}
            style={[
              styles.listTitle,
              {
                color: colors.textDark,
                fontFamily: typography.fontFamilies.sans,
                fontWeight: typography.fontWeights.bold,
              },
            ]}
          >
            {asset.nama_barang}
          </Text>

          {codeAndNup ? (
            <Text
              numberOfLines={1}
              style={[
                styles.codeText,
                { color: colors.accentFg, fontFamily: typography.fontFamilies.sans },
              ]}
            >
              {codeAndNup}
            </Text>
          ) : null}

          {merkDisplay ? (
            <Text
              numberOfLines={1}
              style={[
                styles.metaText,
                { color: colors.textMuted, fontFamily: typography.fontFamilies.sans },
              ]}
            >
              {merkDisplay}
            </Text>
          ) : null}

          {priceValue ? (
            <Text style={[styles.priceText, { color: colors.textDark }]}>{priceValue}</Text>
          ) : null}

          {lokasiText ? (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={13} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textMuted }]}>
                {lokasiText}
              </Text>
            </View>
          ) : null}

          {penggunaText ? (
            <View style={styles.infoRow}>
              <Ionicons name="person-outline" size={13} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textMuted }]}>
                {penggunaText}
              </Text>
            </View>
          ) : null}

          {hasPlate ? (
            <View style={styles.infoRow}>
              <Ionicons name="car-outline" size={13} color={colors.accentFg} />
              <Text style={[styles.infoText, { color: colors.accentFg, fontWeight: '700' }]}>
                {plate}
              </Text>
            </View>
          ) : null}

          <View style={styles.badgeRow}>
            {asset.kondisi ? (
              <StatusBadge text={asset.kondisi} status={getKondisiStatus(asset.kondisi)} />
            ) : null}
            <StatusBadge
              text={isVerified ? 'Terverifikasi' : 'Belum Verifikasi'}
              status={isVerified ? 'success' : 'neutral'}
            />
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      testID={`bmn-asset-card-${asset.id}`}
      onPress={onPress}
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={`Aset: ${asset.nama_barang}. ${codeAndNup}`}
      style={[
        styles.gridContainer,
        {
          backgroundColor: colors.cardBg,
          borderColor: colors.glassBorder,
        },
        shadowXs,
      ]}
    >
      <View
        style={[
          styles.gridPhotoFrame,
          {
            backgroundColor: colors.surfaceMuted,
            borderBottomColor: colors.glassBorder,
          },
        ]}
      >
        {photo ? (
          <BmnPhotoImage
            key={photo.url}
            source={{ uri: photo.url }}
            style={styles.photoFill}
            resizeMode="cover"
            onError={handlePhotoError}
          />
        ) : (
          <View style={styles.photoPlaceholder}>
            <Ionicons name="camera-outline" size={24} color={colors.textMuted} />
            <Text style={[styles.placeholderText, { color: colors.textMuted }]} numberOfLines={2}>
              {placeholderMessage}
            </Text>
          </View>
        )}

        {hasPlate ? (
          <View
            style={[
              styles.plateOverlayPill,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Text style={[styles.overlayPillText, { color: colors.accentFg }]} numberOfLines={1}>
              {plate}
            </Text>
          </View>
        ) : null}

        {asset.active_loan ? (
          <View
            style={[
              styles.loanOverlayPill,
              { backgroundColor: colors.infoBg, borderColor: colors.infoBorder },
            ]}
          >
            <Text style={[styles.overlayPillText, { color: colors.infoFg }]} numberOfLines={1}>
              Dipinjam
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.gridBody}>
        <View style={styles.gridTop}>
          <Text
            numberOfLines={2}
            style={[
              styles.gridTitle,
              { color: colors.textDark, fontFamily: typography.fontFamilies.sans },
            ]}
          >
            {asset.nama_barang}
          </Text>

          {merkDisplay ? (
            <Text
              numberOfLines={1}
              style={[
                styles.metaText,
                { color: colors.textMuted, fontFamily: typography.fontFamilies.sans },
              ]}
            >
              {merkDisplay}
            </Text>
          ) : null}

          {codeAndNup ? (
            <Text
              numberOfLines={1}
              style={[
                styles.codeText,
                { color: colors.accentFg, fontFamily: typography.fontFamilies.sans },
              ]}
            >
              {codeAndNup}
            </Text>
          ) : null}

          {hasNupLama ? (
            <Text numberOfLines={1} style={[styles.nupLamaText, { color: colors.textMuted }]}>
              {`NUP Lama: ${asset.nup_lama}`}
            </Text>
          ) : null}
        </View>

        <View style={styles.gridBottom}>
          {priceValue ? (
            <Text style={[styles.priceText, { color: colors.textDark }]} numberOfLines={1}>
              {priceValue}
            </Text>
          ) : null}

          {lokasiText ? (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={12} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textMuted }]}>
                {lokasiText}
              </Text>
            </View>
          ) : null}

          {penggunaText ? (
            <View style={styles.infoRow}>
              <Ionicons name="person-outline" size={12} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textMuted }]}>
                {penggunaText}
              </Text>
            </View>
          ) : null}

          <View style={styles.badgeRow}>
            {asset.kondisi ? (
              <StatusBadge text={asset.kondisi} status={getKondisiStatus(asset.kondisi)} />
            ) : null}
            <StatusBadge
              text={isVerified ? 'Terverifikasi' : 'Belum Verifikasi'}
              status={isVerified ? 'success' : 'neutral'}
            />
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  gridContainer: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  gridPhotoFrame: {
    aspectRatio: 4 / 3,
    width: '100%',
    borderBottomWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  photoFill: {
    width: '100%',
    height: '100%',
  },
  photoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    gap: 5,
  },
  placeholderText: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  plateOverlayPill: {
    position: 'absolute',
    top: 6,
    right: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: '72%',
  },
  loanOverlayPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  overlayPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  gridBody: {
    padding: 10,
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  gridTop: {
    gap: 3,
  },
  gridBottom: {
    gap: 4,
  },
  gridTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 18,
  },
  listContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    gap: 12,
  },
  listThumbWrap: {
    width: 72,
    height: 72,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  listBody: {
    flex: 1,
    gap: 3,
  },
  listTitle: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  codeText: {
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  nupLamaText: {
    fontSize: 11,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  priceText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoText: {
    fontSize: 11.5,
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
});
