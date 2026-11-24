"use client";

import { useState } from "react";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Save, Loader2, PackagePlus, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";

interface IOffice {
  id: string;
  nama_kantor: string;
}

interface IItem {
  id: string;
  nama_barang: string;
  satuan: string;
}

export default function StockInPage() {
  const queryClient = useQueryClient();
  const [isSuccess, setIsSuccess] = useState(false);

  const [form, setForm] = useState({
    office_id: "",
    item_id: "",
    quantity: "",
    keterangan: "",
  });

  const { data: offices } = useQuery<IOffice[]>({
    queryKey: ["offices-dropdown"],
    queryFn: async () => {
      const res = await api.get("/inventory/offices");
      return res.data.data;
    },
  });

  const { data: items } = useQuery<IItem[]>({
    queryKey: ["items-dropdown"],
    queryFn: async () => {
      const res = await api.get("/inventory/items");
      return res.data.data;
    },
  });

  const mutation = useMutation({
    mutationFn: async (payload: typeof form) => {
      const res = await api.post("/inventory/stock/in", {
        ...payload,
        quantity: Number(payload.quantity),
      });
      return res.data;
    },
    onSuccess: () => {
      setIsSuccess(true);
      setForm({ office_id: "", item_id: "", quantity: "", keterangan: "" });
      queryClient.invalidateQueries({ queryKey: ["inventory-stats"] });
      setTimeout(() => setIsSuccess(false), 3000);
    },
    onError: (error: { response?: { data?: { message?: string } } }) => {
      alert(error.response?.data?.message || "Gagal mencatat logistik masuk!");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.office_id || !form.item_id || !form.quantity) {
      return alert("Kantor, Barang, dan Jumlah wajib diisi!");
    }
    mutation.mutate(form);
  };

  return (
    <div className="w-full p-4 sm:p-5 lg:p-6 space-y-5 text-[var(--ds-fg)] font-sans">
      <div className="max-w-4xl space-y-5">
        <PageHeader
          title="Penerimaan Logistik"
          description="Catat pasokan barang baru yang masuk ke jaringan kantor BKSDA."
        />

        {isSuccess && (
          <div
            role="status"
            className="p-4 bg-[var(--ds-status-success-bg)] border border-[var(--ds-status-success-border)] rounded-xl flex items-center gap-3 text-[var(--ds-status-success-fg)]"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <div>
              <p className="font-semibold text-sm">Mutasi Sukses!</p>
              <p className="text-xs text-[var(--ds-fg-secondary)]">
                Barang telah didistribusikan ke dalam saldo fisik kantor.
              </p>
            </div>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] rounded-2xl p-5 sm:p-6 shadow-xs"
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Kantor Tujuan <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <select
                  value={form.office_id}
                  onChange={(e) => setForm({ ...form, office_id: e.target.value })}
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                >
                  <option value="">-- Pilih Lokasi Kantor --</option>
                  {offices?.map((office) => (
                    <option key={office.id} value={office.id}>
                      {office.nama_kantor}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Nama Barang <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <select
                  value={form.item_id}
                  onChange={(e) => setForm({ ...form, item_id: e.target.value })}
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                >
                  <option value="">-- Pilih Master Barang --</option>
                  {items?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nama_barang} ({item.satuan})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Jumlah (Kuantitas) <span className="text-[var(--ds-status-danger-fg)]">*</span>
                </label>
                <div className="relative">
                  <PackagePlus className="absolute left-3 top-3 w-4 h-4 text-[var(--ds-fg-muted)]" />
                  <input
                    type="number"
                    min="1"
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    placeholder="Contoh: 50"
                    className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg pl-9 pr-3 py-2.5 text-sm font-sans tabular-nums focus:outline-none focus:border-[var(--ds-accent-fg)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--ds-fg-secondary)]">
                  Catatan Pemasok / Bukti Nota
                </label>
                <input
                  type="text"
                  value={form.keterangan}
                  onChange={(e) => setForm({ ...form, keterangan: e.target.value })}
                  placeholder="Contoh: Pembelian via SIPLah Bos Afirmasi"
                  className="w-full bg-[var(--ds-surface)] border border-[var(--ds-border-subtle)] text-[var(--ds-fg)] rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-[var(--ds-accent-fg)]"
                />
              </div>
            </div>

            <hr className="border-[var(--ds-border-subtle)]" />

            <div className="flex justify-end gap-2">
              <Button
                asChild
                variant="outline"
                className="h-10 px-4 rounded-lg border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-muted)] text-[var(--ds-fg-secondary)] text-xs font-semibold"
              >
                <Link href="/inventory">Batal</Link>
              </Button>
              <Button
                type="submit"
                disabled={mutation.isPending}
                className="h-10 px-5 rounded-lg font-semibold text-xs text-[var(--ds-accent-on-solid)] bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] gap-2 cursor-pointer"
              >
                {mutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {mutation.isPending ? "Merekam ke Server..." : "Simpan Mutasi Masuk"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
