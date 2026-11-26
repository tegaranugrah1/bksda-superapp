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
  Archive,
  FolderPlus,
  HardDrive,
  Loader2,
  RefreshCw,
  Shield,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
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
import { cn, formatBytes } from "@/lib/utils";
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
import {
  DriveShareDialog,
  DriveShareTarget,
} from "./_components/DriveShareDialog";
import { DriveMoveDialog } from "./_components/DriveMoveDialog";
import { DriveQuotaModal } from "./_components/DriveQuotaModal";
import { DriveAuditLogModal } from "./_components/DriveAuditLogModal";

function getErrMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: string } } };
  return e?.response?.data?.message || fallback;
}

interface DriveCapabilities {
  organization_role: "super_admin" | "office_admin" | "user";
  managed_unit_ids: number[];
  can_assign_office_admin: boolean;
  can_view_office_admins?: boolean;
  office_admin_managed_via?: string;
  can_manage_unit: boolean;
  can_manage_permissions: boolean;
  can_manage_sharing: boolean;
  can_manage_quota: boolean;
  can_view_office_quota?: boolean;
  can_view_audit: boolean;
  can_handover: boolean;
  can_publish_public_link: boolean;
  can_manage_archive: boolean;
}

const DEFAULT_CAPABILITIES: DriveCapabilities = {
  organization_role: "user",
  managed_unit_ids: [],
  can_assign_office_admin: false,
  can_view_office_admins: false,
  office_admin_managed_via: "iam_kepegawaian",
  can_manage_unit: false,
  can_manage_permissions: false,
  can_manage_sharing: false,
  can_manage_quota: false,
  can_view_office_quota: false,
  can_view_audit: false,
  can_handover: false,
  can_publish_public_link: false,
  can_manage_archive: false,
};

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
  const [shareTarget, setShareTarget] = useState<DriveShareTarget | null>(null);
  const [capabilities, setCapabilities] =
    useState<DriveCapabilities>(DEFAULT_CAPABILITIES);
  const [confirmForceDelete, setConfirmForceDelete] = useState<{
    type: "folder" | "file";
    id: number;
  } | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState<boolean>(false);
  const [emptyingTrash, setEmptyingTrash] = useState<boolean>(false);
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
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [handoverOpen, setHandoverOpen] = useState<boolean>(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState<boolean>(false);
  const [auditModalOpen, setAuditModalOpen] = useState<boolean>(false);
  const [loadingInactiveOwners, setLoadingInactiveOwners] =
    useState<boolean>(false);
  const [inactiveOwners, setInactiveOwners] = useState<
    Array<{
      id: number;
      name: string;
      username: string;
      email: string;
      folders_count: number;
      files_count: number;
      total_bytes: number;
      employee_inactive_reason?: string | null;
    }>
  >([]);
  const [handoverFromUserId, setHandoverFromUserId] = useState<string>("");
  const [handoverToUserId, setHandoverToUserId] = useState<string>("");
  const [handoverUnitId, setHandoverUnitId] = useState<string>("");
  const [handovering, setHandovering] = useState<boolean>(false);

  const { user } = useAuth();

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = "BKSDA Drive - Penyimpanan Awan";
  }, []);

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
    async (showSpinner = true, pageToLoad = 1, append = false) => {
      if (showSpinner && !append) setLoading(true);
      if (append) setLoadingMore(true);
      try {
        const params = new URLSearchParams();
        params.set("space", currentSpace);
        if (currentFolderId)
          params.set("folder_id", currentFolderId.toString());
        if (currentFilter !== "all") params.set("filter", currentFilter);
        if (search.trim()) params.set("search", search.trim());
        params.set("per_page", "60");
        params.set("page", String(pageToLoad));

        const res = await api.get(`/drive?${params.toString()}`);
        const data = res.data;

        setUnits(data.units || data.available_units || []);
        const nextFolders: DriveFolderItem[] = data.folders || [];
        const nextFiles: DriveFileItem[] = data.files || [];
        setFolders((prev) => {
          if (!append) return nextFolders;
          const seen = new Set(prev.map((f) => f.id));
          return [...prev, ...nextFolders.filter((f) => !seen.has(f.id))];
        });
        setFiles((prev) => {
          if (!append) return nextFiles;
          const seen = new Set(prev.map((f) => f.id));
          return [...prev, ...nextFiles.filter((f) => !seen.has(f.id))];
        });
        setBreadcrumbs(data.breadcrumbs || []);
        setCapabilities(data.capabilities || DEFAULT_CAPABILITIES);
        setCanWrite(
          data.can_write !== undefined ? Boolean(data.can_write) : true
        );
        setPage(pageToLoad);
        setHasMore(Boolean(data.meta?.has_more));
        if (data.storage) {
          setStorage(data.storage);
        }
      } catch (err: unknown) {
        toast.error(getErrMessage(err, "Gagal memuat berkas Drive."));
      } finally {
        if (showSpinner && !append) setLoading(false);
        if (append) setLoadingMore(false);
      }
    },
    [currentSpace, currentFolderId, currentFilter, search]
  );

  useEffect(() => {
    loadDriveData(true, 1, false);
  }, [loadDriveData]);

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
  ): Promise<string | null> => {
    try {
      const endpoint =
        type === "folder"
          ? `/drive/folder/${id}/rename`
          : `/drive/file/${id}/rename`;
      await api.put(endpoint, { name: newName });
      toast.success("Nama berhasil diubah.");
      await loadDriveData(false);
      return null;
    } catch (err: unknown) {
      const msg = getErrMessage(err, "Gagal mengubah nama.");
      toast.error(msg);
      return msg;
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

  const handleEmptyTrash = async () => {
    setEmptyingTrash(true);
    try {
      const res = await api.delete("/drive/trash/empty", {
        params: { space: currentSpace },
      });
      toast.success(res.data?.message || "Tempat Sampah berhasil dikosongkan.");
      setConfirmEmptyTrash(false);
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal mengosongkan Tempat Sampah."));
    } finally {
      setEmptyingTrash(false);
    }
  };

  const loadTransferCandidates = useCallback(async () => {
    if (transferCandidates.length > 0) return;
    try {
      const res = await api.get("/drive/shares/candidates");
      setTransferCandidates(res.data?.data || []);
    } catch {
      // non-blocking
    }
  }, [transferCandidates.length]);

  const handleOpenTransferOwnership = async (
    type: "folder" | "file",
    item: { id: number; name: string }
  ) => {
    setTransferItem({ type, id: item.id, name: item.name });
    setTransferTargetUserId("");
    await loadTransferCandidates();
  };

  const handoverUnits = useMemo(() => {
    if (capabilities.organization_role === "office_admin") {
      return units.filter((u) => capabilities.managed_unit_ids.includes(u.id));
    }
    return units;
  }, [units, capabilities.organization_role, capabilities.managed_unit_ids]);

  const handleOpenHandoverDialog = async () => {
    setHandoverOpen(true);
    setHandoverFromUserId("");
    setHandoverToUserId(user?.id ? String(user.id) : "");
    setHandoverUnitId(
      capabilities.organization_role === "office_admin" &&
        capabilities.managed_unit_ids.length > 0
        ? String(capabilities.managed_unit_ids[0])
        : ""
    );
    setLoadingInactiveOwners(true);
    try {
      const [ownersRes] = await Promise.all([
        api.get("/drive/admin/inactive-owners"),
        loadTransferCandidates(),
      ]);
      setInactiveOwners(ownersRes.data?.data || []);
    } catch (err: unknown) {
      toast.error(getErrMessage(err, "Gagal memuat daftar arsip pegawai nonaktif."));
    } finally {
      setLoadingInactiveOwners(false);
    }
  };

  const handleHandoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverFromUserId) return;
    setHandovering(true);
    try {
      const res = await api.post("/drive/admin/handover-personal", {
        from_user_id: parseInt(handoverFromUserId, 10),
        to_user_id: handoverToUserId ? parseInt(handoverToUserId, 10) : undefined,
        destination_unit_id: handoverUnitId
          ? parseInt(handoverUnitId, 10)
          : undefined,
      });
      toast.success(
        res.data?.message || "Arsip Drive pribadi berhasil dialihkan."
      );
      setHandoverOpen(false);
      loadDriveData(false);
    } catch (err: unknown) {
      toast.error(
        getErrMessage(err, "Gagal mengalihkan arsip pegawai nonaktif.")
      );
    } finally {
      setHandovering(false);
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
        if (res.data?.warning) {
          toast.warning(res.data.warning, {
            id: "zip-download",
            duration: 7000,
          });
        } else {
          toast.success("Mengunduh arsip ZIP folder...", {
            id: "zip-download",
          });
        }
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
    targetFolderId: number | null,
    targetUnitId: number | null
  ) => {
    try {
      if (type === "folder") {
        await api.post(`/drive/folders/${id}/move`, {
          destination_parent_id: targetFolderId,
          destination_unit_id: targetUnitId,
        });
      } else {
        await api.post(`/drive/files/${id}/move`, {
          destination_folder_id: targetFolderId,
          destination_unit_id: targetUnitId,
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
                onClick={() => loadDriveData(true, 1, false)}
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

              {capabilities.can_handover && currentFilter !== "trash" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleOpenHandoverDialog}
                  className="min-h-10 rounded-xl text-xs font-semibold gap-1.5"
                >
                  <Archive
                    className="w-4 h-4 text-[var(--ds-accent-fg)]"
                    aria-hidden="true"
                  />
                  Arsip Nonaktif
                </Button>
              )}

              {(capabilities.can_manage_quota ||
                capabilities.can_view_office_quota) &&
                currentFilter !== "trash" && (
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="drive-btn-quota-modal"
                    onClick={() => setQuotaModalOpen(true)}
                    className="min-h-10 rounded-xl text-xs font-semibold gap-1.5"
                  >
                    <HardDrive
                      className="w-4 h-4 text-[var(--module-primary)]"
                      aria-hidden="true"
                    />
                    Kuota Kantor
                  </Button>
                )}

              {capabilities.can_view_audit && currentFilter !== "trash" && (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="drive-btn-audit-modal"
                  onClick={() => setAuditModalOpen(true)}
                  className="min-h-10 rounded-xl text-xs font-semibold gap-1.5"
                >
                  <Shield
                    className="w-4 h-4 text-[var(--module-primary)]"
                    aria-hidden="true"
                  />
                  Log Audit
                </Button>
              )}

              {currentFilter === "trash" &&
                canWrite &&
                (folders.length > 0 || files.length > 0) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="min-h-10 rounded-xl text-xs font-semibold gap-1.5 border-[var(--ds-status-danger-border)] text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)]"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Kosongkan Sampah
                  </Button>
                )}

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
          <>
            <DriveFileList
              folders={folders}
              files={filteredFiles}
              viewMode={viewMode}
              isTrash={currentFilter === "trash"}
              canWrite={canWrite}
              onTransferOwnership={handleOpenTransferOwnership}
              onOpenFolder={handleNavigateFolder}
              onPreviewFile={setPreviewFile}
              onDownloadFile={handleDownloadFile}
              onShareFile={(f) => setShareTarget({ type: "file", item: f })}
              onShareFolder={(folder) =>
                setShareTarget({ type: "folder", item: folder })
              }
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

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => loadDriveData(false, page + 1, true)}
                  disabled={loadingMore}
                  className="min-h-10 px-5 rounded-xl text-xs font-semibold gap-2"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Memuat...
                    </>
                  ) : (
                    "Muat Lebih Banyak"
                  )}
                </Button>
              </div>
            )}
          </>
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
        target={shareTarget}
        open={Boolean(shareTarget)}
        units={units}
        onOpenChange={(open) => !open && setShareTarget(null)}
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
        open={confirmEmptyTrash}
        onOpenChange={(open) => !open && !emptyingTrash && setConfirmEmptyTrash(false)}
      >
        <DialogContent
          data-module="drive"
          className="max-w-sm rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[var(--ds-status-danger-fg)]">
              Kosongkan Tempat Sampah?
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Seluruh item dan berkas fisik di Tempat Sampah pada ruang ini akan
              dihapus permanen untuk membebaskan kuota penyimpanan.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={emptyingTrash}
              onClick={() => setConfirmEmptyTrash(false)}
              className="min-h-9 rounded-xl text-xs"
            >
              Batal
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={emptyingTrash}
              onClick={handleEmptyTrash}
              className="min-h-9 rounded-xl text-xs bg-[var(--ds-danger-solid)] hover:bg-[var(--ds-danger-hover)] text-[var(--ds-danger-on-solid)] font-semibold"
            >
              {emptyingTrash ? "Menghapus..." : "Ya, Kosongkan Sampah"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={handoverOpen}
        onOpenChange={(open) => !open && !handovering && setHandoverOpen(false)}
      >
        <DialogContent
          data-module="drive"
          className="max-w-md rounded-2xl p-6 bg-[var(--ds-surface)] border-[var(--ds-border-subtle)] text-[var(--ds-fg)]"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
              <Archive
                className="w-5 h-5 text-[var(--ds-accent-fg)]"
                aria-hidden="true"
              />
              Serah Terima Arsip Drive Nonaktif
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
              Pindahkan berkas di Drive Pribadi milik pegawai atau akun yang
              sudah dinonaktifkan ke pengelola aktif.
            </DialogDescription>
          </DialogHeader>

          {loadingInactiveOwners ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--ds-fg-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--ds-accent-fg)]" />
              <span>Memeriksa arsip pegawai nonaktif...</span>
            </div>
          ) : inactiveOwners.length === 0 ? (
            <div className="py-4 space-y-4">
              <p className="text-xs text-[var(--ds-fg-muted)]">
                Tidak ditemukan berkas Drive Pribadi milik pegawai nonaktif yang
                perlu dialihkan.
              </p>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setHandoverOpen(false)}
                  className="min-h-9 rounded-xl text-xs"
                >
                  Tutup
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleHandoverSubmit} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  Pemilik Nonaktif
                </Label>
                <select
                  value={handoverFromUserId}
                  onChange={(e) => setHandoverFromUserId(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                  required
                >
                  <option value="">-- Pilih Akun / Pegawai Nonaktif --</option>
                  {inactiveOwners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name} ({owner.username}) — {owner.files_count} berkas,{" "}
                      {formatBytes(owner.total_bytes)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  Penerima Kuasa Aktif
                </Label>
                <select
                  value={handoverToUserId}
                  onChange={(e) => setHandoverToUserId(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                  required
                >
                  <option value="">-- Pilih Pengguna Aktif --</option>
                  {transferCandidates.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[var(--ds-fg)]">
                  Ruang Tujuan
                </Label>
                <select
                  value={handoverUnitId}
                  onChange={(e) => setHandoverUnitId(e.target.value)}
                  required={capabilities.organization_role === "office_admin"}
                  className="w-full h-10 px-3.5 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[var(--module-primary)]/30 focus:border-[var(--module-primary)]"
                >
                  {capabilities.organization_role === "super_admin" && (
                    <option value="">Drive Pribadi Penerima</option>
                  )}
                  {handoverUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} (Folder Terbatas)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={handovering}
                  onClick={() => setHandoverOpen(false)}
                  className="min-h-9 rounded-xl text-xs"
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={handovering || !handoverFromUserId || !handoverToUserId}
                  className="min-h-9 rounded-xl text-xs bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold"
                >
                  {handovering ? "Mengalihkan..." : "Alihkan Arsip"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <DriveMoveDialog
        isOpen={Boolean(moveItem)}
        onClose={() => setMoveItem(null)}
        item={moveItem}
        currentSpace={currentSpace}
        currentFolderId={currentFolderId}
        units={units}
        onMove={handleMoveSubmit}
      />

      <DriveQuotaModal
        open={quotaModalOpen}
        onOpenChange={setQuotaModalOpen}
        onQuotaUpdated={() => loadDriveData(true, 1, false)}
      />

      <DriveAuditLogModal
        open={auditModalOpen}
        onOpenChange={setAuditModalOpen}
        units={units}
        isGlobal={capabilities.organization_role === "super_admin"}
        managedUnitIds={capabilities.managed_unit_ids}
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
