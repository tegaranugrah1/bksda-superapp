"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trash2, RotateCcw, Loader2, AlertTriangle, PackageSearch } from "lucide-react";

interface ITrashedItem {
  id: string;
  kode_barang: string;
  nama_barang: string;
  deleted_at: string;
}

interface ITrashResponse {
  data: ITrashedItem[];
}

export function InventoryTrashDialog({ onActionSuccess }: { onActionSuccess: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data: response, isLoading } = useQuery<ITrashResponse>({
    queryKey: ["inventory-items-trash"],
    queryFn: async () => {
      const res = await api.get("/inventory/items/trash");
      return res.data;
    },
    enabled: isOpen,
  });

  const restoreMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/inventory/items/${id}/restore`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-items-trash"] });
      queryClient.invalidateQueries({ queryKey: ["inventory-items"] });
      onActionSuccess();
      alert("Barang berhasil dikembalikan ke katalog!");
    },
  });

  const forceDeleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/inventory/items/${id}/force`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-items-trash"] });
      alert("Barang telah dihapus secara permanen.");
    },
  });

  const handleRestore = (id: string) => {
    if (confirm("Kembalikan barang ini ke katalog aktif?")) {
      restoreMutation.mutate(id);
    }
  };

  const handleForceDelete = (id: string) => {
    if (confirm("PERINGATAN: Barang ini akan dihapus permanen dan tidak bisa dikembalikan. Lanjutkan?")) {
      forceDeleteMutation.mutate(id);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="h-10 px-4 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] hover:text-[var(--ds-status-danger-fg)] font-semibold text-xs gap-2"
        >
          <Trash2 className="w-4 h-4" /> Tempat Sampah
        </Button>
      </DialogTrigger>
      <DialogContent
        data-module="inventory"
        className="sm:max-w-[600px] bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-2xl p-0 overflow-hidden shadow-lg"
      >
        <DialogHeader className="p-5 border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)]">
          <DialogTitle className="text-base font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
            <Trash2 className="w-4 h-4 text-[var(--ds-status-danger-fg)]" /> Tempat Sampah Katalog
          </DialogTitle>
          <p className="text-[var(--ds-fg-muted)] text-xs mt-1">
            Daftar barang yang telah dihapus sementara. Anda bisa memulihkan atau menghapusnya secara permanen.
          </p>
        </DialogHeader>

        <div className="max-h-[400px] overflow-y-auto p-5">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-10 text-[var(--ds-accent-fg)]">
              <Loader2 className="w-6 h-6 animate-spin mb-2" />
              <span className="text-[var(--ds-fg-muted)] text-xs">Membuka Tempat Sampah...</span>
            </div>
          ) : response?.data?.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-[var(--ds-fg-muted)] text-center">
              <PackageSearch className="w-10 h-10 mb-3 opacity-40" />
              <p className="font-semibold text-sm text-[var(--ds-fg)]">Tempat Sampah Kosong</p>
              <p className="text-xs mt-1">Tidak ada barang yang dihapus sementara.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {response?.data?.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3.5 bg-[var(--ds-surface-muted)] border border-[var(--ds-border-subtle)] rounded-xl"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-sans tabular-nums text-[var(--ds-fg-muted)]">
                      {item.kode_barang}
                    </p>
                    <p className="font-semibold text-sm text-[var(--ds-fg)]">{item.nama_barang}</p>
                    <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5 tabular-nums">
                      Dihapus pada: {new Date(item.deleted_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestore(item.id)}
                      aria-label={`Pulihkan ${item.nama_barang}`}
                      className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--ds-accent-fg)] hover:bg-[var(--ds-accent-soft)] rounded-lg transition-colors cursor-pointer"
                      title="Pulihkan"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleForceDelete(item.id)}
                      aria-label={`Hapus permanen ${item.nama_barang}`}
                      className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] rounded-lg transition-colors cursor-pointer"
                      title="Hapus Permanen"
                    >
                      <AlertTriangle className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 bg-[var(--ds-surface-muted)] border-t border-[var(--ds-border-subtle)] flex justify-end">
          <Button
            variant="outline"
            onClick={() => setIsOpen(false)}
            className="h-9 px-4 text-xs font-semibold border-[var(--ds-border-subtle)] rounded-lg"
          >
            Tutup
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
