"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  FolderPlus,
  HardDrive,
  Loader2,
  RefreshCw,
  Shield,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { OperationalModuleShell } from "@/components/layout/operational-module-shell";
import { PageHeader } from "@/components/layout/page-header";
import {
  DriveSidebar,
  DriveUnitItem,
  StorageStats,
} from "./_components/DriveSidebar";
import { DriveToolbar } from "./_components/DriveToolbar";
import {
  DriveFileItem,
  DriveFileList,
  DriveFolderItem,
} from "./_components/DriveFileList";
import { DriveUploadDialog } from "./_components/DriveUploadDialog";
import { DrivePreviewModal } from "./_components/DrivePreviewModal";
import { DriveShareDialog } from "./_components/DriveShareDialog";
import { DriveMoveDialog } from "./_components/DriveMoveDialog";

function getErrMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || fallback;
}

function DriveDashboard() {
  const searchParams = useSearchParams();
  const sidebarId = useId();

  const initialSpace = searchParams.get("space") || "my";
  const initialFolderId = searchParams.get("folder_id")
    ? parseInt(searchParams.get("folder_id")!, 10)
    : null;

  const [currentSpace, setCurrentSpace] = useState<string>(initialSpace);
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(
    initialFolderId
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [moveItem, setMoveItem] = useState<{
    type: "folder" | "file";
    id: number;
    name: string;
  } | null>(null);
  const [currentFilter, setCurrentFilter] = useState<
    "all" | "starred" | "trash" | "shared_with_me"
  >("all");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [loading, setLoading] = useState(true);
  const [units, setUnits] = useState<DriveUnitItem[]>([]);
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<
    Array<{ id: number; name: string }>
  >([]);
  const [canWrite, setCanWrite] = useState(true);
  const [storage, setStorage] = useState<StorageStats>({
    used_bytes: 0,
    quota_bytes: 5 * 1024 * 1024 * 1024,
    used_percent: 0,
  });

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<DriveFileItem | null>(null);
  const [shareFile, setShareFile] = useState<DriveFileItem | null>(null);
  const [assignManagerFolder, setAssignManagerFolder] =
    useState<DriveFolderItem | null>(null);
  const [selectedEmployeeNip, setSelectedEmployeeNip] = useState<string>("");
  const [assigning, setAssigning] = useState<boolean>(false);
  const [confirmForceDelete, setConfirmForceDelete] = useState<{
    type: "folder" | "file";
    id: number;
  } | null>(null);
  const [transferItem, setTransferItem] = useState<{
    type: "folder" | "file";
    id: number;
    name: string;
  } | null>(null);
  const [transferCandidates, setTransferCandidates] = useState<
    Array<{ id: number; name: string; email: string }>
  >([]);
  const [transferTargetUserId, setTransferTargetUserId] = useState<string>("");
  const [transferring, setTransferring] = useState<boolean>(false);

  const { user } = useAuth();
  const isDriveAdmin = Boolean(
    user?.role === "super_admin" ||
      (Array.isArray(user?.access_modules) &&
        user.access_modules.includes("drive"))
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = "BKSDA Drive - Penyimpanan Awan";
  }, []);

  const { data: employeesData } = useQuery({
    queryKey: ["employees-for-folder-manager"],
    queryFn: async () => {
      const res = await api.get<{
        data: Array<{
          id: string;
          nip: string;
          nama_lengkap: string;
          jabatan?: string;
          satuan_kerja?: string;
        }>;
      }>("/kepegawaian/employees", {
        params: { per_page: "all" },
      });
      return res.data.data;
    },
    enabled: !!assignManagerFolder,
  });

  const isUnit = currentSpace !== "my";
  const unitIdNumber = isUnit ? parseInt(currentSpace, 10) : null;

  const currentUnit = useMemo(() => {
    if (!isUnit) return null;
    return units.find((u) => u.id === unitIdNumber) || null;
  }, [units, isUnit, unitIdNumber]);

  const filteredFiles = useMemo(() => {
    if (categoryFilter === "all") return files;
    if (categoryFilter === "image")
      return files.filter((f) => f.mime_type.toLowerCase().includes("image"));
    if (categoryFilter === "pdf")
      return files.filter((f) => f.mime_type.toLowerCase().includes("pdf"));
    if (categoryFilter === "data")
      return files.filter((f) => {
        const m = f.mime_type.toLowerCase();
        return m.includes("sheet") || m.includes("excel") || m.includes("csv");
      });
    if (categoryFilter === "archive")
      return files.filter((f) => {
        const m = f.mime_type.toLowerCase();
        return m.includes("zip") || m.includes("tar") || m.includes("rar");
      });
    return files;
  }, [files, categoryFilter]);

  const spaceName = useMemo(() => {
    if (!isUnit) return "Drive Saya";
    return currentUnit?.name || "Drive Bersama";
  }, [isUnit, currentUnit]);

  const pageTitle = useMemo(() => {
    if (currentFilter === "starred") return "Berbintang";
    if (currentFilter === "trash") return "Tempat Sampah";
    if (currentFilter === "shared_with_me") return "Dibagikan ke Saya";
    return spaceName;
  }, [currentFilter, spaceName]);

  const loadDriveData = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("space", currentSpace);
        if (currentFolderId)
          params.set("folder_id", currentFolderId.toString());
        if (currentFilter !== "all") params.set("filter", currentFilter);
        if (search.trim()) params.set("search", search.trim());

        const res = await api.get(`/drive?${params.toString()}`);
        const data = res.data;

        setUnits(data.units || data.available_units || []);
        setFolders(data.folders || []);
        setFiles(data.files || []);
        setBreadcrumbs(data.breadcrumbs || []);
        setCanWrite(
          data.can_write !== undefined ? Boolean(data.can_write) : true
        );
        if (data.storage) {
          setStorage(data.storage);
        }
      } catch (err: unknown) {
        toast.error(getErrMessage(err, "Gagal memuat berkas Drive."));
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [currentSpace, currentFolderId, currentFilter, search]
  );

  useEffect(() => {
    loadDriveData();
  }, [loadDriveData]);

  const handleAssignManagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignManagerFolder || !selectedEmployeeNip) return;
    setAssigning(true);
    try {
      await api.post(
        `/drive/folders/${assignManagerFolder.id}/assign-manager`,
        { nip: selectedEmployeeNip }
      );
      toast.success("Penanggung jawab folder berhasil ditunjuk!");
      setAssignManagerFolder(null);
      setSelectedEmployeeNip("");
      loadDriveData(true);
    } catch (err: unknown) {
      toast.error(
        getErrMessage(err, "Gagal menunjuk penanggung jawab folder.")
      );
    } finally {
      setAssigning(false);
    }
  };

  const handleSelectSpace = (space: string) => {
    setCurrentSpace(space);
    setCurrentFolderId(null);
    setCurrentFilter("all");
    setSearch("");
  };

  const handleSelectFilter = (
    filter: "all" | "starred" | "trash" | "shared_with_me"
  ) => {
    setCurrentFilter(filter);
    setCurrentFolderId(null);
  };

  const handleNavigateFolder = (folderId: number | null) => {
    setCurrentFolderId(folderId);
  };

  const handleCreateFolder = async (name: string) => {
    try {
      await api.post("/drive/folders", {
        name,
        unit_id: unitIdNumber,
        parent_id: currentFolderId,
      });
      toast.success(`Folder "${name}" berhasil dibuat.`);
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal membuat folder."));
      throw err;
    }
  };

  const handleToggleStar = async (type: "folder" | "file", id: number) => {
    try {
      const endpoint =
        type === "folder" ? `/drive/folder/${id}/star` : `/drive/file/${id}/star`;
      const res = await api.put(endpoint);
      toast.success(
        res.data.is_starred
          ? "Ditambahkan ke Berbintang"
          : "Dihapus dari Berbintang"
      );
      if (type === "folder") {
        setFolders((prev) =>
          prev.map((f) =>
            f.id === id ? { ...f, is_starred: res.data.is_starred } : f
          )
        );
      } else {
        setFiles((prev) =>
          prev.map((f) =>
            f.id === id ? { ...f, is_starred: res.data.is_starred } : f
          )
        );
      }
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal memperbarui status bintang."));
    }
  };

  const handleRename = async (
    type: "folder" | "file",
    id: number,
    newName: string
  ) => {
    try {
      const endpoint =
        type === "folder"
          ? `/drive/folder/${id}/rename`
          : `/drive/file/${id}/rename`;
      await api.put(endpoint, { name: newName });
      toast.success("Nama berhasil diubah.");
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal mengubah nama."));
      throw err;
    }
  };

  const handleTrash = async (type: "folder" | "file", id: number) => {
    try {
      const endpoint =
        type === "folder" ? `/drive/folder/${id}` : `/drive/file/${id}`;
      await api.delete(endpoint);
      toast.success("Dipindahkan ke Sampah.");
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal memindahkan ke sampah."));
    }
  };

  const handleRestore = async (type: "folder" | "file", id: number) => {
    try {
      const endpoint =
        type === "folder"
          ? `/drive/folder/${id}/restore`
          : `/drive/file/${id}/restore`;
      await api.post(endpoint);
      toast.success("Item berhasil dipulihkan.");
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal memulihkan item."));
    }
  };

  const handleForceDelete = async (type: "folder" | "file", id: number) => {
    try {
      const endpoint =
        type === "folder"
          ? `/drive/folder/${id}/force`
          : `/drive/file/${id}/force`;
      await api.delete(endpoint);
      toast.success("Item telah dihapus secara permanen.");
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal menghapus permanen."));
    }
  };

  const handleOpenTransferOwnership = async (
    type: "folder" | "file",
    item: { id: number; name: string }
  ) => {
    setTransferItem({ type, id: item.id, name: item.name });
    setTransferTargetUserId("");
    if (transferCandidates.length === 0) {
      try {
        const res = await api.get("/drive/shares/candidates");
        setTransferCandidates(res.data?.data || []);
      } catch {
        // non-blocking
      }
    }
  };

  const handleTransferOwnershipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferItem || !transferTargetUserId) return;
    setTransferring(true);
    try {
      const res = await api.post(
        `/drive/${transferItem.type}/${transferItem.id}/transfer-ownership`,
        { target_user_id: parseInt(transferTargetUserId, 10) }
      );
      toast.success(
        res.data?.message || "Kepemilikan berhasil dialihkan."
      );
      setTransferItem(null);
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal mengalihkan kepemilikan."));
    } finally {
      setTransferring(false);
    }
  };

  const handleDownloadFile = async (file: DriveFileItem) => {
    try {
      const res = await api.get(`/drive/files/${file.id}/url?download=1`);
      if (res.data?.url) {
        window.open(res.data.url, "_blank", "noopener,noreferrer");
      }
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal mengunduh berkas."));
    }
  };

  const handleDownloadFolderZip = async (folder: DriveFolderItem) => {
    try {
      toast.loading("Mempersiapkan unduhan ZIP...", { id: "zip-download" });
      const res = await api.post(`/drive/folders/${folder.id}/zip-token`);
      if (res.data?.download_url) {
        toast.success("Mengunduh arsip ZIP folder...", { id: "zip-download" });
        window.location.href = res.data.download_url;
      }
    } catch (err: unknown) {
      toast.error(
        getErrMessage(err, "Gagal mengunduh folder sebagai ZIP."),
        { id: "zip-download" }
      );
    }
  };

  const handleMoveSubmit = async (
    type: "folder" | "file",
    id: number,
    targetFolderId: number | null
  ) => {
    try {
      if (type === "folder") {
        await api.post(`/drive/folders/${id}/move`, {
          destination_parent_id: targetFolderId,
        });
      } else {
        await api.post(`/drive/files/${id}/move`, {
          destination_folder_id: targetFolderId,
          destination_unit_id: unitIdNumber,
        });
      }
      toast.success("Item berhasil dipindahkan.");
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal memindahkan item."));
      throw err;
    }
  };

  return (
    <OperationalModuleShell
      moduleKey="drive"
      requiredModule={null}
      moduleLabel="BKSDA Drive"
      moduleSubtitle="Penyimpanan Awan"
      moduleIcon={HardDrive}
      moduleHomeHref="/drive"
      sidebarId={sidebarId}
      sidebarAriaLabel="Navigasi BKSDA Drive"
      toggleAriaLabel="Toggle Menu BKSDA Drive"
      sidebarItems={[]}
      groupOrder={[]}
      isItemActive={() => false}
      customSidebarContent={({ collapsed, closeMobile }) => (
        <DriveSidebar
          currentSpace={currentSpace}
          currentFilter={currentFilter}
          units={units}
          storage={storage}
          collapsed={collapsed}
          onNavigate={closeMobile}
          onSelectSpace={handleSelectSpace}
          onSelectFilter={handleSelectFilter}
        />
      )}
    >
      <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
        <PageHeader
          title={pageTitle}
          description="Penyimpanan awan terpadu untuk arsip digital dan kolaborasi dokumen resmi BKSDA Kalimantan Timur."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => loadDriveData(true)}
                aria-label="Segarkan data Drive"
                title="Segarkan data"
                className="min-h-10 rounded-xl text-xs font-semibold gap-1.5"
              >
                <RefreshCw
                  className={cn("w-4 h-4", loading && "animate-spin")}
                  aria-hidden="true"
                />
                Segarkan
              </Button>

              {canWrite && currentFilter !== "trash" && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setFolderModalOpen(true)}
                    className="min-h-10 rounded-xl text-xs font-semibold gap-1.5"
                  >
                    <FolderPlus
                      className="w-4 h-4 text-[var(--ds-accent-fg)]"
                      aria-hidden="true"
                    />
                    Folder Baru
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setUploadOpen(true)}
                    className="min-h-10 rounded-xl text-xs font-semibold gap-1.5 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)]"
                  >
                    <UploadCloud className="w-4 h-4" aria-hidden="true" />
                    Unggah
                  </Button>
                </>
              )}
            </div>
          }
        />

        <DriveToolbar
          breadcrumbs={breadcrumbs}
          spaceName={spaceName}
          isUnit={isUnit}
          search={search}
          viewMode={viewMode}
          categoryFilter={categoryFilter}
          folderModalOpen={folderModalOpen}
          onFolderModalOpenChange={setFolderModalOpen}
          onSearchChange={setSearch}
          onViewModeChange={setViewMode}
          onCategoryFilterChange={setCategoryFilter}
          onNavigateFolder={handleNavigateFolder}
          onCreateFolder={handleCreateFolder}
        />

        {loading ? (
          <div className="min-h-[360px] flex flex-col items-center justify-center gap-3 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-12 shadow-xs">
            <Loader2 className="w-8 h-8 text-[var(--ds-accent-fg)] animate-spin" />
            <p className="text-xs font-medium text-[var(--ds-fg-muted)]">
              Memuat berkas & folder...
            </p>
          </div>
        ) : (
          <DriveFileList
            folders={folders}
            files={filteredFiles}
            viewMode={viewMode}
            isTrash={currentFilter === "trash"}
            canWrite={canWrite}
            isDriveAdmin={isDriveAdmin}
            onAssignManager={setAssignManagerFolder}
            onTransferOwnership={handleOpenTransferOwnership}
            onOpenFolder={handleNavigateFolder}
            onPreviewFile={setPreviewFile}
            onDownloadFile={handleDownloadFile}
            onShareFile={setShareFile}
            onDownloadFolderZip={handleDownloadFolderZip}
            onMoveItem={(type, item) =>
              setMoveItem({ type, id: item.id, name: item.name })
            }
            onToggleStar={handleToggleStar}
            onRename={handleRename}
            onTrash={handleTrash}
            onRestore={handleRestore}
            onForceDelete={(type, id) => setConfirmForceDelete({ type, id })}
          />
        )}
      </div>

      <DriveUploadDialog
        open={uploadOpen}
        unitId={unitIdNumber}
        folderId={currentFolderId}
        onOpenChange={setUploadOpen}
        onUploadComplete={() => loadDriveData(false)}
      />

      <DrivePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
      />

      <DriveShareDialog
        file={shareFile}
        open={Boolean(shareFile)}
        units={units}
        onOpenChange={(open) => !open && setShareFile(null)}
      />

      <Dialog
        open={!!confirmForceDelete}
        onOpenChange={(open) => !open && setConfirmForceDelete(null)}
      >
        <DialogContent
          data-module="drive"
          className="max-w-sm rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[var(--ds-status-danger-fg)]">
              Hapus Permanen?
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Item ini beserta berkas di storage akan dihapus permanen dan tidak
              dapat dipulihkan lagi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmForceDelete(null)}
              className="min-h-9 rounded-xl text-xs"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-9 rounded-xl text-xs bg-[var(--ds-danger-solid)] hover:bg-[var(--ds-danger-hover)] text-[var(--ds-danger-on-solid)] font-semibold"
              onClick={() => {
                if (confirmForceDelete) {
                  handleForceDelete(
                    confirmForceDelete.type,
                    confirmForceDelete.id
                  );
                  setConfirmForceDelete(null);
                }
              }}
            >
              Ya, Hapus Permanen
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!transferItem}
        onOpenChange={(open) => !open && setTransferItem(null)}
      >
        <DialogContent
          data-module="drive"
          className="max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[var(--ds-fg)]">
              Alihkan Kepemilikan
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Pilih pengguna aktif baru sebagai pemilik{" "}
              <strong className="text-[var(--ds-fg)]">
                {transferItem?.name}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={handleTransferOwnershipSubmit}
            className="space-y-4 pt-2"
          >
            <select
              value={transferTargetUserId}
              onChange={(e) => setTransferTargetUserId(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
              required
            >
              <option value="">-- Pilih Pengguna Baru --</option>
              {transferCandidates.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTransferItem(null)}
                className="min-h-9 rounded-xl text-xs"
              >
                Batal
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={transferring || !transferTargetUserId}
                className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold"
              >
                {transferring ? "Memproses..." : "Alihkan Kepemilikan"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!assignManagerFolder}
        onOpenChange={(open) => !open && setAssignManagerFolder(null)}
      >
        <DialogContent
          data-module="drive"
          className="max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <Shield
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Atur Admin Resor / Folder
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Tunjuk pegawai sebagai Penanggung Jawab / Admin untuk folder:{" "}
              <strong className="text-[var(--ds-fg)]">
                {assignManagerFolder?.name}
              </strong>
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleAssignManagerSubmit}
            className="space-y-4 pt-2"
          >
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                Pilih Pegawai / Petugas Lapangan
              </Label>
              <select
                value={selectedEmployeeNip}
                onChange={(e) => setSelectedEmployeeNip(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs font-medium outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                required
              >
                <option value="">-- Pilih Pegawai --</option>
                {employeesData?.map((emp) => (
                  <option key={emp.nip} value={emp.nip}>
                    {emp.nama_lengkap} ({emp.nip}) -{" "}
                    {emp.satuan_kerja || "BKSDA"}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAssignManagerFolder(null)}
                className="min-h-9 rounded-xl text-xs"
              >
                Batal
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={assigning || !selectedEmployeeNip}
                className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold gap-1.5"
              >
                {assigning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Simpan Penugasan
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <DriveMoveDialog
        isOpen={Boolean(moveItem)}
        onClose={() => setMoveItem(null)}
        item={moveItem}
        folders={folders}
        spaceName={spaceName}
        onMove={handleMoveSubmit}
      />
    </OperationalModuleShell>
  );
}

export default function DrivePage() {
  return (
    <Suspense fallback={null}>
      <DriveDashboard />
    </Suspense>
  );
}
