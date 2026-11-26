"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  Download,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import api from "@/lib/api";
import { formatBytes } from "@/lib/utils";

function getFileIcon(mime: string) {
  const m = (mime || "").toLowerCase();
  if (m.includes("image"))
    return (
      <FileImage
        className="w-11 h-11 text-[var(--ds-accent-fg)]"
        aria-hidden="true"
      />
    );
  if (m.includes("video"))
    return (
      <FileVideo
        className="w-11 h-11 text-[var(--ds-status-info-fg)]"
        aria-hidden="true"
      />
    );
  if (m.includes("pdf"))
    return (
      <FileText
        className="w-11 h-11 text-[var(--ds-status-danger-fg)]"
        aria-hidden="true"
      />
    );
  if (m.includes("sheet") || m.includes("excel") || m.includes("csv"))
    return (
      <FileSpreadsheet
        className="w-11 h-11 text-[var(--ds-status-success-fg)]"
        aria-hidden="true"
      />
    );
  if (m.includes("zip") || m.includes("tar") || m.includes("rar"))
    return (
      <FileArchive
        className="w-11 h-11 text-[var(--ds-status-warning-fg)]"
        aria-hidden="true"
      />
    );
  return (
    <File className="w-11 h-11 text-[var(--ds-fg-muted)]" aria-hidden="true" />
  );
}

interface PublicFileInfo {
  token: string;
  file_name: string;
  size_bytes: number;
  mime_type: string;
  requires_password: boolean;
  expires_at: string | null;
  created_at: string;
}

export default function PublicSharePage() {
  const params = useParams();
  const token = params?.token as string;

  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [fileInfo, setFileInfo] = useState<PublicFileInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;

    api
      .get(`/drive/s/${token}`)
      .then((res) => {
        setFileInfo(res.data);
      })
      .catch((err: unknown) => {
        const e = err as { response?: { data?: { message?: string } } };
        const msg =
          e?.response?.data?.message ||
          "Tautan berkas ini tidak ditemukan, telah dicabut, atau sudah kedaluwarsa.";
        setError(msg);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [token]);

  const handleDownload = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (fileInfo?.requires_password && !password.trim()) {
      setPasswordError("Harap masukkan kata sandi dokumen.");
      return;
    }

    setDownloading(true);
    setPasswordError(null);

    try {
      const res = await api.post(`/drive/s/${token}/download`, {
        password: password.trim() || undefined,
      });

      if (res.data?.url) {
        toast.success("Mengunduh berkas...");
        window.location.href = res.data.url;
      }
    } catch (err: unknown) {
      const e = err as {
        response?: { status?: number; data?: { message?: string } };
      };
      if (e?.response?.status === 401) {
        setPasswordError(
          e?.response?.data?.message || "Kata sandi yang Anda masukkan salah."
        );
      } else if (e?.response?.status === 429) {
        const rateMsg =
          e?.response?.data?.message ||
          "Terlalu banyak percobaan. Harap tunggu beberapa saat.";
        setPasswordError(rateMsg);
        toast.error(rateMsg);
      } else {
        toast.error(
          e?.response?.data?.message || "Gagal mengunduh berkas."
        );
      }
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      data-module="drive"
      className="min-h-screen bg-[var(--ds-canvas)] text-[var(--ds-fg)] font-sans flex flex-col items-center p-4 sm:p-6 md:p-10"
    >
      <header className="w-full max-w-xl flex items-center justify-between pb-5 border-b border-[var(--ds-border-subtle)]">
        <div className="flex items-center gap-3">
          <Image
            src="/logo_bksda.png"
            alt="Logo BKSDA"
            width={36}
            height={36}
            className="object-contain"
            priority
          />
          <div>
            <h1 className="text-sm font-semibold text-[var(--ds-accent-fg)] leading-tight">
              BKSDA Kalimantan Timur
            </h1>
            <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
              Layanan Berbagi Dokumen Resmi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] text-xs font-semibold border border-[var(--ds-accent-soft-border)]">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tautan Aman</span>
        </div>
      </header>

      <main className="w-full max-w-md my-auto py-8">
        {loading ? (
          <div className="bg-[var(--ds-surface)] rounded-2xl border border-[var(--ds-border-subtle)] p-10 text-center shadow-xs space-y-4">
            <Loader2 className="w-9 h-9 text-[var(--ds-accent-fg)] animate-spin mx-auto" />
            <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
              Menghubungkan ke BKSDA Drive...
            </p>
          </div>
        ) : error ? (
          <div className="bg-[var(--ds-surface)] rounded-2xl border border-[var(--ds-status-danger-border)] p-8 text-center shadow-xs space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[var(--ds-status-danger-bg)] border border-[var(--ds-status-danger-border)] text-[var(--ds-status-danger-fg)] flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--ds-fg)]">
                Tautan Tidak Dapat Dibuka
              </h2>
              <p className="text-xs text-[var(--ds-fg-muted)] mt-1 max-w-xs mx-auto">
                {error}
              </p>
            </div>
          </div>
        ) : fileInfo ? (
          <div className="bg-[var(--ds-surface)] rounded-2xl border border-[var(--ds-border-subtle)] p-6 sm:p-8 shadow-xs space-y-6">
            <div className="text-center space-y-3">
              <div className="w-20 h-20 rounded-2xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] flex items-center justify-center mx-auto">
                {getFileIcon(fileInfo.mime_type)}
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--ds-fg)] break-words line-clamp-2 px-2">
                  {fileInfo.file_name}
                </h2>
                <div className="flex items-center justify-center gap-2 text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
                  <span>{formatBytes(fileInfo.size_bytes)}</span>
                  <span aria-hidden="true">•</span>
                  <span>
                    {fileInfo.mime_type.split("/")[1]?.toUpperCase() || "FILE"}
                  </span>
                </div>
              </div>
            </div>

            {fileInfo.expires_at && (
              <div className="flex items-center justify-center gap-1.5 text-xs font-medium bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)] rounded-xl py-2 px-3 tabular-nums">
                <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Berlaku hingga:{" "}
                  {new Date(fileInfo.expires_at).toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            )}

            {fileInfo.requires_password ? (
              <form onSubmit={handleDownload} className="space-y-4">
                <div className="space-y-1.5 text-left">
                  <Label
                    htmlFor="share-password"
                    className="text-xs font-semibold text-[var(--ds-fg)] flex items-center gap-1.5"
                  >
                    <Lock
                      className="w-3.5 h-3.5 text-[var(--ds-accent-fg)]"
                      aria-hidden="true"
                    />
                    <span>Kata Sandi Dokumen</span>
                  </Label>
                  <Input
                    id="share-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPasswordError(null);
                    }}
                    placeholder="Masukkan kata sandi..."
                    className="rounded-xl text-xs h-10 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                    autoFocus
                  />
                  {passwordError && (
                    <p className="text-xs text-[var(--ds-status-danger-fg)] font-medium">
                      {passwordError}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={downloading}
                  className="w-full min-h-11 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs transition-colors gap-2"
                >
                  {downloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Memverifikasi sandi...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" aria-hidden="true" />
                      <span>Buka & Unduh Berkas</span>
                    </>
                  )}
                </Button>
              </form>
            ) : (
              <Button
                type="button"
                onClick={() => handleDownload()}
                disabled={downloading}
                className="w-full min-h-11 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs transition-colors gap-2"
              >
                {downloading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menyiapkan unduhan...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Unduh Berkas Sekarang</span>
                  </>
                )}
              </Button>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
