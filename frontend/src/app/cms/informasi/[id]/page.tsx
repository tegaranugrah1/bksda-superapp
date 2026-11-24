"use client";

import { useState, FormEvent, useEffect, useMemo } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useParams } from "next/navigation";
import { api } from "@/lib/api";
import { sanitizeHtml } from "@/lib/utils";
import { ArrowLeft, ImagePlus, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import dynamic from "next/dynamic";
import { PageHeader } from "@/components/layout/page-header";

const ReactQuill = dynamic(() => import("react-quill-new"), { ssr: false });
import "react-quill-new/dist/quill.snow.css";

interface Category {
  id: number;
  nama: string;
}

interface InformasiData {
  id: number;
  judul: string;
  konten: string;
  category_id: number | null;
  sumber: string;
  is_published: boolean;
  thumbnail_path: string | null;
}

const QUILL_MODULES = {
  toolbar: [
    [{ header: [1, 2, 3, false] }],
    ["bold", "italic", "underline", "strike"],
    [{ align: [] }],
    [{ list: "ordered" }, { list: "bullet" }],
    [{ indent: "-1" }, { indent: "+1" }],
    ["blockquote", "code-block"],
    ["link", "image"],
    [{ color: [] }, { background: [] }],
    ["clean"],
  ],
};

const QUILL_FORMATS = [
  "header",
  "bold",
  "italic",
  "underline",
  "strike",
  "align",
  "list",
  "indent",
  "blockquote",
  "code-block",
  "link",
  "image",
  "color",
  "background",
];

export default function EditInformasiPage() {
  const router = useRouter();
  const params = useParams();
  const queryClient = useQueryClient();
  const id = params.id as string;

  const modules = useMemo(() => QUILL_MODULES, []);

  const { data: informasi, isLoading: isLoadingInformasi } =
    useQuery<InformasiData>({
      queryKey: ["cms-informasi-edit", id],
      queryFn: async () => {
        const res = await api.get(`/cms/admin/informasi/${id}`);
        return res.data?.data || res.data;
      },
    });

  const [judul, setJudul] = useState("");
  const [konten, setKonten] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [sumber, setSumber] = useState("");
  const [isPublished, setIsPublished] = useState(false);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [thumbnailPreview, setThumbnailPreview] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (informasi) {
      setJudul(informasi.judul ?? "");
      setKonten(informasi.konten ?? "");
      setCategoryId(informasi.category_id?.toString() ?? "");
      setSumber(informasi.sumber ?? "");
      setIsPublished(informasi.is_published ?? false);
      if (informasi.thumbnail_path) {
        setThumbnailPreview(
          `${process.env.NEXT_PUBLIC_STORAGE_URL}/${informasi.thumbnail_path}`
        );
      }
    }
  }, [informasi]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const { data: categories } = useQuery({
    queryKey: ["cms-categories"],
    queryFn: async () => {
      const res = await api.get<{ data: Category[] }>("/cms/admin/categories");
      return res.data?.data || [];
    },
  });

  const handleThumbnailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setThumbnail(file);
      setThumbnailPreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!judul.trim()) {
      toast.error("Judul berita wajib diisi.");
      return;
    }
    if (!konten.trim()) {
      toast.error("Konten berita wajib diisi.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = new FormData();
      payload.append("_method", "PUT");
      payload.append("judul", judul);
      payload.append("konten", sanitizeHtml(konten));
      if (categoryId) payload.append("category_id", categoryId);
      if (sumber) payload.append("sumber", sumber);
      payload.append("is_published", isPublished ? "1" : "0");
      if (thumbnail) payload.append("thumbnail", thumbnail);

      await api.post(`/cms/admin/informasi/${id}`, payload, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      toast.success(
        isPublished
          ? "Berita berhasil diperbarui dan diterbitkan!"
          : "Berita berhasil diperbarui."
      );
      queryClient.invalidateQueries({ queryKey: ["cms-informasi"] });
      queryClient.invalidateQueries({ queryKey: ["cms-informasi-edit", id] });
      router.push("/cms/informasi");
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal memperbarui berita.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingInformasi) {
    return (
      <div className="flex items-center justify-center py-20 text-[var(--ds-accent-fg)]">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div>
        <Link
          href="/cms/informasi"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ds-fg-secondary)] hover:text-[var(--ds-accent-fg)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Kembali ke Daftar Berita
        </Link>
      </div>

      <PageHeader
        title="Edit Berita"
        description="Perbarui konten berita website resmi BKSDA Kalimantan Timur."
      />

      <form
        onSubmit={handleSubmit}
        className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div>
          <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
            Judul Berita *
          </label>
          <input
            type="text"
            value={judul}
            onChange={(e) => setJudul(e.target.value)}
            maxLength={500}
            placeholder="Contoh: BKSDA Lepasliarkan 5 Ekor Elang Jawa ke Habitat Asli"
            className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
              Kategori
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
            >
              <option value="">— Pilih Kategori —</option>
              {categories?.map((cat: Category) => (
                <option key={cat.id} value={cat.id}>
                  {cat.nama}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
              Sumber
            </label>
            <input
              type="text"
              value={sumber}
              onChange={(e) => setSumber(e.target.value)}
              maxLength={255}
              placeholder="Opsional: Humas BKSDA Kaltim"
              className="w-full h-11 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-xl px-4 text-sm text-[var(--ds-fg)] placeholder:text-[var(--ds-fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)] transition-colors"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
            Thumbnail
          </label>
          <div className="flex items-start gap-4">
            <label className="flex-1 flex items-center justify-center gap-3 bg-[var(--ds-surface-muted)]/60 border-2 border-dashed border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)] rounded-xl px-4 py-6 cursor-pointer transition-colors group">
              <ImagePlus
                className="w-6 h-6 text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] transition-colors"
                aria-hidden="true"
              />
              <span className="text-sm text-[var(--ds-fg-secondary)]">
                {thumbnail ? thumbnail.name : "Klik untuk unggah gambar"}
              </span>
              <input
                type="file"
                className="hidden"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleThumbnailChange}
              />
            </label>
            {thumbnailPreview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbnailPreview}
                alt="Preview"
                className="w-24 h-24 rounded-xl object-cover border border-[var(--ds-border-subtle)]"
              />
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--ds-fg-secondary)] uppercase tracking-wide mb-1.5">
            Konten Berita *
          </label>
          <div className="rounded-xl overflow-hidden border border-[var(--ds-border-subtle)] [&_.ql-toolbar.ql-snow]:!bg-[var(--ds-surface-muted)] [&_.ql-toolbar.ql-snow]:!border-0 [&_.ql-toolbar.ql-snow]:!border-b [&_.ql-toolbar.ql-snow]:!border-[var(--ds-border-subtle)] [&_.ql-container.ql-snow]:!border-none [&_.ql-editor]:!bg-[var(--ds-surface)] [&_.ql-editor]:!text-[var(--ds-fg)] [&_.ql-editor]:!min-h-[350px] [&_.ql-editor]:!text-base [&_.ql-editor]:!leading-relaxed [&_.ql-editor.ql-blank::before]:!text-[var(--ds-fg-muted)] [&_.ql-snow_.ql-stroke]:!stroke-[var(--ds-fg-secondary)] [&_.ql-snow_.ql-fill]:!fill-[var(--ds-fg-secondary)] [&_.ql-snow_.ql-picker-label]:!text-[var(--ds-fg-secondary)]">
            <ReactQuill
              theme="snow"
              value={konten}
              onChange={setKonten}
              modules={modules}
              formats={QUILL_FORMATS}
              placeholder="Tulis konten berita di sini..."
            />
          </div>
        </div>

        <div className="flex items-center gap-3 bg-[var(--ds-surface-muted)]/60 border border-[var(--ds-border-subtle)] rounded-xl p-4">
          <input
            type="checkbox"
            id="publish"
            checked={isPublished}
            onChange={(e) => setIsPublished(e.target.checked)}
            className="w-4 h-4 rounded accent-[var(--module-primary)]"
          />
          <label
            htmlFor="publish"
            className="text-sm text-[var(--ds-fg)] font-medium cursor-pointer"
          >
            Terbitkan setelah disimpan
          </label>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 min-h-11 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] px-6 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 w-full md:w-auto"
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" aria-hidden="true" />
          )}
          {isSubmitting ? "Menyimpan..." : "Perbarui Berita"}
        </button>
      </form>
    </div>
  );
}
