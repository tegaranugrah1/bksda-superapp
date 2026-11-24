"use client";

import React from "react";
import { Eye, Download, Pencil, Trash2, Undo2, Users, MapPin, CheckCircle2 } from "lucide-react";
import type { AssignmentLetter } from "../_lib/types";
import {
  getStatusStyle,
  getStatusLabel,
  needsBuilderCompletion,
  getResolvedTempatTujuan,
  extractDalamRangka,
  formatAssignmentDateRange,
  formatShortSumberDana,
  formatFormalSumberDana,
} from "../_lib/status-helpers";

interface GmailRowItemProps {
  letter: AssignmentLetter;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onClick: (letter: AssignmentLetter) => void;
  onQuickDownload?: (letter: AssignmentLetter) => void;
  onQuickApprove?: (letter: AssignmentLetter) => void;
  onQuickEdit?: (letter: AssignmentLetter) => void;
  onQuickDelete?: (id: string) => void;
  onQuickRestore?: (id: string) => void;
  onQuickForceDelete?: (id: string) => void;
  isTrashView: boolean;
  isActive: boolean;
}

export function GmailRowItem({
  letter,
  isSelected,
  onToggleSelect,
  onClick,
  onQuickDownload,
  onQuickApprove,
  onQuickEdit,
  onQuickDelete,
  onQuickRestore,
  onQuickForceDelete,
  isTrashView,
  isActive,
}: GmailRowItemProps) {
  const isPending = letter.status === "pending" || letter.status === "draft";
  const needsCompletion = needsBuilderCompletion(letter);
  const employees = letter.employees || [];
  const primaryName = employees[0]?.nama_lengkap || "Tanpa Personel";
  const extraCount = employees.length > 1 ? employees.length - 1 : 0;
  const tujuan = getResolvedTempatTujuan(letter);
  const title = extractDalamRangka(letter.maksud_tujuan);
  const dateRange = formatAssignmentDateRange(
    letter.tanggal_mulai,
    letter.tanggal_selesai,
    letter.created_at
  );

  return (
    <div
      onClick={() => onClick(letter)}
      className={`st-letter-row group relative flex items-center gap-3 px-4 py-2 border-b border-slate-200/70 dark:border-zinc-800 cursor-pointer transition-colors select-none text-xs ${
        isActive
          ? "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)]"
          : isSelected
          ? "bg-[var(--ds-accent-soft)]"
          : isPending
          ? "bg-[var(--ds-surface)] hover:bg-slate-50/60 dark:hover:bg-zinc-800/30"
          : "bg-[var(--ds-surface)] hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 text-[var(--ds-fg-muted)]"
      }`}
    >
      {/* Active Left Indicator Bar */}
      {isActive && (
        <div className="absolute left-0 top-0 bottom-0 w-1 bg-[var(--ds-accent-fg)] rounded-r-lg" />
      )}

      <input
        type="checkbox"
        checked={isSelected}
        aria-label={`Pilih surat ${letter.nomor_surat || title}`}
        onClick={(event) => event.stopPropagation()}
        onChange={() => onToggleSelect(letter.id)}
        className="size-4 shrink-0"
      />

      {/* Primary Personel */}
      <div className="st-row-person w-32 2xl:w-44 shrink-0 truncate flex items-center gap-2 font-semibold">
        <span
          className={`truncate ${
            isPending
              ? "font-bold text-[var(--ds-fg)]"
              : "text-[var(--ds-fg-muted)] font-medium"
          }`}
          title={employees.map((e) => e.nama_lengkap).join(", ")}
        >
          {primaryName}
        </span>
        {extraCount > 0 && (
          <span className="shrink-0 text-xs text-[var(--ds-fg-muted)] bg-[var(--ds-surface-muted)] px-2 py-1 rounded-lg font-bold">
            +{extraCount}
          </span>
        )}
      </div>

      {/* Subject / Title & Snippet (Middle flex-1) */}
      <div className="st-row-subject flex-1 min-w-0 flex items-center gap-2 overflow-hidden">
        {letter.template_type === "bmn-pemeriksaan" && (
          <span className="shrink-0 px-2 py-1 rounded-lg text-xs font-black uppercase tracking-wider border border-[var(--ds-status-warning-border)] bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)]">
            BMN
          </span>
        )}
        {letter.template_type === "plh" && (
          <span className="shrink-0 px-2 py-1 rounded-lg text-xs font-black uppercase tracking-wider border border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)]">
            PLH
          </span>
        )}
        <button
          type="button"
          aria-current={isActive ? "true" : undefined}
          className="min-w-0 truncate rounded-lg px-1 text-left font-semibold text-[var(--ds-fg)] hover:text-[var(--ds-accent-fg)]"
          title={letter.maksud_tujuan || ""}
          onClick={(event) => { event.stopPropagation(); onClick(letter); }}
        >
          {title}
        </button>
      </div>

      {/* Dedicated Column: Tempat Tujuan (Aligned vertically down) */}
      <div className="st-row-meta w-28 2xl:w-40 shrink-0 truncate hidden sm:flex items-center text-xs">
        {tujuan && tujuan !== "-" ? (
          <span className="text-[var(--ds-fg-muted)] font-medium truncate" title={tujuan}>
            {tujuan}
          </span>
        ) : (
          <span className="text-[var(--ds-fg-muted)]">-</span>
        )}
      </div>

      {/* Dedicated Column: Nomor Surat Tugas (Aligned vertically down) */}
      <div className="st-row-meta w-36 2xl:w-52 shrink-0 tabular-nums text-xs truncate hidden sm:flex items-center">
        {letter.nomor_surat ? (
          <span
            className="text-[var(--ds-fg-muted)] font-semibold truncate hover:text-[var(--ds-accent-fg)] transition-colors"
            title={letter.nomor_surat}
          >
            {letter.nomor_surat}
          </span>
        ) : (
          <span className="text-[var(--ds-fg-muted)] italic">Belum ada nomor</span>
        )}
      </div>

      {/* Dedicated Column: Sumber Dana (DIPA / FOLU / KJA / MITRA / DL 1) */}
      <div className="st-row-meta w-20 2xl:w-24 shrink-0 overflow-hidden hidden sm:flex items-center justify-start">
        {letter.sumber_dana ? (
          <span
            className="max-w-full truncate px-2 py-1 rounded-lg text-xs font-semibold tracking-tight bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] whitespace-nowrap"
            title={formatFormalSumberDana(letter.sumber_dana, letter.sumber_dana_other, letter.sumber_dana_label)}
          >
            {formatShortSumberDana(letter.sumber_dana, letter.sumber_dana_short_label)}
          </span>
        ) : (
          <span className="text-[var(--ds-fg-muted)] text-xs">-</span>
        )}
      </div>

      {/* Dedicated Column: Status Badge (Left-aligned so DRAFT & DITERBITKAN align perfectly) */}
      <div className="st-row-status w-32 shrink-0 overflow-hidden flex items-center justify-start">
        <span
          className={`max-w-full px-2 py-1 rounded-full border text-xs font-black uppercase tracking-wider whitespace-nowrap truncate ${getStatusStyle(
            letter.status
          )}`}
          title={getStatusLabel(letter.status)}
        >
          {letter.status?.toLowerCase() === "pending" ? "Menunggu" : getStatusLabel(letter.status)}
        </span>
      </div>

      {/* Dedicated Column: Rentang Tanggal Pelaksanaan Tugas OR Hover Action Buttons */}
      <div className="st-row-actions w-28 2xl:w-36 shrink-0 relative flex items-center justify-end text-right">
        {/* Date range text (default visible, hidden on hover) */}
        <span
          className={`st-row-date text-xs whitespace-nowrap transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 ${
            isPending
              ? "font-bold text-[var(--ds-fg)]"
              : "font-medium text-[var(--ds-fg-muted)]"
          }`}
          title={
            letter.tanggal_mulai && letter.tanggal_selesai
              ? `${letter.tanggal_mulai} s/d ${letter.tanggal_selesai}`
              : undefined
          }
        >
          {dateRange}
        </span>

        {/* Hover action buttons (hidden by default, visible on hover) */}
        <div className="st-row-action-buttons absolute right-0 top-1/2 -translate-y-1/2 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto flex items-center gap-1 bg-[var(--ds-surface)] pl-2 rounded-lg shadow-xs transition-opacity">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onClick(letter);
            }}
            className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-surface-muted)] rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-accent-fg)] transition-colors"
            title="Lihat naskah surat"
            aria-label="Lihat naskah surat"
          >
            <Eye className="w-4 h-4" />
          </button>

          {onQuickApprove && !isTrashView && letter.status === "pending" && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickApprove(letter);
              }}
              className="p-1 hover:bg-[var(--ds-status-success-bg)] rounded-lg text-[var(--ds-status-success-fg)] transition-colors"
              title={needsCompletion ? "Lengkapi di Builder" : "Setujui & Terbitkan Surat Tugas"}
              aria-label={needsCompletion ? "Lengkapi di Builder" : "Setujui & Terbitkan Surat Tugas"}
            >
              {needsCompletion ? <Pencil className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            </button>
          )}

          {onQuickDownload && Boolean(letter.file_surat_path) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickDownload(letter);
              }}
              className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-surface-muted)] rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-success-fg)] transition-colors"
              title="Unduh Dokumen Dasar"
              aria-label="Unduh Dokumen Dasar"
            >
              <Download className="w-4 h-4" />
            </button>
          )}

          {onQuickEdit && letter.status !== "approved" && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickEdit(letter);
              }}
              className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-surface-muted)] rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-warning-fg)] transition-colors"
              title="Edit di Builder"
              aria-label="Edit di Builder"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}

          {isTrashView ? (
            onQuickRestore && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickRestore(letter.id);
                }}
                className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-surface-muted)] rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-success-fg)] transition-colors"
                title="Pulihkan dokumen"
                aria-label="Pulihkan dokumen"
              >
                <Undo2 className="w-4 h-4" />
              </button>
            )
          ) : (
            onQuickDelete && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickDelete?.(letter.id);
                }}
                className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-surface-muted)] rounded-lg text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-danger-fg)] transition-colors"
                title="Pindahkan ke sampah"
                aria-label="Pindahkan ke sampah"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )
          )}
          {isTrashView && onQuickForceDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onQuickForceDelete(letter.id);
              }}
              className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--ds-status-danger-bg)] rounded-lg text-[var(--ds-status-danger-fg)] transition-colors cursor-pointer"
              title="Hapus permanen"
              aria-label="Hapus permanen"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

        </div>
      </div>
    </div>
  );
}
