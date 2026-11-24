"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  ArrowRight,
  BookOpen,
  Camera,
  Inbox,
  Loader2,
  MapPin,
  Newspaper,
  Scale,
  Settings,
  TreePine,
  Video,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";

export default function CMSDashboardPage() {
  const { data: stats, isLoading } = useQuery({
    queryKey: ["cms-dashboard-stats"],
    queryFn: async () => {
      const endpoints = [
        { key: "informasi", url: "/cms/admin/informasi" },
        { key: "photos", url: "/cms/admin/photos" },
        { key: "videos", url: "/cms/admin/videos" },
        { key: "pesan", url: "/cms/admin/pesan?is_read=false" },
        { key: "buku", url: "/cms/admin/buku" },
        { key: "kawasan", url: "/cms/admin/kawasan" },
        { key: "tsl", url: "/cms/admin/tsl" },
        { key: "regulasi", url: "/cms/admin/regulasi" },
      ];

      const results = await Promise.all(
        endpoints.map((ep) =>
          api
            .get(ep.url, { params: { per_page: 1 } })
            .then((res) => ({
              key: ep.key,
              total: res.data?.total || res.data?.data?.length || 0,
            }))
            .catch(() => ({ key: ep.key, total: 0 }))
        )
      );

      return Object.fromEntries(results.map((r) => [r.key, r.total]));
    },
  });

  const statCards = [
    {
      label: "Total Berita",
      value: stats?.informasi ?? 0,
      icon: Newspaper,
      href: "/cms/informasi",
      tone:
        "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]",
    },
    {
      label: "Galeri Foto",
      value: stats?.photos ?? 0,
      icon: Camera,
      href: "/cms/photos",
      tone:
        "bg-[var(--ds-status-info-bg)] border-[var(--ds-status-info-border)] text-[var(--ds-status-info-fg)]",
    },
    {
      label: "Galeri Video",
      value: stats?.videos ?? 0,
      icon: Video,
      href: "/cms/videos",
      tone:
        "bg-[var(--ds-accent-soft)] border-[var(--ds-accent-soft-border)] text-[var(--ds-accent-fg)]",
    },
    {
      label: "Pesan Belum Dibaca",
      value: stats?.pesan ?? 0,
      icon: Inbox,
      href: "/cms/pesan",
      tone:
        "bg-[var(--ds-status-danger-bg)] border-[var(--ds-status-danger-border)] text-[var(--ds-status-danger-fg)]",
    },
    {
      label: "Buku Publikasi",
      value: stats?.buku ?? 0,
      icon: BookOpen,
      href: "/cms/buku",
      tone:
        "bg-[var(--ds-status-neutral-bg)] border-[var(--ds-status-neutral-border)] text-[var(--ds-status-neutral-fg)]",
    },
    {
      label: "Kawasan Konservasi",
      value: stats?.kawasan ?? 0,
      icon: MapPin,
      href: "/cms/kawasan",
      tone:
        "bg-[var(--ds-status-success-bg)] border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)]",
    },
    {
      label: "Spesies TSL",
      value: stats?.tsl ?? 0,
      icon: TreePine,
      href: "/cms/tsl",
      tone:
        "bg-[var(--ds-status-success-bg)] border-[var(--ds-status-success-border)] text-[var(--ds-status-success-fg)]",
    },
    {
      label: "Dokumen Regulasi",
      value: stats?.regulasi ?? 0,
      icon: Scale,
      href: "/cms/regulasi",
      tone:
        "bg-[var(--ds-status-warning-bg)] border-[var(--ds-status-warning-border)] text-[var(--ds-status-warning-fg)]",
    },
  ];

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="CMS Dashboard"
        description="Ikhtisar seluruh konten dan publikasi website resmi BKSDA Kalimantan Timur."
        actions={
          <Link
            href="/cms/website"
            className="inline-flex items-center gap-2 min-h-10 px-4 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-xs font-semibold text-[var(--ds-fg)] transition-colors"
          >
            <Settings
              className="w-4 h-4 text-[var(--ds-accent-fg)]"
              aria-hidden="true"
            />
            Pengaturan Website
          </Link>
        }
      />

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl shadow-xs">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--ds-accent-fg)] mb-3" />
          <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
            Memuat statistik konten...
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.label}
                href={card.href}
                className="group bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 rounded-2xl p-5 flex items-start gap-4 shadow-xs transition-colors"
              >
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${card.tone}`}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-2xl font-semibold text-[var(--ds-fg)] tabular-nums">
                    {card.value}
                  </p>
                  <p className="text-xs text-[var(--ds-fg-muted)] group-hover:text-[var(--ds-accent-fg)] font-medium mt-0.5 transition-colors">
                    {card.label}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs">
        <h2 className="text-base font-semibold text-[var(--ds-fg)] mb-4">
          Panduan Cepat
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <Link
            href="/cms/informasi/create"
            className="group bg-[var(--ds-surface-muted)]/60 rounded-xl p-4 border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 transition-colors space-y-1.5"
          >
            <p className="font-semibold text-[var(--ds-accent-fg)] flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <Newspaper className="w-4 h-4" aria-hidden="true" />
                Menulis Berita
              </span>
              <ArrowRight
                className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100"
                aria-hidden="true"
              />
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)] leading-relaxed">
              Buka menu <strong>Berita</strong>, klik tombol{" "}
              <strong>Tulis Berita</strong>, isi konten lalu terbitkan.
            </p>
          </Link>

          <Link
            href="/cms/photos"
            className="group bg-[var(--ds-surface-muted)]/60 rounded-xl p-4 border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 transition-colors space-y-1.5"
          >
            <p className="font-semibold text-[var(--ds-accent-fg)] flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4" aria-hidden="true" />
                Mengunggah Foto
              </span>
              <ArrowRight
                className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100"
                aria-hidden="true"
              />
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)] leading-relaxed">
              Buka menu <strong>Galeri Foto</strong>, unggah berkas gambar, lalu
              lengkapi judul dan album.
            </p>
          </Link>

          <Link
            href="/cms/website"
            className="group bg-[var(--ds-surface-muted)]/60 rounded-xl p-4 border border-[var(--ds-border-subtle)] hover:border-[var(--module-primary)]/45 transition-colors space-y-1.5"
          >
            <p className="font-semibold text-[var(--ds-accent-fg)] flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <Settings className="w-4 h-4" aria-hidden="true" />
                Pengaturan Website
              </span>
              <ArrowRight
                className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100"
                aria-hidden="true"
              />
            </p>
            <p className="text-xs text-[var(--ds-fg-muted)] leading-relaxed">
              Kelola logo instansi, alamat kantor, kontak resmi, dan tautan
              media sosial website publik.
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}
