import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { getLeaveStatusMeta } from "./portalHelpers";
import type { PortalViewProps } from "./portalViewTypes";
import type { usePortalLeaveActions } from "./usePortalLeaveActions";

interface PortalLeaveCardActionsProps extends
  Pick<PortalViewProps, "styles" | "colors" | "r">,
  Pick<ReturnType<typeof usePortalLeaveActions>,
    "handleOpenLeaveScan" | "setCancelLeaveTarget" | "setCutiPreviewItem" | "setCutiPreviewVisible"> {
  req: any;
  beforeModalOpen?: () => void;
  allowCancel?: boolean;
}

export function PortalLeaveCardActions({
  styles, colors, r, req, beforeModalOpen, allowCancel = true,
  handleOpenLeaveScan, setCancelLeaveTarget, setCutiPreviewItem, setCutiPreviewVisible,
}: PortalLeaveCardActionsProps) {
  const statusMeta = getLeaveStatusMeta(req);
  if (statusMeta.kind === "rejected") {
    return null;
  }

  if (statusMeta.kind === "approved") {
    const hasSuratIzin = Boolean(req.scan_surat_izin_path || req.scan_surat_path);
    const hasFormulir = Boolean(req.scan_formulir_path);

    return (
      <View style={[styles.leaveCardActions]}>
          <TouchableOpacity
            testID={`leave-action-surat-izin-${req.id ?? "item"}`}
            disabled={!hasSuratIzin}
            style={[
              styles.leavePrintOfficialBtn,
              {
                flexGrow: 1,
                backgroundColor: hasSuratIzin ? colors.bgDark : colors.surfaceMuted,
                borderColor: hasSuratIzin ? colors.glassBorder : dividerFallback(colors),
              },
            ]}
            onPress={() => {
              beforeModalOpen?.();
              void handleOpenLeaveScan(req, "surat_izin");
            }}
            activeOpacity={0.8}
          >
            <Ionicons
              name="checkmark-done-outline"
              size={r.size.iconSm}
              color={hasSuratIzin ? colors.accentFg : colors.textMuted}
              style={[styles.inlineIcon]}
            />
            <Text
              style={[
                styles.leavePrintOfficialText,
                { color: hasSuratIzin ? colors.textDark : colors.textMuted, fontWeight: "600" },
              ]}
            >
              Surat Izin (Fisik/TTE)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID={`leave-action-formulir-${req.id ?? "item"}`}
            disabled={!hasFormulir}
            style={[
              styles.leavePrintOfficialBtn,
              {
                flexGrow: 1,
                backgroundColor: hasFormulir ? colors.bgDark : colors.surfaceMuted,
                borderColor: hasFormulir ? colors.glassBorder : dividerFallback(colors),
              },
            ]}
            onPress={() => {
              beforeModalOpen?.();
              void handleOpenLeaveScan(req, "formulir");
            }}
            activeOpacity={0.8}
          >
            <Ionicons
              name="document-text-outline"
              size={r.size.iconSm}
              color={hasFormulir ? colors.accentFg : colors.textMuted}
              style={[styles.inlineIcon]}
            />
            <Text
              style={[
                styles.leavePrintOfficialText,
                { color: hasFormulir ? colors.textDark : colors.textMuted, fontWeight: "600" },
              ]}
            >
              Formulir Scan
            </Text>
          </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.leaveCardActions]}>
      {allowCancel && statusMeta.canCancel && Boolean(req.id) && (
        <TouchableOpacity
          testID={`leave-action-cancel-${req.id}`}
          style={[
            styles.leavePrintOfficialBtn,
            { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
          ]}
          onPress={() => {
            beforeModalOpen?.();
            setCancelLeaveTarget(req);
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="close-circle-outline" size={r.size.iconSm} color={colors.dangerFg} style={[styles.inlineIcon]} />
          <Text style={[styles.leavePrintOfficialText, { color: colors.dangerFg, fontWeight: "600" }]}>
            Batalkan
          </Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity
        testID={`leave-action-cetak-${req.id ?? "item"}`}
        style={[
          styles.leavePrintOfficialBtn,
          { flexGrow: 1, backgroundColor: colors.cardBg, borderColor: colors.accentSoftBorder },
        ]}
        onPress={() => {
          beforeModalOpen?.();
          setCutiPreviewItem(req);
          setCutiPreviewVisible(true);
        }}
        activeOpacity={0.8}
      >
        <Ionicons name="print-outline" size={r.size.iconSm} color={colors.accentFg} style={[styles.inlineIcon]} />
        <Text style={[styles.leavePrintOfficialText, { color: colors.accentFg, fontWeight: "600" }]}>
          Cetak Formulir Cuti
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function dividerFallback(colors: PortalLeaveCardActionsProps["colors"]) {
  return (colors as any).divider || colors.glassBorder;
}
