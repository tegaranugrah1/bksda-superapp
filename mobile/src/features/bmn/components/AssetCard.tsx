import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { BmnPhotoImage } from "@/components/BmnPhotoImage";
import {
  formatAssetMerkTipe,
  getPrimaryAssetPhoto,
} from "@/features/dashboard/portalAssetHelpers";
import { BMN_FONT_FAMILY, useBmnTheme } from "../BmnShell";
import { AssetListItem } from "../types";

interface AssetCardProps {
  asset: AssetListItem;
  onPress: () => void;
  variant?: "grid" | "list";
}

function getKondisiStatus(kondisi?: string): "success" | "warning" | "danger" | "neutral" {
  if (!kondisi) return "neutral";
  switch (kondisi.toLowerCase()) {
    case "baik":
      return "success";
    case "rusak ringan":
      return "warning";
    case "rusak berat":
      return "danger";
    default:
      return "neutral";
  }
}

export default function AssetCard({ asset, onPress, variant = "grid" }: AssetCardProps) {
  const { colors, shadowXs } = useBmnTheme();
  const [failedUrls, setFailedUrls] = useState<string[]>([]);

  const photo = getPrimaryAssetPhoto(asset, failedUrls);
  const placeholderMessage = getPrimaryAssetPhoto(asset)
    ? "Foto tidak dapat dimuat"
    : Object.values(asset.photo_availability || {}).includes(false)
    ? "Berkas foto tidak ditemukan"
    : "Belum ada foto";

  const isVerified = Boolean(asset.is_verified || asset.verified_at);
  const plate = asset.no_polisi?.trim();
  const hasPlate = Boolean(plate && plate !== "-");
  const lokasiText = asset.lokasi_ruang || asset.lokasi_spesifik || asset.lokasi;
  const penggunaText =
    asset.pengguna || asset.nama_pengguna || asset.penanggung_jawab?.nama_lengkap;
  const formattedMerk = formatAssetMerkTipe(asset);
  const merkDisplay = formattedMerk !== "-" ? formattedMerk : null;

  const hasNumericPrice =
    typeof asset.nilai_perolehan === "number" &&
    Number.isFinite(asset.nilai_perolehan) &&
    asset.nilai_perolehan > 0;
  const priceValue = hasNumericPrice
    ? `Rp ${asset.nilai_perolehan!.toLocaleString("id-ID")}`
    : null;

  const hasNupLama =
    asset.nup_lama !== undefined &&
    asset.nup_lama !== null &&
    String(asset.nup_lama).trim() !== "";

  const codeAndNup = [
    asset.kode_barang,
    asset.nup !== undefined && asset.nup !== null && String(asset.nup).trim() !== ""
      ? `NUP ${asset.nup}`
      : null,
  ]
    .filter(Boolean)
    .join(" / ");

  const handlePhotoError = () => {
    if (!photo) return;
    setFailedUrls((prev) => (prev.includes(photo.url) ? prev : [...prev, photo.url]));
  };

  const resolveBadgeColors = (tone: "success" | "warning" | "danger" | "neutral") => {
    if (tone === "success") return { bg: colors.successBg, fg: colors.successFg };
    if (tone === "warning") return { bg: colors.warningBg, fg: colors.warningFg };
    if (tone === "danger") return { bg: colors.dangerBg, fg: colors.dangerFg };
    return { bg: colors.neutralBg, fg: colors.neutralFg };
  };

  const renderConditionAndVerifyBadges = () => {
    const kondisiTone = getKondisiStatus(asset.kondisi);
    const kCol = resolveBadgeColors(kondisiTone);
    const vCol = resolveBadgeColors(isVerified ? "success" : "neutral");

    return (
      <View style={styles.badgeRow}>
        {asset.kondisi ? (
          <View style={[styles.badgePill, { backgroundColor: kCol.bg }]}>
            <Text style={[styles.badgeText, { color: kCol.fg, fontFamily: BMN_FONT_FAMILY }]} numberOfLines={1}>
              {asset.kondisi}
            </Text>
          </View>
        ) : null}
        <View style={[styles.badgePill, { backgroundColor: vCol.bg }]}>
          <Text style={[styles.badgeText, { color: vCol.fg, fontFamily: BMN_FONT_FAMILY }]} numberOfLines={1}>
            {isVerified ? "Terverifikasi" : "Belum Verifikasi"}
          </Text>
        </View>
      </View>
    );
  };

  if (variant === "list") {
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
          },
          shadowXs,
        ]}
      >
        <View
          style={[
            styles.listThumbWrap,
            {
              backgroundColor: colors.activeSurface,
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
            <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />
          )}
        </View>

        <View style={styles.listBody}>
          <Text
            numberOfLines={2}
            style={[
              styles.listTitle,
              { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
            ]}
          >
            {asset.nama_barang}
          </Text>

          {codeAndNup ? (
            <Text
              numberOfLines={1}
              style={[
                styles.codeText,
                { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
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
                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
              ]}
            >
              {merkDisplay}
            </Text>
          ) : null}

          {priceValue ? (
            <Text style={[styles.priceText, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]}>
              {priceValue}
            </Text>
          ) : null}

          {lokasiText ? (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={13} color={colors.textSecondary} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {lokasiText}
              </Text>
            </View>
          ) : null}

          {penggunaText ? (
            <View style={styles.infoRow}>
              <Ionicons name="person-outline" size={13} color={colors.textSecondary} />
              <Text numberOfLines={1} style={[styles.infoText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}>
                {penggunaText}
              </Text>
            </View>
          ) : null}

          {hasPlate ? (
            <View style={styles.infoRow}>
              <Ionicons name="car-outline" size={13} color={colors.accentFg} />
              <Text style={[styles.infoText, { color: colors.accentFg, fontWeight: "600", fontFamily: BMN_FONT_FAMILY }]}>
                {plate}
              </Text>
            </View>
          ) : null}

          {renderConditionAndVerifyBadges()}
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
            backgroundColor: colors.activeSurface,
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
            <Ionicons name="camera-outline" size={24} color={colors.textSecondary} />
            <Text
              style={[styles.placeholderText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
              numberOfLines={2}
            >
              {placeholderMessage}
            </Text>
          </View>
        )}

        {hasPlate ? (
          <View
            style={[
              styles.plateOverlayPill,
              { backgroundColor: colors.activeSurface, borderColor: colors.glassBorder },
            ]}
          >
            <Text style={[styles.overlayPillText, { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY }]} numberOfLines={1}>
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
            <Text style={[styles.overlayPillText, { color: colors.infoFg, fontFamily: BMN_FONT_FAMILY }]} numberOfLines={1}>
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
              { color: colors.headingText, fontFamily: BMN_FONT_FAMILY },
            ]}
          >
            {asset.nama_barang}
          </Text>

          {merkDisplay ? (
            <Text
              numberOfLines={1}
              style={[
                styles.metaText,
                { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY },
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
                { color: colors.accentFg, fontFamily: BMN_FONT_FAMILY },
              ]}
            >
              {codeAndNup}
            </Text>
          ) : null}

          {hasNupLama ? (
            <Text
              numberOfLines={1}
              style={[styles.nupLamaText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
            >
              {`NUP Lama: ${asset.nup_lama}`}
            </Text>
          ) : null}
        </View>

        <View style={styles.gridBottom}>
          {priceValue ? (
            <Text style={[styles.priceText, { color: colors.headingText, fontFamily: BMN_FONT_FAMILY }]} numberOfLines={1}>
              {priceValue}
            </Text>
          ) : null}

          {lokasiText ? (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={12} color={colors.textSecondary} />
              <Text
                numberOfLines={1}
                style={[styles.infoText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
              >
                {lokasiText}
              </Text>
            </View>
          ) : null}

          {penggunaText ? (
            <View style={styles.infoRow}>
              <Ionicons name="person-outline" size={12} color={colors.textSecondary} />
              <Text
                numberOfLines={1}
                style={[styles.infoText, { color: colors.textSecondary, fontFamily: BMN_FONT_FAMILY }]}
              >
                {penggunaText}
              </Text>
            </View>
          ) : null}

          {renderConditionAndVerifyBadges()}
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
    overflow: "hidden",
  },
  gridPhotoFrame: {
    aspectRatio: 4 / 3,
    width: "100%",
    borderBottomWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    overflow: "hidden",
  },
  photoFill: {
    width: "100%",
    height: "100%",
  },
  photoPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    gap: 5,
  },
  placeholderText: {
    fontSize: 11,
    fontWeight: "500",
    textAlign: "center",
  },
  plateOverlayPill: {
    position: "absolute",
    top: 6,
    right: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: "72%",
  },
  loanOverlayPill: {
    position: "absolute",
    bottom: 6,
    left: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  overlayPillText: {
    fontSize: 10,
    fontWeight: "600",
  },
  gridBody: {
    padding: 12,
    flex: 1,
    justifyContent: "space-between",
    gap: 6,
  },
  gridTop: {
    gap: 3,
  },
  gridBottom: {
    gap: 4,
  },
  gridTitle: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 18,
  },
  listContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
    gap: 12,
  },
  listThumbWrap: {
    width: 72,
    height: 72,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  listBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  listTitle: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 19,
  },
  codeText: {
    fontSize: 12,
    fontWeight: "500",
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
  nupLamaText: {
    fontSize: 11,
    lineHeight: 15,
    fontVariant: ["tabular-nums"],
  },
  metaText: {
    fontSize: 12,
    lineHeight: 16,
  },
  priceText: {
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  infoText: {
    fontSize: 11.5,
    flex: 1,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  badgePill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "500",
  },
});
