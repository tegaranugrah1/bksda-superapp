"use client";

import { useState, useEffect, useRef, FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Loader2, Save, X } from "lucide-react";
import { toast } from "sonner";
import type { CrudPageConfig } from "./types";

interface Props {
  open: boolean;
  onClose: () => void;
  config: CrudPageConfig;
  editingRecord: Record<string, unknown> | null;
}

function getInitialFormData(
  editingRecord: Record<string, unknown> | null,
  fields: Props["config"]["fields"]
): Record<string, unknown> {
  if (!editingRecord) return {};
  const initial: Record<string, unknown> = {};
  fields.forEach((f) => {
    if (f.type !== "file") initial[f.key] = editingRecord[f.key] ?? "";
  });
  return initial;
}

export default function CrudFormDrawer({
  open,
  onClose,
  config,
  editingRecord,
}: Props) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState<Record<string, unknown>>(() =>
    getInitialFormData(editingRecord, config.fields)
  );
  const [files, setFiles] = useState<Record<string, File>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isEditing = !!editingRecord;
  const prevOpenRef = useRef(open);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setFormData(getInitialFormData(editingRecord, config.fields));
      setFiles({});
    }
    prevOpenRef.current = open;
  }, [open, editingRecord, config.fields]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const hasFiles = Object.keys(files).length > 0;

      if (hasFiles) {
        const formPayload = new FormData();
        // Laravel requires _method=PUT for file uploads via POST
        if (isEditing) formPayload.append("_method", "PUT");
        Object.entries(formData).forEach(([k, v]) => {
          if (v !== undefined && v !== null) formPayload.append(k, String(v));
        });
        Object.entries(files).forEach(([k, f]) => formPayload.append(k, f));

        if (isEditing && editingRecord) {
          await api.post(
            `${config.apiEndpoint}/${editingRecord.id}`,
            formPayload,
            { headers: { "Content-Type": "multipart/form-data" } }
          );
          toast.success("Data berhasil diperbarui.");
        } else {
          await api.post(config.apiEndpoint, formPayload, {
            headers: { "Content-Type": "multipart/form-data" },
          });
          toast.success("Data berhasil ditambahkan.");
        }
      } else {
        if (isEditing && editingRecord) {
          await api.put(
            `${config.apiEndpoint}/${editingRecord.id}`,
            formData
          );
          toast.success("Data berhasil diperbarui.");
        } else {
          await api.post(config.apiEndpoint, formData);
          toast.success("Data berhasil ditambahkan.");
        }
      }

      queryClient.invalidateQueries({
        queryKey: [`cms-crud-${config.apiEndpoint}`],
      });
      onClose();
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal menyimpan data.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      data-module="cms"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? "Edit Data" : "Tambah Data"}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      <div className="relative w-full max-w-lg max-h-[85vh] bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-lg overflow-y-auto animate-in fade-in zoom-in-95 duration-200 p-6">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--ds-border-subtle)] mb-5">
          <h2 className="text-lg font-semibold text-[var(--ds-fg)]">
            {isEditing ? "Edit Data" : "Tambah Data"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {config.fields.map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
                {field.label} {field.required && "*"}
              </label>
              {field.type === "textarea" ? (
                <textarea
                  value={String(formData[field.key] ?? "")}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, [field.key]: e.target.value }))
                  }
                  rows={4}
                  placeholder={field.placeholder}
                  maxLength={field.maxLength}
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 py-3 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors resize-none"
                />
              ) : field.type === "select" ? (
                <select
                  value={String(formData[field.key] ?? "")}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, [field.key]: e.target.value }))
                  }
                  className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
                >
                  <option value="">— Pilih —</option>
                  {field.options?.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.type === "file" ? (
                <input
                  type="file"
                  accept={field.accept || "image/*"}
                  onChange={(e) => {
                    if (e.target.files?.[0])
                      setFiles((p) => ({
                        ...p,
                        [field.key]: e.target.files![0],
                      }));
                  }}
                  className="w-full text-sm text-[var(--ds-fg-secondary)] file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[var(--ds-accent-solid)] file:text-[var(--ds-accent-on-solid)] hover:file:bg-[var(--ds-accent-hover)] file:cursor-pointer"
                />
              ) : field.type === "checkbox" ? (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!formData[field.key]}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        [field.key]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded accent-[var(--module-primary)]"
                  />
                  <span className="text-sm text-[var(--ds-fg-secondary)]">
                    {field.placeholder}
                  </span>
                </label>
              ) : (
                <input
                  type={
                    field.type === "url"
                      ? "url"
                      : field.type === "number"
                        ? "number"
                        : "text"
                  }
                  value={String(formData[field.key] ?? "")}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, [field.key]: e.target.value }))
                  }
                  placeholder={field.placeholder}
                  maxLength={field.maxLength}
                  className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
                />
              )}
            </div>
          ))}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-11 rounded-xl font-semibold text-sm text-[var(--ds-fg)] bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] hover:bg-[var(--ds-secondary-hover)] transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-11 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              {isSubmitting ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
