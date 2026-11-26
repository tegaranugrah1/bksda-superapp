"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Check,
  Copy,
  Globe,
  Link as LinkIcon,
  Loader2,
  Lock,
  Share2,
  ShieldCheck,
  Trash2,
  Users2,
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
import { DriveFileItem, DriveFolderItem } from "./DriveFileList";

export type DriveShareTarget =
  | { type: "file"; item: DriveFileItem }
  | { type: "folder"; item: DriveFolderItem };

interface DriveShareDialogProps {
  target: DriveShareTarget | null;
  open: boolean;
  units?: Array<{ id: number; name: string }>;
  onOpenChange: (open: boolean) => void;
}

interface ShareItem {
  id: number;
  share_type: "internal" | "public";
  role: string;
  token?: string;
  public_url?: string;
  has_password: boolean;
  is_expired: boolean;
  expires_at?: string;
  user?: { id: number; name: string; email: string };
  unit?: { id: number; name: string };
}

interface ShareCandidate {
  id: number;
  name: string;
  email: string;
}

function getErrMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || fallback;
}

export function DriveShareDialog({
  target,
  open,
  units = [],
  onOpenChange,
}: DriveShareDialogProps) {
  const isFolder = target?.type === "folder";
  const [tab, setTab] = useState<"public" | "internal">("public");
  const [loading, setLoading] = useState(false);
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [copied, setCopied] = useState(false);

  const [password, setPassword] = useState("");
  const [expiryDays, setExpiryDays] = useState<string>("7");
  const [submittingPublic, setSubmittingPublic] = useState(false);

  const [targetType, setTargetType] = useState<"user" | "unit">("user");
  const [targetId, setTargetId] = useState<string>("");
  const [internalRole, setInternalRole] = useState<"viewer" | "editor">(
    "viewer"
  );
  const [submittingInternal, setSubmittingInternal] = useState(false);
  const [availableUsers, setAvailableUsers] = useState<ShareCandidate[]>([]);

  const loadShares = useCallback(
    async (itemType: "file" | "folder", itemId: number) => {
      setLoading(true);
      try {
        const segment = itemType === "folder" ? "folders" : "files";
        const res = await api.get(`/drive/${segment}/${itemId}/shares`);
        setShares(res.data.shares || []);
      } catch (err: unknown) {
        toast.error(getErrMessage(err, "Gagal memuat data berbagi."));
      } finally {
        setLoading(false);
      }
    },
    []
  );

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (open && target) {
      setPassword("");
      setTargetId("");
      setInternalRole("viewer");
      setTargetType("user");
      setCopied(false);
      setTab(target.type === "folder" ? "internal" : "public");
      loadShares(target.type, target.item.id);
      api
        .get("/drive/shares/candidates")
        .then((res) => {
          const list: ShareCandidate[] = res.data?.data || [];
          setAvailableUsers(
            list.map((u) => ({
              id: u.id,
              name: u.name,
              email: u.email,
            }))
          );
        })
        .catch(() => {});
    }
  }, [open, target, loadShares]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const publicShare = shares.find(
    (s) => s.share_type === "public" && !s.is_expired
  );
  const internalShares = shares.filter((s) => s.share_type === "internal");

  const handleCreatePublicShare = async () => {
    if (!target || target.type !== "file") return;
    setSubmittingPublic(true);
    try {
      await api.post(`/drive/files/${target.item.id}/shares`, {
        share_type: "public",
        password: password.trim() || undefined,
        expires_in_days:
          expiryDays === "0" ? undefined : parseInt(expiryDays, 10),
      });
      toast.success("Tautan publik berhasil dibuat!");
      setPassword("");
      loadShares("file", target.item.id);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal membuat tautan publik."));
    } finally {
      setSubmittingPublic(false);
    }
  };

  const handleRevokeShare = async (shareId: number) => {
    if (!target) return;
    try {
      await api.delete(`/drive/shares/${shareId}`);
      toast.success("Akses berbagi berhasil dicabut.");
      loadShares(target.type, target.item.id);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal mencabut akses."));
    }
  };

  const handleCopyLink = () => {
    if (!publicShare?.public_url) return;
    navigator.clipboard.writeText(publicShare.public_url);
    setCopied(true);
    toast.success("Tautan berhasil disalin ke clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCreateInternalShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || !targetId) return;

    setSubmittingInternal(true);
    try {
      const segment = target.type === "folder" ? "folders" : "files";
      await api.post(`/drive/${segment}/${target.item.id}/shares`, {
        ...(target.type === "file" ? { share_type: "internal" } : {}),
        target_type: targetType,
        target_id: parseInt(targetId, 10),
        role: internalRole,
      });
      toast.success(
        target.type === "folder"
          ? "Folder berhasil dibagikan."
          : "Berkas berhasil dibagikan."
      );
      setTargetId("");
      loadShares(target.type, target.item.id);
    } catch (err: unknown) {
      toast.error(
        getErrMessage(
          err,
          target.type === "folder"
            ? "Gagal membagikan folder."
            : "Gagal membagikan berkas."
        )
      );
    } finally {
      setSubmittingInternal(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-module="drive"
        className="max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
      >
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="text-base font-semibold text-[var(--ds-fg)] flex items-center gap-2">
            <Share2
              className="w-5 h-5 text-[var(--ds-accent-fg)]"
              aria-hidden="true"
            />
            <span>{isFolder ? "Bagikan Folder" : "Bagikan Berkas"}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ds-fg-muted)] truncate">
            {target?.item.name}
          </DialogDescription>
        </DialogHeader>

        {!isFolder && (
          <div
            role="tablist"
            aria-label="Jenis akses berbagi"
            className="flex rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] p-1 mt-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "public"}
              onClick={() => setTab("public")}
              className={`flex-1 flex items-center justify-center gap-2 min-h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === "public"
                  ? "bg-[var(--ds-surface)] text-[var(--ds-accent-fg)] shadow-2xs"
                  : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tautan Publik</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "internal"}
              onClick={() => setTab("internal")}
              className={`flex-1 flex items-center justify-center gap-2 min-h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === "internal"
                  ? "bg-[var(--ds-surface)] text-[var(--ds-accent-fg)] shadow-2xs"
                  : "text-[var(--ds-fg-muted)] hover:text-[var(--ds-fg)]"
              }`}
            >
              <Users2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Akses Pegawai</span>
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2">
            <Loader2 className="w-6 h-6 text-[var(--ds-accent-fg)] animate-spin" />
            <p className="text-xs text-[var(--ds-fg-muted)] font-medium">
              Memuat info berbagi...
            </p>
          </div>
        ) : !isFolder && tab === "public" ? (
          <div className="space-y-4 pt-2">
            {publicShare ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-[var(--ds-accent-soft)] border border-[var(--ds-accent-soft-border)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--module-heading)] flex items-center gap-1.5">
                      <ShieldCheck
                        className="w-4 h-4 text-[var(--ds-accent-fg)]"
                        aria-hidden="true"
                      />
                      <span>Tautan Publik Aktif</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRevokeShare(publicShare.id)}
                      className="text-xs font-semibold text-[var(--ds-status-danger-fg)] hover:underline"
                    >
                      Cabut Tautan
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      aria-label="URL tautan publik"
                      value={publicShare.public_url || ""}
                      className="text-xs h-9 font-mono bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                    />
                    <Button
                      size="sm"
                      onClick={handleCopyLink}
                      aria-label="Salin tautan publik"
                      className="min-h-9 px-3 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] shrink-0"
                    >
                      {copied ? (
                        <Check className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Copy className="w-4 h-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>

                  <div className="flex items-center gap-4 text-[11px] text-[var(--ds-fg-muted)] pt-1 tabular-nums">
                    {publicShare.has_password && (
                      <span className="flex items-center gap-1">
                        <Lock
                          className="w-3 h-3 text-[var(--ds-status-warning-fg)]"
                          aria-hidden="true"
                        />
                        Dilindungi Sandi
                      </span>
                    )}
                    {publicShare.expires_at && (
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" aria-hidden="true" />
                        Kedaluwarsa:{" "}
                        {new Date(publicShare.expires_at).toLocaleDateString(
                          "id-ID"
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="pub-password"
                    className="text-xs font-semibold flex items-center gap-1.5 text-[var(--ds-fg)]"
                  >
                    <Lock
                      className="w-3.5 h-3.5 text-[var(--ds-fg-muted)]"
                      aria-hidden="true"
                    />
                    <span>Kata Sandi (Opsional)</span>
                  </Label>
                  <Input
                    id="pub-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter atau kosongkan"
                    className="text-xs rounded-xl h-10 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="pub-expiry"
                    className="text-xs font-semibold flex items-center gap-1.5 text-[var(--ds-fg)]"
                  >
                    <Calendar
                      className="w-3.5 h-3.5 text-[var(--ds-fg-muted)]"
                      aria-hidden="true"
                    />
                    <span>Masa Berlaku Tautan</span>
                  </Label>
                  <select
                    id="pub-expiry"
                    value={expiryDays}
                    onChange={(e) => setExpiryDays(e.target.value)}
                    className="w-full h-10 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                  >
                    <option value="1">1 Hari</option>
                    <option value="7">7 Hari (Direkomendasikan)</option>
                    <option value="30">30 Hari</option>
                    <option value="0">Selamanya (Tanpa Kedaluwarsa)</option>
                  </select>
                </div>

                <Button
                  type="button"
                  onClick={handleCreatePublicShare}
                  disabled={submittingPublic}
                  className="w-full min-h-10 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs gap-2"
                >
                  {submittingPublic ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <LinkIcon className="w-4 h-4" aria-hidden="true" />
                      <span>Buat Tautan Berbagi</span>
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            <form onSubmit={handleCreateInternalShare} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                    Tipe Penerima
                  </Label>
                  <select
                    value={targetType}
                    onChange={(e) => {
                      setTargetType(e.target.value as "user" | "unit");
                      setTargetId("");
                    }}
                    className="w-full h-10 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] px-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                  >
                    <option value="user">Pegawai</option>
                    <option value="unit">Unit Kerja</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                    Izin Akses
                  </Label>
                  <select
                    value={internalRole}
                    onChange={(e) =>
                      setInternalRole(e.target.value as "viewer" | "editor")
                    }
                    className="w-full h-10 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] px-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                  >
                    <option value="viewer">Viewer (Baca/Unduh)</option>
                    <option value="editor">Editor (Kelola)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  {targetType === "user" ? "Pilih Pegawai" : "Pilih Unit Kerja"}
                </Label>
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                >
                  <option value="">
                    {targetType === "user"
                      ? "-- Pilih Pegawai --"
                      : "-- Pilih Unit Kerja --"}
                  </option>
                  {targetType === "user"
                    ? availableUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))
                    : units.map((un) => (
                        <option key={un.id} value={un.id}>
                          {un.name}
                        </option>
                      ))}
                </select>
              </div>

              <Button
                type="submit"
                disabled={!targetId || submittingInternal}
                className="w-full min-h-10 rounded-xl bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs"
              >
                {submittingInternal ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Bagikan Akses"
                )}
              </Button>
            </form>

            <div className="pt-2 border-t border-[var(--ds-border-subtle)] space-y-2">
              <p className="text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider tabular-nums">
                Akses Terdaftar ({internalShares.length})
              </p>
              {internalShares.length === 0 ? (
                <p className="text-xs text-[var(--ds-fg-muted)] italic py-2">
                  Belum ada pegawai atau unit lain yang dibagikan.
                </p>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {internalShares.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)]"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-semibold text-[var(--ds-fg)] truncate">
                          {s.user?.name || s.unit?.name || "Pegawai"}
                        </p>
                        <p className="text-[11px] text-[var(--ds-fg-muted)] truncate">
                          {s.user?.email ? `${s.user.email} • ${s.role}` : s.role}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Cabut akses ${s.user?.name || s.unit?.name || "pengguna"}`}
                        onClick={() => handleRevokeShare(s.id)}
                        className="h-8 w-8 p-0 text-[var(--ds-fg-muted)] hover:text-[var(--ds-status-danger-fg)] rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
