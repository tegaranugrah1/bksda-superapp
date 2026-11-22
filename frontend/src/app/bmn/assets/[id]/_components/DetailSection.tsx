"use client";

import React from "react";
import { cn } from "@/lib/utils";

export function DetailSection({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-[var(--ds-surface)] rounded-2xl shadow-xs border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-800/30 flex items-center gap-3">
        <span className="p-2 rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)]">{icon}</span>
        <h2 className="text-xs font-bold text-[var(--ds-fg)] uppercase tracking-wider">{title}</h2>
      </div>
      <div className="divide-y divide-slate-200/70 dark:divide-zinc-800">{children}</div>
    </div>
  );
}

export function DetailRow({ label, value, badge }: { label: string; value: string | number | null | undefined; badge?: React.ReactNode }) {
  const display = value === null || value === undefined || value === "" || value === 0 ? "-" : String(value);
  const isEmpty = display === "-";
  return (
    <div className="flex hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className={cn("w-3/5 min-w-0 break-words px-3 sm:px-5 py-3 text-xs flex items-center gap-2", isEmpty ? "text-[var(--ds-fg-muted)]" : "text-[var(--ds-fg)] font-medium")}>
        {display}
        {badge}
      </div>
    </div>
  );
}

export function FormInputRow({
  label,
  value,
  onChange,
  isEditMode,
  type = "text",
  badge,
  placeholder,
}: {
  label: string;
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  isEditMode: boolean;
  type?: "text" | "number" | "date";
  badge?: React.ReactNode;
  placeholder?: string;
}) {
  if (!isEditMode) {
    return <DetailRow label={label} value={value} badge={badge} />;
  }
  return (
    <div className="flex items-center hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className="w-3/5 min-w-0 break-words px-3 sm:px-5 py-2 flex items-center gap-2">
        <input
          aria-label={label}
          type={type}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder || `Isi ${label}...`}
          className="w-full min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs text-[var(--ds-fg)] focus-visible:outline-2 focus-visible:outline-[var(--ds-accent-fg)] focus-visible:outline-offset-2"
        />
        {badge}
      </div>
    </div>
  );
}

export function FormSelectRow({
  label,
  value,
  onChange,
  isEditMode,
  options,
  placeholder = "Pilih...",
  badge,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string) => void;
  isEditMode: boolean;
  options: string[];
  placeholder?: string;
  badge?: React.ReactNode;
}) {
  if (!isEditMode) {
    return <DetailRow label={label} value={value} badge={badge} />;
  }
  return (
    <div className="flex items-center hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className="w-3/5 min-w-0 break-words px-3 sm:px-5 py-2 flex items-center gap-2">
        <select
          aria-label={label}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs text-[var(--ds-fg)] focus-visible:outline-2 focus-visible:outline-[var(--ds-accent-fg)] focus-visible:outline-offset-2"
        >
          <option value="">{placeholder}</option>
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        {badge}
      </div>
    </div>
  );
}

export function FormCurrencyRow({
  label,
  value,
  onChange,
  isEditMode,
}: {
  label: string;
  value: number | string | null | undefined;
  onChange: (value: string) => void;
  isEditMode: boolean;
}) {
  if (!isEditMode) {
    const num = Number(value) || 0;
    return <CurrencyRow label={label} value={num} />;
  }
  return (
    <div className="flex items-center hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className="w-3/5 min-w-0 break-words px-3 sm:px-5 py-2">
        <div className="flex items-center min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] bmn-currency-field focus-within:outline-2 focus-within:outline-[var(--ds-accent-fg)] focus-within:outline-offset-2">
          <span className="text-xs text-[var(--ds-fg-muted)] mr-2 font-medium">Rp</span>
          <input
            aria-label={label}
            type="text"
            value={value ? Number(String(value).replace(/\D/g, "")).toLocaleString("id-ID") : ""}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, "");
              onChange(raw);
            }}
            placeholder="0"
            className="w-full text-xs bg-transparent outline-none text-[var(--ds-fg)] font-medium tabular-nums"
          />
        </div>
      </div>
    </div>
  );
}

export function FormEmployeeRow({
  label,
  value,
  onChange,
  isEditMode,
  employees,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string) => void;
  isEditMode: boolean;
  employees: Array<{ id: string | number; nama_lengkap?: string; name?: string; nip?: string }>;
}) {
  if (!isEditMode) {
    return <DetailRow label={label} value={value} />;
  }
  const datalistId = `emp-list-${label.replace(/[^a-zA-Z0-9]/g, "_")}`;
  return (
    <div className="flex items-center hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className="w-3/5 min-w-0 break-words px-3 sm:px-5 py-2">
        <input
          aria-label={label}
          list={datalistId}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Pilih atau ketik nama pegawai..."
          className="w-full min-h-11 px-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-[var(--ds-surface)] text-xs text-[var(--ds-fg)] focus-visible:outline-2 focus-visible:outline-[var(--ds-accent-fg)] focus-visible:outline-offset-2"
        />
        <datalist id={datalistId}>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.nama_lengkap || emp.name || ""}>
              {emp.nip ? `NIP: ${emp.nip}` : ""}
            </option>
          ))}
        </datalist>
      </div>
    </div>
  );
}

export function CurrencyRow({ label, value }: { label: string; value: number | null | undefined }) {
  const num = value || 0;
  const display = num === 0 ? "-" : new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(num);
  const isEmpty = num === 0;
  return (
    <div className="flex hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className={cn("w-3/5 min-w-0 break-words px-3 sm:px-5 py-3 text-xs font-bold tabular-nums", isEmpty ? "text-[var(--ds-fg-muted)]" : "text-[var(--ds-fg)]")}>{display}</div>
    </div>
  );
}

export function AreaRow({ label, value }: { label: string; value: number | null | undefined }) {
  const num = value || 0;
  const display = num === 0 ? "-" : `${num.toLocaleString("id-ID")} m²`;
  const isEmpty = num === 0;
  return (
    <div className="flex hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition-colors duration-150">
      <div className="w-2/5 px-3 sm:px-5 py-3 text-xs font-semibold text-[var(--ds-fg-muted)]">{label}</div>
      <div className={cn("w-3/5 min-w-0 break-words px-3 sm:px-5 py-3 text-xs tabular-nums", isEmpty ? "text-[var(--ds-fg-muted)]" : "text-[var(--ds-fg)] font-medium")}>{display}</div>
    </div>
  );
}
