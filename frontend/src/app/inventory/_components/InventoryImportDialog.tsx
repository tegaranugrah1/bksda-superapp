"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Upload, Loader2, Info } from "lucide-react";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { AxiosError } from "axios";

interface InventoryImportDialogProps {
  onImportSuccess?: () => void;
}

export function InventoryImportDialog({ onImportSuccess }: InventoryImportDialogProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      toast.error("Silakan pilih file terlebih dahulu.");
      return;
    }

    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      await api.post("/inventory/items/import", formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      toast.success("Katalog Barang sukses diimpor massal.");
      setOpen(false);
      onImportSuccess?.();
    } catch (error: unknown) {
      const axiosError = error as AxiosError<{ message: string }>;
      const message = axiosError.response?.data?.message || "Gagal mengimpor data barang.";
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="h-10 px-4 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] font-semibold text-xs gap-2"
        >
          <Upload className="w-4 h-4 text-[var(--ds-accent-fg)]" /> Impor Excel
        </Button>
      </DialogTrigger>
      <DialogContent
        data-module="inventory"
        className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] sm:max-w-[440px] rounded-2xl shadow-lg"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold flex items-center gap-2 text-[var(--ds-fg)]">
            <Upload className="w-4 h-4 text-[var(--ds-accent-fg)]" /> Impor Katalog
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ds-fg-muted)]">
            Unggah file Excel untuk mendaftarkan Master Barang secara massal.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="inventory-file-upload" className="text-[var(--ds-fg-secondary)] text-xs font-semibold">
              Pilih Berkas (.xlsx)
            </Label>
            <Input
              id="inventory-file-upload"
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="bg-[var(--ds-surface-muted)] border-[var(--ds-border-subtle)] text-xs cursor-pointer file:text-[var(--ds-accent-fg)] file:font-semibold file:mr-3"
            />
          </div>

          <div className="bg-[var(--ds-status-info-bg)] border border-[var(--ds-status-info-border)] p-3.5 rounded-xl space-y-1.5">
            <h4 className="text-xs font-semibold text-[var(--ds-status-info-fg)] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5" /> Format Kolom
            </h4>
            <p className="text-xs text-[var(--ds-fg-secondary)] leading-relaxed">
              Pastikan file memiliki heading:{" "}
              <span className="font-mono font-medium text-[var(--ds-fg)]">
                kode_barang, nama_barang, kategori, satuan, batas_minimum
              </span>
              .
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="submit"
            onClick={handleUpload}
            disabled={isUploading || !file}
            className="w-full h-10 bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] font-semibold text-xs rounded-lg"
          >
            {isUploading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Mengunggah...
              </>
            ) : (
              "Mulai Impor"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
