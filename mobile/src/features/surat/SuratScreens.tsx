import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import { BmnShell, useBmnTheme } from "../bmn/BmnShell";
import { GlassCard } from "../../components/ui/GlassCard";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { DocumentHtmlView } from "../../components/DocumentHtmlView";
import { HEADER_NEW_BASE64 } from "../../assets/headerNewBase64";
import { escapeHtml, printDocument } from "../../lib/files/documentHtml";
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
const SIFAT_OPTIONS = ["Biasa", "Penting", "Sangat Penting", "Segera", "Rahasia"] as const;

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
  const match = /^([A-Za-z0-9]+[.)])\s*(.*)$/.exec(trimmed);
  if (!match) return null;
  return { marker: match[1], content: match[2] };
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
  };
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
    Array.isArray(data.ythList) && data.ythList.length > 0
      ? data.ythList.length === 1
        ? data.ythList[0]
        : data.ythList.map((it, i) => `${i + 1}. ${it}`).join("\n")
      : "";
  const ythValue = (data.yth || ythListFormatted || "-").trim();
  const dariValue = (data.dari || "Kepala Balai KSDA Kalimantan Timur").trim();

  const rawParagraf = Array.isArray(data.paragraf)
    ? data.paragraf.filter((p) => (typeof p === "string" ? p.trim().length > 0 : Boolean(p)))
    : [];
  const bodyParagrafHtml =
    rawParagraf.length > 1
      ? rawParagraf.slice(0, -1).map(renderSingleParagrafHtml).join("")
      : rawParagraf.length === 0
      ? `<p class="empty-note">Ketik isi naskah dinas di formulir...</p>`
      : "";
  const closingParagrafHtml =
    rawParagraf.length > 0 ? `<div class="pkpknl-body">${renderSingleParagrafHtml(rawParagraf[rawParagraf.length - 1])}</div>` : "";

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

  const signatureHtml = `
    <div class="pkpknl-ttd">
      ${!isInternalDoc ? `<p>${escapeHtml(jabatanTtd)}</p>` : ""}
      <div class="pkpknl-ttd-placeholder">\${ttd_pengirim}</div>
      <p class="pkpknl-ttd-name">${escapeHtml(namaTtd || "(Pejabat Penandatangan)")}</p>
      ${nipTtd ? `<p>${escapeHtml(formatWebNipLabel(nipTtd))} ${escapeHtml(nipTtd)}</p>` : ""}
    </div>
  `;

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
      justify-content: center;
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
    .pkpknl-body p.empty-note { color: #94a3b8; font-style: italic; }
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

    @media screen and (max-width: 820px) { .pkpknl-page { zoom: 0.92; } }
    @media screen and (max-width: 740px) { .pkpknl-page { zoom: 0.82; } }
    @media screen and (max-width: 640px) { .pkpknl-page { zoom: 0.72; } }
    @media screen and (max-width: 560px) { .pkpknl-page { zoom: 0.62; } }
    @media screen and (max-width: 480px) { .pkpknl-page { zoom: 0.53; } }
    @media screen and (max-width: 430px) { .pkpknl-page { zoom: 0.48; } }
    @media screen and (max-width: 390px) { .pkpknl-page { zoom: 0.44; } }
    @media screen and (max-width: 350px) { .pkpknl-page { zoom: 0.39; } }
    ${scale && scale < 1 ? `@media screen { .pkpknl-page { zoom: ${scale}; } }` : ""}

    @media print {
      @page { size: A4 portrait; margin: 0; }
      @page :first { margin: 0; }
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
                <img src="${HEADER_NEW_BASE64}" alt="Kop Surat" />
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
                  ${signatureHtml}
                  ${tembusanHtml}
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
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
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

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
    setPrinting(true);
    try {
      const printHtml = buildSuratDinasWebHtml(documentData, 1);
      await printDocument(printHtml);
    } catch (err) {
      setPrintError((err as Error)?.message || "Gagal menyiapkan dokumen cetak.");
    } finally {
      setPrinting(false);
    }
  };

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
          <TouchableOpacity
            testID={printBtnTestID}
            onPress={() => void handlePrint()}
            disabled={printing || !documentData}
            style={[
              styles.previewPrintBtn,
              { backgroundColor: colors.accentSolid, opacity: printing ? 0.7 : 1 },
            ]}
            activeOpacity={0.85}
          >
            {printing ? (
              <ActivityIndicator size="small" color={colors.accentOnSolid} />
            ) : (
              <>
                <Ionicons name="print-outline" size={18} color={colors.accentOnSolid} />
                <Text style={[styles.previewPrintBtnText, { color: colors.accentOnSolid }]}>
                  Cetak Dokumen (A4)
                </Text>
              </>
            )}
          </TouchableOpacity>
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
      ? payload.paragraf.filter((p: unknown): p is string => typeof p === "string")
      : [];
    const tembusanArr = Array.isArray(payload.tembusan)
      ? payload.tembusan.map((t: any) => (typeof t === "string" ? t : t?.text)).filter(Boolean)
      : [];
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
      yth: String(payload.yth || editingItem.tujuan_surat || ""),
      dari: String(payload.dari || meta.defaultDari),
      paragraf: rawParagraf.length > 0 ? rawParagraf : [...meta.defaultParagraf],
      jabatanPenandatangan: String(payload.jabatanPenandatangan || "Kepala Balai,"),
      namaPenandatangan: String(payload.namaPenandatangan || ""),
      nipPenandatangan: String(payload.nipPenandatangan || ""),
      tembusanText: tembusanArr.join("\n"),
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
    yth: "",
    dari: meta.defaultDari,
    paragraf: [...meta.defaultParagraf],
    jabatanPenandatangan: "Kepala Balai,",
    namaPenandatangan: "",
    nipPenandatangan: "",
    tembusanText: "",
  };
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
  const [nomor, setNomor] = useState(initial.nomor);
  const [kotaTanggal, setKotaTanggal] = useState(initial.kotaTanggal);
  const [sifat, setSifat] = useState(initial.sifat);
  const [lampiran, setLampiran] = useState(initial.lampiran);
  const [perihal, setPerihal] = useState(initial.perihal);
  const [tujuanKepada, setTujuanKepada] = useState(initial.tujuanKepada);
  const [tujuanDi, setTujuanDi] = useState(initial.tujuanDi);
  const [yth, setYth] = useState(initial.yth);
  const [dari, setDari] = useState(initial.dari);
  const [paragraf, setParagraf] = useState<string[]>(initial.paragraf);
  const [jabatanPenandatangan, setJabatanPenandatangan] = useState(initial.jabatanPenandatangan);
  const [namaPenandatangan, setNamaPenandatangan] = useState(initial.namaPenandatangan);
  const [nipPenandatangan, setNipPenandatangan] = useState(initial.nipPenandatangan);
  const [tembusanText, setTembusanText] = useState(initial.tembusanText);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);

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
    setYth(next.yth);
    setDari(next.dari);
    setParagraf(next.paragraf);
    setJabatanPenandatangan(next.jabatanPenandatangan);
    setNamaPenandatangan(next.namaPenandatangan);
    setNipPenandatangan(next.nipPenandatangan);
    setTembusanText(next.tembusanText);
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

  const updateParagraph = (idx: number, val: string) => {
    setParagraf((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const removeParagraph = (idx: number) => {
    setParagraf((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleSaveNaskah = async (targetStatus: "draft" | "terdaftar") => {
    const computedTujuan = (activeTemplate === "surat_dinas" ? tujuanKepada : yth).trim();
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
    const cleanParagraphs = paragraf.map((p) => p.trim()).filter(Boolean);
    const tembusan = tembusanText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text, idx) => ({ id: String(idx + 1), text }));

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
            ythList: computedTujuan
              .split("\n")
              .map((line) => line.replace(/^\d+\.\s*/, "").trim())
              .filter(Boolean),
            dari: dari.trim() || activeMeta.defaultDari,
          }),
      paragraf: cleanParagraphs,
      jabatanPenandatangan: jabatanPenandatangan.trim() || "Kepala Balai,",
      namaPenandatangan: namaPenandatangan.trim(),
      nipPenandatangan: nipPenandatangan.trim(),
      tembusan,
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

  const isInternalDoc = activeTemplate === "nota_dinas" || activeTemplate === "memorandum";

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

        {/* Template Picker (3 Favorites) */}
        <Text style={[styles.sectionHeading, { color: colors.textDark }]}>Pilih Template Favorit</Text>
        <View style={styles.tplGrid}>
          {FAVORITE_TEMPLATES.map((tpl) => {
            const active = activeTemplate === tpl.id;
            return (
              <TouchableOpacity
                key={tpl.id}
                testID={`naskah-tpl-${tpl.id}`}
                onPress={() => handleSelectTemplate(tpl.id)}
                activeOpacity={0.85}
                style={[
                  styles.tplCard,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.cardBg,
                    borderColor: active ? colors.accentSolid : colors.glassBorder,
                  },
                  shadowXs,
                ]}
              >
                <View style={styles.tplCardHead}>
                  <View
                    style={[
                      styles.tplIconBox,
                      {
                        backgroundColor: active ? colors.accentSolid : colors.surfaceMuted,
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
          })}
        </View>

        {/* Form Fields */}
        <GlassCard
          style={[styles.formCard, { backgroundColor: colors.cardBg, borderColor: colors.glassBorder }, shadowXs]}
        >
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Nomor Naskah *</Text>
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
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Naskah</Text>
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
                style={inputStyle}
                value={lampiran}
                onChangeText={setLampiran}
                placeholder="-"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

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

          {isInternalDoc ? (
            <>
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Yth. (Tujuan Internal) *</Text>
                <TextInput
                  testID="naskah-input-yth"
                  style={[...inputStyle, styles.textArea]}
                  value={yth}
                  onChangeText={setYth}
                  placeholder="Contoh: Kepala Subbagian Tata Usaha"
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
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

          <View style={styles.recentHeader}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Isi Naskah (Paragraf)</Text>
            <TouchableOpacity
              testID="naskah-add-paragraph-btn"
              onPress={() => setParagraf((prev) => [...prev, ""])}
              style={[styles.inlineAddBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoftBorder }]}
            >
              <Ionicons name="add" size={14} color={colors.accentFg} />
              <Text style={[styles.inlineAddText, { color: colors.accentFg }]}>Paragraf</Text>
            </TouchableOpacity>
          </View>
          {paragraf.map((pText, idx) => (
            <View key={`naskah-p-${idx}`} style={styles.paragraphRow}>
              <TextInput
                testID={`naskah-paragraph-${idx}`}
                style={[...inputStyle, styles.textArea, { flex: 1 }]}
                value={pText}
                onChangeText={(val) => updateParagraph(idx, val)}
                placeholder={`Paragraf ${idx + 1}...`}
                placeholderTextColor={colors.textMuted}
                multiline
              />
              {paragraf.length > 1 ? (
                <TouchableOpacity
                  onPress={() => removeParagraph(idx)}
                  style={[styles.dangerActionBtn, { backgroundColor: colors.dangerBg, borderColor: colors.dangerBorder }]}
                >
                  <Ionicons name="trash-outline" size={15} color={colors.dangerFg} />
                </TouchableOpacity>
              ) : null}
            </View>
          ))}

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Jabatan Penandatangan</Text>
            <TextInput
              style={inputStyle}
              value={jabatanPenandatangan}
              onChangeText={setJabatanPenandatangan}
              placeholder="Kepala Balai,"
              placeholderTextColor={colors.textMuted}
            />
          </View>
          <View style={styles.row2}>
            <View style={styles.col}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Nama Penandatangan</Text>
              <TextInput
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
                style={inputStyle}
                value={nipPenandatangan}
                onChangeText={setNipPenandatangan}
                placeholder="NIP (opsional)"
                placeholderTextColor={colors.textMuted}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Tembusan (1 baris = 1 item)</Text>
            <TextInput
              style={[...inputStyle, styles.textArea]}
              value={tembusanText}
              onChangeText={setTembusanText}
              placeholder="Opsional: daftar tembusan..."
              placeholderTextColor={colors.textMuted}
              multiline
            />
          </View>
        </GlassCard>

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

      {/* Naskah Preview & Print Web A4 Modal */}
      <SuratHtmlPreviewModal
        visible={previewVisible}
        title={`Pratinjau ${getTemplateLabel(activeTemplate)}`}
        subtitle={nomor || "Format A4 Permen Kehutanan 1/2025"}
        documentData={
          previewVisible
            ? {
                templateType: activeTemplate,
                nomor,
                kotaTanggal,
                sifat,
                lampiran,
                perihal,
                tujuanKepada,
                tujuanDi,
                yth,
                dari,
                paragraf,
                jabatanPenandatangan,
                namaPenandatangan,
                nipPenandatangan,
                tembusan: tembusanText
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((text, idx) => ({ id: String(idx + 1), text })),
              }
            : null
        }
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
  previewBottomBar: { padding: 14, borderTopWidth: 1 },
  previewPrintBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  previewPrintBtnText: { fontSize: 14, fontWeight: "800" },
});
