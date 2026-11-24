"use client";

import { useState, useEffect, useRef, FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { ImagePlus, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";

function Field({
  label,
  field,
  type = "text",
  value,
  onChange,
}: {
  label: string;
  field: string;
  type?: string;
  value: string;
  onChange: (field: string, value: string) => void;
}) {
  if (type === "textarea") {
    return (
      <div>
        <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
          {label}
        </label>
        <textarea
          value={value}
          onChange={(e) => onChange(field, e.target.value)}
          rows={3}
          className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 py-3 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors resize-none"
        />
      </div>
    );
  }
  return (
    <div>
      <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(field, e.target.value)}
        className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
      />
    </div>
  );
}

export default function WebsiteSettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [logo, setLogo] = useState<File | null>(null);
  const [favicon, setFavicon] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const prevDataRef = useRef<unknown>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["cms-website-settings"],
    queryFn: async () => (await api.get("/cms/admin/website")).data?.data,
  });

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (data && data !== prevDataRef.current) {
      prevDataRef.current = data;
      setForm(data as Record<string, unknown>);
    }
  }, [data]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const handleChange = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload = new FormData();
      const fields = [
        "nama_instansi",
        "alamat",
        "telepon",
        "email",
        "fax",
        "tentang",
        "facebook",
        "instagram",
        "youtube",
        "twitter",
      ];
      fields.forEach((f) => {
        if (form[f]) payload.append(f, String(form[f]));
      });
      if (logo) payload.append("logo", logo);
      if (favicon) payload.append("favicon", favicon);

      await api.put("/cms/admin/website", payload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast.success("Pengaturan website berhasil disimpan.");
      queryClient.invalidateQueries({ queryKey: ["cms-website-settings"] });
    } catch {
      toast.error("Gagal menyimpan pengaturan.");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="w-full p-16 flex flex-col items-center justify-center text-[var(--ds-accent-fg)]">
        <Loader2 className="w-8 h-8 animate-spin mb-2" />
        <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
          Memuat pengaturan website...
        </p>
      </div>
    );
  }

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Pengaturan Website"
        description="Konfigurasi identitas, kontak resmi, media sosial, dan logo website publik BKSDA."
      />

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
          <h2 className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
            Identitas Instansi
          </h2>
          <Field
            label="Nama Instansi"
            field="nama_instansi"
            value={String(form.nama_instansi ?? "")}
            onChange={handleChange}
          />
          <Field
            label="Alamat"
            field="alamat"
            type="textarea"
            value={String(form.alamat ?? "")}
            onChange={handleChange}
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field
              label="Telepon"
              field="telepon"
              value={String(form.telepon ?? "")}
              onChange={handleChange}
            />
            <Field
              label="Email"
              field="email"
              type="email"
              value={String(form.email ?? "")}
              onChange={handleChange}
            />
            <Field
              label="Fax"
              field="fax"
              value={String(form.fax ?? "")}
              onChange={handleChange}
            />
          </div>
          <Field
            label="Tentang (Footer)"
            field="tentang"
            type="textarea"
            value={String(form.tentang ?? "")}
            onChange={handleChange}
          />
        </div>

        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
          <h2 className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
            Sosial Media
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field
              label="Facebook"
              field="facebook"
              type="url"
              value={String(form.facebook ?? "")}
              onChange={handleChange}
            />
            <Field
              label="Instagram"
              field="instagram"
              type="url"
              value={String(form.instagram ?? "")}
              onChange={handleChange}
            />
            <Field
              label="YouTube"
              field="youtube"
              type="url"
              value={String(form.youtube ?? "")}
              onChange={handleChange}
            />
            <Field
              label="Twitter / X"
              field="twitter"
              type="url"
              value={String(form.twitter ?? "")}
              onChange={handleChange}
            />
          </div>
        </div>

        <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
          <h2 className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
            Branding
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
                Logo
              </label>
              <label className="flex items-center gap-3 bg-[var(--ds-surface-muted)]/60 border-2 border-dashed border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)] rounded-xl px-4 py-4 cursor-pointer transition-colors">
                <ImagePlus
                  className="w-5 h-5 text-[var(--ds-fg-muted)]"
                  aria-hidden="true"
                />
                <span className="text-sm text-[var(--ds-fg-secondary)]">
                  {logo ? logo.name : "Pilih logo..."}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onChange={(e) => setLogo(e.target.files?.[0] || null)}
                />
              </label>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
                Favicon
              </label>
              <label className="flex items-center gap-3 bg-[var(--ds-surface-muted)]/60 border-2 border-dashed border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)] rounded-xl px-4 py-4 cursor-pointer transition-colors">
                <ImagePlus
                  className="w-5 h-5 text-[var(--ds-fg-muted)]"
                  aria-hidden="true"
                />
                <span className="text-sm text-[var(--ds-fg-secondary)]">
                  {favicon ? favicon.name : "Pilih favicon..."}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onChange={(e) => setFavicon(e.target.files?.[0] || null)}
                />
              </label>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-2 min-h-11 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] px-6 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
        >
          {isSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" aria-hidden="true" />
          )}
          Simpan Pengaturan
        </button>
      </form>
    </div>
  );
}
