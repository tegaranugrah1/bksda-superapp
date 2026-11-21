import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { NavigationContext, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import { BmnShell, useBmnTheme } from "../bmn/BmnShell";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { DocumentHtmlView } from "../../components/DocumentHtmlView";
import { KOP_BKSDA_ALAMAT_BASE64 } from "../../assets/headerNewBase64";
import {
  escapeHtml,
  printDocument,
  protectDocumentHtml,
  sanitizeDocumentFilename,
} from "../../lib/files/documentHtml";
import { assertFileSession, shareFile } from "../../lib/files/share";
import { usePermissions } from "../../lib/permissions";
import { apiClient } from "../../lib/api/client";
import { normalizeError } from "../../lib/api/errors";
import { getSessionVersion } from "../../lib/auth/tokenStorage";
import { useForegroundRefresh } from "../../hooks/useForegroundRefresh";
import type { SuratMasukRecord } from "./SuratMasukHistoryScreen";

export type FavoriteTemplateId = "surat_dinas" | "nota_dinas" | "memorandum";
export type SuratKeluarStatusFilter = "all" | "terdaftar" | "draft";

export interface SuratKeluarRecord {
  id: number | string;
  no_surat: string;
  kode_klasifikasi?: string | null;
  tanggal_surat?: string | null;
  tujuan_surat?: string | null;
  perihal?: string | null;
  sifat?: string | null;
  lampiran?: string | null;
  template_type?: string | null;
  status?: string | null;
  document_payload?: Record<string, any> | null;
}

const FALLBACK_NAV_CONTEXT = React.createContext<any>(null);
const SIFAT_OPTIONS = ["Biasa", "Penting", "Rahasia", "Segera", "Sangat Segera"] as const;
const YTH_PRESETS = [
  "Kepala Subbagian Tata Usaha",
  "Kepala Seksi Konservasi Wilayah I",
  "Kepala Seksi Konservasi Wilayah II",
  "Kepala Seksi Konservasi Wilayah III",
  "Para Kepala Resor Konservasi",
] as const;
const RINCIAN_PRESET_LABELS = [
  "Hari/Tanggal",
  "Waktu",
  "Tempat",
  "Agenda",
  "Pakaian",
  "Narahubung",
] as const;

const INDO_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

interface FavoriteTemplateMeta {
  id: FavoriteTemplateId;
  name: string;
  halLabel: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  prefixCode: string;
  defaultKlasifikasi: string;
  defaultDari: string;
  defaultPerihal: string;
  defaultParagraf: string[];
}

export const FAVORITE_TEMPLATES: FavoriteTemplateMeta[] = [
  {
    id: "surat_dinas",
    name: "Surat Dinas",
    halLabel: "Hal. 50 • Eksternal",
    description: "Naskah dinas resmi keluar ke instansi eksternal, Pemda, kementerian, atau mitra kerja.",
    icon: "mail-outline",
    prefixCode: "S.888",
    defaultKlasifikasi: "KSA.01.05",
    defaultDari: "",
    defaultPerihal: "",
    defaultParagraf: [
      "Sehubungan dengan pelaksanaan tugas pokok dan fungsi Balai Konservasi Sumber Daya Alam Kalimantan Timur, bersama ini kami sampaikan hal-hal sebagai berikut.",
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.",
    ],
  },
  {
    id: "nota_dinas",
    name: "Nota Dinas",
    halLabel: "Hal. 39 • Internal",
    description: "Komunikasi kedinasan internal vertikal/struktural antar pejabat/unit kerja BKSDA Kaltim.",
    icon: "document-text-outline",
    prefixCode: "ND.246",
    defaultKlasifikasi: "PEG.09.01",
    defaultDari: "Kepala Balai KSDA Kalimantan Timur",
    defaultPerihal: "",
    defaultParagraf: [
      "Menindaklanjuti agenda koordinasi internal di lingkungan Balai KSDA Kalimantan Timur, bersama ini disampaikan hal-hal sebagai berikut:",
      "Demikian kami sampaikan, atas perhatian dan kerjasamanya diucapkan terima kasih.",
    ],
  },
  {
    id: "memorandum",
    name: "Memorandum",
    halLabel: "Hal. 42 • Horizontal",
    description: "Komunikasi kedinasan internal horizontal antar pejabat setingkat di lingkungan instansi.",
    icon: "reader-outline",
    prefixCode: "M.105",
    defaultKlasifikasi: "KSA.01.05",
    defaultDari: "Kepala Balai Konservasi Sumber Daya Alam Kalimantan Timur",
    defaultPerihal: "",
    defaultParagraf: [
      "Guna kelancaran koordinasi pelaksanaan program kerja antar unit di lingkungan Balai KSDA Kalimantan Timur, bersama ini kami sampaikan:",
      "Demikian memorandum ini kami sampaikan, atas bantuan dan kerjasamanya diucapkan terima kasih.",
    ],
  },
];

const TEMPLATE_LABELS: Record<string, string> = {
  surat_dinas: "Surat Dinas",
  nota_dinas: "Nota Dinas",
  memorandum: "Memorandum",
  undangan: "Surat Undangan",
  surat_pengantar: "Surat Pengantar",
  surat_keterangan: "Surat Keterangan",
  berita_acara: "Berita Acara",
  pengumuman: "Pengumuman",
  surat_pernyataan: "Surat Pernyataan",
  surat_kuasa: "Surat Kuasa",
  surat_izin: "Surat Izin",
  surat_panggilan: "Surat Panggilan",
  surat_edaran: "Surat Edaran",
  instruksi: "Instruksi",
  keputusan: "Keputusan",
  telaah_staf: "Telaah Staf",
  laporan: "Laporan",
  perjanjian: "Perjanjian Kerja Sama",
  piagam: "Piagam",
  sertifikat: "Sertifikat",
};

function todayIsoDate(): string {
  return new Date().toISOString().split("T")[0];
}

function getTodayIndoDate(date = new Date()): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = INDO_MONTHS[date.getMonth()] || INDO_MONTHS[0];
  return `${day} ${month} ${date.getFullYear()}`;
}

function formatIsoDateToIndo(iso?: string | null): string {
  if (!iso) return getTodayIndoDate();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return iso;
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const day = match[3];
  return `${day} ${INDO_MONTHS[monthIdx]} ${year}`;
}

function parseIndoDateToIso(raw?: string | null): string {
  if (!raw) return todayIsoDate();
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const clean = trimmed.includes(",") ? trimmed.split(",").pop()!.trim() : trimmed;
  const parts = clean.split(/\s+/);
  if (parts.length >= 3) {
    const day = parts[0].replace(/\D/g, "").padStart(2, "0");
    const monthName = parts[1].toLowerCase();
    const monthIdx = INDO_MONTHS.findIndex((m) => m.toLowerCase() === monthName);
    const year = parts[2].replace(/\D/g, "");
    if (day && monthIdx >= 0 && year.length === 4) {
      return `${year}-${String(monthIdx + 1).padStart(2, "0")}-${day}`;
    }
  }
  return todayIsoDate();
}

function buildDefaultNomor(meta: FavoriteTemplateMeta, date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${meta.prefixCode}/K.18/TU/${meta.defaultKlasifikasi}/B/${mm}/${yyyy}`;
}

function extractKodeKlasifikasi(nomor: string, fallback = "KSA.01.05"): string {
  const parts = nomor.split("/").map((p) => p.trim());
  return parts.length >= 4 && parts[3] ? parts[3] : fallback;
}

function normalizeStatus(status?: string | null): "terdaftar" | "draft" {
  return (status || "").trim().toLowerCase() === "draft" ? "draft" : "terdaftar";
}

function getTemplateLabel(templateType?: string | null): string {
  if (!templateType) return "Manual / Umum";
  return TEMPLATE_LABELS[templateType] || templateType;
}

function isFavoriteTemplateId(val?: string | null): val is FavoriteTemplateId {
  return val === "surat_dinas" || val === "nota_dinas" || val === "memorandum";
}

function extractList<T>(res: any): { rows: T[]; total: number } {
  const payload = res?.data;
  const rows = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload)
    ? payload
    : [];
  const metaTotal = payload?.meta?.total;
  return {
    rows: rows as T[],
    total: typeof metaTotal === "number" ? metaTotal : rows.length,
  };
}

// =============================================================================
// Shared Web A4 Template Renderer (Ported from SuratDinasDocument.tsx)
// =============================================================================

export interface ParagrafRincianItem {
  id?: string;
  label: string;
  value: string;
}

export interface ParagrafRincianBlock {
  id?: string;
  type: "rincian";
  items: ParagrafRincianItem[];
}

export interface ParagrafTableSectionRow {
  kind: "section";
  text: string;
}

export interface ParagrafTableBlock {
  id?: string;
  type: "table";
  headers: string[];
  rows: (string[] | ParagrafTableSectionRow)[];
  columnWidths?: number[];
}

export type ParagrafItem = string | ParagrafRincianBlock | ParagrafTableBlock;

export interface LampiranPageData {
  enabled: boolean;
  orientation: "portrait" | "landscape";
  headerTitle?: string;
  bodyTitle?: string;
  paragraf: ParagrafItem[];
  showSignature?: boolean;
}

export interface EmployeeSelectOption {
  id: number | string;
  name?: string | null;
  full_name?: string | null;
  nama?: string | null;
  nip?: string | null;
  position?: string | null;
  jabatan?: string | null;
  unit_kerja?: string | null;
}

export interface SuratDinasHtmlInput {
  templateType?: string | null;
  nomor?: string | null;
  kotaTanggal?: string | null;
  sifat?: string | null;
  lampiran?: string | null;
  perihal?: string | null;
  tujuanKepada?: string | null;
  tujuanDi?: string | null;
  yth?: string | null;
  ythList?: string[] | null;
  dari?: string | null;
  paragraf?: unknown[];
  jabatanPenandatangan?: string | null;
  namaPenandatangan?: string | null;
  nipPenandatangan?: string | null;
  tembusan?: { id?: string; text?: string }[] | string[];
  lampiranPage?: LampiranPageData | null;
}

export type PointSwitchStyle =
  | "plain"
  | "roman_upper"
  | "alpha_upper"
  | "num"
  | "alpha"
  | "roman_lower"
  | "num_paren";

function getDefaultLampiranHeaderTitle(tpl?: string | null): string {
  if (tpl === "nota_dinas") return "LAMPIRAN NOTA DINAS";
  if (tpl === "memorandum") return "LAMPIRAN MEMORANDUM";
  return "LAMPIRAN SURAT DINAS";
}

function createDefaultLampiranPage(tpl?: string | null): LampiranPageData {
  return {
    enabled: true,
    orientation: "portrait",
    headerTitle: getDefaultLampiranHeaderTitle(tpl),
    bodyTitle: "",
    paragraf: [""],
    showSignature: false,
  };
}

function decomposeNomorSegments(
  nomor: string,
  tplId: FavoriteTemplateId
): { mode: "baku" | "srikandi"; prefix: string; klasifikasi: string } {
  const meta = FAVORITE_TEMPLATES.find((t) => t.id === tplId) || FAVORITE_TEMPLATES[0];
  const trimmed = nomor.trim();
  if (trimmed === "${nomor_naskah}") {
    return { mode: "srikandi", prefix: meta.prefixCode, klasifikasi: meta.defaultKlasifikasi };
  }
  const parts = trimmed.split("/").map((p) => p.trim());
  return {
    mode: "baku",
    prefix: parts[0] || meta.prefixCode,
    klasifikasi: parts.length >= 4 && parts[3] ? parts[3] : meta.defaultKlasifikasi,
  };
}

function buildNomorFromSegments(prefix: string, klasifikasi: string, date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${prefix.trim() || "S.888"}/K.18/TU/${klasifikasi.trim() || "KSA.01.05"}/B/${mm}/${yyyy}`;
}

function formatYthListValue(list: string[]): string {
  const clean = list.map((s) => s.trim()).filter(Boolean);
  if (clean.length <= 1) return clean[0] || "";
  return clean.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
}

function parseYthToList(yth?: string | null, ythList?: unknown): string[] {
  if (Array.isArray(ythList)) {
    const cleaned = ythList.map((s) => String(s || "").trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (yth && yth.trim()) {
    const lines = yth
      .split("\n")
      .map((line) => line.replace(/^\d+\.\s*/, "").trim())
      .filter(Boolean);
    if (lines.length > 0) return lines;
  }
  return [""];
}

function toRomanNumeral(num: number): string {
  const map: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let n = Math.max(1, num);
  let out = "";
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function toAlphaLetter(num: number): string {
  const idx = ((Math.max(1, num) - 1) % 26) + 97;
  return String.fromCharCode(idx);
}

const FORMATTED_TEXT_TOKEN_RE =
  /(\*\*\*(?!\s)[^\r\n]*?(?<!\s)\*\*\*|\*\*(?!\s)(?:[^\r\n*]|\*(?!\*))*?(?<!\s)\*\*|\*(?!\s)[^*\r\n]+?(?<!\s)\*)/g;

function renderFormattedHtmlText(raw?: string | null): string {
  if (!raw) return "";
  const text = String(raw);
  const parts = text.split(FORMATTED_TEXT_TOKEN_RE);
  if (parts.length === 1) return escapeHtml(text);
  return parts
    .map((part) => {
      if (part.startsWith("***") && part.endsWith("***") && part.length > 6) {
        return `<strong style="font-weight:bold;font-style:italic;">${escapeHtml(part.slice(3, -3))}</strong>`;
      }
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return `<strong style="font-weight:bold;">${renderFormattedHtmlText(part.slice(2, -2))}</strong>`;
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return `<em style="font-style:italic;">${escapeHtml(part.slice(1, -1))}</em>`;
      }
      return escapeHtml(part);
    })
    .join("");
}

function formatWebNipLabel(nip?: string | null): string {
  const clean = String(nip || "").replace(/\s+/g, "");
  return clean.length >= 14 && clean.slice(12, 14) === "21" ? "NIPPPK." : "NIP.";
}

function detectWebPointLevel(text: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  if (/^(?=[IVX])(?:X{0,3}(?:IX|IV|V?I{0,3}))\.(?:\s|$)/.test(trimmed)) return 5;
  if (/^[A-Z]\.(?:\s|$)/.test(trimmed)) return 6;
  if (/^[a-z]\)(?:\s|$)/i.test(trimmed)) return 4;
  if (/^(?:i{1,3}|iv|v|vi{0,3}|ix|x)\.(?:\s|$)/.test(trimmed) || /^[0-9]+\)(?:\s|$)/.test(trimmed)) {
    return 3;
  }
  if (/^[a-z]\.(?:\s|$)/.test(trimmed)) return 2;
  if (/^[0-9]+\.(?:\s|$)/.test(trimmed)) return 1;
  return 0;
}

function splitPointMarker(text: string): { marker: string; content: string } | null {
  const trimmed = text.trim();
  const match =
    /^([IVX]{1,4}\.|[A-Z]\.|[a-z]\)|i{1,3}\.|iv\.|v\.|vi{0,3}\.|ix\.|x\.|\d+\)|\d+\.|[a-z]\.)\s*(.*)$/.exec(
      trimmed
    );
  if (!match) return null;
  return { marker: match[1], content: match[2] };
}

function formatMarkerByLevel(
  level: 1 | 2 | 3 | 4 | 5 | 6,
  count: number,
  preferParen = false
): string {
  switch (level) {
    case 5:
      return `${toRomanNumeral(count)}.`;
    case 6:
      return `${toAlphaLetter(count).toUpperCase()}.`;
    case 1:
      return `${count}.`;
    case 2:
      return `${toAlphaLetter(count)}.`;
    case 3:
      return preferParen ? `${count})` : `${toRomanNumeral(count).toLowerCase()}.`;
    case 4:
      return `${toAlphaLetter(count)})`;
  }
}

function getLevelHierarchyRank(level: number): number {
  const order: Record<number, number> = { 5: 1, 6: 2, 1: 3, 2: 4, 3: 5, 4: 6 };
  return order[level] ?? 99;
}

function getNextMarkerForSection(
  items: ParagrafItem[],
  insertIndex: number,
  targetLevel: 1 | 2 | 3 | 4 | 5 | 6,
  preferParen = false
): string {
  const targetRank = getLevelHierarchyRank(targetLevel);
  let count = 0;
  for (let i = 0; i < Math.min(insertIndex, items.length); i += 1) {
    const it = items[i];
    if (typeof it !== "string") continue;
    const lvl = detectWebPointLevel(it);
    if (lvl === 0) continue;
    const rank = getLevelHierarchyRank(lvl);
    if (rank < targetRank) {
      count = 0;
    } else if (lvl === targetLevel) {
      count += 1;
    }
  }
  return formatMarkerByLevel(targetLevel, count + 1, preferParen);
}

function reindexParagraphMarkers(items: ParagrafItem[]): ParagrafItem[] {
  const counters: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const resetOrder: number[] = [5, 6, 1, 2, 3, 4];
  return items.map((item) => {
    if (typeof item !== "string") return item;
    const lvl = detectWebPointLevel(item);
    if (lvl === 0) return item;
    const parsed = splitPointMarker(item);
    if (!parsed) return item;
    const rankIdx = resetOrder.indexOf(lvl);
    if (rankIdx >= 0) {
      for (let r = rankIdx + 1; r < resetOrder.length; r += 1) {
        counters[resetOrder[r]] = 0;
      }
    }
    counters[lvl] = (counters[lvl] || 0) + 1;
    const preferParen = lvl === 3 && parsed.marker.endsWith(")");
    const nextMarker = formatMarkerByLevel(lvl as 1 | 2 | 3 | 4 | 5 | 6, counters[lvl], preferParen);
    return parsed.content ? `${nextMarker} ${parsed.content}` : `${nextMarker} `;
  });
}

function switchParagraphItemStyle(
  items: ParagrafItem[],
  idx: number,
  style: PointSwitchStyle
): ParagrafItem[] {
  const current = items[idx];
  if (typeof current !== "string") return items;
  const parsed = splitPointMarker(current);
  const body = parsed ? parsed.content : current.trim();
  const nextItems = [...items];
  if (style === "plain") {
    nextItems[idx] = body;
    return reindexParagraphMarkers(nextItems);
  }
  const styleToLevel: Record<Exclude<PointSwitchStyle, "plain">, { lvl: 1 | 2 | 3 | 4 | 5 | 6; paren?: boolean }> = {
    roman_upper: { lvl: 5 },
    alpha_upper: { lvl: 6 },
    num: { lvl: 1 },
    alpha: { lvl: 2 },
    roman_lower: { lvl: 3, paren: false },
    num_paren: { lvl: 3, paren: true },
  };
  const cfg = styleToLevel[style];
  const marker = getNextMarkerForSection(nextItems, idx, cfg.lvl, Boolean(cfg.paren));
  nextItems[idx] = body ? `${marker} ${body}` : `${marker} `;
  return reindexParagraphMarkers(nextItems);
}

function parseRawDocumentText(rawText: string): string[] {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let buffer = "";

  const flush = () => {
    const trimmed = buffer.trim();
    if (trimmed) blocks.push(trimmed);
    buffer = "";
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    const cleanBullet = line.replace(/^(?:[•●▪◦-]|\*(?!\*))\s+/, "");
    const isListLine = detectWebPointLevel(cleanBullet) > 0 || cleanBullet !== line;
    if (isListLine) {
      flush();
      blocks.push(cleanBullet);
      continue;
    }
    buffer = buffer ? `${buffer} ${line}` : line;
  }
  flush();
  return blocks;
}

function renderSingleParagrafHtml(item: unknown): string {
  if (item && typeof item === "object") {
    const obj = item as Record<string, any>;
    if (obj.type === "rincian" && Array.isArray(obj.items)) {
      const rowsHtml = obj.items
        .map(
          (row: any) =>
            `<tr><td class="pkpknl-rincian-label">${renderFormattedHtmlText(
              row?.label || ""
            )}</td><td class="pkpknl-rincian-colon">:</td><td class="pkpknl-rincian-value">${renderFormattedHtmlText(
              row?.value || ""
            )}</td></tr>`
        )
        .join("");
      return `<div class="pkpknl-rincian-wrap"><table class="pkpknl-rincian-table"><tbody>${rowsHtml}</tbody></table></div>`;
    }
    if (obj.type === "table" && Array.isArray(obj.headers) && Array.isArray(obj.rows)) {
      const thHtml = obj.headers.map((h: any) => `<th>${renderFormattedHtmlText(String(h || ""))}</th>`).join("");
      const trHtml = obj.rows
        .map((r: any) => {
          if (r && !Array.isArray(r) && r.kind === "section") {
            return `<tr><td colspan="${obj.headers.length}" class="pkpknl-table-section-cell">${renderFormattedHtmlText(
              String(r.text || "")
            )}</td></tr>`;
          }
          const cells = Array.isArray(r) ? r : Array.isArray(r?.cells) ? r.cells : [];
          return `<tr>${obj.headers
            .map((_: any, ci: number) => `<td>${renderFormattedHtmlText(String(cells[ci] ?? ""))}</td>`)
            .join("")}</tr>`;
        })
        .join("");
      return `<div class="pkpknl-table-wrap"><table class="pkpknl-body-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`;
    }
    return "";
  }

  const pText = typeof item === "string" ? item : "";
  const lvl = detectWebPointLevel(pText);
  if (lvl > 0) {
    const parsed = splitPointMarker(pText);
    if (parsed) {
      return `<p class="poin-item poin-level-${lvl}"><span class="poin-marker">${escapeHtml(
        parsed.marker
      )}</span><span class="poin-content">${renderFormattedHtmlText(parsed.content)}</span></p>`;
    }
  }
  return `<p>${renderFormattedHtmlText(pText)}</p>`;
}

export function recordToSuratDinasHtmlInput(record: SuratKeluarRecord): SuratDinasHtmlInput {
  const payload = record.document_payload || {};
  const tpl = String(payload.templateType || record.template_type || "surat_dinas");
  return {
    templateType: tpl,
    nomor: String(payload.nomor || record.no_surat || "-"),
    kotaTanggal: String(payload.kotaTanggal || formatIsoDateToIndo(record.tanggal_surat)),
    sifat: String(payload.sifat || record.sifat || "Biasa"),
    lampiran: String(payload.lampiran || record.lampiran || "-"),
    perihal: String(payload.perihal || record.perihal || "-"),
    tujuanKepada: String(payload.tujuanKepada || record.tujuan_surat || "-"),
    tujuanDi: String(payload.tujuanDi || "Samarinda"),
    yth: String(payload.yth || record.tujuan_surat || "-"),
    ythList: Array.isArray(payload.ythList) ? payload.ythList : undefined,
    dari: String(payload.dari || "Kepala Balai KSDA Kalimantan Timur"),
    paragraf: Array.isArray(payload.paragraf) ? payload.paragraf : [],
    jabatanPenandatangan: payload.jabatanPenandatangan ? String(payload.jabatanPenandatangan) : "Kepala Balai,",
    namaPenandatangan: payload.namaPenandatangan ? String(payload.namaPenandatangan) : "",
    nipPenandatangan: payload.nipPenandatangan ? String(payload.nipPenandatangan) : "",
    tembusan: Array.isArray(payload.tembusan) ? payload.tembusan : [],
    lampiranPage:
      payload.lampiranPage && typeof payload.lampiranPage === "object"
        ? (payload.lampiranPage as LampiranPageData)
        : null,
  };
}

export function buildSuratDinasFilename(
  data: Pick<SuratDinasHtmlInput, "nomor" | "templateType" | "perihal">,
  ext: "pdf" | "doc"
): string {
  const tplLabel = getTemplateLabel(data.templateType || "surat_dinas");
  const rawNomor = (data.nomor || "").trim();
  const cleanNomor = rawNomor && rawNomor !== "${nomor_naskah}" ? rawNomor : "Nomor_Srikandi";
  const shortHal = (data.perihal || "").trim().slice(0, 48);
  const rawName = [tplLabel, cleanNomor, shortHal].filter(Boolean).join("_") + `.${ext}`;
  return sanitizeDocumentFilename(rawName, `naskah_dinas.${ext}`, "_");
}

function filterPrintableParagraf(raw?: unknown[]): unknown[] {
  return Array.isArray(raw)
    ? raw.filter((p) => (typeof p === "string" ? p.trim().length > 0 : Boolean(p)))
    : [];
}

export function buildSuratDinasWebHtml(data: SuratDinasHtmlInput, scale?: number): string {
  const tpl = data.templateType || "surat_dinas";
  const isInternalDoc = tpl === "nota_dinas" || tpl === "memorandum";
  const nomorText = (data.nomor || "-").trim() || "-";
  const nomorClass =
    nomorText.length > 52
      ? "pkpknl-meta-nomor-extra-long"
      : nomorText.length > 40
      ? "pkpknl-meta-nomor-long"
      : "";
  const kotaTanggal = (data.kotaTanggal || getTodayIndoDate()).trim();
  const sifat = (data.sifat || "Biasa").trim();
  const lampiran = (data.lampiran || "-").trim() || "-";
  const perihal = (data.perihal || "-").trim() || "-";
  const cleanTujuanDi = (data.tujuanDi || "Samarinda").replace(/^di\s*[-–—]?\s*/i, "") || "Samarinda";
  const ythListFormatted =
    Array.isArray(data.ythList) && data.ythList.length > 0 ? formatYthListValue(data.ythList) : "";
  const ythValue = (data.yth || ythListFormatted || "-").trim();
  const dariValue = (data.dari || "Kepala Balai KSDA Kalimantan Timur").trim();

  const rawParagraf = filterPrintableParagraf(data.paragraf);
  const bodyParagrafHtml =
    rawParagraf.length > 1
      ? rawParagraf.slice(0, -1).map(renderSingleParagrafHtml).join("")
      : rawParagraf.length === 0
      ? `<p class="empty-note">Ketik isi naskah dinas di formulir...</p>`
      : "";
  const closingParagrafHtml =
    rawParagraf.length > 0
      ? `<div class="pkpknl-body">${renderSingleParagrafHtml(rawParagraf[rawParagraf.length - 1])}</div>`
      : "";

  const tembusanItems = Array.isArray(data.tembusan)
    ? data.tembusan
        .map((t) => (typeof t === "string" ? t.trim() : String(t?.text || "").trim()))
        .filter(Boolean)
    : [];
  const tembusanHtml =
    tembusanItems.length > 0
      ? `<div class="pkpknl-tembusan"><p class="pkpknl-tembusan-title">Tembusan:</p>${tembusanItems
          .map(
            (text, idx) =>
              `<div class="pkpknl-tembusan-item${
                tembusanItems.length === 1 ? " single-item" : ""
              }">${tembusanItems.length > 1 ? `<span>${idx + 1}.</span>` : ""}<span>${renderFormattedHtmlText(
                text
              )}</span></div>`
          )
          .join("")}</div>`
      : "";

  const namaTtd = (data.namaPenandatangan || "").trim();
  const nipTtd = (data.nipPenandatangan || "").trim();
  const jabatanTtd = (data.jabatanPenandatangan || "Kepala Balai,").trim();

  const renderTtdBlockHtml = (extraClass = "") => `
    <div class="pkpknl-ttd${extraClass ? ` ${extraClass}` : ""}">
      ${!isInternalDoc ? `<p>${escapeHtml(jabatanTtd)}</p>` : ""}
      <div class="pkpknl-ttd-placeholder">\${ttd_pengirim}</div>
      <p class="pkpknl-ttd-name">${escapeHtml(namaTtd || "(Pejabat Penandatangan)")}</p>
      ${nipTtd ? `<p>${escapeHtml(formatWebNipLabel(nipTtd))} ${escapeHtml(nipTtd)}</p>` : ""}
    </div>
  `;

  const headerMetaHtml = isInternalDoc
    ? `
      <div class="nota-dinas-wrap">
        <div class="nota-dinas-title-block">
          <h2 class="nota-dinas-title">${tpl === "nota_dinas" ? "NOTA DINAS" : "MEMORANDUM"}</h2>
          <p class="nota-dinas-nomor-p">
            <span class="nota-dinas-nomor-wrapper">${
              tpl === "nota_dinas" ? "Nomor: " : "NOMOR : "
            }${escapeHtml(nomorText)}</span>
          </p>
        </div>
        <div class="nota-dinas-meta">
          <div class="nd-row nd-row-top">
            <span class="nd-lbl">Yth.</span>
            <span class="nd-col">:</span>
            <span class="nd-val-pre">${renderFormattedHtmlText(ythValue)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Dari</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(dariValue)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Hal</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${renderFormattedHtmlText(perihal)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Lampiran</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(lampiran)}</span>
          </div>
          <div class="nd-row">
            <span class="nd-lbl">Tanggal</span>
            <span class="nd-col">:</span>
            <span class="nd-val">${escapeHtml(kotaTanggal)}</span>
          </div>
        </div>
      </div>
    `
    : `
      <div class="pkpknl-meta-container">
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Nomor</span>
            <span class="pkpknl-meta-colon">:</span>
            <span class="pkpknl-meta-nomor ${nomorClass}">${escapeHtml(nomorText)}</span>
          </div>
          <div class="pkpknl-meta-tanggal">${escapeHtml(kotaTanggal)}</div>
        </div>
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Sifat</span>
            <span class="pkpknl-meta-colon">:</span>
            <span>${escapeHtml(sifat)}</span>
          </div>
        </div>
        <div class="pkpknl-meta-row">
          <div class="pkpknl-meta-field">
            <span class="pkpknl-meta-label">Lampiran</span>
            <span class="pkpknl-meta-colon">:</span>
            <span>${escapeHtml(lampiran)}</span>
          </div>
        </div>
      </div>
      <div class="pkpknl-perihal-full">
        <span class="pkpknl-meta-label">Perihal</span>
        <span class="pkpknl-meta-colon">:</span>
        <span class="pkpknl-perihal-content">${renderFormattedHtmlText(perihal)}</span>
      </div>
      <div class="pkpknl-yth">
        <p>Yth. ${renderFormattedHtmlText(data.tujuanKepada || "-")}</p>
        <p>Di -</p>
        <p class="pkpknl-yth-tempat">${renderFormattedHtmlText(cleanTujuanDi)}</p>
      </div>
    `;

  const lampiranPage = data.lampiranPage;
  const lampiranItems = filterPrintableParagraf(lampiranPage?.paragraf);
  const isLampiranLandscape = lampiranPage?.orientation === "landscape";
  const lampiranHtml = lampiranPage?.enabled
    ? `
      <div class="surat-dinas-print-root pkpknl-lampiran-page ${
        isLampiranLandscape ? "pkpknl-lampiran-landscape" : "pkpknl-lampiran-portrait"
      }" data-orientation="${isLampiranLandscape ? "landscape" : "portrait"}">
        <div class="pkpknl-lampiran-meta-wrap">
          <div class="pkpknl-lampiran-meta">
            <p class="pkpknl-lampiran-header-title">${renderFormattedHtmlText(
              (lampiranPage.headerTitle || "").trim() || getDefaultLampiranHeaderTitle(tpl)
            )}</p>
            <table class="pkpknl-lampiran-meta-table">
              <tbody>
                <tr>
                  <td class="pkpknl-lampiran-meta-label">Nomor</td>
                  <td class="pkpknl-lampiran-meta-colon">:</td>
                  <td class="pkpknl-lampiran-meta-val">${escapeHtml(nomorText)}</td>
                </tr>
                <tr>
                  <td class="pkpknl-lampiran-meta-label">Tanggal</td>
                  <td class="pkpknl-lampiran-meta-colon">:</td>
                  <td class="pkpknl-lampiran-meta-val">${escapeHtml(kotaTanggal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        ${
          lampiranPage.bodyTitle?.trim()
            ? `<p class="pkpknl-lampiran-title">${renderFormattedHtmlText(lampiranPage.bodyTitle.trim())}</p>`
            : ""
        }
        <div class="pkpknl-body">
          ${
            lampiranItems.length > 0
              ? lampiranItems.map(renderSingleParagrafHtml).join("")
              : `<p class="empty-note">Ketik isi lampiran di tab Lampiran...</p>`
          }
        </div>
        ${
          lampiranPage.showSignature
            ? `<div style="display:block;break-inside:avoid;page-break-inside:avoid;">${renderTtdBlockHtml(
                "pkpknl-lampiran-ttd"
              )}</div>`
            : ""
        }
      </div>
    `
    : "";

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=0.35, maximum-scale=3.0, user-scalable=yes" />
  <title>Naskah Dinas Resmi Permen Kehutanan</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    @page :first { margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background-color: #0f172a;
      width: 100%;
      min-height: 100%;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      font-family: Arial, Helvetica, sans-serif;
    }
    .page-wrapper {
      padding: 12px 6px 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      width: 100%;
    }
    .surat-dinas-print-root {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11pt;
      line-height: 1.35;
      color: #000000;
      text-align: justify;
    }
    .surat-dinas-print-root p, .surat-dinas-print-root h2 { margin: 0; padding: 0; }
    .surat-dinas-print-root table { width: 100%; border-collapse: collapse; }
    .pkpknl-page {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      padding: 0 0 1.5cm 0;
      background: #ffffff;
      box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    }
    .pkpknl-lampiran-page {
      margin: 0 auto;
      padding: 2.0cm 1.55cm 2.0cm 2.0cm;
      background: #ffffff;
      box-shadow: 0 10px 25px rgba(0,0,0,0.5);
    }
    .pkpknl-lampiran-portrait { width: 210mm; min-height: 297mm; }
    .pkpknl-lampiran-landscape { width: 297mm; min-height: 210mm; }
    .pkpknl-lampiran-meta-wrap { width: 100%; display: flex; justify-content: flex-end; margin-bottom: 14px; }
    .pkpknl-lampiran-meta { min-width: 8.8cm; max-width: 11.5cm; text-align: left; font-size: 11pt; line-height: 1.35; }
    .pkpknl-lampiran-header-title { margin: 0 0 2px 0; font-weight: normal; text-align: left; }
    .pkpknl-lampiran-meta-table { width: auto !important; border-collapse: collapse; table-layout: auto; }
    .pkpknl-lampiran-meta-table td { padding: 1px 0; vertical-align: top; font-size: 11pt; line-height: 1.35; border: none; text-align: left; }
    .pkpknl-lampiran-meta-label { width: 20mm; white-space: nowrap; }
    .pkpknl-lampiran-meta-colon { width: 4mm; text-align: center !important; }
    .pkpknl-lampiran-meta-val { padding-left: 3px !important; white-space: pre-wrap; }
    .pkpknl-lampiran-title { text-align: center !important; font-weight: bold !important; font-size: 11.5pt; line-height: 1.35; margin: 10px 0 12px 0 !important; }
    .kop-surat, .pkpknl-kop {
      width: 210mm !important;
      margin: 2.5mm auto 4mm auto !important;
      text-align: center !important;
    }
    .kop-surat img, .pkpknl-kop img {
      width: 188mm !important;
      max-width: 188mm !important;
      height: auto !important;
      display: block !important;
      margin: 0 auto !important;
    }
    .surat-content {
      width: 210mm !important;
      margin: 0 auto !important;
      padding: 0 1.55cm 0 2.0cm !important;
      box-sizing: border-box !important;
    }
    .pkpknl-main-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-main-table > thead { display: none; }
    .pkpknl-main-table > thead td { height: 0; padding: 0; border: none; }
    .pkpknl-main-table > tfoot { display: table-footer-group; height: 25mm; }
    .pkpknl-main-table > tfoot td { height: 25mm; vertical-align: bottom; border: none; padding: 0 1.55cm 4mm 2.0cm; }
    .pkpknl-footer-bsre {
      margin-top: 2rem;
      padding-top: 0.5rem;
      border-top: 1px solid #cbd5e1;
      font-size: 7.5pt;
      color: #64748b;
      font-style: italic;
      line-height: 1.35;
      text-align: center;
    }

    /* Header Nota Dinas & Memorandum */
    .nota-dinas-wrap { width: 100%; margin-top: 16px; }
    .nota-dinas-title-block { text-align: center; margin-bottom: 12px; }
    .nota-dinas-title {
      font-weight: bold;
      font-size: 12pt;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      line-height: 1.35;
      text-align: center;
    }
    .nota-dinas-nomor-p { font-size: 11pt; font-weight: normal; line-height: 1.35; margin-top: 2px; text-align: center; }
    .nota-dinas-nomor-wrapper { display: inline-block; min-width: 78mm; text-align: left; }
    .nota-dinas-meta { width: 100%; margin: 8px 0 8px; padding-bottom: 4px; font-size: 11pt; line-height: 1.35 !important; }
    .nd-row { display: flex; align-items: baseline; margin-bottom: 2px; line-height: 1.35; }
    .nd-row-top { align-items: flex-start; }
    .nd-lbl { width: 24mm; flex-shrink: 0; font-weight: normal; }
    .nd-col { width: 4mm; text-align: center; flex-shrink: 0; }
    .nd-val { flex: 1; }
    .nd-val-pre { flex: 1; white-space: pre-line; line-height: 1.5; }

    /* Header Surat Dinas */
    .pkpknl-meta-container { width: 100%; margin: 14px 0 0; line-height: 1.25; }
    .pkpknl-meta-row { width: 100%; margin: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 6mm; line-height: 1.25; }
    .pkpknl-meta-field { display: flex; align-items: baseline; min-width: 0; line-height: 1.25; }
    .pkpknl-meta-label { width: 21mm; flex-shrink: 0; }
    .pkpknl-meta-colon { width: 4mm; text-align: center; flex-shrink: 0; }
    .pkpknl-meta-nomor { white-space: pre !important; }
    .pkpknl-meta-nomor-long { font-size: 10pt !important; letter-spacing: -0.2px; }
    .pkpknl-meta-nomor-extra-long { font-size: 9.5pt !important; letter-spacing: -0.3px; }
    .pkpknl-meta-tanggal { text-align: right; white-space: nowrap; flex-shrink: 0; margin-left: auto; line-height: 1.25; }
    .pkpknl-perihal-full { width: 100%; margin: 0; display: flex; align-items: baseline; line-height: 1.25; }
    .pkpknl-perihal-content { flex: 1; min-width: 0; text-align: justify; text-justify: inter-word; line-height: 1.25; }
    .pkpknl-yth { width: 100%; margin: 18px 0 0; line-height: 1.4; }
    .pkpknl-yth-tempat { padding-left: 1.25rem; }

    /* Body Paragraf */
    .pkpknl-body { width: 100%; margin: 10px 0 0; text-align: justify; text-justify: inter-word; }
    .pkpknl-body p { margin-bottom: 0.4rem; text-indent: 2.5em; line-height: 1.35; }
    .pkpknl-body p.empty-note { color: #94a3b8; font-style: italic; text-indent: 0; }
    .pkpknl-body p.poin-item {
      display: flex !important;
      align-items: flex-start !important;
      margin-bottom: 0.25rem !important;
      line-height: 1.35 !important;
      text-align: justify !important;
      text-indent: 0 !important;
    }
    .pkpknl-body p.poin-item .poin-marker { display: inline-block; flex-shrink: 0; text-align: left; line-height: 1.35; }
    .pkpknl-body p.poin-item .poin-content { flex: 1 1 0%; min-width: 0; text-align: justify; text-justify: inter-word; line-height: 1.35; }
    .pkpknl-body p.poin-level-1 { margin-left: 0; margin-bottom: 0.35rem !important; }
    .pkpknl-body p.poin-level-1 .poin-marker { width: 1.35rem !important; }
    .pkpknl-body p.poin-level-2 { margin-left: 1.35rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-2 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-3 { margin-left: 2.45rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-3 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-4 { margin-left: 3.55rem; margin-bottom: 0.15rem !important; }
    .pkpknl-body p.poin-level-4 .poin-marker { width: 1.1rem !important; }
    .pkpknl-body p.poin-level-5 { margin-left: 0; margin-top: 0.45rem; margin-bottom: 0.2rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-5 .poin-marker { width: 1.65rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-6 { margin-left: 0; margin-top: 0.25rem; margin-bottom: 0.15rem !important; font-weight: bold; }
    .pkpknl-body p.poin-level-6 .poin-marker { width: 1.25rem !important; font-weight: bold; }

    .pkpknl-rincian-wrap { margin: 0.25rem 0 0.55rem 2.5em; }
    .pkpknl-rincian-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-rincian-table td { vertical-align: top; padding: 1.5px 0; font-size: 11pt; line-height: 1.35; text-align: left; }
    .pkpknl-rincian-label { width: 28mm; padding-right: 4px !important; white-space: nowrap; }
    .pkpknl-rincian-colon { width: 4mm; text-align: center !important; }
    .pkpknl-rincian-value { padding-left: 4px !important; white-space: pre-line; word-break: break-word; }

    .pkpknl-table-wrap { margin: 0.45rem 0 0.65rem 0; }
    .pkpknl-body-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .pkpknl-body-table th, .pkpknl-body-table td {
      border: 1px solid #000000 !important;
      padding: 5px 7px !important;
      font-size: 11pt;
      line-height: 1.35;
      color: #000000;
      vertical-align: top;
      word-break: break-word;
    }
    .pkpknl-body-table th { background-color: #f3f4f6 !important; font-weight: bold; text-align: center; vertical-align: middle; }
    .pkpknl-body-table td.pkpknl-table-section-cell { background-color: #f3f4f6 !important; text-align: center !important; }

    /* Signature & Tembusan */
    .penutup-ttd-group { display: block !important; break-inside: avoid !important; page-break-inside: avoid !important; margin-top: 1rem; }
    .pkpknl-ttd { width: 20rem; margin: 1rem 0 0 auto; text-align: left; break-inside: avoid; page-break-inside: avoid; }
    .pkpknl-ttd p { margin: 0; padding: 0; line-height: 1.25; }
    .pkpknl-ttd .pkpknl-ttd-placeholder {
      box-sizing: border-box;
      height: 105px;
      display: flex;
      align-items: flex-start;
      text-align: left;
      padding-top: 34px;
      padding-left: 1.35cm;
      margin-top: 14px;
      margin-bottom: 0;
      color: #94a3b8;
      font-size: 9pt;
    }
    .pkpknl-ttd .pkpknl-ttd-name { font-weight: bold; }
    .pkpknl-tembusan { width: 100%; margin: 0.8rem 0 0; font-size: 11pt; line-height: 1.35; }
    .pkpknl-tembusan-title { font-weight: normal; margin-bottom: 0.2rem; }
    .pkpknl-tembusan-item { display: grid; grid-template-columns: 7mm minmax(0, 1fr); line-height: 1.4; }
    .pkpknl-tembusan-item.single-item { display: block; }

    @media screen and (max-width: 820px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.92; } .pkpknl-lampiran-landscape { zoom: 0.65; } }
    @media screen and (max-width: 740px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.82; } .pkpknl-lampiran-landscape { zoom: 0.58; } }
    @media screen and (max-width: 640px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.72; } .pkpknl-lampiran-landscape { zoom: 0.51; } }
    @media screen and (max-width: 560px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.62; } .pkpknl-lampiran-landscape { zoom: 0.44; } }
    @media screen and (max-width: 480px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.53; } .pkpknl-lampiran-landscape { zoom: 0.37; } }
    @media screen and (max-width: 430px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.48; } .pkpknl-lampiran-landscape { zoom: 0.34; } }
    @media screen and (max-width: 390px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.44; } .pkpknl-lampiran-landscape { zoom: 0.31; } }
    @media screen and (max-width: 350px) { .pkpknl-page, .pkpknl-lampiran-portrait { zoom: 0.39; } .pkpknl-lampiran-landscape { zoom: 0.27; } }
    ${
      scale && scale < 1
        ? `@media screen {
            .pkpknl-page, .pkpknl-lampiran-portrait { zoom: ${scale}; }
            .pkpknl-lampiran-landscape { zoom: ${Number(Math.max(0.24, scale * (210 / 297)).toFixed(4))}; }
          }`
        : ""
    }

    @media print {
      @page { size: A4 portrait; margin: 0; }
      @page :first { margin: 0; }
      @page lampiranPortrait { size: A4 portrait; margin: 20mm 15.5mm 20mm 20mm; }
      @page lampiranLandscape { size: A4 landscape; margin: 18mm 15.5mm 18mm 20mm; }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        display: block !important;
      }
      .page-wrapper { padding: 0 !important; display: block !important; }
      .pkpknl-page {
        zoom: 1 !important;
        box-shadow: none !important;
        border: none !important;
        margin: 0 auto !important;
        min-height: auto !important;
        padding: 0 !important;
      }
      .pkpknl-lampiran-page {
        zoom: 1 !important;
        box-shadow: none !important;
        border: none !important;
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        min-height: auto !important;
        break-before: page !important;
        page-break-before: always !important;
      }
      .pkpknl-lampiran-portrait { page: lampiranPortrait; }
      .pkpknl-lampiran-landscape { page: lampiranLandscape; }
      .kop-surat, .pkpknl-kop {
        width: 210mm !important;
        margin: -7.5mm auto 4mm auto !important;
        text-align: center !important;
      }
      .pkpknl-main-table > thead { display: table-header-group !important; }
      .pkpknl-main-table > thead td { height: 10mm !important; padding: 0 !important; border: none !important; }
      .pkpknl-main-table > tfoot { display: table-footer-group !important; height: 10mm !important; }
      .pkpknl-main-table > tfoot td { height: 10mm !important; padding: 0 !important; border: none !important; }
      .pkpknl-footer-bsre { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="page-wrapper">
    <div class="surat-dinas-print-root pkpknl-page">
      <table class="pkpknl-main-table">
        <colgroup><col style="width: 100%;" /></colgroup>
        <thead><tr><td></td></tr></thead>
        <tfoot>
          <tr>
            <td>
              <div class="pkpknl-footer-bsre">
                <p>Dokumen ini telah ditandatangani secara elektronik menggunakan sertifikat elektronik</p>
                <p>yang diterbitkan oleh Balai Besar Sertifikasi Elektronik (BSrE), Badan Siber dan Sandi Negara (BSSN).</p>
              </div>
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td style="vertical-align: top;">
              <div class="kop-surat pkpknl-kop">
                <img src="${KOP_BKSDA_ALAMAT_BASE64}" alt="Kop Surat" />
              </div>
              <div class="surat-content">
                ${headerMetaHtml}
                ${
                  bodyParagrafHtml
                    ? `<div class="pkpknl-body">${bodyParagrafHtml}</div>`
                    : ""
                }
                <div class="penutup-ttd-group">
                  ${closingParagrafHtml}
                  ${renderTtdBlockHtml()}
                  ${tembusanHtml}
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    ${lampiranHtml}
  </div>
</body>
</html>`;
}

// ponytail: direct table-layout MS Word MHTML generator (no DOM parser in React Native; swap to OOXML builder if native .docx is ever required).
function renderWordParagrafHtml(item: unknown): string {
  if (item && typeof item === "object") {
    const obj = item as Record<string, any>;
    if (obj.type === "rincian" && Array.isArray(obj.items)) {
      const rows = obj.items
        .map(
          (row: any) =>
            `<tr>
              <td style="width:28mm;vertical-align:top;padding:1pt 4pt 1pt 0;">${renderFormattedHtmlText(row?.label || "")}</td>
              <td style="width:4mm;vertical-align:top;text-align:center;padding:1pt 0;">:</td>
              <td style="vertical-align:top;padding:1pt 0 1pt 4pt;">${renderFormattedHtmlText(row?.value || "").replace(/\n/g, "<br/>")}</td>
            </tr>`
        )
        .join("");
      return `<table style="width:auto;border-collapse:collapse;margin:3pt 0 6pt 28pt;"><tbody>${rows}</tbody></table>`;
    }
    if (obj.type === "table" && Array.isArray(obj.headers) && Array.isArray(obj.rows)) {
      const ths = obj.headers
        .map(
          (h: any) =>
            `<th style="border:1px solid #000000;background:#f3f4f6;padding:4pt 6pt;text-align:center;font-weight:bold;vertical-align:middle;">${renderFormattedHtmlText(
              String(h || "")
            )}</th>`
        )
        .join("");
      const trs = obj.rows
        .map((r: any) => {
          if (r && !Array.isArray(r) && r.kind === "section") {
            return `<tr><td colspan="${obj.headers.length}" style="border:1px solid #000000;background:#f3f4f6;padding:4pt 6pt;text-align:center;">${renderFormattedHtmlText(
              String(r.text || "")
            )}</td></tr>`;
          }
          const cells = Array.isArray(r) ? r : Array.isArray(r?.cells) ? r.cells : [];
          return `<tr>${obj.headers
            .map(
              (_: any, ci: number) =>
                `<td style="border:1px solid #000000;padding:4pt 6pt;vertical-align:top;">${renderFormattedHtmlText(
                  String(cells[ci] ?? "")
                )}</td>`
            )
            .join("")}</tr>`;
        })
        .join("");
      return `<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin:5pt 0 8pt 0;"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    }
    return "";
  }

  const text = typeof item === "string" ? item : "";
  const lvl = detectWebPointLevel(text);
  if (lvl > 0) {
    const parsed = splitPointMarker(text);
    if (parsed) {
      const indentByLevel: Record<number, { left: string; markerW: string; bold: boolean }> = {
        1: { left: "0pt", markerW: "18pt", bold: false },
        2: { left: "16pt", markerW: "15pt", bold: false },
        3: { left: "30pt", markerW: "15pt", bold: false },
        4: { left: "44pt", markerW: "15pt", bold: false },
        5: { left: "0pt", markerW: "22pt", bold: true },
        6: { left: "0pt", markerW: "17pt", bold: true },
      };
      const cfg = indentByLevel[lvl] || indentByLevel[1];
      const weight = cfg.bold ? "font-weight:bold;" : "";
      return `<table style="width:100%;border-collapse:collapse;margin:0 0 3pt ${cfg.left};${weight}">
        <tr>
          <td style="width:${cfg.markerW};vertical-align:top;padding:0;${weight}">${escapeHtml(parsed.marker)}</td>
          <td style="vertical-align:top;text-align:justify;padding:0;line-height:135%;${weight}">${renderFormattedHtmlText(
            parsed.content
          )}</td>
        </tr>
      </table>`;
    }
  }
  return `<p style="margin:0 0 5pt 0;text-indent:2.5em;text-align:justify;line-height:135%;">${renderFormattedHtmlText(
    text
  )}</p>`;
}

export function buildSuratDinasWordMhtml(data: SuratDinasHtmlInput): string {
  const tpl = data.templateType || "surat_dinas";
  const isInternalDoc = tpl === "nota_dinas" || tpl === "memorandum";
  const nomorText = (data.nomor || "-").trim() || "-";
  const kotaTanggal = (data.kotaTanggal || getTodayIndoDate()).trim();
  const sifat = (data.sifat || "Biasa").trim();
  const lampiran = (data.lampiran || "-").trim() || "-";
  const perihal = (data.perihal || "-").trim() || "-";
  const cleanTujuanDi = (data.tujuanDi || "Samarinda").replace(/^di\s*[-–—]?\s*/i, "") || "Samarinda";
  const ythListFormatted =
    Array.isArray(data.ythList) && data.ythList.length > 0 ? formatYthListValue(data.ythList) : "";
  const ythValue = (data.yth || ythListFormatted || "-").trim();
  const dariValue = (data.dari || "Kepala Balai KSDA Kalimantan Timur").trim();

  const rawParagraf = filterPrintableParagraf(data.paragraf);
  const bodyHtml = rawParagraf.map(renderWordParagrafHtml).join("");

  const namaTtd = (data.namaPenandatangan || "").trim();
  const nipTtd = (data.nipPenandatangan || "").trim();
  const jabatanTtd = (data.jabatanPenandatangan || "Kepala Balai,").trim();

  const renderWordTtdTable = () => `
    <table style="width:100%;border-collapse:collapse;margin-top:14pt;">
      <tr>
        <td style="width:46%;"></td>
        <td style="width:54%;vertical-align:top;text-align:left;">
          ${!isInternalDoc ? `<p style="margin:0;line-height:125%;">${escapeHtml(jabatanTtd)}</p>` : ""}
          <p style="margin:26pt 0 26pt 28pt;color:#94a3b8;font-size:9pt;">\${ttd_pengirim}</p>
          <p style="margin:0;font-weight:bold;line-height:125%;">${escapeHtml(namaTtd || "(Pejabat Penandatangan)")}</p>
          ${
            nipTtd
              ? `<p style="margin:0;line-height:125%;">${escapeHtml(formatWebNipLabel(nipTtd))} ${escapeHtml(nipTtd)}</p>`
              : ""
          }
        </td>
      </tr>
    </table>
  `;

  const tembusanItems = Array.isArray(data.tembusan)
    ? data.tembusan
        .map((t) => (typeof t === "string" ? t.trim() : String(t?.text || "").trim()))
        .filter(Boolean)
    : [];
  const tembusanWordHtml =
    tembusanItems.length > 0
      ? `<div style="margin-top:10pt;">
          <p style="margin:0 0 3pt 0;">Tembusan:</p>
          <table style="width:100%;border-collapse:collapse;">
            ${tembusanItems
              .map((text, idx) =>
                tembusanItems.length > 1
                  ? `<tr><td style="width:18pt;vertical-align:top;">${idx + 1}.</td><td style="vertical-align:top;">${renderFormattedHtmlText(
                      text
                    )}</td></tr>`
                  : `<tr><td>${renderFormattedHtmlText(text)}</td></tr>`
              )
              .join("")}
          </table>
        </div>`
      : "";

  const headerWordHtml = isInternalDoc
    ? `
      <div style="text-align:center;margin-top:10pt;margin-bottom:10pt;">
        <h2 style="margin:0;font-size:12pt;font-weight:bold;text-transform:uppercase;">${
          tpl === "nota_dinas" ? "NOTA DINAS" : "MEMORANDUM"
        }</h2>
        <p style="margin:2pt 0 0 0;text-align:center;">${
          tpl === "nota_dinas" ? "Nomor: " : "NOMOR : "
        }${escapeHtml(nomorText)}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:8pt;">
        <tr><td style="width:24mm;vertical-align:top;">Yth.</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${renderFormattedHtmlText(
          ythValue
        ).replace(/\n/g, "<br/>")}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Dari</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          dariValue
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Hal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;text-align:justify;">${renderFormattedHtmlText(
          perihal
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Lampiran</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          lampiran
        )}</td></tr>
        <tr><td style="width:24mm;vertical-align:top;">Tanggal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
          kotaTanggal
        )}</td></tr>
      </table>
    `
    : `
      <table style="width:100%;border-collapse:collapse;margin-top:10pt;">
        <tr>
          <td style="width:21mm;vertical-align:top;">Nomor</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td style="vertical-align:top;">${escapeHtml(nomorText)}</td>
          <td style="width:42mm;text-align:right;vertical-align:top;white-space:nowrap;">${escapeHtml(
            kotaTanggal
          )}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Sifat</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;">${escapeHtml(sifat)}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Lampiran</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;">${escapeHtml(lampiran)}</td>
        </tr>
        <tr>
          <td style="width:21mm;vertical-align:top;">Perihal</td>
          <td style="width:4mm;text-align:center;vertical-align:top;">:</td>
          <td colspan="2" style="vertical-align:top;text-align:justify;">${renderFormattedHtmlText(perihal)}</td>
        </tr>
      </table>
      <div style="margin:14pt 0 10pt 0;line-height:140%;">
        <p style="margin:0;">Yth. ${renderFormattedHtmlText(data.tujuanKepada || "-")}</p>
        <p style="margin:0;">Di -</p>
        <p style="margin:0 0 0 14pt;">${renderFormattedHtmlText(cleanTujuanDi)}</p>
      </div>
    `;

  const lampiranPage = data.lampiranPage;
  const lampiranItems = filterPrintableParagraf(lampiranPage?.paragraf);
  const isLampiranLandscape = lampiranPage?.orientation === "landscape";
  const lampiranSectionHtml = lampiranPage?.enabled
    ? `
      <table style="width:100%;border-collapse:collapse;margin-bottom:10pt;">
        <tr>
          <td style="width:50%;"></td>
          <td style="width:50%;vertical-align:top;text-align:left;">
            <p style="margin:0 0 2pt 0;">${renderFormattedHtmlText(
              (lampiranPage.headerTitle || "").trim() || getDefaultLampiranHeaderTitle(tpl)
            )}</p>
            <table style="width:auto;border-collapse:collapse;">
              <tr><td style="width:20mm;vertical-align:top;">Nomor</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
                nomorText
              )}</td></tr>
              <tr><td style="width:20mm;vertical-align:top;">Tanggal</td><td style="width:4mm;text-align:center;vertical-align:top;">:</td><td style="vertical-align:top;">${escapeHtml(
                kotaTanggal
              )}</td></tr>
            </table>
          </td>
        </tr>
      </table>
      ${
        lampiranPage.bodyTitle?.trim()
          ? `<p style="text-align:center;font-weight:bold;font-size:11.5pt;margin:8pt 0 10pt 0;">${renderFormattedHtmlText(
              lampiranPage.bodyTitle.trim()
            )}</p>`
          : ""
      }
      ${lampiranItems.map(renderWordParagrafHtml).join("")}
      ${lampiranPage.showSignature ? renderWordTtdTable() : ""}
    `
    : "";

  const docTitle = buildSuratDinasFilename(data, "doc").replace(/\.doc$/, "");
  const boundary = "----=_NextPart_SuratDinas_BKSDA";

  return `MIME-Version: 1.0
Content-Type: multipart/related; boundary="${boundary}"

--${boundary}
Content-Location: file:///C:/document.htm
Content-Type: text/html; charset="utf-8"

<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(docTitle)}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    @page Section1 {
      size: 210mm 297mm;
      margin: 3.8cm 1.55cm 2.0cm 2.0cm;
      mso-header-margin: 0.8cm;
      mso-title-page: yes;
      mso-first-header: url("file:///C:/header.htm") fh1;
      mso-header: url("file:///C:/header.htm") h1;
    }
    div.Section1 { page: Section1; }
    ${
      lampiranSectionHtml
        ? `
    @page Section2 {
      size: ${isLampiranLandscape ? "297mm 210mm" : "210mm 297mm"};
      ${isLampiranLandscape ? "mso-page-orientation: landscape;" : ""}
      margin: 2.0cm 1.55cm 2.0cm 2.0cm;
      mso-header-margin: 0.8cm;
      mso-header: url("file:///C:/header.htm") h1;
    }
    div.Section2 { page: Section2; }`
        : ""
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11pt;
      line-height: 135%;
      color: #000000;
      background: #ffffff;
    }
  </style>
</head>
<body>
  <div class="Section1">
    ${headerWordHtml}
    ${bodyHtml}
    ${renderWordTtdTable()}
    ${tembusanWordHtml}
  </div>
  ${
    lampiranSectionHtml
      ? `<br clear="all" style="page-break-before: always; mso-break-type: section-break;" />
  <div class="Section2">${lampiranSectionHtml}</div>`
      : ""
  }
</body>
</html>

--${boundary}
Content-Location: file:///C:/header.htm
Content-Type: text/html; charset="utf-8"

<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
  <meta charset="utf-8">
  <style>p.MsoHeader { margin: 0; text-align: center; }</style>
</head>
<body>
  <div style="mso-element:header" id="fh1">
    <p class="MsoHeader" style="margin: 0 0 0 -25.5pt; padding: 0; text-align: left;">
      <img src="${escapeHtml(KOP_BKSDA_ALAMAT_BASE64)}" width="716" style="width: 189.4mm; max-width: 189.4mm; height: auto; display: block;" />
    </p>
  </div>
  <div style="mso-element:header" id="h1"><p class="MsoHeader">&nbsp;</p></div>
</body>
</html>

--${boundary}--
`;
}

export async function exportOrShareSuratDocument(
  data: SuratDinasHtmlInput,
  format: "pdf" | "word",
  action: "download" | "share"
): Promise<{ filename: string; delivery: "saved_saf" | "shared" | "web_downloaded" | "web_printed" }> {
  const sessionVersion = getSessionVersion();
  const ext = format === "pdf" ? "pdf" : "doc";
  const filename = buildSuratDinasFilename(data, ext);
  const mimeType = format === "pdf" ? "application/pdf" : "application/msword";
  const uti = format === "pdf" ? "com.adobe.pdf" : "com.microsoft.word.doc";

  if (Platform.OS === "web") {
    if (format === "pdf") {
      const html = protectDocumentHtml(buildSuratDinasWebHtml(data, 1));
      await printDocument(html);
      return { filename, delivery: "web_printed" };
    }
    if (typeof Blob === "undefined" || typeof document === "undefined" || typeof URL === "undefined") {
      throw new Error("Lingkungan browser tidak mendukung pengunduhan Word.");
    }
    const mhtml = buildSuratDinasWordMhtml(data);
    const wordBlob = new Blob([mhtml], { type: "application/msword;charset=utf-8" });
    if (
      action === "share" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof File !== "undefined"
    ) {
      const shareObj = new File([wordBlob], filename, { type: mimeType });
      const canShare = typeof navigator.canShare !== "function" || navigator.canShare({ files: [shareObj] });
      if (canShare) {
        try {
          await navigator.share({ title: filename, files: [shareObj] });
          return { filename, delivery: "shared" };
        } catch (err: any) {
          if (err?.name === "AbortError") return { filename, delivery: "shared" };
        }
      }
    }
    const blobUrl = URL.createObjectURL(wordBlob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
    return { filename, delivery: "web_downloaded" };
  }

  let localUri = "";
  if (format === "pdf") {
    const html = protectDocumentHtml(buildSuratDinasWebHtml(data, 1));
    const printed = await Print.printToFileAsync({ html });
    localUri = printed.uri;
    assertFileSession(sessionVersion, localUri);
  } else {
    const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!baseDir) {
      throw new Error("Penyimpanan sementara perangkat tidak tersedia.");
    }
    const exportDir = `${baseDir}export/`;
    await FileSystem.makeDirectoryAsync(exportDir, { intermediates: true });
    assertFileSession(sessionVersion);
    localUri = `${exportDir}${filename}`;
    await FileSystem.writeAsStringAsync(localUri, buildSuratDinasWordMhtml(data), {
      encoding: FileSystem.EncodingType?.UTF8 ?? "utf8",
    });
    assertFileSession(sessionVersion, localUri);
  }

  if (action === "download" && Platform.OS === "android") {
    const saf = (FileSystem as any).StorageAccessFramework;
    if (saf?.requestDirectoryPermissionsAsync) {
      const perm = await saf.requestDirectoryPermissionsAsync();
      assertFileSession(sessionVersion, localUri);
      if (perm?.granted) {
        const base64Data = await FileSystem.readAsStringAsync(localUri, {
          encoding: FileSystem.EncodingType?.Base64 ?? "base64",
        });
        assertFileSession(sessionVersion, localUri);
        const safBase = filename.replace(/\.(doc|pdf)$/i, "");
        const destUri = await saf.createFileAsync(perm.directoryUri, safBase, mimeType);
        await saf.writeAsStringAsync(destUri, base64Data, {
          encoding: FileSystem.EncodingType?.Base64 ?? "base64",
        });
        return { filename, delivery: "saved_saf" };
      }
    }
  }

  await shareFile({
    sessionVersion,
    localUri,
    filename,
    mimeType,
    uti,
    dialogTitle:
      action === "download"
        ? `Simpan ${format === "pdf" ? "PDF" : "Word (.doc)"}`
        : `Bagikan ${format === "pdf" ? "PDF" : "Word (.doc)"}`,
  });
  return { filename, delivery: "shared" };
}

function SuratHtmlPreviewModal({
  visible,
  title,
  subtitle,
  documentData,
  modalTestID,
  closeBtnTestID,
  printBtnTestID,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  documentData: SuratDinasHtmlInput | null;
  modalTestID: string;
  closeBtnTestID: string;
  printBtnTestID: string;
  onClose: () => void;
}) {
  const { colors } = useBmnTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);

  const actionPrefix = modalTestID.replace(/-preview-modal$/, "");
  const effectiveWidth = containerWidth > 0 ? containerWidth : windowWidth;
  const previewScale =
    effectiveWidth > 0 && effectiveWidth < 818
      ? Number(Math.max(0.32, (effectiveWidth - 24) / 794).toFixed(4))
      : undefined;

  const previewHtml = useMemo(
    () => (documentData ? buildSuratDinasWebHtml(documentData, previewScale) : ""),
    [documentData, previewScale]
  );

  const handlePrint = async () => {
    if (!documentData) return;
    setPrintError(null);
    setBusyAction("print");
    try {
      const printHtml = buildSuratDinasWebHtml(documentData, 1);
      await printDocument(printHtml);
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal menyiapkan dokumen cetak.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async (format: "pdf" | "word", action: "download" | "share") => {
    if (!documentData) return;
    setPrintError(null);
    setBusyAction(`${action}_${format}`);
    try {
      const res = await exportOrShareSuratDocument(documentData, format, action);
      if (res.delivery === "saved_saf" || res.delivery === "web_downloaded") {
        Alert.alert(
          "Berhasil Disimpan",
          `${format === "pdf" ? "PDF" : "Word (.doc)"} (${res.filename}) berhasil disimpan.`
        );
      }
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal mengekspor dokumen.");
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View testID={modalTestID} style={styles.previewOverlay}>
        <View
          style={[
            styles.previewControlBar,
            { backgroundColor: colors.headerBg, borderBottomColor: colors.headerBorder },
          ]}
        >
          <TouchableOpacity
            testID={closeBtnTestID}
            onPress={onClose}
            style={styles.previewCloseBtn}
            accessibilityRole="button"
            accessibilityLabel="Tutup pratinjau naskah"
          >
            <Ionicons name="close" size={22} color="#ffffff" />
          </TouchableOpacity>
          <View style={styles.previewTitleWrap}>
            <Text style={styles.previewModalTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.previewModalSub} numberOfLines={1}>
              {subtitle || "Template Web Resmi A4 • Permen Kehutanan 1/2025"}
            </Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        {printError ? (
          <View
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder, margin: 12 },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{printError}</Text>
          </View>
        ) : null}

        <View
          style={styles.previewViewer}
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && w !== containerWidth) setContainerWidth(w);
          }}
        >
          <DocumentHtmlView html={previewHtml} style={styles.previewWebView} />
        </View>

        <View
          style={[
            styles.previewBottomBar,
            { backgroundColor: colors.cardBg, borderTopColor: colors.glassBorder },
          ]}
        >
          <View style={styles.previewActionRow}>
            <TouchableOpacity
              testID={printBtnTestID}
              onPress={() => void handlePrint()}
              disabled={isBusy || !documentData}
              style={[
                styles.previewPrintBtn,
                { flex: 1.25, backgroundColor: colors.accentSolid, opacity: isBusy ? 0.7 : 1 },
              ]}
              activeOpacity={0.85}
            >
              {busyAction === "print" ? (
                <ActivityIndicator size="small" color={colors.accentOnSolid} />
              ) : (
                <>
                  <Ionicons name="print-outline" size={17} color={colors.accentOnSolid} />
                  <Text style={[styles.previewPrintBtnText, { color: colors.accentOnSolid }]}>
                    Cetak (A4)
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID={`${actionPrefix}-download-pdf-btn`}
              onPress={() => void handleExport("pdf", "download")}
              disabled={isBusy || !documentData}
              style={[
                styles.previewSecondaryBtn,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.glassBorder,
                  opacity: isBusy ? 0.7 : 1,
                },
              ]}
              activeOpacity={0.85}
            >
              {busyAction === "download_pdf" ? (
                <ActivityIndicator size="small" color={colors.textDark} />
              ) : (
                <>
                  <Ionicons name="download-outline" size={16} color={colors.textDark} />
                  <Text style={[styles.previewSecondaryBtnText, { color: colors.textDark }]}>
                    PDF
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID={`${actionPrefix}-download-word-btn`}
              onPress={() => void handleExport("word", "download")}
              disabled={isBusy || !documentData}
              style={[
                styles.previewSecondaryBtn,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: colors.glassBorder,
                  opacity: isBusy ? 0.7 : 1,
                },
              ]}
              activeOpacity={0.85}
            >
              {busyAction === "download_word" ? (
                <ActivityIndicator size="small" color={colors.textDark} />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={16} color={colors.textDark} />
                  <Text style={[styles.previewSecondaryBtnText, { color: colors.textDark }]}>
                    Word
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.previewActionRow}>
            <TouchableOpacity
              testID={`${actionPrefix}-share-pdf-btn`}
              onPress={() => void handleExport("pdf", "share")}
              disabled={isBusy || !documentData}
              style={[
                styles.previewSecondaryBtn,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accentSoftBorder,
                  opacity: isBusy ? 0.7 : 1,
                },
              ]}
              activeOpacity={0.85}
            >
              {busyAction === "share_pdf" ? (
                <ActivityIndicator size="small" color={colors.accentFg} />
              ) : (
                <>
                  <Ionicons name="share-social-outline" size={16} color={colors.accentFg} />
                  <Text style={[styles.previewSecondaryBtnText, { color: colors.accentFg }]}>
                    Bagikan PDF
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID={`${actionPrefix}-share-word-btn`}
              onPress={() => void handleExport("word", "share")}
              disabled={isBusy || !documentData}
              style={[
                styles.previewSecondaryBtn,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accentSoftBorder,
                  opacity: isBusy ? 0.7 : 1,
                },
              ]}
              activeOpacity={0.85}
            >
              {busyAction === "share_word" ? (
                <ActivityIndicator size="small" color={colors.accentFg} />
              ) : (
                <>
                  <Ionicons name="share-outline" size={16} color={colors.accentFg} />
                  <Text style={[styles.previewSecondaryBtnText, { color: colors.accentFg }]}>
                    Bagikan Word (.doc)
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// =============================================================================
// 1. SuratDashboardScreen (Tab Beranda)
// =============================================================================

export function SuratDashboardScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const { isAdmin, isModuleAdmin } = usePermissions();
  const canManageMasuk = isModuleAdmin ? isModuleAdmin("surat") : isAdmin();

  const [masukTotal, setMasukTotal] = useState<number | null>(null);
  const [recentMasuk, setRecentMasuk] = useState<SuratMasukRecord[]>([]);
  const [keluarRows, setKeluarRows] = useState<SuratKeluarRecord[]>([]);
  const [keluarTotal, setKeluarTotal] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = useCallback(
    async (isRefresh = false) => {
      const version = getSessionVersion();
      const isStale = () => version !== getSessionVersion();

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [masukRes, keluarRes] = await Promise.all([
          canManageMasuk
            ? apiClient.get<any>("/surat-masuk", { params: { per_page: 5 } })
            : Promise.resolve(null),
          apiClient.get<any>("/surat/surat-keluar", { params: { per_page: 50 } }),
        ]);
        if (isStale()) return;

        if (masukRes) {
          const parsedMasuk = extractList<SuratMasukRecord>(masukRes);
          setRecentMasuk(parsedMasuk.rows.slice(0, 3));
          setMasukTotal(parsedMasuk.total);
        } else {
          setRecentMasuk([]);
          setMasukTotal(null);
        }

        const parsedKeluar = extractList<SuratKeluarRecord>(keluarRes);
        setKeluarRows(parsedKeluar.rows);
        setKeluarTotal(parsedKeluar.total);
      } catch (err) {
        if (isStale()) return;
        setError(normalizeError(err).message || "Gagal memuat ringkasan persuratan.");
      } finally {
        if (!isStale()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canManageMasuk]
  );

  useFocusEffect(
    useCallback(() => {
      void fetchSummary();
    }, [fetchSummary])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSummary(true);
    }, [fetchSummary])
  );

  const terdaftarCount = useMemo(
    () => keluarRows.filter((item) => normalizeStatus(item.status) === "terdaftar").length,
    [keluarRows]
  );
  const draftCount = useMemo(
    () => keluarRows.filter((item) => normalizeStatus(item.status) === "draft").length,
    [keluarRows]
  );

  const floatingTitleCard = (
    <View
      testID="surat-dashboard-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Persuratan
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          Ringkasan agenda surat &amp; tata naskah dinas
        </Text>
      </View>
      <TouchableOpacity
        testID="surat-dashboard-refresh-btn"
        onPress={() => void fetchSummary(true)}
        style={[
          styles.iconSquareBtn,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Muat ulang ringkasan persuratan"
        activeOpacity={0.8}
      >
        <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
      </TouchableOpacity>
    </View>
  );

  const shortcutItems = [
    {
      key: "naskah",
      testID: "surat-dash-shortcut-naskah",
      title: "Buat Naskah Dinas (3 Favorit)",
      subtitle: "Surat Dinas, Nota Dinas & Memorandum Permen 1/2025",
      icon: "sparkles-outline" as const,
      onPress: () => nav?.navigate?.("SuratNaskahForm"),
    },
    {
      key: "keluar",
      testID: "surat-dash-shortcut-keluar",
      title: "Input Surat Keluar",
      subtitle: "Registrasi manual penomoran surat keluar",
      icon: "paper-plane-outline" as const,
      onPress: () => nav?.navigate?.("SuratKeluarForm"),
    },
    ...(canManageMasuk
      ? [
          {
            key: "masuk",
            testID: "surat-dash-shortcut-masuk",
            title: "Input Surat Masuk & Disposisi",
            subtitle: "Catat agenda masuk & teruskan disposisi unit",
            icon: "mail-unread-outline" as const,
            onPress: () => nav?.navigate?.("SuratMasukForm"),
          },
        ]
      : []),
    {
      key: "laporan",
      testID: "surat-dash-shortcut-laporan",
      title: "Rekapitulasi & Laporan",
      subtitle: "Statistik buku agenda & kategori surat",
      icon: "stats-chart-outline" as const,
      onPress: () => nav?.navigate?.("SuratLaporan"),
    },
  ];

  return (
    <BmnShell subtitle="Persuratan • BKSDA Kaltim" floatingHeader={floatingTitleCard}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchSummary(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        {error ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{error}</Text>
          </GlassCard>
        ) : null}

        {loading && keluarRows.length === 0 && masukTotal === null ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Memuat ringkasan persuratan...
            </Text>
          </View>
        ) : (
          <>
            {/* 2x2 Bento Stat Grid */}
            <View style={styles.bentoGrid}>
              <TouchableOpacity
                testID="surat-stat-masuk"
                style={styles.bentoCell}
                onPress={() => nav?.navigate?.("Masuk")}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.bentoCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.bentoHead}>
                    <View
                      style={[
                        styles.bentoIcon,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Ionicons name="mail-unread-outline" size={17} color={colors.accentFg} />
                    </View>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>SURAT MASUK</Text>
                  </View>
                  <Text
                    style={[
                      canManageMasuk ? styles.bentoValue : styles.bentoValueCompact,
                      { color: colors.textDark },
                    ]}
                  >
                    {canManageMasuk ? (masukTotal ?? 0) : "Khusus Admin"}
                  </Text>
                  <Text style={[styles.bentoSub, { color: colors.textMuted }]}>
                    {canManageMasuk ? "Agenda & Disposisi" : "Lihat tab Masuk"}
                  </Text>
                </GlassCard>
              </TouchableOpacity>

              <TouchableOpacity
                testID="surat-stat-keluar"
                style={styles.bentoCell}
                onPress={() => nav?.navigate?.("Keluar")}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.bentoCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.bentoHead}>
                    <View
                      style={[
                        styles.bentoIcon,
                        { backgroundColor: colors.infoBg, borderColor: colors.infoBorder },
                      ]}
                    >
                      <Ionicons name="paper-plane-outline" size={17} color={colors.infoFg} />
                    </View>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>SURAT KELUAR</Text>
                  </View>
                  <Text style={[styles.bentoValue, { color: colors.textDark }]}>{keluarTotal}</Text>
                  <Text style={[styles.bentoSub, { color: colors.textMuted }]}>Total agenda keluar</Text>
                </GlassCard>
              </TouchableOpacity>

              <TouchableOpacity
                testID="surat-stat-terdaftar"
                style={styles.bentoCell}
                onPress={() => nav?.navigate?.("Keluar")}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.bentoCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.bentoHead}>
                    <View
                      style={[
                        styles.bentoIcon,
                        { backgroundColor: colors.successBg, borderColor: colors.successBorder },
                      ]}
                    >
                      <Ionicons name="checkmark-done-outline" size={17} color={colors.successFg} />
                    </View>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>TERDAFTAR</Text>
                  </View>
                  <Text style={[styles.bentoValue, { color: colors.textDark }]}>{terdaftarCount}</Text>
                  <Text style={[styles.bentoSub, { color: colors.successFg }]}>Naskah resmi keluar</Text>
                </GlassCard>
              </TouchableOpacity>

              <TouchableOpacity
                testID="surat-stat-draft"
                style={styles.bentoCell}
                onPress={() => nav?.navigate?.("Keluar")}
                activeOpacity={0.85}
              >
                <GlassCard
                  style={[
                    styles.bentoCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.bentoHead}>
                    <View
                      style={[
                        styles.bentoIcon,
                        { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
                      ]}
                    >
                      <Ionicons name="document-outline" size={17} color={colors.warningFg} />
                    </View>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>DRAFT NASKAH</Text>
                  </View>
                  <Text style={[styles.bentoValue, { color: colors.textDark }]}>{draftCount}</Text>
                  <Text style={[styles.bentoSub, { color: colors.warningFg }]}>Menunggu finalisasi</Text>
                </GlassCard>
              </TouchableOpacity>
            </View>

            {/* Quick Shortcuts */}
            <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Aksi Cepat</Text>
            <View style={styles.shortcutList}>
              {shortcutItems.map((item) => (
                <TouchableOpacity
                  key={item.key}
                  testID={item.testID}
                  onPress={item.onPress}
                  activeOpacity={0.85}
                >
                  <GlassCard
                    style={[
                      styles.shortcutCard,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                      shadowXs,
                    ]}
                  >
                    <View
                      style={[
                        styles.shortcutIcon,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Ionicons name={item.icon} size={20} color={colors.accentFg} />
                    </View>
                    <View style={styles.shortcutBody}>
                      <Text style={[styles.shortcutTitle, { color: colors.textDark }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={[styles.shortcutSub, { color: colors.textMuted }]} numberOfLines={2}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </GlassCard>
                </TouchableOpacity>
              ))}
            </View>

            {/* Recent Surat Keluar */}
            <View style={styles.recentHeader}>
              <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Surat Keluar Terbaru</Text>
              <TouchableOpacity onPress={() => nav?.navigate?.("Keluar")}>
                <Text style={[styles.seeAllText, { color: colors.accentFg }]}>Lihat Semua</Text>
              </TouchableOpacity>
            </View>

            {keluarRows.length === 0 ? (
              <GlassCard
                style={[styles.emptyMini, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
              >
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                  Belum ada data surat keluar.
                </Text>
              </GlassCard>
            ) : (
              <View style={styles.recentList}>
                {keluarRows.slice(0, 3).map((item) => (
                  <TouchableOpacity
                    key={`dash-keluar-${item.id}`}
                    onPress={() => nav?.navigate?.("Keluar")}
                    activeOpacity={0.85}
                  >
                    <GlassCard
                      style={[
                        styles.recentCard,
                        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                        shadowXs,
                      ]}
                    >
                      <View style={styles.recentTop}>
                        <Text style={[styles.recentNo, { color: colors.accentFg }]} numberOfLines={1}>
                          {item.no_surat}
                        </Text>
                        <Text style={[styles.recentDate, { color: colors.textMuted }]}>
                          {item.tanggal_surat || "-"}
                        </Text>
                      </View>
                      <Text style={[styles.recentPerihal, { color: colors.textDark }]} numberOfLines={2}>
                        {item.perihal || "-"}
                      </Text>
                      <Text style={[styles.recentMeta, { color: colors.textMuted }]} numberOfLines={1}>
                        Kepada: {item.tujuan_surat || "-"} • {getTemplateLabel(item.template_type)}
                      </Text>
                    </GlassCard>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Recent Surat Masuk (Admin only) */}
            {canManageMasuk ? (
              <>
                <View style={styles.recentHeader}>
                  <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Surat Masuk Terbaru</Text>
                  <TouchableOpacity onPress={() => nav?.navigate?.("Masuk")}>
                    <Text style={[styles.seeAllText, { color: colors.accentFg }]}>Lihat Semua</Text>
                  </TouchableOpacity>
                </View>

                {recentMasuk.length === 0 ? (
                  <GlassCard
                    style={[styles.emptyMini, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                      Belum ada data surat masuk.
                    </Text>
                  </GlassCard>
                ) : (
                  <View style={styles.recentList}>
                    {recentMasuk.map((item) => (
                      <TouchableOpacity
                        key={`dash-masuk-${item.id}`}
                        onPress={() => nav?.navigate?.("Masuk")}
                        activeOpacity={0.85}
                      >
                        <GlassCard
                          style={[
                            styles.recentCard,
                            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                            shadowXs,
                          ]}
                        >
                          <View style={styles.recentTop}>
                            <Text style={[styles.recentNo, { color: colors.accentFg }]} numberOfLines={1}>
                              Agenda #{item.no_agenda || item.id} • {item.no_surat}
                            </Text>
                            <Text style={[styles.recentDate, { color: colors.textMuted }]}>
                              {item.tanggal_agenda || "-"}
                            </Text>
                          </View>
                          <Text style={[styles.recentPerihal, { color: colors.textDark }]} numberOfLines={2}>
                            {item.isi_ringkas || "-"}
                          </Text>
                          <Text style={[styles.recentMeta, { color: colors.textMuted }]} numberOfLines={1}>
                            Dari: {item.asal_surat || "-"}
                          </Text>
                        </GlassCard>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </BmnShell>
  );
}

// =============================================================================
// 2. SuratKeluarScreen (Tab Keluar)
// =============================================================================

export function SuratKeluarScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;

  const [records, setRecords] = useState<SuratKeluarRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SuratKeluarStatusFilter>("all");
  const [previewItem, setPreviewItem] = useState<SuratKeluarRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState<SuratKeluarRecord | null>(null);

  const fetchSuratKeluar = useCallback(async (isRefresh = false) => {
    const version = getSessionVersion();
    const isStale = () => version !== getSessionVersion();

    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await apiClient.get<any>("/surat/surat-keluar", {
        params: { per_page: 50 },
      });
      if (isStale()) return;
      const { rows } = extractList<SuratKeluarRecord>(res);
      setRecords(rows);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat agenda surat keluar.");
    } finally {
      if (!isStale()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchSuratKeluar();
    }, [fetchSuratKeluar])
  );

  useForegroundRefresh(
    useCallback(() => {
      void fetchSuratKeluar(true);
    }, [fetchSuratKeluar])
  );

  const counts = useMemo(
    () => ({
      all: records.length,
      terdaftar: records.filter((item) => normalizeStatus(item.status) === "terdaftar").length,
      draft: records.filter((item) => normalizeStatus(item.status) === "draft").length,
    }),
    [records]
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((item) => {
      const st = normalizeStatus(item.status);
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        item.no_surat,
        item.tujuan_surat,
        item.perihal,
        item.kode_klasifikasi,
        getTemplateLabel(item.template_type),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [records, searchQuery, statusFilter]);

  const handleEdit = (item: SuratKeluarRecord) => {
    const payloadType = item.document_payload?.templateType as string | undefined;
    if (isFavoriteTemplateId(item.template_type) || isFavoriteTemplateId(payloadType)) {
      nav?.navigate?.("SuratNaskahForm", { item });
    } else {
      nav?.navigate?.("SuratKeluarForm", { item });
    }
  };

  const confirmDelete = async () => {
    if (!deletingItem) return;
    const target = deletingItem;
    setDeletingItem(null);
    try {
      await apiClient.delete(`/surat/surat-keluar/${encodeURIComponent(String(target.id))}`);
      await fetchSuratKeluar(true);
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menghapus surat keluar.";
      setError(msg);
      Alert.alert("Gagal Menghapus", msg);
    }
  };

  const floatingTitleCard = (
    <View
      testID="surat-keluar-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Agenda Surat Keluar
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          {filteredList.length} surat keluar tercatat
        </Text>
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity
          testID="surat-keluar-naskah-btn"
          onPress={() => nav?.navigate?.("SuratNaskahForm")}
          style={[styles.createBtn, { backgroundColor: colors.accentSolid }]}
          accessibilityRole="button"
          accessibilityLabel="Buat Naskah Dinas"
          activeOpacity={0.85}
        >
          <Ionicons name="sparkles-outline" size={14} color={colors.accentOnSolid} />
          <Text style={[styles.createBtnText, { color: colors.accentOnSolid }]}>+ Naskah</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="surat-keluar-manual-btn"
          onPress={() => nav?.navigate?.("SuratKeluarForm")}
          style={[
            styles.secondaryCompactBtn,
            { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Input Surat Keluar Manual"
          activeOpacity={0.85}
        >
          <Text style={[styles.createBtnText, { color: colors.accentFg }]}>+ Manual</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="surat-keluar-refresh-btn"
          onPress={() => void fetchSuratKeluar(true)}
          style={[
            styles.iconSquareBtn,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Muat ulang agenda surat keluar"
          activeOpacity={0.8}
        >
          <Ionicons name="refresh-outline" size={18} color={colors.accentFg} />
        </TouchableOpacity>
      </View>
    </View>
  );

  const filterTabs: { key: SuratKeluarStatusFilter; label: string; count: number }[] = [
    { key: "all", label: "Semua", count: counts.all },
    { key: "terdaftar", label: "Terdaftar", count: counts.terdaftar },
    { key: "draft", label: "Draft", count: counts.draft },
  ];

  return (
    <BmnShell subtitle="Persuratan • BKSDA Kaltim" floatingHeader={floatingTitleCard}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchSuratKeluar(true)}
            tintColor={colors.accentFg}
            colors={[colors.accentSolid]}
          />
        }
      >
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            testID="surat-keluar-search-input"
            style={[styles.searchInput, { color: colors.textDark }]}
            placeholder="Cari No. Surat, Tujuan, atau Perihal..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery("")} hitSlop={6}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={[styles.segmentBar, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}>
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                testID={`surat-keluar-tab-${tab.key}`}
                onPress={() => setStatusFilter(tab.key)}
                style={[
                  styles.segmentItem,
                  active && { backgroundColor: colors.cardBg },
                  active && shadowXs,
                ]}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: active ? colors.accentFg : colors.textMuted },
                  ]}
                >
                  {tab.label} ({tab.count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {error ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{error}</Text>
          </GlassCard>
        ) : null}

        {loading && records.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              Memuat agenda surat keluar...
            </Text>
          </View>
        ) : filteredList.length === 0 ? (
          <GlassCard
            testID="surat-keluar-empty"
            style={[styles.emptyCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
          >
            <Ionicons name="paper-plane-outline" size={32} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.textDark }]}>Belum Ada Surat Keluar</Text>
            <Text style={[styles.emptySub, { color: colors.textMuted }]}>
              Gunakan tombol [+ Naskah] atau [+ Manual] untuk membuat surat keluar baru.
            </Text>
          </GlassCard>
        ) : (
          <View style={styles.cardList}>
            {filteredList.map((item) => {
              const status = normalizeStatus(item.status);
              const isDraft = status === "draft";
              return (
                <GlassCard
                  key={String(item.id)}
                  testID={`surat-keluar-card-${item.id}`}
                  style={[
                    styles.itemCard,
                    { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    shadowXs,
                  ]}
                >
                  <View style={styles.cardTopRow}>
                    <View
                      style={[
                        styles.pillBadge,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Text style={[styles.pillBadgeText, { color: colors.accentFg }]}>
                        {getTemplateLabel(item.template_type)}
                      </Text>
                    </View>
                    <View style={styles.badgePair}>
                      <View
                        style={[
                          styles.pillBadge,
                          {
                            backgroundColor: isDraft ? colors.warningBg : colors.successBg,
                            borderColor: isDraft ? colors.warningBorder : colors.successBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillBadgeText,
                            { color: isDraft ? colors.warningFg : colors.successFg },
                          ]}
                        >
                          {isDraft ? "DRAFT" : "TERDAFTAR"}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <Text style={[styles.noSuratText, { color: colors.textDark }]} numberOfLines={1}>
                    {item.no_surat}
                  </Text>
                  <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
                    Tujuan: <Text style={{ color: colors.textSecondary, fontWeight: "700" }}>{item.tujuan_surat || "-"}</Text>
                    {item.tanggal_surat ? ` • ${item.tanggal_surat}` : ""}
                  </Text>
                  <Text style={[styles.perihalText, { color: colors.textSecondary }]} numberOfLines={3}>
                    {item.perihal || "-"}
                  </Text>

                  <View style={[styles.actionRow, { borderTopColor: colors.glassBorder }]}>
                    <TouchableOpacity
                      testID={`surat-keluar-preview-${item.id}`}
                      onPress={() => setPreviewItem(item)}
                      style={[
                        styles.primaryActionBtn,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Pratinjau Surat Keluar"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="eye-outline" size={15} color={colors.accentFg} />
                      <Text style={[styles.primaryActionText, { color: colors.accentFg }]}>Pratinjau</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      testID={`surat-keluar-edit-${item.id}`}
                      onPress={() => handleEdit(item)}
                      style={[
                        styles.secondaryActionBtn,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Edit Surat Keluar"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
                      <Text style={[styles.secondaryActionText, { color: colors.textSecondary }]}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      testID={`surat-keluar-delete-${item.id}`}
                      onPress={() => setDeletingItem(item)}
                      style={[
                        styles.dangerActionBtn,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Hapus Surat Keluar"
                      activeOpacity={0.8}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                    </TouchableOpacity>
                  </View>
                </GlassCard>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Preview & Print Web A4 Modal */}
      <SuratHtmlPreviewModal
        visible={Boolean(previewItem)}
        title={`Pratinjau ${getTemplateLabel(previewItem?.template_type)}`}
        subtitle={previewItem?.no_surat || "Dokumen A4 BKSDA Kaltim"}
        documentData={previewItem ? recordToSuratDinasHtmlInput(previewItem) : null}
        modalTestID="surat-keluar-preview-modal"
        closeBtnTestID="surat-keluar-preview-close-btn"
        printBtnTestID="surat-keluar-print-btn"
        onClose={() => setPreviewItem(null)}
      />

      <ConfirmModal
        visible={Boolean(deletingItem)}
        title="Hapus Surat Keluar?"
        message={`Surat "${deletingItem?.no_surat || ""}" akan dihapus dari agenda surat keluar.`}
        confirmText="Ya, Hapus"
        cancelText="Batal"
        iconName="trash-outline"
        variant="danger"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeletingItem(null)}
      />
    </BmnShell>
  );
}

// =============================================================================
// 3. SuratKeluarFormScreen (Manual Create/Edit)
// =============================================================================

export function SuratKeluarFormScreen({
  navigation,
  route,
}: {
  navigation?: any;
  route?: { params?: { item?: SuratKeluarRecord } };
}) {
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const editingItem = route?.params?.item;

  return (
    <SuratKeluarFormBody
      key={editingItem ? `edit-${editingItem.id}` : "new"}
      nav={nav}
      editingItem={editingItem}
    />
  );
}

function SuratKeluarFormBody({
  nav,
  editingItem,
}: {
  nav: any;
  editingItem?: SuratKeluarRecord;
}) {
  const { colors, r, shadowXs } = useBmnTheme();

  const [noSurat, setNoSurat] = useState(editingItem?.no_surat || "");
  const [kodeKlasifikasi, setKodeKlasifikasi] = useState(
    editingItem?.kode_klasifikasi || "KAP.06.01"
  );
  const [tanggalSurat, setTanggalSurat] = useState(editingItem?.tanggal_surat || todayIsoDate());
  const [tujuanSurat, setTujuanSurat] = useState(editingItem?.tujuan_surat || "");
  const [perihal, setPerihal] = useState(editingItem?.perihal || "");
  const [sifat, setSifat] = useState(editingItem?.sifat || "Biasa");
  const [lampiran, setLampiran] = useState(editingItem?.lampiran || "1 Berkas");
  const [status, setStatus] = useState<"terdaftar" | "draft">(
    editingItem ? normalizeStatus(editingItem.status) : "terdaftar"
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!noSurat.trim() || !tanggalSurat.trim() || !tujuanSurat.trim() || !perihal.trim()) {
      setFormError("Mohon lengkapi No. Surat, Tgl. Surat, Tujuan Surat, dan Perihal.");
      return;
    }

    setFormError(null);
    setSaving(true);
    const payload = {
      no_surat: noSurat.trim(),
      kode_klasifikasi: kodeKlasifikasi.trim() || "KAP.06.01",
      tanggal_surat: tanggalSurat.trim(),
      tujuan_surat: tujuanSurat.trim(),
      perihal: perihal.trim(),
      sifat,
      lampiran: lampiran.trim() || "-",
      status,
    };

    try {
      if (editingItem?.id) {
        await apiClient.put(`/surat/surat-keluar/${encodeURIComponent(String(editingItem.id))}`, payload);
      } else {
        await apiClient.post("/surat/surat-keluar", payload);
      }
      nav?.navigate?.("Keluar");
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menyimpan surat keluar.";
      setFormError(msg);
      Alert.alert("Gagal Menyimpan", msg);
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  return (
    <BmnShell
      title={editingItem ? "Edit Surat Keluar" : "Input Surat Keluar"}
      subtitle="Persuratan • Registrasi Manual"
      onBackPress={() => nav?.navigate?.("Keluar")}
      backAccessibilityLabel="Kembali ke Agenda Surat Keluar"
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {formError ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{formError}</Text>
          </GlassCard>
        ) : null}

        <GlassCard
          style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Surat *</Text>
            <TextInput
              testID="surat-keluar-input-nosurat"
              style={inputStyle}
              value={noSurat}
              onChangeText={setNoSurat}
              placeholder="Contoh: S.120/K.18/TU/KAP.06.01/B/11/2026"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Kode Klasifikasi</Text>
              <TextInput
                style={inputStyle}
                value={kodeKlasifikasi}
                onChangeText={setKodeKlasifikasi}
                placeholder="KAP.06.01"
                placeholderTextColor={colors.textMuted}
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Surat *</Text>
              <TextInput
                testID="surat-keluar-input-tanggal"
                style={inputStyle}
                value={tanggalSurat}
                onChangeText={setTanggalSurat}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Tujuan / Penerima Surat *</Text>
            <TextInput
              testID="surat-keluar-input-tujuan"
              style={inputStyle}
              value={tujuanSurat}
              onChangeText={setTujuanSurat}
              placeholder="Instansi atau pejabat tujuan"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Perihal *</Text>
            <TextInput
              testID="surat-keluar-input-perihal"
              style={[...inputStyle, styles.textArea]}
              value={perihal}
              onChangeText={setPerihal}
              placeholder="Ringkasan perihal surat keluar..."
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Lampiran</Text>
            <TextInput
              style={inputStyle}
              value={lampiran}
              onChangeText={setLampiran}
              placeholder="1 Berkas"
              placeholderTextColor={colors.textMuted}
            />
          </View>

          <Text style={[styles.label, { color: colors.textSecondary }]}>Sifat Surat</Text>
          <View style={styles.chipWrap}>
            {SIFAT_OPTIONS.map((opt) => {
              const active = sifat === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => setSifat(opt)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 4 }]}>Status Agenda</Text>
          <View style={styles.chipWrap}>
            {(["terdaftar", "draft"] as const).map((st) => {
              const active = status === st;
              return (
                <TouchableOpacity
                  key={st}
                  onPress={() => setStatus(st)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                      borderColor: active ? colors.accentSolid : colors.glassBorder,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                    {st === "terdaftar" ? "Terdaftar Resmi" : "Draft"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </GlassCard>

        <TouchableOpacity
          testID="surat-keluar-save-btn"
          onPress={() => void handleSave()}
          disabled={saving}
          style={[styles.primaryFullBtn, { backgroundColor: colors.accentSolid, opacity: saving ? 0.65 : 1 }, shadowXs]}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.accentOnSolid} />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.accentOnSolid} />
              <Text style={[styles.primaryFullBtnText, { color: colors.accentOnSolid }]}>
                {editingItem ? "Simpan Perubahan" : "Simpan Surat Keluar"}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </BmnShell>
  );
}

// =============================================================================
// 4. SuratNaskahDinasScreen (3 Favorite Templates Permen 1/2025)
// =============================================================================

function cleanParagrafList(list: ParagrafItem[]): ParagrafItem[] {
  return list
    .map((item) => (typeof item === "string" ? item.trim() : item))
    .filter((item) => (typeof item === "string" ? item.length > 0 : Boolean(item)));
}

function buildInitialNaskahState(
  editingItem?: SuratKeluarRecord,
  fallbackTpl: FavoriteTemplateId = "surat_dinas"
) {
  if (editingItem) {
    const payload = editingItem.document_payload || {};
    const resolvedTpl: FavoriteTemplateId = isFavoriteTemplateId(payload.templateType)
      ? payload.templateType
      : isFavoriteTemplateId(editingItem.template_type)
      ? editingItem.template_type
      : fallbackTpl;
    const meta = FAVORITE_TEMPLATES.find((t) => t.id === resolvedTpl) || FAVORITE_TEMPLATES[0];
    const rawParagraf = Array.isArray(payload.paragraf)
      ? (payload.paragraf as ParagrafItem[]).filter(
          (p) => (typeof p === "string" && p.length > 0) || (p && typeof p === "object")
        )
      : [];
    const tembusanList = Array.isArray(payload.tembusan)
      ? payload.tembusan.map((t: any) => String(typeof t === "string" ? t : t?.text || "")).filter(Boolean)
      : [];
    const ythList = parseYthToList(
      payload.yth ? String(payload.yth) : editingItem.tujuan_surat,
      payload.ythList
    );
    const rawLampiran =
      payload.lampiranPage && typeof payload.lampiranPage === "object"
        ? {
            enabled: Boolean(payload.lampiranPage.enabled),
            orientation:
              payload.lampiranPage.orientation === "landscape"
                ? ("landscape" as const)
                : ("portrait" as const),
            headerTitle: String(
              payload.lampiranPage.headerTitle || getDefaultLampiranHeaderTitle(resolvedTpl)
            ),
            bodyTitle: String(payload.lampiranPage.bodyTitle || ""),
            paragraf:
              Array.isArray(payload.lampiranPage.paragraf) && payload.lampiranPage.paragraf.length > 0
                ? (payload.lampiranPage.paragraf as ParagrafItem[])
                : [""],
            showSignature: Boolean(payload.lampiranPage.showSignature),
          }
        : null;

    return {
      activeTemplate: resolvedTpl,
      nomor: String(payload.nomor || editingItem.no_surat || buildDefaultNomor(meta)),
      kotaTanggal: String(
        payload.kotaTanggal ||
          (editingItem.tanggal_surat ? formatIsoDateToIndo(editingItem.tanggal_surat) : getTodayIndoDate())
      ),
      sifat: String(payload.sifat || editingItem.sifat || "Biasa"),
      lampiran: String(payload.lampiran || editingItem.lampiran || "-"),
      perihal: String(payload.perihal || editingItem.perihal || ""),
      tujuanKepada: String(payload.tujuanKepada || editingItem.tujuan_surat || ""),
      tujuanDi: String(payload.tujuanDi || "Samarinda"),
      ythList,
      dari: String(payload.dari || meta.defaultDari),
      paragraf: rawParagraf.length > 0 ? rawParagraf : ([...meta.defaultParagraf] as ParagrafItem[]),
      jabatanPenandatangan: String(payload.jabatanPenandatangan || "Kepala Balai,"),
      namaPenandatangan: String(payload.namaPenandatangan || ""),
      nipPenandatangan: String(payload.nipPenandatangan || ""),
      tembusanList,
      lampiranPage: rawLampiran,
    };
  }

  const meta = FAVORITE_TEMPLATES.find((t) => t.id === fallbackTpl) || FAVORITE_TEMPLATES[0];
  return {
    activeTemplate: fallbackTpl,
    nomor: buildDefaultNomor(meta),
    kotaTanggal: getTodayIndoDate(),
    sifat: "Biasa",
    lampiran: "-",
    perihal: meta.defaultPerihal,
    tujuanKepada: "",
    tujuanDi: "Samarinda",
    ythList: [""],
    dari: meta.defaultDari,
    paragraf: [...meta.defaultParagraf] as ParagrafItem[],
    jabatanPenandatangan: "Kepala Balai,",
    namaPenandatangan: "",
    nipPenandatangan: "",
    tembusanList: [] as string[],
    lampiranPage: null as LampiranPageData | null,
  };
}

function ParagrafListEditor({
  items,
  onChange,
  testIdPrefix,
  emptyPlaceholder,
}: {
  items: ParagrafItem[];
  onChange: (next: ParagrafItem[]) => void;
  testIdPrefix: string;
  emptyPlaceholder?: string;
}) {
  const { colors } = useBmnTheme();
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [expandedMap, setExpandedMap] = useState<Record<number, boolean>>({});

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    onChange(reindexParagraphMarkers(next));
  };

  const removeItem = (idx: number) => {
    if (items.length <= 1) {
      onChange([""]);
      return;
    }
    onChange(reindexParagraphMarkers(items.filter((_, i) => i !== idx)));
  };

  const insertLevel = (level: 1 | 2 | 3 | 4 | 5 | 6, preferParen = false) => {
    const marker = getNextMarkerForSection(items, items.length, level, preferParen);
    onChange([...items, `${marker} `]);
  };

  const insertRincian = () => {
    const block: ParagrafRincianBlock = {
      id: `rincian-${Date.now()}`,
      type: "rincian",
      items: [
        { id: "r1", label: "Hari/Tanggal", value: "" },
        { id: "r2", label: "Waktu", value: "" },
        { id: "r3", label: "Tempat", value: "" },
      ],
    };
    onChange([...items, block]);
  };

  const insertTable = () => {
    const block: ParagrafTableBlock = {
      id: `table-${Date.now()}`,
      type: "table",
      headers: ["No", "Uraian", "Keterangan"],
      rows: [["1", "", ""]],
    };
    onChange([...items, block]);
  };

  const applySmartPaste = () => {
    const parsed = parseRawDocumentText(pasteText);
    if (parsed.length === 0) return;
    const hasOnlyBlank = items.length === 1 && typeof items[0] === "string" && !items[0].trim();
    onChange(reindexParagraphMarkers(hasOnlyBlank ? parsed : [...items, ...parsed]));
    setPasteText("");
    setPasteOpen(false);
  };

  const levelChoices: { key: PointSwitchStyle; label: string }[] = [
    { key: "plain", label: "Teks" },
    { key: "roman_upper", label: "I." },
    { key: "alpha_upper", label: "A." },
    { key: "num", label: "1." },
    { key: "alpha", label: "a." },
    { key: "roman_lower", label: "i." },
    { key: "num_paren", label: "1)" },
  ];

  const detectActiveStyle = (txt: string): PointSwitchStyle => {
    const lvl = detectWebPointLevel(txt);
    if (lvl === 5) return "roman_upper";
    if (lvl === 6) return "alpha_upper";
    if (lvl === 1) return "num";
    if (lvl === 2) return "alpha";
    if (lvl === 3) {
      const sp = splitPointMarker(txt);
      return sp?.marker.endsWith(")") ? "num_paren" : "roman_lower";
    }
    return "plain";
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.recentHeader}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Batang Tubuh (Paragraf, Poin &amp; Tabel)</Text>
        <TouchableOpacity
          testID={`${testIdPrefix}-smart-paste-toggle`}
          onPress={() => setPasteOpen((prev) => !prev)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Ionicons name="clipboard-outline" size={13} color={colors.accentFg} />
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tempel Teks Utuh</Text>
        </TouchableOpacity>
      </View>

      {pasteOpen ? (
        <View
          style={[
            styles.subEditorCard,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.accentSoftBorder },
          ]}
        >
          <Text style={[styles.helperSmallText, { color: colors.textSecondary }]}>
            Tempel teks surat utuh dari WhatsApp / Word — baris poin (1., a., i.) akan dipisahkan otomatis:
          </Text>
          <TextInput
            testID={`${testIdPrefix}-smart-paste-input`}
            style={[...inputStyle, styles.paragraphTextArea, { backgroundColor: colors.cardBg }]}
            value={pasteText}
            onChangeText={setPasteText}
            placeholder="Tempel teks naskah di sini..."
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <View style={styles.row2}>
            <TouchableOpacity
              onPress={() => setPasteOpen(false)}
              style={[styles.miniPillBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
            >
              <Text style={[styles.chipText, { color: colors.textSecondary }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID={`${testIdPrefix}-smart-paste-apply`}
              onPress={applySmartPaste}
              style={[styles.miniPillBtn, { backgroundColor: colors.accentSolid, borderColor: colors.accentSolid }]}
            >
              <Text style={[styles.chipText, { color: colors.accentOnSolid }]}>Proses &amp; Masukkan</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <View style={styles.chipWrap}>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-paragraph-btn`}
          onPress={() => onChange([...items, ""])}
          style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
        >
          <Ionicons name="add" size={14} color={colors.accentFg} />
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Paragraf</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-point-btn`}
          onPress={() => insertLevel(1)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Poin 1.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertLevel(2)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Sub a.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertLevel(3)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Butir i.</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => insertLevel(3, true)}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.textDark }]}>+ Butir 1)</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-rincian-btn`}
          onPress={insertRincian}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Rincian</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID={`${testIdPrefix}-add-table-btn`}
          onPress={insertTable}
          style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
        >
          <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>+ Tabel</Text>
        </TouchableOpacity>
      </View>

      {items.map((item, idx) => {
        const isExpanded = Boolean(expandedMap[idx]);
        const blockHeader = (label: string, isTextBlock = false) => (
          <View style={styles.blockToolbar}>
            <Text style={[styles.helperSmallText, { color: colors.textSecondary, fontWeight: "700" }]}>
              {label}
            </Text>
            <View style={styles.blockToolbarActions}>
              {isTextBlock ? (
                <TouchableOpacity
                  testID={`${testIdPrefix}-paragraph-expand-${idx}`}
                  onPress={() => setExpandedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons
                    name={isExpanded ? "contract-outline" : "expand-outline"}
                    size={13}
                    color={colors.accentFg}
                  />
                </TouchableOpacity>
              ) : null}
              {idx > 0 ? (
                <TouchableOpacity
                  onPress={() => moveItem(idx, -1)}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="arrow-up" size={13} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
              {idx < items.length - 1 ? (
                <TouchableOpacity
                  onPress={() => moveItem(idx, 1)}
                  style={[styles.miniIconBtn, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="arrow-down" size={13} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => removeItem(idx)}
                style={[styles.miniIconBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
              >
                <Ionicons name="trash-outline" size={13} color={colors.dangerFg} />
              </TouchableOpacity>
            </View>
          </View>
        );

        if (item && typeof item === "object" && item.type === "rincian") {
          const updateRincian = (nextRows: ParagrafRincianItem[]) => {
            onChange(items.map((it, i) => (i === idx ? { ...item, items: nextRows } : it)));
          };
          return (
            <View
              key={`blk-${idx}`}
              style={[styles.subEditorCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              {blockHeader(`Blok Rincian #${idx + 1}`)}
              <View style={styles.chipWrap}>
                {RINCIAN_PRESET_LABELS.map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    onPress={() =>
                      updateRincian([
                        ...item.items,
                        { id: `r-${Date.now()}-${preset}`, label: preset, value: "" },
                      ])
                    }
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>+ {preset}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {item.items.map((row, rIdx) => (
                <View key={`r-${idx}-${rIdx}`} style={styles.row2}>
                  <TextInput
                    style={[...inputStyle, { flex: 0.9, backgroundColor: colors.cardBg, paddingVertical: 7 }]}
                    value={row.label}
                    onChangeText={(val) =>
                      updateRincian(item.items.map((r, ri) => (ri === rIdx ? { ...r, label: val } : r)))
                    }
                    placeholder="Label"
                    placeholderTextColor={colors.textMuted}
                  />
                  <TextInput
                    style={[...inputStyle, { flex: 1.4, backgroundColor: colors.cardBg, paddingVertical: 7 }]}
                    value={row.value}
                    onChangeText={(val) =>
                      updateRincian(item.items.map((r, ri) => (ri === rIdx ? { ...r, value: val } : r)))
                    }
                    placeholder="Isi rincian"
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />
                  {item.items.length > 1 ? (
                    <TouchableOpacity
                      onPress={() => updateRincian(item.items.filter((_, ri) => ri !== rIdx))}
                      style={[
                        styles.dangerActionBtn,
                        { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                      ]}
                    >
                      <Ionicons name="close" size={14} color={colors.dangerFg} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          );
        }

        if (item && typeof item === "object" && item.type === "table") {
          const updateTable = (patch: Partial<ParagrafTableBlock>) => {
            onChange(items.map((it, i) => (i === idx ? { ...item, ...patch } : it)));
          };
          const addColumn = () => {
            const nextHeaders = [...item.headers, `Kolom ${item.headers.length + 1}`];
            const nextRows = item.rows.map((r) => (Array.isArray(r) ? [...r, ""] : r));
            updateTable({ headers: nextHeaders, rows: nextRows });
          };
          const removeColumn = () => {
            if (item.headers.length <= 1) return;
            const nextHeaders = item.headers.slice(0, -1);
            const nextRows = item.rows.map((r) => (Array.isArray(r) ? r.slice(0, -1) : r));
            updateTable({ headers: nextHeaders, rows: nextRows });
          };
          const addDataRow = () => {
            const blank = item.headers.map((_, ci) => (ci === 0 ? String(item.rows.length + 1) : ""));
            updateTable({ rows: [...item.rows, blank] });
          };
          const addSectionRow = () => {
            updateTable({ rows: [...item.rows, { kind: "section", text: "Judul Bagian Tabel" }] });
          };

          return (
            <View
              key={`blk-${idx}`}
              style={[styles.subEditorCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              {blockHeader(`Tabel #${idx + 1} (${item.headers.length} Kolom)`)}
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  onPress={addDataRow}
                  style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
                >
                  <Text style={[styles.miniChipText, { color: colors.accentFg }]}>+ Baris</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={addSectionRow}
                  style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Text style={[styles.miniChipText, { color: colors.textDark }]}>+ Seksi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={addColumn}
                  style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                >
                  <Text style={[styles.miniChipText, { color: colors.textDark }]}>+ Kolom</Text>
                </TouchableOpacity>
                {item.headers.length > 1 ? (
                  <TouchableOpacity
                    onPress={removeColumn}
                    style={[styles.miniChip, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.dangerFg }]}>- Kolom</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>Header Kolom:</Text>
              <View style={styles.chipWrap}>
                {item.headers.map((h, hi) => (
                  <TextInput
                    key={`th-${idx}-${hi}`}
                    style={[
                      ...inputStyle,
                      { minWidth: 86, flex: 1, backgroundColor: colors.cardBg, paddingVertical: 6 },
                    ]}
                    value={h}
                    onChangeText={(val) =>
                      updateTable({
                        headers: item.headers.map((hdr, j) => (j === hi ? val : hdr)),
                      })
                    }
                    placeholder={`Kolom ${hi + 1}`}
                    placeholderTextColor={colors.textMuted}
                  />
                ))}
              </View>

              {item.rows.map((row, ri) => {
                if (!Array.isArray(row) && row.kind === "section") {
                  return (
                    <View key={`tr-${idx}-${ri}`} style={styles.row2}>
                      <TextInput
                        style={[...inputStyle, { flex: 1, backgroundColor: colors.cardBg, paddingVertical: 7 }]}
                        value={row.text}
                        onChangeText={(val) =>
                          updateTable({
                            rows: item.rows.map((r, j) => (j === ri ? { kind: "section", text: val } : r)),
                          })
                        }
                        placeholder="Judul seksi tabel..."
                        placeholderTextColor={colors.textMuted}
                      />
                      <TouchableOpacity
                        onPress={() => updateTable({ rows: item.rows.filter((_, j) => j !== ri) })}
                        style={[
                          styles.dangerActionBtn,
                          { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                        ]}
                      >
                        <Ionicons name="close" size={14} color={colors.dangerFg} />
                      </TouchableOpacity>
                    </View>
                  );
                }
                const cells = Array.isArray(row) ? row : [];
                return (
                  <View
                    key={`tr-${idx}-${ri}`}
                    style={[
                      styles.tableRowBox,
                      { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                    ]}
                  >
                    <View style={styles.blockToolbar}>
                      <Text style={[styles.helperSmallText, { color: colors.textMuted }]}>Baris {ri + 1}</Text>
                      <TouchableOpacity onPress={() => updateTable({ rows: item.rows.filter((_, j) => j !== ri) })}>
                        <Ionicons name="trash-outline" size={14} color={colors.dangerFg} />
                      </TouchableOpacity>
                    </View>
                    {item.headers.map((hdr, ci) => (
                      <TextInput
                        key={`td-${idx}-${ri}-${ci}`}
                        style={[...inputStyle, { paddingVertical: 6 }]}
                        value={cells[ci] ?? ""}
                        onChangeText={(val) => {
                          const nextCells = item.headers.map((_, j) => (j === ci ? val : cells[j] ?? ""));
                          updateTable({
                            rows: item.rows.map((r, j) => (j === ri ? nextCells : r)),
                          });
                        }}
                        placeholder={hdr || `Kolom ${ci + 1}`}
                        placeholderTextColor={colors.textMuted}
                        multiline
                      />
                    ))}
                  </View>
                );
              })}
            </View>
          );
        }

        const pText = typeof item === "string" ? item : "";
        const activeStyle = detectActiveStyle(pText);
        return (
          <View
            key={`blk-${idx}`}
            style={[styles.subEditorCard, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
          >
            {blockHeader(`Blok #${idx + 1}`, true)}
            <View style={styles.chipWrap}>
              {levelChoices.map((lvl) => {
                const selected = activeStyle === lvl.key;
                return (
                  <TouchableOpacity
                    key={lvl.key}
                    onPress={() => onChange(switchParagraphItemStyle(items, idx, lvl.key))}
                    style={[
                      styles.miniChip,
                      {
                        backgroundColor: selected ? colors.accentSolid : colors.cardBg,
                        borderColor: selected ? colors.accentSolid : colors.glassBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniChipText,
                        { color: selected ? colors.accentOnSolid : colors.textSecondary },
                      ]}
                    >
                      {lvl.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              testID={`${testIdPrefix}-paragraph-${idx}`}
              style={[
                ...inputStyle,
                styles.paragraphTextArea,
                isExpanded ? { minHeight: 260 } : null,
                { backgroundColor: colors.cardBg },
              ]}
              value={pText}
              onChangeText={(val) => onChange(items.map((it, i) => (i === idx ? val : it)))}
              placeholder={emptyPlaceholder || `Paragraf ${idx + 1}... (gunakan **tebal** / *miring*)`}
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>
        );
      })}
    </View>
  );
}

export function SuratNaskahDinasScreen({
  navigation,
  route,
}: {
  navigation?: any;
  route?: { params?: { item?: SuratKeluarRecord; templateType?: FavoriteTemplateId } };
}) {
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const editingItem = route?.params?.item;
  const initialTemplate = route?.params?.templateType || "surat_dinas";

  return (
    <SuratNaskahFormBody
      key={editingItem ? `edit-${editingItem.id}` : `new-${initialTemplate}`}
      nav={nav}
      editingItem={editingItem}
      initialTemplate={initialTemplate}
    />
  );
}

function SuratNaskahFormBody({
  nav,
  editingItem,
  initialTemplate,
}: {
  nav: any;
  editingItem?: SuratKeluarRecord;
  initialTemplate: FavoriteTemplateId;
}) {
  const { colors, r, shadowXs } = useBmnTheme();
  const initial = buildInitialNaskahState(editingItem, initialTemplate);

  const [activeTemplate, setActiveTemplate] = useState<FavoriteTemplateId>(initial.activeTemplate);
  const [activeEditorTab, setActiveEditorTab] = useState<"main" | "lampiran">("main");
  const [nomor, setNomor] = useState(initial.nomor);
  const [kotaTanggal, setKotaTanggal] = useState(initial.kotaTanggal);
  const [sifat, setSifat] = useState(initial.sifat);
  const [lampiran, setLampiran] = useState(initial.lampiran);
  const [perihal, setPerihal] = useState(initial.perihal);
  const [tujuanKepada, setTujuanKepada] = useState(initial.tujuanKepada);
  const [tujuanDi, setTujuanDi] = useState(initial.tujuanDi);
  const [ythList, setYthList] = useState<string[]>(initial.ythList);
  const [dari, setDari] = useState(initial.dari);
  const [paragraf, setParagraf] = useState<ParagrafItem[]>(initial.paragraf);
  const [jabatanPenandatangan, setJabatanPenandatangan] = useState(initial.jabatanPenandatangan);
  const [namaPenandatangan, setNamaPenandatangan] = useState(initial.namaPenandatangan);
  const [nipPenandatangan, setNipPenandatangan] = useState(initial.nipPenandatangan);
  const [tembusanList, setTembusanList] = useState<string[]>(initial.tembusanList);
  const [lampiranPage, setLampiranPage] = useState<LampiranPageData | null>(initial.lampiranPage);
  const [saving, setSaving] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [tplModalVisible, setTplModalVisible] = useState(false);
  const [tplQuery, setTplQuery] = useState("");
  const [empModalVisible, setEmpModalVisible] = useState(false);
  const [employees, setEmployees] = useState<EmployeeSelectOption[]>([]);
  const [empLoading, setEmpLoading] = useState(false);
  const [empQuery, setEmpQuery] = useState("");

  const activeTemplateMeta = useMemo(
    () => FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0],
    [activeTemplate]
  );

  const filteredTemplates = useMemo(() => {
    const q = tplQuery.trim().toLowerCase();
    if (!q) return FAVORITE_TEMPLATES;
    return FAVORITE_TEMPLATES.filter(
      (tpl) =>
        tpl.name.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.prefixCode.toLowerCase().includes(q)
    );
  }, [tplQuery]);

  const nomorSegments = useMemo(
    () => decomposeNomorSegments(nomor, activeTemplate),
    [nomor, activeTemplate]
  );

  const applyTemplateDefaults = useCallback((tplId: FavoriteTemplateId) => {
    const next = buildInitialNaskahState(undefined, tplId);
    setActiveTemplate(next.activeTemplate);
    setNomor(next.nomor);
    setKotaTanggal(next.kotaTanggal);
    setSifat(next.sifat);
    setLampiran(next.lampiran);
    setPerihal(next.perihal);
    setTujuanKepada(next.tujuanKepada);
    setTujuanDi(next.tujuanDi);
    setYthList(next.ythList);
    setDari(next.dari);
    setParagraf(next.paragraf);
    setJabatanPenandatangan(next.jabatanPenandatangan);
    setNamaPenandatangan(next.namaPenandatangan);
    setNipPenandatangan(next.nipPenandatangan);
    setTembusanList(next.tembusanList);
    setLampiranPage(null);
  }, []);

  const handleSelectTemplate = (tplId: FavoriteTemplateId) => {
    if (editingItem) {
      setActiveTemplate(tplId);
      const meta = FAVORITE_TEMPLATES.find((t) => t.id === tplId) || FAVORITE_TEMPLATES[0];
      if (!dari.trim() && meta.defaultDari) setDari(meta.defaultDari);
      return;
    }
    applyTemplateDefaults(tplId);
  };

  const handleClearForm = () => {
    const meta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
    setNomor(buildDefaultNomor(meta));
    setKotaTanggal(getTodayIndoDate());
    setSifat("Biasa");
    setLampiran("-");
    setPerihal("");
    setTujuanKepada("");
    setTujuanDi("Samarinda");
    setYthList([""]);
    setDari(meta.defaultDari);
    setParagraf([""]);
    setJabatanPenandatangan("Kepala Balai,");
    setNamaPenandatangan("");
    setNipPenandatangan("");
    setTembusanList([]);
    setLampiranPage(null);
    setActiveEditorTab("main");
  };

  const handleOpenEmployeePicker = async () => {
    setEmpModalVisible(true);
    if (employees.length > 0) return;
    setEmpLoading(true);
    try {
      const res = await apiClient.get("/kepegawaian/employees/select", {
        params: { active_only: "true" },
      });
      const { rows } = extractList<EmployeeSelectOption>(res);
      setEmployees(rows);
    } catch {
      // keep manual entry available if offline
    } finally {
      setEmpLoading(false);
    }
  };

  const filteredEmployees = useMemo(() => {
    const q = empQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const name = String(e.full_name || e.name || e.nama || "").toLowerCase();
      const nip = String(e.nip || "").toLowerCase();
      const pos = String(e.jabatan || e.position || "").toLowerCase();
      return name.includes(q) || nip.includes(q) || pos.includes(q);
    });
  }, [employees, empQuery]);

  const isInternalDoc = activeTemplate === "nota_dinas" || activeTemplate === "memorandum";
  const computedYthText = formatYthListValue(ythList);

  const buildCurrentDocumentInput = useCallback((): SuratDinasHtmlInput => {
    const cleanTembusan = tembusanList
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: String(idx + 1), text }));
    const cleanLampiranPage = lampiranPage?.enabled
      ? {
          ...lampiranPage,
          paragraf: cleanParagrafList(lampiranPage.paragraf),
        }
      : null;

    return {
      templateType: activeTemplate,
      nomor,
      kotaTanggal,
      sifat,
      lampiran,
      perihal,
      tujuanKepada,
      tujuanDi,
      yth: computedYthText,
      ythList: ythList.map((s) => s.trim()).filter(Boolean),
      dari,
      paragraf: cleanParagrafList(paragraf),
      jabatanPenandatangan,
      namaPenandatangan,
      nipPenandatangan,
      tembusan: cleanTembusan,
      lampiranPage: cleanLampiranPage,
    };
  }, [
    activeTemplate,
    nomor,
    kotaTanggal,
    sifat,
    lampiran,
    perihal,
    tujuanKepada,
    tujuanDi,
    computedYthText,
    ythList,
    dari,
    paragraf,
    jabatanPenandatangan,
    namaPenandatangan,
    nipPenandatangan,
    tembusanList,
    lampiranPage,
  ]);

  const handleQuickExport = async (format: "pdf" | "word", action: "download" | "share") => {
    setFormError(null);
    const key = `${action}_${format}`;
    setExportingKey(key);
    try {
      const res = await exportOrShareSuratDocument(buildCurrentDocumentInput(), format, action);
      if (res.delivery === "saved_saf" || res.delivery === "web_downloaded") {
        Alert.alert(
          "Berhasil Disimpan",
          `${format === "pdf" ? "PDF" : "Word (.doc)"} (${res.filename}) berhasil disimpan.`
        );
      }
    } catch (err) {
      const msg = (err as Error)?.message || "Gagal mengekspor dokumen.";
      setFormError(msg);
      Alert.alert("Ekspor Gagal", msg);
    } finally {
      setExportingKey(null);
    }
  };

  const handleSaveNaskah = async (targetStatus: "draft" | "terdaftar") => {
    const computedTujuan = (activeTemplate === "surat_dinas" ? tujuanKepada : computedYthText).trim();
    if (!nomor.trim() || !perihal.trim() || !computedTujuan) {
      setFormError(
        `Mohon lengkapi Nomor Naskah, Perihal, dan ${
          activeTemplate === "surat_dinas" ? "Tujuan (Kepada Yth.)" : "Tujuan (Yth.)"
        }.`
      );
      return;
    }

    setFormError(null);
    setSaving(true);
    const activeMeta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
    const cleanParagraphs = cleanParagrafList(paragraf);
    const tembusan = tembusanList
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: String(idx + 1), text }));
    const cleanLampiranPage = lampiranPage?.enabled
      ? {
          ...lampiranPage,
          paragraf:
            cleanParagrafList(lampiranPage.paragraf).length > 0
              ? cleanParagrafList(lampiranPage.paragraf)
              : [""],
        }
      : undefined;

    const documentPayload = {
      templateType: activeTemplate,
      nomor: nomor.trim(),
      kotaTanggal: kotaTanggal.trim() || getTodayIndoDate(),
      sifat,
      lampiran: lampiran.trim() || "-",
      perihal: perihal.trim(),
      ...(activeTemplate === "surat_dinas"
        ? {
            tujuanKepada: computedTujuan,
            tujuanDi: tujuanDi.trim() || "Samarinda",
          }
        : {
            yth: computedTujuan,
            ythList: ythList.map((s) => s.trim()).filter(Boolean),
            dari: dari.trim() || activeMeta.defaultDari,
          }),
      paragraf: cleanParagraphs,
      jabatanPenandatangan: jabatanPenandatangan.trim() || "Kepala Balai,",
      namaPenandatangan: namaPenandatangan.trim(),
      nipPenandatangan: nipPenandatangan.trim(),
      tembusan,
      ...(cleanLampiranPage ? { lampiranPage: cleanLampiranPage } : {}),
    };

    const payload = {
      no_surat: nomor.trim(),
      kode_klasifikasi: extractKodeKlasifikasi(nomor, activeMeta.defaultKlasifikasi),
      tanggal_surat: parseIndoDateToIso(kotaTanggal),
      tujuan_surat: computedTujuan,
      perihal: perihal.trim(),
      sifat,
      lampiran: lampiran.trim() || "-",
      template_type: activeTemplate,
      status: targetStatus,
      document_payload: documentPayload,
    };

    try {
      if (editingItem?.id) {
        await apiClient.put(`/surat/surat-keluar/${encodeURIComponent(String(editingItem.id))}`, payload);
      } else {
        await apiClient.post("/surat/surat-keluar", payload);
      }
      nav?.navigate?.("Keluar");
    } catch (err) {
      const msg = normalizeError(err).message || "Gagal menyimpan naskah dinas.";
      setFormError(msg);
      Alert.alert("Gagal Menyimpan", msg);
    } finally {
      setSaving(false);
    }
  };

  const floatingTitleCard = (
    <View
      testID="surat-naskah-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Tata Naskah Dinas
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          3 Template Favorit Permen 1/2025
        </Text>
      </View>
      <TouchableOpacity
        testID="naskah-preview-open-btn"
        onPress={() => setPreviewVisible(true)}
        style={[
          styles.secondaryCompactBtn,
          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
        ]}
        activeOpacity={0.85}
      >
        <Ionicons name="eye-outline" size={15} color={colors.accentFg} />
        <Text style={[styles.createBtnText, { color: colors.accentFg }]}>Pratinjau</Text>
      </TouchableOpacity>
    </View>
  );

  const inputStyle = [
    styles.input,
    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder, color: colors.textDark },
  ];

  const enableLampiran = () => {
    setLampiranPage(createDefaultLampiranPage(activeTemplate));
    if (lampiran.trim() === "-") setLampiran("1 Berkas");
  };

  return (
    <BmnShell
      title={editingItem ? "Edit Naskah Dinas" : "Tata Naskah Dinas"}
      subtitle="Persuratan • Permen 1/2025"
      onBackPress={() => nav?.navigate?.("Keluar")}
      backAccessibilityLabel="Kembali ke Agenda Surat Keluar"
      floatingHeader={floatingTitleCard}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 40 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {formError ? (
          <GlassCard
            testID="naskah-form-error"
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{formError}</Text>
          </GlassCard>
        ) : null}

        {/* Template Selector Bar + Horizontal Quick Strip (Scalable for Many Templates) */}
        <View style={styles.recentHeader}>
          <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Format Naskah Dinas</Text>
          <View style={styles.rowCompactGap}>
            <TouchableOpacity
              testID="naskah-reset-default-btn"
              onPress={() => applyTemplateDefaults(activeTemplate)}
              style={[styles.miniChip, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            >
              <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Template Baku</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="naskah-clear-btn"
              onPress={handleClearForm}
              style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>Kosongkan</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          testID="naskah-open-tpl-modal-btn"
          onPress={() => setTplModalVisible(true)}
          activeOpacity={0.85}
          style={[
            styles.tplSelectorCard,
            { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
            shadowXs,
          ]}
        >
          <View
            style={[
              styles.tplIconBox,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Ionicons name={activeTemplateMeta.icon} size={18} color={colors.accentFg} />
          </View>
          <View style={styles.tplTextWrap}>
            <View style={styles.tplTitleRow}>
              <Text style={[styles.tplName, { color: colors.textDark }]} numberOfLines={1}>
                {activeTemplateMeta.name}
              </Text>
              <Text style={[styles.tplHal, { color: colors.accentFg }]}>{activeTemplateMeta.halLabel}</Text>
            </View>
            <Text style={[styles.tplDesc, { color: colors.textMuted }]} numberOfLines={1}>
              {activeTemplateMeta.description}
            </Text>
          </View>
          <View
            style={[
              styles.miniChip,
              styles.rowCompactGap,
              { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
            ]}
          >
            <Text style={[styles.miniChipText, { color: colors.accentFg }]}>Ganti</Text>
            <Ionicons name="chevron-down" size={13} color={colors.accentFg} />
          </View>
        </TouchableOpacity>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tplQuickStrip}
        >
          {FAVORITE_TEMPLATES.map((tpl) => {
            const active = activeTemplate === tpl.id;
            return (
              <TouchableOpacity
                key={tpl.id}
                testID={`naskah-tpl-${tpl.id}`}
                onPress={() => handleSelectTemplate(tpl.id)}
                activeOpacity={0.85}
                style={[
                  styles.tplQuickPill,
                  {
                    backgroundColor: active ? colors.accentSolid : colors.cardBg,
                    borderColor: active ? colors.accentSolid : colors.glassBorder,
                  },
                ]}
              >
                <Ionicons
                  name={tpl.icon}
                  size={14}
                  color={active ? colors.accentOnSolid : colors.accentFg}
                />
                <Text
                  style={[
                    styles.tplQuickPillText,
                    { color: active ? colors.accentOnSolid : colors.textDark },
                  ]}
                >
                  {tpl.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Quick Export & Share Bar */}
        <GlassCard
          style={[styles.quickExportCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <Text style={[styles.helperSmallText, { color: colors.textSecondary, fontWeight: "700" }]}>
            Ekspor &amp; Bagikan Langsung (Web Format A4)
          </Text>
          <View style={styles.chipWrap}>
            <TouchableOpacity
              testID="naskah-quick-pdf-btn"
              disabled={exportingKey !== null}
              onPress={() => void handleQuickExport("pdf", "download")}
              style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              <Ionicons name="download-outline" size={14} color={colors.textDark} />
              <Text style={[styles.inlineAddText, { color: colors.textDark }]}>Unduh PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="naskah-quick-word-btn"
              disabled={exportingKey !== null}
              onPress={() => void handleQuickExport("word", "download")}
              style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
            >
              <Ionicons name="document-text-outline" size={14} color={colors.textDark} />
              <Text style={[styles.inlineAddText, { color: colors.textDark }]}>Unduh Word</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="naskah-quick-share-pdf-btn"
              disabled={exportingKey !== null}
              onPress={() => void handleQuickExport("pdf", "share")}
              style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            >
              <Ionicons name="share-social-outline" size={14} color={colors.accentFg} />
              <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Share PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="naskah-quick-share-word-btn"
              disabled={exportingKey !== null}
              onPress={() => void handleQuickExport("word", "share")}
              style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            >
              <Ionicons name="share-outline" size={14} color={colors.accentFg} />
              <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Share Word</Text>
            </TouchableOpacity>
          </View>
        </GlassCard>

        {/* Main vs Lampiran Tabs */}
        <View style={[styles.segmentBar, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
          <TouchableOpacity
            testID="naskah-tab-main"
            onPress={() => setActiveEditorTab("main")}
            style={[
              styles.segmentItem,
              activeEditorTab === "main" ? { backgroundColor: colors.accentSolid } : undefined,
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: activeEditorTab === "main" ? colors.accentOnSolid : colors.textSecondary },
              ]}
            >
              Naskah Utama
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="naskah-tab-lampiran"
            onPress={() => setActiveEditorTab("lampiran")}
            style={[
              styles.segmentItem,
              activeEditorTab === "lampiran" ? { backgroundColor: colors.accentSolid } : undefined,
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: activeEditorTab === "lampiran" ? colors.accentOnSolid : colors.textSecondary },
              ]}
            >
              {lampiranPage?.enabled ? "Lampiran (Aktif)" : "Lampiran"}
            </Text>
          </TouchableOpacity>
        </View>

        {activeEditorTab === "lampiran" ? (
          <GlassCard
            style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
          >
            {!lampiranPage?.enabled ? (
              <View style={{ alignItems: "center", gap: 10, paddingVertical: 14 }}>
                <Ionicons name="documents-outline" size={32} color={colors.accentFg} />
                <Text style={[styles.tplName, { color: colors.textDark, textAlign: "center" }]}>
                  Belum Ada Halaman Lampiran
                </Text>
                <Text style={[styles.tplDesc, { color: colors.textMuted, textAlign: "center" }]}>
                  Tambahkan halaman lampiran khusus (A4 Portrait / Landscape) sesuai tata naskah Permen 1/2025.
                </Text>
                <TouchableOpacity
                  testID="naskah-lampiran-add-btn"
                  onPress={enableLampiran}
                  style={[styles.primaryFullBtn, { backgroundColor: colors.accentSolid, paddingHorizontal: 18 }]}
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.accentOnSolid} />
                  <Text style={[styles.primaryFullBtnText, { color: colors.accentOnSolid }]}>
                    Tambah Halaman Lampiran
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.recentHeader}>
                  <Text style={[styles.tplName, { color: colors.textDark }]}>Pengaturan Lampiran</Text>
                  <TouchableOpacity
                    testID="naskah-lampiran-remove-btn"
                    onPress={() => setLampiranPage(null)}
                    style={[styles.miniChip, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                  >
                    <Text style={[styles.miniChipText, { color: colors.dangerFg }]}>Hapus Lampiran</Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.label, { color: colors.textSecondary }]}>Orientasi Kertas</Text>
                <View style={styles.chipWrap}>
                  {(
                    [
                      { key: "portrait", label: "A4 Portrait (Berdiri)" },
                      { key: "landscape", label: "A4 Landscape (Melebar)" },
                    ] as const
                  ).map((ori) => {
                    const active = lampiranPage.orientation === ori.key;
                    return (
                      <TouchableOpacity
                        key={ori.key}
                        testID={`naskah-lampiran-ori-${ori.key}`}
                        onPress={() =>
                          setLampiranPage((prev) => (prev ? { ...prev, orientation: ori.key } : prev))
                        }
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                            borderColor: active ? colors.accentSolid : colors.glassBorder,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                          {ori.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.field}>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Judul Header Kanan Atas</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setLampiranPage((prev) =>
                          prev
                            ? {
                                ...prev,
                                headerTitle: getDefaultLampiranHeaderTitle(activeTemplate),
                              }
                            : prev
                        )
                      }
                    >
                      <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Default</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    testID="naskah-lampiran-header-title"
                    style={inputStyle}
                    value={lampiranPage.headerTitle || ""}
                    onChangeText={(val) =>
                      setLampiranPage((prev) => (prev ? { ...prev, headerTitle: val } : prev))
                    }
                    placeholder={getDefaultLampiranHeaderTitle(activeTemplate)}
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Judul Isi Tengah (Opsional)</Text>
                  <TextInput
                    testID="naskah-lampiran-body-title"
                    style={inputStyle}
                    value={lampiranPage.bodyTitle || ""}
                    onChangeText={(val) =>
                      setLampiranPage((prev) => (prev ? { ...prev, bodyTitle: val } : prev))
                    }
                    placeholder="Contoh: DAFTAR PESERTA / RINCIAN ANGGARAN"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>

                <TouchableOpacity
                  testID="naskah-lampiran-show-ttd"
                  onPress={() =>
                    setLampiranPage((prev) =>
                      prev ? { ...prev, showSignature: !prev.showSignature } : prev
                    )
                  }
                  style={[
                    styles.checkToggleRow,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder },
                  ]}
                >
                  <Ionicons
                    name={lampiranPage.showSignature ? "checkbox" : "square-outline"}
                    size={20}
                    color={lampiranPage.showSignature ? colors.accentFg : colors.textMuted}
                  />
                  <Text style={[styles.chipText, { color: colors.textDark, flex: 1 }]}>
                    Tampilkan blok tanda tangan pejabat di akhir Lampiran
                  </Text>
                </TouchableOpacity>

                <ParagrafListEditor
                  items={lampiranPage.paragraf}
                  onChange={(nextItems) =>
                    setLampiranPage((prev) => (prev ? { ...prev, paragraf: nextItems } : prev))
                  }
                  testIdPrefix="lampiran"
                  emptyPlaceholder="Ketik isi atau tambahkan tabel lampiran..."
                />
              </>
            )}
          </GlassCard>
        ) : (
          <GlassCard
            style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
          >
            {/* Penomoran Segmented */}
            <Text style={[styles.label, { color: colors.textSecondary }]}>Format Nomor Naskah</Text>
            <View style={styles.chipWrap}>
              <TouchableOpacity
                testID="naskah-nomor-mode-baku"
                onPress={() => {
                  const meta = FAVORITE_TEMPLATES.find((t) => t.id === activeTemplate) || FAVORITE_TEMPLATES[0];
                  setNomor(buildDefaultNomor(meta));
                }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: nomorSegments.mode === "baku" ? colors.accentSolid : colors.surfaceMuted,
                    borderColor: nomorSegments.mode === "baku" ? colors.accentSolid : colors.glassBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: nomorSegments.mode === "baku" ? colors.accentOnSolid : colors.textSecondary },
                  ]}
                >
                  Pola Nomor Baku
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="naskah-nomor-mode-srikandi"
                onPress={() => setNomor("${nomor_naskah}")}
                style={[
                  styles.chip,
                  {
                    backgroundColor: nomorSegments.mode === "srikandi" ? colors.accentSolid : colors.surfaceMuted,
                    borderColor: nomorSegments.mode === "srikandi" ? colors.accentSolid : colors.glassBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: nomorSegments.mode === "srikandi" ? colors.accentOnSolid : colors.textSecondary },
                  ]}
                >
                  {"Nomor Naskah (${nomor_naskah})"}
                </Text>
              </TouchableOpacity>
            </View>

            {nomorSegments.mode === "baku" ? (
              <View style={styles.row2}>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Awalan / No.</Text>
                  <TextInput
                    testID="naskah-input-prefix"
                    style={inputStyle}
                    value={nomorSegments.prefix}
                    onChangeText={(val) => setNomor(buildNomorFromSegments(val, nomorSegments.klasifikasi))}
                    placeholder="S.888"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Kode Klasifikasi</Text>
                  <TextInput
                    testID="naskah-input-klasifikasi"
                    style={inputStyle}
                    value={nomorSegments.klasifikasi}
                    onChangeText={(val) => setNomor(buildNomorFromSegments(nomorSegments.prefix, val))}
                    placeholder="KSA.01.05"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Naskah Lengkap *</Text>
              <TextInput
                testID="naskah-input-nomor"
                style={inputStyle}
                value={nomor}
                onChangeText={setNomor}
                placeholderTextColor={colors.textMuted}
              />
            </View>

            <View style={styles.row2}>
              <View style={styles.col}>
                <View style={styles.recentHeader}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Naskah</Text>
                  <TouchableOpacity
                    testID="naskah-date-today-btn"
                    onPress={() => setKotaTanggal(getTodayIndoDate())}
                  >
                    <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Hari Ini</Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  testID="naskah-input-tanggal"
                  style={inputStyle}
                  value={kotaTanggal}
                  onChangeText={setKotaTanggal}
                  placeholder="21 November 2026"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <View style={styles.col}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Lampiran</Text>
                <TextInput
                  testID="naskah-input-lampiran"
                  style={inputStyle}
                  value={lampiran}
                  onChangeText={setLampiran}
                  placeholder="-"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </View>

            {!isInternalDoc ? (
              <>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Sifat</Text>
                <View style={styles.chipWrap}>
                  {SIFAT_OPTIONS.map((opt) => {
                    const active = sifat === opt;
                    return (
                      <TouchableOpacity
                        key={opt}
                        onPress={() => setSifat(opt)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
                            borderColor: active ? colors.accentSolid : colors.glassBorder,
                          },
                        ]}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, { color: active ? colors.accentOnSolid : colors.textSecondary }]}>
                          {opt}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

            {isInternalDoc ? (
              <>
                <View style={styles.field}>
                  <View style={styles.recentHeader}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>Yth. (Tujuan Internal) *</Text>
                    <TouchableOpacity
                      testID="naskah-add-yth-btn"
                      onPress={() => setYthList((prev) => [...prev, ""])}
                      style={[
                        styles.inlineAddBtn,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
                      ]}
                    >
                      <Ionicons name="add" size={14} color={colors.accentFg} />
                      <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tujuan</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipWrap}>
                    {YTH_PRESETS.map((preset) => (
                      <TouchableOpacity
                        key={preset}
                        onPress={() =>
                          setYthList((prev) => {
                            if (prev.length === 1 && !prev[0].trim()) return [preset];
                            if (prev.includes(preset)) return prev;
                            return [...prev, preset];
                          })
                        }
                        style={[styles.miniChip, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                      >
                        <Text style={[styles.miniChipText, { color: colors.textSecondary }]}>+ {preset}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {ythList.map((ythItem, idx) => (
                    <View key={`yth-${idx}`} style={styles.paragraphRow}>
                      <TextInput
                        testID={idx === 0 ? "naskah-input-yth" : `naskah-input-yth-${idx}`}
                        style={[...inputStyle, { flex: 1 }]}
                        value={ythItem}
                        onChangeText={(val) =>
                          setYthList((prev) => prev.map((it, i) => (i === idx ? val : it)))
                        }
                        placeholder={
                          idx === 0
                            ? "Contoh: Kepala Subbagian Tata Usaha"
                            : `Tujuan internal ${idx + 1}...`
                        }
                        placeholderTextColor={colors.textMuted}
                      />
                      {ythList.length > 1 ? (
                        <TouchableOpacity
                          onPress={() => setYthList((prev) => prev.filter((_, i) => i !== idx))}
                          style={[
                            styles.dangerActionBtn,
                            { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                          ]}
                        >
                          <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ))}
                </View>

                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Dari</Text>
                  <TextInput
                    testID="naskah-input-dari"
                    style={inputStyle}
                    value={dari}
                    onChangeText={setDari}
                    placeholder="Pejabat pengirim naskah"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </>
            ) : (
              <View style={styles.row2}>
                <View style={[styles.col, { flex: 1.4 }]}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Kepada Yth. *</Text>
                  <TextInput
                    testID="naskah-input-tujuan"
                    style={inputStyle}
                    value={tujuanKepada}
                    onChangeText={setTujuanKepada}
                    placeholder="Instansi / pejabat tujuan"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
                <View style={styles.col}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Di</Text>
                  <TextInput
                    testID="naskah-input-di"
                    style={inputStyle}
                    value={tujuanDi}
                    onChangeText={setTujuanDi}
                    placeholder="Samarinda"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              </View>
            )}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Perihal / Hal *</Text>
              <TextInput
                testID="naskah-input-perihal"
                style={inputStyle}
                value={perihal}
                onChangeText={setPerihal}
                placeholder="Pokok perihal naskah dinas"
                placeholderTextColor={colors.textMuted}
              />
            </View>

            <ParagrafListEditor
              items={paragraf}
              onChange={setParagraf}
              testIdPrefix="naskah"
              emptyPlaceholder="Ketik isi naskah... (dukung **tebal** dan *miring*)"
            />

            {/* Pejabat Penandatangan */}
            <View style={styles.recentHeader}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Pejabat Penandatangan</Text>
              <TouchableOpacity
                testID="naskah-pick-employee-btn"
                onPress={() => void handleOpenEmployeePicker()}
                style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
              >
                <Ionicons name="people-outline" size={14} color={colors.accentFg} />
                <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Pilih Pegawai</Text>
              </TouchableOpacity>
            </View>

            {!isInternalDoc ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Jabatan Penandatangan</Text>
                <TextInput
                  testID="naskah-input-jabatan"
                  style={inputStyle}
                  value={jabatanPenandatangan}
                  onChangeText={setJabatanPenandatangan}
                  placeholder="Kepala Balai,"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            ) : null}

            <View style={styles.row2}>
              <View style={styles.col}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Nama Penandatangan</Text>
                <TextInput
                  testID="naskah-input-nama-ttd"
                  style={inputStyle}
                  value={namaPenandatangan}
                  onChangeText={setNamaPenandatangan}
                  placeholder="Nama & gelar pejabat"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <View style={styles.col}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>NIP Penandatangan</Text>
                <TextInput
                  testID="naskah-input-nip-ttd"
                  style={inputStyle}
                  value={nipPenandatangan}
                  onChangeText={setNipPenandatangan}
                  placeholder="NIP (opsional)"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </View>

            {/* Tembusan Multi-row */}
            <View style={styles.field}>
              <View style={styles.recentHeader}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Tembusan (Opsional)</Text>
                <TouchableOpacity
                  testID="naskah-add-tembusan-btn"
                  onPress={() => setTembusanList((prev) => [...prev, ""])}
                  style={[styles.inlineAddBtn, { backgroundColor: colors.surfaceMuted, borderColor: colors.glassBorder }]}
                >
                  <Ionicons name="add" size={14} color={colors.accentFg} />
                  <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Tembusan</Text>
                </TouchableOpacity>
              </View>
              {tembusanList.map((tItem, idx) => (
                <View key={`temb-${idx}`} style={styles.paragraphRow}>
                  <TextInput
                    testID={`naskah-tembusan-${idx}`}
                    style={[...inputStyle, { flex: 1 }]}
                    value={tItem}
                    onChangeText={(val) =>
                      setTembusanList((prev) => prev.map((it, i) => (i === idx ? val : it)))
                    }
                    placeholder={`Tembusan ${idx + 1}...`}
                    placeholderTextColor={colors.textMuted}
                  />
                  <TouchableOpacity
                    onPress={() => setTembusanList((prev) => prev.filter((_, i) => i !== idx))}
                    style={[
                      styles.dangerActionBtn,
                      { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </GlassCard>
        )}

        <View style={styles.splitBtnRow}>
          <TouchableOpacity
            testID="naskah-save-draft-btn"
            onPress={() => void handleSaveNaskah("draft")}
            disabled={saving}
            style={[
              styles.secondaryHalfBtn,
              { backgroundColor: colors.cardBg, borderColor: colors.glassBorder, opacity: saving ? 0.65 : 1 },
              shadowXs,
            ]}
            activeOpacity={0.85}
          >
            <Ionicons name="document-outline" size={17} color={colors.textSecondary} />
            <Text style={[styles.secondaryHalfBtnText, { color: colors.textDark }]}>Simpan Draft</Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="naskah-save-final-btn"
            onPress={() => void handleSaveNaskah("terdaftar")}
            disabled={saving}
            style={[
              styles.primaryHalfBtn,
              { backgroundColor: colors.accentSolid, opacity: saving ? 0.65 : 1 },
              shadowXs,
            ]}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={17} color={colors.accentOnSolid} />
                <Text style={[styles.primaryHalfBtnText, { color: colors.accentOnSolid }]}>
                  Simpan &amp; Daftarkan
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal Pilih Format / Template Naskah Dinas */}
      <Modal
        visible={tplModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setTplModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>
                Pilih Format Naskah Dinas ({FAVORITE_TEMPLATES.length})
              </Text>
              <TouchableOpacity onPress={() => setTplModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              testID="naskah-tpl-search-input"
              style={inputStyle}
              value={tplQuery}
              onChangeText={setTplQuery}
              placeholder="Cari jenis atau kode naskah..."
              placeholderTextColor={colors.textMuted}
            />
            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 8 }}>
              {filteredTemplates.length === 0 ? (
                <Text style={[styles.tplDesc, { color: colors.textMuted, paddingVertical: 14, textAlign: "center" }]}>
                  Format naskah tidak ditemukan.
                </Text>
              ) : (
                filteredTemplates.map((tpl) => {
                  const active = activeTemplate === tpl.id;
                  return (
                    <TouchableOpacity
                      key={tpl.id}
                      testID={`naskah-modal-tpl-${tpl.id}`}
                      onPress={() => {
                        handleSelectTemplate(tpl.id);
                        setTplModalVisible(false);
                      }}
                      activeOpacity={0.85}
                      style={[
                        styles.tplCard,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.surfaceMuted,
                          borderColor: active ? colors.accentSolid : colors.glassBorder,
                        },
                      ]}
                    >
                      <View style={styles.tplCardHead}>
                        <View
                          style={[
                            styles.tplIconBox,
                            {
                              backgroundColor: active ? colors.accentSolid : colors.cardBg,
                              borderColor: active ? colors.accentSolid : colors.glassBorder,
                            },
                          ]}
                        >
                          <Ionicons
                            name={tpl.icon}
                            size={18}
                            color={active ? colors.accentOnSolid : colors.accentFg}
                          />
                        </View>
                        <View style={styles.tplTextWrap}>
                          <View style={styles.tplTitleRow}>
                            <Text style={[styles.tplName, { color: colors.textDark }]}>{tpl.name}</Text>
                            <Text style={[styles.tplHal, { color: colors.accentFg }]}>{tpl.halLabel}</Text>
                          </View>
                          <Text style={[styles.tplDesc, { color: colors.textMuted }]} numberOfLines={2}>
                            {tpl.description}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal Pilih Pegawai Penandatangan */}
      <Modal
        visible={empModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEmpModalVisible(false)}
      >
        <View style={styles.empModalOverlay}>
          <View style={[styles.empModalCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }]}>
            <View style={styles.recentHeader}>
              <Text style={[styles.tplName, { color: colors.textDark }]}>Pilih Pejabat Penandatangan</Text>
              <TouchableOpacity onPress={() => setEmpModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              testID="naskah-emp-search-input"
              style={inputStyle}
              value={empQuery}
              onChangeText={setEmpQuery}
              placeholder="Cari nama, NIP, atau jabatan..."
              placeholderTextColor={colors.textMuted}
            />
            {empLoading ? (
              <ActivityIndicator style={{ marginVertical: 20 }} color={colors.accentSolid} />
            ) : filteredEmployees.length === 0 ? (
              <Text style={[styles.tplDesc, { color: colors.textMuted, paddingVertical: 14, textAlign: "center" }]}>
                Data pegawai tidak ditemukan. Isi manual pada formulir penandatangan.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {filteredEmployees.map((emp) => {
                  const empName = String(emp.full_name || emp.name || emp.nama || "-");
                  const empPos = String(emp.jabatan || emp.position || emp.unit_kerja || "");
                  return (
                    <TouchableOpacity
                      key={String(emp.id)}
                      onPress={() => {
                        setNamaPenandatangan(empName);
                        if (emp.nip) setNipPenandatangan(String(emp.nip));
                        if (!isInternalDoc && empPos) setJabatanPenandatangan(`${empPos.replace(/,+$/, "")},`);
                        setEmpModalVisible(false);
                      }}
                      style={[styles.empOptionRow, { borderBottomColor: colors.glassBorder }]}
                    >
                      <Text style={[styles.tplName, { color: colors.textDark }]}>{empName}</Text>
                      <Text style={[styles.tplDesc, { color: colors.textMuted }]}>
                        {[emp.nip ? `NIP ${emp.nip}` : "", empPos].filter(Boolean).join(" • ")}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Naskah Preview, Export (PDF/Word), Print & Share Modal */}
      <SuratHtmlPreviewModal
        visible={previewVisible}
        title={`Pratinjau ${getTemplateLabel(activeTemplate)}`}
        subtitle={nomor || "Format A4 Permen Kehutanan 1/2025"}
        documentData={previewVisible ? buildCurrentDocumentInput() : null}
        modalTestID="naskah-preview-modal"
        closeBtnTestID="naskah-preview-close-btn"
        printBtnTestID="naskah-print-btn"
        onClose={() => setPreviewVisible(false)}
      />
    </BmnShell>
  );
}

// =============================================================================
// 5. SuratMoreScreen (Tab Lainnya) & SuratLaporanScreen (Rekapitulasi & Laporan)
// =============================================================================

export function SuratMoreScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs, bottomInset } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;

  const menuItems = [
    {
      key: "laporan",
      testID: "surat-more-laporan",
      title: "Rekapitulasi & Laporan",
      description: "Ringkasan buku agenda surat masuk, surat keluar, status draft, dan statistik template.",
      icon: "stats-chart-outline" as const,
      active: true,
      onPress: () => nav?.navigate?.("SuratLaporan"),
    },
    {
      key: "naskah",
      testID: "surat-more-naskah",
      title: "Tata Naskah Dinas (3 Favorit)",
      description: "Buat Surat Dinas, Nota Dinas, dan Memorandum resmi Permen 1/2025 langsung dari mobile.",
      icon: "document-text-outline" as const,
      active: true,
      onPress: () => nav?.navigate?.("SuratNaskahForm"),
    },
    {
      key: "settings",
      testID: "surat-more-settings",
      title: "Katalog 20 Format & Pengaturan Template",
      description: "Editor dokumen A4 lengkap (20 format) & konfigurasi template tersedia melalui Portal Web.",
      icon: "settings-outline" as const,
      active: false,
      onPress: () =>
        Alert.alert(
          "Katalog 20 Format & Pengaturan Template",
          "Editor A4 penuh (20 format Permen 1/2025) dan pengaturan template tersedia melalui Portal Web Persuratan BKSDA Kaltim."
        ),
    },
  ];

  const floatingTitleCard = (
    <View
      testID="surat-more-title-card"
      style={[
        styles.titleCard,
        { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
        shadowXs,
      ]}
    >
      <View style={styles.titleTextWrap}>
        <Text style={[styles.titleText, { color: colors.textDark, fontSize: r.type.xl }]} numberOfLines={1}>
          Lainnya
        </Text>
        <Text style={[styles.subtitleText, { color: colors.textMuted }]} numberOfLines={1}>
          Laporan, tata naskah &amp; pengaturan template
        </Text>
      </View>
      <View
        style={[
          styles.iconSquareBtn,
          { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder },
        ]}
      >
        <Ionicons name="grid-outline" size={18} color={colors.accentFg} />
      </View>
    </View>
  );

  return (
    <BmnShell subtitle="Persuratan • BKSDA Kaltim" floatingHeader={floatingTitleCard}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomInset, maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%" },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.cardList}>
          {menuItems.map((item) => (
            <TouchableOpacity
              key={item.key}
              testID={item.testID}
              onPress={item.onPress}
              activeOpacity={0.85}
            >
              <GlassCard
                style={[
                  styles.shortcutCard,
                  { backgroundColor: colors.cardBg, borderColor: colors.glassBorder },
                  shadowXs,
                ]}
              >
                <View
                  style={[
                    styles.shortcutIcon,
                    {
                      backgroundColor: item.active ? colors.accentSoft : colors.surfaceMuted,
                      borderColor: item.active ? colors.accentSoftBorder : colors.glassBorder,
                    },
                  ]}
                >
                  <Ionicons
                    name={item.icon}
                    size={20}
                    color={item.active ? colors.accentFg : colors.textMuted}
                  />
                </View>
                <View style={styles.shortcutBody}>
                  <View style={styles.moreTitleRow}>
                    <Text style={[styles.shortcutTitle, { color: colors.textDark }]}>{item.title}</Text>
                    <View
                      style={[
                        styles.statusMiniBadge,
                        {
                          backgroundColor: item.active ? colors.successBg : colors.neutralBg,
                          borderColor: item.active ? colors.successBorder : colors.neutralBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusMiniText,
                          { color: item.active ? colors.successFg : colors.neutralFg },
                        ]}
                      >
                        {item.active ? "AKTIF" : "PORTAL WEB"}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.shortcutSub, { color: colors.textMuted }]}>
                    {item.description}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </GlassCard>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </BmnShell>
  );
}

export function SuratLaporanScreen({ navigation }: { navigation?: any }) {
  const { colors, r, shadowXs } = useBmnTheme();
  const contextNav = React.useContext(NavigationContext ?? FALLBACK_NAV_CONTEXT);
  const nav = navigation ?? contextNav;
  const { isAdmin, isModuleAdmin } = usePermissions();
  const canManageMasuk = isModuleAdmin ? isModuleAdmin("surat") : isAdmin();

  const [masukList, setMasukList] = useState<SuratMasukRecord[]>([]);
  const [keluarList, setKeluarList] = useState<SuratKeluarRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    const version = getSessionVersion();
    const isStale = () => version !== getSessionVersion();

    setLoading(true);
    setError(null);
    try {
      const [masukRes, keluarRes] = await Promise.all([
        canManageMasuk ? apiClient.get<any>("/surat-masuk", { params: { per_page: 100 } }) : Promise.resolve(null),
        apiClient.get<any>("/surat/surat-keluar", { params: { per_page: 100 } }),
      ]);
      if (isStale()) return;

      setMasukList(masukRes ? extractList<SuratMasukRecord>(masukRes).rows : []);
      setKeluarList(extractList<SuratKeluarRecord>(keluarRes).rows);
    } catch (err) {
      if (isStale()) return;
      setError(normalizeError(err).message || "Gagal memuat rekapitulasi persuratan.");
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [canManageMasuk]);

  useFocusEffect(
    useCallback(() => {
      void loadReport();
    }, [loadReport])
  );

  const templateBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    keluarList.forEach((item) => {
      const label = getTemplateLabel(item.template_type);
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries());
  }, [keluarList]);

  const terdaftarCount = keluarList.filter((i) => normalizeStatus(i.status) === "terdaftar").length;
  const draftCount = keluarList.filter((i) => normalizeStatus(i.status) === "draft").length;

  return (
    <BmnShell
      title="Rekapitulasi & Laporan"
      subtitle="Persuratan • Buku Agenda"
      onBackPress={() => nav?.navigate?.("Lainnya")}
      backAccessibilityLabel="Kembali ke Lainnya"
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { maxWidth: r.size.maxContentWidth, alignSelf: "center", width: "100%", paddingBottom: 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <GlassCard
            style={[
              styles.errorBanner,
              { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.dangerFg} />
            <Text style={[styles.errorText, { color: colors.dangerFg }]}>{error}</Text>
          </GlassCard>
        ) : null}

        {loading && keluarList.length === 0 ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accentFg} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>Menghitung rekap agenda...</Text>
          </View>
        ) : (
          <>
            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Ringkasan Agenda</Text>
              {canManageMasuk ? (
                <View style={styles.reportRow}>
                  <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Total Surat Masuk</Text>
                  <Text style={[styles.reportVal, { color: colors.accentFg }]}>{masukList.length}</Text>
                </View>
              ) : null}
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Total Surat Keluar</Text>
                <Text style={[styles.reportVal, { color: colors.textDark }]}>{keluarList.length}</Text>
              </View>
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Status Terdaftar</Text>
                <Text style={[styles.reportVal, { color: colors.successFg }]}>{terdaftarCount}</Text>
              </View>
              <View style={styles.reportRow}>
                <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>Status Draft</Text>
                <Text style={[styles.reportVal, { color: colors.warningFg }]}>{draftCount}</Text>
              </View>
            </GlassCard>

            <GlassCard
              style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
            >
              <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Berdasarkan Format Naskah</Text>
              {templateBreakdown.length === 0 ? (
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>Belum ada surat keluar.</Text>
              ) : (
                templateBreakdown.map(([label, count]) => (
                  <View key={label} style={styles.reportRow}>
                    <Text style={[styles.reportLabel, { color: colors.textSecondary }]}>{label}</Text>
                    <Text style={[styles.reportVal, { color: colors.textDark }]}>{count}</Text>
                  </View>
                ))
              )}
            </GlassCard>
          </>
        )}
      </ScrollView>
    </BmnShell>
  );
}

const styles = StyleSheet.create({
  titleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  titleTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  titleText: { fontWeight: "800" },
  subtitleText: { fontSize: 12, fontWeight: "500" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 12,
  },
  secondaryCompactBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
  },
  createBtnText: { fontSize: 12, fontWeight: "700" },
  iconSquareBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: { padding: 16, gap: 12 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: "600" },
  loadingBox: { paddingVertical: 40, alignItems: "center", gap: 10 },
  loadingText: { fontSize: 13, fontWeight: "500" },
  bentoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  bentoCell: { width: "48.3%" },
  bentoCard: { padding: 14, borderRadius: 18, borderWidth: 1, gap: 6 },
  bentoHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  bentoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bentoLabel: { fontSize: 10.5, fontWeight: "800", letterSpacing: 0.4, flex: 1 },
  bentoValue: { fontSize: 24, fontWeight: "800" },
  bentoValueCompact: { fontSize: 15, fontWeight: "800", marginVertical: 4 },
  bentoSub: { fontSize: 11.5, fontWeight: "600" },
  sectionHeading: { fontSize: 15, fontWeight: "800", marginTop: 4 },
  shortcutList: { gap: 10 },
  shortcutCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  shortcutIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  shortcutBody: { flex: 1, minWidth: 0, gap: 3 },
  shortcutTitle: { fontSize: 14, fontWeight: "800" },
  shortcutSub: { fontSize: 12, lineHeight: 17 },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  seeAllText: { fontSize: 12.5, fontWeight: "700" },
  recentList: { gap: 10 },
  recentCard: { padding: 14, borderRadius: 16, borderWidth: 1, gap: 4 },
  recentTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  recentNo: { fontSize: 12, fontWeight: "800", flex: 1 },
  recentDate: { fontSize: 11.5 },
  recentPerihal: { fontSize: 13.5, fontWeight: "700", lineHeight: 19 },
  recentMeta: { fontSize: 12 },
  emptyMini: { padding: 16, borderRadius: 16, borderWidth: 1, alignItems: "center" },
  emptyCard: { padding: 28, borderRadius: 18, borderWidth: 1, alignItems: "center", gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: "700" },
  emptySub: { fontSize: 12.5, textAlign: "center", lineHeight: 18 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 13.5 },
  segmentBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  segmentLabel: { fontSize: 12, fontWeight: "700" },
  cardList: { gap: 12 },
  itemCard: { padding: 14, borderRadius: 18, borderWidth: 1, gap: 6 },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  badgePair: { flexDirection: "row", alignItems: "center", gap: 6 },
  pillBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillBadgeText: { fontSize: 10.5, fontWeight: "800" },
  noSuratText: { fontSize: 15, fontWeight: "800", marginTop: 2 },
  metaText: { fontSize: 12 },
  perihalText: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  primaryActionText: { fontSize: 12.5, fontWeight: "700" },
  secondaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
  },
  secondaryActionText: { fontSize: 12.5, fontWeight: "700" },
  dangerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  formCard: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 10 },
  row2: { flexDirection: "row", gap: 10 },
  col: { flex: 1, gap: 4 },
  field: { gap: 4 },
  label: { fontSize: 12, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  textArea: { minHeight: 74, textAlignVertical: "top" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 12, fontWeight: "700" },
  primaryFullBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 4,
  },
  primaryFullBtnText: { fontSize: 14, fontWeight: "800" },
  tplGrid: { gap: 10 },
  tplCard: { padding: 12, borderRadius: 16, borderWidth: 1.5 },
  tplCardHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  tplIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tplTextWrap: { flex: 1, minWidth: 0, gap: 2 },
  tplTitleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  tplName: { fontSize: 14, fontWeight: "800" },
  tplHal: { fontSize: 11, fontWeight: "700" },
  tplDesc: { fontSize: 12, lineHeight: 16 },
  inlineAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  inlineAddText: { fontSize: 11.5, fontWeight: "700" },
  paragraphRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  splitBtnRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  secondaryHalfBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryHalfBtnText: { fontSize: 13.5, fontWeight: "700" },
  primaryHalfBtn: {
    flex: 1.25,
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  primaryHalfBtnText: { fontSize: 13.5, fontWeight: "800" },
  moreTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  statusMiniBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  statusMiniText: { fontSize: 9.5, fontWeight: "800" },
  reportRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  reportLabel: { fontSize: 13.5, fontWeight: "600", flex: 1 },
  reportVal: { fontSize: 15, fontWeight: "800" },
  previewOverlay: { flex: 1, backgroundColor: "#0f172a" },
  previewControlBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 42,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  previewCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  previewTitleWrap: { flex: 1, minWidth: 0 },
  previewModalTitle: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  previewModalSub: { color: "#dcfce7", fontSize: 11.5, marginTop: 2 },
  previewViewer: { flex: 1, backgroundColor: "#0f172a" },
  previewWebView: { flex: 1, backgroundColor: "#0f172a" },
  previewBottomBar: { padding: 12, borderTopWidth: 1, gap: 8 },
  previewActionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  previewPrintBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  previewPrintBtnText: { fontSize: 13.5, fontWeight: "800" },
  previewSecondaryBtn: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  previewSecondaryBtnText: { fontSize: 12.5, fontWeight: "700" },
  rowCompactGap: { flexDirection: "row", alignItems: "center", gap: 6 },
  quickExportCard: { padding: 12, borderRadius: 16, borderWidth: 1, gap: 8 },
  subEditorCard: { padding: 10, borderRadius: 14, borderWidth: 1, gap: 8 },
  helperSmallText: { fontSize: 11.5, lineHeight: 16 },
  miniPillBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  miniChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  miniChipText: { fontSize: 11, fontWeight: "700" },
  blockToolbar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  blockToolbarActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  miniIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tableRowBox: { padding: 8, borderRadius: 10, borderWidth: 1, gap: 6 },
  checkToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  empModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: 18,
  },
  empModalCard: { padding: 16, borderRadius: 18, borderWidth: 1, gap: 10 },
  empOptionRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  paragraphTextArea: {
    minHeight: 156,
    fontSize: 14.5,
    lineHeight: 21,
    paddingVertical: 12,
    textAlignVertical: "top",
  },
  tplSelectorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  tplQuickStrip: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 },
  tplQuickPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  tplQuickPillText: { fontSize: 12.5, fontWeight: "700" },
});
