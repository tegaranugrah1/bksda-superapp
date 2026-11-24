"use client";

import React, { useState, useEffect } from "react";
import {
  Mail,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  RefreshCw,
  Send,
  Pencil,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { api } from "@/lib/api";

interface EmailConnectDialogProps {
  currentEmail?: string | null;
  isVerified?: boolean;
  initialCooldown?: number;
  onSuccess?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showBanner?: boolean;
}

export function EmailConnectDialog({
  currentEmail,
  isVerified = false,
  initialCooldown = 0,
  onSuccess,
  open: controlledOpen,
  onOpenChange,
  showBanner = true,
}: EmailConnectDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showChangeForm, setShowChangeForm] = useState(false);
  const [cooldown, setCooldown] = useState(initialCooldown);

  useEffect(() => {
    setCooldown(initialCooldown);
  }, [initialCooldown]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const isLocalEmail =
    !currentEmail || currentEmail.toLowerCase().endsWith(".local");
  const needsVerification = isLocalEmail || !isVerified;

  useEffect(() => {
    if (open) {
      if (currentEmail && !currentEmail.toLowerCase().endsWith(".local")) {
        setNewEmail(currentEmail);
        setShowChangeForm(false);
      } else {
        setNewEmail("");
        setShowChangeForm(true);
      }
      setErrorMsg(null);
      setCurrentPassword("");
    }
  }, [open, currentEmail]);

  // One-click Resend Verification to existing email (no password needed!)
  const handleResendVerification = async () => {
    setResending(true);
    setErrorMsg(null);
    try {
      const resp = await api.post("/email/verification-notification");
      setCooldown(resp.data?.cooldown_seconds || 60);
      toast.success(
        resp.data?.message || "Tautan verifikasi baru berhasil dikirim ke email Anda!"
      );
      setOpen(false);
      onSuccess?.();
    } catch (err: unknown) {
      const errorObj = err as {
        response?: {
          status?: number;
          data?: { message?: string; error?: string; retry_after?: number };
        };
      };
      if (errorObj?.response?.status === 429 && errorObj?.response?.data?.retry_after) {
        setCooldown(errorObj?.response?.data?.retry_after);
      }
      const msg =
        errorObj?.response?.data?.message ||
        errorObj?.response?.data?.error ||
        "Gagal mengirim ulang email verifikasi.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  // Change Email Submit (requires current password)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const emailTrimmed = newEmail.trim().toLowerCase();
    if (!emailTrimmed) {
      setErrorMsg("Alamat email wajib diisi.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) { setErrorMsg("Format alamat email tidak valid."); return; }
    if (emailTrimmed.endsWith(".local")) {
      setErrorMsg("Alamat email tidak boleh menggunakan domain internal .local.");
      return;
    }
    if (!currentPassword) {
      setErrorMsg("Kata sandi akun saat ini wajib diisi untuk verifikasi keamanan.");
      return;
    }

    setLoading(true);
    try {
      const resp = await api.put("/me/email", {
        email: emailTrimmed,
        current_password: currentPassword,
      });

      setCooldown(resp.data?.cooldown_seconds || 60);
      toast.success(
        resp.data?.message || `Tautan verifikasi berhasil dikirim ke ${emailTrimmed}!`
      );
      setOpen(false);
      setNewEmail("");
      setCurrentPassword("");
      onSuccess?.();
    } catch (err: unknown) {
      const errorObj = err as {
        response?: {
          status?: number;
          data?: { message?: string; error?: string; retry_after?: number };
        };
      };
      const msg =
        errorObj?.response?.data?.message ||
        errorObj?.response?.data?.error ||
        "Gagal memperbarui email akun.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {showBanner && needsVerification && (
        <div className="w-full rounded-[var(--radius-lg)] border border-[var(--ds-status-warning-border)] bg-[var(--ds-status-warning-bg)] px-4 py-3 shadow-[var(--shadow-sm)]">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--ds-surface)] border border-[var(--ds-status-warning-border)] text-[var(--color-warning)]">
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[var(--ds-status-warning-fg)] leading-snug">
                  {isLocalEmail
                    ? "Hubungkan akun Gmail pribadi"
                    : "Email Anda belum terverifikasi"}
                </p>
                <p className="text-xs text-[var(--ds-status-warning-fg)] mt-0.5 leading-snug">
                  {isLocalEmail
                    ? "Aktifkan notifikasi kedinasan dan pemulihan kata sandi mandiri dengan menautkan Gmail aktif."
                    : `Tautan verifikasi telah dikirim ke ${currentEmail}. Periksa kotak masuk Anda agar notifikasi aktif.`}
                </p>
              </div>
            </div>

            {isLocalEmail ? (
              <Button
                type="button"
                onClick={() => {
                  setShowChangeForm(true);
                  setOpen(true);
                }}
                className="h-9 min-h-9 px-3.5 shrink-0 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-[13px] font-semibold rounded-[var(--radius-md)] shadow-[var(--shadow-sm)] cursor-pointer"
              >
                <Mail aria-hidden="true" className="w-4 h-4 mr-1.5" />
                Hubungkan Gmail
              </Button>
            ) : cooldown > 0 ? (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  disabled
                  className="h-9 min-h-9 px-3 bg-[var(--ds-surface)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)] text-xs font-semibold rounded-[var(--radius-md)] shadow-[var(--shadow-sm)] cursor-not-allowed tabular-nums"
                >
                  <RefreshCw aria-hidden="true" className="w-3.5 h-3.5 mr-1.5" />
                  Tunggu ({cooldown}s)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowChangeForm(true);
                    setOpen(true);
                  }}
                  className="h-9 min-h-9 px-3 text-xs rounded-[var(--radius-md)] border-[var(--ds-status-warning-border)] text-[var(--ds-status-warning-fg)] hover:bg-[var(--ds-surface)] bg-[var(--ds-surface)] font-semibold cursor-pointer"
                >
                  <Pencil aria-hidden="true" className="w-3.5 h-3.5 mr-1.5" />
                  Ganti Email
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  setShowChangeForm(false);
                  setOpen(true);
                }}
                className="h-9 min-h-9 px-3.5 shrink-0 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] text-[13px] font-semibold rounded-[var(--radius-md)] shadow-[var(--shadow-sm)] cursor-pointer"
              >
                <Mail aria-hidden="true" className="w-4 h-4 mr-1.5" />
                Kirim Ulang / Ganti
              </Button>
            )}
          </div>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-module="portal" className="sm:max-w-md rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-6 shadow-lg">
          <DialogHeader>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] border border-[var(--ds-accent-soft-border)] mb-2">
              <ShieldCheck aria-hidden="true" className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center text-xl font-bold text-[var(--ds-fg)]">
              {isLocalEmail ? "Hubungkan Alamat Email" : "Verifikasi Alamat Email"}
            </DialogTitle>
            <DialogDescription className="text-center text-xs text-[var(--ds-fg-muted)]">
              Gunakan akun Gmail pribadi atau dinas aktif Anda. Kami akan mengirimkan tautan konfirmasi untuk mengaktifkannya.
            </DialogDescription>
          </DialogHeader>

          {errorMsg && (
            <div className="rounded-lg border border-[var(--ds-status-danger-border)] bg-[var(--ds-status-danger-bg)] p-3 text-xs text-[var(--ds-status-danger-fg)]">
              {errorMsg}
            </div>
          )}

          {!isLocalEmail && !showChangeForm ? (
            <div className="space-y-4 pt-2">
              <div className="p-4 rounded-lg bg-[var(--ds-status-warning-bg)] border border-[var(--ds-status-warning-border)] space-y-2 text-center">
                <span className="text-xs text-[var(--ds-fg-muted)] block font-medium">
                  Alamat Email Terdaftar
                </span>
                <span className="text-sm font-bold text-[var(--ds-fg)] block font-sans">
                  {currentEmail}
                </span>
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold bg-[var(--ds-surface)] text-[var(--ds-status-warning-fg)] border border-[var(--ds-status-warning-border)]">
                  <AlertTriangle aria-hidden="true" className="w-3 h-3" />
                  Belum Terverifikasi
                </span>
              </div>

              <div className="space-y-2">
                <Button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resending || cooldown > 0}
                  className="w-full h-11 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-bold text-xs rounded-lg shadow-xs gap-2 cursor-pointer tabular-nums"
                >
                  {resending ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                      <span>Mengirim Tautan Verifikasi...</span>
                    </>
                  ) : cooldown > 0 ? (
                    <>
                      <RefreshCw aria-hidden="true" className="w-4 h-4" />
                      <span>Tautan Telah Dikirim (Tunggu {cooldown}s)</span>
                    </>
                  ) : (
                    <>
                      <Send aria-hidden="true" className="w-4 h-4" />
                      <span>Kirim Ulang Tautan Verifikasi</span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowChangeForm(true)}
                  className="w-full min-h-11 text-xs text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)] font-semibold rounded-lg cursor-pointer"
                >
                  <Pencil aria-hidden="true" className="w-4 h-4 mr-2" />
                  Ganti ke Alamat Email Lain
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="new-email" className="text-xs font-semibold text-[var(--ds-fg)]">
                  Alamat Gmail Baru
                </Label>
                <Input
                  id="new-email"
                  type="email"
                  placeholder="nama.pegawai@gmail.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  required
                  className="h-11 text-sm rounded-lg"
                  autoFocus
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="current-pw" className="text-xs font-semibold flex items-center justify-between text-[var(--ds-fg)]">
                  <span>Kata Sandi Akun Saat Ini</span>
                  <span className="text-xs text-[var(--ds-fg-muted)] font-normal">Wajib diisi</span>
                </Label>
                <Input
                  id="current-pw"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi login Anda"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="h-11 text-sm rounded-lg"
                />
                <p className="text-xs text-[var(--ds-fg-muted)]">
                  Diperlukan untuk memverifikasi bahwa perubahan dilakukan oleh pemilik akun sah.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {!isLocalEmail && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowChangeForm(false)}
                    disabled={loading}
                    className="min-h-11 px-3 text-xs rounded-lg cursor-pointer"
                  >
                    Kembali
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                  disabled={loading}
                  className="min-h-11 px-3 text-xs rounded-lg cursor-pointer"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={loading}
                  className="min-h-11 px-3 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs rounded-lg shadow-xs cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-4 h-4 mr-2 animate-spin" />
                      Menyimpan...
                    </>
                  ) : (
                    "Simpan & Kirim Tautan"
                  )}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
