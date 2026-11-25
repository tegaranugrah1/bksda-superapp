import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSuratTheme } from "./SuratShell";
import { DocumentHtmlView } from "../../components/DocumentHtmlView";
import { escapeHtml, printDocument } from "../../lib/files/documentHtml";

const LOGO_KEMENHUT_BASE64 =
  "data:image/png;base64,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";

const LOGO_BKSDA_DISPOSISI_BASE64 =
  "data:image/jpeg;base64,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";

export const SURAT_SIFAT_OPTIONS = [
  "Biasa",
  "Penting",
  "Sangat Penting",
  "Rahasia",
  "Segera",
  "Kilat",
] as const;

export const SURAT_DITERUSKAN_DEFAULTS = [
  "1. Ka Sub Bag TU",
  "2. Urusan Umum dan Perlengkapan",
  "3. Urusan Kepegawaian",
  "4. Urusan Program",
  "5. Urusan Keuangan",
  "6. Urusan Data Evlap dan Humas",
  "7. Urusan Teknis",
  "8. Urusan Perlindungan",
  "9. PPK FOLU NC 2030",
] as const;

export const SURAT_DISPOSISI_INSTRUKSI = [
  { key: "Untuk Diselesaikan", label: "Untuk Diselesaikan" },
  {
    key: "Harap Saran/Pertimbangan",
    label: "Harap Saran/Pertimbangan",
    subLabel: "Penjelasan",
  },
  {
    key: "Untuk Diketahui/dipergunakan seperlunya",
    label: "Untuk Diketahui/dipergunakan seperlunya",
  },
  { key: "Bahas dengan saya", label: "Bahas dengan saya" },
] as const;

export interface SuratDisposisiItem {
  id?: number | string;
  noAgenda: string;
  noSurat: string;
  tanggalSurat: string;
  terimaAgenda: string;
  asalSurat: string;
  lampiran: string;
  perihal: string;
  sifat: string;
  sifatList?: string[];
  catatan: string;
  diteruskanList?: string[];
  selectedDiteruskan?: string[];
  instruksiList?: string[];
}

interface PrintPreviewModalProps {
  visible: boolean;
  onClose: () => void;
  suratList?: SuratDisposisiItem[];
  suratData?: SuratDisposisiItem;
}

export function formatDateDdMmYy(dateStr?: string | null): string {
  if (!dateStr) return "-";
  const trimmed = String(dateStr).trim();
  if (!trimmed) return "-";
  if (trimmed.includes("/")) {
    const parts = trimmed.split("/");
    if (parts.length === 3 && parts[2].length === 4) {
      return `${parts[0]}/${parts[1]}/${parts[2].slice(-2)}`;
    }
    return trimmed;
  }
  const isoParts = trimmed.split("T")[0].split("-");
  if (isoParts.length === 3) {
    const [year, month, day] = isoParts;
    const shortYear = year.length === 4 ? year.slice(-2) : year;
    return `${day}/${month}/${shortYear}`;
  }
  return trimmed;
}

function getActiveSifatSet(item: SuratDisposisiItem): Set<string> {
  const source =
    Array.isArray(item.sifatList) && item.sifatList.length > 0
      ? item.sifatList
      : (item.sifat || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
  return new Set(source.map((s) => s.toLowerCase()));
}

function resolveSheetRecipients(item: SuratDisposisiItem): string[] {
  if (Array.isArray(item.diteruskanList) && item.diteruskanList.length > 0) {
    return item.diteruskanList;
  }
  return [...SURAT_DITERUSKAN_DEFAULTS];
}

function buildDisposisiSheetHtml(item: SuratDisposisiItem): string {
  const activeSifat = getActiveSifatSet(item);
  const recipients = resolveSheetRecipients(item);
  const selectedRec = new Set((item.selectedDiteruskan || []).map((s) => s.toLowerCase()));
  const selectedInst = new Set((item.instruksiList || []).map((s) => s.toLowerCase()));

  const firstFiveSifat = SURAT_SIFAT_OPTIONS.slice(0, 5)
    .map((opt) => {
      const checked = activeSifat.has(opt.toLowerCase());
      const labelHtml =
        opt === "Sangat Penting"
          ? `<span>Sangat<br />Penting${checked ? " ✓" : ""}</span>`
          : `${escapeHtml(opt)}${checked ? " ✓" : ""}`;
      return `<div class="sifat-cell${checked ? " active" : ""}">${labelHtml}</div>`;
    })
    .join("");

  const kilatChecked = activeSifat.has("kilat");
  const kilatHtml = `<div class="sifat-cell sifat-kilat${kilatChecked ? " active" : ""}">Kilat${
    kilatChecked ? " ✓" : ""
  }</div>`;

  const recipientRows = recipients
    .map((rec) => {
      const checked = selectedRec.has(rec.toLowerCase());
      return `<div class="rec-row"><span class="rec-label">${escapeHtml(
        rec
      )}</span><div class="rec-box">${checked ? "✓" : ""}</div></div>`;
    })
    .join("");

  const instRows = SURAT_DISPOSISI_INSTRUKSI.map((inst) => {
    const checked = selectedInst.has(inst.key.toLowerCase());
    const sub =
      "subLabel" in inst && inst.subLabel
        ? `<div class="inst-sub">${escapeHtml(inst.subLabel)}</div>`
        : "";
    return `
      <div>
        <div class="inst-row">
          <div class="inst-box">${checked ? "✓" : ""}</div>
          <span class="inst-text">${escapeHtml(inst.label)}</span>
        </div>
        ${sub}
      </div>
    `;
  }).join("");

  return `
    <div class="sheet-card">
      <div>
        <div class="top-hdr bd-b">
          <div class="hdr-left br">
            <div class="title-cell br">LEMBAR DISPOSISI</div>
            <div class="logo-cell">
              <img src="${LOGO_KEMENHUT_BASE64}" alt="Logo Kemenhut" class="logo-img" />
              <span class="instansi-name">BKSDA KALTIM</span>
              <img src="${LOGO_BKSDA_DISPOSISI_BASE64}" alt="Logo BKSDA" class="logo-img" />
            </div>
          </div>
          <div class="agenda-box">
            <div class="agenda-row bd-b">
              <span class="agenda-lbl">Tanggal</span>
              <span class="agenda-val font-value">: ${escapeHtml(
                formatDateDdMmYy(item.terimaAgenda)
              )}</span>
            </div>
            <div class="agenda-row">
              <span class="agenda-lbl">No Agenda</span>
              <span class="agenda-val font-value">: ${escapeHtml(item.noAgenda || "-")}</span>
            </div>
          </div>
        </div>

        <div class="sifat-split bd-b">
          <div class="br">
            <div class="sec-hd bd-b">SIFAT</div>
            <div class="sifat-outer">
              <div class="sifat-first5 br">${firstFiveSifat}</div>
              ${kilatHtml}
            </div>
          </div>
          <div class="sifat-spacer"></div>
        </div>

        <div class="meta-50-row bd-b">
          <div class="meta-50-cell br">
            <span class="meta-lbl">No Surat</span>
            <span class="meta-val font-value break-all">: ${escapeHtml(item.noSurat || "-")}</span>
          </div>
          <div class="meta-50-cell nowrap">
            <span class="meta-lbl">Tanggal</span>
            <span class="meta-val font-value">: ${escapeHtml(
              formatDateDdMmYy(item.tanggalSurat)
            )}</span>
          </div>
        </div>

        <div class="ringkas-box bd-b">
          <div>
            <span class="ringkas-lbl">Isi Ringkas</span>
            <span class="ringkas-colon">: </span>
          </div>
          <p class="ringkas-val font-value">${escapeHtml(item.perihal || "-")}</p>
        </div>

        <div class="single-meta-row bd-b">
          <span class="single-lbl">Asal Surat</span>
          <span class="meta-val font-value">: ${escapeHtml(item.asalSurat || "-")}</span>
        </div>

        <div class="single-meta-row bd-b">
          <span class="single-lbl">Lampiran</span>
          <span class="meta-val font-value">: ${escapeHtml(item.lampiran || "-")}</span>
        </div>

        <div class="mid-50-split bd-b">
          <div class="br">
            <div class="sec-hd bd-b">DITERUSKAN KEPADA YTH</div>
            <div>
              ${recipientRows}
              <div class="sdr-box">
                <div>1. Sdr/Sdri.</div>
                <div>2. Sdr/Sdri.</div>
                <div>3. Sdr/Sdri.</div>
              </div>
            </div>
          </div>
          <div>
            <div class="sec-hd bd-b">DISPOSISI</div>
            <div class="inst-wrap">${instRows}</div>
          </div>
        </div>
      </div>

      <div class="bottom-ttd">
        <div class="ttd-upper bd-b">
          <div class="ttd-role">Ka Sub Bag TU</div>
        </div>
        <div class="ttd-lower">
          <div>
            <span class="catatan-lbl">Catatan :</span>
            <p class="catatan-val font-value">${escapeHtml(item.catatan || "")}</p>
          </div>
          <div class="ttd-role">Kepala Balai</div>
        </div>
      </div>
    </div>
  `;
}

export function buildDisposisiPrintHtml(
  items: SuratDisposisiItem[],
  oneUpPosition: "kiri" | "kanan" = "kiri",
  scale?: number
): string {
  const pages: {
    left: SuratDisposisiItem;
    right?: SuratDisposisiItem;
    showLeft: boolean;
    showRight: boolean;
    isOddRight: boolean;
  }[] = [];

  for (let i = 0; i < items.length; i += 2) {
    const hasPair = Boolean(items[i + 1]);
    pages.push({
      left: items[i],
      right: items[i + 1],
      showLeft: hasPair || oneUpPosition === "kiri",
      showRight: hasPair || oneUpPosition === "kanan",
      isOddRight: !hasPair && oneUpPosition === "kanan",
    });
  }

  const renderEmptySlot = (label: string) => `
    <div class="empty-slot-screen">
      <div class="empty-slot-title">${label}</div>
      <div class="empty-slot-sub">(Disimpan untuk pencetakan berikutnya)</div>
    </div>
  `;

  const sheetPagesHtml = pages
    .map(
      (p) => `
      <div class="page-sheet">
        <div class="grid-2up">
          <div class="slot-col${p.showLeft ? "" : " hidden-slot"}">${
        p.showLeft ? buildDisposisiSheetHtml(p.left) : renderEmptySlot("Sisi Kiri Kosong")
      }</div>
          <div class="cut-line-wrap"><div class="cut-line"></div></div>
          <div class="slot-col${p.showRight ? "" : " hidden-slot"}${
        p.isOddRight ? " right-scaled" : ""
      }">${
        p.showRight
          ? buildDisposisiSheetHtml(p.right || p.left)
          : renderEmptySlot("Sisi Kanan Kosong")
      }</div>
        </div>
      </div>
    `
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.2, maximum-scale=3.0, user-scalable=yes" />
  <title>Lembar Disposisi BKSDA Kaltim</title>
  <style>
    @page { size: 330mm 215mm; margin: 0 !important; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #0f172a;
      font-family: 'Agency FB', 'Arial Narrow', 'Roboto Condensed', 'sans-serif-condensed', Arial, sans-serif;
      color: #000000;
    }
    .font-value {
      font-family: 'Arial Nova Cond', 'Arial Nova Condensed', 'Arial Narrow', 'Roboto Condensed', Arial, sans-serif;
    }
    .preview-stage {
      padding: 12px 6px 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      width: 100%;
    }
    .page-sheet {
      width: 330mm;
      height: 213mm;
      max-height: 213mm;
      padding: 3.5mm 4mm;
      background: #ffffff;
      box-shadow: 0 10px 25px rgba(0,0,0,0.45);
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .page-sheet + .page-sheet {
      page-break-before: always;
      break-before: page;
    }
    .grid-2up {
      width: 322mm;
      height: 204mm;
      max-height: 204mm;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 12px;
      align-items: stretch;
    }
    .slot-col { width: 100%; height: 100%; display: flex; flex-direction: column; }
    .cut-line-wrap { position: relative; display: flex; align-items: center; justify-content: center; width: 20px; height: 100%; overflow: hidden; }
    .cut-line { position: absolute; top: 0; bottom: 0; left: 50%; transform: translateX(-50%); border-left: 1px dashed #94a3b8; }
    .empty-slot-screen {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      border: 2px dashed #cbd5e1;
      border-radius: 12px;
      padding: 24px;
      text-align: center;
      color: #94a3b8;
    }
    .empty-slot-title { font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; }
    .empty-slot-sub { font-size: 13px; margin-top: 6px; }
    .right-scaled { transform: scale(0.98); transform-origin: right; }

    .sheet-card {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 2px solid #000000;
      color: #000000;
      font-size: 13.5px;
      line-height: 1.375;
      background: #ffffff;
    }
    .bd-b { border-bottom: 1px solid #000000; }
    .br { border-right: 1px solid #000000; }
    .break-all { word-break: break-all; }
    .nowrap { white-space: nowrap; }

    .top-hdr { display: grid; grid-template-columns: 60% 40%; }
    .hdr-left { display: grid; grid-template-columns: 44% 56%; }
    .title-cell {
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      letter-spacing: 0.05em;
      font-size: 17px;
      text-transform: uppercase;
      padding: 4px 6px;
      white-space: nowrap;
    }
    .logo-cell {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 4px;
      font-weight: 700;
    }
    .logo-img { height: 40px; width: auto; object-fit: contain; flex-shrink: 0; }
    .instansi-name {
      text-align: center;
      font-weight: 900;
      padding: 0 2px;
      font-size: 14.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      white-space: nowrap;
    }
    .agenda-box { white-space: nowrap; }
    .agenda-row { padding: 2px 8px; display: flex; align-items: center; min-height: 22px; }
    .agenda-lbl { width: 72px; flex-shrink: 0; font-weight: 400; font-size: 13px; }
    .agenda-val { font-weight: 700; font-size: 15.5px; }

    .sifat-split { display: grid; grid-template-columns: 60% 40%; }
    .sifat-spacer { height: 100%; }
    .sec-hd {
      text-align: center;
      font-weight: 700;
      font-size: 14px;
      padding: 2px 0;
      text-transform: uppercase;
      background-color: rgba(0,0,0,0.05);
    }
    .sifat-outer { display: grid; grid-template-columns: 5fr 1fr; text-align: center; font-size: 14px; }
    .sifat-first5 { display: grid; grid-template-columns: repeat(5, 1fr); }
    .sifat-cell {
      padding: 2px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 27px;
      font-size: 13.5px;
      line-height: 1.25;
      border-right: 1px solid #000000;
    }
    .sifat-first5 .sifat-cell:last-child { border-right: none; }
    .sifat-kilat { border-right: none; font-size: 14px; }
    .sifat-cell.active { background-color: #e2e8f0; }

    .meta-50-row { display: grid; grid-template-columns: 1fr 1fr; }
    .meta-50-cell { padding: 4px 8px; display: flex; align-items: center; min-height: 52px; }
    .meta-lbl { width: 80px; flex-shrink: 0; font-weight: 400; font-size: 14.5px; }
    .meta-val { font-weight: 700; font-size: 17px; }

    .ringkas-box { padding: 4px 8px; }
    .ringkas-lbl { display: inline-block; width: 88px; flex-shrink: 0; font-weight: 400; font-size: 14.5px; }
    .ringkas-colon { font-size: 14.5px; }
    .ringkas-val { font-weight: 700; font-size: 17px; margin: 2px 0 0 0; line-height: 1.5; }

    .single-meta-row { padding: 2px 8px; display: flex; align-items: center; min-height: 27px; }
    .single-lbl { width: 88px; flex-shrink: 0; font-weight: 400; font-size: 14.5px; }

    .mid-50-split { display: grid; grid-template-columns: 50% 50%; font-size: 13.5px; }
    .rec-row { display: grid; grid-template-columns: 1fr 56px; border-bottom: 1px solid #000000; min-height: 21px; }
    .rec-label { padding: 2px 8px; line-height: 1; display: flex; align-items: center; font-weight: 400; font-size: 13.5px; }
    .rec-box { border-left: 1px solid #000000; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 800; }
    .sdr-box { padding: 4px 6px 4px 24px; font-size: 13px; font-weight: 400; line-height: 1.4; }

    .inst-wrap { padding: 8px 10px; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
    .inst-row { display: flex; align-items: center; gap: 10px; }
    .inst-box {
      width: 64px;
      height: 20px;
      border: 1px solid #000000;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
    }
    .inst-text { font-weight: 400; }
    .inst-sub { padding-left: 74px; font-size: 11px; font-weight: 400; margin-top: 2px; }

    .bottom-ttd { flex: 1; display: flex; flex-direction: column; font-size: 13.5px; }
    .ttd-upper { padding: 4px 8px; flex: 1; min-height: 40px; display: flex; flex-direction: column; justify-content: flex-end; }
    .ttd-lower { padding: 4px 8px; flex: 1; min-height: 60px; display: flex; flex-direction: column; justify-content: space-between; }
    .catatan-lbl { font-weight: 700; font-size: 14.5px; }
    .catatan-val { margin: 2px 0 0 0; font-style: italic; white-space: pre-wrap; line-height: 1.25; font-size: 14px; font-weight: 600; }
    .ttd-role { text-align: right; padding-right: 12px; font-weight: 800; font-size: 15px; }

    @media screen and (max-width: 1260px) { .page-sheet { zoom: 0.72; } }
    @media screen and (max-width: 900px) { .page-sheet { zoom: 0.48; } }
    @media screen and (max-width: 600px) { .page-sheet { zoom: 0.31; } }
    @media screen and (max-width: 440px) { .page-sheet { zoom: 0.28; } }
    ${scale && scale < 1 ? `@media screen { .page-sheet { zoom: ${scale}; } }` : ""}

    @media print {
      @page { size: 330mm 215mm; margin: 0 !important; }
      html, body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 330mm !important;
        height: auto !important;
        min-width: 330mm !important;
        display: block !important;
      }
      .preview-stage {
        padding: 0 !important;
        margin: 0 !important;
        display: block !important;
        gap: 0 !important;
      }
      .page-sheet {
        zoom: 1 !important;
        width: 330mm !important;
        height: 213mm !important;
        max-height: 213mm !important;
        padding: 3.5mm 4mm !important;
        margin: 0 !important;
        box-shadow: none !important;
        background: #ffffff !important;
      }
      .cut-line { border-left-color: #000000 !important; }
      .hidden-slot,
      .hidden-slot * { visibility: hidden !important; opacity: 0 !important; }
    }
  </style>
</head>
<body>
  <div class="preview-stage">${sheetPagesHtml}</div>
</body>
</html>`;
}

export const SuratDisposisiPrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  visible,
  onClose,
  suratList,
  suratData,
}) => {
  const { colors } = useSuratTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);

  const items = useMemo(
    () => (suratList && suratList.length > 0 ? suratList : suratData ? [suratData] : []),
    [suratList, suratData]
  );

  const [oneUpPosition, setOneUpPosition] = useState<"kiri" | "kanan">("kiri");
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  const sheetCount = items.length <= 1 ? 1 : Math.ceil(items.length / 2);

  const effectiveWidth = containerWidth > 0 ? containerWidth : windowWidth;
  const previewScale =
    effectiveWidth > 0 && effectiveWidth < 1270
      ? Number(Math.max(0.24, (effectiveWidth - 16) / 1248).toFixed(4))
      : undefined;

  const previewHtml = useMemo(
    () => buildDisposisiPrintHtml(items, oneUpPosition, previewScale),
    [items, oneUpPosition, previewScale]
  );

  const handlePrint = async () => {
    if (items.length === 0) return;
    setPrintError(null);
    setPrinting(true);
    try {
      const html = buildDisposisiPrintHtml(items, oneUpPosition, 1);
      await printDocument(html);
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal menyiapkan dokumen cetak.");
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View testID="disposisi-print-preview-modal" style={styles.overlay}>
        {/* Header Bar */}
        <View
          style={[
            styles.controlBar,
            { backgroundColor: colors.headerBg, borderBottomColor: colors.headerBorder },
          ]}
        >
          <TouchableOpacity
            testID="disposisi-preview-close-btn"
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: colors.headerControlBg }]}
            accessibilityRole="button"
            accessibilityLabel="Tutup pratinjau disposisi"
          >
            <Ionicons name="close" size={20} color={colors.accentFg} />
          </TouchableOpacity>
          <View style={styles.controlTextWrap}>
            <Text style={[styles.controlTitle, { color: colors.headerText }]} numberOfLines={1}>
              Pratinjau Cetak Disposisi ({items.length} Surat)
            </Text>
            <Text style={[styles.controlSub, { color: colors.headerSubText }]} numberOfLines={1}>
              {sheetCount} Lembar • Template Web Folio 2-Up BKSDA Kaltim
            </Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        {/* Position Toggle when printing odd count (1, 3, ...) */}
        {items.length % 2 !== 0 ? (
          <View
            style={[
              styles.posBar,
              { backgroundColor: colors.cardBg, borderBottomColor: colors.glassBorder },
            ]}
          >
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Posisi Cetak:</Text>
            {(["kiri", "kanan"] as const).map((pos) => {
              const active = oneUpPosition === pos;
              return (
                <TouchableOpacity
                  key={pos}
                  testID={`disposisi-pos-${pos}`}
                  onPress={() => setOneUpPosition(pos)}
                  style={[
                    styles.posBtn,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.posBtnText,
                      { color: active ? colors.accentOnSolid : colors.textSecondary },
                    ]}
                  >
                    {pos === "kiri" ? "Sisi Kiri" : "Sisi Kanan"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {printError ? (
          <View
            style={[
              styles.errorBar,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{printError}</Text>
          </View>
        ) : null}

        <View
          style={styles.viewerContainer}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== containerWidth) setContainerWidth(w);
          }}
        >
          <DocumentHtmlView html={previewHtml} style={styles.webView} />
        </View>

        <View
          style={[
            styles.bottomBar,
            { backgroundColor: colors.cardBg, borderTopColor: colors.glassBorder },
          ]}
        >
          <TouchableOpacity
            testID="disposisi-print-execute-btn"
            onPress={() => void handlePrint()}
            disabled={printing || items.length === 0}
            style={[
              styles.printBtn,
              { backgroundColor: colors.accentSolid, opacity: printing ? 0.7 : 1 },
            ]}
            activeOpacity={0.85}
          >
            {printing ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="print-outline" size={18} color={colors.accentOnSolid} />
                <Text style={[styles.printBtnText, { color: colors.accentOnSolid }]}>
                  Cetak {items.length} Lembar Disposisi
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "#0f172a" },
  controlBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 42,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  controlTextWrap: { flex: 1, minWidth: 0 },
  controlTitle: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  controlSub: { color: "#dcfce7", fontSize: 11.5, marginTop: 2 },
  posBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  posLabel: { fontSize: 12, fontWeight: "700", marginRight: 4 },
  posBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  posBtnText: { fontSize: 12, fontWeight: "700" },
  errorBar: { padding: 10, marginHorizontal: 16, marginTop: 10, borderRadius: 10, borderWidth: 1 },
  errorText: { fontSize: 12, fontWeight: "600" },
  viewerContainer: { flex: 1, backgroundColor: "#0f172a" },
  webView: { flex: 1, backgroundColor: "#0f172a" },
  bottomBar: { padding: 14, borderTopWidth: 1 },
  printBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  printBtnText: { fontSize: 14, fontWeight: "800" },
});
