"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  MapPin,
  MoveDown,
  MoveUp,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/layout/page-header";

type FieldType =
  | "text"
  | "textarea"
  | "radio"
  | "checkbox"
  | "select"
  | "date"
  | "file"
  | "gps_location";

interface FormField {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  max_files?: number;
}

interface DynamicFormDetail {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  is_active: boolean;
  fields: FormField[];
}

const FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: "text", label: "Teks Pendek" },
  { type: "textarea", label: "Paragraf" },
  { type: "radio", label: "Pilihan Ganda" },
  { type: "checkbox", label: "Kotak Centang" },
  { type: "select", label: "Dropdown" },
  { type: "date", label: "Tanggal" },
  { type: "file", label: "Unggah Berkas / Foto" },
  { type: "gps_location", label: "Titik Koordinat GPS" },
];

export default function DeReportingFormBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [fields, setFields] = useState<FormField[]>([]);
  const [isDirty, setIsDirty] = useState(false);

  const { data: form, isLoading } = useQuery<DynamicFormDetail>({
    queryKey: ["dr-form-builder", id],
    queryFn: async () => {
      const res = await api.get(`/dereporting/forms/${id}`);
      return res.data.data;
    },
  });

  useEffect(() => {
    if (form) {
      setTitle(form.title || "");
      setDescription(form.description || "");
      setIsActive(form.is_active ?? true);
      setFields(form.fields || []);
    }
  }, [form]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await api.put(`/dereporting/forms/${id}`, {
        title,
        description,
        is_active: isActive,
        fields,
      });
    },
    onSuccess: () => {
      toast.success("Perubahan formulir berhasil disimpan!");
      setIsDirty(false);
      queryClient.invalidateQueries({ queryKey: ["dr-form-builder", id] });
      queryClient.invalidateQueries({ queryKey: ["dr-dynamic-forms"] });
    },
    onError: () => {
      toast.error("Gagal menyimpan perubahan formulir.");
    },
  });

  const handleAddField = () => {
    const newField: FormField = {
      id: `f_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      label: "Pertanyaan Baru",
      type: "text",
      required: false,
    };
    setFields((prev) => [...prev, newField]);
    setIsDirty(true);
  };

  const handleUpdateField = (index: number, updates: Partial<FormField>) => {
    setFields((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], ...updates };
      if (
        updates.type &&
        ["radio", "checkbox", "select"].includes(updates.type) &&
        (!copy[index].options || copy[index].options?.length === 0)
      ) {
        copy[index].options = ["Opsi 1", "Opsi 2"];
      }
      return copy;
    });
    setIsDirty(true);
  };

  const handleDeleteField = (index: number) => {
    setFields((prev) => prev.filter((_, i) => i !== index));
    setIsDirty(true);
  };

  const handleMoveField = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= fields.length) return;

    setFields((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = temp;
      return copy;
    });
    setIsDirty(true);
  };

  const handleAddOption = (fieldIndex: number) => {
    setFields((prev) => {
      const copy = [...prev];
      const currentOptions = copy[fieldIndex].options || [];
      copy[fieldIndex].options = [
        ...currentOptions,
        `Opsi ${currentOptions.length + 1}`,
      ];
      return copy;
    });
    setIsDirty(true);
  };

  const handleUpdateOption = (
    fieldIndex: number,
    optIndex: number,
    val: string
  ) => {
    setFields((prev) => {
      const copy = [...prev];
      const opts = [...(copy[fieldIndex].options || [])];
      opts[optIndex] = val;
      copy[fieldIndex].options = opts;
      return copy;
    });
    setIsDirty(true);
  };

  const handleDeleteOption = (fieldIndex: number, optIndex: number) => {
    setFields((prev) => {
      const copy = [...prev];
      const opts = (copy[fieldIndex].options || []).filter(
        (_, i) => i !== optIndex
      );
      copy[fieldIndex].options = opts.length > 0 ? opts : ["Opsi 1"];
      return copy;
    });
    setIsDirty(true);
  };

  if (isLoading) {
    return (
      <div className="w-full p-16 flex flex-col items-center justify-center font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)] mb-3" />
        <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
          Membuka editor formulir...
        </p>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="w-full p-10 text-center space-y-3 font-sans">
        <p className="text-[var(--ds-fg-muted)] text-sm">
          Formulir tidak ditemukan.
        </p>
        <Link
          href="/dereporting/forms"
          className="text-xs font-semibold text-[var(--ds-accent-fg)] hover:underline"
        >
          Kembali ke Daftar Formulir
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div>
        <Link
          href="/dereporting/forms"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Kembali ke Daftar Formulir
        </Link>
      </div>

      <PageHeader
        title="Desain Formulir"
        description={
          <span className="font-mono text-xs">
            /lapor/{form.slug}
          </span>
        }
        className="lg:flex-wrap [&>div:first-child]:min-w-[280px]"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={`/lapor/${form.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 min-h-10 px-3.5 rounded-xl text-xs font-semibold border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] transition-colors"
            >
              Pratinjau
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={() => {
                setIsActive(!isActive);
                setIsDirty(true);
              }}
              className={`min-h-10 px-3.5 rounded-xl text-xs font-semibold border transition-colors ${
                isActive
                  ? "bg-[var(--ds-status-success-bg)] text-[var(--ds-status-success-fg)] border-[var(--ds-status-success-border)]"
                  : "bg-[var(--ds-status-neutral-bg)] text-[var(--ds-status-neutral-fg)] border-[var(--ds-status-neutral-border)]"
              }`}
            >
              {isActive ? "Status: Aktif" : "Status: Ditutup"}
            </button>

            <Button
              type="button"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className={`min-h-10 px-4 rounded-xl text-xs font-semibold gap-2 ${
                isDirty
                  ? "bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)]"
                  : "bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-muted)]"
              }`}
            >
              {saveMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              Simpan Perubahan
            </Button>
          </div>
        }
      />

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] border-t-4 border-t-[var(--module-primary)] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
            Judul Formulir
          </Label>
          <Input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Judul Formulir..."
            className="text-base font-semibold rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
            Deskripsi / Petunjuk Pengisian
          </Label>
          <Textarea
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Berikan arahan singkat bagi responden..."
            className="text-xs rounded-xl h-20 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)] leading-relaxed"
          />
        </div>
      </div>

      <div className="space-y-4">
        {fields.map((field, index) => {
          const isChoice = ["radio", "checkbox", "select"].includes(field.type);

          return (
            <div
              key={field.id}
              className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5 transition-colors"
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                  {index + 1}
                </span>

                <Input
                  value={field.label}
                  onChange={(e) =>
                    handleUpdateField(index, { label: e.target.value })
                  }
                  placeholder="Tuliskan pertanyaan di sini..."
                  className="flex-1 font-semibold text-sm rounded-xl bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                />

                <select
                  aria-label={`Tipe input pertanyaan ${index + 1}`}
                  value={field.type}
                  onChange={(e) =>
                    handleUpdateField(index, {
                      type: e.target.value as FieldType,
                    })
                  }
                  className="h-10 px-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl text-xs font-semibold text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] shrink-0"
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              {isChoice && (
                <div className="space-y-2.5 pl-0 sm:pl-10">
                  <Label className="text-[11px] font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider block">
                    Pilihan Opsi Responden:
                  </Label>

                  {(field.options || []).map((opt, optIdx) => (
                    <div key={optIdx} className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded-full border border-[var(--ds-border-control)] shrink-0" />
                      <Input
                        value={opt}
                        onChange={(e) =>
                          handleUpdateOption(index, optIdx, e.target.value)
                        }
                        placeholder={`Opsi ${optIdx + 1}`}
                        className="text-xs h-9 rounded-lg flex-1 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteOption(index, optIdx)}
                        aria-label={`Hapus opsi ${optIdx + 1}`}
                        title="Hapus Opsi"
                        className="inline-flex items-center justify-center min-h-9 min-w-9 text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-danger-fg)] rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleAddOption(index)}
                    className="text-xs font-semibold text-[var(--ds-accent-fg)] hover:bg-[var(--ds-accent-soft)] gap-1.5 rounded-lg px-3 min-h-9"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Tambah Opsi
                  </Button>
                </div>
              )}

              {!isChoice && (
                <div className="pl-0 sm:pl-10 text-xs text-[var(--ds-fg-muted)] italic">
                  {field.type === "text" &&
                    "Pratinjau: Input satu baris teks pendek."}
                  {field.type === "textarea" &&
                    "Pratinjau: Kotak paragraf teks panjang."}
                  {field.type === "date" &&
                    "Pratinjau: Pemilih kalender tanggal."}
                  {field.type === "file" && (
                    <div className="space-y-2 not-italic">
                      <p className="italic">
                        Pratinjau: Pemilih unggah berkas / foto (maks 10 MB per
                        berkas).
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                          Maksimal Jumlah Berkas:
                        </span>
                        <select
                          aria-label={`Maksimal jumlah berkas pertanyaan ${index + 1}`}
                          value={field.max_files || 5}
                          onChange={(e) =>
                            handleUpdateField(index, {
                              max_files: parseInt(e.target.value, 10),
                            })
                          }
                          className="h-9 px-2.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-lg text-xs font-semibold text-[var(--ds-fg)] tabular-nums"
                        >
                          {[1, 2, 3, 4, 5].map((num) => (
                            <option key={num} value={num}>
                              {num} Berkas
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {field.type === "gps_location" && (
                    <div className="text-[var(--ds-status-success-fg)] font-medium not-italic flex items-center gap-2">
                      <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        Pratinjau: Responden akan mengambil titik koordinat GPS
                        otomatis atau memilih pin di peta interaktif.
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-[var(--ds-border-subtle)] flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-[var(--ds-fg-secondary)]">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      handleUpdateField(index, { required: e.target.checked })
                    }
                    className="w-4 h-4 rounded accent-[var(--module-primary)]"
                  />
                  <span>Wajib Diisi</span>
                </label>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => handleMoveField(index, "up")}
                    aria-label={`Geser pertanyaan ${index + 1} ke atas`}
                    title="Geser ke Atas"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-35 text-[var(--ds-fg-muted)] transition-colors"
                  >
                    <MoveUp className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    disabled={index === fields.length - 1}
                    onClick={() => handleMoveField(index, "down")}
                    aria-label={`Geser pertanyaan ${index + 1} ke bawah`}
                    title="Geser ke Bawah"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg hover:bg-[var(--ds-surface-muted)] disabled:opacity-35 text-[var(--ds-fg-muted)] transition-colors"
                  >
                    <MoveDown className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteField(index)}
                    aria-label={`Hapus pertanyaan ${index + 1}`}
                    title="Hapus Pertanyaan"
                    className="inline-flex items-center justify-center min-h-9 min-w-9 rounded-lg hover:bg-[var(--ds-status-danger-bg)] text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-danger-fg)] transition-colors ml-1"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
        <Button
          type="button"
          onClick={handleAddField}
          className="flex-1 py-6 rounded-2xl border-2 border-dashed border-[var(--ds-accent-soft-border)] bg-[var(--ds-accent-soft)] hover:bg-[var(--module-accent)] text-[var(--ds-accent-fg)] font-semibold text-sm gap-2 transition-colors"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          Tambah Pertanyaan Baru
        </Button>

        {isDirty && (
          <Button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="min-h-12 px-6 rounded-2xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-sm font-semibold gap-2"
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" aria-hidden="true" />
            )}
            Simpan Perubahan
          </Button>
        )}
      </div>
    </div>
  );
}
