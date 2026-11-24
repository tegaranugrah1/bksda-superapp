"use client";

import React, { useState, useCallback, useRef, useEffect } from "react";
import Image from "next/image";
import {
  Camera,
  Pencil,
  Key,
  Mail,
  Phone,
  Lock,
  Loader2,
  LogOut,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getPortalPhotoUrl, type PortalEmployeeProfile } from "./PortalProfileSidebar";

interface PortalProfileViewProps {
  user: {
    name: string;
    username: string;
    email: string | null;
    role: string;
    email_verified_at?: string | null;
  };
  employee: PortalEmployeeProfile | null;
  photoVersion: number;
  onPhotoUpdated: () => void;
  onRefreshDashboard: () => void;
  onOpenChangePassword: () => void;
  onOpenEmailVerification: () => void;
  onLogout: () => void;
}

export function PortalProfileView({
  user,
  employee,
  photoVersion,
  onPhotoUpdated,
  onRefreshDashboard,
  onOpenChangePassword,
  onOpenEmailVerification,
  onLogout,
}: PortalProfileViewProps) {
  const displayName = employee?.name || user.name || "Pegawai BKSDA";
  const displayNip = employee?.nip || user.username || "-";
  const displayPosition =
    employee?.position ||
    (user.role === "super_admin" ? "Super Administrator" : "Staf Balai KSDA Kaltim");
  const displayDept = employee?.department || "Balai KSDA Kalimantan Timur";
  const displayEmail = employee?.email || user.email || "-";
  const displayPhone = employee?.phone?.trim() || "Belum diatur";
  const isEmployeeActive = employee?.is_active !== false;
  const photoSrc = getPortalPhotoUrl(employee?.photo, photoVersion);

  const currentEmailValue = employee?.email || user.email || "";
  const isLocalEmail = !currentEmailValue || currentEmailValue.toLowerCase().endsWith(".local");
  const isEmailVerified = Boolean(user.email_verified_at) && !isLocalEmail;

  // Edit profile dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editData, setEditData] = useState({ email: "", phone: "", current_password: "" });
  const [editLoading, setEditLoading] = useState(false);

  // Photo upload dialog state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoDialogOpen, setPhotoDialogOpen] = useState(false);
  const [selectedPhotoFile, setSelectedPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const openEditDialog = useCallback(() => {
    setEditData({
      email: employee?.email || user.email || "",
      phone: employee?.phone || "",
      current_password: "",
    });
    setEditDialogOpen(true);
  }, [employee, user.email]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = editData.email.trim();
    const cleanPhone = editData.phone.trim();
    const currentRegisteredEmail = (employee?.email || user.email || "").toLowerCase();
    const isEmailChanging = cleanEmail.toLowerCase() !== currentRegisteredEmail;

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error("Format email tidak valid.");
      return;
    }
    if (cleanEmail && cleanEmail.toLowerCase().endsWith(".local")) {
      toast.error("Gunakan alamat email aktif yang valid (bukan domain .local).");
      return;
    }
    if (cleanPhone && !/^[0-9+\-\s()]+$/.test(cleanPhone)) {
      toast.error("Nomor telepon hanya boleh berisi angka, tanda plus, tanda hubung, atau spasi.");
      return;
    }
    if (isEmailChanging && !editData.current_password) {
      toast.error("Kata sandi akun saat ini wajib diisi untuk mengonfirmasi perubahan alamat email.");
      return;
    }

    setEditLoading(true);
    try {
      const resp = await api.post("/me/update-profile", {
        email: cleanEmail,
        phone: cleanPhone,
        current_password: editData.current_password,
      });
      toast.success(
        resp.data?.message ||
          (resp.data?.email_changed
            ? `Alamat email berhasil diperbarui. Tautan verifikasi telah dikirim ke ${cleanEmail}.`
            : "Profil kontak berhasil diperbarui!")
      );
      setEditDialogOpen(false);
      onRefreshDashboard();
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal memperbarui profil.");
    } finally {
      setEditLoading(false);
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      e.target.value = "";
      toast.error("File harus berupa gambar (JPG, PNG, atau WEBP).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      e.target.value = "";
      toast.error("Ukuran file foto maksimal 10 MB.");
      return;
    }

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }

    setSelectedPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setPhotoDialogOpen(true);
    e.target.value = "";
  };

  const closePhotoDialog = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setSelectedPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPhotoDialogOpen(false);
  };

  const handleUploadPhoto = async () => {
    if (!selectedPhotoFile) return;

    setPhotoLoading(true);
    try {
      const formData = new FormData();
      formData.append("foto", selectedPhotoFile);

      await api.post("/me/update-photo", formData);
      toast.success("Foto profil berhasil diperbarui!");
      closePhotoDialog();
      onPhotoUpdated();
      onRefreshDashboard();
    } catch (error: unknown) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal mengunggah foto profil.");
    } finally {
      setPhotoLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[var(--ds-fg)] leading-tight">
          Profil Saya
        </h1>
        <p className="text-sm text-[var(--ds-fg-muted)] mt-1">
          Kelola identitas, informasi kontak, dan keamanan akun Anda.
        </p>
      </div>

      {/* Profile Identity Section */}
      <section
        aria-label="Identitas profil"
        className="rounded-[var(--radius-xl)] bg-[var(--color-soft-sage)] border border-[var(--ds-accent-soft-border)] p-5 sm:p-6 space-y-4"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Pilih file foto profil"
          className="hidden"
          onChange={handlePhotoSelect}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-[var(--ds-surface)] bg-[var(--ds-accent-solid)] flex items-center justify-center shrink-0 shadow-[var(--shadow-sm)]">
              {photoSrc ? (
                <Image
                  src={photoSrc}
                  alt={`Foto profil ${displayName}`}
                  width={64}
                  height={64}
                  loading="eager"
                  className="w-full h-full object-cover"
                  unoptimized
                />
              ) : (
                <span className="text-[var(--ds-accent-on-solid)] text-xl font-semibold" aria-hidden="true">
                  {displayName.charAt(0).toUpperCase()}
                </span>
              )}
            </div>

            <div className="min-w-0 space-y-0.5">
              <h2 className="text-lg sm:text-xl font-semibold text-[var(--ds-fg)] leading-snug break-words">
                {displayName}
              </h2>
              <p className="text-xs font-sans font-medium text-[var(--ds-fg-secondary)] tabular-nums">
                {displayNip}
              </p>
              <div className="flex items-center gap-1.5 pt-0.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "w-2 h-2 rounded-full shrink-0",
                    isEmployeeActive ? "bg-[var(--color-success)]" : "bg-[var(--color-text-muted)]"
                  )}
                />
                <span
                  className={cn(
                    "text-xs font-medium",
                    isEmployeeActive ? "text-[var(--ds-status-success-fg)]" : "text-[var(--ds-fg-muted)]"
                  )}
                >
                  {isEmployeeActive ? "Akun aktif" : "Akun nonaktif"}
                </span>
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-10 h-10 self-start sm:self-center rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] px-3.5 text-[13px] font-medium text-[var(--ds-fg)] shadow-[var(--shadow-sm)] cursor-pointer shrink-0"
          >
            <Camera aria-hidden="true" className="w-4 h-4 mr-2 text-[var(--ds-accent-fg)]" />
            Ubah foto
          </Button>
        </div>

        <div className="pt-4 border-t border-[var(--ds-accent-fg)]/15 flex items-center gap-3">
          <Image
            src="/kemenhutlogo.png"
            alt="Logo Kementerian Kehutanan"
            width={34}
            height={34}
            className="w-[34px] h-[34px] object-contain shrink-0"
          />
          <div className="min-w-0 leading-tight">
            <p className="text-[13px] font-semibold text-[var(--ds-accent-fg)]">
              Kementerian Kehutanan
            </p>
            <p className="text-xs text-[var(--ds-fg-secondary)]">
              Balai Konservasi Sumber Daya Alam Kalimantan Timur
            </p>
          </div>
        </div>
      </section>

      {/* Informasi Akun */}
      <section
        aria-labelledby="profile-info-heading"
        className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] shadow-[var(--shadow-sm)]"
      >
        <div className="px-5 py-4 border-b border-[var(--color-divider)] flex items-center justify-between gap-3">
          <h2 id="profile-info-heading" className="text-base font-semibold text-[var(--ds-fg)]">
            Informasi akun
          </h2>
          <Button
            type="button"
            variant="outline"
            onClick={openEditDialog}
            className="min-h-10 h-10 rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] px-3 text-[13px] font-medium text-[var(--ds-fg)] cursor-pointer"
          >
            <Pencil aria-hidden="true" className="w-3.5 h-3.5 mr-1.5 text-[var(--ds-accent-fg)]" />
            Edit profil
          </Button>
        </div>

        <dl className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Nama lengkap</dt>
            <dd className="text-sm font-medium text-[var(--ds-fg)] break-words">{displayName}</dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">NIP / Username</dt>
            <dd className="text-sm font-sans font-medium text-[var(--ds-fg)] tabular-nums break-all">{displayNip}</dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Jabatan</dt>
            <dd className="text-sm font-medium text-[var(--ds-fg)] break-words">{displayPosition}</dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Unit kerja</dt>
            <dd className="text-sm font-medium text-[var(--ds-fg)] break-words">{displayDept}</dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Email</dt>
            <dd className="text-sm font-medium text-[var(--ds-fg)] break-all">{displayEmail}</dd>
          </div>

          <div className="space-y-1">
            <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Telepon / WhatsApp</dt>
            <dd className="text-sm font-medium text-[var(--ds-fg)] tabular-nums">{displayPhone}</dd>
          </div>

          {employee?.rank && (
            <div className="space-y-1 sm:col-span-2">
              <dt className="text-xs font-medium text-[var(--ds-fg-muted)]">Pangkat / Golongan</dt>
              <dd className="text-sm font-medium text-[var(--ds-fg)]">{employee.rank}</dd>
            </div>
          )}
        </dl>
      </section>

      {/* Keamanan Akun */}
      <section
        aria-labelledby="profile-security-heading"
        className="bg-[var(--ds-surface)] rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] shadow-[var(--shadow-sm)]"
      >
        <div className="px-5 py-4 border-b border-[var(--color-divider)]">
          <h2 id="profile-security-heading" className="text-base font-semibold text-[var(--ds-fg)]">
            Keamanan akun
          </h2>
        </div>

        <div className="divide-y divide-[var(--color-divider)]">
          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--color-soft-accent)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                <Key aria-hidden="true" className="w-[18px] h-[18px]" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[var(--ds-fg)]">Kata sandi</p>
                <p className="text-xs text-[var(--ds-fg-muted)]">Kelola kata sandi akun Anda.</p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={onOpenChangePassword}
              className="min-h-10 h-10 self-start sm:self-center rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] px-3.5 text-[13px] font-medium text-[var(--ds-fg)] cursor-pointer shrink-0"
            >
              Ganti password
            </Button>
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--color-soft-accent)] text-[var(--ds-accent-fg)] flex items-center justify-center shrink-0">
                <Mail aria-hidden="true" className="w-[18px] h-[18px]" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[var(--ds-fg)]">Verifikasi email</p>
                {isEmailVerified ? (
                  <p className="text-xs font-medium text-[var(--ds-status-success-fg)] inline-flex items-center gap-1">
                    <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5" />
                    <span>Email terverifikasi ({currentEmailValue})</span>
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[var(--ds-status-warning-fg)] inline-flex items-center gap-1">
                    <AlertTriangle aria-hidden="true" className="w-3.5 h-3.5" />
                    <span>{isLocalEmail ? "Gmail belum terhubung" : "Email belum terverifikasi"}</span>
                  </p>
                )}
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={onOpenEmailVerification}
              className="min-h-10 h-10 self-start sm:self-center rounded-[var(--radius-md)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--color-sidebar)] px-3.5 text-[13px] font-medium text-[var(--ds-accent-fg)] cursor-pointer shrink-0"
            >
              <span>{isEmailVerified ? "Ubah email" : isLocalEmail ? "Hubungkan Gmail" : "Verifikasi"}</span>
              <ChevronRight aria-hidden="true" className="w-4 h-4 ml-1" />
            </Button>
          </div>
        </div>
      </section>

      {/* Logout Row */}
      <button
        type="button"
        onClick={onLogout}
        className="w-full min-h-11 bg-[var(--ds-surface)] hover:bg-[var(--color-error-bg)] border border-[var(--ds-border-subtle)] hover:border-[var(--ds-status-danger-border)] rounded-[var(--radius-lg)] px-5 py-3.5 shadow-[var(--shadow-sm)] flex items-center justify-between text-sm font-semibold text-[var(--color-error)] transition-colors duration-150 cursor-pointer"
      >
        <span className="flex items-center gap-2.5">
          <LogOut aria-hidden="true" className="w-[18px] h-[18px]" />
          <span>Keluar dari akun</span>
        </span>
        <ChevronRight aria-hidden="true" className="w-4 h-4" />
      </button>

      {/* Edit Profile Contact Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent data-module="portal" className="sm:max-w-md rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-6 shadow-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-[var(--ds-fg)] flex items-center gap-2">
              <Pencil aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
              Edit Informasi Profil Kontak
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Perbarui alamat email dan nomor telepon pegawai BKSDA.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveProfile} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="portal-profile-email" className="text-xs font-semibold text-[var(--ds-fg)]">
                Email
              </Label>
              <div className="relative">
                <Mail aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] absolute left-3 top-3.5" />
                <Input
                  id="portal-profile-email"
                  type="email"
                  placeholder="nama@ksdae.go.id"
                  value={editData.email}
                  onChange={(e) => setEditData({ ...editData, email: e.target.value })}
                  className="min-h-11 pl-9 text-sm rounded-[var(--radius-md)]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="portal-profile-phone" className="text-xs font-semibold text-[var(--ds-fg)]">
                Nomor Telepon / WhatsApp
              </Label>
              <div className="relative">
                <Phone aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] absolute left-3 top-3.5" />
                <Input
                  id="portal-profile-phone"
                  type="text"
                  placeholder="08xxxxxxxxxx"
                  value={editData.phone}
                  onChange={(e) => setEditData({ ...editData, phone: e.target.value })}
                  className="min-h-11 pl-9 text-sm rounded-[var(--radius-md)] tabular-nums"
                />
              </div>
            </div>

            {editData.email.trim().toLowerCase() !== (employee?.email || user.email || "").toLowerCase() && (
              <div className="space-y-2 rounded-[var(--radius-md)] p-3 bg-[var(--ds-status-warning-bg)] border border-[var(--ds-status-warning-border)]">
                <Label htmlFor="portal-profile-password" className="text-xs font-semibold flex justify-between items-center text-[var(--ds-status-warning-fg)]">
                  <span>Kata Sandi Akun Saat Ini</span>
                  <span className="text-xs font-normal text-[var(--ds-status-warning-fg)]">Wajib konfirmasi</span>
                </Label>
                <div className="relative mt-1">
                  <Lock aria-hidden="true" className="w-4 h-4 text-[var(--ds-fg-muted)] absolute left-3 top-3.5" />
                  <Input
                    id="portal-profile-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    placeholder="Masukkan kata sandi login Anda"
                    value={editData.current_password}
                    onChange={(e) => setEditData({ ...editData, current_password: e.target.value })}
                    className="min-h-11 pl-9 text-sm rounded-[var(--radius-md)] bg-[var(--ds-surface)]"
                  />
                </div>
                <p className="text-xs text-[var(--ds-status-warning-fg)]">
                  Verifikasi kata sandi diperlukan untuk melindungi akun saat mengganti alamat email.
                </p>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditDialogOpen(false)}
                className="min-h-10 rounded-[var(--radius-md)] text-xs cursor-pointer"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={editLoading}
                className="min-h-10 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-[var(--radius-md)] text-xs font-semibold shadow-[var(--shadow-sm)] cursor-pointer"
              >
                {editLoading ? <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" /> : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Upload Dialog */}
      <Dialog open={photoDialogOpen} onOpenChange={(open) => !open && closePhotoDialog()}>
        <DialogContent data-module="portal" className="sm:max-w-sm rounded-[var(--radius-xl)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-6 shadow-lg text-center">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-lg font-semibold text-[var(--ds-fg)] flex items-center justify-center gap-2">
              <Camera aria-hidden="true" className="w-4 h-4 text-[var(--ds-accent-fg)]" />
              Pratinjau Foto Profil
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Pastikan foto sudah sesuai sebelum disimpan ke server.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 flex flex-col items-center">
            <div className="w-36 h-36 rounded-full overflow-hidden border-4 border-[var(--ds-accent-soft-border)] shadow-[var(--shadow-sm)] bg-[var(--ds-surface-muted)]">
              {photoPreviewUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoPreviewUrl}
                  alt="Pratinjau foto profil baru"
                  width={144}
                  height={144}
                  className="w-full h-full object-cover"
                />
              )}
            </div>
            {selectedPhotoFile && (
              <p className="mt-3 text-xs text-[var(--ds-fg-muted)] font-sans truncate max-w-60 tabular-nums">
                {selectedPhotoFile.name} ({(selectedPhotoFile.size / 1024).toFixed(0)} KB)
              </p>
            )}
          </div>

          <DialogFooter className="flex sm:justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={closePhotoDialog}
              disabled={photoLoading}
              className="min-h-10 rounded-[var(--radius-md)] text-xs w-full sm:w-auto cursor-pointer"
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleUploadPhoto}
              disabled={photoLoading}
              className="min-h-10 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] rounded-[var(--radius-md)] text-xs font-semibold shadow-[var(--shadow-sm)] w-full sm:w-auto cursor-pointer"
            >
              {photoLoading ? (
                <>
                  <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin mr-2" />
                  Mengunggah...
                </>
              ) : (
                "Simpan Foto"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
