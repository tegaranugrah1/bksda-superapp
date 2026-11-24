"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Plus, Loader2, Save, Trash2, Edit, Download } from "lucide-react";
import { InventoryImportDialog } from "../_components/InventoryImportDialog";
import { InventoryTrashDialog } from "../_components/InventoryTrashDialog";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { ICategory } from "@/types/inventory";

interface IItem {
  id: string;
  kode_barang: string;
  nama_barang: string;
  satuan: string;
  min_stock: number;
}

interface IItemsResponse {
  data: IItem[];
  current_page: number;
  last_page: number;
}

export default function ItemsManagementPage() {
  const queryClient = useQueryClient();

  const [form, setForm] = useState({
    category_id: "",
    kode_barang: "",
    nama_barang: "",
    satuan: "Pcs",
    min_stock: "5",
  });

  const { data: categories = [], isLoading: isLoadingCategories } = useQuery<ICategory[]>({
    queryKey: ["inventory-categories"],
    queryFn: async () => {
      const res = await api.get<{ data: ICategory[] }>("/inventory/categories");
      return res.data.data;
    },
  });

  const { data: response, isLoading } = useQuery<IItemsResponse>({
    queryKey: ["inventory-items"],
    queryFn: async () => {
      const res = await api.get("/inventory/items");
      return res.data;
    },
  });

  const mutation = useMutation({
    mutationFn: async (payload: typeof form) => {
      const finalPayload = { ...payload, min_stock: Number(payload.min_stock) };
      const res = await api.post("/inventory/items", finalPayload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-items"] });
      setForm((current) => ({ ...current, kode_barang: "", nama_barang: "" }));
      alert("Barang baru berhasil masuk katalog!");
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      alert(err.response?.data?.message || "Gagal mendaftarkan barang.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/inventory/items/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventory-items"] });
      alert("Barang berhasil dipindahkan ke tempat sampah.");
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      alert(err.response?.data?.message || "Gagal menghapus barang.");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.category_id) return alert("Pilih kategori barang terlebih dahulu.");
    if (!form.kode_barang || !form.nama_barang) return alert("Kode dan Nama wajib diisi!");
    mutation.mutate(form);
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <PageHeader
        title="Katalog Barang"
        description="Daftarkan dan kelola master rujukan logistik negara."
        actions={
          <>
            <InventoryTrashDialog onActionSuccess={() => queryClient.invalidateQueries({ queryKey: ["inventory-items"] })} />
            <InventoryImportDialog onImportSuccess={() => queryClient.invalidateQueries({ queryKey: ["inventory-items"] })} />
            <Button
              variant="outline"
              onClick={() => window.open(`${process.env.NEXT_PUBLIC_API_URL}/inventory/export/items`, "_blank", "noopener,noreferrer")}
              className="h-10 px-4 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg)] font-semibold text-xs gap-2"
            >
              <Download className="w-4 h-4 text-[var(--ds-accent-fg)]" /> Ekspor Excel
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* KOLOM KIRI: FORMULIR TAMBAH CEPAT */}
        <div className="lg:col-span-1">
          <form
            onSubmit={handleSubmit}
            className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 shadow-xs lg:sticky lg:top-[80px]"
          >
            <h2 className="text-base font-semibold text-[var(--ds-fg)] mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--ds-accent-fg)]" /> Barang Baru
            </h2>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Kategori
                </label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  disabled={isLoadingCategories || categories.length === 0}
                  className="w-full mt-1.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)] disabled:opacity-60"
                >
                  <option value="">
                    {isLoadingCategories
                      ? "Memuat kategori..."
                      : categories.length === 0
                        ? "Belum ada kategori"
                        : "Pilih kategori barang"}
                  </option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.nama_kategori}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-[var(--ds-fg-muted)] mt-1">
                  Kategori diambil langsung dari master logistik.
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Kode Barang (SKU)
                </label>
                <input
                  type="text"
                  value={form.kode_barang}
                  onChange={(e) => setForm({ ...form, kode_barang: e.target.value })}
                  className="w-full mt-1.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm font-sans tabular-nums focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  placeholder="Misal: ATK-001"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Nama Barang
                </label>
                <input
                  type="text"
                  value={form.nama_barang}
                  onChange={(e) => setForm({ ...form, nama_barang: e.target.value })}
                  className="w-full mt-1.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  placeholder="Kertas HVS A4 80gr"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                    Satuan
                  </label>
                  <select
                    value={form.satuan}
                    onChange={(e) => setForm({ ...form, satuan: e.target.value })}
                    className="w-full mt-1.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  >
                    <option value="Pcs">Pcs (Buah)</option>
                    <option value="Rim">Rim</option>
                    <option value="Box">Box</option>
                    <option value="Unit">Unit</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                    Batas Min.
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.min_stock}
                    onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                    className="w-full mt-1.5 bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm font-sans tabular-nums focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              disabled={mutation.isPending}
              className="w-full mt-6 h-10 rounded-lg font-semibold text-xs text-[var(--ds-accent-on-solid)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] gap-2 cursor-pointer"
            >
              {mutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Simpan ke Katalog
            </Button>
          </form>
        </div>

        {/* KOLOM KANAN: TABEL DATA GRID */}
        <div className="lg:col-span-2">
          <div className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl overflow-hidden shadow-xs">
            <div tabIndex={0} role="region" aria-label="Tabel katalog barang" className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--ds-surface-muted)] border-b border-[var(--ds-border-subtle)]">
                    <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                      SKU
                    </th>
                    <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider">
                      Nama Logistik
                    </th>
                    <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider text-center">
                      Batas Aman
                    </th>
                    <th className="p-3.5 text-xs font-semibold text-[var(--ds-fg-muted)] uppercase tracking-wider text-right">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                  {isLoading ? (
                    <tr>
                      <td colSpan={4} className="p-10 text-center text-[var(--ds-accent-fg)]">
                        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                        <span className="text-xs font-medium text-[var(--ds-fg-muted)]">
                          Menarik Data Tabel...
                        </span>
                      </td>
                    </tr>
                  ) : response?.data?.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-10 text-center text-xs text-[var(--ds-fg-muted)]">
                        Tidak ada barang yang terdaftar di dalam katalog.
                      </td>
                    </tr>
                  ) : (
                    response?.data?.map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-[var(--ds-surface-muted)]/70 transition-colors group"
                      >
                        <td className="p-3.5 font-sans tabular-nums text-xs font-semibold text-[var(--ds-fg-secondary)] whitespace-nowrap">
                          {item.kode_barang}
                        </td>
                        <td className="p-3.5">
                          <p className="font-semibold text-sm text-[var(--ds-fg)]">
                            {item.nama_barang}
                          </p>
                          <p className="text-xs text-[var(--ds-fg-muted)] mt-0.5">
                            {item.satuan}
                          </p>
                        </td>
                        <td className="p-3.5 text-center whitespace-nowrap">
                          <span className="inline-block px-2.5 py-1 bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] rounded-full text-xs font-semibold border border-[var(--ds-border-subtle)] tabular-nums">
                            Min {item.min_stock}
                          </span>
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${item.nama_barang}`}
                              className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--ds-fg-muted)] hover:text-[var(--ds-accent-fg)] hover:bg-[var(--ds-accent-soft)] rounded-lg transition-colors cursor-pointer"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Hapus ${item.nama_barang}`}
                              onClick={() => {
                                if (confirm(`Yakin ingin membuang ${item.nama_barang} ke tempat sampah?`)) {
                                  deleteMutation.mutate(item.id);
                                }
                              }}
                              className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--ds-status-danger-fg)] hover:bg-[var(--ds-status-danger-bg)] rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-3.5 bg-[var(--ds-surface-muted)] border-t border-[var(--ds-border-subtle)] flex justify-between items-center text-xs text-[var(--ds-fg-muted)] font-medium tabular-nums">
              Menampilkan halaman {response?.current_page || 1} dari {response?.last_page || 1}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
